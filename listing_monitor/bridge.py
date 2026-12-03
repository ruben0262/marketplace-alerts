"""One isolated search for the Node scheduler. JSON in/out; no shared credentials.

The payload names the sites to search, the items to look for (one per comma in the
search), the currency the budget is written in and today's exchange rates. Sites are
grouped by the currency they price in, so each group is asked for the budget in its
own money; results are then checked against the budget in the search's currency.
"""
from __future__ import annotations

import asyncio
import dataclasses
import json
import logging
import sys
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from pathlib import Path

from .config import AppConfig, EbayConfig, EbayMarketplace, SearchConfig, TranslationConfig, VintedConfig, VintedSite
from .filtering import matches_required_brand, matches_search
from .marketplaces import EbayAdapter, VintedAdapter
from .translation import TranslationService

FIELDS = {"maxAgeHours": "max_age_hours", "requiredBrands": "required_brands", "excludedSizes": "excluded_sizes", "includeKeywords": "include_keywords", "excludeKeywords": "exclude_keywords", "includeAnyGroups": "include_any_groups", "ebayCategoryIds": "ebay_category_ids", "vintedCatalogIds": "vinted_catalog_ids"}
DEFAULT_SITES = {"vinted": [{"country": "GB", "domain": "co.uk", "currency": "GBP"}], "ebay": [{"country": "GB", "currency": "GBP"}]}


def decimal(value):
    return Decimal(str(value)) if value is not None else None


def convert(amount: Decimal, source: str | None, target: str, rates: dict | None) -> Decimal | None:
    """`amount` in `source` expressed in `target`, or None when there is no rate for it."""
    if source == target:
        return amount
    if not source or not rates or not rates.get(source) or not rates.get(target):
        return None
    return amount / Decimal(str(rates[source])) * Decimal(str(rates[target]))


def bounds_in(currency: str, low: Decimal | None, high: Decimal | None, budget_currency: str, rates: dict | None):
    """The budget to ask a site that prices in `currency` for, widened to whole units.

    Asking slightly wide is safe: every result is checked exactly afterwards.
    """
    def edge(value, rounding):
        if value is None:
            return None
        converted = convert(value, budget_currency, currency, rates)
        if converted is None:
            return None
        return converted if currency == budget_currency else converted.to_integral_value(rounding=rounding)
    return edge(low, ROUND_FLOOR), edge(high, ROUND_CEILING)


def within_budget(listing, low, high, budget_currency, rates, site_currency) -> bool:
    if listing.price is None or (low is None and high is None):
        return True
    amount = convert(listing.price, listing.currency or site_currency, budget_currency, rates)
    if amount is None:
        # No rate for it: the site already applied the converted budget.
        return True
    return (low is None or amount >= low) and (high is None or amount <= high)


def group_by_currency(sites):
    groups: dict[str, list[dict]] = {}
    for site in sites:
        groups.setdefault(site["currency"], []).append(site)
    return groups


def build_search(raw, source) -> SearchConfig:
    search = SearchConfig(name=raw["name"], query=raw["query"], sources={source})
    for camel, snake in FIELDS.items():
        if camel in raw:
            setattr(search, snake, raw[camel])
    return search


def vinted_adapter(sites, settings, app, agent, user_id, known_ids):
    config = VintedConfig(enabled=True,
        sites=[VintedSite(f"https://www.vinted.{site['domain']}", f"Vinted {site['country']}") for site in sites],
        cookies_dir=Path("data/cookies") / user_id,
        pages_per_search=settings.get("vintedPages", 2), results_per_page=settings.get("vintedPerPage", 15),
        probe_per_page=settings.get("vintedProbe", 5), fetch_item_details=settings.get("vintedDetails", False), request_spacing_seconds=1.0)
    adapter = VintedAdapter(config, app, agent)
    adapter.is_known = lambda listing: listing.listing_id in known_ids
    return adapter


def ebay_adapter(sites, settings, app, agent, secrets):
    config = EbayConfig(enabled=True, client_id=secrets.get("ebayClientId", ""), client_secret=secrets.get("ebayClientSecret", ""),
        marketplaces=[EbayMarketplace(f"EBAY_{site['country']}", site["country"], site["currency"]) for site in sites],
        pages_per_search=settings.get("ebayPages", 2), results_per_page=settings.get("ebayPerPage", 50), fetch_item_details=settings.get("ebayDetails", True))
    return EbayAdapter(config, app, agent)


async def run(payload):
    source, raw, settings, secrets = (payload[k] for k in ("source", "search", "settings", "secrets"))
    sites = payload.get("sites") or DEFAULT_SITES[source]
    terms = payload.get("terms") or [raw["query"]]
    rates = payload.get("rates")
    budget_currency = payload.get("currency") or sites[0]["currency"]
    low, high = decimal(raw.get("minPrice")), decimal(raw.get("maxPrice"))

    app = AppConfig(request_retries=1, request_timeout_seconds=15)
    agent = settings.get("userAgent") or "marketplace-alerts/1.0"
    search = build_search(raw, source)
    # The budget is checked here, in the search's currency, not in each listing's.
    unbudgeted = dataclasses.replace(search, min_price=None, max_price=None)
    known_ids = set(raw.get("knownProductIds", {}).get(source, []))

    groups = []
    for currency, members in group_by_currency(sites).items():
        adapter = (vinted_adapter(members, settings, app, agent, payload["userId"], known_ids) if source == "vinted"
                   else ebay_adapter(members, settings, app, agent, secrets))
        groups.append((currency, members, adapter))
    translator = TranslationService(TranslationConfig(enabled=settings.get("translation", False), api_key=secrets.get("deeplApiKey", "")), app, agent)

    try:
        found: dict[str, tuple] = {}
        attempts = failures = 0
        failed_groups = 0
        first_error = None
        for currency, members, adapter in groups:
            group_low, group_high = bounds_in(currency, low, high, budget_currency, rates)
            group_failed = 0
            for term in terms:
                attempts += 1
                try:
                    listings = await adapter.search(dataclasses.replace(search, query=term, min_price=group_low, max_price=group_high))
                except Exception as exc:  # one site group or term failing should not lose the others
                    failures += 1
                    group_failed += 1
                    first_error = first_error or exc
                    continue
                for listing in listings:
                    found.setdefault(listing.listing_id, (listing, adapter, currency))
            if group_failed == len(terms):
                failed_groups += 1
        if attempts and failures == attempts:
            raise first_error

        results = {}
        for listing, adapter, currency in found.values():
            if not matches_required_brand(listing, search, fallback_to_text=False):
                continue
            if not within_budget(listing, low, high, budget_currency, rates, currency):
                continue
            await adapter.enrich(listing)
            if not matches_search(listing, unbudgeted):
                continue
            await translator.translate_listing(listing)
            results[f"{source}:{listing.listing_id}"] = {
                "source": source, "productId": listing.listing_id, "title": listing.title,
                "url": listing.url, "price": str(listing.price) if listing.price is not None else None,
                "currency": listing.currency or currency, "image": listing.image_urls[0] if listing.image_urls else None,
                "attributes": listing.attributes, "description": listing.description[:2000],
                "marketplace": listing.marketplace, "listedAt": listing.created_at.isoformat() if listing.created_at else None,
            }

        unavailable = sum(len(getattr(adapter, "_unavailable_until", {})) for _, _, adapter in groups)
        warning = None
        if unavailable:
            warning = f"{unavailable} Vinted {'country' if unavailable == 1 else 'countries'} couldn’t be reached; showing results from the others."
        elif failed_groups:
            warning = "Some eBay sites couldn’t be reached; showing results from the others."
        elif failures:
            warning = "Some items couldn’t be searched this time; it will retry automatically."
        return {"items": list(results.values()), "knownProductIds": list(found), "scanned": len(found), "warning": warning}
    finally:
        for _, _, adapter in groups:
            await adapter.close()
        await translator.close()


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    try:
        print(json.dumps(asyncio.run(run(json.load(sys.stdin)))))
    except Exception as exc:
        # Deliberately omit exception text: transport failures may contain credentials.
        category = type(exc).__name__
        print(json.dumps({"error": f"Marketplace unavailable ({category}). It will retry automatically."}))
        sys.exit(1)

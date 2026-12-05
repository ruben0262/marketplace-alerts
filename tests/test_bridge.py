import asyncio
import logging
import unittest
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from unittest import mock

import httpx

from listing_monitor import bridge
from listing_monitor.marketplaces.base import PublicMarketplaceError
from listing_monitor.marketplaces.facebook import FacebookAdapter, Pacer
from listing_monitor.models import Listing
from tests.test_facebook import FakeFacebook, item

RATES = {"EUR": 1, "GBP": 0.8, "PLN": 4}


class FakeAdapter:
    """Stands in for a marketplace: records what it was asked and returns canned listings."""
    instances = []
    stock = {}
    failing = set()

    def __init__(self, config, app, agent, **_):
        self.config = config
        self.calls = []
        self.closed = False
        self._unavailable_until = {}
        FakeAdapter.instances.append(self)

    @property
    def currency(self):
        places = getattr(self.config, "places", None)
        if places is not None:
            return places[0].currency
        sites = getattr(self.config, "sites", None)
        if sites is not None:
            url = sites[0].url
            return "GBP" if url.endswith(".co.uk") else "PLN" if url.endswith(".pl") else "EUR"
        return self.config.marketplaces[0].currency

    @property
    def failed_places(self):
        return [place.name for place in getattr(self.config, "places", []) if place.id in self._unavailable_until]

    async def search(self, search):
        self.calls.append((search.query, search.min_price, search.max_price))
        if self.currency in FakeAdapter.failing:
            for site in getattr(self.config, "sites", []):
                self._unavailable_until[site.url] = 1
            for place in getattr(self.config, "places", []):
                self._unavailable_until[place.id] = 1
            raise RuntimeError("blocked")
        return [listing for term, listing in FakeAdapter.stock.get(self.currency, []) if term == search.query]

    async def enrich(self, listing):
        pass

    async def close(self):
        self.closed = True


def listing(listing_id, price, currency, title="Leather jacket"):
    return Listing(source="vinted", marketplace="www.vinted.test", listing_id=listing_id, title=title, url=f"https://example.test/{listing_id}", price=Decimal(price), currency=currency)


def payload(**changes):
    base = {
        "source": "vinted", "userId": "u1", "settings": {}, "secrets": {},
        "search": {"name": "Jackets", "query": "leather jacket, bomber", "minPrice": 20, "maxPrice": 50, "maxAgeHours": None},
        "sites": [{"country": "GB", "domain": "co.uk", "currency": "GBP"}, {"country": "FR", "domain": "fr", "currency": "EUR"},
                  {"country": "DE", "domain": "de", "currency": "EUR"}, {"country": "PL", "domain": "pl", "currency": "PLN"}],
        "terms": ["leather jacket", "bomber"], "currency": "GBP", "rates": RATES,
    }
    return {**base, **changes}


class BridgeBehavior(unittest.TestCase):
    def setUp(self):
        FakeAdapter.instances, FakeAdapter.stock, FakeAdapter.failing = [], {}, set()
        patches = [mock.patch.object(bridge, "VintedAdapter", FakeAdapter), mock.patch.object(bridge, "EbayAdapter", FakeAdapter), mock.patch.object(bridge, "FacebookAdapter", FakeAdapter)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_budget_conversion_is_exact_and_rounds_outwards(self):
        low, high = bridge.bounds_in("EUR", Decimal("20"), Decimal("50"), "GBP", RATES)
        self.assertEqual((low, high), (Decimal("25"), Decimal("63")))  # 62.5 rounds up
        self.assertEqual(bridge.bounds_in("GBP", Decimal("20.5"), None, "GBP", RATES), (Decimal("20.5"), None))
        self.assertEqual(bridge.convert(Decimal("100"), "PLN", "GBP", RATES), Decimal("20"))
        self.assertIsNone(bridge.convert(Decimal("1"), "USD", "GBP", RATES))

    def test_each_item_is_searched_once_per_currency_with_the_budget_in_that_currency(self):
        result = asyncio.run(bridge.run(payload()))
        self.assertEqual(result["warning"], None)
        by_currency = {adapter.currency: adapter for adapter in FakeAdapter.instances}
        self.assertEqual(sorted(by_currency), ["EUR", "GBP", "PLN"])
        self.assertEqual([site.url for site in by_currency["EUR"].config.sites], ["https://www.vinted.fr", "https://www.vinted.de"])
        self.assertEqual(by_currency["GBP"].calls, [("leather jacket", Decimal("20"), Decimal("50")), ("bomber", Decimal("20"), Decimal("50"))])
        self.assertEqual(by_currency["EUR"].calls[0], ("leather jacket", Decimal("25"), Decimal("63")))
        self.assertEqual(by_currency["PLN"].calls[0], ("leather jacket", Decimal("100"), Decimal("250")))
        self.assertTrue(all(adapter.closed for adapter in FakeAdapter.instances))

    def test_results_are_checked_against_the_budget_in_the_search_currency(self):
        FakeAdapter.stock = {
            "EUR": [("leather jacket", listing("in", "62", "EUR")), ("leather jacket", listing("over", "63", "EUR")),
                    ("bomber", listing("in", "62", "EUR"))],
            "PLN": [("bomber", listing("cheap", "60", "PLN")), ("bomber", listing("ok", "200", "PLN"))],
            "GBP": [("leather jacket", listing("gb", "20", "GBP", title="Kids leather jacket"))],
        }
        result = asyncio.run(bridge.run(payload(search={**payload()["search"], "excludeKeywords": ["kids"]})))
        self.assertEqual(sorted(item["productId"] for item in result["items"]), ["in", "ok"])
        self.assertEqual(result["scanned"], 5)
        self.assertEqual(sorted(result["knownProductIds"]), ["cheap", "gb", "in", "ok", "over"])

    def test_one_unreachable_country_group_leaves_a_warning_not_a_failure(self):
        FakeAdapter.failing = {"PLN"}
        FakeAdapter.stock = {"EUR": [("bomber", listing("fr", "40", "EUR"))]}
        result = asyncio.run(bridge.run(payload()))
        self.assertEqual([item["productId"] for item in result["items"]], ["fr"])
        self.assertEqual(result["warning"], "1 Vinted country couldn’t be reached; showing results from the others.")
        FakeAdapter.failing = {"PLN", "EUR", "GBP"}
        with self.assertRaises(RuntimeError):
            asyncio.run(bridge.run(payload()))

    def test_ebay_uses_the_keys_it_is_given_and_no_proxy(self):
        asyncio.run(bridge.run(payload(source="ebay", sites=[{"country": "GB", "currency": "GBP"}, {"country": "DE", "currency": "EUR"}],
                                       secrets={"ebayClientId": "id", "ebayClientSecret": "secret"})))
        configs = [adapter.config for adapter in FakeAdapter.instances]
        self.assertEqual([(config.client_id, config.client_secret, config.proxy) for config in configs], [("id", "secret", "")] * 2)
        self.assertEqual([[market.id for market in config.marketplaces] for config in configs], [["EBAY_GB"], ["EBAY_DE"]])

    def test_a_payload_without_sites_or_terms_searches_the_uk_for_the_whole_query(self):
        asyncio.run(bridge.run(payload(sites=None, terms=None, currency=None, rates=None, search={"name": "Old", "query": "boxraw"})))
        [adapter] = FakeAdapter.instances
        self.assertEqual(adapter.calls, [("boxraw", None, None)])
        self.assertEqual(adapter.config.sites[0].url, "https://www.vinted.co.uk")

    def test_facebook_places_are_grouped_by_currency_and_asked_for_the_budget_in_it(self):
        FakeAdapter.stock = {"EUR": [("bomber", listing("fb-1", "40", "EUR"))]}
        result = asyncio.run(bridge.run(payload(source="facebook", sites=FACEBOOK_SITES)))
        by_currency = {adapter.currency: adapter for adapter in FakeAdapter.instances}
        self.assertEqual([(place.id, place.link, place.name) for place in by_currency["EUR"].config.places],
                         [("paris", "paris", "Paris"), ("ghent", "102155463159279", "Ghent")])
        self.assertEqual(by_currency["GBP"].config.places[0].latitude, 51.5074)
        self.assertEqual(by_currency["EUR"].calls[0], ("leather jacket", Decimal("25"), Decimal("63")))
        self.assertEqual(by_currency["GBP"].calls[1], ("bomber", Decimal("20"), Decimal("50")))
        self.assertEqual([entry["productId"] for entry in result["items"]], ["fb-1"])
        self.assertEqual(result["warning"], None)

    def test_a_facebook_place_that_fails_is_named_and_the_others_still_report(self):
        FakeAdapter.failing = {"EUR"}
        FakeAdapter.stock = {"GBP": [("bomber", listing("gb", "30", "GBP"))]}
        result = asyncio.run(bridge.run(payload(source="facebook", sites=FACEBOOK_SITES)))
        self.assertEqual([entry["productId"] for entry in result["items"]], ["gb"])
        self.assertEqual(result["warning"], "Facebook couldn’t search Paris and Ghent this time; showing results from the other places.")

    def test_only_messages_written_for_the_user_reach_the_app(self):
        self.assertEqual(bridge.error_message(PublicMarketplaceError("Facebook asked for a login.")), "Facebook asked for a login.")
        self.assertEqual(bridge.error_message(RuntimeError("https://user:secret@proxy")), "Marketplace unavailable (RuntimeError). It will retry automatically.")


FACEBOOK_SITES = [
    {"place": "london", "link": "london", "name": "London", "country": "GB", "latitude": 51.5074, "longitude": -0.1278, "currency": "GBP"},
    {"place": "paris", "link": "paris", "name": "Paris", "country": "FR", "latitude": 48.8566, "longitude": 2.3522, "currency": "EUR"},
    {"place": "ghent", "link": "102155463159279", "name": "Ghent", "country": "BE", "latitude": 51.0543, "longitude": 3.7174, "currency": "EUR"},
]


class FacebookThroughTheBridge(unittest.TestCase):
    """The real adapter, reading pages from a stand-in for Facebook."""

    def setUp(self):
        self.facebook = FakeFacebook()

        def fast_adapter(config, app, agent, pacer=None):
            # The bridge's pacer, without its spacing: one stand-in per pacer it hands out.
            self.pacers.setdefault(id(pacer), (pacer, Pacer(0, pacer.parallel)))
            handler = self.facebook.slow_handler if self.facebook.delay else self.facebook.handler
            return FacebookAdapter(config, app, agent, transport=httpx.MockTransport(handler), pacer=self.pacers[id(pacer)][1])
        self.pacers = {}
        patch = mock.patch.object(bridge, "FacebookAdapter", fast_adapter)
        patch.start()
        self.addCleanup(patch.stop)
        logging.disable(logging.WARNING)
        self.addCleanup(logging.disable, logging.NOTSET)

    def run_search(self, **search):
        raw = {"name": "Bikes", "query": "road bike", "minPrice": 20, "maxPrice": 100, "maxAgeHours": 24, **search}
        return asyncio.run(bridge.run(payload(source="facebook", sites=FACEBOOK_SITES[:2], terms=["road bike"], search=raw)))

    def test_new_listings_within_budget_age_and_filters_become_matches(self):
        now = int(datetime.now(UTC).timestamp())
        old = int((datetime.now(UTC) - timedelta(days=3)).timestamp())
        self.facebook.stock = {
            "london": [item("1", "Carrera road bike", "55.00", "£55", city="Colchester", created=now),
                       item("2", "Kids road bike", "30.00", "£30", created=now),
                       item("3", "Old road bike", "40.00", "£40", created=old)],
            "paris": [item("4", "Peugeot road bike", "70.00", "€70", city="Versailles", created=now),
                      item("5", "Pricey road bike", "130.00", "€130", created=now)],
        }
        result = self.run_search(excludeKeywords=["kids"])
        self.assertEqual(result["warning"], None)
        self.assertEqual(result["scanned"], 5)
        items = {entry["productId"]: entry for entry in result["items"]}
        # 2 is for kids, 3 is three days old, and €130 is over £100.
        self.assertEqual(sorted(items), ["1", "4"])
        self.assertEqual(items["4"], {
            "source": "facebook", "productId": "4", "title": "Peugeot road bike", "url": "https://www.facebook.com/marketplace/item/4/",
            "price": "70.00", "currency": "EUR", "image": "https://scontent.example.test/4.jpg", "attributes": {"Location": "Versailles"},
            "description": "", "marketplace": "facebook:paris", "listedAt": datetime.fromtimestamp(now, UTC).isoformat(),
        })
        paris = next(request for request in self.facebook.requests if "/paris/" in request.url.path)
        self.assertEqual((paris.url.params["minPrice"], paris.url.params["maxPrice"]), ("25", "125"))

    def test_every_item_and_place_loads_at_once_within_one_limit_for_the_whole_scan(self):
        self.facebook.delay = 0.03
        more = [{**FACEBOOK_SITES[1], "place": key, "link": key, "name": key.title()} for key in ("lille", "bruges", "mons")]
        self.facebook.stock = {"london": [item("1", "Road bike", "50", "£50")], "mons": [item("2", "Road bike", "40", "€40"), item("1", "Road bike", "50", "£50")]}
        raw = {"name": "Bikes", "query": "road bike, bike", "minPrice": None, "maxPrice": None, "maxAgeHours": None}
        result = asyncio.run(bridge.run(payload(source="facebook", sites=FACEBOOK_SITES + more, terms=["road bike", "bike"], search=raw)))
        [(pacer, _)] = self.pacers.values()
        self.assertEqual(pacer.parallel, 4)
        self.assertEqual(len(self.facebook.requests), 12)
        # Pounds and euros are separate groups, yet never more than four pages load at once.
        self.assertEqual(self.facebook.most_at_once, 4)
        self.assertEqual({entry["productId"]: entry["marketplace"] for entry in result["items"]}, {"1": "facebook:london", "2": "facebook:mons"})

    def test_when_facebook_blocks_every_place_the_reason_reaches_the_app(self):
        for link in ("london", "paris"):
            self.facebook.responses[link] = lambda request: httpx.Response(302, headers={"Location": "https://www.facebook.com/login/"})
        with self.assertRaises(PublicMarketplaceError) as caught:
            self.run_search()
        self.assertEqual(bridge.error_message(caught.exception), "Facebook asked for a login before showing Marketplace results. Scout will try again later.")


if __name__ == "__main__":
    unittest.main()

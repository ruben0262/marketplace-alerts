import asyncio
import unittest
from decimal import Decimal
from unittest import mock

from listing_monitor import bridge
from listing_monitor.models import Listing

RATES = {"EUR": 1, "GBP": 0.8, "PLN": 4}


class FakeAdapter:
    """Stands in for a marketplace: records what it was asked and returns canned listings."""
    instances = []
    stock = {}
    failing = set()

    def __init__(self, config, app, agent):
        self.config = config
        self.calls = []
        self.closed = False
        self._unavailable_until = {}
        FakeAdapter.instances.append(self)

    @property
    def currency(self):
        sites = getattr(self.config, "sites", None)
        if sites is not None:
            url = sites[0].url
            return "GBP" if url.endswith(".co.uk") else "PLN" if url.endswith(".pl") else "EUR"
        return self.config.marketplaces[0].currency

    async def search(self, search):
        self.calls.append((search.query, search.min_price, search.max_price))
        if self.currency in FakeAdapter.failing:
            for site in getattr(self.config, "sites", []):
                self._unavailable_until[site.url] = 1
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
        patches = [mock.patch.object(bridge, "VintedAdapter", FakeAdapter), mock.patch.object(bridge, "EbayAdapter", FakeAdapter)]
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


if __name__ == "__main__":
    unittest.main()

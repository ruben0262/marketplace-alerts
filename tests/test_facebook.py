"""Facebook Marketplace adapter, against pages shaped like the ones Facebook serves.

The fixture copies the structure of a logged-out search page (2026-12-05): a JSON
script holding the page's preloaded queries, one of which records where it searched,
and another holding the results. Listings, names and photos are invented.
"""
import asyncio
import json
import logging
import time
import unittest
from datetime import UTC, datetime
from decimal import Decimal
from urllib.parse import parse_qs, urlparse

import httpx

from listing_monitor.config import AppConfig, FacebookConfig, FacebookPlace, SearchConfig
from listing_monitor.marketplaces.base import PublicMarketplaceError
from listing_monitor.marketplaces.facebook import FacebookAdapter, Pacer, currency_of, listed_within_days, parse_search_page, relevant

LONDON = FacebookPlace("london", "london", "London", 51.5074, -0.1278, "GBP")
PARIS = FacebookPlace("paris", "paris", "Paris", 48.8566, 2.3522, "EUR")
GHENT = FacebookPlace("ghent", "102155463159279", "Ghent", 51.0543, 3.7174, "EUR")
COORDINATES = {"london": (51.5141, -0.1094), "paris": (48.8573, 2.3492), "102155463159279": (51.05, 3.72)}
NOW = int(datetime(2026, 12, 5, 10, 0, tzinfo=UTC).timestamp())


def item(listing_id, title, amount, formatted, *, city="London", created=NOW, sold=False, pending=False, hidden=False, delivery=("IN_PERSON",), photo=True):
    return {"node": {"__typename": "MarketplaceFeedListingStoryObject", "story_type": "POST", "story_key": listing_id,
                     "listing": {"__typename": "GroupCommerceProductItem", "id": listing_id,
                                 "primary_listing_photo": {"image": {"uri": f"https://scontent.example.test/{listing_id}.jpg"}, "id": "1"} if photo else None,
                                 "creation_time": created, "listing_price": {"formatted_amount": formatted, "amount_with_offset_in_currency": "1", "amount": amount},
                                 "strikethrough_price": None,
                                 "location": {"reverse_geocode": {"city": city, "state": "", "city_page": {"display_name": f"{city}, Somewhere", "id": "9"}}},
                                 "is_hidden": hidden, "is_live": True, "is_pending": pending, "is_sold": sold,
                                 "marketplace_listing_title": title, "marketplace_listing_seller": {"__typename": "User", "name": "A Person", "id": "pfbid0"},
                                 "delivery_types": list(delivery)}},
            "cursor": None, "__typename": "MarketplaceSearchFeedStoriesEdge"}


def page(edges, *, location=(51.5141, -0.1094), location_id="london"):
    """A search page: preloaded queries (with where it searched), then the results."""
    preloaders = [{"actorID": None, "preloaderID": "adp_useCometLogInFormQueryRelayPreloader_1", "queryID": "1", "variables": {"source": "DESKTOP"}, "queryName": "useCometLogInFormQuery"}]
    if location:
        preloaders.append({"actorID": "0", "preloaderID": "adp_CometMarketplaceSearchContentContainerQueryRelayPreloader_2", "queryID": "2",
                           "variables": {"buyLocation": {"latitude": location[0], "longitude": location[1]}, "count": 24, "cursor": None,
                                         "topicPageParams": {"location_id": location_id, "url": None}},
                           "queryName": "CometMarketplaceSearchContentContainerQuery"})
    head = {"require": [["ScheduledServerJS", "handle", None, [{"__bbox": {"require": [["CometPlatformRootClient", "init", [], [{"rootElementID": "mount_0_0_x", "expectedPreloaders": preloaders}]]]}}]]]}
    results = {"require": [["ScheduledServerJS", "handle", None, [{"__bbox": {"require": [["RelayPrefetchedStreamCache", "next", [], [
        "adp_CometMarketplaceSearchContentContainerQueryRelayPreloader_2",
        {"__bbox": {"complete": True, "result": {"data": {"marketplace_search": {"feed_units": {"edges": edges, "page_info": {"end_cursor": "{}", "has_next_page": True}}}}}}}]]]}}]]]}
    blob = lambda value: f'<script type="application/json" nonce="n" data-content-len="1" data-sjs>{json.dumps(value)}</script>'
    return f"<!DOCTYPE html><html><head>{blob(head)}</head><body><div id=\"mount_0_0_x\"></div>{blob(results)}</body></html>"


class FakeFacebook:
    """Serves search pages per place and records each request."""

    def __init__(self, delay=0.0):
        self.requests = []
        self.stock = {}
        self.responses = {}
        # With a delay, pages take time to arrive, which shows how many load at once.
        self.delay = delay
        self.in_flight = self.most_at_once = 0
        self.started = []

    async def slow_handler(self, request):
        self.started.append(time.monotonic())
        self.in_flight += 1
        self.most_at_once = max(self.most_at_once, self.in_flight)
        try:
            await asyncio.sleep(self.delay)
            return self.handler(request)
        finally:
            self.in_flight -= 1

    def handler(self, request):
        self.requests.append(request)
        link = request.url.path.split("/")[2]
        if request.url.path.startswith("/login"):
            return httpx.Response(200, text='<html><form id="login_form"></form></html>')
        if link in self.responses:
            return self.responses[link](request)
        return httpx.Response(200, text=page(self.stock.get(link, []), location=COORDINATES.get(link), location_id=link))


def adapter(fake, *places, user_agent=None, spacing=0, parallel=4):
    config = FacebookConfig(places=list(places) or [LONDON], request_spacing_seconds=spacing, parallel_requests=parallel)
    handler = fake.slow_handler if fake.delay else fake.handler
    return FacebookAdapter(config, AppConfig(request_timeout_seconds=5), user_agent, transport=httpx.MockTransport(handler))


def search(query="road bike", **changes):
    return SearchConfig(name="Bikes", query=query, sources={"facebook"}, **changes)


def run(coroutine_factory):
    async def wrapped():
        target = coroutine_factory()
        try:
            return await target[1]
        finally:
            await target[0].close()
    return asyncio.run(wrapped())


def setUpModule():
    # Failures are expected here; the adapter's warnings would only clutter the output.
    logging.disable(logging.WARNING)


def tearDownModule():
    logging.disable(logging.NOTSET)


class SearchRequests(unittest.TestCase):
    def test_asks_for_the_newest_listings_in_the_place_with_a_whole_budget_and_age(self):
        fake = FakeFacebook()
        source = adapter(fake, LONDON, GHENT)
        run(lambda: (source, source.search(search(min_price=Decimal("20.5"), max_price=Decimal("62.5"), max_age_hours=6))))
        london, ghent = (request.url for request in fake.requests)
        self.assertEqual((london.host, london.path), ("www.facebook.com", "/marketplace/london/search/"))
        self.assertEqual(ghent.path, "/marketplace/102155463159279/search/")
        self.assertEqual(parse_qs(urlparse(str(london)).query), {"query": ["road bike"], "sortBy": ["creation_time_descend"], "minPrice": ["20"], "maxPrice": ["63"], "daysSinceListed": ["1"]})

    def test_age_maps_to_facebooks_choices_and_no_budget_sends_no_prices(self):
        self.assertEqual([listed_within_days(hours) for hours in (None, 1, 24, 25, 168, 169, 720, 721)], [None, 1, 1, 7, 7, 30, 30, None])
        fake = FakeFacebook()
        source = adapter(fake)
        run(lambda: (source, source.search(search(max_age_hours=None))))
        self.assertEqual(parse_qs(urlparse(str(fake.requests[0].url)).query), {"query": ["road bike"], "sortBy": ["creation_time_descend"]})

    def test_requests_look_like_a_browser_and_carry_no_account(self):
        fake = FakeFacebook()
        source = adapter(fake)
        run(lambda: (source, source.search(search())))
        headers = fake.requests[0].headers
        self.assertIn("Chrome/", headers["user-agent"])
        self.assertEqual(headers["accept-language"], "en-GB,en;q=0.9")
        self.assertNotIn("cookie", headers)
        custom = adapter(fake, user_agent="my-agent/1")
        run(lambda: (custom, custom.search(search())))
        self.assertEqual(fake.requests[-1].headers["user-agent"], "my-agent/1")


class ReadingResults(unittest.TestCase):
    def test_reads_listings_and_skips_sold_pending_hidden_and_other_stories(self):
        fake = FakeFacebook()
        fake.stock["london"] = [
            item("101", "Carrera road bike", "55.00", "£55", city="Colchester"),
            item("102", "Specialized road bike", "250.00", "£250", delivery=("IN_PERSON", "SHIPPING_OFFSITE")),
            item("103", "Sold road bike", "40.00", "£40", sold=True),
            item("104", "Pending road bike", "40.00", "£40", pending=True),
            item("105", "Hidden road bike", "40.00", "£40", hidden=True),
            {"node": {"__typename": "MarketplaceSearchFeedRelatedSearchesStory", "story_type": "RELATED"}},
            item("not-a-number", "Odd road bike", "1.00", "£1"),
            item("106", "Free road bike", "0.00", "FREE", photo=False),
        ]
        source = adapter(fake)
        listings = {listing.listing_id: listing for listing in run(lambda: (source, source.search(search())))}
        self.assertEqual(sorted(listings), ["101", "102", "106"])
        first = listings["101"]
        self.assertEqual((first.source, first.marketplace, first.title), ("facebook", "facebook:london", "Carrera road bike"))
        self.assertEqual(first.url, "https://www.facebook.com/marketplace/item/101/")
        self.assertEqual((first.price, first.currency), (Decimal("55.00"), "GBP"))
        self.assertEqual(first.image_urls, ["https://scontent.example.test/101.jpg"])
        self.assertEqual(first.created_at, datetime(2026, 12, 5, 10, 0, tzinfo=UTC))
        self.assertEqual(first.attributes, {"Location": "Colchester"})
        self.assertEqual(first.seller, None)
        self.assertEqual(listings["102"].attributes["Delivery"], "Shipping available")
        self.assertEqual((listings["106"].price, listings["106"].image_urls), (Decimal("0.00"), []))

    def test_currency_follows_the_price_text_and_falls_back_to_the_place(self):
        cases = {"£80": "GBP", "€45": "EUR", "1 200 zł": "PLN", "3 500 Kč": "CZK", "12 000 Ft": "HUF", "150 lei": "RON",
                 "CHF 40": "CHF", "US$20": "USD", "400 kr": "SEK", "FREE": "SEK", None: "SEK"}
        self.assertEqual({text: currency_of(text, "SEK") for text in cases}, cases)

    def test_titles_need_every_word_of_the_search(self):
        self.assertTrue(relevant("Btwin Triban 500 Road Bike", "road bike"))
        self.assertTrue(relevant("Vélo de route", "velo route"))
        self.assertTrue(relevant("Nike trainer, size 9", "nike trainers"))
        self.assertFalse(relevant("Two stroke engine rebuilds", "road bike"))
        self.assertFalse(relevant("Kids bike, 20 inch", "road bike"))
        fake = FakeFacebook()
        fake.stock["london"] = [item("1", "Road bike", "50", "£50"), item("2", "Engine rebuilds", "50", "£50")]
        source = adapter(fake)
        self.assertEqual([listing.listing_id for listing in run(lambda: (source, source.search(search())))], ["1"])

    def test_a_listing_found_around_two_places_is_reported_once(self):
        fake = FakeFacebook()
        fake.stock = {"london": [item("7", "Road bike", "50", "£50")], "paris": [item("7", "Road bike", "50", "£50"), item("8", "Road bike Peugeot", "60", "€60")]}
        source = adapter(fake, LONDON, PARIS)
        listings = run(lambda: (source, source.search(search())))
        self.assertEqual(sorted((listing.listing_id, listing.marketplace) for listing in listings), [("7", "facebook:london"), ("8", "facebook:paris")])
        self.assertEqual(next(listing for listing in listings if listing.listing_id == "8").currency, "EUR")

    def test_reads_the_page_even_without_its_location_record(self):
        parsed = parse_search_page(page([item("1", "Road bike", "50", "£50")], location=None))
        self.assertEqual((len(parsed.edges), parsed.location), (1, None))
        self.assertEqual(parse_search_page("<html>nothing here</html>").edges, None)


class Failures(unittest.TestCase):
    def failure(self, fake, *places):
        source = adapter(fake, *places)
        with self.assertRaises(PublicMarketplaceError) as caught:
            run(lambda: (source, source.search(search())))
        return str(caught.exception)

    def test_results_from_somewhere_other_than_the_place_are_refused(self):
        # An unknown name: Facebook redirects to a generic page that searches San Francisco.
        fake = FakeFacebook()
        fake.responses["london"] = lambda request: httpx.Response(302, headers={"Location": "https://www.facebook.com/marketplace/category/search/?query=road%20bike"})
        fake.responses["category"] = lambda request: httpx.Response(200, text=page([item("1", "Road bike", "50", "$50")], location=(37.7793, -122.419), location_id="category"))
        self.assertEqual(self.failure(fake), "Facebook searched somewhere other than London, so those results were skipped.")

    def test_without_coordinates_only_a_page_that_kept_the_place_is_trusted(self):
        fake = FakeFacebook()
        fake.responses["london"] = lambda request: httpx.Response(200, text=page([item("1", "Road bike", "50", "£50")], location=None))
        source = adapter(fake)
        self.assertEqual(len(run(lambda: (source, source.search(search())))), 1)
        fake.responses["london"] = lambda request: httpx.Response(302, headers={"Location": "https://www.facebook.com/marketplace/category/search/"})
        fake.responses["category"] = lambda request: httpx.Response(200, text=page([item("1", "Road bike", "50", "$50")], location=None))
        self.assertIn("somewhere other than London", self.failure(fake))

    def test_a_login_wall_rate_limit_outage_or_new_page_layout_each_say_so(self):
        cases = [
            (lambda request: httpx.Response(302, headers={"Location": "https://www.facebook.com/login/?next=%2Fmarketplace%2F"}),
             "Facebook asked for a login before showing Marketplace results. Scout will try again later."),
            (lambda request: httpx.Response(200, text='<html><form id="login_form"></form></html>'),
             "Facebook asked for a login before showing Marketplace results. Scout will try again later."),
            (lambda request: httpx.Response(429), "Facebook is limiting searches from this server for now. Scout will try again later."),
            (lambda request: httpx.Response(503), "Facebook Marketplace couldn’t be reached. Scout will try again later."),
            (lambda request: (_ for _ in ()).throw(httpx.ConnectError("down", request=request)), "Facebook Marketplace couldn’t be reached. Scout will try again later."),
            (lambda request: httpx.Response(200, text="<html><script type=\"application/json\">{\"other\": 1}</script></html>"),
             "Facebook Marketplace’s page has changed and Scout can’t read it yet."),
        ]
        for respond, message in cases:
            with self.subTest(message=message):
                fake = FakeFacebook()
                fake.responses["london"] = respond
                self.assertEqual(self.failure(fake), message)

    def test_one_failing_place_leaves_the_others_and_is_not_asked_again_this_scan(self):
        fake = FakeFacebook()
        fake.stock["london"] = [item("1", "Road bike", "50", "£50"), item("2", "Road bike frame", "30", "£30")]
        fake.responses["paris"] = lambda request: httpx.Response(429)
        source = adapter(fake, LONDON, PARIS)

        async def two_items():
            first = await source.search(search("road bike"))
            second = await source.search(search("bike frame"))
            return first, second
        first, second = run(lambda: (source, two_items()))
        self.assertEqual((len(first), len(second)), (2, 1))
        self.assertEqual(source.failed_places, ["Paris"])
        self.assertEqual([request.url.path.split("/")[2] for request in fake.requests], ["london", "paris", "london"])


# Six places; Facebook's page for the extra three has no coordinates but keeps the place.
MORE = [FacebookPlace(key, key, key.title(), 50.0, 4.0, "EUR") for key in ("lille", "bruges", "mons")]


class Speed(unittest.TestCase):
    def test_places_load_side_by_side_but_never_more_than_the_limit_at_once(self):
        fake = FakeFacebook(delay=0.05)
        for number, link in enumerate(("london", "paris", "102155463159279", "lille", "bruges", "mons")):
            fake.stock[link] = [item(str(100 + number), "Road bike", "50", "£50")]
        source = adapter(fake, LONDON, PARIS, GHENT, *MORE, parallel=4)
        listings = run(lambda: (source, source.search(search())))
        self.assertEqual(len(fake.requests), 6)
        self.assertEqual(fake.most_at_once, 4)
        # Still credited in the order the places were chosen.
        self.assertEqual([listing.marketplace for listing in listings][:3], ["facebook:london", "facebook:paris", "facebook:ghent"])

    def test_the_starts_of_page_loads_stay_spaced_out(self):
        fake = FakeFacebook(delay=0.01)
        source = adapter(fake, LONDON, PARIS, GHENT, *MORE, spacing=0.04, parallel=4)
        run(lambda: (source, source.search(search())))
        gaps = [later - earlier for earlier, later in zip(fake.started, fake.started[1:])]
        self.assertEqual(len(gaps), 5)
        self.assertTrue(all(gap >= 0.035 for gap in gaps), gaps)

    def test_items_searched_at_once_still_ask_a_failing_place_only_once(self):
        fake = FakeFacebook(delay=0.02)
        fake.stock["london"] = [item("1", "Road bike", "50", "£50"), item("2", "Road bike frame", "30", "£30"), item("3", "Bike frame bag", "9", "£9")]
        fake.responses["paris"] = lambda request: httpx.Response(429)
        source = adapter(fake, LONDON, PARIS)

        async def three_items():
            return await asyncio.gather(*(source.search(search(term)) for term in ("road bike", "bike frame", "frame bag")))
        found = run(lambda: (source, three_items()))
        self.assertEqual([sorted(listing.listing_id for listing in listings) for listings in found], [["1", "2"], ["2", "3"], ["3"]])
        paths = [request.url.path.split("/")[2] for request in fake.requests]
        self.assertEqual((paths.count("london"), paths.count("paris")), (3, 1))
        self.assertGreater(fake.most_at_once, 1)
        self.assertEqual(source.failed_places, ["Paris"])

    def test_one_pacer_holds_every_adapter_of_a_scan_to_the_same_limit(self):
        fake = FakeFacebook(delay=0.03)
        pacer = Pacer(0, 2)
        config = lambda *places: FacebookConfig(places=list(places))
        handler = httpx.MockTransport(fake.slow_handler)
        pounds = FacebookAdapter(config(LONDON), AppConfig(request_timeout_seconds=5), transport=handler, pacer=pacer)
        euros = FacebookAdapter(config(PARIS, GHENT, *MORE), AppConfig(request_timeout_seconds=5), transport=handler, pacer=pacer)

        async def both():
            try:
                await asyncio.gather(pounds.search(search()), euros.search(search()))
            finally:
                await pounds.close()
                await euros.close()
        asyncio.run(both())
        self.assertEqual((len(fake.requests), fake.most_at_once), (6, 2))


if __name__ == "__main__":
    unittest.main()

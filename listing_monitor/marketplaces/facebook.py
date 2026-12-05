"""Facebook Marketplace, read from its public search page.

Meta has no API for searching Marketplace. Logged out, the search page at
facebook.com/marketplace/<place>/search/ renders its first page of results into the
HTML, as the JSON its own scripts read. This adapter loads that page, the same one a
logged-out visitor sees, and reads the listings from it: no account and no cookies of
anyone's, one request per place and item, spaced out.

Facebook knows places by the name in its links ("london", "paris"). For a name it
doesn't know it quietly searches somewhere else instead (San Francisco, when this was
written), so the page's own record of where it searched is checked against the place
asked for, and results from anywhere else are refused.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import time
import unicodedata
from contextlib import asynccontextmanager
from dataclasses import dataclass
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from ..config import AppConfig, FacebookConfig, FacebookPlace, SearchConfig
from ..models import Listing, parse_datetime, parse_decimal
from .base import PublicMarketplaceError

LOGGER = logging.getLogger(__name__)

BASE_URL = "https://www.facebook.com/marketplace"
# Facebook serves a "browser not supported" page to unknown clients.
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
MAX_PAGE_BYTES = 6 * 1024 * 1024
SEARCH_QUERY = "CometMarketplaceSearchContentContainerQuery"
SCRIPT_PATTERN = re.compile(r'<script type="application/json"[^>]*>(.*?)</script>', re.S)
CURRENCY_CODES = ("GBP", "EUR", "PLN", "CZK", "HUF", "RON", "SEK", "DKK", "NOK", "CHF", "USD")
CURRENCY_SIGNS = (("£", "GBP"), ("€", "EUR"), ("zł", "PLN"), ("Kč", "CZK"), ("Ft", "HUF"), ("lei", "RON"), ("$", "USD"))
# Facebook's "Date listed" choices. The exact age is checked afterwards from each listing.
LISTED_WITHIN_DAYS = (1, 7, 30)


class PlaceFailure(Exception):
    """One place couldn't be searched this time. `reason` picks the message shown."""

    reason = "network"


class LoginRequired(PlaceFailure):
    reason = "login"


class RateLimited(PlaceFailure):
    reason = "rate"


class PlaceMismatch(PlaceFailure):
    reason = "place"


class UnreadablePage(PlaceFailure):
    reason = "layout"


MESSAGES = {
    "login": "Facebook asked for a login before showing Marketplace results. Scout will try again later.",
    "rate": "Facebook is limiting searches from this server for now. Scout will try again later.",
    "place": "Facebook searched somewhere other than {places}, so those results were skipped.",
    "layout": "Facebook Marketplace’s page has changed and Scout can’t read it yet.",
    "network": "Facebook Marketplace couldn’t be reached. Scout will try again later.",
}


@dataclass(slots=True)
class SearchPage:
    edges: list[Any] | None
    location: tuple[float, float] | None


def _dicts(value: Any):
    """Every dict inside a JSON value, without recursion (the documents nest deeply)."""
    stack = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, dict):
            yield item
            stack.extend(item.values())
        elif isinstance(item, list):
            stack.extend(item)


def _get(value: Any, *keys: str) -> Any:
    for key in keys:
        if not isinstance(value, dict):
            return None
        value = value.get(key)
    return value


def _coordinates(value: Any) -> tuple[float, float] | None:
    try:
        latitude, longitude = float(value["latitude"]), float(value["longitude"])
    except (KeyError, TypeError, ValueError):
        return None
    return (latitude, longitude) if math.isfinite(latitude) and math.isfinite(longitude) else None


def parse_search_page(html: str) -> SearchPage:
    """Results and the searched location from the JSON a search page carries."""
    edges = None
    preferred = fallback = None
    for match in SCRIPT_PATTERN.finditer(html):
        text = match.group(1)
        if "marketplace_search" not in text and "buyLocation" not in text:
            continue
        try:
            document = json.loads(text)
        except ValueError:
            continue
        for item in _dicts(document):
            found = _get(item, "marketplace_search", "feed_units", "edges")
            if edges is None and isinstance(found, list):
                edges = found
            variables = item.get("variables")
            if isinstance(variables, dict) and "buyLocation" in variables:
                location = _coordinates(variables["buyLocation"])
                if item.get("queryName") == SEARCH_QUERY:
                    preferred = preferred or location
                else:
                    fallback = fallback or location
    return SearchPage(edges=edges, location=preferred or fallback)


def distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    (lat1, lon1), (lat2, lon2) = (tuple(map(math.radians, point)) for point in (a, b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def listed_within_days(hours: float | None) -> int | None:
    if hours is None:
        return None
    return next((days for days in LISTED_WITHIN_DAYS if hours <= days * 24), None)


def currency_of(formatted: Any, fallback: str) -> str:
    """The currency a formatted price is written in, or the place's own."""
    text = str(formatted or "")
    code = re.search(r"\b(" + "|".join(CURRENCY_CODES) + r")\b", text.upper())
    if code:
        return code.group(1)
    return next((code for sign, code in CURRENCY_SIGNS if sign in text), fallback)


def _fold(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    return "".join(character for character in decomposed if not unicodedata.combining(character))


def relevant(title: str, query: str) -> bool:
    """Whether a title has every word of the search, allowing a plural.

    Facebook pads results with loosely related items ("road bike" brings engine
    rebuilds and children's bikes), which would otherwise all become alerts.
    """
    text = _fold(title)
    for word in re.findall(r"\w+", _fold(query)):
        stem = word[:-1] if len(word) > 3 and word.endswith("s") else word
        if stem not in text:
            return False
    return True


def join_names(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


class Pacer:
    """Lets a few page loads run at once and spaces out when each starts.

    One pacer is shared by every place and item of a scan, so searching more of them
    takes less time without sending Facebook a burst.
    """

    def __init__(self, spacing_seconds: float, parallel: int) -> None:
        self.spacing = spacing_seconds
        self.parallel = max(1, parallel)
        self._slots = asyncio.Semaphore(self.parallel)
        self._start = asyncio.Lock()
        self._next_start = 0.0

    @asynccontextmanager
    async def slot(self):
        async with self._slots:
            if self.spacing > 0:
                async with self._start:
                    wait = self._next_start - time.monotonic()
                    if wait > 0:
                        await asyncio.sleep(wait)
                    self._next_start = time.monotonic() + self.spacing
            yield


class FacebookAdapter:
    name = "facebook"
    # The bridge may search several items at once: requests go through the pacer.
    parallel = True

    def __init__(
        self,
        config: FacebookConfig,
        app: AppConfig,
        user_agent: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        pacer: Pacer | None = None,
    ) -> None:
        self.config = config
        self.pacer = pacer or Pacer(config.request_spacing_seconds, config.parallel_requests)
        self.http = httpx.AsyncClient(
            timeout=app.request_timeout_seconds,
            follow_redirects=True,
            transport=transport,
            headers={
                "User-Agent": user_agent or BROWSER_USER_AGENT,
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "en-GB,en;q=0.9",
                "Sec-Fetch-Dest": "document",
                "Sec-Fetch-Mode": "navigate",
                "Sec-Fetch-Site": "none",
            },
        )
        self._unavailable_until: dict[str, float] = {}
        self._reasons: dict[str, str] = {}
        # One request per place at a time: when a place fails, the next item skips it.
        self._place_locks = {place.id: asyncio.Lock() for place in config.places}

    async def close(self) -> None:
        await self.http.aclose()

    async def enrich(self, listing: Listing) -> None:
        """Search results carry what an alert needs; item pages would double the requests."""

    @property
    def failed_places(self) -> list[str]:
        return [place.name for place in self.config.places if place.id in self._unavailable_until]

    def search_url(self, place: FacebookPlace, search: SearchConfig) -> str:
        params: list[tuple[str, str]] = [("query", search.query), ("sortBy", "creation_time_descend")]
        # Facebook takes whole amounts; widening is safe, every price is checked afterwards.
        if search.min_price is not None:
            params.append(("minPrice", f"{Decimal(search.min_price).to_integral_value(ROUND_FLOOR):f}"))
        if search.max_price is not None:
            params.append(("maxPrice", f"{Decimal(search.max_price).to_integral_value(ROUND_CEILING):f}"))
        if days := listed_within_days(search.max_age_hours):
            params.append(("daysSinceListed", str(days)))
        # No distance: logged out, Facebook decides how far around the city it looks.
        return f"{BASE_URL}/{quote(place.link, safe='')}/search/?{urlencode(params)}"

    async def _fetch(self, url: str) -> tuple[str, str]:
        try:
            async with self.pacer.slot():
                response = await self.http.get(url)
        except httpx.HTTPError as exc:
            raise PlaceFailure(type(exc).__name__) from exc
        if response.status_code in (403, 429):
            raise RateLimited(f"HTTP {response.status_code}")
        if response.status_code >= 400:
            raise PlaceFailure(f"HTTP {response.status_code}")
        path = response.url.path
        if path.startswith(("/login", "/checkpoint")):
            raise LoginRequired(path)
        if len(response.content) > MAX_PAGE_BYTES:
            raise UnreadablePage("page too large")
        return response.text, path

    def _read(self, place: FacebookPlace, html: str, path: str) -> list[Any]:
        page = parse_search_page(html)
        if page.edges is None:
            raise LoginRequired("login form") if 'id="login_form"' in html else UnreadablePage("no results data")
        if page.location is not None:
            away = distance_km((place.latitude, place.longitude), page.location)
            if away > self.config.max_place_distance_km:
                raise PlaceMismatch(f"searched {away:.0f} km away")
        elif f"/marketplace/{place.link}/" not in path:
            # No coordinates on the page: trust it only if Facebook kept the place.
            raise PlaceMismatch(f"redirected to {path}")
        return page.edges

    def _mark_unavailable(self, place: FacebookPlace, exc: PlaceFailure) -> None:
        self._unavailable_until[place.id] = time.monotonic() + self.config.retry_cooldown_seconds
        self._reasons[place.id] = exc.reason
        LOGGER.warning("Facebook %s unavailable (%s: %s)", place.name, exc.reason, exc)

    def _unavailable_message(self) -> str:
        reasons = [self._reasons[place.id] for place in self.config.places if place.id in self._reasons]
        # The most common reason; on a tie, the first place's.
        reason = max(reasons, key=reasons.count) if reasons else "network"
        return MESSAGES[reason].format(places=join_names(self.failed_places or ["the chosen place"]))

    async def _search_place(self, place: FacebookPlace, search: SearchConfig) -> list[Any] | None:
        """The place's results, or None when it can't be searched this time."""
        async with self._place_locks[place.id]:
            if self._unavailable_until.get(place.id, 0) > time.monotonic():
                return None
            try:
                edges = self._read(place, *await self._fetch(self.search_url(place, search)))
            except PlaceFailure as exc:
                self._mark_unavailable(place, exc)
                return None
            self._unavailable_until.pop(place.id, None)
            self._reasons.pop(place.id, None)
            return edges

    async def search(self, search: SearchConfig) -> list[Listing]:
        places = self.config.places
        results = await asyncio.gather(*(self._search_place(place, search) for place in places))
        if all(edges is None for edges in results):
            raise PublicMarketplaceError(self._unavailable_message())
        listings: dict[str, Listing] = {}
        # In the order the places were chosen, so a listing near two of them is credited to the first.
        for place, edges in zip(places, results):
            for edge in edges or ():
                listing = self._parse_listing(edge, place, search.name)
                if listing and relevant(listing.title, search.query):
                    listings.setdefault(listing.listing_id, listing)
        return list(listings.values())

    @staticmethod
    def _parse_listing(edge: Any, place: FacebookPlace, search_name: str) -> Listing | None:
        listing = _get(edge, "node", "listing")
        if not isinstance(listing, dict) or any(listing.get(flag) for flag in ("is_sold", "is_pending", "is_hidden")):
            return None
        listing_id = str(listing.get("id") or "").strip()
        title = str(listing.get("marketplace_listing_title") or listing.get("custom_title") or "").strip()
        if not listing_id.isdigit() or not title:
            return None
        price = listing.get("listing_price") if isinstance(listing.get("listing_price"), dict) else {}
        photo = _get(listing, "primary_listing_photo", "image", "uri")
        attributes: dict[str, str] = {}
        city = _get(listing, "location", "reverse_geocode", "city") or _get(listing, "location", "reverse_geocode", "city_page", "display_name")
        if city:
            attributes["Location"] = str(city)
        delivery = listing.get("delivery_types")
        if isinstance(delivery, list) and any("SHIP" in str(kind) for kind in delivery):
            attributes["Delivery"] = "Shipping available"
        return Listing(
            source="facebook",
            marketplace=f"facebook:{place.id}",
            listing_id=listing_id,
            title=title,
            url=f"https://www.facebook.com/marketplace/item/{listing_id}/",
            price=parse_decimal(price.get("amount")),
            currency=currency_of(price.get("formatted_amount"), place.currency),
            image_urls=[photo] if isinstance(photo, str) and photo.startswith("https://") else [],
            created_at=parse_datetime(listing.get("creation_time")),
            search_name=search_name,
            attributes=attributes,
        )

# Changelog

All notable changes to this project are documented here. This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and semantic versioning.

## [Unreleased]

### Added

- **Sign-up confirmed by email.** A new account confirms its address before it can log in, and
  the link signs it in. Signing up again, or with an address that already has an account, gives
  the same answer, so the form never reveals who uses Scout; the owner of an existing account
  is emailed a login and reset link instead. The latest sign-up for an unconfirmed address sets
  its password, the last five links all work for a day (iPhone Mail shows the oldest email of a
  thread first), and **Send a new link** (`POST /api/auth/resend`) sends another. A server
  without email still signs up at once and gives a recovery key.
- **Forgot password** emails a link that works once, for an hour. It logs in on the device that
  opens it, logs out every other device, and confirms an address that was still waiting.
  Accounts made with a recovery key can still use it from the same page.
- Saving a search with fewer countries, places or marketplaces, or a tighter budget, clears the
  finds it collected outside them, with their alerts and queued deliveries. A find that another
  search also matched stays for that search. The editor warns before saving and the toast says
  how many finds were removed. Prices are compared at the day's exchange rates; finds without a
  price or a known site are kept.

- **Facebook Marketplace** as a third marketplace, with no Facebook account. Scout reads
  Marketplace's public search page (newest first, with the budget and age as Facebook's own
  filters) and the listings the page carries; Meta has no search API. Each search covers up to
  15 places from 230 towns and cities across the 23 countries: a **Whole country** switch
  adds the fewest places whose 65 km circles reach most of that country's people, and
  countries open to choose towns one by one, with a search that matches city or country names.
  Places search by Facebook's own place IDs, taken from Wikidata or from the towns Facebook's
  listings name, so cities Facebook doesn't know by name (Nice, Leipzig, Zaragoza) work
  too. Every place was checked live to search where it says, and every search still refuses
  results from more than 40 km away, since Facebook silently searches elsewhere for a link it
  doesn't know. Listings must contain every word searched for, since Facebook pads results
  with loosely related ones. A login wall, rate limiting, an outage or a changed page each gets
  its own message, and a failing place is named while the others still report.
- Facebook pages load four at a time, half a second apart, and the items and places of a scan
  run together, so a 15-place search takes seconds. A search with many places and items is
  checked less often than the account's interval (no more than one Facebook page every six
  seconds on average), and the editor says how often.
- A **Facebook** tab in Connections with the number of places per country and a connection
  test, and a Facebook filter in Finds. Alerts say where a find is, for example “£55 on
  Facebook near London”, and Telegram alerts include the seller's town.

- **Get the app** in the top bar on phones and tablets (and **Install the app** at the top of
  the sidebar on computers), shown in the browser until Scout is installed on that device.
  Where the browser can install apps (Chrome, Edge, Samsung Internet) one tap opens its install
  prompt; on iPhone, iPad and other Android browsers it opens the steps. It disappears once
  installed and comes back if the app is removed. iPhone and iPad can't tell a website about Home
  Screen apps, so the installed app checks in with the account when it opens
  (`POST /api/app/opened`), and the browser offers it again after 14 days without one.
- A small offline page, kept by the service worker for page loads that can't reach the server.
  Chrome needs this before it offers to install the app on Android.
- Several items in one search: separate them with commas (up to five). Each is searched
  separately and a listing is reported once.
- Vinted in 23 countries, grouped into the UK, Western Europe and Eastern Europe. Each search
  picks its own countries in the editor: region switches select whole regions (with a mixed
  state when partly chosen) and a tile map of Europe selects single countries. eBay sites are
  chosen per search too.
- A currency for each search's budget, converted for every country at the European Central
  Bank's daily rate. Countries are asked in their own currency and every listing is checked in
  the search's currency. Rates are cached in MongoDB and fall back to an approximate table.
- Phone alerts name the country and show the price in the search's currency when it differs,
  for example “€45 (≈ £39) on Vinted France”.
- A redesigned landing page in the app's design language, with proper phone, tablet and
  desktop layouts.

- Phone and browser push notifications (Web Push with VAPID). Each device can turn them on,
  send itself a test, and turn them off in Settings. New finds arrive with price, marketplace,
  search and photo even when Scout is closed. Keys are generated once and stored encrypted, or
  pinned with `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`. Endpoints are limited to the browser
  vendors' push services, and expired subscriptions are removed automatically.
- Installable app: web manifest, icons and service worker. Phone users get a one-time invitation
  to install (Chrome's install prompt on Android, Home Screen steps on iPhone).
- One message area for every save, error and status update, which clears itself.

- Bandwidth-aware Vinted scanning: a short `probe_per_page` first page decides whether anything
  new exists before any full page is fetched, and pagination now stops at the first
  already-recorded product instead of always walking every configured page. Measured against
  30 days of production history this cuts proxy traffic by roughly 95% with no listing missed,
  because catalogue results are newest-first and product identity ignores the regional domain.

- Official eBay Browse `getItem` enrichment for complete brand, size, condition, description,
  seller, link, and image information, with bounded detail-failure cooldowns.
- eBay server-side listing-age filtering, required per-marketplace currencies for price filters,
  and readable OAuth/Browse API error details.
- Per-search delivery diagnostics showing sent, silently seeded, already handled/checked,
  rejected, and failed Telegram counts, plus a startup summary of enabled sources.
- Host-visible `./data` bind mount for persistent, directly searchable VPS JSON state, plus
  complete observed listing metadata in each product-ID record.
- Product-ID-first JSON state schema with automatic version-1 migration and one durable record
  per source/native ID, regardless of regional domain, URL, title, or search.
- Vinted Spain, Italy, the Netherlands, Belgium, and Portugal in the public and private configs.
- Case/space/punctuation-insensitive size filtering with localized marketplace field names,
  plus native-ID deduplication across regional domains of the same source.
- Deterministic search fingerprints so initialization state remains stable across restarts.
- Atomic JSON listing history with in-memory set/dictionary indexes for fast duplicate checks,
  including every discovered item and automatic migration from the former SQLite database.
- Offline English translations for common European condition labels and optional DeepL
  translation for titles, descriptions, colours, and unknown conditions.
- Product condition in Telegram alerts and configurable exact-size exclusions.
- Telegram delivery pacing and support for server-provided `retry_after` delays.
- Credential redaction for Telegram request URLs and URL-embedded proxy authentication.
- Browser-compatible Vinted sessions, persistent anonymous cookies, optional proxy support,
  and per-site failure cooldowns for VPS deployments.
- Current Vinted item-detail lookups, replacing the obsolete endpoint that returned HTTP 404.
- A minimal Docker image and Compose service for continuous VPS operation.
- Clickable product source links and human-readable listing ages in Telegram.
- Configurable normalized brand validation.
- Native marketplace listing IDs in Telegram posts.
- Grouped OR keyword filters and structured marketplace attributes for size/product matching.
- Per-cycle detail caching for listings returned by overlapping searches.
- Per-cycle catalog caching for searches that differ only in local filters.
- Fresh-clone configuration checks and generic public examples.

### Changed

- A search is named by what it looks for. The **Search name** field is gone; existing searches
  take their search words as their name once, on startup, and a `name` sent by an older copy
  of the app is ignored.
- New sign-in pages: Log in, Create account, Reset password, Choose a new password and Check
  your email. A wrong password says “Incorrect email or password.”; an account still waiting for
  its link is told so and can send a new one. Email accounts no longer get a recovery key, and
  changing their password doesn't create one.
- Sessions last 30 days from the last visit (renewed at most once a day) instead of 7 days from
  logging in.
- A shorter landing page: large two-part titles with the second part highlighted, one line on
  what Scout does, three steps, the coverage map and six questions. The pill badges are gone;
  what they said is in the tagline and the questions.
- Pause and resume messages quote the search's name, and the page description and app manifest
  mention Facebook Marketplace.

- Telegram and email alerts name the site the way phone alerts do (“Vinted UK”, “eBay
  Germany”, “Facebook near Paris”) instead of its web address.
- Messages the scanner writes for people, such as Facebook asking for a login, now reach the
  search and Connections as written; other scanner errors stay generic so they can't leak
  credentials.
- A search's marketplaces (Vinted, eBay, Facebook) are scanned side by side instead of one after
  another, so a scan takes as long as its slowest marketplace.

- eBay uses the server's own `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET` for every user. The eBay
  key fields, both proxy fields and the account-wide country pickers are gone from Connections;
  the API rejects marketplace keys and proxies. Existing searches take their owner's countries
  once, on startup.
- Adding items or countries to a search fills the new results in quietly instead of alerting
  for older listings.
- Scan time limits and search leases grow with the number of items and countries.

- Redesigned the web app for desktop, tablet and phone: Home replaces Overview, a bottom tab bar
  and alerts bell on phones, simpler cards and rows, flat Telegram destinations, a guided search
  editor with a live summary, and native confirmation dialogs (bottom sheets on phones).
  See `docs/design-system.md`.
- The Scout logo returns to Home when signed in; Help & support moved under Settings in the
  account menu.

- Consolidated the private BOXRAW alert rules onto one shared remote query per cycle to remain
  within eBay's default daily Browse API allowance.
- Telegram rate limits no longer trigger an immediate photo-to-text fallback.
- Vinted item-detail failures now enter a per-site cooldown while catalog alerts continue.
- Noisy `httpx` INFO request logs are suppressed so Telegram bot tokens are not printed.
- Expected marketplace outages now produce one concise warning per cycle instead of a traceback
  for every configured search.
- Marketplace results are processed newest-first, with deeper backfill controlled by page settings.
- Renamed the public project and command to Marketplace Alerts.
- Simplified the repository and consolidated usage guidance into the README.

### Fixed

- After a deploy, a page opened before it reloads once into the new version instead of going
  blank when it needs part of the app that has changed. Any other error while showing a page
  shows a message with **Reload** instead of a blank screen.
- Logging in returns to the page that asked for it, such as an alert opened from a
  notification, instead of Home.
- A request sent before logging in and answered after it no longer logs the new session out.
- A page opened in the background, such as the installed app resumed from the Home Screen,
  loads its data at once instead of waiting for the next refresh.
- Logging out of the installed app opens the login page instead of the website's front page.

## [0.1.0] - 2026-07-20

### Added

- Configurable eBay Browse API searches across multiple marketplaces.
- Best-effort Vinted searches across multiple regional sites.
- Telegram text, photo, and multi-image album publishing.
- Price, age, include-keyword, exclude-keyword, and source-specific category filters.
- SQLite listing deduplication and safe initial-run seeding.
- Per-search initialization and processing state to prevent recovery floods.
- Bounded retries, polling jitter, per-search error isolation, dry-run mode, and one-shot mode.
- Git-safe `.env.example` and `config.example.yaml` templates.
- Unit tests and project documentation.

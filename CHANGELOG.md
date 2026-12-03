# Changelog

All notable changes to this project are documented here. This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and semantic versioning.

## [Unreleased]

### Added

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

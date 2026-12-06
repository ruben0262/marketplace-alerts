# Scout · Marketplace Alerts

A mobile-first React app for finding products on Vinted, eBay and Facebook Marketplace, with a Node.js API, MongoDB accounts and per-user settings, and in-app notifications with optional email and private Telegram destinations. The existing Python marketplace adapters do the actual searches.

- A short landing page in the app's own design language: what Scout does, three steps, the coverage map and common questions, with a phone of example alerts and reduced-motion support.
- Email sign-up confirmed by a link, login, forgot-password and reset links, password changes, and 30-day sessions renewed while in use. Older accounts can still recover with their one-time key or a verified private Telegram destination.
- Overview, visual search builder, editable/pausable searches, matching listings, notifications, Connections tabs, and account preferences.
- Vinted in 23 European countries, grouped into the UK, Western Europe and Eastern Europe; eBay UK, Germany, France, Italy, Spain and the Netherlands through the server's own eBay keys; Facebook Marketplace around 230 towns and cities in those countries, or whole countries at once, read from its public search without a Facebook account. Users never add marketplace keys, accounts or proxies.
- One search can look for several items (comma-separated, up to five), in its own countries, with a budget in a currency of its choice that is converted for every country at the European Central Bank's daily rate. A search is named by what it looks for, and narrowing its countries, marketplaces or budget clears the finds that no longer fit.
- MongoDB stores accounts, sessions, encrypted credentials, settings, searches, matching products, and delivery history.
- Quiet first scans, per-destination cross-search deduplication, expiring worker leases, marketplace cooldowns, and retryable Telegram/email delivery.
- Light/dark themes, browser notification preferences, and a mobile landing page with local photography and accessible process animations.

## Run locally

Requires Node.js 22.12+ (24 recommended), Python 3.11+, and MongoDB/Atlas.

```bash
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -e .
# For a fresh checkout only; do not overwrite an existing .env:
cp .env.example .env
```

Set `MONGODB_URI`, `MONGODB_DB`, and `ENCRYPTION_KEY` in `.env`. Generate the encryption key once:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The URI can include credentials directly or use `<db_username>` / `<db_password>` placeholders with `MONGODB_USERNAME` and `MONGODB_PASSWORD`. Atlas must allow the server's IP and the database user must be able to read/write and create indexes. Keep a backup of the encryption key alongside your database backup; replacing it makes existing integration credentials unreadable.

```bash
npm run dev
```

Open **http://localhost:5173**. Vite proxies `/api` to Node on port 3000. Set `APP_URL=http://localhost:5173` for Vite development. The Vite proxy preserves the browser’s host, so `localhost` and `127.0.0.1` both work. The API accepts requests from the browser’s actual same origin and this configured Vite origin; cross-site writes remain rejected. `APP_URL` also sets the origin used in email/recovery links. The worker runs with the API. Set `WORKER_ENABLED=false` for UI-only work, or `WEB_ENABLED=false` to run only the worker.

For a compiled local application:

```bash
npm run build
APP_URL=http://localhost:3000 npm start
```

## Docker / hosting

The server runs Scout as three containers from [deploy/](deploy/): `web` (site and API), `worker` (scans and deliveries) and `tunnel` (Cloudflare Tunnel). Each can be rebuilt, restarted or stopped without the others; web and worker share only MongoDB. [deploy/README.md](deploy/README.md) covers first-time setup, updates and per-part commands.

```bash
cd deploy
docker compose up -d --build
docker compose logs -f web worker
```

Both images bundle Node plus Python; only `web` contains the React build. Atlas remains external; MongoDB data does not depend on the containers. The `web-data` and `worker-data` volumes retain each process's Vinted session cookies and rotating operational logs. Containers run without root privileges, and `web` has a database-backed healthcheck. `web` binds to **127.0.0.1:3000** on the host for local checks.

Startup logs confirm MongoDB connection and ping before server readiness. API, scans and deliveries produce structured JSON logs in the terminal and `data/logs/scout.jsonl`, with bounded rotation and no credentials or request bodies. See [operations and logging](docs/operations.md) for commands, retention and environment settings.

Behind the tunnel, `deploy/.env` sets:

```dotenv
DOCKER_APP_URL=https://scout.rubenlekli.com
DOCKER_COOKIE_SECURE=true
DOCKER_TRUST_PROXY=true
```

Use `DOCKER_TRUST_PROXY=true` only with one trusted reverse proxy; otherwise leave it false. These Docker settings override the local `COOKIE_SECURE` and `TRUST_PROXY` values, so development can continue over HTTP. Set `BIND_ADDRESS` deliberately if the reverse proxy cannot reach the loopback binding. `APP_PORT` selects the host port. Point the proxy at the app and terminate HTTPS there. `DOCKER_APP_URL` must match the browser's real origin so recovery links and CSRF checks work.

The Cloudflare Tunnel hostname **scout.rubenlekli.com** points to **http://web:3000**: cloudflared shares the Compose network with `web`, and its own `127.0.0.1` would not reach Scout. Keep the app port bound to loopback, the public URL HTTPS and the origin HTTP.

Copy the ignored `.env` securely to the server as `deploy/.env` and add `TUNNEL_TOKEN`; Git does not contain the database password, encryption key, SMTP password or tunnel token. Preserve the existing encryption key. Before starting the services:

```bash
cd deploy
docker compose config --quiet
docker compose build
docker compose run --rm worker npm run check:deployment
docker compose up -d
docker compose ps
```

The deployment check verifies public-origin settings, MongoDB access/indexes, and SMTP TLS/authentication without sending mail. After the tunnel is online, open the public site and check signup, login and a fresh reset link. Containers restart unless explicitly stopped; enable Docker at server boot. A Docker healthcheck reports failures but does not itself restart an unhealthy running process.

The background worker claims one search at a time and limits delivery bursts. Database leases permit multiple processes without concurrent work on one search. Scale modestly: Vinted, eBay and Facebook impose their own rate limits, and every item × country in a search adds requests (a search for 5 items across all 23 countries makes 115 catalogue requests per check, about a second apart). Facebook is one page load per item × place, four at a time with starts half a second apart. A search allows 15 places, and one with many places and items is checked less often than the account's interval: no more than one Facebook page every six seconds on average (15 places × 5 items is every 7.5 minutes). A search's marketplaces are scanned side by side, so a scan takes as long as its slowest marketplace. After the first check each request is a short probe that stops at listings already seen. Poll intervals are targets, not guarantees; slow searches can delay others. The default is two minutes, with a fifteen-minute cooldown after a marketplace failure. Search subprocesses have a time limit that grows with the number of items and countries (two to fifteen minutes per source), and the search's lease is extended to match.

## Import an existing profile

Normal startup never seeds an account, imports global credentials, or resets a password. To migrate explicitly, add temporary `IMPORT_USERNAME` and `IMPORT_PASSWORD` entries to the ignored `.env`, then:

```bash
npm run import:profile
```

The importer reads `config.yaml`, or `config.example.yaml` if no personal YAML exists. It migrates the Telegram credentials, DeepL key, user agent, search filters, supported regions and scan preferences. eBay keys and proxies are not imported: eBay runs on the server's `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET`, and neither marketplace uses a proxy. Credentials are encrypted with AES-256-GCM. The password is hashed with scrypt. The one-time account recovery key is written to `.profile-recovery-key` with owner-only permissions. Save it privately. Remove `IMPORT_PASSWORD` after testing. An existing username is left unchanged on subsequent imports.

New users sign up with an email address and confirm it from the link they're sent, then start with their own blank configuration. Without SMTP they are signed in at once and given a recovery key instead. Existing imported usernames still log in by typing the username in the Email field; add an email later in Settings. No user inherits imported environment credentials.

## Facebook Marketplace

Meta has no API for searching Marketplace; its Marketplace APIs are for partners listing their own stock, and its Content Library is for approved researchers. Scout therefore reads the public search page, the one anyone sees on facebook.com without logging in. For each item and place the scanner loads `facebook.com/marketplace/<place>/search/` sorted newest first, with the budget and age as Facebook's own filters, and reads the first page of results (24 listings) from the JSON the page carries for its own scripts. There is no account, login or cookie of anyone's. Pages load four at a time, their starts half a second apart, so a search of 15 places takes seconds rather than minutes. Searches run every few minutes and Facebook lists newest first, so one page per check keeps up.

What to expect:

- **Places, and whole countries.** Facebook searches around a place, which it knows by a name in its links (`london`) or by its own place ID (`111980668819694` for Ljubljana). Scout has 230 towns and cities in `shared/facebook-places.js`. Most IDs come from Wikidata's “Facebook Places ID” property; the rest were read from the towns Facebook's own listings name. Every one was checked live to search within a few kilometres of where they say (two wrong Wikidata IDs, one of them Portsmouth, New Hampshire, were dropped). Each country also has a coverage: the fewest places whose 65 km circles reach most of its people, which the editor's **Whole country** switch adds in one go.
- **Never the wrong city.** Facebook quietly searches San Francisco for a name it doesn't recognise, so on every search the scanner compares the location the page reports with the place's coordinates and refuses results from more than 40 km away.
- **About 65 km around each place.** Logged out, Facebook searches 65 km around a place (its page says so) and ignores any distance it is given, so the app doesn't offer one. Listings that can be posted may come from further away.
- **Relevance.** Facebook pads results with loosely related listings, so a listing is kept only when its title contains every word of the item searched for (a plural also counts). Brands, sizes, keywords, budget and age are then checked as for the other marketplaces. Results carry title, price, photo, listing time and the seller's town, but no description, condition or seller name.
- **When Facebook says no.** A login wall, rate limiting, an outage or a changed page layout each shows as its own message on the search and in Connections, and the search retries after the usual cooldown. A place that fails is named in a warning while the others still report.

Facebook's terms restrict automated access. Scout fetches only public listings, slowly, as one visitor would, but Facebook can block the server's IP or change its pages at any time. If that happens, Facebook searches show the reason and the rest of Scout keeps working.

## Connections and per-search alerts

Open **Connections** in the app navigation. Its Vinted, eBay, Facebook and Telegram tabs show what Scout can reach:

- **Vinted:** included for everyone, no account or proxy. Shows the 23 countries by region and tests that Vinted can be reached.
- **eBay:** included for everyone through the server's own keys. Set `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` (production keys with Browse API access from developer.ebay.com) in `.env`, or `deploy/.env` for Docker; both the web and worker processes read them. Without them eBay shows as unavailable and searches can't choose it. Keys users saved in earlier versions are ignored.
- **Facebook Marketplace:** included for everyone, with no Facebook account, login or cookies; see [Facebook Marketplace](#facebook-marketplace) below. Shows how many places each country has, by region, and tests that Facebook's search can be reached.
- **Telegram:** add named destinations with a bot token and numeric chat ID. Open `@BotFather` to create a bot, start a chat with it, then save and test the destination. Several destinations can use different bots or chats. Credentials remain private to the account and are never returned to the browser; editing shows blank replacement fields.

## Items, countries and currency

Each search chooses where it looks in the search editor:

- **Items:** separate several items with commas, such as `leather jacket, bomber jacket`. Each is searched separately (up to five), and a listing found by more than one is reported once.
- **Vinted countries:** three region switches (UK, Western Europe, Eastern Europe) select or clear every country in the region, and the map selects single countries. A region partly chosen shows as mixed. At least one country stays selected.
- **eBay sites:** UK, Germany, France, Italy, Spain and the Netherlands.
- **Facebook places:** up to 15. Each country has a **Whole country** switch that adds its coverage, shown as mixed when partly chosen; countries open to show their towns and cities, which can be chosen one by one. Chosen places show as chips; type a city or country (accents optional) to open every match. Facebook searches about 65 km around each place. With many places and items the editor says how often Facebook will be checked.
- **Currency:** the budget's currency. It follows the chosen countries and places (one shared currency, otherwise pounds when the UK is included, otherwise euros) until someone picks one. Each country is asked for the budget in its own currency, rounded outwards, and every listing is then checked exactly in the search's currency using the ECB's daily reference rates (cached in MongoDB, refreshed every six hours, with an approximate fallback table if the ECB can't be reached). Phone alerts show the listing's price and, when it differs, roughly what it is in the search's currency, such as “€45 (≈ £39) on Vinted France”.

New searches start from the countries, places and currency used last. Adding items, countries or places to a search fills the new results in quietly, as on a first check, so widening a search doesn't send a burst of older listings.
- **Telegram:** add named destinations with a bot token and numeric chat ID. Open `@BotFather` to create a bot, start a chat with it, then save and test the destination. Several destinations can use different bots or chats. Credentials remain private to the account and are never returned to the browser; editing shows blank replacement fields.

In each search, choose zero, one or several Telegram destinations. New searches enable **In-app notifications** by default; **Email alerts** are optional and require a verified email plus configured SMTP. Leaving Telegram unchecked does not prevent matching listings from appearing in the app. Routes apply to future finds; changing destinations does not replay old matches. Deleting a destination removes it from searches and cancels its pending deliveries. Imported single-bot accounts migrate automatically to a named destination without copying credentials to other users.

Telegram notifications include a product image when available, a caption and listing button; rejected images fall back to text. Delivery is tracked separately for each destination, so a failed bot does not block the others.

## Account, appearance and notifications

The app opens on **Home**: a live radar of your searches, a two-step setup guide for new accounts, the latest finds, and your searches. The Scout logo returns there while you are signed in. Desktop uses a sidebar; phones and tablets use a bottom tab bar with a central **New** button, an alerts bell, and the account menu in the header. Breakpoints and wireframes are in [docs/design-system.md](docs/design-system.md).

The **account menu** (sidebar footer on desktop, avatar on phones) holds the dark-mode switch, **Settings**, **Help & support** and **Log out**. Settings has four sections: appearance, notifications, search preferences and your account. The theme saves to the account; if that fails, the theme stays on the device and a message offers a retry.

Saves, errors and status messages all appear in one place: bottom-right on desktop, under the header on phones and tablets. They leave on their own (errors stay longer), pause while a mouse is over them, and can be dismissed.

**Phone and browser notifications.** In **Settings → Notifications**, **Turn on notifications** asks the browser for permission and subscribes this device to Web Push, so new finds arrive even when Scout is closed. Each notification shows the price, marketplace, search and photo, and opens the listing. **Send a test** checks the device; **Turn off** removes it. Logging out also removes the device. Push needs HTTPS (localhost is fine for development). On iPhone and iPad, notifications work only after **Share → Add to Home Screen**. Phone users see a one-time invitation to install Scout: the browser's install prompt on Android, and the Home Screen steps on iPhone. Without push, notifications still appear while Scout is open.

**Get the app.** In the browser, the top bar shows **Get the app** (the sidebar shows **Install the app** on computers) until Scout is installed on that device. On Android, Chrome, Edge and Samsung Internet tell Scout whether the app is installed, so the button goes as soon as it is installed and returns as soon as it is removed; one tap opens the browser's install prompt. Other Android browsers get the menu steps. iPhone and iPad give websites no way to see Home Screen apps, so the installed app checks in with the account whenever it opens. Safari on the same kind of device then hides the button, and shows it again once the app hasn't opened for 14 days, since it may have been deleted. Computers only see the button where the browser can install apps.

The server creates a VAPID key pair on first use and stores it encrypted in MongoDB, shared by the web and worker containers. To pin your own keys instead, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (generate them with `npx web-push generate-vapid-keys`), and optionally `VAPID_SUBJECT` (a `mailto:` or `https:` contact). Changing keys later means each device has to turn notifications on again.

The **Alerts** page keeps new finds and unread state in your account. **Phone and browser notifications** in Settings turns push off for every device at once. **Telegram and email alerts** pauses external delivery while the Alerts page keeps updating. A quiet first scan fills Finds without alerting by default. Choose **Include existing matches in my first alerts** on a search to change that behavior.

## Email and recovery

Set these values in the ignored `.env` to enable email verification, password-reset links and optional product alerts:

```dotenv
SMTP_HOST=smtp.zoho.eu
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=no-reply@flow-solutions.xyz
SMTP_PASSWORD=your-smtp-password
MAIL_FROM=no-reply@flow-solutions.xyz
```

Use your provider’s authenticated SMTP account and an allowed sender address. Port 587 requires STARTTLS; for implicit TLS, usually port 465, set `SMTP_SECURE=true`. `APP_URL` must point to the app’s reachable browser URL, and Docker’s public origin is `DOCKER_APP_URL`. Restart the app after changing environment values. Without SMTP, sign-up (with a recovery key), login, in-app alerts and Telegram still work; email delivery remains unavailable.

With SMTP configured, sign-up works the way most sites do. The account waits until its owner opens the link in the confirmation email; that link signs them in, and logging in before then explains why and offers **Send a new link**. Every answer is the same whether or not the address already has an account: an existing owner receives a “You already have a Scout account” email with login and reset links instead. Signing up again for an unconfirmed address replaces its password, so whoever owns the inbox decides it. The last five confirmation links all work for 24 hours from the newest, and once one is used none do.

**Forgot password?** on the login page emails a reset link that works once, for one hour, and gives the same answer for unknown addresses. Choosing a new password logs in on that device, logs out every other one, and confirms the address if it was still waiting. When email can't be used (the account has no address, or the server has no SMTP), the link goes to a configured, verified **private** Telegram recovery destination instead (Connections → Telegram); groups and channels may receive product alerts but never reset links. Accounts made with a recovery key (imported accounts, or sign-ups on a server without SMTP) can still use it from the same page; it works once and is replaced on use and on password changes.

In Settings, a user can change their email by confirming their current password. The new address must be confirmed before email alerts go to it, links sent to an earlier address stop working, and alerts queued for the old address are cancelled. Changing the password logs out other devices.

Sessions last 30 days from the last visit; using Scout renews them at most once a day.

## Tests

```bash
npm test
npm run test:python
npm run build
npx playwright install chromium  # first browser installation only
npm run test:e2e
```

The Node tests use a real, temporary MongoDB instance (`mongodb-memory-server`), not a mocked repository. Its first run downloads a MongoDB binary into `/tmp/scout-mongodb-binaries` (override `MONGOMS_DOWNLOAD_DIR` if desired). Each test database needs about 300 MB in the system temporary folder; where `/tmp` is a small RAM disk, point `TMPDIR` at a disk folder whose path has no dot-folders (for example `TMPDIR=/var/tmp/scout-tests npm test`), since Express won't serve files from those. Tests require permission to open local ports. Browser journeys run the compiled app on port 3100 against their own temporary database; marketplace, Telegram, email and browser/OS notification edges use deterministic fixtures. They cover desktop and mobile email sign-up and confirmation, logging in back to the page that asked, forgotten-password links, password changes, reloading into a new version after a deploy, search lifecycle, private Telegram routing, matches, Connections and notification preferences, with user-facing selectors and observable outcomes. The regression checks also cover bulk notification reads, failed requests and retries, account-menu keyboard behavior, silent theme persistence, and denied/dismissed notification permission. A real Vite-proxy integration test exercises account writes while confirming cross-site requests are rejected. No arbitrary sleeps or retry-to-pass settings are used.

Live checks are optional and never run as part of the automated suite. Put temporary `CHECK_LOGIN` (email or username) and `CHECK_PASSWORD` values in the ignored `.env`, then remove them when finished. Existing `IMPORT_USERNAME` / `IMPORT_PASSWORD` values remain supported as a fallback.

```bash
npm run check:live
# Login and real Vinted/eBay/Facebook connection checks; no test-message sends.

npm run check:live -- --send-tests
# Also sends ONE REAL Telegram test to EACH saved destination.

npm run check:live -- --scan-and-queue
# Also scans one eligible active search. This can queue real email/Telegram
# product alerts, which an already-running worker may deliver immediately.

npm run check:live -- --send-tests --scan-and-queue
# Explicitly perform both actions above.

npm run check:live -- --browser-only
# Inspect the compiled app using the real account, on desktop and mobile.
```

Browser checks require a current `npm run build` and installed Playwright Chromium. They start a temporary loopback API without a worker, check login (email or username in the Email field), existing searches, masked credentials in Connections, private recovery choices, account preferences, notifications and matching listings. They do not save settings/search changes or send tests. Login/logout, rate limits and idempotent account migrations still touch the real database. Preview screenshots contain private account content and are stored under ignored `data/` with owner-only permissions. The scripts log only status/count summaries, never returned account objects, destination names, credentials or raw provider errors.

Never point ordinary automated tests at your production database. External delivery is at-least-once: if a message succeeds remotely but its acknowledgement/database update is lost, a retry can duplicate it. Routine rescans and concurrent workers deduplicate deliveries per product and destination.

## Source map

| Location | Purpose |
| --- | --- |
| `src/` | React pages, mobile layouts, lazy motion and reusable UI |
| `server/app.js` | Validated HTTP API, cookie sessions, CSRF protection and rate limiting |
| `server/worker.js` | Search scheduling, MongoDB leases and notification retries, including Web Push |
| `server/push.js` | VAPID keys, push-service allowlist, subscription validation and push payloads |
| `public/sw.js`, `public/manifest.webmanifest`, `public/offline.html` | Service worker for push, notification clicks and the offline page; installable app manifest |
| `server/integrations.js` | Bounded Python bridge and Telegram transport |
| `server/mailer.js` | SMTP delivery, verification/reset emails and product alert formatting |
| `server/logger.js` | Allowlisted operational events, stdout and bounded rotating files |
| `server/telegram-bots.js` | Private bot migration, credential storage and public masked status |
| `listing_monitor/bridge.py` | Per-user adapter/filter/translation execution |
| `listing_monitor/marketplaces/facebook.py` | Facebook Marketplace from its public search page, with the place check |
| `scripts/` | Explicit profile import and live validation |
| `tests/` | Account, isolation, worker, import, adapter and browser behavior tests |
| `docs/design-system.md` | Tokens, breakpoints, components and wireframes for the app UI |
| `docs/legacy-monitor.md` | Historical standalone Python CLI reference |

The Python CLI still works independently, but its file-based history is separate from the web application's MongoDB records. Stop an old single-user monitor before enabling the same searches in the web app, to avoid two independent alert streams. Existing legacy JSON listing history is not automatically imported.

The visual direction was informed by [MotionSites](https://motionsites.ai/) and the FlowSolutions references. Photography and the local font are credited in [docs/landing-assets.md](docs/landing-assets.md); demo listings are illustrative. Motion respects the device setting through [MotionConfig](https://motion.dev/docs/react-motion-config). A shared MongoClient uses the driver's [connection pool](https://www.mongodb.com/docs/drivers/node/current/connect/mongoclient/).

## Support and delivery

`/support` is available before login, and as **Help & support** in the account menu. Messages go only to **hello@flow-solutions.xyz**, from **no-reply@flow-solutions.xyz**, with the customer's email as Reply-To. The confirmation includes a ticket reference and means the request is saved for delivery.

Tickets are persisted in MongoDB, delivered by a separate worker loop, and retried with backoff after SMTP failures. Retries of the same browser submission reuse the ticket; simultaneous workers use a delivery lease. As with SMTP generally, a connection loss after remote acceptance can cause a duplicate on retry; a stable Message-ID helps receivers identify it. Tickets expire from the app database after 90 days; mailbox retention is separate. Keep the `worker` container running on the server. Request validation, same-origin protection and per-IP/per-email limits apply to the public form. If SMTP is unconfigured, the form gives the direct support email instead of claiming success.

HTML and the service worker revalidate on each load, hashed assets cache for a year, and Express compresses static text responses. Authenticated APIs remain `no-store`. Landing, app, settings, support and motion code load separately; fonts, logos and photos are served locally.

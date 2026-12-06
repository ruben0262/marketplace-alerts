# Scout app design system

The signed-in app (`/app`), the account pages (`/login`, `/signup`, `/support`) and the public landing page (`/`). Everything below is implemented in `src/app.css` and the components in `src/ui.jsx` and `src/markets.jsx`. The landing page uses the same tokens, buttons, radar, flags and brand logos; only its layout lives in `src/landing.css`.

## Principles

1. **Familiar first.** Use the patterns people already know from shopping and messaging apps: a bottom tab bar on phones, a sidebar on desktop, cards for things you own (searches), rows for lists (alerts, destinations, settings), and switches for on/off.
2. **Pictures before words.** Marketplace logos, product photos, flags, status icons and the radar say what something is. Text is for what the picture can't say.
3. **One accent.** Orange marks the next action and where you are. Status has its own colours, so state reads without words.
4. **Flat.** No accent bars on container edges, no nested cards, no decorative pills. Containers are a white surface with a 1px line, and sections are separated by space or a single divider. The one exception is the country map, where each tile's bottom edge carries its region's tint, because there it is the legend.
5. **One place for messages.** Every save, error and status update is a toast in the same spot, and it clears itself.

## Tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#f6f5f3` | `#111113` | Page ground |
| `--surface` | `#ffffff` | `#1a1a1d` | Cards, panels, sidebar |
| `--surface-2` | `#f1f0ee` | `#232327` | Icon tiles, hover, placeholders |
| `--line` / `--line-strong` | `#e7e5e2` / `#d4d1cc` | `#2a2a2f` / `#3c3c43` | Dividers / input and button borders |
| `--ink` / `--ink-2` / `--ink-3` | `#18181b` / `#55555c` / `#6b6b72` | `#f4f4f5` / `#b8b8c0` / `#9a9aa3` | Text: primary / secondary / supporting |
| `--accent` | `#cf4a0e` (white text, 4.5:1) | `#ff7433` (dark text) | Primary buttons, current nav item, focus ring |
| `--brand` | `#ff7433` | `#ff7433` | Logo dot and radar only |
| `--good` / `--warn` / `--bad` | green / amber / red | lighter tints | Status, with matching `-soft` grounds |
| `--feature` | `#1c1c1f` | `#1f1f23` | The dark radar card on Home |
| `--telegram` | `#229ed9` | `#229ed9` | Telegram avatars and guide icons |
| `--region-uk` / `-west` / `-east` | `#2563eb` / `#0d9488` / `#9333ea` | `#60a5fa` / `#2dd4bf` / `#c084fc` | Country map and region switches only. They say which region a country belongs to; selection is still orange. |

**Type.** DM Sans (`Scout Sans`) throughout. Page titles are 26–34px (fluid), section titles 19–20px, card titles 16–17px, body 15–16px, supporting text 14px, small text 13px. Nothing is below 13px except the 12px tab-bar labels. Inputs are 16px, so iOS doesn't zoom.

**Shape.** Radius is 20px for cards and panels, 14–16px for inner tiles, and 12px for inputs and buttons. The Home and editor cards use full-bleed photos.

**Touch.** Buttons are at least 44px tall (36px for `small`), inputs are 48px, tab-bar items are 64px high, and icon buttons are 40px.

**Motion.** One fade and rise per page (`fade` in `ui.jsx`). Toasts slide in, and the radar sweeps when searches are live. Everything respects reduced motion.

## Breakpoints

| Width | Name | Layout |
| --- | --- | --- |
| < 480px | Phone | One column. Top bar with logo, alerts bell and avatar. Bottom tab bar: Home · Searches · **New** · Finds · Connections. Find and idea rows scroll sideways. |
| 480–639px | Large phone | Same, with wider sideways cards (46% / 34%). |
| < 640px | — | Dialogs become bottom sheets. At most two toasts show, under the header. |
| 640–1023px | Tablet | Same navigation. Grids go to 3 columns, setting rows put the control on the right, and toasts sit top-right. |
| ≥ 1024px | Desktop | A fixed 248px sidebar with the logo, **Install the app** (only where the browser can install it), nav and the account menu. The top bar and tab bar are hidden. Content column up to 1120px. Home shows 6 latest finds in a row and Finds has 4 columns. Two-column searches, an editor with a sticky summary, Settings with a section index. Toasts sit bottom-right. |
| ≥ 1280px | Wide | A 264px sidebar and more generous page padding. |

The editor (`/app/searches/new` and `…/edit`) hides the tab bar on phones, so its Cancel / Start scouting buttons have the bottom of the screen to themselves.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| `PageHeader` | Every page | Title, one line of description, at most one primary action (hidden on phones when the tab bar's **New** does the same job). |
| `SectionHeader` | Home | Title and a "See all" style text link. |
| `Status` | Searches, connections, devices | Icon plus word, in status colour. Never colour alone. |
| `Switch` | Settings, editor | Native checkbox with `role="switch"`. The whole row is the hit area. |
| `Segmented` | Finds | Marketplace filter (`aria-pressed` buttons). |
| `MatchCard` | Home, Finds | Photo first, then price, title, age, size and search. Falls back to the marketplace logo. |
| `Dialog` / `ConfirmDialog` | Deletes, install | Native `<dialog>`. A bottom sheet on phones. |
| `EmptyState` | Lists | Icon, one sentence, one action. |
| Toasts (`toast.jsx`) | Global | Success 4s, info 5s, warning 7s, error 8s. Same messages are merged, at most three show, and they pause under a mouse or focus. The theme-retry warning stays until acted on. Errors use `role="alert"`, the rest `role="status"`. |
| `InstallSheet` | Phones | Once a fortnight: install (Android), Home Screen steps (iPhone), or turn on notifications (installed app). |
| `GetAppButton` | Top bar, sidebar | In the browser until Scout is installed on this device: a tinted pill in the top bar (icon only under 360px), outlined in the sidebar where a tint marks the current page. Opens the browser's install prompt, or the iPhone or Android steps. |
| `CountryPicker` | Editor | Three region switches (`role="checkbox"`, `aria-checked` true / false / mixed) over a 6 × 7 tile map of the 23 Vinted countries (`role="checkbox"` per tile, named after the country, in reading order). Selected tiles are orange with a check. The last country can't be cleared; an info toast says why. |
| `EbaySitePicker` | Editor | Flag chips for the six eBay sites. At least one stays selected. |
| `CurrencySelect`, `ConversionNote` | Editor | The budget's currency, and one line saying what the budget is in the other currencies the search meets, at today's rate. |
| `Flag` | Editor, Connections, landing | Simplified flags for all 23 countries (stripes and crosses, no coats of arms). |

## Wireframes

### App shell

```
DESKTOP ≥1024                                   PHONE <640
┌────────────┬──────────────────────────────┐   ┌──────────────────────────┐
│ ◉ scout.   │                              │   │ ◉ scout. [Get app] 🔔⁵ (R)│ ← top bar, [Get the app] in the browser
│[⤓ Install ]│  Page title                  │   ├──────────────────────────┤
│ ⌂ Home     │  One line of description     │   │ Page title               │
│ ⌕ Searches │                              │   │ One line of description  │
│ ▢ Finds    │  ┌────────────────────────┐  │   │                          │
│ 🔔 Alerts 5│  │ content                │  │   │ content                  │
│ ⏚ Connect. │  │                        │  │   │                          │
│            │  └────────────────────────┘  │   │                          │
│            │                ┌──────────┐  │   ├──────────────────────────┤
│            │                │ ✓ Saved  │  │   │ ⌂    ⌕    [＋]   ▢    ⏚   │ ← tab bar
│ (R) name ⇅ │                └──────────┘  │   │Home Search New Finds Conn│
└────────────┴──────────────────────────────┘   └──────────────────────────┘
  account menu opens upward; toasts bottom-right   toasts drop in under the top bar
```

Account menu: name and email, then Dark mode (switch), Settings, Help & support, and Log out.

### Home

```
DESKTOP                                              PHONE
Good morning, Sam                    [＋ New search]   Good morning, Sam
┌──────────────────────────────────────────────────┐ ┌────────────────────────┐
│ (radar)  ● Live                                  │ │ (radar) ● Live         │
│          Watching 2 searches                     │ │ Watching 2 searches    │
│          Last check just now                     │ │ Last check just now    │
│ ──────────────────────────────────────────────── │ │ ────────────────────── │
│ Finds 7        Alerts sent 3        Searches 2/3 │ │ Finds 7  Alerts 3  2/3 │
└──────────────────────────────────────────────────┘ └────────────────────────┘
┌ Finish setting up            1 of 2 done ▓▓▓░░░ ┐ ┌ Finish setting up  1/2 ┐
│ ✓ Create your first search                       │ │ ✓ First search         │
│ 🔔 Get alerts on your phone           [Turn on]  │ │ 🔔 Alerts on phone [On]│
└──────────────────────────────────────────────────┘ └────────────────────────┘
Latest finds                               See all   Latest finds      See all
[img][img][img][img][img][img]   ← 6 across ≥1024    [img] [img] [im→  swipe
 £28   £45   £30  …                                   £28   £45
Your searches                               Manage   Your searches      Manage
┌ [Vinted] Vintage jacket   Vinted UK      ✓ Active ›┐ ┌[V] Vintage jacket   › ┐
├ [Vinted] 35mm film camera Vinted UK, …   ✓ Active ›┤ │    ✓ Active           │
└───────────────────────────────────────────────────┘ └───────────────────────┘
```

A new account with no searches sees **Start with an idea** (three photo cards that prefill the editor) instead of Latest finds.

### My searches

```
DESKTOP (2 columns)                                 PHONE (1 column)
My searches                          [＋ New search]  My searches
┌──────────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐
│ Vintage jacket   Active ●━│ │ 35mm film camera Paused━○│ │ Vintage jacket  ●━   │
│ [Vinted] £ Up to 50 ⏱ 24h │ │ [Vinted] £ Up to 100 │ │ [V] Up to 50  24h    │
│ Alerts 🔔 Scout app ✈ Me  │ │ Alerts 🔔 Scout app   │ │ 🔔 Scout app  ✈ Me    │
│ ✓ 3 matches from 42 · 2m │ │ ○ Paused             │ │ ✓ 3 matches · 2m ago │
│ ▢ See finds     ↻  ✎  🗑  │ │ ▢ See finds   ↻ ✎ 🗑 │ │ See finds    ↻ ✎ 🗑  │
└──────────────────────────┘ └──────────────────────┘ └──────────────────────┘
```

A search is named by what it looks for, exactly as typed; the card shows it with a capital first letter (CSS only), and messages quote it: “vintage jacket” is paused.

### New / edit search

```
DESKTOP (form + sticky summary)                     PHONE (form only, no tab bar)
← My searches                                        ← My searches
New search                                           New search
┌ What are you looking for? ───────┐ ┌ (phone mock) ┐ ┌ What are you looking for┐
│ Search for [jacket, bomber jack…]│ │ Scout   now  │ │ [jacket, bomber jacket] │
│ Separate items with commas…      │ │ Jacket       │ │ 2 items: (jacket)(bomb…)│
│ 2 items: (jacket) (bomber jacket)│ │ Under £50 on │ └─────────────────────────┘
│                                  │ │ Vinted for … │
└──────────────────────────────────┘ ├──────────────┤ ┌ Where should Scout look ┐
┌ Where should Scout look? ────────┐ │ Items      2 │ │ [Vinted ✓]              │
│ [Vinted ✓ 23 countries] [eBay ○] │ │ Where  Vinted│ │ [eBay ○]                │
│ Vinted countries                 │ │  in the UK…  │ │ Vinted countries        │
│ ┌ ■ United Kingdom ┐ ┌ map ────┐ │ │ Budget ≤ £50 │ │ [■ United Kingdom 1/1]  │
│ │   1 of 1         │ │   SE FI │ │ │ Listed  24h  │ │ [■ Western Europe 13/13]│
│ ├ ■ Western Europe ┤ │IE GB DK │ │ │ Checks  2min │ │ [□ Eastern Europe 0/9]  │
│ │   13 of 13       │ │ NL DE PL│ │ │ Alerts to …  │ │ ┌ map, 6 columns ─────┐ │
│ ├ □ Eastern Europe ┤ │ FR BE … │ │ └──────────────┘ │ │ tiles ≥ 50px tall   │ │
│ │   0 of 9         │ │ …    GR │ │                  │ └─────────────────────┘ │
│ └──────────────────┘ └─────────┘ │                  │ 14 of 23 · the UK and … │
│ 14 of 23 · Searching the UK and… │                  │ eBay sites (UK)(Germany)│
│ eBay sites  (🇬🇧 UK) (🇩🇪 Germany)… │                  └─────────────────────────┘
└──────────────────────────────────┘                  ┌ Price and age ──────────┐
┌ Price and age ───────────────────┐                  │ [Currency £ · GBP     ] │
│ [£ · GBP ▾] [Min]   [Max]        │                  │ [Min]  [Max]            │
│ Converted at today's rate: £50 ≈ │                  │ Converted… £50 ≈ €58    │
│ €58 ≈ DKK 434 ≈ SEK 640.         │                  │ (1h)(6h)(24h)(3d)…      │
│ (1h)(6h)(24h)(3d)(7d)(Any)       │                  │ ⚙ More precise filters ⌄│
│ ⚙ More precise filters        ⌄  │                  └─────────────────────────┘
└──────────────────────────────────┘
┌ How should we tell you? ─────────┐                   ┌ How should we tell you? ┐
│ 🔔 In-app notifications     ●━   │                   │ 🔔 In-app          ●━   │
│ ✉ Email alerts              ━○   │                   │ ✉ Email            ━○   │
│ ✈ Telegram chats  [☑ My phone]   │                   │ ✈ [☑ My phone]          │
│ Include existing matches    ━○   │                   │ Include existing   ━○   │
└──────────────────────────────────┘                   └─────────────────────────┘
  ▲ When editing: “Saving removes this search's finds from the places you took out.”
                 [Cancel] [Save search]                [Cancel] [Save search]
```

There is no name field: the words in **Search for** are the search's name. When an edit narrows where a search looks (countries, places, marketplaces) or its budget, a note in the warning colour above the buttons says which finds saving will clear, and the toast after saving says how many went.

The map's tiles are placed by `tile: [column, row]` in `shared/markets.js`, so adding a country there adds it to the map, the region switches, Connections and the landing page. The currency follows the chosen countries (their one shared currency, otherwise pounds when the UK is included, otherwise euros) until someone picks one. New searches start from the last search's countries and currency.

### Alerts

```
Alerts                                   [✓✓ Mark all as read]
┌ 🔔 Don't miss the next one. Turn on notifications…   [Turn on] ┐  ← until this device is on
Today
┌──────────────────────────────────────────────────────────────┐
│ ● [img] Levi's trucker jacket                 Just now    ✓  │  ← unread: dot, bold, ✓ button
│         £30 on Vinted for vintage jacket                     │
├──────────────────────────────────────────────────────────────┤
│   [img] Olympus Trip 35 with case             2 h ago        │  ← read
│         £60 on Vinted for Film camera                        │
└──────────────────────────────────────────────────────────────┘
Yesterday
…                                          [Show older alerts]
                    Notification settings
```

On phones the title clamps to two lines and the detail wraps to two lines. The time stays top-right.

### Connections

```
Connections
┌────────────────┬────────────────┬────────────────┐   ← tabs; phones: logo above name
│ [Vinted] Vinted │ [ebay] eBay    │ [✈] Telegram   │
│ ● Ready         │ ● Ready        │ ● 1 chat       │
└────────────────┴────────────────┴────────────────┘
VINTED / EBAY PANEL                          TELEGRAM PANEL
┌──────────────────────────────────────┐     ┌──────────────────────────────────────┐
│ [logo] ✓ Connected · 2 min ago       │     │ Get new finds in any Telegram chat…  │
│        [Test connection]             │     │ ──────────────────────────────────── │
│ Included with Scout, no Vinted       │     │ (M) My phone            ✓ Verified   │
│ account needed. Pick the countries…  │     │     Private chat                     │
│ United Kingdom  1 country            │     │     [Send test message] Edit Delete  │
│ (🇬🇧 United Kingdom)                   │     │ ──────────────────────────────────── │
│ Western Europe  13 countries         │     │ [＋ Add Telegram destination]        │
│ (🇮🇪 Ireland) (🇫🇷 France) (🇧🇪 Belgium)…│     └──────────────────────────────────────┘
│ Eastern Europe  9 countries          │
│ (🇵🇱 Poland) (🇱🇹 Lithuania) …          │
└──────────────────────────────────────┘
```

There is nothing to enter for a marketplace: Vinted needs no account and eBay runs on the server's keys. Without those keys the eBay tab reads "Not available" and its test button is disabled. The test searches one country.

### Settings

```
DESKTOP                                         PHONE
Settings                                        Settings
Appearance        ┌ Appearance ──────────────┐  ┌ Appearance ────────────┐
Notifications     │ [Light ▣]  [Dark ▣]      │  │ [Light]  [Dark]        │
Search prefs      └──────────────────────────┘  └────────────────────────┘
Your account      ┌ Notifications ───────────┐  ┌ Notifications ─────────┐
(sticky index)    │ [💻] This device  ● On   │  │ [📱] This phone  ● Off │
                  │      [Send a test] Off   │  │ [Turn on notifications]│
                  │ Phone and browser   ●━   │  │ Phone and browser  ●━  │
                  │ Telegram and email  ●━   │  │ Telegram and email ●━  │
                  └──────────────────────────┘  └────────────────────────┘
                  ┌ Search preferences ──────┐  ┌ Search preferences ────┐
                  │ Check every [2 min ⌄]    │  │ …                      │
                  │ Translate           ━○   │  └────────────────────────┘
                  │ ⚙ Advanced            ⌄  │  ┌ Your account ──────────┐
                  │           [Save prefs]   │  │ ✉ Email    ⚠ Not verif.│
                  └──────────────────────────┘  │ [Change email]         │
                  ┌ Your account ────────────┐  │ 🔑 Password            │
                  │ ✉ Email        ✓ Verified│  │ [Change password]      │
                  │ 🔑 Password  [Change]    │  │ 🛡 Password recovery   │
                  │ 🛡 Password recovery      │  └────────────────────────┘
                  └──────────────────────────┘
```

### Account pages

`/login`, `/signup`, `/forgot-password`, `/reset-password` and `/verify-email` share one layout: on desktop a dark panel of example finds on the left and a 400px card on the right; on phones the card alone. Each page has one heading, one short line under it, one form and one primary button, then a single text link to the other page.

```
Log in                              Create your account              Check your email
Welcome back. Your searches…        Free, and ready in a minute.     ✉ We sent a link to sam@…
[Email          ]                   [Email           ]               Open it to finish creating
[Password       ]  Forgot password? [Password        ] At least 10   your account.
[      Log in      ]                [Confirm password]               Nothing there after a minute?
New to Scout? Create an account     [ Create account ]               [ Send a new link ]
                                    Already have an account? Log in  Use a different email
```

After a form is sent, **Check your email** replaces it and its heading takes focus. Logging in to an account that isn't confirmed shows the same screen titled **Confirm your email first**. The confirmation link signs in and opens Home with “Your email is confirmed.”; a spent or expired link says **That link didn't work** and offers a new one. **Choose a new password** says up front that other devices will be logged out. Errors use the form's alert line: “Incorrect email or password.”, “The two passwords aren't the same.”

### Landing page

Every title is two beats on two lines, the second in the accent colour. Each section has one line under its title; details live in the questions. There are no pill badges or tick lists.

```
DESKTOP (≥1024)                                            PHONE (<640)
[scout.]  How it works · Questions        [☾][Log in][Start free]   [scout.] [Log in][Start free]
┌──────────────────────────────────┐   ┌──────────┐         Find it
│ Find it                          │   │ Saturday │         first.            (h1, up to 132px)
│ first.            (accent)       │   │   9:41   │         Instant alerts for new listings
│ Instant alerts for new listings  │   │ [notice] │         on Vinted, eBay and Facebook…
│ on Vinted, eBay and Facebook…    │   │ [notice] │         Tell Scout what you're after…
│ Tell Scout what you're after…    │   │ [notice] │         [Start free →] [How it works]
│ [Start free →] [How it works]    │   └──────────┘         (phone)
└──────────────────────────────────┘
Three steps. / No more refreshing.   3 step cards (editor · radar · notice)    stacked
One search. / All of Europe.         one line │ country map                  line, then map
Questions? / Answered.               6 questions                             same
Stop refreshing. / Start finding.    dark closing card, one button           same
```

Tablets (640–1023) keep the phone below the hero copy and widen the grids. Example figures on the landing page (prices, conversions) are illustrative and use the same wording as real alerts, for example "€45 (≈ £39) on Vinted France".

## Checking changes

- `npx playwright test` runs every journey on a 1440px desktop and an iPhone 13. Each journey checks that the page never scrolls sideways.
- Look at both themes, and at 390px, 768px and 1440px wide, before shipping a visual change.

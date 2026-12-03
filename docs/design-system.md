# Scout app design system

The signed-in app (`/app`) and the account pages (`/login`, `/signup`, `/support`). The public landing page has its own styles in `src/landing.css`. Everything below is implemented in `src/app.css` and the components in `src/ui.jsx`.

## Principles

1. **Familiar first.** Use the patterns people already know from shopping and messaging apps: a bottom tab bar on phones, a sidebar on desktop, cards for things you own (searches), rows for lists (alerts, destinations, settings), and switches for on/off.
2. **Pictures before words.** Marketplace logos, product photos, flags, status icons and the radar say what something is. Text is for what the picture can't say.
3. **One accent.** Orange marks the next action and where you are. Status has its own colours, so state reads without words.
4. **Flat.** No accent bars on container edges, no nested cards, no decorative pills. Containers are a white surface with a 1px line, and sections are separated by space or a single divider.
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
| ≥ 1024px | Desktop | A fixed 248px sidebar with nav, an install link and the account menu. The top bar and tab bar are hidden. Content column up to 1120px. Home shows 6 latest finds in a row and Finds has 4 columns. Two-column searches, an editor with a sticky summary, Settings with a section index. Toasts sit bottom-right. |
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

## Wireframes

### App shell

```
DESKTOP ≥1024                                   PHONE <640
┌────────────┬──────────────────────────────┐   ┌──────────────────────────┐
│ ◉ scout.   │                              │   │ ◉ scout.         🔔⁵  (R) │ ← top bar
│            │  Page title                  │   ├──────────────────────────┤
│ ⌂ Home     │  One line of description     │   │ Page title               │
│ ⌕ Searches │                              │   │ One line of description  │
│ ▢ Finds    │  ┌────────────────────────┐  │   │                          │
│ 🔔 Alerts 5│  │ content                │  │   │ content                  │
│ ⏚ Connect. │  │                        │  │   │                          │
│            │  └────────────────────────┘  │   │                          │
│            │                ┌──────────┐  │   ├──────────────────────────┤
│ ⤓ Install  │                │ ✓ Saved  │  │   │ ⌂    ⌕    [＋]   ▢    ⏚   │ ← tab bar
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
┌ [Vinted] Weekend jacket  vintage jacket  ✓ Active ›┐ ┌[V] Weekend jacket   › ┐
├ [Vinted] Film camera     35mm film…      ✓ Active ›┤ │    ✓ Active           │
└───────────────────────────────────────────────────┘ └───────────────────────┘
```

A new account with no searches sees **Start with an idea** (three photo cards that prefill the editor) instead of Latest finds.

### My searches

```
DESKTOP (2 columns)                                 PHONE (1 column)
My searches                          [＋ New search]  My searches
┌──────────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐
│ Weekend jacket   Active ●━│ │ Film camera  Paused ━○│ │ Weekend jacket  ●━   │
│ vintage jacket           │ │ 35mm film camera     │ │ vintage jacket       │
│ [Vinted] £ Up to 50 ⏱ 24h │ │ [Vinted] £ Up to 100 │ │ [V] Up to 50  24h    │
│ Alerts 🔔 Scout app ✈ Me  │ │ Alerts 🔔 Scout app   │ │ 🔔 Scout app  ✈ Me    │
│ ✓ 3 matches from 42 · 2m │ │ ○ Paused             │ │ ✓ 3 matches · 2m ago │
│ ▢ See finds     ↻  ✎  🗑  │ │ ▢ See finds   ↻ ✎ 🗑 │ │ See finds    ↻ ✎ 🗑  │
└──────────────────────────┘ └──────────────────────┘ └──────────────────────┘
```

### New / edit search

```
DESKTOP (form + sticky summary)                     PHONE (form only, no tab bar)
← My searches                                        ← My searches
New search                                           New search
┌ What are you looking for? ───────┐ ┌ (phone mock) ┐ ┌ What are you looking for┐
│ Search for  [vintage jacket    ] │ │ Scout   now  │ │ [vintage jacket       ] │
│ Search name [Weekend jacket    ] │ │ Vintage jack…│ │ [Weekend jacket       ] │
└──────────────────────────────────┘ │ Under 50 on  │ └─────────────────────────┘
┌ Where should Scout look? ────────┐ │ Vinted for … │ ┌ Where should Scout look ┐
│ [Vinted ✓ Ready] [eBay 🔒 Add keys]│ ├──────────────┤ │ [Vinted ✓] [eBay 🔒]    │
└──────────────────────────────────┘ │ Looking on V.│ └─────────────────────────┘
┌ Price and age ───────────────────┐ │ Budget  ≤ 50 │ ┌ Price and age ──────────┐
│ [Min] [Max]                      │ │ Listed  24h  │ │ [Min]  [Max]            │
│ (1h)(6h)(24h)(3d)(7d)(Any)       │ │ Checks  2min │ │ (1h)(6h)(24h)(3d)…      │
│ ⚙ More precise filters        ⌄  │ │ Alerts to …  │ │ ⚙ More precise filters ⌄│
└──────────────────────────────────┘ └──────────────┘ └─────────────────────────┘
┌ How should we tell you? ─────────┐                   ┌ How should we tell you? ┐
│ 🔔 In-app notifications     ●━   │                   │ 🔔 In-app          ●━   │
│ ✉ Email alerts              ━○   │                   │ ✉ Email            ━○   │
│ ✈ Telegram chats  [☑ My phone]   │                   │ ✈ [☑ My phone]          │
│ Include existing matches    ━○   │                   │ Include existing   ━○   │
└──────────────────────────────────┘                   └─────────────────────────┘
                 [Cancel] [Start scouting]             [Cancel] [Start scouting]
```

### Alerts

```
Alerts                                   [✓✓ Mark all as read]
┌ 🔔 Don't miss the next one. Turn on notifications…   [Turn on] ┐  ← until this device is on
Today
┌──────────────────────────────────────────────────────────────┐
│ ● [img] Levi's trucker jacket                 Just now    ✓  │  ← unread: dot, bold, ✓ button
│         £30 on Vinted for Weekend jacket                     │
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
│ ● Ready         │ ● Not set up   │ ● 1 chat       │
└────────────────┴────────────────┴────────────────┘
VINTED / EBAY PANEL                          TELEGRAM PANEL
┌──────────────────────────────────────┐     ┌──────────────────────────────────────┐
│ [logo] ✓ Connected · 2 min ago       │     │ Get new finds in any Telegram chat…  │
│        [Test connection]             │     │ ──────────────────────────────────── │
│ (keys, eBay only)                    │     │ (M) My phone            ✓ Verified   │
│ Countries to search                  │     │     Private chat                     │
│ [🇬🇧 UK ✓] [🇫🇷 France] [🇩🇪 Germany]… │     │     [Send test message] Edit Delete  │
│ ⚙ Advanced settings (proxy)       ⌄  │     │ ──────────────────────────────────── │
│              [Disconnect] [Save]     │     │ [＋ Add Telegram destination]        │
└──────────────────────────────────────┘     └──────────────────────────────────────┘
```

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

## Checking changes

- `npx playwright test` runs every journey on a 1440px desktop and an iPhone 13. Each journey checks that the page never scrolls sideways.
- Look at both themes, and at 390px, 768px and 1440px wide, before shipping a visual change.

# Daybreak

A minimal multi-window desktop browser built on Electron's BaseWindow and
WebContentsView APIs — frameless windows with a custom tab strip and
address bar, real per-tab browsing contexts (not iframes), a small set of
internal pages (bookmarks, history, downloads, settings, apps, performance,
about) served from a genuine registered `daybreak://` protocol, and private
(incognito) windows.

---

## Contents

- `package.json` — app manifest, start script, Electron dependency
- `test/preflight.js` — the automated pre-flight as ONE runnable script:
  `node test/preflight.js` re-checks the mechanical failure classes on every
  delivery (syntax, manifest, page rendering, IPC/bridge cross-wiring,
  wiring markers, inline-script parsing, docs rules) and exits non-zero
  on any failure — the terminal-only half of CHECKLIST.md section 0;
  `test/download-queue-test.js` (queue / bandwidth-governor gates) and
  `test/download-verify-test.js` (checksum-verify gates) live beside it,
  so the whole automated suite is the `test/` folder
- `main.js` — main process: window and tab lifecycle (including tab
  groups), layout, ad blocker, downloads (with the turbo segmented
  multi-connection download engine and its probe, resume and sidecar
  bookkeeping, plus the enterprise-grade layer: the download queue, the
  total bandwidth limit, checksum verification, the min-free-space guard,
  file pre-allocation and congestion-aware retries), bookmarks/history/
  settings persistence, JSON export/import
  for bookmarks, history and passwords,
  the password manager, store-change broadcasts that keep the open
  internal pages in sync, the shared page store (cross-page state —
  the Tasks list, the clock style, the weather places, the world-clock
  zones — held in one main-process file and pushed to every open page,
  because `daybreak://` pages are separate origins and can never share
  `localStorage`), all IPC handlers — including the 1.6.0 set: the app
  lock and the Passwords vault lock (salted scrypt hashing, the per-window
  lock cover, the seal on every secret-serving call), the saved-pages
  (offline MHTML) store and the shared currency rates cache
- `preload.js` — context-bridge API exposed to the overlay UI (`window.api`)
- `tab-preload.js` — restricted context-bridge exposed only to internal
  `daybreak://` pages (`window.internalAPI`); regular websites never see it.
  It also relays a bare mousedown from every page so the toolbar can close
  its floating menus when you click the page (see "Why the overlay doesn't
  cover the whole window"), relays submitted logins for the password
  manager's save bar, reports dragged-out links so they open in a new tab,
  carries the error-page actions (retry, accept certificate), the
  export/import actions, the New Tab tile preferences
  (hide/restore/reorder), the shared page store (get / set / push for the
  cross-page state the main process holds) and the store-change notices
  that drive the internal pages' auto-sync, back from and to the main
  process. Since 1.6.0 it also carries the lock/vault actions (state,
  set/remove password, unlock, lock-now), the shared currency rates
  table and the saved-pages (offline) actions
- `pages.js` — HTML generators for the internal pages and apps: new tab (the Vivaldi-style widget board — Time, Weather, Currency, Translate, Recently visited, Recent notes, Tasks, Clipboard history and Frequently visited widgets, plus the page's own background picker: White, Aurora, Black or a custom uploaded picture), bookmarks, history, downloads,
  ad blocker, passwords (with its vault-lock gate), clipboard history, settings, about, apps, notes,
  calendar, weather, time, tasks, currency, saved pages, the app-lock cover, performance, view source, error pages
- `index.html` — the overlay UI itself: tab strip (with tab groups),
  address bar (page-info button, downloads tray button, ad-block shield),
  bookmarks bar, menus, find bar
- `2FA.html` — a self-contained bundled app (local TOTP authenticator),
  served as-is at `daybreak://2FA`; an entry in the Apps hub
- `vendor/` — the Notes app's third-party renderer, packed into ONE
  self-contained file: `notes_render.js` — KaTeX (formulas) + `marked` (the
  GFM parser) as plain scripts, plus a style injector that appends GitHub's
  own markdown stylesheets (light and dark) and the KaTeX stylesheet with
  its 20 woff2 fonts inlined as data URIs to whatever document loads it.
  Served through the whitelisted `daybreak://vendor` route and included in
  the installers; the libraries it was built from are pinned in
  `package.json` devDependencies
- `CHANGELOG.md` — version history

---

## How it works

### Window architecture

Every browser window — normal or private — is a fully self-contained state
object: its own `BaseWindow` (`frame: false`), its own toolbar overlay, its
own tab map and active tab. Nothing browser-related is global, so a private
window and a normal window can live side by side without ever sharing tabs,
sessions, or UI state. A window is a stack of child `WebContentsView`
instances:

- **The overlay** — one `WebContentsView` loading `index.html`, holding
  the entire custom UI (tab strip, address bar, bookmarks bar, menus). It
  is always kept on top in z-order (every tab view is inserted *below* it,
  at index 0, rather than the overlay being raised above them) and normally
  covers only the toolbar strip at the top of the window, not the full page
  area.
- **One WebContentsView per tab** — a real, independent browsing context
  with its own navigation history, not an iframe embedded inside another
  page. Only the active tab's view is given nonzero bounds; inactive tabs
  are resized to zero rather than removed, so they keep running in the
  background.

### Private (incognito) windows

"New private window" in the main menu, or `Ctrl+Shift+N` from anywhere,
opens a whole separate window whose tabs are all private by construction —
there is no per-tab privacy flag anywhere.

- Every tab in a private window uses an in-memory session partition
  (`session.fromPartition` without `persist:`): cookies, cache,
  localStorage and service workers exist only for the current app run and
  are never written to disk.
- Private tabs are never recorded in history, never enter the
  reopen-closed-tab list (`Ctrl+Shift+T` inside a private window is a
  deliberate no-op), and never take part in session restore.
- Downloads made in a private window are tracked for the current session
  (the downloads page still shows them) but are filtered out of
  `downloads.json`.
- Private windows pick their own look: they start dark — the toolbar, the
  menus and every open internal page alike — regardless of the global
  theme, and show a "Private" badge in the tab row. The badge doubles as
  the theme toggle: clicking it (or "Use light theme in this private
  window" in the main menu, visible only in private windows) switches that
  one window to the light look, live and per window, without touching
  normal windows; clicking again brings the dark look back.
- When the **last** private window closes, the in-memory partition is
  wiped immediately (storage data + cache), so the next private window
  starts completely clean.
- The ad blocker and the `daybreak://` protocol handler are attached to
  the private session too — internal pages work identically there.

### Bookmarks bar

The bar behaves like a desktop browser's:

- **Chips are capped at 200px** and the label ellipsizes — a bookmark with
  a very long name can no longer swallow the whole bar. The full URL is
  always available as the chip's tooltip.
- **Left click** navigates the current tab. **Middle click** or
  **Ctrl/Cmd+click** opens the bookmark in a new *background* tab. With no
  active tab, a plain click opens a new tab.
- **Right click** opens a chip menu: Open in new tab, Open in background
  tab, Edit bookmark…, Delete.
- **Right-click the bar itself** (the empty stretch or the placeholder
  text) opens the bar's own menu: Bookmark this tab (greyed out when the
  current tab is the home page or already saved), Show bookmarks bar with
  its current state ticked, New folder… (a small name editor anchored at
  the menu position — the new folder's chip appears on the bar at once),
  and Bookmark manager….
- **Folders** — every folder also appears on the bar as its own chip, with
  a folder glyph instead of a favicon. Clicking a folder chip opens a
  dropdown menu with the folder's bookmarks rendered as the **same chips
  the bar uses** (favicon + label, full URL as the tooltip), an
  "Open all (N)" entry that opens every member as a background tab, and a
  "Manage bookmarks…" entry that jumps to the manager page. Click an
  entry chip to navigate the current tab, Ctrl/Cmd+click for a background
  tab, or right-click it for the same chip menu a bar chip has.
- **Right-click a folder chip** opens the folder's own menu: Open all
  (N) — "Empty folder" when there are no members —, Rename folder… (a
  small name editor anchored under the chip), and Delete folder, which
  only unfiles the members back to the top level, so it needs no
  confirmation.
- **Drag to reorder** — hold a chip, move past a 5px threshold, and the
  bar reorders live under the cursor; the new order is persisted to
  `bookmarks.json` on drop.
- **Drag onto a folder chip to file it** — while a bookmark chip is being
  dragged, the folder chip under the cursor highlights; dropping there
  moves the bookmark into that folder (it leaves the top level and joins
  the folder's menu, and the manager's rail count follows). With a folder
  menu open you can also drop the dragged chip straight into the menu at
  the hovered position.
- **Drag out of a folder** — the entries inside an open folder menu are
  draggable, exactly like the chips on the bar: drag one onto the bar and
  it moves back to the top level at the position where you drop it
  (between any two chips or at the end), drag it onto another folder chip
  to move it across, or hover it back inside the menu to reorder the
  folder's contents. Releasing it anywhere else snaps it back into the
  menu — nothing is lost by a cancelled drag. The bar keeps reordering
  live under the cursor the whole time, and the folder's counts follow on
  the manager page.
- **Edit bookmark…** opens a small dialog anchored under the chip with
  Name and URL fields. The URL is resolved with the same rules as the
  address bar (typing `example.com` becomes `https://example.com`), an
  emptied name falls back to the URL, `Enter` saves and `Escape` cancels.
- The bar is toggled with "Show bookmarks bar" in the main menu; the
  setting applies to every open window.

### Bookmark manager page

`daybreak://bookmarks` manages the same data the bar and the New Tab tiles
show, built as a two-pane layout — a folder rail on the left, the scoped
bookmark list on the right, like a desktop bookmark manager:

- **The folder rail** is the control center: "All bookmarks" and "Top
  level" first, then one entry per folder with its live bookmark count,
  Rename and Delete on hover (deleting a folder moves its bookmarks back
  to the top level, after a confirmation that says so — nothing is ever
  deleted), and a "New folder" button at the bottom. Clicking a rail entry
  scopes the list to it. Folders are one flat level deep (no nesting).
- **Rows read as content** — favicon, title and URL, with the Edit, Move
  and Remove actions revealed on hover instead of a permanent wall of
  buttons.
- **Edit** opens a dialog with Name and URL fields, using the same rules
  as the bar's editor: the URL is resolved like the address bar (typing
  `example.com` becomes `https://example.com`) and an emptied name falls
  back to the URL.
- **Move to folder** — the Move button opens a menu of destinations: the
  top level, any other folder, or "New folder…" (which creates the folder
  and moves the bookmark into it in one step). In the "All bookmarks"
  view a folder tag on each row shows where a bookmark currently lives.
- **Scope** — the rail entry you clicked drives everything: the count,
  Open all in tabs, Sort A→Z and the drag gesture all act on the scope
  you are looking at, and the rail keeps its live counts across scopes.
- **Drag rows to reorder** — the order you set here is the order of the
  bookmarks bar; it persists in
  `bookmarks.json`. Reordering works inside one scope at a time (the top
  level or a single folder — not the mixed "All bookmarks" view, where a
  partial order could scatter rows), and dragging is disabled while the
  sidebar search box has text, so a filtered view can never push hidden
  rows to the end.
- **Drag rows between the rail and the list** — aim a dragged row at a
  rail entry and it lights up: dropping there files the bookmark into
  that folder, or moves it out to the top level, from any scope (the
  mixed "All bookmarks" view included), with a toast naming the
  destination. Dropping on the entry the row already lives in just
  reorders; the folder rail's live counts follow every move.
- **Open all in tabs** opens every bookmark in the current scope as a
  background tab in one go.
- **Sort A→Z** is a one-shot reorder by title (case-insensitive) inside
  the current scope; it uses the same persist path as dragging, so it can
  be undone by hand.
- **Rows behave like bar chips** — click opens the site in the current
  tab, Ctrl+click or middle-click opens it in a background tab, and Remove
  deletes it everywhere at once.
- The page also carries the same **Export JSON / Import JSON** buttons as
  History (see "Exporting and importing data"). An export carries the
  folders along by name, and an import recreates them — rows without a
  folder land at the top level, so flat older files import unchanged.
- Everything on the page **auto-syncs**: a bookmark added with the star
  button, on the bar, in the tiles or in another window — including a
  bookmarked site renaming itself — re-renders the rail and the list
  without a manual reload.

### New Tab widgets: Time, Weather, Currency, Translate, Recently visited, Recent notes, Tasks, Clipboard history

Under the search bar, the New Tab page carries a dashboard of widget
cards (arranged by the user — see the widget board section below). The
page itself opens Vivaldi-style: a quiet hero with just the search field
and an Apps pill — no greeting line, no emblem, nothing that takes up
space without earning it — sitting DOWN the page the way the mainstream
start pages (Vivaldi among them) place theirs (roughly the upper third,
not hugging the window's
top edge), above a compact, balanced card grid whose side margins never
shrink below a real floor and whose cards are all one size class: small
paddings, small headers, bounded bodies.

**Time.** A compact desk clock in the Vivaldi shape with TWO faces and
one shared choice: the dial the card shows — **analog** (a layered
bezel with an inner shadow ring, a raised face plate and a hairline
top-light highlight, a glass glint, sixty minute ticks under heavier
quarters, numerals at 12/3/6/9, and faceted hands WITH a soft drop
shadow under them — raised-metal depth instead of flat sticks — plus a
hairline accent second hand with a ringed counterweight that lands each
second with a tame mechanical tick, no overshoot bounce) or **flip** (a
split-flap clock: the full six-card HH:MM:SS board — the seconds flip
in real cards too, one size quieter than the hour/minute pair — with
every card's two halves animation-locked in sync so the top and bottom
never drift onto different digits — locked even across freezes and
hidden-tab pauses: a page parked mid-flip repaints the pair on its very
next tick — with a crisp ~0.26 s flap so the card rests showing ONE
digit most of every second instead of reading half-changed, and with a
row that can never overflow the widget: the clock keeps its size while
the date + AM/PM column flexes down with an ellipsis). The little
switch button on the card header (and the same toggle in the Time app)
flips between them; the choice persists and applies to BOTH the widget
and the Time app — flipping it in either place re-styles the other
instantly through the shared page store push (each page is its own
origin, so a localStorage value could never carry between them). The
analog mode also shows the
digital `H:MM AM/PM` readout and the short date, and — when the Time
app has world clocks saved — up to four of those cities with their live
times underneath; both faces read the same configuration the Time app
edits. The tick runs once a second but the page owns NO timer while
hidden (the interval is cancelled, not merely short-circuited), and
resuming never sweeps the hands through missed seconds — big jumps snap
instead of animating.

**Weather.** The card detects the user's location automatically on first
open — IP geolocation (city precision, no permission prompt) feeds the
coordinates to Open-Meteo, a key-less national-weather-service aggregator,
and renders current conditions with a live icon, feels-like, humidity and
wind, the next five hours and a three-day outlook, in °C or °F (the toggle
is remembered). The pin button opens a location picker: a worldwide city
search (the same geocoder, debounced), a saved-places list with one-click
switching, removable entries, and a "Use my location" re-detect. Places,
the picked city and the unit live in the shared page store as one atomic
object — a city added in the Weather app is already on the widget's list
and vice versa, and a change made in either view re-renders the other
live. All weather network traffic runs in the main process
behind a shared cache, so a burst of new tabs costs one upstream request —
and an unreachable network degrades to a clean "not available — Retry"
with a "Choose a city" shortcut instead of a dead widget.

**Recently visited.** A personal shortcut rail over the browsing history:
the newest real visit per URL, newest first (internal pages excluded),
click opens in the current tab, middle click / Ctrl+click in a background
tab, and the right-click menu offers open, background and "Remove from
list". Rows **drag to reorder**; the manual order and removals persist in
`localStorage` — removing a row hides it from that moment, so visiting
the page again brings it back (which is the point of the widget). The
list refreshes itself through the same store auto-sync the tiles use.

**Translate.** The board's ninth card and the Translate app's mirror:
Detect/from/to language pickers with a swap button, a small input, and
the answer underneath with a `detected → target · provider · offline`
stamp. It runs on the SAME main-process engine as the app — provider
preference, offline history tier and all — so typing translates after
the app's own debounce and Enter translates at once, with no private
fetching and no polling. The language pair persists through the shared
page store (`translateWidgetPrefs`); the target language seeds from the
app's "Translate into" setting on first load, and the header and footer
links open the full app.

**Recent notes.** The Notes app's document list, newest first (up to six
documents, title + how long ago it was edited). Clicking a row deep-links
into the app — `daybreak://notes?doc=<id>` opens exactly that document —
and an "Open Notes" link sits at the card's foot. The list re-renders
itself from the store broadcast the moment a note is saved or deleted
anywhere; the widget holds no state of its own, so a sync is one IPC read.

**Clipboard history.** The newest entries of the Clipboard history store
(main.js watches the system clipboard; the same store the Clipboard
history app serves — see below), each rendered as its raw text (clamped
to two lines) with a relative timestamp. **Clicking an entry puts it back
on the clipboard** ("Copied — paste it anywhere"); every new copy lands
in the widget live through the store broadcast. Nothing is polled by the
widget itself — the one always-running clipboard watcher is the main
process's, shared with the app page.

**Tasks.** The open items of the Tasks app (`daybreak://tasks`) — a
title per row with a small checkbox that marks it done, a colored
"Overdue"/"Today"/"Tomorrow" chip when a due date is set, and a × on
hover to delete. A quick-add field sits at the top of the card: type and
press Enter. The list lives in the main process's shared page store (one
authoritative copy — the pages are separate origins, so a localStorage
list could never carry between them), so a task added or checked on the
home screen appears in the app (and the other way around) the moment it
happens — the store push carries the new value to every open page live.
Open tasks only; finished work stays in the
app until "Clear completed".

### Frequently visited tiles

The New Tab page is a widget board in the Vivaldi shape: the search bar on
top, and below it a grid of widget cards — **Time**, **Weather**,
**Currency**, **Translate**, **Recently visited**, **Recent notes**,
**Tasks**, **Clipboard history** and **Frequently visited** (see the
section above and below) — that the user arranges. Every card is a
first-class widget:

- **Drag to rearrange** — grab a card's header (the dotted handle in front
  of the title) and the whole card reorders live among the others; the
  layout persists in `localStorage` (`nbWidgetOrder`). The board is a
  **three-column grid** on wide windows — the Vivaldi start page packs its
  cards in thirds — so two half-width widgets genuinely share a row and
  dropping one next to another packs them side by side; the drop target is
  read by the pointer's side of the hovered card (left/right within the
  same row, above/below across rows), which is what makes same-row
  insertion exact. The column count steps down EARLY as the window narrows
  (two columns below 1080px, one below 720px), so cards are dropped while
  they are still comfortable instead of being squeezed into cramped strips.
- **Equal heights, per row** — the Vivaldi rule the board is built
  around: every card in a row stretches to exactly the row's height (the
  tallest card's), and each card is a flex column whose body — the list,
  the clock rows, the tiles grid — grows to absorb the difference, so
  nothing sits too big or too low. Every list body is CAPPED (about six
  rows on a half card, more on a full-width one) and scrolls the rest —
  one long list can never stretch its whole row to page length, which is
  what keeps the board compact at any fill level.
- **Narrow-window hardening** — the board's side margins are a clamp that
  scales with the window (never disappearing), card headers never wrap or
  overflow: the title ellipsizes while the button group keeps its size, so
  the small header buttons stay inside their card at any width instead of
  escaping it, and the hero type, clock face and weather numbers tighten
  at narrow sizes.
- **Half or full width, per widget** — the arrows button on each card's
  header flips it between **half** (spanning half the board, the default
  for every widget — a card never fills the whole row just because it
  exists) and **full** (spanning the entire board). Sizes persist in
  `localStorage` (`nbWidgetSizes`) and ride along when the card is moved,
  so a resized widget stays resized wherever it is dragged.
- **Remove** — the × at a card's right edge (appears on hover) takes the
  widget off the board. Removing is non-destructive: the widget's DOM and
  state are kept (hidden, not destroyed), so its data and wiring survive.
- **Add widget** — the dashed pill under the grid lists every removed
  widget; picking one puts it back at the end of the board, and restored
  widgets (Weather, Recent notes, Clipboard history) refresh their data
  instead of showing a stale card.
- While a widget is being dragged, rows/tiles inside other widgets are not
  disturbed — row, tile and whole-card drags are tracked separately, so a
  board drag can never reorder someone's tiles.

The "Frequently visited" grid is a frequency view, not a
bookmark dump: sites are ranked by how often they are actually visited —
visit counts aggregated from the browsing history, one tile per site
(a site's pages never split into several tiles), opening the page of that
site the user lands on most — and a bookmark boosts its site, so a
bookmark filed anywhere in the tree, folders included, still earns a tile
even when it is rarely clicked. With the same kind of control the bookmarks
bar offers, without the bar itself being affected:

- **Left click** opens the site in the current tab; **middle click** or
  **Ctrl/Cmd+click** opens it in a new background tab, like the bar chips.
- **Right click** opens a tile menu: Open, Open in background tab,
  Hide from New Tab — plus **Edit tile…** on tiles backed by a bookmark
  (a tile that exists purely because the site is visited often has no
  bookmark to edit, so its menu stops at open / background / hide).
- **Edit tile…** (bookmark-backed tiles) uses the same conventions as the
  bookmark editor — the URL is resolved with the address-bar rules and an
  emptied name falls back to the URL — and it edits the underlying
  bookmark, so the bookmarks bar and the star state stay in sync.
- **Hide from New Tab** removes a tile from the grid without deleting the
  bookmark, so hiding a tile is deliberately non-destructive — and it
  hides the whole site, not just one URL of it. A "Show hidden tiles (N)"
  control appears under the grid while anything is hidden and brings them
  all back.
- **Drag to reorder** the grid; the order persists in `settings.json`
  (`tileOrder`) and never touches bookmarks-bar order. Tiles the user
  didn't place keep the score order (visits + bookmark boost, most recent
  first on ties) behind the placed ones.

The grid follows browsing live: history, bookmark and tile-preference
changes re-render it in place. Tile preferences (`hiddenTiles`,
`tileOrder`) are keyed by URL and site, and hidden entries are pruned when
the underlying bookmark is removed, so a renamed bookmark doesn't lose its
place.

### Why the overlay doesn't cover the whole window

An earlier build tried making the overlay cover the entire window with
a transparent background, using `setIgnoreMouseEvents` to pass clicks
through to the tab underneath wherever the overlay wasn't drawing actual
UI. `WebContentsView` has no such method — only `BrowserWindow` does — so
that approach is not available here. The overlay is therefore sized to
the toolbar only, and any floating UI that needs to paint below that edge
(the main dropdown menu, the context menus, the bookmark editor, the find
bar) works by temporarily growing the overlay's own bounds just enough to
fit that one element — measured with `getBoundingClientRect()`, not a
guessed constant, so it can't silently start clipping again if a menu
gains more items later.

Because clicks on the page below the grown overlay never reach the
overlay's document, every tab relays a bare `mousedown` event through
`tab-preload.js` and main.js back to its window's overlay
(`ui:click-away`), so clicking anywhere on the page closes any open menu. The find bar deliberately survives page clicks, and
its reserved space is kept while it is open. Menus also cap their height
to the real space below their anchor and scroll internally, so a very
flat window scrolls them instead of clipping them.

The same growth used to swallow scrolling too: wheel events over the
grown strip hit the overlay and went nowhere, so the page could not be
scrolled while a menu was open. The overlay now forwards every wheel
that is NOT over an open menu back through main.js
(`ui:forwardWheel`), which re-emits it as a real mouse-wheel input into
the view under the cursor — split-screen aware, with the toolbar strip
excluded — so the page scrolls under an open menu just like in a normal
browser, and the menu stays open. And because several popovers re-render
while open (the downloads tray's async refresh and progress tick, the
shield popup's state fetch), each one re-measures and re-reserves its
overlay strip after every re-render (`syncMenuSize`) instead of the
one-time open measurement — a list that grows after opening can no
longer have its bottom half clipped by the stale bounds.

### Dragging and resizing

For the same reason, `-webkit-app-region: drag` does not reliably move a
`BaseWindow` with multiple `WebContentsView`s attached. Dragging is
implemented manually: a mousedown on empty tab-row space records the
window's starting position and the mouse's *screen* coordinates, and each
subsequent mousemove computes the delta and calls `win.setPosition()`
directly, with the window's size explicitly re-asserted on every update
so nothing external (a Snap gesture, a monitor's DPI change) can make it
drift. Resizing relies on the operating system's own resize border for a
frameless-but-resizable window, since there is no equivalent click-through
mechanism available to build a custom set of edge/corner handles.

### Internal pages

`daybreak://` is registered as a real, privileged scheme (`newtab`,
`bookmarks`, `history`, `downloads`, `passwords`, `settings`, `adblock`,
`clipboard`, `about`, `apps`, `performance`, `weather`, `view-source`, `2FA`,
plus the 1.6.0 additions `notes`, `calendar`, `time`, `tasks`, `currency`,
`translate`, `saved`, `screenshot`, `pdf` and `lock`),
handled by `protocol.handle`
in the main process — the same mechanism a browser uses for its own
built-in pages, not a special-cased string inside a tab. The
handler is attached to the default session *and* the private session, so
internal pages work inside private windows too. Each tab's
`WebContentsView` loads `tab-preload.js`, which only exposes
`window.internalAPI` when `location.protocol === 'daybreak:'` — an
ordinary website loaded in a tab never gets access to bookmarks, history,
passwords, or settings, regardless of what it tries to call.

Except for the New Tab page, the bundled 2FA app and the Passwords vault,
every internal page shares one structure: a fixed left navigation — the
Daybreak mark, a search box on top, one link per page with the current
page highlighted — next to the active section's card, sized to use the
available width (up to a generous ceiling) instead of a narrow middle
strip. On the
Settings page
the sidebar links swap the settings sections in and out (one at a time,
never a scrolling wall of sections); on every other page
it links between the pages themselves (Settings, Bookmarks, History,
Downloads, Passwords, Apps, Performance, About Daybreak), and the search
box filters that page's own list: rows that don't match are hidden, cards
left with no matching rows collapse, a "no results" line appears when
nothing matches, and `Escape` clears the search. Pages without a list to
filter (view source, error pages) omit the search box and keep the
sidebar. The Passwords page is the deliberate exception: it is a
full-screen manager with its own layout (see below), so it carries no
Daybreak sidebar column at all.

### Error pages

A failed navigation renders a full error page inside the tab instead of
failing silently (previously the error existed only in the terminal and
the tab stayed blank). All of these have one:

- Timeouts, dead DNS, refused/reset connections, empty responses, redirect
  loops, unreachable addresses, file errors, proxy failures — each with
  plain, familiar wording for its error code and the numeric `net::ERR_*`
  code shown.
- "No internet" when the machine is offline, and "This page has been
  blocked" when the ad blocker stopped a main-frame navigation to a
  block-listed host.
- "Your connection is not private" for certificate problems, with a Details
  section and an explicit "Proceed to <host> (unsafe)" action. The exception
  is bound to the exact host + certificate fingerprint that was actually
  denied and lasts for the current app run only — nothing is pre-accepted,
  nothing persists to disk. TLS protocol errors get no bypass.
- "Aw, Snap!" when a tab's renderer crashes (out of memory, killed, …),
  with the reason shown and a working Reload.

The failed URL stays in the address bar and the tab strip; the error page
itself lives at `daybreak://error?…` and never enters history.
Reload — toolbar button, `Ctrl+R`, right-click menu, or the page's own
Reload button — retries the URL that failed, not the error page. Enter
retries and Escape goes back. Error pages work identically in private
windows (they are ordinary `daybreak://` pages, so the private session
serves them too).

Error pages follow the mainstream browser's error-page design, deliberately: a plain full-window
background with ONE centered, left-aligned content column — now with a
**tinted icon badge per failure kind** (accent for network failures and
crashes, amber for offline, red for certificate warnings, gray for
blocked), the heading, the plain-language description, and a **"What you
can try" card** whose suggestions are per-kind and concrete (check the
router, check the address for typos, check the VPN — never filler). The
`net::ERR_*` code and the failed URL render as real code chips, the Reload
button is auto-focused, and Enter retries / Escape goes back as before.
They do NOT render
the shared settings sidebar: a dead page surrounded by live navigation
looked like a working page and offered nothing to act on, so the error
shell carries only the theme (light/dark/private) and the retry script.
When Daybreak is working again, every internal page is one address-bar
entry away as usual.

**Offline pages watch for the network.** The "No internet" page keeps a
small watcher line under the buttons; the moment the browser fires its
online event, the primary button becomes a pulsing **"Reload now"** and
the line confirms "The network is back — ready to reload" — recovery is
one click instead of staring at a dead page wondering whether the
reconnect already happened.

"Go back" on an error page — the page's own button, the toolbar Back
button, `Alt+Left`, or the right-click menu — returns to the last page
that actually loaded. This is deliberate: the rendering engine keeps failed
navigations in the back/forward list, and every failure also stacks
another identical `daybreak://error` entry on top, so naive history
traversal re-runs the dead navigation (or lands on the identical error
page behind it) and the button feels dead. Daybreak instead remembers
each tab's last committed URL and goes there in one hop. The button is
hidden when nothing was loaded behind the failure (e.g. the very first
navigation of a tab failed); certificate pages keep "Back to safety" and
fall back to the New Tab page.

### Internal pages and data loading

The generated pages (`bookmarks`, `history`, `downloads`, new tab tiles)
render their lists through inline scripts that call a shared `escapeHtml`
helper injected into every page by `shell()` / `panelShell()`. That helper
exists in two places on purpose: a main-process copy in `pages.js` for
strings baked into HTML at build time (view-source content, error-page
URLs), and the injected renderer copy for strings rendered client-side
from IPC data (bookmark titles, history rows, download names). Every
page-controlled string goes through one of them before it can touch
markup — these pages run with the privileged `internalAPI` bridge, so an
unescaped page title would be a real vulnerability, not a cosmetic bug.

### Exporting and importing data

Bookmarks, history, saved passwords and the whole Calendar planner can be
exported to and imported from plain `.json` files — a small, fully local
backup and transfer story. "Export JSON" and "Import JSON" sit on
`daybreak://bookmarks`, `daybreak://history`, `daybreak://passwords` and
`daybreak://calendar`.

- The export is a versioned document: `{ app: "daybreak", kind, version,
  exportedAt, count, items: [...] }`, pretty-printed and hand-editable,
  with each item carrying `url`, `title`, `timestamp` (and `favicon` for
  bookmarks) — passwords carry `kind`, `name`, `origin`, `username`,
  `password`, `notes`, `totp` and `favorite` for both logins and secure
  notes; the calendar export carries a `calendars` array (name + color)
  and an `events` array where every event names its calendar. A bare array
  of items is accepted on import too, so files from other tools or
  hand-edited exports work.
- **The passwords export is written UNENCRYPTED** — the encrypted store is
  deliberately unreadable on any other machine, so moving logins somewhere
  new needs a readable file; it carries passwords, note texts and 2FA
  seeds in plaintext, and it is the only plaintext copy of those. The
  Passwords page warns and asks before every passwords export, and the
  file itself carries the same warning in writing. Imports do not require
  any warning: they only ever add rows.
- **Imports are merges, not replacements** — nothing already in the
  browser is deleted or overwritten. Bookmarks dedupe by URL; history
  entries dedupe by URL + timestamp and merge chronologically under the
  same 5000-entry ceiling as browsing; logins dedupe by host + username,
  secure notes by name, and are encrypted into the store like manually
  added ones; calendar events dedupe by calendar + title + start + end +
  all-day and arrive into calendars matched by name. A toast reports how
  many rows were imported and how many were skipped.
- Rows without a usable http(s) URL (internal `daybreak://` pages, search
  strings, other schemes) are skipped rather than imported as dead
  entries; bare domains are resolved the way the address bar would.
  Login rows must carry a password, a 2FA seed or a note text to keep;
  note rows need a name or content. A 2FA seed is accepted as plain
  base32 or a pasted `otpauth://` URI and normalized on the way in.
- The renderer never names file paths: the buttons only ask the main
  process to show the native save/open dialogs, and all disk access
  happens there.

### Password manager

Daybreak offers to save the logins you submit on websites. The vault page
is styled after Proton Pass, and it fills the window edge to edge: three
panes glued together with hairline separators — the category rail, the
item list and the detail pane — with no floating cards and no outer
margins, detail fields that are full-width rows ruled off by a bottom
hairline (a tiny uppercase label on top, the value and its actions on one
row below), rounded-square item icons, and a top bar above the panes
carrying the centered search and the purple "+ New item" button. The
interaction color is Proton purple (`#6d4aff`, `#8f7bff` in dark) and the
dark theme sits on a near-black purple base with the rail one step
darker. When a form
with a password field is sent on an http(s) page, a slim bar appears under
the toolbar: "Save password for example.com (username)?" with Save, Never
and Dismiss — and it shows the site's own favicon in place of the generic
key symbol whenever the tab has one. The bar only ever sees the site and
the username — the password itself never crosses into the toolbar — and
nothing is written until you answer it.

- **Storage** — saved items (logins and secure notes) live in
  `passwords.json` in the user data folder; the password, the note text
  and the 2FA seeds are each encrypted by Electron's `safeStorage`, which
  keys into the operating system's own credential store (DPAPI on
  Windows, the desktop keyring elsewhere). The file alone is useless on
  another machine or another OS account, and there is no Daybreak-held
  master password to lose or reuse. Nothing is synced.
- **Auto-fill on load** — when a site with a saved login finishes loading,
  the most recently updated login for that host fills itself into the login
  form: the username and password are written through real input events
  (so framework-managed forms notice) and only into fields that are still
  empty — nothing you typed or the site pre-filled is ever overwritten.
  Sites that build their form late with script get two short retries, and
  a retry only fires while the tab still shows the same site. Only saved
  http(s) sites are affected; internal pages and local files never fill.
- **Suggestions under the field** — like a desktop browser's password
  manager: clicking or focusing a login field (a username-type field that
  belongs to a form with a password field, or the password field itself)
  opens a small dropdown right under it, listing every account saved for
  that site. Each row shows the account's picture: a picture you uploaded
  for that login if there is one, otherwise the site's own favicon read
  straight from the page, otherwise the colored initial letter — and a
  favicon that fails to load falls back to the letter rather than a
  broken image. Picking one fills both fields at once; typing filters the
  list; Arrow keys + Enter pick from the keyboard; Escape closes it; the
  dropdown also closes when you scroll, resize, or click elsewhere. A
  "Manage passwords…" entry at the bottom opens the Passwords page in a
  new tab. The suggestions come from the same store and the same
  "Auto-fill passwords" toggle as the on-load fill, and the password is
  handed over only at the moment you pick an account — never into the
  page's scripts otherwise.
- **Manual fill** — right-click any field on a site with a saved login
  and choose "Fill password — username". The entries are offered in the
  order you arranged on the Passwords page. Both fields are filled (the
  username only if it is still empty) through real input events.
- **Managing — a full password manager page** — `daybreak://passwords`
  (the Passwords entry in the main menu and in the sidebar) is built in
  the Proton Pass shape, and it runs full screen: the page fills the
  whole window edge to edge with three panes glued together by hairline
  separators — the category rail, the item list, and the detail pane —
  with no Daybreak sidebar column, no centered card, no floating cards
  and no outer margins; each pane scrolls on its own, and below ~980px of
  width the panes stack and the page scrolls again. A top bar above the
  panes carries the centered search and the purple "+ New item" button;
  fields in the detail pane are full-width rows ruled off by a bottom
  hairline (tiny uppercase label, value and actions on one row), item
  icons are rounded squares, rows keep soft hover tints and the buttons
  stay slim, so the vault reads calm rather than dense. The rail
  carries the categories —
  All items, Favorites, Logins, Secure notes, Pass monitor, Generator,
  Never save and Trash, each with a live count — plus a **Theme** row in
  the middle and the utilities at the bottom (Import
  JSON, Export JSON, Delete all data and a Settings link back to the rest
  of Daybreak). **Theme** is the vault's own accent color, independent of
  the browser theme: Proton purple out of the box, with blue, green, rose,
  orange and teal one click away — each tint ships a light and a dark
  variant so the whole vault (list, detail pane, modals, focus rings and
  progress bars included) re-colors with it. The choice persists in
  `settings.json` (`pwAccent`) and every window's vault follows it live.
  The top bar has the
  search box: typing filters the active category live (items match
  on title, username and site) and `Escape` clears it. Item rows show the
  account's picture, or the site's own favicon (captured when the login
  was saved, or looked up from the favicon cache from any visit to the
  site), or a colored initial — in that order, and a favicon that fails
  to load swaps to the initial rather than a broken image — plus a
  colored strength dot and a star for favorites. The detail pane shows
  every field with per-field actions: copy the username, show/copy the
  password, open the site, a live 2FA code, and the note text; Edit, Add
  to favorites and Move to trash sit underneath. Rows are drag-to-reorder
  in the plain All items view (the page's order is the order used
  everywhere, including the fill menu), and the whole page is another
  auto-sync surface: a login saved from the save bar, edited in another
  window or imported elsewhere appears without a manual reload.
- **Secure notes** — alongside logins, the store keeps free-form notes
  (name + text), encrypted with the same OS-keyed credential store as the
  passwords. A note's detail view shows the decrypted text directly;
  logins can carry a hidden note that is only revealed on demand.
- **2FA codes (TOTP)** — an entry can store a 2FA seed (a base32 secret
  or a pasted `otpauth://` URI; normalized and stored encrypted like the
  passwords). The detail card shows the current 6-digit code with a
  countdown bar for the 30-second window, refreshed every second, and the
  seed itself never leaves the main process — only the code does.
- **Pass monitor** — a security dashboard over the live logins with three
  groups: Weak (short or pattern-heavy passwords, scored locally by
  length + character variety with penalties for common passwords, runs
  and sequences), Reused (the same password saved for more than one
  entry) and Old passwords (unchanged for more than half a year). Pick a
  group chip to see the offending entries and click through to fix them.
- **Generator** — a password generator with a length slider (8–64) and
  uppercase / digits / symbols toggles, produced with crypto-grade
  randomness in the main process and scored by the same strength meter.
  The result can be copied or sent straight into a new login via "Use in
  new login"; the editor's password field carries the same generator in a
  small popover.
- **Never save** — a category of the vault lists the sites you answered
  "Never" on, with "Allow again" to undo; a site on that list never
  raises the save bar, and it is excluded from capture only — a login you
  add manually for it still works. The category's detail pane explains
  what the list does.
- **Trash** — Move to trash hides an entry from every list, from
  autofill, from the fill menus and from capture without destroying it;
  the Trash category restores entries or deletes them forever, and
  "Empty trash" applies the irreversible delete in bulk behind a
  confirmation.
- **Folders** — the vault organizes its items into named folders, the way
  a dedicated password manager does. "New folder" in the rail creates one
  and every folder is a rail entry with its own live count, hover Rename
  and Delete (deleting a folder only unfles its members back to the top
  level — nothing an entry holds is ever destroyed). Clicking a folder
  scopes the list to its members, and rows carry a folder tag in the mixed
  "All items" view. Items are filed two ways: drag a row onto a rail
  folder (it highlights while you aim, from any view — search results
  included) or pick it in the editor's Folder dropdown, which covers moves
  in both directions and preselects the current folder for new items. The
  editor's dropdown also carries a "New folder…" entry that opens the
  folder dialog right there and files the item into the folder it creates,
  so a brand-new folder needs no detour through the rail. Both
  logins and secure notes can live in folders; the folder list rides in
  the encrypted store's file (`passwords.json` also stores `folders`, with
  dangling memberships healed on load), exports and imports carry folder
  names, and the rail is an auto-sync surface — a folder created, renamed
  or emptied in another window updates without a reload.
- **The editor dialog** — one dialog for both kinds: a Login (label,
  site, username, password with generator and a live strength meter, 2FA
  secret, note) or a Secure note (name, text) — and a **Folder** dropdown
  in both, listing "No folder", every folder and "New folder…" (a new item
  opened from inside a folder view starts filed there). The site is resolved with
  the address-bar rules, the Edit dialog carries the **Picture** section
  ("Choose image…" opens a native file dialog, the picture is
  center-cropped square and downscaled to a small PNG by the main
  process, and "Remove" clears it again), and the picture shows next to
  the login in the site's login dropdown — it is stored unencrypted
  alongside the username, it is not a secret. "Delete all data" wipes
  the whole store (trash included) behind a confirmation. On systems
  without a usable encrypted credential store the page says so instead of
  saving anything it could not protect.
- **Control** — "Offer to save passwords" in Settings → Privacy and
  security turns the prompting off and on, and "Auto-fill passwords"
  right below it turns the on-load fill off and on independently.
  Re-submitting login details that are already stored never prompts
  again; a changed password for the same username asks to update.
  Navigating to a different site retires an unanswered bar.
- Capturing is deliberately limited to http(s) pages — internal
  `daybreak://` pages and local files never trigger the bar — and the
  fill entries appear on the page's own right-click menu, per site.

### Lock Daybreak

One lock password (Settings → Lock → "Lock password") guards two
surfaces, both armed by their own switches:

- **The app lock** covers the whole browser. With "Lock Daybreak" on, a
  full-screen lock panel (`daybreak://lock`) is stacked over the toolbar
  and every tab on launch, whenever a window is minimized, when the
  computer suspends, and on demand — Ctrl+Shift+L or the main menu's
  "Lock Daybreak". The cover is a real window layer, so nothing under it
  (pages, the address bar, menus, shortcuts) is reachable until the
  password unlocks it; wrong answers shake the panel and count the
  attempts. "Lock now" works even with the automatic switch off, the way
  a phone's power button does.
- **The vault lock** seals the Passwords page. With "Lock the Passwords
  page" on, `daybreak://passwords` opens behind a gate that asks for the
  lock password before any entry is visible, and the vault's sidebar
  gains a "Lock now" button that seals it again at once. The gate is
  enforced twice: the page hides everything behind it, AND the main
  process refuses every reveal / copy / notes / TOTP call while the vault
  is sealed.

The password itself is stored only as a random-salt scrypt hash
(`lock.json`), compared in constant time; it is never written in
plaintext anywhere, and every lock path re-checks that a password exists,
so the browser can never lock itself into a state with no way back in.
Removing the password (Change… → current password → empty) disarms both
switches with it.

### Saved pages: read the web offline

The site-info popup — the small button in front of the address bar —
carries an **Offline** section on every web page: "Save page for offline
use" captures the whole page (DOM, images, stylesheets) into one
self-contained MHTML file in the profile's `Saved Pages/` folder
(indexed in `saved-pages.json`). The copy opens as a normal tab exactly
as saved, with zero internet; re-saving the same URL refreshes the
existing copy instead of piling up files. Opening a saved copy flips the
same popup into its "Saved for offline use" face with a Remove action
that deletes the file, and the `daybreak://saved` manager (also in the
Apps hub) lists every copy with its source site, date and size —
searchable from the sidebar, Open / Remove per row, live auto-sync.
Private-window saves keep the file while the list entry stays
session-only, exactly like downloads.

### Currency

The Currency app (`daybreak://currency`, also in the Apps hub) converts
between every currency the rate feed publishes over ONE shared USD table:
open.er-api.com primary (160+ currencies, no key), frankfurter.app as the
fallback, and the last good table persisted to `currency.json` so an
offline start still shows real numbers stamped with their date. Amount +
from/to + swap, the inverse rate, and a searchable rate table (click a
row to make it the target). All the network runs in the main process —
one upstream request per 30 minutes no matter how many tabs and widgets
read it — and the chosen pair and amount live in the shared page store,
which is the same store the New Tab's Currency widget reads: change the
pair in one and the other follows. The widget itself is the board's
eighth card — amount, from/to, the live result — movable, resizable and
removable like every other widget.

### Translate

The Translate app (`daybreak://translate`, also in the Apps hub) turns
text between 100+ languages over an engine that lives in the main
process — the page calls one IPC and renders the answer, exactly the
shape the Currency app uses for its rates. Online, the engine asks the
PROVIDER the Settings card picks. **Auto** (the default) runs the
built-in chain — the free Google translate endpoint (auto-detect
included, no key, no quota) with MyMemory as the fallback for short
texts — and **LibreTranslate** (with endpoint + API key fields, so a
self-hosted instance works) and **DeepL** (key + Free/Pro pick; free
`:fx` keys are detected automatically) are one pick away. The **Your
providers** card below takes any translate-shaped REST endpoint: a URL
template with `{text}` / `{from}` / `{to}` placeholders, GET or POST
with a JSON body template, the JSON path of the answer (common shapes
are detected when it is left empty), and an API key delivered in a
header (name configurable) or the query string. Definitions are
validated on both sides of the IPC, up to eight persist in
`translate.json`, and a **Test** button runs one real request before
anything is saved. The honesty rules: an explicitly chosen provider is
asked ALONE — nothing is rerouted to another service behind your back —
and every success is remembered in `translate.json`, which is the
offline tier: when the connection is gone, anything translated before
still translates, stamped "from history — offline", while a never-seen
text renders an honest offline state instead of pretending. Results
everywhere (app, widget, right-click card) carry the provider's name.

The two-pane page carries a Detect-language source picker, a swap
button, a 5,000 character counter, type-to-translate (a short pause
after typing, or Ctrl+Enter, or the Translate button) and a Copy
action; the Settings card holds **"Translate into"** — the automatic
target language, which is the same one the right-click flow and the
home widget use — plus the type-to-translate and history switches; and
the History card lists everything translated, newest first, with Use /
Remove per row, Clear all, live auto-sync and one entry per text+target
so re-translating refreshes instead of duplicating. Selecting text
anywhere and right-clicking adds **"Translate …"** to the page menu —
since the 1.6.0 feedback round it answers IN PLACE: a small floating
card appears right at the selection, positioned in document coordinates
so it moves with the page as you scroll, shows "Translating…" until the
same shared engine answers, then renders the translation with its
language pair and provider stamp. **Copy** works in the card and
**"Open in Translate"** hands the selection to the full app; outside-
click, Escape, the × and a resize dismiss it. The app is also one click
away in the three-dot menu (right under Apps), and the New Tab's
Translate widget brings the same engine onto the home board.

### PDF reader

PDF documents open in Daybreak's own reader (`daybreak://pdf`) instead of
the bare built-in plugin: an inline PDF swaps the tab onto the reader the
moment its response headers arrive, a PDF on disk (opened from the
downloads page, the address bar or a history row) maps onto the same
reader, and attachments keep flowing to the download engine untouched.
The reader renders through a vendored PDF.js packed into one file
(`vendor/pdf-engine.js` — API module, worker, all CJK character tables
and standard fonts embedded, nothing read from node_modules). Pages render
at device resolution — sharp on 125% / 150% display scaling, no blank
bands at the edges — and carry a real text layer, so text can be selected
and copied like on any web page. The toolbar has previous/next with a
typed page jump, zoom presets (Automatic / Page fit / Actual size /
50–400%), rotate, a collapsible thumbnail rail, a theme toggle
(Settings → Appearance → "PDF viewer theme") and a Download button that
hands the document to the same will-download engine every other file uses
(queue, Turbo and verification all apply). The Annotate button opens a pen
set — pen, translucent highlighter, stroke eraser, eight colors, three
widths, undo/redo, clear page — whose strokes live in PDF user space (they
ride zoom and rotation like printed ink) and persist per document in
`pdf-annotations.json`, so a document annotated yesterday comes back
annotated; with a pen tool up the ink layer owns the pointer, and the
moment the pointer tool returns, text selection works again. The address
bar and tab strip still name the document itself, so bookmarking and
history talk about the PDF, not the viewer plumbing.

### Screenshot

The Screenshot app (`daybreak://screenshot`, also in the Apps hub and the
three-dot menu) captures, edits and keeps shots. Five capture modes over
one engine: **Capture visible area** (what the page in front of you is
showing right now), **Capture full page** (the whole scrollable page,
rendered off-screen through the page's own debugger), **Capture a page…**
(a picker listing every open page in the window — capture an individual
web page even though it sits in the background; a suspended page is woken
for the shot, never reloaded), **Capture screen** (the whole display the
window sits on) and **Capture Daybreak window** (the browser's own frame —
tab strip, toolbar and page — composited exactly as on screen). The
**"Hide Daybreak while capturing"** option (on by default, remembered in
settings) drops the window out of the way for the capture and brings it
straight back, so a screen shot shows what is BEHIND the browser. Every
capture opens the editor in a NEW tab, so the page being shot stays exactly
where it was; Ctrl+Shift+S or the menu's "Take screenshot" grabs the active
page from anywhere, and every capture is raced against a timeout with a
compositor-level fallback — background, occluded and hidden views are
capturable, and a failed capture is reported instead of hanging the button.

The editor crops with an 8-handle drag box (cut margins so only what you
want stays), draws with a pen (8 colors, three widths), a translucent
highlighter and a stroke eraser, undoes/redoes the whole edit
(Ctrl+Z / Ctrl+Shift+Z) and rotates 90° — strokes live in image
coordinates, so crop and rotate remap them with the picture and every
output is exactly what the canvas shows. Save keeps the flat PNG in the
`Screenshots/` folder and indexes it in `screenshots.json`; Copy puts it
on the clipboard; Discard throws it away. The History below the editor
lists every shot ever saved — newest first, still there tomorrow — with
**Blocks** (grid) or **Rows** (list) display, a search box, and
rename / open / copy / reveal-in-folder / delete per shot (delete asks
twice). Gallery images ride a gated `daybreak://shotimg` route that only
ever serves files the index names, so no URL can probe the filesystem; the
view preference persists in settings, and open galleries auto-sync live.

### Settings

`daybreak://settings` is built like a desktop browser's settings home: a
fixed left navigation (a search box on top, then one link per section)
next to the ACTIVE section's card. The page never scrolls top-to-bottom
through the whole document — clicking a section shows only that section.

- **Sections** — Appearance (theme, show bookmarks bar, a link to the New
  Tab's own background picker), Search engine
  (Google / Bing / DuckDuckGo as a radio list), On startup (the homepage
  opened at launch and for every new tab), Lock (the app lock, the
  Passwords-page vault lock and the lock password — see "Lock Daybreak"
  below), Downloads (open the downloads
  page, clear the list), Privacy and security (ad & tracker blocking,
  delete browsing history, offer to save passwords, auto-fill passwords,
  a link to the Passwords page), Site settings (the permissions websites
  ask for — see below), Performance (Memory Saver) and About Daybreak
  (version, engine versions, and the developer / organization /
  source-code links — sized to match the surrounding text; the
  source-code link is labeled Daybreak).
- **One section at a time** — a nav click swaps the card in place and
  scrolls back to the top; the URL hash follows (`daybreak://settings#
  performance` opens Performance directly, from the site-info popup and
  the Performance page). A section taller than the window still scrolls
  within itself, but two sections are never on screen at once.
- **Search filters as you type** — searching is the one state where
  several sections show at once: rows that don't match are hidden and
  sections with no matches collapse; clearing the box restores the
  single-section view of whatever section was active. `Escape` clears
  the search.
- **Everything saves the moment you change it** — there is no Save
  button. Each change is pushed to every open window, so the theme, the
  bookmarks bar and the ad blocker apply immediately, everywhere.
- **Destructive actions confirm first** — deleting history or clearing
  the download list from Settings asks before it acts.

#### Site settings

`daybreak://settings` has its own Site settings section (sidebar entry
under Privacy and security) — the permissions websites ask for, managed
the way a desktop browser manages them:

- **One row per permission** — Camera, Microphone, Location,
  Notifications, Clipboard, MIDI devices, Background sync, Screen
  sharing, External applications and Window management, each with an
  Ask (default) / Allow / Block dropdown that applies at once.
- **The prompt bubble** — with a permission left on Ask, the moment a
  site needs it a slim bubble appears under the toolbar: "<site> wants to
  use your camera" (or whatever was asked), with the site's favicon,
  Allow, Block and a dismiss X. Allow and Block are remembered for that
  site and become its rules; dismiss denies just this once. Private
  windows answer for the session only — nothing persists. The bubble
  belongs to the active tab only, a request from a background tab parks
  until that tab is active again, navigating away or closing the tab
  retires it, and one bubble shows at a time — stacked below the
  save-password bar when both appear.
- **The page-info button in front of the address bar** — always visible at
  the left edge of the address bar, and it reads like the mainstream
  page-info chip: a red "Not secure" warning on plain http sites, the
  Daybreak mark on internal pages, and a two-row tune icon everywhere else
  (drawn with round-capped strokes and geometric-precision rendering, so
  it stays crisp at toolbar size on any display scale).
  Clicking it opens the page-info popup — a roomy bubble laid out the way
  the mainstream browsers lay theirs out: nothing squeezed, one full-width
  dropdown per setting, a title head over four compact sections. The head
  names the page — its TITLE in bold with the address beneath it — and the
  connection line runs as its own quiet row under a hairline, carrying a
  green dot for a secure connection, a red one for "Connection is not
  secure", and a gray one on the internal-page/local-file panels.
  - **Cookies and site data** — one row counting the cookies the tab's own
    session holds for the site (a private window reports its own jar) with
    a one-click **Clear** that wipes the site's cookies and its storage
    (local storage, indexed databases, service workers) for that window's
    session.
  - **Permissions** — the mainstream stacked rows: one small label above a
    full-width Ask / Allow / Block dropdown per managed kind, each showing
    the setting that applies right now (a row carrying a site exception is
    marked "site rule"). Every setting is visible at once, top to bottom —
    no hidden accordion, no scrolling wall, no two-column squeezing.
  - **Website theme** — a dropdown forcing how the WEBSITE renders,
    separate from the browser's own theme. Dark pins the site's
    `prefers-color-scheme` media query (sites with their own dark styling
    follow it) and switches on auto-darkening for sites that have none, so
    "Dark" actually darkens them; Light pins the light look; Site default
    restores the site's own behavior. The choice is per site (one origin,
    `www` stripped like the permission rules), persists in
    `site-themes.json`, applies live to every open tab of that site in
    every window the moment it is picked, rides every navigation, follows
    the tab through window moves, and never touches internal
    `daybreak://` pages or local files.
  - **Pictures** — the per-site no-picture mode. **Blocked** removes
    pictures from every page of that site two ways at once: the network
    filter cancels every image request the site's pages make, AND a
    document-start script registered through the tab's own DevTools client
    hides every image element and strips inline background-image styling —
    so even images Chromium serves from its own cache on a reload or a
    Back/Forward restore (which the network filter can never see) stay
    hidden. Text and layout stay; photos, thumbnails and banner graphics
    do not — handy for slow or metered connections and for sites where the
    pictures are the noise. The choice persists in `site-images.json`,
    applies to the open page the moment it is picked (no reload needed for
    the enforcement, and new pages pick it up from the first paint),
    never touches internal pages or local files, and works independently
    of the ad blocker — both filters share one request hook, so a
    picture-less site costs nothing extra when the blocker is off.
  Below the sections: **Reset permissions** (clears every exception for
  the site so the defaults apply again, disabled while there are none) and
  **Manage in Settings**, which opens the Site settings section directly.
  Internal pages and local files get an honest "nothing to manage here"
  panel instead of the sections. Changes apply at once, persist in
  `permissions.json`, and the popup never follows the tab onto a different
  site — navigating away or switching tabs closes it.
- **Site rules** — every remembered site rule is listed with the site,
  the permission and the choice, each with a Remove button (the site
  falls back to the default). The add-rule form takes a site, a
  permission and Allow/Block: a bare domain is normalized like the
  address bar (`example.com` becomes `https://example.com`), and a site
  rule always wins over the default. Rules and defaults persist in
  `permissions.json`.
- **What stays outside** — internal `daybreak://` pages are never asked
  about, unlisted low-level permissions keep their always-granted
  behavior (fullscreen, pointer lock and the like — no prompts nobody
  asked for), and a request that needs two devices (camera AND
  microphone) is denied whole when one of them is blocked, instead of
  being half-granted.

### Apps

`daybreak://apps` is a small hub for self-contained bundled tools — Tasks,
Notes, Calendar, Weather, Time, the Authenticator and Clipboard history
today — listed
in `pages.js`'s `APPS` array — adding a new one later is just adding an
entry there plus its route in `protocol.handle`. Unlike the generated
pages, an app is typically its own complete static HTML file (like
`2FA.html`) with its own styling and its own `localStorage`-backed
persistence, served as-is rather than templated through `shell()`. The
hub is reachable from the new tab page and from the main menu.

### Tasks

The first app in the hub (`daybreak://tasks`, "Tasks") is a local to-do
list in the Reminders page's visual language. A toolbar row adds a task —
a title and an optional due date — and every row carries a checkbox that
marks it done (strike-through, dimmed, reopen on another click), an Edit
button that loads it back into the toolbar as a save, a Remove button,
and a colored due chip: red **Overdue** when the date passed, plain
**Due today / Due tomorrow / Due <weekday>** otherwise. A meta line shows
"N open · M done" with a slim progress bar, and four filter pills —
**All / Today / Upcoming / Done** — slice the list. "Clear completed"
wipes finished work in one click. Tasks are open tasks first (soonest
due, newest last), done tasks below (most recently finished first), and
the shared `localStorage` store (`dbTasks`) is the same list the New
Tab's Tasks widget renders — adding or checking a task in either place
updates the other instantly through the storage event. Everything stays
on this device.

### Notes

The writing app in the hub (`daybreak://notes`) is a full writing app shaped
like a desktop word processor. The left rail lists every document (title
and last-edited time, searchable, delete on row hover — right-click a row
for "New document" / "Delete this document"); the top bar holds the
borderless document title, the save status and the live word count; the
Docs-style toolbar carries paragraph styles (normal / heading 1–6 / quote),
fonts and sizes, bold, italic, underline, strikethrough, super- and
subscript, text and highlight colors, links (`Ctrl+K`, with a remove
action), the four alignments, bulleted / numbered / checklist lists,
indent, horizontal rules, clear formatting, undo/redo and a Markdown
auto-format toggle — the paper canvas below is a real `contenteditable`
page, printable or exportable to PDF with `Ctrl+P` (the print stylesheet
prints only the paper).

**A real right-click menu.** Right-clicking anywhere in the app opens a
Google-Docs-style menu drawn by the page itself (the native menu stays out
of the way here): Cut / Copy / Paste / Paste as plain text / Select all
with their shortcuts, the full text-formatting set, a Paragraph submenu
(normal, headings 1–6, quote), an Insert submenu — Link, Formula, Image
from URL, **Table with a 5×5 size picker**, Checklist, Code
block, Horizontal rule, Markdown from text — a Markdown submenu (Render
Markdown on the selection, Insert Markdown, the auto-format switch) and a
footer with the live word count. Right-clicking a rendered formula offers
Edit / Copy its TeX / Remove; right-clicking a link offers Copy link
address; right-clicking a document row offers delete. The menu's clipboard
rows keep the editor's focus and selection alive (their mousedown is
swallowed, so Copy always has something to copy and Paste a caret to paste
at), and **Paste reads the clipboard through a resilience chain** — the
main-process reader first, the web Clipboard API second, the editor's own
paste command last — so a flaky native clipboard layer on Linux can no
longer surface as "could not read from clipboard"; the toast is honest
only when every route refused.

**Markdown that actually works — GitHub style.** Parsing is **marked**,
the GFM parser that follows GitHub's own flavor, and the rendered document
sits under **GitHub's markdown stylesheet** (both bundled, served through
the whitelisted `daybreak://vendor` route) — so headings, code blocks,
tables, quotes and links look the way they do on github.com, in both the
paste, typing and on-demand paths. The whole practical set is covered —
headings 1–6, `**bold**`, `*italic*`, `***bold italic***`,
`~~strikethrough~~`, `` `code` ``, fenced code blocks (with the language
kept as a class), GFM **tables** with alignment, `[text](url)` links,
`![alt](src)` images, blockquotes that absorb consecutive lines, bullet /
numbered / **task** lists, rules and paragraphs with soft-wrap — and it
runs on three paths:

- **Paste.** Plain-text pastes (a README copied from a repo's Raw view, a
  note from a code editor) are detected conservatively — fences, tables,
  checklists, `$$…$$` display math, several headings, or a strong signal
  ratio across many lines must agree — and only then convert. Rich HTML
  pastes (a rendered page, a document) keep their formatting, sanitized.
  Ordinary prose never converts, and `Ctrl+Shift+V` or "Paste as plain
  text" always stays literal.
- **As you type.** `#`–`######` + space, `>` space, `-`/`*`/`+` space,
  `1.`/`1)` space, `[]`/`[x]` space, `---`/`***`/`___` + Enter, ```` ``` ````
  + Enter (a real code block — Enter inserts newlines, Tab inserts spaces,
  Escape leaves, and no markdown shortcut fires inside it), `**bold**`,
  `*italic*`, `***both***`, `~~strike~~`, `` `code` `` and `$…$`/`$$…$$`
  convert on space.
- **On demand.** The Markdown dialog and the right-click "Render Markdown"
  convert exactly the text you point them at, even with auto-format off.

GitHub task lists arrive as the editor's own tickable checkboxes (and a
plain item inside a mixed list stays plain, exactly as GitHub renders it);
raw HTML in a markdown paste passes through the sanitizer, so it can never
smuggle scripts into the editor. If the marked bundle ever failed to load,
the built-in block parser takes over automatically — the markdown path is
never lost.

The auto-format **M↓** toolbar toggle (persisted per app) turns the
implicit paths off entirely — nothing then converts unless you ask — so
the editor never surprises you. The inline `$…$` rule is deliberately
picky: the segment must touch both delimiters and contain at least one
math-y character, so prose like "cost $5 to $10 today" stays prose while
`$x^2 + y^2$` becomes math.

Formulas render through the bundled KaTeX, served inside the whitelisted
`daybreak://vendor/notes_render.js` bundle (script + stylesheets with the
fonts inlined, all in one file): `$…$` renders inline, `$$…$$` as a centered display block, and
double-clicking any formula opens a live-preview TeX editor. Rich content
pasted into a document is sanitized on the way in — scripts, event-handler
attributes and `javascript:` URLs are stripped.

**GitHub Markdown mode — a document that IS a README.** The split-panes
button on the toolbar turns the current document into a github.com-shaped
writing surface, per document and remembered across sessions: the paper
swaps for GitHub's **Write / Preview** tab pair. *Write* is a raw
Markdown source editor (monospace, spellcheck off — the Docs toolbar
disables itself, and the browser's own textarea menu makes Cut/Copy/Paste
work there natively). *Preview* renders the source with the same marked
GFM parser **inside an isolated frame carrying GitHub's own stylesheet** —
both the light and the dark variant are bundled and served through
`daybreak://vendor`, so a window in the dark theme previews the README the way
github.com does in dark mode, without ever tinting the rich editor's
white paper elsewhere. The frame is laid out exactly like a README page
(980 px column, GitHub's own padding and typography), task lists render
as GitHub's checkboxes, and `$…$` / `$$…$$` formulas render with KaTeX.
Autosave rides the same 700 ms debounce — the source persists as the
document's own `md` field, independent of its rich-text `content`, so
neither mode can clobber the other and toggling back restores the paper
untouched. The first switch of a document that has only rich text seeds
the Markdown source from it (a best-effort converter walks the editor's
own shapes: headings, bold/italic/strike, inline code, links, images,
nested lists with tickable checklists, quotes, code blocks, rules, tables
and formulas back to their TeX). A document last edited in GitHub mode
reopens there; the New Tab's Recent notes widget deep-links straight into
a document either way.

### Calendar

The second hub app (`daybreak://calendar`) is a local planner in the
Proton Calendar shape. The left rail holds a purple **New event** button,
a mini month navigator (days with events carry a dot; clicking a day
jumps the main view) and the **Calendars** list — three calendars to start
(Personal, Work, Family), each with its color dot, and a click toggles
whether that calendar's events show anywhere.

**Calendars are user-managed categories.** "New calendar" under the list
creates one — a name and one of six colors picked in a small dialog — and
every row offers a pencil on hover (or right-click) that opens the same
editor to rename it, recolor it or delete it. Deleting is guarded: a
confirm states up front where the events go, and the main process folds a
deleted calendar's events into the first surviving one, so nothing is
lost; the planner refuses to drop its last calendar. Ids are minted by
the main process, so events can never orphan.

**Import / Export** sit at the bottom of the rail and carry the whole
planner — calendars and events — as one `.json` file through the same
native dialogs the Bookmarks and History pages use (see *Exporting and
importing data* below). Imports merge: calendars are matched by name
(existing wins its color), events dedupe by calendar + title + start +
end + all-day, so re-importing a file never doubles anything and nothing
already saved is overwritten; a toast reports imported and skipped counts.

The main area flips between **Month**, **Week** and **Day** views of the
same data:

- **Month** paints events as colored chips (timed ones carry their start
  time; all-day ones render as solid chips), three per cell with a
  "+N more" that jumps to the day view; today's cell carries the filled
  number badge. Dragging a chip onto another day MOVES the event — time of
  day and duration survive, multi-day spans included.
- **Week** and **Day** put timed events on an hour grid (48 px per hour,
  scrollable, opened at 7 AM — or 90 minutes before "now" when today is in
  range), with overlapping events lane-packed side by side, a dedicated
  all-day row, and a live current-time line. The day headers jump to the
  day view.
- Clicking an empty day (month) or an empty half-hour slot (week/day)
  opens the event dialog prefilled with that slot; clicking a chip opens
  the editor. The dialog covers title, calendar (color-picked), all-day,
  start and end date/time, location and notes, with Delete on existing
  events; an event ending before it starts is corrected on save.

Events persist in `calendar.json` (timed events as epoch instants, all-day
ones as local-midnight spans; end timestamps are exclusive, so a one-day
all-day event paints one cell, not two) and every open Calendar page
re-renders itself on change through the store auto-sync. Keyboard: `T`
today, arrow keys navigate, `D` / `W` / `M` switch views, `Escape` closes
the dialog.

### Weather

The third hub app (`daybreak://weather`) is a full-page forecast built on
the same key-less Open-Meteo pipeline the New Tab widget uses — one shared,
cached IPC per ten minutes serves the widget, the app and every window at
once, so opening the app costs no extra upstream request. The saved places,
the picked location and the °C/°F unit are the same `localStorage` keys the
widget uses, so a city added in one is already there in the other.

The page reads like a dedicated weather app:

- **The hero** puts the location name over a large live condition icon,
  the temperature at display size, the condition label, the day's high /
  low and the last-updated time.
- **A details grid** carries feels-like, humidity, wind (speed with a
  direction arrow rotated to the real bearing), pressure, precipitation,
  cloud cover, the day's UV index and the chance of rain.
- **Next 24 hours** is a horizontally scrolling strip of hour cards —
  hour, icon, temperature and precipitation probability — so the evening's
  trend is one glance away.
- **A seven-day outlook** lists each day with its icon, rain chance and a
  **range bar**: a colored band positioned within the week's overall
  minimum and maximum, so the warm and cold days of the week are visible
  as shapes, not just numbers. Sunrise and sunset close the list.
- **The location picker** is the widget's popover, full-page style: a
  debounced worldwide city search, saved-place chips with one-click
  switching and a × to remove, and a "Use my location" re-detect.
- Everything **refreshes itself** on a ten-minute cadence while the page
  is visible — a backgrounded Weather tab fetches nothing — and an
  unreachable network degrades to a clean retry card, never a dead page.

### Time

A stop in the hub (`daybreak://time`, "Time") is a desk clock and
reminder tool, three panels deep:

- **A hero clock with two faces**: a glassy gradient panel holding either
  the analog dial or the flip board, chosen by a compact **Analog / Flip**
  segmented switch in the panel's corner. The **analog** face is a real
  instrument: a layered bezel (outer ring, subtle inner shadow ring, raised
  face plate), a glass glint arc, sixty whisper-light minute ticks under
  twelve heavier hour ticks, the numerals 12/3/6/9 at the quarters, and
  hour, minute and accent second hands built as groups with a thin bright
  facet and a soft drop shadow riding each rotation — so the hands read as
  raised machined metal and
  GLIDE: hour and minute sweep continuously and the second hand lands each
  second with a tame mechanical tick instead of jumping or overshooting
  (big resync
  jumps snap rather than spin). The **flip** face is a split-flap clock —
  six cards (HH:MM:SS), each a physical-looking tile with a gradient face,
  a hairline seam and a soft shadow, whose top half swings down when its
  digit changes; the animation is self-healing, so an interrupted flip can
  never leave the card's top and bottom halves showing different digits —
  including a flip interrupted by the page being frozen or hidden: the
  card repaints itself on the next tick — and the flap is tuned crisp
  (~0.13 s fold + 0.13 s rise) so a per-second flip reads as one quick
  flick rather than a card that sits half-changed for half the second,
  and the AM/PM chip and the full weekday/date line sit under
  the board. The choice persists in the same shared-store key the New
  Tab's Time widget reads, so switching here re-styles the home-screen
  widget instantly (and the other way around). Beside the clock, the full
  weekday/date line and the local IANA time zone as a pill. The tick
  updates the clock and the world clocks once a second, but the page owns
  NO timer while hidden — the interval is cancelled on hide and rebuilt on
  show, so a backgrounded Time page never wakes at all and resyncs from
  the clock on return.
- **World clocks**: the user adds any city from the real IANA time-zone
  database — a curated common-cities list first, the complete
  `Intl.supportedValuesOf('timeZone')` catalogue behind it — and every
  row renders its own miniature analog dial (the same three smooth hands
  at 34px, driven by the zone's real time) beside the city's live time,
  its region and its offset against the local zone (`+5:30h`,
  `−5h · prev day`). Daylight saving comes from `Intl` itself, so nothing
  goes stale, and the per-zone `Intl.DateTimeFormat` objects are cached,
  so a tick costs no formatter construction. The list lives in the page's
  `localStorage` — the same key the New Tab's Time widget reads — so the
  app and the widget are one configuration viewed twice.
- **Reminders**: a title, a date-time and a repeat (Once / Daily / Weekly
  / Monthly), listed with the formatted due time and a live "in 2h 15m"
  label, with Edit and Remove on each row; past one-shots dim and read
  "Rang". Reminders live in the MAIN process (`reminders.json`, the
  `time:reminders:*` IPC), and a single 20-second sweep there raises a
  **real system notification** at the due time even when no Time page is
  open — clicking the notification focuses the last-used window and opens
  `daybreak://time`. One-shots mark themselves done; repeats advance past
  every missed occurrence so an overnight machine still rings the next
  scheduled time exactly once. Open pages re-render themselves through the
  store auto-sync the moment a reminder changes anywhere.

### Instant internal pages

Opening any internal page — or a new tab — costs no renderer cold-start,
no string building and no re-encoding: every internal page's HTML is
prebuilt once right after startup and kept as the exact UTF-8 bytes the
protocol hands out (a Map hit and a zero-copy `Response` per request —
the page string is never re-encoded on the navigation path), and each
window keeps one pre-created, `about:blank`-parked `WebContentsView`
whose renderer process is already alive. A new tab hands its URL to that
warm view (after clearing the placeholder from history) and the pool
refills a beat later; the spare dies with its window. Fresh views also
paint the theme's page background from their first frame instead of
Chromium's white default, so no navigation ever opens with a white flash
— the cheapest possible "this feels slow" signal, gone for one call per
view. The spare pool is RAM-aware: when the system reports low free
memory the pool stops refilling (a spare is a whole renderer), trading
the instant next tab for headroom on starved machines. The same
preferences object builds both pooled and fresh views, so a recycled
renderer is configured exactly like a brand-new one.

### Clipboard history

Another app in the hub (`daybreak://clipboard`, also "Clipboard
history" in the main menu) keeps the last 1,000 copies made anywhere on
the computer while Daybreak runs: the main process reads the SYSTEM
clipboard directly, and each new text lands in a searchable list, newest
first — so an earlier copy is one click away again no matter how many
copies happened since. The poll does not rely on in-app copy events:
copies made in other applications, while every Daybreak window sits in
the background, or in quick succession all land in the store. Its cadence
serves the same history with a fraction of the wake-ups: while copies are
actually arriving it samples every 500 ms (that burst window is what
keeps two quick copies from collapsing into one), once the clipboard has
been quiet for 12 s the cadence relaxes to 1.6 s (a fresh change snaps
it straight back), after five quiet minutes it drops to 4 s, after half
an hour of quiet it hibernates at 10 s (an overnight session wakes the
process roughly twenty times less often than a fixed twice-a-second poll
would, with the burst tier still snapping back on the first detected
change), and with every window closed the poll pauses entirely. Clicking
a row (or its Copy button) writes that entry back to the clipboard
behind a confirmation toast; Remove drops one row; Clear
all asks first and then empties the recorded history, leaving the
clipboard's current content alone. The store persists in
`clipboard.json`, capped at 1,000 entries with the last 100,000
characters per entry; consecutive duplicates collapse, and re-copying an
older entry records it again as a new copy. The page is an auto-sync
surface — copies made in another window appear in the open page at once.
Two things are deliberately never recorded: re-copying an entry from the
history page itself, and every password copied from the Passwords page
(a short suppression window around the app's own secret writes keeps the
store free of them).

The history moves between machines with its own export/import pair, the
same document pattern the bookmarks, history and calendar exports use.
**Export** writes a readable JSON file (`daybreak-clipboard-DATE.json`,
`{ app, kind: "clipboard", version, exportedAt, count, items }`, each
item `{ text, timestamp }`) through a native save dialog — behind a
warning, because copied text can be sensitive and the file carries every
recorded copy as plain text. The export is a copy: the history itself
stays untouched. **Import** opens a file through a native dialog and
MERGES it: rows dedupe by text + timestamp (re-importing the same file
adds nothing), valid rows keep their original capture times so the
merged list reads in true chronological order, text is re-clamped to the
per-entry cap and the merged store back to the 1,000-entry ceiling, and
the toast reports how many rows landed and how many were already
present. Ids never leave the device — import regenerates them.

### Address bar

Non-URL input goes to the configured search engine, and typed domains
resolve the way you would expect (`example.com` becomes
`https://example.com`). The **home page shows a blank bar** — like the
New Tab page of a desktop browser, the internal home address never
appears in it, and typing starts from an empty field. `Ctrl+L` focuses
the bar with the whole URL selected. Clicking the bar behaves like a
desktop browser's: the first click selects everything so typing replaces
the URL, and clicking again while it already has focus just places the
caret where you clicked, so selecting part of the URL by hand still
works. `Enter` navigates and `Escape` blurs.

### Tabs

Tabs can be created, switched, closed, duplicated, pinned, muted, and
dragged to reorder (pinned and unpinned tabs stay in separate groups).
When there are more tabs than fit, the tab strip scrolls horizontally with
the mouse wheel (horizontal trackpad swipes too), and the active tab is
scrolled into view whenever it changes. The scrolling SNAPS to whole tabs:
after each wheel burst stops, the strip settles on the nearest tab
boundary, so a resting strip never shows a tab sliced in half — you always
see complete tabs, with at most a partial tab peeking at the far right
edge as the ordinary "there are more tabs" cue. The last 25 closed tabs
are remembered and can be reopened with `Ctrl+Shift+T`. Right-clicking a
tab also offers **Archive tab**: the tab is parked for real — the renderer
closes, the address, title, favicon and last snapshot survive in the
archive, and the Performance page lists and restores parked tabs. With
Memory Saver on, the same menu offers **Memory save** / **Resume tab**
(see Performance below).

#### Tab hover preview

Resting the pointer on a tab for half a second floats a small mainstream-browser-style
card under it: the page title, its host, and a screenshot of the page. The
ACTIVE tab is captured live; a background tab shows the frame grabbed the
instant it was switched away from (the only moment its view still has real
size), keyed by URL so a navigation invalidates it — a discarded tab keeps
showing the last frame it ever had — and a tab PARKED by the Memory Saver
now always carries its page: a thumbnail is captured at the moment of
parking, so the preview shows the parked page with its saving figure
underneath (see Memory Saver). Anything without a usable frame gets a
neutral placeholder instead of a broken image. The card
follows the chip horizontally, never leaves the window, and clicking it
switches to that tab; leaving the tab (or scrolling the strip, opening any
menu, or the tab vanishing) dismisses it.

Dragging a tab out of the strip — releasing it below the toolbar — tears
it off into a new window placed near the drop point. Dragging a tab over
ANOTHER Daybreak window instead — its tab strip or its page area — moves
it into that window: over the strip, an insertion line shows exactly where
while you hover and the tab lands there on release; over the page area it
appends; over the desktop a new window is torn off at the cursor, as
before. The put-it-back gesture works in every direction, the window the
tab was dragged out of included — and the move carries the tab's LIVE page
across: the view itself is re-parented between windows, so the page never
reloads, keeping its scroll position, typed input, session (logins
included) and its whole back/forward history. The new window inherits the
source window's privacy mode (a private tab detaches into a private
window), a tab can never be dropped across the privacy boundary (that drop
tears off instead), the moved tab never enters the reopen list, and it
arrives ungrouped. Dragging the last tab out closes the emptied window;
dragging within the strip still reorders; releasing back over the own
toolbar stays an ordinary reorder — no accidental windows; and the dimmed
tab previews when a drag has left the strip. The torn-off window is shown
only after its toolbar has finished loading, so the first frame already
carries the complete toolbar — no flash at the tab bar, the URL bar or the
bookmarks bar when a tab is dragged out.

#### Tab groups

Right-click a tab and choose **Add to group** — a new group, or any group
that already exists in the window. The group renders as one continuous
shape, the way mainstream browsers draw them: a 1px outline in the group
color wraps the label pill and every member tab, member tabs sit on a
light tint of the group color (the active tab keeps its raised look, and
the block's inner corners are squared off so the outline reads as one
container), and the label is a solid pill in the group color carrying the
group's name in white. New groups start unnamed — just a solid color dot
— until you name them. A COLLAPSED group becomes a small floating chip —
the group's initial in a solid pill, wrapped by a fully-visible rounded
outline that floats 3px above the toolbar line (an unnamed group collapses
to a circle around its dot) — so the outline is never sliced by the strip's
bottom edge, and hovering the chip tells you the name, the tab count and
that a click expands it.

- **Adding to a new group opens the group editor** right under the new
  chip: the name field starts empty and focused so typing names it
  immediately, an eight-color palette sits beside it and applies the color
  live, and Save (or `Enter`) commits the name. The same editor opens from
  the pill menu's Rename….
- **The label pill is the group's handle**: click it to collapse (the
  block folds into a small pill showing the group's initial — or just the
  dot when unnamed; click again to expand) and right-click it for the
  group menu — **New tab in group** (creates an active tab already filed
  into the group), Rename…, eight colors, Ungroup all tabs, and Close
  group (closes every member at once). A collapse never hides the active
  tab: collapsing the group that holds it first moves focus to a tab
  outside the group, and if the whole strip is one group the collapse is
  refused.
- **Dragging the label moves the whole group**: the label pill plus every
  member tab travel as one block, drops aimed inside another group snap to
  that group's nearest boundary (groups are never split), pinned tabs are
  never crossed, and collapsed groups drag by their header alone.
- **Membership follows the DRAGGED tab only**: dropping it between two
  tabs of the same group adds it to that group; dragging a member away
  from its block removes it (and a group whose last member goes away
  disappears); dropping it back adjacent to its own block keeps it in.
  No other tab changes membership from someone else's drag — dragging a
  grouped tab across an ungrouped neighbor never pulls that neighbor into
  the group — and a one-tab group travels with its member instead of
  evicting it. A group with a single member is a legitimate state.
- **Pinned tabs never join groups** — the menu entries hide for them, and
  pinning a grouped tab pulls it out.
- Every tab added to a group moves to sit directly after that group's
  last member, so groups stay contiguous blocks; joining a collapsed
  group un-collapses it so the new member is visible.
- Groups are per-window, session state: closing the window ends them, and
  a tab torn off into a new window arrives ungrouped.

#### Drag a link to open it in a new tab

Dragging a link (or an image) out of a page and releasing it opens it as a
new tab of the current window — dropped onto the page, or released outside
the window entirely. What is deliberately left alone: the app's own
reorder drags (New Tab tiles, bookmarks rows), drops into text fields
(the URL is inserted as text there, as usual), and drop targets the page
itself accepted (a site's own drop zone runs its own handler). A drag
that never really moved counts as a click, not a gesture. The link opens
in the sender's window, so a private window's dropped links stay private,
and the URL is validated in the main process before anything loads.

### Split screen

"Split screen" on a tab's right-click menu puts that tab into the LEFT
half of the window immediately and floats a picker panel on the right
half listing every other open tab — favicon, title, host, a Pinned tag.
Clicking one snaps it live into the right half; Esc, Cancel or a click
on the backdrop calls the whole attempt off and restores the single tab
(the picker is the one state where the toolbar overlay legitimately
stretches over the whole window — a WebContentsView cannot pass clicks
through, so during the pick the left pane is intentionally inert).

Both halves are real tabs, and the pair carries the full mainstream split-screen
feature set:

- **A draggable divider** sits between the panes: a 4px line inside a
  16px-wide view whose transparent margins are the grab area, so catching
  a 4-pixel line is not a precision sport. Dragging resizes both panes
  live, and it is SMOOTH by construction: on press the strip's view
  stretches over the whole content area (its page is transparent, so the
  panes stay visible) and pointer capture keeps every pointermove
  arriving no matter how fast the cursor sweeps — each move carries its
  exact content x, the ratio is recomputed per event, and the relayout is
  coalesced to one pass per 16ms frame, so the panes track the cursor at
  display rate (a 1000Hz gaming mouse costs no more CPU than a 125Hz
  one). The strip line and the hover pill follow the cursor directly
  during the drag, clamped to 15–85%. A cursor poll remains as the safety
  net for the two places pointer events cannot see — the toolbar strip
  and a cursor released outside the window — and it runs only while a
  drag is live, so idle cost is zero. Double-clicking (or the pill's
  reset button) glides the panes back to 50/50 over 200ms with an
  ease-out curve instead of snapping.
- **A hover pill on the divider** offers Swap sides, the 50/50 reset and
  Exit split screen.
- **Closing a side** (either pane's ×) closes just that tab; the survivor
  returns to full width. Clicking any other tab in the strip also leaves
  split mode.
- **Focus follows the page**: clicking inside a pane focuses it — the
  focused pane gets the solid accent underline in the strip (the other
  pane a dashed one), and the address bar, find bar and keyboard
  shortcuts steer the pane that is in front. `st.activeId` IS the focused
  pane, so every existing toolbar behavior simply works on it.
- **Memory Saver leaves both panes alone**: a visible half of the window
  is never throttled, frozen or discarded, exactly like the active tab.
- Dragging a pane out of the window (tab tear-off) tears the split down
  cleanly, and a window's divider view dies with its window.

### State updates

Every tab reports loading state, title, and navigation changes back to
the overlay through a single `tabs:update` push. Busy pages can fire many
of these in a burst (a page with a lot of embedded content, or one that
does frequent client-side navigation), so `pushState()` coalesces bursts
into at most one update roughly every 16ms rather than sending one
message per raw event, and the overlay only rebuilds a given tab's DOM
element when that specific tab's own visible fields actually changed.
History and downloads records are saved to disk on a similar debounce,
rather than a synchronous write per event, and are capped at 5000 and 500
entries respectively. Each tab's navigation and audio state (the values
that need a call into the native `WebContents` binding) is cached and only
re-queried when a navigation, media, or mute event for that tab occurs,
rather than for every tab on every update.

### Internal-page auto-sync

The internal pages no longer need a manual reload after a data change.
Every persistence funnel in the main process — bookmarks and folders,
saved passwords, history, downloads, settings — also announces the change
with a small `store:changed` push naming the data kind, delivered to
every open tab (only `daybreak://` pages have the listener; web pages
receive nothing they can see). Each page registers the kinds it cares
about and re-fetches and re-renders itself in place when one arrives:
the Bookmarks page follows any bookmark or folder change (including a
bookmarked site renaming itself), the Passwords page follows logins,
the History page follows browsing, the Downloads page follows download
progress (coalesced like the debounced disk writes), the New Tab tiles
and the Recently visited widget follow bookmark, history and
favicon changes, the Calendar page follows event changes, and Settings
re-applies values changed in another window while skipping the control
you are typing in. Revealed-password state and the scoped view survive
the refresh; the toolbar overlay keeps its own separate, faster push path.

### Memory Saver

On by default; the switch lives in Settings → Performance and on the
Performance page. It turns background tabs through a three-tier lifecycle,
swept every 15 seconds:

1. **Throttle — after 30 seconds hidden.** Chromium's background throttling
   applies to the tab: timers run at a budgeted wake rate and animations
   (never painted anyway) stop. A tab that is still LOADING is never
   throttled — middle-click opens and startup restores finish at full
   speed by the time you click them — and a minimized window's active tab
   throttles too, unless it is playing audio.
2. **Freeze — after the freeze delay (any 1–60 minutes, 3 by default).** A
   tab with no live media and no WebSocket/EventSource/WebRTC connection is
   frozen through the DevTools protocol: JavaScript pauses while the DOM,
   the typed values and the whole heap stay in RAM. Switching back resumes
   it instantly — no reload, nothing lost. Since 1.6.0 this is a hard
   rule: the wake ladder that verifies every resume is reload-free by
   design, and its patience scales with how long the tab sat parked, so a
   slow-waking long-frozen page still comes back in place with its live
   DOM; only a renderer that has actually died is rebuilt from cache with
   the scroll+form snapshot replayed — the same treatment a crashed
   renderer already gets.
3. **Discard — only under real pressure, and OFF by default.** The renderer
   is killed (the tab reloads on revisit) only when system free RAM drops
   under the threshold or when more tabs sit frozen than the frozen-tab cap
   allows — and since 1.5.0 BOTH thresholds ship at 0, which disables the
   tier entirely: Memory Saver must never force a reload, so by default a
   tab keeps its state no matter how long it sits in the background, and
   the lifecycle is throttle + freeze only. Settings values left at the old
   shipped defaults (1024 MB / 24 tabs) migrate to 0 automatically; a value
   you set yourself is kept, so desks that want the old trade can re-arm
   either tier (any value from 0 — never discard — to 16384 MB, cap 0–500).
   Frozen tabs would go first, and a burst cap keeps one sweep from
   emptying the window.

All three thresholds are free-form numbers in Settings → Performance —
"Freeze inactive tabs after" (minutes), "Discard tabs when free memory
falls below" (MB), "Frozen tab cap" (tabs) — saved the moment you type
them and re-read by the next 15-second sweep.

Protected in every tier — never throttled, frozen or discarded: the active
tab, pinned tabs, anything currently playing audio, pages using WebRTC,
pages you typed into, tabs still loading or showing DevTools, and every
host on the "Never discard these sites" list (one host per line,
subdomains included automatically). Before a renderer actually dies, the
tab's scroll position, form values (never password fields) and inner
scroll containers are snapshotted — captured on `visibilitychange`, the
moment Chromium itself recommends — and replayed after the reload.

**Manual memory save** — right-click any background tab and pick
"Memory save" to park it NOW, skipping the freeze delay, in ONE click
(form-dirty and live-connection tabs included: freezing keeps DOM and
typed values in RAM, so nothing is lost; the active, pinned, loading and
audible tabs don't offer the item). Right before the freeze lands, the
page's scroll position and typed values are captured fresh — the one
moment it can still run the collector — so nothing is ever stranded. A
parked tab's menu flips to "Resume tab" — waking it WITHOUT switching to
it — and its chip dims subtly. **Hovering a parked tab's chip shows the
page AND what it is freeing**: the hover card floats with the page's
preview on top — a thumbnail is captured at the moment a tab is parked
(the view is briefly sized up for the capture while staying fully covered
by the active tab, so nothing flashes), which means even a tab that was
never opened on screen shows its page — and right under the preview a
green Memory Saver row: "Frozen by Memory Saver — saving N MB" for a
frozen tab (the working set the renderer held when it was parked, minus
what the frozen process still holds, measured live) and "Discarded by
Memory Saver — saving N MB" for a discarded one (the whole renderer
working set at the moment it died). The numbers come from the same
per-process metrics the Performance page's task table uses, matched to
the tab's renderer by PID; a measurement failure simply leaves the row
out rather than showing a wrong number.
Clicking a parked tab resumes it
instantly, as always — and the resume is VERIFIED by a deliberately
PATIENT wake ladder, because a reload is the one outcome that throws away
exactly what the freeze was preserving (the live DOM). About a second
after a parked tab wakes it is pinged; a healthy page answers and nothing
happens, while a page that stays silent is nudged back to active and
pinged again — and the ladder's patience scales with how long the tab sat
frozen: two rounds with a 1.5-second window for a recently parked tab,
three rounds with 2.5–4-second windows after 5/30 minutes of parking
(a long-frozen page spends its first seconds re-rasterizing, so it gets
waited for, not reloaded), and the ACTIVE tab — the page you are looking
at — gets one extra round on top. Even the `unfreeze` path that cannot
reach the protocol (DevTools owns the client) hands the job to the ladder
instead of reloading on the spot. Only a page that stays silent through
EVERY round falls through to the reload-from-cache rung with its snapshot
replayed — and that last rung is precisely why "scrolled to the top of a
page I was reading" used to happen: a fresh document starts at the top.
A parked tab therefore never comes back as a blank page no matter how
often it is clicked, and almost never reloads at all.

Beyond the tiers, **Archive tab** (right-click a tab) parks a tab for
real: the renderer closes and only the address, title, favicon, pinned
flag, timestamp and last snapshot survive in `archived-tabs.json`. The
Performance page lists parked tabs and restores them into the current
window, snapshot replayed; `Ctrl+Shift+T` still brings a just-archived
tab straight back if that is what you wanted.

Private-window tabs take part in the lifecycle just as safely — the view
is recreated inside the same in-memory partition, so nothing touches disk.

### Performance page

`daybreak://performance` stands alone on purpose. It is reachable from the
main menu (Performance) and from Settings' left menu, but the two must
never be mistaken for each other: the Settings page keeps its own left
menu with a Performance section (the tier controls), while this page
carries its OWN layout — a header band with the Daybreak mark, a Memory
Saver card (the same setting as the Settings section; flipping it on
either page updates both live, and the card links straight to
Settings → Performance), a live **Tab lifecycle** card with four counters
(protected, throttled, frozen, discarded) and a system-memory line with a
free-RAM bar, the **Archived tabs** list (Restore / remove per row, Clear
all behind a confirmation — parking happens from a tab's right-click
menu), and a task-manager-style process table listing every Daybreak
process with its memory and CPU use, read from Electron's
`app.getAppMetrics()`. Processes that belong to a tab are labelled with
that tab's title and URL, and all of it refreshes every two seconds.

Page-load speed work lives alongside it: background tabs keep normal
process priority and covered windows keep painting, while per-tab timer
throttling is the lifecycle's decision (loading tabs always run at full
speed so background opens finish by the time you click them), each tab
view compiles and caches page script eagerly
(`bypassHeatCheckAndEagerCompile`), the HTTP disk cache gets a fixed
256 MB budget so repeat visits serve most sub-resources locally, GPU
rasterization and zero-copy are enabled at startup, the New Tab page HTML
is prebuilt at startup so the first tab renders instantly, and on Windows
the native occlusion calculation is skipped so covered windows never
stall. Two deeper levers sit underneath all of it: renderer processes are
POOLED — a limit scaled to system RAM (8 on 16 GB machines, 6 on 8 GB,
tighter below) makes same-partition tabs share renderer processes instead
of one process per tab, which is most of what "browsers eat RAM" means,
while the private window's in-memory partition never shares with the
default session — and Chromium's intensive wake-up throttling collapses a
hidden page's timers to one wake per minute after five minutes hidden, so
an unprotected idle background tab spends essentially no CPU. The
always-on timers the app itself runs are shaped too: the clipboard
watcher samples fast only while copies are actually arriving (500 ms
burst, 1.6 s relaxed after 12 s of quiet, 4 s after five minutes,
10 s after half an hour — paused entirely with no window open — see
Clipboard history), the internal pages that own recurring timers run them
ONLY while the page is visible (a hidden Performance tab polls no
metrics, a hidden Calendar redraws no now-line, a hidden Passwords tab
makes no 2FA code round trips, a hidden New Tab runs no clock tick), and
under real RAM pressure the spare
renderer pool is dropped before any parked tab is touched — each spare is
a full Chromium renderer, and under pressure it is the cheapest RAM in
the app to give back. No benchmark
numbers are claimed here; measure on your own hardware.

### Downloads tray and save folder

The download button sits in the toolbar's first slot right of the address
bar and opens the downloads tray: the newest downloads newest-first with
live progress, speed and ETA on the running ones (plus a × quick-cancel),
plus three actions — **Show all**
(the Downloads page), **Clear list**, and the folder picker. The button
carries a count badge while downloads are running, and the tray is fed by
the same store broadcasts as the Downloads page, so a download started in
any window updates every other window at once.

A finished download carries its own quick actions, in the tray and on the
Downloads page alike:

- **Open** — the file opens with whatever app the OS picks for its type
  (the row's click action).
- **Open in Daybreak** — the file opens as a tab of the current window
  instead: HTML pages, images, PDFs and plain text render in the built-in
  viewer, so a download can be inspected without leaving the browser.
- **Show in folder** — the OS file manager reveals the file with it
  selected.

A running download offers **Stop** and **Cancel** — Stop halts the
transfer but keeps the partial bytes and their resume point (the row
parks as "Stopped", and Continue picks up from that exact byte), while
Cancel deletes the partial file and any sidecar, so Cancel means gone.
An interrupted download offers **Resume** (and **Show partial**) when
its bytes survived; Resume continues from exactly where the bytes
stand — see the turbo section below.

Where downloads land is a setting: **Settings → Downloads → Location**
opens the native directory picker (the tray's folder button opens the same
picker). The default is the system's own Downloads folder — the empty
choice — and a chosen folder is applied to every download automatically,
without a save dialog, with duplicate names getting " (1)", " (2)"
appended. A folder that no longer exists on disk (unplugged drive,
cleaned-up profile) falls back to the system default instead of failing
every download.

**Per-site download folders** live in **Settings → Site settings →
Download folders** and in the URL-bar site-info popup's Downloads
section: give one site its own directory and everything downloaded from
that site lands there, while every other download keeps going to the
general Location. The site's rule always wins over the global folder, a
rule whose folder vanished from disk falls back like any other missing
folder, and a change made in one window appears in the others
immediately. Rules are keyed by and match the site's **EXACT host** —
a rule for `demo.sth.com` fires only for downloads from
`demo.sth.com` and never for the parent domain (`sth.com`), another
subdomain (`other.demo.sth.com`) or a look-alike; paths on the same host
are that site, so typed paths are stripped to the host and a rule cannot
be scoped to a path. Every rule is **off by default** and carries its own
On/Off toggle: picking a folder turns the rule on, the toggle parks it
without losing the chosen folder (an OFF badge marks the parked rules in
the Settings list), and Remove clears it so the site goes back to the
general folder.

### Turbo downloads: speed, stability, and the Download settings section

From 1.5.0 the download path has a fast lane. When a download starts, a
ranged probe asks the server for its first two bytes; if the answer proves
byte ranges work (HTTP 206) and a plain GET with the tab's own cookies
returns the file, the engine takes over and fetches the file as up to
sixteen parallel connections writing into one file — the aria2/IDM shape
of an accelerated download, which is what makes big files come down
several times faster on busy servers and long routes. Anything the probe
doesn't fully trust — small files, `blob:`/`data:` saves, POST-only
endpoints, auth quirks, servers that force compression — never touches
the engine and keeps the standard Electron path untouched, so unusual
downloads can never break. Stability rides on top of speed:

- **Retries and a stall watchdog** — every connection carries its own
  retry budget with backoff, and a connection silent for 8 seconds is
  dropped and re-requested from its own offset instead of blocking the
  file forever; a request that dials but never receives its response
  headers within 7 seconds (a network that reconnected but is not
  actually routing yet) is dropped the same way instead of sitting until
  the multi-minute connect timeout. If-Range (ETag, else Last-Modified)
  rides on every ranged
  request, so a file that changed on the server mid-download is detected
  instead of being spliced together from two versions.
- **Resume everywhere, from where it stopped** — an interrupted download
  keeps its partial bytes plus a sidecar file
  (`<savePath>.daybreak-dl.json`) describing every segment; resume
  continues from exactly those bytes, automatically with a budget or
  from the button, including after an app restart. Even a download that
  has to be RE-REQUESTED (engine gone, the auto-heal after a
  reconnect, a native item that cannot resume) keeps its bytes: the
  re-request reuses the entry's own path (never "file (1).zip"), and a
  validator check (ETag / Last-Modified / size) decides whether the
  on-disk prefix is provably still this file's — proven bytes are
  carried into the new engine as a finished segment, so a download cut
  at 5% picks up at 5% instead of restarting from zero. Failed rows
  offer **Continue** (resume from the bytes on disk), **Retry** (delete
  the partial and start the file over on the same history row) and Show
  partial; running rows offer Stop and Cancel, and the toolbar tray's
  rows carry the same stop / continue quick actions.
- **Verified completion** — a download only reads "Completed" after its
  byte count matches the server's Content-Length; a truncated file can
  never masquerade as finished. The bytes themselves are guarded too:
  every network chunk is delivered into the file whole, in buffer-sized
  pieces (a single TCP chunk larger than the 256 KB write buffer used to
  truncate silently and leave mid-file holes on fast connections), the
  per-segment write chain keeps every piece ordered, and a 32 MB
  byte-identical download test over a real HTTP server gates each
  round. The endgame is honest about itself too:
  the row reads **"Finishing…"** from the moment the last socket is done
  until the verification lands, and the disk flush runs in the background
  after the Completed flip (the bytes are already complete in the OS
  cache) — no more silent sit at 100%. Two further tails are trimmed on
  top: a segment whose FINAL byte just landed flushes and finishes
  immediately instead of waiting for the server to close the connection
  (a hung keep-alive socket used to park the last segment until the stall
  watchdog's whole silence window), and every state flip — Finishing,
  Completed, Failed, Paused, held for the network — broadcasts to every
  window IMMEDIATELY instead of riding the debounced store write, so the
  gap from 100% to Done is the file close, not a silence. The percent
  itself is honest too: it is FLOORED, with one decimal inside the last
  percent (a 99.4% tail used to round UP to a frozen-looking "100%" while
  the final megabytes still crawled), and the endgame carve floor dropped
  from 2 MB to 512 KB so the last pieces split and download on up to the
  full connection budget instead of one throttled socket crawling the tail
  alone.
- **Failed shows fast when the internet dies** — the OS connectivity flag
  can stay "online" while the actual route is dead (router up, WAN down,
  a captive portal, a VPN tunnel that dropped inside a still-connected
  socket), and a download in that state used to sit at a frozen percentage
  for up to a minute before any word of failure. A dead-pipe watchdog
  now trips when a running download receives ZERO bytes for 12 seconds
  while its sockets should be streaming: the engine parks exactly like
  an offline flip, the row flips to **Failed — "No internet connection —
  it resumes automatically when the network is back"** with Continue and
  Retry buttons within seconds, and the probe-hold auto-resumes it the
  moment traffic actually flows.
- **Native-path resilience** — downloads that stay native (small files,
  no-range servers) get the same auto-resume instrumentation, so a
  network hiccup heals itself instead of surfacing "Failed".

Phase 1 of the download improvement plan refines the start and the
controls without touching any of the correctness machinery above:

- **Stream while probing** — Electron's item keeps streaming while the
  ranged probe decides, so a slow-responding server no longer delays the
  first byte (the old probe window could hold bytes for up to ~9.5 s). A
  probe hit costs only the round trip's kilobytes; a miss continues
  natively with nothing lost.
- **A true Pause** — Pause keeps bytes, Cancel deletes them. Pausing
  flushes the segment chains, writes the sidecar, closes the file and
  stops the sockets; Resume continues from the exact offsets on disk.
  (The row button is labeled **Stop** — halting a running download must
  not require killing the internet or deleting anything.)
- **Instant, network-aware healing** — a connectivity watcher holds live
  engines while offline without burning any retry budget and resumes them
  the moment the network is back (sleep/wake included), instead of
  waiting out the exponential backoff. The existing budget still guards
  against a router flapping every few seconds. And for the harder case —
  the OS already says "online" but the route is not actually ready (a
  Wi-Fi that reassociated before its gateway came up) — the engine
  parks on a **probe-hold**: a tiny ranged GET against the download's own
  URL, retried every 2 seconds for up to five minutes WITHOUT touching
  the retry budget, resuming from the exact offsets the instant one probe
  gets a real answer. That is what shrank the "it reconnected, but I
  waited up to a minute for it to continue" gap down to about a second.
- **Concurrent downloads share the host fairly (the host-share dial
  governor)** — Chromium's stock HTTP/1.1 pool allows only 6 sockets per
  host (the `max-connections-per-host` switch Daybreak sets is a
  Bromite/ungoogled-chromium patch that stock builds silently ignore), and
  the engine's whole connection budget used to queue INSIDE that pool,
  served FIFO: a second download from the same host — its probe, its first
  segments, even its native fallback — waited behind the first download's
  entire queued pile and sat at 0% until the first one fully drained. The
  engine now dials every ranged request through a per-engine slot gate
  sized to its fair share (connections ÷ live engines on that host — a
  download alone keeps the full budget and behaves exactly as before);
  when a newcomer appears, the established engines shrink by dropping
  their NEWEST — queued — requests first (live sockets keep streaming,
  dropped requests re-dial from their own offsets with no retry-budget
  burn and no backoff); and while a probe is pending on a host, every
  engine there halves its share so the probe dials within a round trip.
  Two downloads of one site now progress side by side instead of one
  starving the other.
- **Per-download diagnostics** — each row shows a dim line with the time
  to first byte, the probe duration, live/peak/average socket count,
  retries, stalls, dynamic splits and the slowest segment; the main
  process logs one scoreboard line per finished download. This is the
  measurement layer the rest of the plan is checked against.
- **Connection ramp-up (experimental, default off)** — a Download
  settings switch: start a fresh download with half its connection budget
  and add one connection every couple of seconds only while the total
  speed keeps climbing.

**The enterprise-grade layer.** On top of everything above, 1.5.0 ports the
control layer the serious open-source download managers (aria2, Free
Download Manager, IDM, AB Download Manager) are known for — deliberately
as a layer that never touches a single byte of the correctness machinery
(resume, If-Range, the completion gate, the host-share governor), so the
features Daybreak already ships keep behaving exactly as they did:

- **A download queue** — "Max parallel downloads" in Download settings
  caps how many downloads run at once (default: unlimited; 1–8 otherwise,
  aria2's `--max-concurrent-downloads`). Beyond the cap a new download
  parks as **Queued** — its item is paused before it writes a byte — and
  the queue pump promotes waiters in start order the moment a slot frees
  (a completion, a failure, a Pause or a Cancel all free slots within a
  tick). A queued download's probe decision is recorded while it waits and
  applied at promotion, so it starts instantly with no second round trip;
  **Start now** jumps the queue on purpose, and the toolbar tray labels
  queued rows too. The queue is soft for self-healing: an interrupted
  download resuming on its own may momentarily exceed the limit, but a NEW
  download never starts past it, and a queued row left by a restart
  becomes an honest Failed row with a working Resume.
- **A total bandwidth limit** — "Total bandwidth limit" caps ALL running
  downloads COMBINED (aria2's `--max-overall-download-limit`, the IDM
  Speed Limiter). The budget is split evenly between the running
  downloads and rebalanced every 250 ms: a lone download gets the whole
  cap, a newcomer's share flows back to the rest with no relaunch. Where
  a per-download cap also exists, whichever is tighter wins. Turbo
  downloads only — the native path is Electron's own streamer.
- **Checksum verification** — a **Verify** button on every completed row
  opens a strip where the publisher's digest is pasted: `sha-256=9f86…`,
  `SHA256: 9f86…`, a bare hash (MD5/32, SHA-1/40, SHA-256/64, SHA-512/128
  hex digits are recognized by length), or even a `<digest>  <filename>`
  line from a SHA256SUMS-style checksums file. The file is hashed
  streaming in 16 MB windows — a multi-GB verification never blocks the
  main process — the row reads "Verifying…" meanwhile, and the verdict
  (**Checksum verified** in the accent color, or **CHECKSUM MISMATCH — do
  not trust this copy** in red) is recorded on the entry permanently.
- **A min-free-space guard** — a download whose remaining bytes do not
  fit on the target disk (plus a 16 MB working margin) fails at START
  with the reason on the row instead of dying mid-stream minutes later
  (the aria2 free-space check). Both engines check: the turbo engine at
  every launch, the native path before its item streams. A full disk
  settles as Failed immediately — no auto-resume ladder burns retries
  against a disk that will not heal itself; free space, then Continue or
  Retry.
- **File pre-allocation** — the file occupies its full size before the
  first byte is written (aria2's `--file-allocation=trunc`): no
  fragmentation from N parallel positional writers, disk-full surfaces
  immediately, and the size in the file manager is honest from the first
  second. The received counters — never the file size — remain the truth
  of what is valid, so the pre-allocated hole is never mistaken for
  progress.
- **Congestion-aware retries** — HTTP 429 (rate limit) and the 5xx
  gateway family (502/503/504) are transient, not fatal: the segment
  re-requests from its own offset inside the existing retry budget, and
  the server's `Retry-After` hint steers the backoff (capped at 60 s so a
  hostile header cannot park a download forever). Real refusals
  (401/403/404 and friends) stay fatal exactly as before.

The **Download settings section** on the Downloads page
(`daybreak://downloads`) holds the whole configuration where downloads
live: the Turbo master switch, the parallel connections per download
(1–32), the experimental connection ramp-up switch (default off), the
split threshold (files below 1/2/5/10/20 MB use one
connection — splitting tiny files costs more than it saves), the
auto-retry attempts (3/8/16/30), the speed limit (Unlimited up to
10 MB/s — a cap over one download's connections combined, applied with a
smooth token bucket rather than abrupt drops), the **max parallel
downloads** (the queue, Unlimited up to 8 at a time), the **total
bandwidth limit** (all running downloads combined, Unlimited up to
100 MB/s), and the save Location (Change… / Use default). Every value
reads live from the settings store — a change applies to the next
download without a restart — and the Turbo-dependent rows dim while
Turbo is off. Running rows on the page and in the tray show percentage,
a smoothed bytes/s speed, the active connection count and an ETA; queued
rows read **Queued** with Start now; completed rows carry the Verify
action and, once run, the checksum verdict.

### Ad blocking

Network-level blocking runs through `session.webRequest` on both the
default session and the private partition, matching request hostnames
against a curated list of ad and tracking domains, toggleable from
Settings. The engine is per-site aware:

- **Sites where ads are allowed** (`adblock` page, and the shield
  button's popover): while a tab sits on one of these sites nothing is
  blocked for it — no requests canceled and no cosmetic CSS injected —
  the equivalent of the mainstream "turn off for this site".
- **Always blocked sites**: extra hosts blocked by hand on top of the
  built-in list; a site covers its subdomains and wins over the allow
  list, so the two lists can never contradict.
- **Statistics**: every blocked request is counted — a lifetime total and
  a per-top-site breakdown persisted in `adblock-stats.json` (pruned to
  the heaviest sites on save), reset from the Ad blocker page.

The **shield button right of the URL bar** shows the picture for the
current site: a count badge of requests blocked on this site while ads
are blocked, an amber look while the site is allowed to show ads, and a
popover with the one-click "always allow ads on this site" switch, the
blocked-here count, and a link to the Ad blocker page
(`daybreak://adblock`) — the control center with the master switch, the
statistics table and both site lists.

A request blocklist alone does not stop a page from opening a new window
via `window.open()`, which is a separate code path, so each tab also has
a `setWindowOpenHandler`: known ad hosts are denied, and any other
`window.open()` opens as a normal Daybreak tab instead of a separate
native window. A small set of CSS rules also hides common ad containers
— skipped on allowed sites for the same reason.

---

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close tab |
| `Ctrl+Shift+T` | Reopen closed tab (no-op in private windows) |
| `Ctrl+Shift+N` | New private window |
| `Ctrl+L` | Focus the address bar |
| `Ctrl+F` | Find in page |
| `Ctrl+D` | Bookmark / unbookmark the current page |
| `Ctrl+U` | View page source |
| `Ctrl+R` | Reload |
| `Ctrl+Shift+D` | Duplicate tab |
| `Ctrl+Shift+M` | Mute / unmute tab |
| `Ctrl+Shift+L` | Lock Daybreak (with a lock password set in Settings → Lock) |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom in / out / reset |
| `Alt+←` / `Alt+→` | Back / forward |
| Middle-click a tab | Close tab |
| Middle-click a bookmark | Open in background tab |

In the Calendar app (`daybreak://calendar`):

| Shortcut | Action |
|---|---|
| `T` | Jump to today |
| `←` / `→` | Previous / next day, week or month |
| `D` / `W` / `M` | Day / week / month view |
| `Escape` | Close the event dialog |

---

## Building

```
npm install
npm start           # run from source
npm run pack        # unpacked build, for quick local testing
npm run dist        # packaged installer for the current platform
```

`dist` uses electron-builder with the config in `package.json`'s `build`
key, targeting NSIS on Windows, a DMG on macOS, and an AppImage on Linux —
it builds for whichever platform you run it on, into `dist/`.

The app icon is read from the `build/` folder. electron-builder needs a
PNG (at least 256x256, named `icon.png`) or an `icon.ico`; an SVG is not
used for the installer or executable icon.

---

## Known limitations

- Resizing depends on the operating system's native frameless-resize
  behavior rather than anything this app controls directly.
- The ad blocker is a hostname-matching request blocker with popup
  handling and a small cosmetic rule set. It is not a full filter-list
  engine, so ads served from a page's own first-party domain can still get
  through.
- Bookmark folders are one level deep — a folder cannot contain another
  folder. Password vault folders are one level deep for the same reason.
- Find in page on PDF documents has a known counting quirk when searching
  backward and wrapping past the first match (it can display "1 of N");
  forward search and counts are accurate.
- Authentication state is per-session only; nothing is synced anywhere.
- Saved passwords are encrypted with the operating system's own credential
  store; there is no sync. The password export writes a deliberately
  unencrypted file (always behind a warning) because the encrypted store
  cannot be read on another machine.
- Tab groups are per-window session state — they end with the window and
  are not part of any persistence.
- The clipboard history watcher polls the system clipboard a few times a
  second, so it records copies made while Daybreak is running; a very fast
  copy-copy-paste sequence within a single poll interval can collapse into
  its last state, and only text copies are tracked (image and file
  clipboard contents are out of scope).

---

## Testing checklist

Before every delivery, run the automated half first: `node test/preflight.js`
(the mechanical failure classes — syntax, manifest, rendering, IPC and
bridge cross-wiring, inline-script parsing — checked in one command;
section 0 of CHECKLIST.md). Work through the rows below in order after
any change to window/tab management,
the ad blocker, the bookmarks bar, or the overlay's rendering — each
targets a specific layer, so a failure narrows down where to look.

| # | Action | What you're checking | Expected result |
|---|---|---|---|
| 1 | Launch the app | Window creation | Frameless white window, one blank/new-tab tab open, tab strip above the address bar. |
| 2 | Open several tabs, switch between them | Tab/view lifecycle | Only the active tab's content is visible; switching is instant; background tabs keep their scroll position. |
| 3 | Drag the tab row to move the window | Manual drag | Window follows the cursor smoothly with no jump or resize; releasing leaves it exactly where dropped. |
| 4 | Resize from a window edge | Native resize | Window resizes normally; tab content and toolbar reflow to the new size. |
| 5 | Open the main menu (⋮), then right-click a tab | Floating UI | Both menus render fully on-screen, never clipped at the bottom, regardless of window height. |
| 6 | With a menu open, click somewhere on the page | Click-away | The menu closes; no dead strip of the page remains unclickable. |
| 7 | Load a content-heavy page (e.g. a search results page) | State-push coalescing | Tab title/spinner update smoothly; the tab strip does not flicker or repeatedly flash during the load. |
| 8 | Bookmark a page with a very long title, show the bookmarks bar | Chip truncation | The chip caps at 200px and ellipsizes; hovering shows the URL; the rest of the bar stays usable. |
| 9 | Left-click, Ctrl+click and middle-click a chip | Chip clicks | Left navigates the current tab; Ctrl/middle open a background tab without switching. |
| 10 | Right-click a chip | Chip context menu | Open in new tab / Open in background tab / Edit bookmark… / Delete all work. |
| 11 | Drag a chip sideways and drop it | Chip reorder | Bar reorders live during the drag; order persists after a restart. |
| 12 | Edit a bookmark, set name to "example.org" and URL to `example.org/edited` | Bookmark editor | Dialog anchors under the chip; URL resolves to `https://example.org/edited`; emptied name falls back to the URL. |
| 13 | Star a page, open the bookmarks bar, visit `daybreak://bookmarks` | Bookmarks | Entry appears in both places; removing it from the manager updates the star immediately. |
| 14 | Open a private window (`Ctrl+Shift+N`), visit a few sites | Private windows | Dark toolbar + Private badge (and the open internal pages are dark too); nothing appears in history or the reopen list; closing the window wipes cookies (a new private window starts logged out). |
| 15 | Open a normal window next to the private one | Window isolation | Tabs, sessions and UI state are fully separate; switching windows never mixes tabs. |
| 16 | Visit `daybreak://history`, `daybreak://downloads`, `daybreak://settings`, `daybreak://about` | Internal pages | Each opens in a new tab (not replacing the current page), renders with the shared sidebar (search + page links, current page highlighted) and section cards, and reflects real data. |
| 17 | Settings → Appearance → Theme → Dark | Theming | Overlay and all internal pages switch immediately; ordinary websites are unaffected. |
| 18 | Toggle the ad blocker off, then on, on a page with ads | Ad blocking | Visible difference in blocked network requests; setting persists across restart. |
| 19 | Trigger a page that opens a popup ad | Popup handling | No separate ad window appears. |
| 20 | Drag a tab left/right within its group (pinned or unpinned) | Tab reordering | Tab reorders live during the drag; order persists after dropping. |
| 21 | Open more tabs than fit in the tab strip, then scroll the wheel over it and let it stop | Tab overflow | The strip scrolls horizontally and SNAPS to whole tabs when the wheel burst stops — a resting strip never shows a tab cut in half (a partial tab may peek at the far right as the "more" cue); a newly opened tab is scrolled into view, whole. |
| 22 | Press `Ctrl+F`, type a word, then press Enter repeatedly | Find in page | Matches highlight as you type; Enter and Next move through the matches. |
| 23 | Close a tab, then press `Ctrl+Shift+T` | Reopen closed tab | The closed tab comes back at its last URL. |
| 24 | With Memory Saver on, leave a background tab hidden for a few minutes, then click it | Memory Saver | The tab was throttled after 30 seconds and frozen after the freeze delay (see the live counters on `daybreak://performance`); clicking it resumes instantly with NO reload — a script-set value survives. |
| 25 | Open `daybreak://performance` (main menu → Performance) | Performance page | The page stands alone — header band, Memory Saver card, live Tab lifecycle tiles (protected / throttled / frozen / discarded), a free-RAM bar, the Archived tabs list and the task-manager-style process table; it does not look like the Settings page. Each process lists memory and CPU use, tab processes show the tab's title, and the Memory Saver toggle mirrors Settings → Performance live (the card links there). |
| 26 | Open the Apps hub, then the Authenticator at `daybreak://2FA` | Bundled app | The hub lists the Authenticator and it opens and works offline. |
| 27 | Visit a domain that doesn't exist (e.g. `https://no-such-host-zzz.invalid`) | DNS error page | "This site can't be reached" page with `net::ERR_NAME_NOT_RESOLVED`; the address bar keeps the failed URL. |
| 28 | On that error page, press the page's Reload, then `Ctrl+R`, then Enter | Retry paths | All three retry the failed URL (it fails again → same error page, no blank flash); Escape goes back. |
| 29 | Visit `https://self-signed.badssl.com` | Certificate error page | "Your connection is not private"; Details → Proceed anyway loads the site; after an app restart the exception is gone (warning returns). |
| 30 | Visit `http://10.255.255.1` (a black-hole address) | Timeout error page | "…took too long to respond" page appears once the connection times out. |
| 31 | Navigate directly to a host on the ad block list | Blocked page | "This page has been blocked" page names the ad blocker and points at Settings. |
| 32 | With Memory Saver on, leave an error-page tab hidden for a few minutes, then click it | Freeze + error page | The error page tab freezes like any other (nothing live on it); clicking it resumes and shows the same error page instantly — Reload still retries the failed URL. |
| 33 | With at least one bookmark saved, open `daybreak://bookmarks`; same for `daybreak://history` and `daybreak://downloads` with data | Internal list pages | Each list renders its rows immediately (no permanent "Loading…"); empty lists still show their "No … yet" state. |
| 34 | On the New Tab page after visiting some sites | Frequently visited tiles | Up to 9 tiles render ranked by real visit counts (one per site, opening the page you land on most); a bookmarked site — a folder filed one included — ranks higher, not lower. With no browsing history yet, the grid says "Sites you visit the most will appear here". |
| 35 | From any loaded page, navigate to a dead URL, then click the error page's "Go back" — repeat with the toolbar Back button and `Alt+Left` | Error page back navigation | All three land on the page you came from (not a repeat error page, not a blank tab). |
| 36 | As the very first action in a brand-new tab, type an unreachable URL | First-load failure | The error page shows with NO "Go back" button (nothing loaded behind the failure); Reload still works. |
| 37 | On `daybreak://bookmarks`, click Export JSON and save the file | Bookmarks export | A native save dialog proposes `daybreak-bookmarks-<date>.json`; the saved file contains a JSON object with an `items` array holding every bookmark. |
| 38 | Click Import JSON and pick the file just exported | Bookmarks import dedupe | Toast reports 0 imported with one skipped per bookmark; the list is unchanged. |
| 39 | Edit the exported file so one item has a new URL and one has a `daybreak://` URL, then import it | Bookmarks import merge | The changed URL is appended as a new bookmark; the `daybreak://` row is skipped. |
| 40 | On `daybreak://history`, Export JSON, then import the same file | History export/import | Same dialog flow; re-import skips everything as duplicates; rows with a new URL+timestamp merge chronologically. |
| 41 | On the New Tab page, right-click a tile | Tile menu | Open / Open in background tab / Hide from New Tab — plus Edit tile… only on tiles backed by a bookmark; the background open does not steal focus. |
| 42 | Edit a tile (rename, fix the URL), then look at the bookmarks bar | Tile edit | Same conventions as the bookmark editor; the bar chip and star state update with it. |
| 43 | Hide two tiles, drag another to a new position, restart the app | Tile preferences | Hidden tiles (whole sites) stay out of the grid ("Show 2 hidden tiles" restores them); the dragged order survives the restart; the bookmarks bar order is unaffected. |
| 44 | Open `daybreak://settings`, type "memory" in the search box, then clear it; click "Performance" in the sidebar | Settings structure | Search hides non-matching rows and empty sections live; clearing restores everything; the sidebar highlights the section in view and smooth-scrolls on click. |
| 45 | In Settings, flip a toggle and pick a different search engine — no Save button anywhere | Settings auto-save | Each change applies at once in every open window and survives a restart; a failed save shows a toast instead of failing silently. |
| 46 | On `daybreak://bookmarks` (or history / downloads / passwords / apps / performance), type in the sidebar search box, then press `Escape` | Sidebar search on the panel pages | Non-matching rows hide and emptied cards collapse as you type; a "no results" line appears when nothing matches; `Escape` (or clearing the box) restores everything. |
| 47 | Sign in on any website with a login form | Save-password bar | A bar appears under the toolbar: "Save password for <site> (username)?". Save stores it; Dismiss discards it; navigating to another site removes it. |
| 48 | Answer "Never" on the bar, then submit the same login again; open `daybreak://passwords` | Never-save list | No bar appears for that site anymore; it is listed under "Never save" and "Allow again" restores prompting. |
| 49 | Right-click a field on a site with a saved login, choose "Fill password — username"; then open `daybreak://passwords` | Fill + manage | Both fields fill (username only if empty); the page lists the login with Show / Copy / Edit / Delete, supports "Add password" and "Delete all", and persists across a restart. |
| 50 | Right-click a tab → Add to group → New group; add a second tab the same way | Group creation | Both tabs sit side by side with a colored underline and a colored header chip before them ("New group"). |
| 51 | Click the header chip, then click it again | Collapse / expand | Collapsing folds the block into the chip with a member count (the active tab is never hidden — focus moves out first); expanding restores the tabs in place. |
| 52 | Right-click the header chip → Rename…, pick a different color, then Ungroup all tabs | Group management | The rename editor saves the name; the swatch recolors the chip and underlines at once; Ungroup all clears every underline and removes the chip. |
| 53 | Drag an ungrouped tab between two tabs of one group; then drag a member out of the block | Drag membership rules | Dropping inside the block joins the group; dragging the member away removes it, and an emptied group disappears. |
| 54 | On `daybreak://bookmarks`, drag a row below another, then restart the app | Manager reorder | Rows reorder live during the drag; the same order shows on the bookmarks bar and survives the restart; with text in the sidebar search box, rows do not drag. |
| 55 | On `daybreak://bookmarks`, click Open all in tabs and Sort A→Z | Bulk actions | Open all opens every bookmark as background tabs without leaving the page; Sort A→Z reorders the list (and the bar) alphabetically. |
| 56 | On `daybreak://passwords`, drag a row to a new position | Password reorder | The new order persists across a restart and the right-click fill menu offers entries in that order. |
| 57 | On `daybreak://passwords`, click Export JSON and confirm, then re-import the same file | Password export/import | Export asks with an explicit UNENCRYPTED warning before the save dialog; re-import reports 0 imported with one skipped per login. |
| 58 | With a saved login, open the site's sign-in page | Automatic fill | The username and password fill themselves into the still-empty fields; turning "Auto-fill passwords" off in Settings stops it; fields you typed into are never overwritten. |
| 59 | Drag a link from a page and release it on the page, then release one outside the window | Drag-a-link | Both open the link in a new tab of the current window; dropping a link into a text field inserts its address there instead; dragging a New Tab tile still only reorders the grid. |
| 60 | On `daybreak://bookmarks`, click New folder in the folder rail, name it, then use Move on a row to put a bookmark in it | Folder creation + move | The folder appears in the rail with its count; the moved bookmark shows a folder tag in the All view and disappears from Top level; the bar gains a folder chip. |
| 61 | Click the folder chip on the bookmarks bar; click an entry, then Ctrl+click another | Folder menu | The dropdown lists the folder's bookmarks under "Open all (N)"; a plain click navigates the current tab, Ctrl+click opens a background tab; Manage bookmarks… opens the manager. |
| 62 | In the manager, click the rail's All bookmarks / Top level / folder entries in turn; drag a row inside the folder | Scope + scoped reorder | The list, count, Open all and Sort A→Z all follow the rail entry you clicked; dragging reorders inside the scope and persists after a restart; dragging is disabled in the All view and while the sidebar search has text. |
| 63 | Rename the folder, then delete it and confirm | Folder rename/delete | Rename updates the bar chip at once; deleting the folder moves its bookmarks back to the top level (nothing is deleted) and the folder chip disappears. |
| 64 | Export bookmarks with a folder present, then import the file into a fresh profile | Folder export/import | The export file carries the folder names; the import recreates the folder and files its rows into it; rows without a folder land at the top level. |
| 65 | With two saved logins on one site, click the site's username field, then the password field | Suggestion dropdown | A dropdown under the field lists both accounts; picking one fills both fields at once; typing filters the list; Arrow keys + Enter pick, Escape closes; scrolling or clicking elsewhere closes it. |
| 66 | On `daybreak://passwords`, reveal a password saved by an older build that used to show "[object Object]" | Corrupted-entry cleanup | The broken row is gone from the list; real entries still reveal normally. |
| 67 | Open a new tab and look at the address bar; then click into it | Blank home page | The bar is completely empty (no internal home address shown, with or without a trailing slash) while on the home page, and typing starts from a blank field; hovering the home tab shows no URL tooltip either. |
| 68 | Right-click the empty stretch of the bookmarks bar | Bar context menu | Bookmark this tab (greyed out on the home page or when already saved), Show bookmarks bar with the current state ticked (toggling applies at once), New folder… (name editor at the menu position), and Bookmark manager…. |
| 69 | Right-click a folder chip on the bookmarks bar | Folder chip context menu | Open all (N) — "Empty folder" when it has no members —, Rename folder… (opens a name editor anchored under the chip, saving updates the chip at once), and Delete folder, which removes only the chip and moves its members back to the top level. |
| 70 | With a saved login, open the site's sign-in page and click the username field | Login popup icons | Each row of the dropdown shows the account's picture: your uploaded picture first, then the site's own favicon, then the colored initial; the save-password bar shows the site's favicon in place of the key symbol when the tab has one. |
| 71 | On `daybreak://passwords`, Edit an entry → Picture → Choose image…, pick any photo; then Remove | Login picture upload | A native dialog picks the file, it lands as a small round picture on the row, in the edit preview, and in the site's login dropdown; Remove clears it everywhere again (the preview falls back to the site's favicon); the Add dialog carries no picture section. |
| 72 | With the Bookmarks page open in one tab, star a page (or add/edit/remove a bookmark on the bar, the tiles, or another window) | Internal-page auto-sync | The open Bookmarks page updates itself at once — no manual reload. The same holds for the Passwords page after a login is saved/edited/deleted, the History page while browsing, the Downloads page when a download starts or finishes, the New Tab tiles, and Settings changed from another window. |
| 73 | Look at the rows on `daybreak://passwords` after signing in on a site | Password page favicons | Each row shows the site's favicon by default (captured when the login was saved, or cached from a visit); the colored initial only appears when no icon is known; an uploaded picture still wins over everything. |
| 74 | Right-click the bookmarks bar → New folder…; then drag an existing chip onto that folder chip | Bar folder creation + drop-on-folder | New folder… opens a name editor at the menu position and the chip appears on the bar at once; dragging a chip onto the folder highlights it, and dropping files the bookmark into the folder (it joins the folder's menu; dropping elsewhere still reorders). |
| 75 | Bookmark a page, then revisit it after the site has renamed itself (or edit the page's `<title>` on a test server) | Self-updating bookmarks | The bar chip, the manager row and the New Tab tile all show the site's CURRENT title and favicon after the visit — the ones from the day it was bookmarked are replaced. |
| 76 | Right-click a tab → Add to group → New group | Group editor flow | The group's name + color editor opens right under the new chip with the name preselected; typing renames it, picking a swatch recolors the chip and underlines live, Save/Enter commits; the chip menu's Rename… reopens the same editor. |
| 77 | On `daybreak://passwords`, click New folder in the rail, name it, then drag a row onto the folder in the rail; also Edit an entry and pick the folder in its Folder dropdown | Vault folders | The folder appears in the rail with its count; the dragged row lands in it (a toast names the destination) and the folder view lists exactly its members; the editor dropdown files a second item in; rows show a folder tag in the All items view. |
| 78 | Rename the vault folder on hover, then delete it and confirm; open a folder view in one window and delete the folder in another | Vault folder rename/delete + auto-sync | Rename updates the rail, the list title and the editor dropdown at once; deleting the folder moves its items back to the top level (nothing is deleted) and drops a folder view back to All items; the whole rail updates in the other window without a reload. |
| 79 | Open `daybreak://settings` → Site settings; set Camera to Block and Screen sharing to Allow; then visit a site that requests the camera | Site settings defaults | The Site settings section lists every permission with its dropdown; the camera request is denied silently (no bubble), while a screen-share request is granted — and the changed defaults survive **restart**. |
| 80 | With Camera back on Ask, visit a site that asks for it; answer Allow; then answer Block on another site; dismiss on a third | Permission prompt bubble | A bubble appears under the toolbar naming the site and what it wants; Allow lets the site use it and adds a remembered rule (listed under Site settings with a Remove button); Block denies and remembers; the X denies once only and remembers nothing; switching tabs hides the bubble, switching back shows it. |
| 81 | On an https site, click the page-info button in front of the address bar; then on an http site; then on `daybreak://settings` | Page-info popup | The button is always visible — red "Not secure" on http, the Daybreak mark on internal pages, the crisp two-row tune icon otherwise. The popup is the roomy mainstream bubble: the page TITLE in bold with the address beneath, a green-dot connection row, then four sections — a "Cookies and site data" count with a working Clear, the Permissions section as stacked full-width dropdowns (one labeled Ask/Allow/Block select per kind, site rules marked), the Website theme dropdown and the Pictures dropdown; below them Reset permissions (disabled with no site rules) and Manage in Settings, which deep-links to the Site settings section. Internal pages show the "part of Daybreak" note instead. |
| 82 | In the private window, click the Private badge (and the menu item "Use light theme in this private window"); open the New Tab page there; toggle back | Private-window theme | The window starts dark regardless of the global theme; the badge click or the menu item flips the whole window — toolbar and open internal pages — to light live, per window (a second private window keeps its own look); normal windows are never affected; the global theme choice in Settings is untouched. |
| 83 | Scroll a site halfway down, drag its tab out of the strip and release below the toolbar | Tab tear-off, no reload | A new window opens at the drop point holding the SAME page, still scrolled — no reload; Back/Forward history is intact; logins survive; the emptied source window closes when the last tab is dragged out. The new window's first frame already carries the full toolbar — no flash at the tab bar, URL bar or bookmarks bar. |
| 84 | Drag the detached window's tab over the source window's tab strip and release between two tabs | Drag-back with insertion line | The source strip shows a blue insertion line while hovering; on release the tab sits exactly at the hovered position; the detached window closes itself; the page never reloaded. Drag over the window's page area instead — the tab appends; over the desktop — a new window tears off at the cursor. |
| 85 | Drag a tab slightly below the toolbar and release back inside the strip; drag a normal window's tab over a private window's strip | Drag boundaries | Back over the own toolbar the gesture ends as an ordinary reorder (no window appears); a cross-privacy drop is refused and tears off a new window of the tab's own privacy kind instead. |
| 86 | Copy text in another app, then again on a web page; open `daybreak://clipboard` | Clipboard history records copies | Both copies appear newest-first within a second with time and length (the store keeps the last 1,000 copies and samples the system clipboard twice a second, whatever app holds focus); copying the same text twice in a row records one entry; re-copying an older entry records it again at the top; the page updates live while open. |
| 87 | Click a clipboard row; Remove one; Clear all; search from the sidebar | Clipboard history actions | Clicking a row (or Copy) writes it back behind a "Copied" toast; Remove drops one row; Clear all asks for confirmation, then empties the list; the sidebar search filters rows and Escape clears. Copy a password from the Passwords page — it never appears in the history. |
| 88 | On a site, open the page-info popup and pick Website theme Dark (then Light, then Site default) in the dropdown, on a site with its own dark mode and one without; then flip Pictures to Blocked, reload the page, and press Back/Forward to a blocked page | Per-site website theme + no-picture mode | With Dark, a site with its own dark styling switches to it at once and a site without it is auto-darkened; Light forces the light look; Site default restores the site's own behavior; the choice persists across restart in `site-themes.json`, applies per site, follows the tab through window moves, and never touches internal pages or local files (no theme control in the popup there). With Pictures blocked, new pages of that site load with text and layout only — no image requests leave the browser, and a reload or a Back/Forward restore stays picture-less too (even cache-served images are hidden); the choice persists in `site-images.json` and works even with the ad blocker off. |
| 89 | Download a file from a web page; watch the download button at the right of the URL bar | Downloads tray + badge + quick actions | The first button right of the address bar shows a count badge while the download runs; the popover lists the newest downloads with a live progress bar; a finished file opens with the OS default on click, or via its two quick actions: Open in Daybreak (a viewer tab of the current window) and Show in folder; Show all jumps to the Downloads page; Clear list empties the tray list only. |
| 90 | Open Settings → Downloads → Location and pick a folder (then Use default); download again | Download folder | The chosen folder is applied with no save dialog and duplicate names get " (1)" appended; the tray's folder row names the effective folder; Use default returns to the system Downloads folder; a folder that no longer exists falls back to the default. |
| 91 | Open Settings → Site settings → Download folders, type a site, pick its folder; download something from that site and something from another site | Per-site download folders | The site's own downloads land in its folder, everything else keeps the general Location; Change and Remove work per rule; a removed rule puts the site back on the general folder; the change is visible in every window at once. |
| 92 | Visit an ad-heavy site, then click the shield right of the URL bar | Ad-block shield | The shield carries the count of requests blocked on THIS site; the popover shows the site and the one-click "Always allow ads on this site" switch; allowing stops all blocking on that site immediately (badge disappears, page's ads load after a reload) and the switch flips back to "Block ads on this site again". |
| 93 | Open `daybreak://adblock` from the shield popover or the settings | Ad blocker control center | The page shows the master switch, the lifetime total and the per-site blocked table, the sites where ads are allowed and the always-blocked sites, each with Remove; the add forms accept bare domains and normalize them; Reset statistics clears the counters but never the lists; a hand-added block wins over an allow and covers subdomains. |
| 94 | With Memory Saver on, open a plain site in a background tab and a second one where you type into a form field; watch `daybreak://performance` for a few minutes | Tiered lifecycle | The plain tab moves to "throttled" after ~30 seconds hidden and to "frozen" after the freeze delay, while the typed-into tab stays "protected" the whole time; clicking the frozen tab resumes it instantly with no reload (a value set by page script survives). |
| 95 | Type into a form on any site, switch away, then check the tab after the freeze delay | Form-dirty protection | A tab you typed into is never throttled, frozen or discarded — it stays in the "protected" tile on the Performance page until it navigates away. |
| 96 | Right-click a scrolled-down, typed-into tab → Archive tab; open `daybreak://performance`; then Restore | Archive mode | The tab leaves the strip and appears in the Archived tabs list live; Restore reopens it as a tab of the current window at the same scroll position with the typed value back in the field; archiving the home page shows a toast instead. |
| 97 | Open Settings → Performance; type a custom freeze delay (e.g. 7 minutes), a custom memory threshold (e.g. 512 MB) and a custom frozen cap (e.g. 30) into the number fields; restart the app | Tier settings | Every value saves itself at once, syncs to the Performance page and survives the restart; typing something out of range (0 minutes, -5 MB, 99999 MB) clamps to the nearest legal value (1–60 minutes, 0–16384 MB, 0–500 tabs) instead of breaking the sweep. |
| 98 | With Memory Saver on, right-click a background tab → Memory save; then right-click it again | Manual memory save | The tab parks at ONCE on the first click (its chip dims, the Performance page's frozen count ticks up) without waiting the freeze delay — no "try again" prompt; the second right-click shows Resume tab, which wakes it without switching to it; the active, pinned, loading and audible tabs offer no Memory save item. |
| 98b | Memory-save a background tab, wait a moment, then click it (repeat with several different sites, including a heavy one) | Freeze recovery | Clicking a parked tab shows the page, not a blank frame — usually instantly; if a page ever fails to wake it reactivates itself within a couple of seconds (brief cached reload, scroll and typed values back); a tab parked then left alone for minutes still comes back when clicked. |
| 99 | Hover a tab for half a second | Tab hover preview | A small card floats under the tab with the page title, host and a screenshot (live for the active tab, last frame for background ones); it follows the chip, never leaves the window, clicks through to the tab, and vanishes when the pointer leaves, the strip scrolls, or a menu opens. |
| 99b | Memory-save a tab that was never opened on screen, then hover its chip | Parked-tab hover preview + saving | The card shows the parked page's preview (captured at park time) and, directly under it, a green row: "Frozen by Memory Saver — saving N MB"; a discarded tab reads "Discarded by Memory Saver — saving N MB"; a tab the saver never parked shows no saving row. |
| 100 | Open `daybreak://settings` and click through the left nav; search "theme", then clear the search | One-section settings | Each nav item shows ONLY its section — the page never scrolls through several sections top-to-bottom; the URL hash follows the section; searching temporarily shows every section filtered to matching rows and clearing it returns to the single section that was open. |
| 101 | Put tabs A and B in one group at the left of the strip with ungrouped tab C to their right; drag B to the right of C | Group drag: bystander stays out | B leaves the group, A keeps it as a singleton, and C is NOT pulled into the group; the strip shows the group chip with one member. |
| 102 | Drag an ungrouped tab between two members of one group, then drop a grouped tab right next to its own block | Group drag: join / stay | The ungrouped tab joins the group; the grouped tab dropped adjacent to its own block stays in it. |
| 103 | Open the New Tab page for the first time | Weather auto-detect | The Weather card detects the location automatically (city name shows), then renders current conditions, feels-like / humidity / wind, five hour cells and a three-day outlook; an offline run shows a clean Retry + "Choose a city" state instead. |
| 104 | Click the Weather card's pin button; search a city; add it; toggle °C/°F; restart the app | Weather picker | The picker searches worldwide and saves the picked city; switching saved places works; the unit toggle persists across the restart. |
| 105 | On the New Tab page, drag a Recently visited row above another; right-click one and choose Remove from list | Recently visited widget | Rows drag to reorder (order survives a reload); Remove drops the row from the widget, and visiting the page again brings it back; middle click opens a background tab. |
| 106 | Open the Apps hub → Calendar; create events (timed + all-day), edit one, drag a chip to another day | Calendar basics | Month/Week/Day views render; the dialog prefills from the clicked slot; all-day events paint ONE cell; dragging a chip moves the event with its time and duration; an edit or delete in one window appears in every open Calendar page at once. |
| 107 | In the Calendar sidebar, click a mini-calendar day with a dot and toggle a calendar off/on | Calendar rail | The mini day jump moves the main view; toggling a calendar hides its chips everywhere and toggling back restores them. |
| 108 | On the New Tab board, drag the Frequently visited widget next to the Weather widget on a wide window | Widget board rows | The dragged card drops INTO the same row as the hovered one (the pointer's left/right half of the card decides) — half-width widgets share rows and no card is forced to span the full board; narrow windows stack the grid to two columns, then one. |
| 109 | Click the arrows button on any widget's header; drag the card; reload the page | Widget size toggle | The card flips between half and full width, keeps its size while dragged, and both the size and the order survive the reload (`nbWidgetSizes` / `nbWidgetOrder`). |
| 110 | Remove the Recent notes widget, then bring it back via "Add widget"; add a note in the Notes app | Recent notes widget | The widget returns at the end of the board with fresh data; notes appear newest-first (title + age) and clicking one opens that exact document in the Notes app (`?doc=<id>` deep link); a note saved anywhere re-renders the widget live. |
| 111 | Copy text in another app, then open the New Tab's Clipboard history widget; click an entry | Clipboard history widget | The newest copies appear with their text and age; clicking one puts it back on the clipboard ("Copied — paste it anywhere"); new copies land in the widget live. |
| 112 | Open a Notes document, click the split-panes toolbar button, type `# Title`, `- [x] task`, `**bold**` | GitHub Markdown mode | The paper swaps to Write/Preview tabs; the Preview renders with GitHub's own stylesheet — README typography, task-list checkboxes, a 980px column; in a dark window the preview renders GitHub's dark styling; the mode is remembered per document. |
| 113 | In GitHub Markdown mode, toggle the button off, edit the rich text, toggle it on again | Both modes coexist | The rich edits are intact on the paper; the Markdown source (seeded from the rich text on first switch) keeps its own edits; autosave reports Saved in both modes. |
| 114 | Open `daybreak://clipboard` with some copies recorded; click Export and confirm | Clipboard history export | A native save dialog offers `daybreak-clipboard-DATE.json`; saving writes a readable JSON file with every recorded copy as plain text (`items`, each `{ text, timestamp }`) and the toast reports the count; the history itself is unchanged afterwards. |
| 115 | Click Import, pick the file just exported (and a file exported from another machine) | Clipboard history import | The file merges: genuinely new rows appear in their original chronological spots, rows already in the store (and a second import of the same file) add nothing, the toast reports how many landed and how many were skipped, and the list refreshes live; a file that is not valid JSON shows an honest error toast. |

---

## File map

```
main.js
├─ persisted data          → bookmarks.json (folders + items), history.json,
│                             downloads.json, settings.json (site download
│                             folders and the vault accent included),
│                             passwords.json
│                             (folders + encrypted items),
│                             plus each interrupted turbo download's
│                             sidecar (<savePath>.daybreak-dl.json, next
│                             to the partial file — the segment table
│                             resume restores from),
│                             permissions.json (site permission defaults
│                             and per-site rules), site-themes.json
│                             (per-site website theme), site-images.json
│                             (per-site no-picture mode),
│                             adblock-stats.json (lifetime blocked-request
│                             counters, pruned to the heaviest sites),
│                             clipboard.json (clipboard history, capped),
│                             notes.json (Notes app documents — title plus
│                             the editor's rich-text HTML and a GitHub
│                             Markdown mode document's raw md source,
│                             autosaved),
│                             calendar.json (Calendar app: calendars with
│                             colors + all events, autosaved),
│                             favicon-cache.json
│                             (host → favicon URL, capped)
│                             in Electron's userData folder (the passwords
│                             inside it are encrypted with the OS credential
│                             store, and each entry may carry an optional
│                             small data-URL picture plus the site favicon
│                             for the login popup and the Passwords page;
│                             private-session downloads are filtered
│                             out of downloads.json; settings.json also
│                             holds the New Tab tile preferences)
├─ windows[]               → one state object per window: BaseWindow,
│                             overlay view, tab map, tab groups, active
│                             tab, layout cache (normal and private alike)
├─ layout(st)              → overlay + active tab view bounds, per window
│                             resize; overlayExtra reserves space for
│                             floating UI
├─ createTab(st, url, o)   → tab lifecycle; opts.pinned / opts.background
├─ closeTab / duplicateTab → per-window tab operations, reopen list
├─ tab groups              → per-window groups: add/remove members, rename
│                             / recolor / collapse, ungroup all, close
│                             group; drag rules keep blocks contiguous
├─ attachTabListeners()    → per-tab events, popup handling, favicons,
│                             audio, automatic password fill on page load,
│                             self-updating bookmarks (a bookmarked site's
│                             new title/favicon is adopted)
├─ faviconCache            → host → favicon URL map fed by every tab and
│                             persisted (http(s) only, capped at 500)
├─ broadcastStore()        → the 'store:changed' push that drives the
│                             internal pages' auto-sync (bookmarks,
│                             passwords, settings immediately; history
│                             and downloads coalesced)
├─ startTabLifecycle      → the tiered tab lifecycle: throttle → freeze →
│                             discard under pressure, with the protection
│                             list and the archived-tab store
├─ discardTab / reviveTab → the discard tier (in-memory partition is
│                             preserved across discard/revive; the last
│                             scroll+form snapshot is replayed)
├─ getPrivateSes()         → the in-memory incognito partition; wiped when
│                             the last private window closes
├─ setAdBlockerActive()    → webRequest-based hostname blocking, attached
│                             to the default session AND the private one
├─ buildPageContextMenu()  → native right-click menu for page content
├─ protocol.handle()       → serves the daybreak:// internal pages
│                             (default session and private session)
├─ site permissions        → per-permission defaults + per-site rules on
│                             permission request/check handlers (default
│                             session and private session alike), the
│                             active-tab-only prompt bubble queue, and
│                             the Settings → Site settings API
└─ ipcMain handlers        → tabs, tab groups, navigation, window controls,
                              drag, bookmarks (add/update/remove/scoped
                              reorder), bookmark folders (create/rename/
                              delete), history, downloads, settings, find,
                              zoom, process metrics, overlay extra height,
                              page click-away, page drop-link (dragged-out
                              links), JSON export/import (bookmarks,
                              history, passwords), New Tab tile
                              preferences, error pages (retry, certificate
                              exceptions), saved logins (encrypted store,
                              capture, prompt, fill, reorder, field
                              suggestions, per-login picture upload, vault
                              folders), site permission rules (get, set
                              default, add/remove site rule, prompt answer)

preload.js                 → window.api bridge for the overlay UI (toolbar,
                             bookmarks bar, menus, find bar, tab groups)

tab-preload.js             → window.internalAPI for daybreak:// pages only;
                             plus the page mousedown relay that closes the
                             toolbar's floating menus on page clicks, the
                             login-capture relay for the save-password bar,
                             the login-field suggestion dropdown (queries
                             saved accounts, shows the account's picture or
                             the site's own favicon per row, fills the
                             picked one), the dragged-link relay that opens
                             dropped links in a new tab, the store-change
                             listener behind the internal pages' auto-sync,
                             and the action bridge for error pages,
                             export/import, bookmark folders, saved logins
                             and vault folders, New Tab tile preferences,
                             and the site-permission rules the Settings
                             section edits

index.html                 → the overlay: tab strip (drag reorder, wheel
                             scroll, group headers/chips/collapse, group
                             menus, the Add-to-group submenu and the
                             name+color editor that opens under a new
                             group), address bar (blank on the home page),
                             bookmarks bar (200px chips, click/middle/ctrl
                             click, right-click menu incl. New folder…,
                             editor, drag reorder, drop-on-folder-chip
                             filing, folder chips with dropdown menus and
                             their own right-click menu, bar background
                             menu), menus, find bar, save-password bar with
                             the site's favicon, and the site-permission
                             bubble (Allow / Block / dismiss, stacked below
                             the save bar when both show)

pages.js                   → generators for the daybreak:// pages (incl.
                             error pages, the bookmarks manager with its
                             folder rail, the passwords manager with its
                             vault folders, the New Tab's widget board
                             (eight widgets, drag / remove / add / half-full
                             sizing), and Settings with its Site
                             settings section) + the store-sync wiring +
                             APPS hub
2FA.html                   → self-contained TOTP authenticator app
docs.html                  → the hostable single-file documentation page:
                             the complete 1.6.0 docs (features, download
                             engine, Memory Saver and its no-reload rule,
                             locks, apps, shortcuts, daybreak:// map,
                             performance, data files, FAQ, versions) with
                             zero external assets — upload it anywhere
test/download-queue-test.js   → the download engine's queue / bandwidth
                             governor checks (node test/download-queue-test.js)
test/download-verify-test.js  → the download engine's checksum / resume
                             verification checks (node test/download-verify-test.js)
test/preflight.js         → the runnable automated pre-flight (section 0
                             of CHECKLIST.md): node test/preflight.js
```

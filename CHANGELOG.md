# Changelog


## 1.4.0

### Added
- **Notes** (`daybreak://notes`, first app in the Apps hub): a Google-Docs-shaped writing app — a document-list sidebar with search and delete, a borderless document title, a Docs-style toolbar (paragraph styles, fonts, sizes, bold/italic/underline/strike, super/subscript, text and highlight colors, links, alignment, bullet/numbered/checklists, indent, horizontal rules, clear formatting, undo/redo), a white 816px "paper" canvas, live word count, autosave to `notes.json` (700 ms debounce, flushed on tab switch and quit) and Print / save-as-PDF (`Ctrl+P` prints just the page).
- Markdown and math in Notes: `#`/`##`/`###`, `- ` / `1. `, `> `, `[]`/`[x]` and `---` convert as you type on space/enter, `**bold**`, `*italic*`, `` `code` `` and `$…$`/`$$…$$` convert on space; an "Insert Markdown" dialog converts a pasted block (headings, lists, quotes, rules, links, code fences) into the document; formulas render with the bundled KaTeX (served from `daybreak://katex`, whitelisted assets only), inline or as centered display blocks, editable in a live-preview TeX popover on double-click. Pasted HTML is sanitized (scripts, handlers and `javascript:` URLs stripped).
- **Notes renders GitHub-style Markdown now** — parsing is marked (the GFM parser GitHub itself follows) and the document renders under GitHub's own stylesheet, so headings, code blocks, tables, quotes and links look the way they do on github.com. It covers headings 1–6, `**bold**`, `*italic*`, `***bold italic***`, `~~strikethrough~~`, inline code, fenced code blocks (language kept), GFM tables with column alignment, links, images, multi-line blockquotes, bullet/numbered/task lists, rules and paragraphs with soft-wrap, and it runs on three paths: plain-text pastes that are detected as markdown convert (a whole README renders the moment it is pasted), the typing shortcuts fire on space/enter, and the Markdown dialog or the right-click "Render Markdown" convert on demand. GitHub task lists arrive as the editor's own tickable checklists, and plain items in a mixed list stay plain. Detection is deliberately conservative — fences, tables, checklists, `$$…$$` or several heading lines must agree before a paste converts, so ordinary prose never turns itself into markdown, and `Ctrl+Shift+V` / "Paste as plain text" always stays literal. An **M↓ auto-format toggle** in the toolbar (persisted) turns every implicit conversion off — nothing then changes unless you ask. The inline `$…$` formula rule became picky (the segment must touch both delimiters and look like math), so prose like "cost $5 to $10 today" no longer eats itself into a broken formula while `$x^2 + y^2$` still renders.
- **A real right-click menu in Notes** — Google-Docs-style, drawn by the page (the native menu no longer opens there): Cut/Copy/Paste/Paste as plain text/Select all with shortcut hints, the full text-formatting set, a Paragraph submenu (normal, headings 1–6, quote), an Insert submenu — Link, Formula, Image from URL, **Table with a 5×5 size picker**, Checklist, Code block, Horizontal rule, Markdown from text — a Markdown submenu (Render Markdown on the selection, Insert Markdown, the auto-format switch) and a live word-count footer. Right-clicking a rendered formula offers Edit / Copy TeX / Remove; a link offers Copy link address; a document row in the sidebar offers delete.
- **Real code-block editing** — ``` + Enter opens one (with an optional language): Enter inserts newlines, Tab inserts spaces, Escape leaves, and no markdown shortcut fires inside it.
- **Memory Saver hover shows the parked page and its saving** — hovering a parked tab's chip floats the usual hover card with the page's preview on top (a thumbnail is now captured at the moment a tab is parked, even for tabs never opened on screen) and, right under the preview, a green row: *"Frozen by Memory Saver — saving N MB"* (the working set the renderer held when it was parked, minus what the frozen process still holds, measured live) or *"Discarded by Memory Saver — saving N MB"* (the whole renderer working set at the moment it died). Numbers come from the same per-process metrics the Performance page uses, matched by renderer PID; a failed measurement leaves the row out instead of guessing.
- Instant internal pages: every page's HTML string is prebuilt at startup (not just the New Tab page), and each window keeps one pre-created, `about:blank`-parked WebContentsView — a new tab hands its URL to an already-warm renderer process instead of paying the cold-start, so `Ctrl+T` and the internal pages open essentially instantly.
- **Calendar** (`daybreak://calendar`, an app in the Apps hub): a local planner in the Proton Calendar shape — a left rail with a purple "New event" button, a mini month navigator whose days carry event dots, and a color-dotted Calendars list where a click hides or shows a calendar's events. The main area flips between Month, Week and Day views of the same data: the month grid paints events as colored chips (three per cell with a "+N more" that jumps to the day), the week and day views put timed events on an hour grid with lane-packed overlaps, an all-day row and a live current-time line, and Today / arrows / keyboard (T, arrows, D/W/M) get around. Clicking an empty day or hour opens the event dialog prefilled with that slot; chips open the editor; **dragging a chip to another day moves the event with its time of day and duration intact**. Events store in `calendar.json` (all-day and timed, location and notes included) and every open Calendar page re-renders itself on change.
- **New Tab widgets** — the home page is now a small dashboard under the search bar: a **Weather card** (current conditions with a live icon, feels-like / humidity / wind, the next five hours and a three-day outlook) that detects the user's location automatically on first open through IP geolocation (no permission prompt), lets the user search any city worldwide via the built-in geocoder, keeps a saved-places list with one-click switching and a "Use my location" re-detect, and remembers °C/°F; and a **Recently visited card** listing the newest page per visited URL, with click / middle-click / Ctrl+click, a right-click menu (open, background, remove from list) and **drag-to-reorder persisted locally**. Weather data is fetched by the main process (Open-Meteo, key-less) behind a shared cache, so a burst of new tabs costs one request, not one per tab.
- **The New Tab is a Vivaldi-style widget board** — every dashboard card (Weather, Recently visited, Frequently visited) is a widget the user owns: grab a card's header (the dotted handle by the title) and the whole card reorders live among the others, the × at the card's edge (on hover) takes a widget off the board, and an **"Add widget"** pill under the grid lists every removed widget to bring one back. The layout persists in `localStorage`; removing is non-destructive (a widget is hidden with its DOM, state and wiring intact, never destroyed), so restoring one costs no re-fetch, and a restored Weather widget refreshes its data instead of showing a stale card. Widget drags are tracked separately from row/tile drags, so dragging a card can never disturb the order of someone's tiles or recent rows.
- **Calendar categories are user-managed** — a "New calendar" button under the Calendars list creates a calendar (name + one of six colors in a small dialog), and every row offers a pencil on hover (or a right-click) that opens the editor to rename, recolor or delete it. Deleting is guarded and loss-free: a confirm states where the events go and the main process folds a deleted calendar's events into the first surviving one; the planner refuses to drop its last calendar. Ids are minted by the main process, so events can never orphan.
- **Calendar import / export** — Import and Export buttons at the bottom of the Calendar rail carry the whole planner (calendars + events) as one versioned `.json` file through the same native save/open dialogs the Bookmarks, History and Passwords pages use. Exports carry calendar names and colors plus every event with the NAME of its calendar; imports merge — calendars matched by name (existing keeps its color), events deduped by calendar + title + start + end + all-day — so re-importing a file never doubles anything and nothing already saved is overwritten. A toast reports imported and skipped counts.

### Changed
- Tab groups look and work like a mainstream browser's: the group is one continuous shape — a 1px outline in the group color wrapping the label pill and every member tab (member tabs tinted with the group color, the active tab keeps its raised look, inner corners squared off) — the label is a solid color pill with white text, a collapsed group shrinks to the group's initial (or a bare dot when unnamed), and new groups start unnamed. The group menu gains **New tab in group**; grabbing the label drags the whole block, with drops aimed inside another group snapping to that group's boundary and pinned tabs never crossed.
- The Passwords page is restyled after Proton Pass: the three panes are glued edge to edge with hairline separators (no floating cards, no outer margins), detail fields are full-width rows ruled off by hairlines instead of boxed cards, item icons are rounded squares, and the header is Proton's shape — a centered search and a purple "+ New item" button in a top bar above the panes. Proton purple (`#6d4aff`, `#8f7bff` in dark) is the vault's out-of-the-box accent; the six-tint theme picker stays, with purple first and blue now an explicit choice.
- **Collapsed tab groups are whole again** — the collapsed chip (the group's initial in its colored pill) used to have its outline's bottom half sliced away where it met the strip's bottom edge; it now floats 3px above the toolbar line as a fully-outlined rounded chip at pill+padding height, the way a mainstream browser draws collapsed groups, with unnamed groups collapsing to a circle around their dot and the label text no longer clipped (fixed line height).
- **CPU/RAM shaping** — the clipboard watcher (the app's only always-running timer) now samples every 500 ms only while copies are actually arriving, relaxes to 1.6 s after 12 s of quiet, and pauses entirely when every window is closed (same history, a fraction of the wake-ups); under real RAM pressure the Memory Saver now drops the spare renderer pool before touching any parked tab — each spare is a full Chromium renderer parked on `about:blank`, and under pressure it is the cheapest RAM in the app to give back.
- `package.json` carries KaTeX, marked and github-markdown-css as dependencies, and the installers bundle their stylesheet, script and fonts.

### Fixed
- Dragging a grouped tab to the other side of an ungrouped tab no longer pulls that bystander into the group. Group joins and leaves are now decided for the dragged tab alone — drop it between two members of one group and it joins, drag it away from its block and it leaves, drop it back adjacent to its own block and it stays — while every other tab keeps exactly the membership it had, and a one-tab group travels with its member instead of evicting it.
- **"Could not read from clipboard" is gone from Notes** — the right-click menu's Paste (and Paste as plain text) now reads the clipboard through a resilience chain: the main-process reader first (whose own reads are wrapped, because some Linux clipboard layers throw mid-read — the Electron `processing clipboardBuffer` failure — and now answer as an empty flavor instead of a rejected promise), the web Clipboard API second and the editor's own paste command last. A toast is shown only when every route refused, and the message is honest about what happened instead of blaming the clipboard.
- The New Tab's weather widget no longer fetches while it is off the board (removed via the widget ×): the 10-minute refresh and the initial load both skip hidden cards, and a re-added Weather widget loads fresh data on restore.

## 1.3.0

### Added
- A tiered tab lifecycle under Memory Saver — three escalating tiers instead of the single 20-minute discard, swept every 15 seconds under the Settings → Performance master switch: **Throttle** after 30 seconds hidden (per-tab Chromium throttling replaces the global `--disable-background-timer-throttling` flag; loading tabs are never throttled), **Freeze** after 2–5 minutes hidden (3 out of the box, 2/3/5 in Settings) for tabs without live media or open WebSocket/EventSource/WebRTC connections — JavaScript pauses while DOM, typed values and heap stay in RAM; switching back resumes instantly, no reload — and **Discard** only under real pressure (free RAM under the threshold — 1 GB default, "Never discard" available — or the frozen-tab cap of 12 exceeded; frozen tabs first, per-sweep burst cap).
- The thresholds are free-form now — the "Freeze inactive tabs after" and "Discard tabs when free memory falls below" inputs take 1–60 minutes and 0–16384 MB (0 = never), the frozen-tab cap widens to 0–500, and values are clamped in the page and again in `settings:set` — and a protection list outranks every tier: the active tab, pinned tabs, audio, WebRTC pages, typed-into pages, loading tabs, DevTools, and every host on a "Never discard these sites" list (subdomains included).
- Manual parking from the tab menu: "Memory save" freezes a background tab on the spot — form-dirty and live-connection tabs included — hiding for active, discarded, pinned, loading or audio-playing tabs; a parked tab's menu flips to "Resume tab" (its chip dims, a toast confirms). **Archive tab** ("deep parking") keeps only address, title, favicon, pinned flag, timestamp and last snapshot in `archived-tabs.json` (listed on the Performance page with Restore / remove and Clear all); `Ctrl+Shift+T` brings a just-archived tab back, and parking the home page is refused. Snapshots on `visibilitychange` (not the blockable `beforeunload`) replay scroll and form values (never passwords) after a reload.
- Tab hover preview: half a second of hover floats a card with title, host and a screenshot — the active tab live, a background tab's frame grabbed when it was switched away (cached per tab, keyed by URL); a parked tab reads "Parked by Memory Saver — click to resume". Clicking the card switches to the tab.
- A downloads tray and download locations: the download button right of the address bar carries a count badge and opens a popover — live progress bars, Show all, Clear list, the save-folder picker — and finished downloads gain **Open in Daybreak** (HTML, images, PDFs and text render in the built-in viewer) and **Show in folder**; a plain click still opens the OS default app, and any window's download updates every window. Settings → Downloads → Location opens the native picker (empty = the system Downloads folder; a chosen folder applies to every download automatically (no save dialog), duplicates get " (1)", " (2)", vanished folders fall back), and Site settings gains per-site **Download folders** (site rule → global folder → system default, keyed by origin with `www` stripped).
- A per-site ad blocker with a control center at `daybreak://adblock`: master switch, lifetime statistics (total plus per-site, persisted), sites where ads are allowed, and hand-blocked hosts on top of the built-in list. A shield button right of the URL bar shows the site's state with a count badge and a one-click "always allow ads on this site" switch; on an allowed site nothing is blocked, and hand-blocked sites cover subdomains and win over the allow list.
- Bookmark folders and manager upgrades at `daybreak://bookmarks`: "New folder" creates one; the rail lists folders with Rename and Delete (delete only unfles members), every row gains a Move button, and rail entries scope the list with Open all in tabs, Sort A→Z and drag-to-reorder following the scope. On the bar, folders are chips with a dropdown — dragging a chip onto a folder chip files it — and rows drag to reorder (the manual order shared by bar, tiles and page), Ctrl+click / middle-click open in the background, and dropping a row on a rail entry files it with a toast naming the destination. Exports carry folders by name, imports recreate them, and `bookmarks.json` stores `{ folders, items }` while still loading a bare array.
- Internal pages keep themselves up to date: every bookmarks, folders, passwords, history, downloads and settings change is announced to all open tabs and open pages re-render in place — bookmarks from the star button, bar, tiles or another window appear at once, a saved login reaches the Passwords page, History follows browsing, and Settings picks up other windows' changes without stomping a control you are typing in. Bookmarked sites that commit a new title or favicon see the stored bookmark adopt them, and a 500-host favicon cache feeds icon surfaces without the site open.
- The Passwords page is rebuilt into a full password manager, three-pane dedicated-manager shape: a category sidebar (All items, Favorites, Logins, Secure notes, Pass monitor, Generator, Trash — each with a live count), the item list and a detail card. The store gains encrypted secure notes and per-entry 2FA seeds (6-digit TOTP with a 30-second countdown, the seed never leaving the main process); the Pass monitor groups Weak, Reused and Old (over half a year) findings; a Generator builds from a length slider and toggles ("Use in new login"). Deletion became soft — trash hides an entry from lists, autofill and capture until restored or emptied in bulk ("Empty trash"); favorites are starred from the detail card, rows gain a strength dot, and "Delete all data" stays behind a confirmation.
- Folders in the password vault: rail entries with live counts and hover Rename / Delete (a delete only unfles members), filing by dragging a row onto a rail folder or via the editor's Folder dropdown — which gains a "New folder…" entry that selects the folder the moment it is created. Folders ride inside the encrypted store (`passwords.json` stores `folders`), exports and imports carry names, and dangling memberships heal on load.
- Smarter login filling: focusing or clicking a login field opens a dropdown of every saved account for the site — picking one fills both fields through real input events, typing filters live, Arrow keys + Enter pick, Escape closes, and "Manage passwords…" opens the Passwords page (isolated from page scripts). When a site with a saved login loads, its most recently updated login fills automatically — empty fields only, two short retries for script-built forms — and saved logins drag to reorder, driving the right-click fill menu. A new "Auto-fill passwords" toggle (`autoFillPasswords`, default on) turns autofill off independently of save prompting.
- Pictures on saved logins and a vault of its own: each login can carry a custom picture shown in the dropdown, the rows and the Edit dialog — the site's favicon by default, the uploaded picture wins ("Choose image…" center-crops to a square PNG). The vault also carries its own accent theme, independent of the browser theme — blue out of the box, purple, green, rose, orange and teal one click away; each tint ships light and dark variants, re-colors the whole vault, persists in `settings.json` (`pwAccent`) and follows changes live in every window. Export / Import JSON: the export is written UNENCRYPTED behind an explicit warning, and imports merge and skip duplicates by host + username.
- Site permissions: every requestable permission — Camera, Microphone, Location, Notifications, Clipboard, MIDI devices, Background sync, Screen sharing, External applications, Window management — is checked against per-site exceptions and a per-permission default; an "Ask" default raises a bubble under the toolbar ("<site> wants to use your camera") with Allow, Block and a dismiss X. Allow and Block are remembered per site (private windows answer for the session only), background requests park until their tab is active (one shows at a time below the save-password bar), and Settings gains a Site settings section: per-permission defaults, remembered rules with Remove, and an add-rule form where a bare domain is normalized and a site rule wins; rules live in `permissions.json`.
- A page-info button in front of the address bar — a red "Not secure" chip on plain http, the Daybreak mark on internal pages, a tune icon elsewhere — opens a popup with the connection status and site name, a Cookies and site data row (private windows report their own jar) with a one-click Clear wiping cookies, local storage, indexed databases and service workers, per-permission Ask/Allow/Block rows with site exceptions marked, Reset permissions, and Manage in Settings deep-linking to the new section; internal pages and files get a "nothing to manage here" panel. The same popup gains a per-site **Website theme** dropdown (Site default / Dark / Light) forcing how the WEBSITE renders — Dark pins `prefers-color-scheme` and auto-darkens sites without dark styling — persisted in `site-themes.json`, applied live everywhere.
- The New Tab's "Frequently visited" grid is actually frequent now: sites ranked by real visit counts from history, one tile per site, and a bookmark filed ANYWHERE — folders included — still earning its site a tile even when rarely clicked. Hiding a tile hides the whole site; drag-to-order and "Show hidden tiles" behave as before; "Edit tile…" stays on bookmark-backed tiles; the grid follows browsing live, and an empty history shows "Sites you visit the most will appear here".
- Private (incognito) windows (`Ctrl+Shift+N`) that pick their own look: every tab runs in an in-memory session — cookies, cache and site data never touch disk — private tabs stay out of history, the reopen list, session restore and `downloads.json`, and closing the last private window wipes the partition at once. A private window starts dark regardless of the global theme, and one click ("Use light theme in this private window" or the Private badge) switches that window to light — per window, never touching normal windows.
- Tab groups: right-click a tab → Add to group (new or existing); members get a colored underline and each block a colored header chip with the group's name, edited in place (name preselected, eight-color palette live). Clicking the chip collapses/expands the block (the active tab is never hidden); right-click gives Rename…, the palette, Ungroup all tabs and Close group. Membership follows the drag — dropped between two members joins, dragged out leaves, the last member leaving removes the group; pinned tabs never join, and groups are per-window session state.
- Tab tear-off and hand-off: dragging a tab out of the strip tears it into a new window at the drop point, dragging it over another Daybreak window moves it there at the hovered strip position (the source window included takes it back), and a drag over the desktop tears off at the cursor. The view is re-parented — the LIVE page never reloads, scroll and typed input travel along. The new window inherits the source's privacy mode; the moved tab never enters the reopen list, dragging out the last tab closes the emptied window, and a discarded tab moves by record and revives on activation.
- Clipboard history, a second app in the Apps hub (`daybreak://clipboard`, also in the main menu): the system clipboard is watched twice a second while Daybreak runs — in the main process, reading the SYSTEM clipboard directly, where the old 1.2 s cadence could lose copies — so every copy made anywhere on the computer lands in a searchable list, newest first; a click or Copy writes it back behind a confirmation toast, Remove drops it, Clear all asks first. The store persists in `clipboard.json` — 1,000 entries (up from 200), 100,000 characters each. Never recorded: the app's own re-copies and every password copied from the Passwords page.
- Page-load speed work and a standalone Performance page: background tabs load at full speed instead of Chromium's throttled background pace (normal OS priority, real timer cadence, covered windows keep painting), so background-opened tabs are done by the time you click them while Memory Saver still bounds idle CPU; every tab view compiles and caches page script eagerly, the HTTP disk cache gets a fixed 256 MB budget, the New Tab page's HTML is prebuilt at startup, and on Windows the native occlusion calculation is skipped so covered windows never stall painting. The new `daybreak://performance` page holds a Memory Saver card writing the same settings key as Settings (the two stay in step; it links to `daybreak://settings#performance`) and a task-manager-style process table with memory and CPU for every Daybreak process, refreshed every two seconds.
- Small conveniences: dragging a link (or image) out of a page opens it as a new tab (the app's own reorder drags and drops into text fields are left alone), and the first click in the address bar selects the whole URL so typing replaces it (`Ctrl+L` keeps its select-all).

### Changed
- Renderer processes are pooled: Chromium's one-process-per-tab default put a dozen idle tabs in a dozen renderers at 60–120 MB each; a process limit scaled to system RAM (8 on 16 GB, 6 on 8 GB, tighter below) makes Chromium share renderers across same-partition tabs — the private partition never shares with the default session, so privacy isolation is untouched.
- Background throttling is sharper: Chromium's intensive wake-up throttling collapses a hidden page's timers to one wake per minute after five minutes hidden, stacking with the lifecycle's throttle tier — an unprotected idle background tab spends essentially no CPU, an active tab is never throttled; per-tab timer/animation throttling is now the lifecycle's decision instead of an all-or-nothing launch flag, and the 256 MB disk cache, eager V8 caching, GPU rasterization, zero-copy and the new-tab warmup are unchanged.
- Settings is one-section-at-a-time: clicking a nav item shows only that section's card, the URL hash follows the active section (`daybreak://settings#performance` deep links work from the site-info popup and the Performance page), searching is the one state showing several sections, and the scroll-spy is gone. Section cards use the available width now (up to 1080px, not the old 672px strip), and the main menu's Settings entry carries a real gear icon.
- The Performance surfaces grew the tier controls: Settings → Performance puts the master toggle above the freeze-delay, discard-threshold, "Frozen tab cap" and never-discard-site controls (every control auto-saves, survives restarts and syncs across windows), and the Performance page gained a live "Tab lifecycle" card — four counters (protected, throttled, frozen, discarded) and a free-RAM bar.
- The page-info popup is rebuilt into the mainstream bubble's shape: the head names the page (title bold, address beneath), the connection line is its own quiet row under a hairline (green secure, red "not secure", gray internal/local), the two-column permissions grid became stacked rows with a full-width Ask/Allow/Block dropdown per kind, and the foot buttons are pills; the button's icon is a redrawn two-row tune glyph.
- The password vault is redesigned toward a dedicated manager's calm: the three panes float as rounded cards on a quiet canvas, the list search is a pill, rows are roomy with 30px avatars, every detail field is its own small card, and the editor modal is rounder with a tinted Login/Note switcher. The page also fills the whole window now: the shared internal-page shell is gone, the three panes stretch edge to edge and stack vertically below ~980px, the rail is the vault's navigation ("Never save" is now a real category, "New item" on top, Import JSON / Export JSON / Delete all data and a Settings link at the bottom), and the search moved into the list pane, filtering the active category with `Escape` to clear.
- The bookmarks manager is a two-pane layout: a folder rail (All bookmarks, Top level, every folder with live count and hover Rename / Delete, "New folder" at the bottom) next to the scoped list, replacing the Folders card and the Show dropdown; row actions (Edit, Move, Remove) reveal on hover, and a new Edit dialog renames or re-URLs a bookmark with the address-bar URL rules. The bar answers right-clicks everywhere — the empty stretch offers Bookmark this tab (greyed on the home page or when already saved), a Show bookmarks bar toggle, New folder… and Bookmark manager…, and a folder chip's menu gains Open all (N) ("Empty folder" when it has no members), Rename folder… and Delete folder, which only unfles members. The Bookmarks and Passwords pages dropped their long explanatory paragraphs (the password export warning stays, in the confirm dialog and the file).
- Tab-strip scrolling snaps to whole tabs: after each wheel burst the strip settles on the nearest tab boundary (a partial tab may peek as the "more tabs" cue), and trackpad deltas snap the same way. Group chips are redesigned in the mainstream style — a softly tinted pill with the color as a solid dot beside the name and the member count while collapsed; collapse, the right-click menu, the editor, drag membership and recoloring behave exactly as before.
- Site favicons are synced everywhere from one source: the cache announces every newly learned icon, so Passwords rows pick up a site's real icon the moment any tab visits it, tiles fall back to the cache when their record has none, and every surface shows the same picture. The no-picture mode is also enforced inside the page now, on top of the network filter; and a real toast pill (inverted colors, fades out, replaces itself) now backs the tab menu's archive-failure and memory-save feedback, whose `showToast` did not exist.

### Fixed
- Home page fixes: the Recently visited rows no longer paint through their card — the title/subtitle spans were inline elements, and inline boxes ignore `overflow`/`text-overflow`, so a long title escaped the row's own box and ran past the widget boundary; the row's text spans are blockified now and every title ellipsizes inside the card. The widget also shows real site icons: the history list response decorates each entry with the site's learned favicon from the shared cache (the same map the frequent tiles and the Passwords page read), so a visited site keeps its picture instead of a letter avatar. The weather location picker is positioned in document coordinates now — the card used to be `position:fixed`, so scrolling the page left the results bar hanging in mid-air while the button that opened it scrolled away; it travels with the page and flips above the button when it would reach the document's bottom edge. And the widget speaks English only: the weekday names came from `toLocaleDateString(undefined, …)`, which follows the OS locale and "randomly" rendered Chinese on a Chinese-language machine — every internal page's date/time formatting (weather day names, recent-list timestamps, Downloads, History, Passwords, Notes list, Calendar labels, Clipboard) is pinned to `en-US` now, and Chromium's own UI language is pinned the same way (`lang=en-US`), so the native date/time pickers in the Calendar dialog render English too.
- Calendar: the dialog's Save button is back. The Proton-purple accent was defined as a CSS variable on the planner root, but the event dialog is a sibling of that root — every accent-painted control inside it (the Save button, the all-day switch when on, the calendar picker's selected ring) resolved the variable to nothing and rendered transparent: a white button with white text that "cannot show". The accent now lives on `body`, where both the planner and the dialog see it. Deleting an event no longer requires the detour through the edit dialog: right-clicking any event chip — month, week or day view — opens a menu with the event's title, Edit event…, Duplicate (a copy in the same slot) and Delete event, styled after the page-drawn menus elsewhere in the app; it closes on outside click, blur and Escape.
- Notes: Cut, Copy and Paste in the right-click menu actually work. The menu rows let their `mousedown` through, which moved focus off the editor and collapsed the live selection before the click could act — Copy found nothing selected, Cut had nothing to cut and Paste had no caret to paste at. The rows swallow the mousedown now, so the editor keeps its focus, selection and caret until the action fires; Copy and Cut run with the live selection and fall back to writing the plain text when the command is refused, and Paste reads both clipboard flavors from the main process over IPC and runs them through the exact pipeline a real paste uses (rich HTML sanitized, detected markdown rendered, plain text kept literal) — it can no longer fail because the menu took the focus. "Paste as plain text" and the Insert submenu keep the same protection.
- Engine upkeep: the spare-view warmer uses `webContents.navigationHistory.clear()` — `webContents.clearHistory` is deprecated and printed a warning on every new tab.
- A frozen tab can no longer come back as a blank page: a renderer frozen while its view sat at zero size could wake with JavaScript still parked and the compositor quiet. Every resume is verified — about a second after waking the page is pinged; a silent one gets a second "active" nudge plus a forced repaint, and a page that still cannot answer reloads from cache with its snapshot replayed. A renderer dying while parked or mid-recovery relaunches silently instead of flashing "Aw, Snap!" — only a second crash in a row gets the error page.
- Manual Memory save is one click, and it snapshots before it freezes: the old flow could refuse the first click while it measured live connections ("checking — try again") — the measurement is gone, and since the page still runs in that moment, a manual save captures a fresh scroll+form snapshot, so the recovery reload puts the tab back exactly where the user left it, typed values included.
- Snapshot and freeze timing: a tab opened in the background never fired `visibilitychange`, so its snapshot was an empty read — background-born tabs are snapshotted live the moment their renderer goes away; a pending snapshot restore could be wiped mid-load by `did-navigate` — only a real user navigation cancels it now; pinning a tab that was already frozen now resumes it; and the freeze tier measures a page's live connections before pausing it, so a chat page whose sockets opened during HTML parsing is never frozen mid-conversation.
- The per-site no-picture mode could leave images visible: Chromium serves previously loaded images from its in-memory cache on reload or Back/Forward without any network request, so the request filter never saw them. Enforcement is two-way — the filter keeps canceling uncached fetches, and on image-blocked sites a document-start script hides every image before first paint and watches for later ones; memory-cache loads and bfcache restores are covered, and registration is removed when the site returns to Allowed.
- Window fixes: the flash at the tab bar, URL bar and bookmarks bar after dragging a tab out into a new window is gone — windows are born hidden and shown once the toolbar overlay finished loading (with a 1.5 s safety timer), so the first visible frame carries the complete toolbar while the tear-off still hands over its live tab view, so nothing reloads; and closing a window leaked its renderer set forever — every webContents a window leaves behind is now closed explicitly.
- Saved passwords could turn into the literal "[object Object]": the async decrypt resolves with `{ shouldReEncrypt, result }` rather than the plain string the deprecated sync call returned, so every password loaded from the encrypted file was stringified into that artifact — "Very strong" meters over dots, nothing on Show, the artifact copied and auto-filled, and edits re-encrypting it over the real password. Every decrypted secret is now unwrapped and type-checked before it touches the store, artifact rows are dropped on load, reveal / copy / fill refuse non-string values, and a failed save surfaces a visible message. The store also migrated off the deprecated `safeStorage` APIs (`encryptString`, `decryptString`, `isEncryptionAvailable`) to their async replacements — the deprecation warnings are gone, availability is checked once at startup and cached, and synchronous paths keep working.
- Autofill could type the website's address into a login form: a hidden redirect/came-from field (its value is usually the page's own address) was picked up as the login field, and the fill side scored the first text box without checking name or shape. Capture now skips search/url/redirect/came-from/otp fields by name and refuses URL-shaped values; the fill targets a real login field by score (autocomplete="username"/email first, then names saying user/email/login/account/phone); entries whose username is a URL of their own site are repaired once on load; and the fill hands out a repaired or guarded username only — the password field always receives the decrypted password itself.
- Vault and menu fixes: the folder empty-state's broken string escape turned the generated Passwords page's script into a syntax error, hanging the vault on "Loading…" (the pre-flight's inline-script parse check catches this class now); the folder rail's hover Rename / Delete were `<button>` elements inside a `<button>` row — invalid HTML that could leave the rail unclickable (folder rows are div-based now); folder chip dropdowns appended their items to whatever a previous open had left behind (the menu is rebuilt from scratch each open); and folder operations that cannot reach the password bridge (a stale or missing `tab-preload.js`) failed silently like a dead "Create folder" button — every create / rename / delete now surfaces a toast naming the cause ("Make sure ALL Daybreak files are from the same update").
- Find in page on PDF documents: the first fresh search is no longer dropped and match counts stay accurate (backward search can still display "1 of N" when wrapping). Floating menus cap their height to the real space below their anchor and scroll internally on flat windows; clicking the page closes every open menu.
- Hardened HTML escaping across the internal pages, which also fixes the list pages hanging on "Loading…" whenever data existed. Error-page back and reload edge cases: Back could re-run the dead navigation or land on the same error page again, and Reload refused to retry a crashed internal page.

## 1.2.0

### Added
- A password manager. Submitting a login on a website raises a bar under the toolbar — "Save password for <site> (username)?" — that shows the site and username but never the password. Saved logins are encrypted with the operating system's own credential store into `passwords.json` (never synced), filled from the page's right-click menu ("Fill password — username"), and managed on a Passwords page (`daybreak://passwords`, also in the main menu) with reveal, copy, edit, delete, a reversible per-site "Never save" list and manual add. Prompting is gated by an "Offer to save passwords" toggle in Settings.
- Bookmarks bar interactions: top-level bookmarks as 200px chips with ellipsized labels, middle click / Ctrl+click opens a background tab, a right-click menu per chip (open, open in background, edit, delete), and an edit dialog with the address-bar URL rules.
- Full error pages instead of silent failures: plain wording per error code, the `net::ERR_*` line and the failed URL, a Reload that retries the failed URL, and a "Go back" that jumps to the last page that actually loaded. Certificate failures get a "Your connection is not private" page with Details and an explicit in-memory "proceed" exception; crashed renderers get an "Aw, Snap!" page.
- Export and import for Bookmarks and History as versioned `.json` files through native dialogs. Imports are merges: duplicates are skipped, rows without a usable http(s) URL are filtered, and the renderer never touches file paths.
- New Tab tiles managed like the bookmarks bar: click / middle click / Ctrl+click, a right-click menu, an edit action that updates the underlying bookmark, reversible hiding with a "Show hidden tiles" restore, and drag-to-order persisted in `settings.json`.
- Developer and organization credits — Developer: WhiteDragon303, Organization: WhiteDragon Software, plus the source-code link — on the About page and in Settings. Clicking a credit opens it as a tab inside Daybreak (background on middle click / Ctrl+click); if the tab bridge is unavailable it degrades to a plain navigation, still inside Daybreak.
- `CHECKLIST.md`: the full functional test checklist with an automated pre-flight section and a test-run log per version.

### Changed
- All internal pages except the New Tab page and the 2FA app now share one structure: a fixed left navigation (the Daybreak mark, a search box on top, one link per page with the current page highlighted) next to a scrolling column of section cards. Settings keeps its own section links in the sidebar, where search filters rows and collapses empty sections; on every other page the search filters that page's list.
- `package.json` names the developer (`author`: WhiteDragon303) and the organization (WhiteDragon Software, also the Windows installer publisher); the About page reads its credits from these fields, so page and metadata cannot drift apart.
- The credit rows now match the size of the surrounding text, and the source-code link is labeled "Daybreak" (same URL as before).

## 1.1.0

### Added
- Added the Daybreak logo.
- Performance page at `daybreak://performance`: live CPU and memory use for
  every Daybreak process, read from Electron's own process metrics. Processes
  that belong to a tab are labelled with that tab's title and URL.
- Reopen closed tab (`Ctrl+Shift+T`, also in the main menu). Remembers the
  last 25 closed tabs, including whether they were pinned.
- Tab strip scrolling: the mouse wheel scrolls the strip horizontally, and the
  active tab is scrolled into view when it changes.

### Changed
- Memory Saver is now off by default and has to be turned on in Settings.
- GPU rasterization and zero-copy are enabled at startup.
- Per-tab navigation and audio state is cached and only re-queried when a
  navigation, media, or mute event occurs, instead of for every tab on every
  state update.
- History is capped at 5000 entries and downloads at 500.
- The Authenticator is linked as `daybreak://2FA`. Hostnames are
  case-insensitive, so `daybreak://2fa` still works, and the address bar may
  show it in lowercase.
- The Settings menu icon is now a sliders icon.

### Fixed
- Tabs opened beyond the visible width of the tab strip could not be reached.

## 1.0.0

First public release. Same feature set as 0.9.2.

## 0.9.2

### Added
- Favicons on tabs, the bookmarks bar, the bookmarks page, and home page tiles.
  Pinned tabs show the site icon instead of a letter.

### Changed
- Menu icons are plain line icons instead of coloured letter badges.
- New tab page redesigned: time-of-day greeting, pill-shaped search box,
  bordered bookmark cards under "Frequently visited".
- The Authenticator file is now `2FA.html`.

## 0.9.1

### Added
- Apps hub at `daybreak://apps`, with an entry on the new tab page and in the
  main menu.
- Authenticator (local two-factor codes) at `daybreak://2fa`.

### Changed
- Main menu redesigned: inset rounded hover, icons, more spacing.

## 0.9.0

### Added
- Memory Saver: background tabs left idle are discarded and reloaded when
  revisited.
- View page source (`Ctrl+U`).
- Tab audio indicator and mute (`Ctrl+Shift+M`).

### Fixed
- Find in page: it now searches as you type, and Enter, Next and Previous
  move through the matches instead of restarting the search.

## 0.8.0

### Added
- Popup blocking. Known ad hosts are denied; other `window.open` calls open
  as a normal tab instead of a separate native window.
- Cosmetic hiding of common ad containers.
- README and `npm run dist` packaging via electron-builder.

### Changed
- Ad blocklist expanded with ad and sync hosts seen in real traffic.
- The rendering engine's console logging is turned down.

## 0.7.0

### Added
- Drag a tab to reorder it. Pinned and unpinned tabs stay in their own groups.

### Fixed
- Tab strip flashing during page loads: state updates are batched, a tab is
  only redrawn when its own data changed, iframe in-page navigations no longer
  trigger updates, and tab elements are built once and updated in place.
- The loading spinner no longer appears for loads that finish almost instantly.
- History and downloads are saved on a debounce instead of on every event.
- Removed the tab entrance animation.

## 0.6.2

### Fixed
- Dropdown menus were clipped at the bottom; the overlay now grows to the
  measured height of the menu.
- The window was blank and unclickable after minimizing and restoring.
- The window grew in width while being dragged; its size is now held fixed
  for the duration of a drag.

## 0.6.1

### Fixed
- Crash in the main process caused by calling `setIgnoreMouseEvents` on a
  `WebContentsView`, which does not have it. The full-window overlay and
  custom resize handles were removed; resizing uses the OS border.

## 0.6.0

### Added
- Ad and tracker blocking with a toggle in Settings.
- Zoom in, out and reset. Find in page.
- Window dragging from the tab row, double-click to maximize.
- Middle-click a tab to close it.
- Loading bar under the address bar.

### Changed
- Bookmarks, history, downloads, settings and about open in a new tab instead
  of replacing the current page.

### Fixed
- "Object has been destroyed" error when the window closed during a layout
  update.

## 0.5.0

### Added
- Native right-click menus for page content: copy, search for selection, open
  and copy links, save and copy images, back, forward, reload, print, inspect.
- Cut, copy and paste menu on the address bar.

### Changed
- Tab strip moved above the address bar, with the window controls on the tab
  row.

## 0.4.0

### Added
- Renamed to Daybreak. Internal pages moved to the `daybreak://` protocol.
- Downloads page with progress, and an About page.
- Tab right-click menu: duplicate, pin, close other tabs. Pinned tabs.
- Redesigned new tab page.

### Fixed
- Dark theme setting was saved but never applied.

## 0.3.1

### Fixed
- The dropdown menu was hidden behind the page. Tab views are now stacked
  below the overlay, and the overlay background is transparent.

## 0.3.0

### Added
- Minimize, maximize and close buttons, and a solid white window background.
- Bookmarks (star button, optional bookmarks bar), history, and settings,
  stored as JSON in the user data folder.
- Address bar that treats non-URL text as a search.
- New tab page and keyboard shortcuts.
- Internal pages served from a registered custom protocol, with a separate
  preload that only exposes its API to those pages.

## 0.2.0

### Changed
- Rewritten as an Electron app using `BaseWindow` and one `WebContentsView`
  per tab, so sites load as real pages instead of in an iframe.

### Added
- Tabs, address bar, back, forward and reload, with the UI in an overlay view
  and IPC through a context-bridge preload.

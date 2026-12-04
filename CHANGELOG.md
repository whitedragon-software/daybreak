# Changelog

## 1.3.0

### Added
- A downloads tray in the toolbar: a download button in the first slot right of the address bar carries a count badge while downloads are running and opens the tray popover — the newest downloads with live progress bars, plus Show all (the Downloads page), Clear list, and the save-folder picker. A finished download carries two quick actions of its own, in the tray and on the Downloads page alike: **Open in Daybreak** opens the file as a tab of the current window (HTML pages, images, PDFs and plain text render in the built-in viewer — `file://` served through the tab's own session), and **Show in folder** reveals the file in the OS file manager with it selected; the row's plain click keeps opening the file with the OS default app. It is fed by the same store broadcasts as the Downloads page, so a download started in any window updates every other window's badge and tray immediately.
- A download folder setting: Settings → Downloads → Location (and the tray's folder button) opens the native directory picker; an empty choice means the system's own Downloads folder, which is also the out-of-the-box default. A chosen folder is applied to every download automatically — no save dialog, duplicate names get " (1)", " (2)" appended the way the mainstream browsers do it — and a folder that vanished from disk (unplugged drive, cleaned-up profile) silently falls back to the system default instead of failing every download.
- Per-site download folders: Settings → Site settings gains a **Download folders** block — give one site its own directory and everything downloaded FROM that site lands there, while every other download keeps going to the general Location (the site's rule always wins over the global folder; the resolution order in the download handler is site rule → global folder → system default). Rules are keyed by the site's origin, `www` stripped exactly like the permission rules, so a site and its www twin share one folder; each rule lists its folder path with Change (the native picker, run in the main process) and Remove (the site falls back to the general folder), a rule whose folder vanished from disk is flagged on its row and falls back like any other missing folder, and the block is an auto-sync surface — a rule added in one window appears in the others at once.
- The ad blocker is now a full per-site engine with its own control center at `daybreak://adblock`: the master switch, lifetime statistics (a total plus the sites the blocker actually fired on, persisted across restarts), a list of sites where ads are allowed, and a list of extra hosts blocked by hand on top of the built-in list. A shield button right of the URL bar shows the picture for the CURRENT site — ads blocked / ads allowed here / blocker off, with a small count badge of requests blocked on this site — and opens a popover with the one-click "always allow ads on this site" switch. While a tab sits on an allowed site nothing is blocked for it (no requests canceled, no cosmetic CSS injected); a hand-blocked site covers its subdomains and wins over the allow list.
- Drag bookmarks between the manager's rail and the list: aim a dragged row at a rail entry and it lights up — dropping there files the bookmark into that folder, or moves it out to the top level, from any scope (the mixed "All bookmarks" view included), with a toast naming the destination. Dropping between rows still reorders the current scope; in the mixed view a drag either lands on a rail target or snaps back, so a partial order can never scatter rows.
- Internal pages keep themselves up to date. Every bookmarks, folders, saved-passwords, history, downloads and settings change is announced to all open tabs the moment it happens, and any open internal page re-fetches and re-renders itself in place: a bookmark added with the star button (or on the bar, the tiles, or in another window) appears on the Bookmarks page at once, a login saved from the save bar appears on the Passwords page, a download shows up on its page when it starts and when it finishes, the History page follows browsing, the New Tab tiles follow bookmark and tile-preference changes, and Settings picks up changes made in another window without stomping a control you are typing in. No more manual reloading after a change.
- Bookmarks keep themselves current: when a bookmarked site commits a new title or favicon, the stored bookmark adopts them (a page that merely reports its own URL as the title, or a favicon that is not a real icon URL, changes nothing). A site that renamed or re-branded now shows its current name and icon on the bookmarks bar, in the manager and in the New Tab tiles — not the ones from the day it was bookmarked. A small host-to-favicon cache (persisted, capped at 500 hosts) feeds the surfaces that show site icons without the site being open, above all the Passwords page.
- Bookmark folders. "New folder" on the bookmarks manager creates one; the manager's folder rail lists them with Rename and Delete (deleting a folder moves its bookmarks back to the top level — nothing is lost), and every bookmark row gains a Move button for filing it into a folder, out to the top level, or into a brand-new folder in one step. Rail entries scope the list to All bookmarks / the top level / one folder, and Open all in tabs, Sort A→Z and drag-to-reorder follow that scope. Folders also live on the bookmarks bar as their own chips with a dropdown menu (Open all, one entry per member, Manage bookmarks…). Dragging a bookmark chip onto a folder chip files it into that folder — the folder highlights while you aim, and dropping anywhere else still reorders the top level. Exports carry folders by name and imports recreate them; flat older files import unchanged; `bookmarks.json` now stores `{ folders, items }` and still loads a bare array from previous versions.
- Login-field suggestions, the way a desktop browser's password manager does it: clicking or focusing a login field on an http(s) site opens a small dropdown under the field listing every account saved for that site; picking one fills both fields at once through real input events. Typing filters the list live, Arrow keys + Enter pick from the keyboard, Escape / scrolling / clicking elsewhere close it, and a "Manage passwords…" entry opens the Passwords page in a new tab. Runs in the tab preload's isolated world — the page's scripts can never reach the fill — and the password crosses over only at the moment an account is picked. Gated by the "Auto-fill passwords" toggle, like the on-load fill.
- Pictures on saved logins: each login can carry a small custom picture that shows wherever the account appears — the login dropdown under a site's fields, the Passwords page rows, and the Edit dialog's preview. The dropdown shows the site's own favicon by default (read straight from the page, no extra requests; a favicon that fails to load falls back to the colored initial rather than a broken image) and the uploaded picture wins whenever one is set. "Choose image…" runs a native file dialog in the main process and center-crops the picture to a downscaled square PNG; "Remove" clears it. The save-password bar shows the site's favicon in place of the key symbol too. The Passwords page rows show the site's favicon by default as well — captured when the login was saved, or looked up from the favicon cache — so a row reads as the site it belongs to instead of a colored letter; the colored initial only appears when no icon is known, and a broken favicon swaps to it rather than a broken image.
- The Passwords page is rebuilt into a full password manager, in the three-pane shape a dedicated manager uses: a category sidebar (All items, Favorites, Logins, Secure notes, Pass monitor, Generator, Trash — each with a live count), the item list, and a detail card. Beyond logins, the store now keeps secure notes (free-form text encrypted like the passwords) and per-entry 2FA seeds: the detail card shows the current 6-digit TOTP code with a countdown bar for its 30-second window, refreshed every second, and the seed itself never leaves the main process — only the code does. A Pass monitor view groups the live logins worth reviewing — Weak (scored locally by length and character variety, with penalties for common passwords, runs and sequences), Reused (the same password on more than one entry) and Old passwords (untouched for over half a year) — and clicking a finding jumps to the entry to fix. A Generator produces passwords with a length slider and uppercase/digits/symbols toggles from crypto-grade randomness in the main process, scored by the same strength meter, with "Use in new login" to carry the result straight into the editor (the editor's password field carries the same generator in a popover, next to a live strength readout). Deletion became soft: Move to trash hides an entry from every list, from autofill, from the fill menus and from capture without destroying it; the Trash category restores entries or deletes them forever, and "Empty trash" applies the irreversible delete in bulk. Favorites are starred from the detail card and collected in their own category. Every item row keeps the picture/favicon/initial avatar chain and gains a colored strength dot, the whole page stays an auto-sync surface, and "Delete all data" remains behind a confirmation.
- Folders in the password vault, the way a dedicated manager organizes its items: "New folder" in the rail creates one, and every folder is a rail entry with its own live count, hover Rename and Delete (a delete only unfles its members back to the top level — folder management can never destroy an entry or anything it holds). Clicking a folder scopes the list to its members, rows show which folder they sit in with a tag in the mixed "All items" view, and items are filed two ways: drag a row onto a rail folder (it highlights while you aim, works from any view including search results) or pick the folder in the editor's Folder dropdown, which covers moves in both directions and preselects the current folder for new items. Both logins and secure notes can live in folders; the folder list rides inside the encrypted store's file (`passwords.json` now also stores `folders`) with dangling memberships healed on load, exports and imports carry folder names, and the whole rail is an auto-sync surface — a folder created, renamed or emptied in another window updates without a reload, and a vanished folder drops the view back to All items instead of showing an empty page.
- The password vault carries its own accent theme, independent of the browser theme: **blue out of the box**, with purple, green, rose, orange and teal one click away from a **Theme** row of color swatches in the vault's rail. Each tint ships a light and a dark variant, and the choice re-colors the whole vault — the rail's active category, the list selection, the detail card, the editor and generator modals, focus rings and progress bars. It persists in `settings.json` (`pwAccent`), and every window's Passwords page follows a change live through the settings broadcast.
- The vault editor's Folder dropdown gains a "New folder…" entry: it opens the folder dialog right there and, the moment the folder is created, selects it in the dropdown — a brand-new folder needs no detour through the rail, and saving the dialog files the item straight into it.
- Site permissions — the system websites hit the moment they want the camera, the microphone, the location and the like. Every requestable permission (Camera, Microphone, Location, Notifications, Clipboard, MIDI devices, Background sync, Screen sharing, External applications, Window management) is checked against per-site exceptions and a per-permission default, and an "Ask" default raises a small bubble under the toolbar the moment the site needs something: "<site> wants to use your camera" with the site's favicon, Allow, Block and a dismiss X. Allow and Block are remembered for that site (private windows answer for the session only — nothing persists); dismiss denies once. The bubble belongs to the active tab only, a request raised by a background tab parks until that tab is active again, navigating away or closing the tab retires an unanswered bubble, and one bubble shows at a time — stacked below the save-password bar when both appear. Settings gains a Site settings section (its own sidebar entry under Privacy and security): one Ask/Allow/Block row per permission for the default, every remembered site rule listed with a Remove button, and an add-rule form (site + permission + Allow/Block) where a bare domain is normalized like the address bar and a site rule always wins over the default. The whole section is an auto-sync surface like the rest of Settings, and every rule lives in `permissions.json`. In front of the address bar itself sits a real page-info button — always visible, large enough to read: a red "Not secure" warning chip on plain http sites, the Daybreak mark on internal pages, and a tune icon everywhere else — opening the full page-info popup: the connection status ("Connection is secure" / "Connection is not secure" / "Daybreak internal page" / "Local file") with the site's name, a Cookies and site data row counting the cookies the tab's own session holds for the site (a private window reports its own jar) with a one-click Clear that wipes the site's cookies and its storage (local storage, indexed databases, service workers) for that window's session, one Ask/Allow/Block row per permission showing the setting that applies right now with site exceptions marked, Reset permissions to clear the site's exceptions back to the defaults, and Manage in Settings, which deep-links straight to the Site settings section — changes apply and persist at once, internal pages and local files get an honest "nothing to manage here" panel instead of permission rows, and the popup closes rather than follow the tab onto a different site.
- The New Tab's "Frequently visited" grid is actually frequent now: sites are ranked by how often they are really visited — visit counts aggregated from the browsing history, one tile per site (so a site's pages never split into several tiles), opening the page of that site the user actually lands on most — and a bookmark boosts its site, so a bookmark filed ANYWHERE in the tree, folders included, still earns a tile even when it is rarely clicked (tiles used to vanish the moment their bookmark was put into a folder). Hiding a tile hides the whole site (not just one URL of it), drag-to-order and "Show hidden tiles" behave as before, "Edit tile…" stays on tiles backed by a bookmark (a tile that exists purely because the user visits the site offers open / background / hide), the grid now follows real browsing live through the history auto-sync, and an empty history shows an honest "Sites you visit the most will appear here" instead of a bookmarks-dependent grid.
- Private windows pick their own look: they start dark — the toolbar, the menus and every open internal page alike — regardless of the global theme, exactly what a private window should do, and the user can switch that one window back to the light look with a single click, either from the main menu ("Use light theme in this private window", visible only in private windows) or by clicking the Private badge itself, which doubles as the toggle. The choice applies live to everything open in that window (pages re-theme in place, no reload), flips back the same way, is per window (a second private window can be dark while this one is light), and never touches normal windows.
- Folder contents are draggable on the bookmarks bar. The entries inside an open folder menu now render as the same chips the bar uses (favicon + label), and they participate in the same drag: drag a member onto the bar and it moves back to the top level at the position where you drop it, drag it onto another folder chip to move it across, or hover it back inside the menu to reorder the folder's contents. Dragging a top-level chip into an open folder menu files it at the hovered position, and dropping the dragged chip on a folder chip files it as before. A member released anywhere else snaps back into the menu — a cancelled drag can never lose it — and the per-open rebuild guarantee stays: opening a folder never duplicates its contents, in the menu or on the bar.
- Tab groups. Right-click a tab → Add to group (a new group or an existing one); members get a colored underline and each block is prefixed by a colored header chip with the group's name. Adding a tab to a NEW group opens the group's editor right under the new chip — name preselected, an eight-color palette beside it, the color applying live — so a group is named and colored in the same breath it is created; the same editor opens from the chip menu's Rename…. Clicking the chip collapses/expands the block (the member count shows while collapsed, and the active tab is never hidden — collapsing its group moves focus out first); right-clicking it opens Rename…, an eight-color palette, Ungroup all tabs and Close group. Membership follows the drag, desktop-style: a tab dropped between two members of a group joins it, a member dragged out of its block leaves, a group's last member leaving removes the group, and a single-member group persists. Pinned tabs never join; joining a group moves the tab directly after its last member so blocks stay contiguous; groups are per-window session state.
- Bookmark manager page upgrades at `daybreak://bookmarks`: drag rows to reorder (the manual order shared by the bar, the tiles and the page, persisted in `bookmarks.json`; disabled while the sidebar search has text so a filtered view can never push hidden rows to the end), "Open all in tabs" (every bookmark as a background tab), a one-shot "Sort A→Z", and Ctrl+click / middle-click on rows for background opens.
- Password manager upgrades: drag-to-reorder saved logins on the Passwords page (that order is what the right-click fill menu offers), and Export JSON / Import JSON there — the export is written UNENCRYPTED behind an explicit warning (the encrypted store cannot move between machines, so a readable file is the only way to carry logins over; the file carries the same warning in writing), imports merge and skip duplicates by host + username.
- Automatic password fill: when a site with a saved login finishes loading, the most recently updated login for that host fills itself into the login form — through real input events, into fields that are still empty only (never overwriting what you typed or the site pre-filled), with two short retries for script-built forms that only fire while the tab still shows the same site. An "Auto-fill passwords" toggle in Settings (new `settings.json` key `autoFillPasswords`, default on) turns it off independently of the save prompting.
- Drag a link out to a new tab: dragging a link (or an image) out of a page and releasing it — on the page or outside the window — opens it as a new tab of the current window. The app's own reorder drags (New Tab tiles, bookmarks rows), drops into text fields and drop targets the page itself accepted are left alone, and a drag that never really moved counts as a click.
- Private (incognito) windows (`Ctrl+Shift+N`): every tab in them runs in an in-memory session — cookies, cache and site data never touch disk; private tabs stay out of history, the reopen list and session restore; downloads made there stay out of `downloads.json`; closing the last private window wipes the partition at once.
- Tab tear-off and tab hand-off between windows: dragging a tab out of the strip and releasing it below the toolbar moves it into its own new window placed at the drop point, and dragging a tab over ANOTHER Daybreak window — its tab strip or its page area — moves it into that window instead, at the hovered strip position (an insertion line shows exactly where while you hover) or appended. The put-it-back gesture works in every direction, the window a tab was dragged out of included, and a drag over the desktop tears off a new window at the cursor as before. The move carries the tab's LIVE page across: the window's view itself is re-parented, so the page never reloads — scroll position, typed input, the session (logins included) and the whole back/forward history travel with it. The new window inherits the source window's privacy mode (a private tab detaches into a private window, and a tab can never be dropped across the privacy boundary — that drop tears off instead), the moved tab never enters the reopen list, it arrives ungrouped (groups are per-window), save-password and permission bubbles it left behind are retired, and dragging the last tab out closes the emptied window. Dragging within the strip still reorders, releasing back over the own toolbar stays an ordinary reorder, and a Memory-Saver-discarded tab moves by record and revives on activation as everywhere else.
- Clipboard history, a second app in the Apps hub (`daybreak://clipboard`, also "Clipboard history" in the main menu): the system clipboard is watched twice a second while Daybreak runs, so every copy made anywhere on the computer — another application, a web page's context menu, Ctrl+C — lands in a searchable list, newest first, and an earlier copy is one click away again no matter how many copies happened since. Rows show the text (clamped to three lines), the time and the length; clicking a row or its Copy button writes it back to the clipboard behind a confirmation toast, Remove drops one row, Clear all asks first and then empties the recorded history (the clipboard's current content stays). The store persists in `clipboard.json`, capped at 1,000 entries with the last 100,000 characters per entry, consecutive duplicates collapse, and the page is an auto-sync surface — copies made anywhere appear in the open page at once. Two things are deliberately never recorded: copies the app itself makes that are already accounted for (re-copying a history entry) and, above all, every password copied from the Passwords page — a short suppression window around those writes keeps the store free of secrets.
- Per-site website theme in the page-info popup: a **Website theme** dropdown with Site default / Dark / Light forces how the WEBSITE renders — separate from the browser's own theme setting. Dark pins the site's `prefers-color-scheme` media query (sites with their own dark styling follow it) and switches on auto-darkening for sites that have none, so "Dark" actually darkens them; Light pins the light look; Default hands the site back to its natural behavior. The choice is per site (one origin, `www` stripped like the permission rules), persists in `site-themes.json`, applies live to every open tab of that site in every window the moment it is picked, rides every navigation and follows the tab through window moves, re-asserts itself when DevTools closes (the site's protocol client is handed over while DevTools is open), and never touches internal `daybreak://` pages or local files — those keep the honest "nothing to manage here" panel.
- Clipboard history appears in the main menu too (between Downloads and Passwords), and the Apps hub lists it as a card beside the Authenticator.
- Address bar click behavior from desktop browsers: the first click selects the whole URL so typing replaces it, and a click into an already-focused bar places the caret normally, so selecting part of the URL by hand still works. `Ctrl+L` keeps its select-all.
- The Performance entry in the main menu opens a STANDALONE `daybreak://performance` page now, visibly its own thing instead of a Settings look-alike: it used to render on the exact same shell as the Settings internal page (same left menu position, same column), so opening Performance from the menu read like still sitting in Settings. The page now carries its own layout — a header band with the Daybreak mark, a Memory Saver card whose toggle writes the very same settings key as the Settings page's Performance section (the two views stay in step live through the settings broadcast, and the card links straight to `daybreak://settings#performance` — the Settings page's hash deep link is generic for every section now) — and a task-manager-style process table: every Daybreak process with its memory and CPU use, tab processes named by their tab's title and address, numbers refreshed every two seconds, built with textContent-only rendering as before.
- Page-load speed work, aimed at pages loading as fast as the machine allows: background tabs run at full speed instead of Chromium's throttled background pace (renderer processes of invisible pages keep normal OS priority, background timers run at their real cadence, fully covered windows keep painting, and each tab view opts out of background throttling individually) — so a tab opened in the background or restored at startup is done loading the moment the user clicks to it; Memory Saver still discards long-idle background tabs, bounding the CPU cost the same way as before. Every tab view compiles and caches page script eagerly (`bypassHeatCheckAndEagerCompile`), so a site's JavaScript is cached V8 code on its second and every later visit instead of being re-parsed from scratch. The HTTP disk cache gets a fixed 256 MB budget (Chromium's adaptive default is small), the single biggest lever on repeat page-load time. On top of the already-enabled GPU rasterization and zero-copy, the New Tab page's HTML is prebuilt once at startup so the first tab's navigation serves it instantly, and on Windows the native occlusion calculation is skipped (the flag desktop-Electron apps ship) so covered windows never stall their paint pipeline.

### Changed
- The page-info popup (the button in front of the URL bar) is rebuilt once more, into the mainstream bubble's current shape: the head names the PAGE — its title in bold with the address beneath it — and the connection line runs as its own quiet row under a hairline, carrying a green dot for a secure connection, red for "not secure", gray on the internal-page/local-file panels. The permissions two-column grid gave way to the mainstream stacked rows: one small label above a full-width Ask/Allow/Block dropdown per kind, all visible top to bottom — nothing squeezed. Website theme and Pictures stay as full-width dropdowns, the foot buttons are pill-shaped, and the reset/manage behavior is unchanged.
- The page-info button's icon is replaced with a redrawn two-row tune glyph — the mainstream page-info shape — drawn with round-capped strokes and `shape-rendering="geometricPrecision"`, so it stays crisp at toolbar size on any display scale (the old three-row drawing could blur on fractional pixel ratios). The red "Not secure" chip and the Daybreak mark on internal pages are unchanged.
- The password vault is redesigned once more, in the dedicated password manager's direction and explicitly against chunkiness: the three panes now FLOAT as rounded cards on a quiet canvas instead of being glued together with hairline borders, the list pane's search is a pill, rows are roomy rounded rows with 30px avatars, and every detail field is its own small card — a tiny uppercase label on top, the value and its actions on one quiet row below — instead of one long ruled table. Buttons are slim and rounded, the editor modal got a rounder card treatment, and the whole page keeps its features (rail categories, monitor chips, generator, trash, folders, accents, auto-sync) while reading lighter in both themes.
- Tab-strip scrolling snaps to whole tabs now. Raw pixel scrolling could come to rest between two tabs, leaving a tab sliced in half at the strip's edge — a sliver you cannot identify. After each wheel burst stops (and after the active tab is scrolled into view), the strip settles on the nearest tab boundary, so a resting strip always shows complete tabs; a partial tab may peek at the far right edge as the ordinary "there are more tabs" cue. Horizontal trackpad deltas scroll and snap the same way.
- The no-picture mode actually works now (see the fix below): on top of the network filter, enforcement happens inside the page too, so reloads and Back/Forward restores stay picture-less.
- Site favicons are synced everywhere from one source. The favicon cache announces every newly learned icon, so Passwords rows pick up a site's real icon the moment any tab visits it (an entry saved before the first visit included), New Tab tiles fall back to the cache when their record has no stored icon, and the bookmarks bar already follows the page's live favicon — every surface now shows the same picture for the same site.
- The clipboard history keeps the last 1,000 entries (up from 200) and the watcher samples the system clipboard twice a second (five times as fast as before). The poll runs in the main process for as long as Daybreak is open and reads the SYSTEM clipboard directly — copies made in other applications, while every Daybreak window sits in the background, or in quick succession all land in the store; the old 1.2 s cadence could genuinely lose copies that happened inside one interval.
- The password vault is styled closer to a dedicated password manager's calm: a softly tinted rail, roomier list rows with larger avatars and titles, one-notch-round controls and taller pill buttons, wider search and monitor chips, airier detail-pane padding and field rows with bigger type, a rounder editor modal with a tinted Login/Note switcher. Nothing reads as a slab of dense tooling anymore — same layout, same features, quieter weight per element.
- The Passwords page fills the whole window now. It dropped the shared internal-page shell — the Daybreak sidebar column, the centered card and the outer margins are all gone — and runs as a full-screen vault instead: three panes separated by hairline borders (the category rail, the item list, the detail card) stretch edge to edge over the entire viewport, each scrolling on its own, with the panes stacking vertically below ~980px of width. The rail is the vault's own navigation: the categories with their live counts (Never save is promoted into it as a real category — its rows moved out of the card under the manager into the list pane, with the explainer in the detail pane), "New item" on top, and the utilities at the bottom — Import JSON, Export JSON, Delete all data, plus a Settings link back to the rest of Daybreak. The search box moved from the sidebar into the top of the list pane and filters the active category in place (title, username and site), with `Escape` to clear; drag-to-reorder still refuses to run while a search filters the list. Nothing else changed: the editor, the generator popover, the monitor chips, the trash, the export warning and the auto-sync all behave exactly as before.
- Tab group chips are redesigned in the mainstream style: a softly tinted pill — the group color mixed into the strip background — carrying the group's color as a solid dot beside the group's name in ordinary text, with the member count appearing beside the dot and name while the block is collapsed. The old saturated paint-swatch chip and its permanent chevron are gone; collapse, the right-click menu (rename, colors, ungroup, close), the name+color editor and the drag membership rules all behave exactly as before, and recoloring is a single custom-property write.
- The main menu's **Settings** entry carries a real gear icon now (it wrongly reused the page-info tune icon), and the page-info button's tune icon is redrawn with heavier, round-capped strokes so it renders crisp at toolbar size instead of blurry.
- The internal pages' section cards use the available width now (up to a generous 1080px ceiling) instead of sitting in a narrow 672px strip in the middle of the window — the Settings page included — so wide windows stop wasting most of the page.
- The bookmarks manager is a two-pane layout now: a folder rail on the left — All bookmarks, Top level, every folder with its live count, hover Rename and Delete per folder, and a New folder button at the bottom — next to the scoped bookmark list on the right, replacing the separate Folders card and the Show dropdown. Row actions (Edit, Move, Remove) reveal on hover so the resting list reads as content instead of a wall of buttons, and a new Edit dialog renames or re-URLs a bookmark right on the page, with the same address-bar URL rules as the bar's editor.
- The Bookmarks and Passwords pages dropped their long explanatory paragraphs — the interface explains itself now (the export warning for passwords stays, both in the confirm dialog and in the file). The manager pages' empty states carry real side margins now — their text used to run edge to edge inside the cards.
- The bookmarks bar answers right-clicks everywhere. The bar's own empty stretch opens a menu with Bookmark this tab (greyed out on the home page or when the page is already saved), a Show bookmarks bar toggle with the current state ticked, New folder… (a name editor anchored at the menu position; an emptied name falls back to "New folder"), and Bookmark manager…; right-clicking a folder chip opens Open all (N) — "Empty folder" when it has no members —, Rename folder… (a name editor anchored under the chip) and Delete folder, which only unfiles the members back to the top level, so it deletes nothing.
- The home page shows a blank address bar now — like a desktop browser's New Tab page, the internal home address (in either spelling the protocol layer commits) never appears in the bar, typing starts from an empty field, and hovering the home tab shows no URL tooltip; a homepage tab also stays out of the reopen list.
- The shared section-card header wraps: a wide button row no longer squeezes the page title down to an ellipsis ("Bo…" on the Bookmarks page), the buttons move to a second line instead.

### Fixed
- The per-site no-picture mode could leave images visible, which read exactly as "it does not work". The request filter only cancels image requests that actually reach the network layer — but Chromium serves images loaded earlier from its own in-memory cache on a reload or a Back/Forward restore WITHOUT any network request, so those loads were invisible to the filter and the pictures stayed. Enforcement now happens two ways at once: the network filter keeps canceling uncached image fetches, and on image-blocked sites a document-start script is registered through the tab's own DevTools client (the same client the per-site website theme uses — both policies share one client lifecycle now, `applyTabPolicies`) that hides every image element before first paint and strips inline background-image styling, with a live MutationObserver for images the page adds later. Memory-cache loads and bfcache restores are covered, the script is applied to the already-open page the moment the mode is set (no reload required for the enforcement), and the registration is removed again when the site returns to Allowed.
- A small flash at the tab bar, the URL bar and the bookmarks bar after dragging a tab out into a new window is gone: every browser window is now born hidden and shown only after its toolbar overlay has finished loading (ready-to-show paint signal, a did-finish-load fallback and a 1.5 s safety timer), so the first visible frame already carries the complete toolbar — most visible on a tear-off, where the window appears at the cursor mid-gesture. A tear-off still hands its live tab view over before the window shows, so nothing reloads and nothing flashes.
- Closing a window leaked its whole renderer set forever: Electron does not destroy the webContents behind a closed BaseWindow's child views by itself, so the window's toolbar renderer and every tab view it still held kept running as invisible orphans until the app quit (found by the live harness while verifying the tab hand-back — the toolbar renderer of a tear-off's emptied window was still running after the window closed). Every webContents a window leaves behind is now closed explicitly when the window closes.
- Opening a folder chip's dropdown on the bookmarks bar appended its items to whatever a previous open had left behind, so every open showed the folder's contents one more time than the last — open it three times and "Open all" plus every member appeared three times over, which read exactly like the folder duplicating itself each time it was opened. The menu is rebuilt from scratch on each open now, and closing it leaves nothing stale behind.
- Saved passwords could turn into the literal "[object Object]" artifact: the async decrypt the store was migrated to resolves with an object (`{ shouldReEncrypt, result }`) rather than the plain string the deprecated sync call returned, so every password loaded from the encrypted file was stringified into that artifact in memory — entries showed dots with a "Very strong" meter, revealed nothing on Show, copied "[object Object]" to the clipboard, auto-filled it into site login forms, and any later edit re-encrypted the artifact over the real password, which also made it look like saving never kept anything. Every decrypted secret (password, note text, 2FA seed) is now unwrapped from the documented result shape and type-checked before it touches the store, ciphertexts are only written after the encrypt call verifiably returns a Buffer, rows whose stored password already is the artifact are dropped on load, and reveal / copy / fill refuse a non-string or artifact value outright. A key-rotation report from the decrypt is honored by rewriting the store once with the current key, and a failed save now surfaces a visible message instead of leaving the editor hanging.
- Autofill could type the website's address into a site's login form instead of the account: two capture-side holes let a URL end up where a username belongs (a hidden redirect/came-from field — whose VALUE is usually the page's own address — was picked up as the login field, and nothing rejected a candidate whose text already read as a URL), the fill side then scored whatever text box came first without checking its name or shape, and an entry saved with that corruption kept autofilling the address forever. The capture now skips search/url/redirect/came-from/otp fields by name and refuses URL-shaped values, the fill targets a real login field by score (an explicit autocomplete="username"/email field wins, then a bare email input, then a field whose name says user/email/login/account/phone — junk fields still never qualify), entries whose stored username is a URL of their own site are repaired once on load (the junk value is dropped, everything else stays), and the fill hands out a repaired or guarded username only — the password field always receives the decrypted password itself, never a URL or an object.
- The vault's folder empty-state text carried a broken string escape in the generated Passwords page — a single unescaped apostrophe turned the whole page's script into a syntax error, so the vault hung on "Loading…" with no list, no rail and no editor. The escape is fixed, and the pre-flight's inline-script parse check is what catches this class now (it found this one before delivery).
- The vault's folder rail rows carried their hover Rename and Delete as real `<button>` elements inside a `<button>` row — invalid HTML the browser's parser is free to restructure: the two action buttons were hoisted out of their hover-actions span onto the row, the item count landed outside its span, and the layout could leave the rail unclickable in the wrong places. Folder rows are div-based now (role and keyboard activation included), so the row, the hover actions and the count all sit exactly where the styles put them.
- Vault folder operations that cannot reach the password bridge — a stale or missing `tab-preload.js`, typically from updating the app files one by one instead of together — used to fail with no visible effect at all, reading exactly like a dead "Create folder" button. Every folder create / rename / delete now surfaces a toast naming the cause ("Make sure ALL Daybreak files are from the same update") instead of failing silently.
- Find in page on PDF documents: the first fresh search is no longer dropped and match counts stay accurate (backward search can still display "1 of N" when wrapping).
- Floating menus cap their height to the real space below their anchor and scroll internally on flat windows; clicking the page closes every open menu.
- Hardened HTML escaping across the internal pages, which also fixes the list pages hanging on "Loading…" whenever data existed.
- Error-page back and reload edge cases: Back could re-run the dead navigation or land on the same error page again, and Reload refused to retry a crashed internal page.
- Migrated the password store off the deprecated `safeStorage` APIs (`encryptString`, `decryptString`, `isEncryptionAvailable`) to their async replacements — the deprecation warnings are gone and nothing changes for the encrypted file on disk. Availability is checked once at startup and cached, so the synchronous menu and prompt paths keep working.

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

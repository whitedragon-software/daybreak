const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // tabs — privacy is a WINDOW property, not a per-tab option: a tab is
  // private when it belongs to a private window. createPrivateWindow is
  // the incognito entry point (menu item / Ctrl+Shift+N) and opens a
  // whole separate window whose tabs are all private by construction.
  // opts: { pinned, background } — background opens the tab without
  // switching to it (bookmark middle-click / Ctrl+click).
  createTab: (url, opts) => ipcRenderer.invoke('tabs:create', url, opts),
  // The Screenshot app: capture the page in front of you (the active tab)
  // into the editor. The main process resolves the window from the sender.
  // extra may carry a tabId (the app's page picker captures a specific,
  // possibly background page) and hideWindow (drop the window for the shot).
  takeScreenshot: (mode, extra) => ipcRenderer.invoke('shot:take', { mode: mode || 'visible', tabId: (extra && extra.tabId) || '', hideWindow: extra ? extra.hideWindow : undefined }),
  listShotTabs: () => ipcRenderer.invoke('shot:tabs'),
  createPrivateWindow: () => ipcRenderer.invoke('win:newPrivateWindow'),
  switchTab: (id) => ipcRenderer.invoke('tabs:switch', id),
  closeTab: (id) => ipcRenderer.invoke('tabs:close', id),
  closeOtherTabs: (id) => ipcRenderer.invoke('tabs:closeOthers', id),
  duplicateTab: (id) => ipcRenderer.invoke('tabs:duplicate', id),
  togglePinTab: (id) => ipcRenderer.invoke('tabs:togglePin', id),
  toggleMuteTab: (id) => ipcRenderer.invoke('tabs:toggleMute', id),
  viewSource: (id) => ipcRenderer.invoke('tabs:viewSource', id),
  reopenClosedTab: () => ipcRenderer.invoke('tabs:reopenClosed'),

  // Split screen. The tab's right-click menu starts it (the chosen tab takes
  // the left half and a picker opens for the right half); the picker's click
  // completes it; Esc/backdrop cancels. The divider view between the panes —
  // which hosts this SAME preload — uses the split:* senders for its drag,
  // swap, 50/50 reset and exit controls.
  splitScreenStart: (id) => ipcRenderer.invoke('tabs:splitStart', id),
  splitScreenWith: (id) => ipcRenderer.invoke('tabs:splitWith', id),
  splitScreenCancel: () => ipcRenderer.invoke('tabs:splitCancel'),
  splitScreenSwap: () => ipcRenderer.invoke('tabs:splitSwap'),
  splitScreenClosePane: (side) => ipcRenderer.invoke('tabs:splitClosePane', side),
  splitDragStart: () => ipcRenderer.send('split:dragStart'),
  // The expanded drag layer reports every pointer move with its content x;
  // main.js turns that into the pane ratio at event rate.
  splitDragMove: (x) => ipcRenderer.send('split:dragMove', x),
  splitDragEnd: () => ipcRenderer.send('split:dragEnd'),
  // Raised by main.js the moment the drag layer has stretched this view
  // over the content area — the divider page switches its strip to
  // cursor-following mode from that instant (before it, clientX would be a
  // coordinate inside the 16px strip and meaningless for placement).
  onSplitExpanded: (cb) => ipcRenderer.on('split:expanded', () => cb()),
  splitReset: () => ipcRenderer.send('split:reset'),
  splitSwap: () => ipcRenderer.send('split:swap'),
  splitExit: () => ipcRenderer.send('split:exit'),
  // orderedIds is the full strip order; movedId names the tab the user
  // actually dragged (null for a group-label drag, which moves the whole
  // block). main.js applies group join/leave rules to the moved tab only —
  // bystander tabs never change membership from someone else's drag.
  reorderTabs: (orderedIds, movedId) => ipcRenderer.send('tabs:reorder', orderedIds, movedId || null),
  // Tab tear-off / cross-window hand-off. While a tab drag is outside its
  // own strip, the overlay reports the cursor's SCREEN position (throttled
  // there) so main.js can point the other window's overlay at an insertion
  // line; the target overlay answers with the exact strip index it computed.
  // On release, main.js resolves the drop: another Daybreak window (the one
  // the tab came from included) takes the tab in — at the hovered position
  // — anywhere else it tears off into a new window at the cursor.
  dragTabHint: (id, x, y) => ipcRenderer.send('tabs:dragHint', { id, x, y }),
  dragTabEnd: () => ipcRenderer.send('tabs:dragEnd'),
  dragDropHintIndex: (index) => ipcRenderer.send('tabs:dropHintIndex', index),
  dropTabOutside: (id, x, y) => ipcRenderer.invoke('tabs:dropOutside', id, x, y),

  // tab groups: membership lives on the tab, the group record on the
  // window. addTabToGroup(tabId, null) creates a fresh group holding that
  // tab; groupId must belong to the tab's own window (main.js validates).
  addTabToGroup: (tabId, groupId) => ipcRenderer.invoke('tabs:groupAdd', tabId, groupId),
  removeTabFromGroup: (tabId) => ipcRenderer.invoke('tabs:groupRemove', tabId),
  // Chrome's group-menu action: spawn a new tab already filed into this
  // group (the group's block un-collapses and the tab becomes active).
  newTabInGroup: (groupId) => ipcRenderer.invoke('tabs:groupNewTab', groupId),
  setGroupProps: (groupId, patch) => ipcRenderer.invoke('tabs:groupProps', groupId, patch),
  ungroupTabGroup: (groupId) => ipcRenderer.invoke('tabs:groupUngroup', groupId),
  closeTabGroup: (groupId) => ipcRenderer.invoke('tabs:groupClose', groupId),

  // Archived tabs ("deep parking"): park a tab the user is done with for
  // now — the renderer closes and only URL + title + favicon + snapshot
  // survive in the main process's store. The Performance page lists parked
  // tabs and restores them into the CURRENT window.
  archiveTab: (id) => ipcRenderer.invoke('tabs:archive', id),
  getArchivedTabs: () => ipcRenderer.invoke('archived:list'),
  restoreArchivedTab: (id) => ipcRenderer.invoke('archived:restore', id),
  removeArchivedTab: (id) => ipcRenderer.invoke('archived:remove', id),
  clearArchivedTabs: () => ipcRenderer.invoke('archived:clear'),

  // Manual Memory Saver from the tab's right-click menu: freeze this tab
  // NOW (skipping the freeze delay) or resume an already-frozen one, and
  // fetch a tab's page thumbnail for the hover card. All three are
  // validated in main.js — the overlay is never trusted to decide what may
  // be frozen.
  memorySaveTab: (id) => ipcRenderer.invoke('tabs:memorySave', id),
  memoryResumeTab: (id) => ipcRenderer.invoke('tabs:memoryResume', id),
  tabPreview: (id) => ipcRenderer.invoke('tabs:preview', id),
  // What the Memory Saver is currently freeing for a parked tab — the
  // hover card's "saving ~N MB" row (frozen: park-time working set minus
  // what the frozen process still holds; discarded: the whole working set
  // the renderer had when it was killed). null when nothing is parked.
  tabMemInfo: (id) => ipcRenderer.invoke('tabs:memInfo', id),

  // navigation
  navigate: (id, url) => ipcRenderer.invoke('nav:go', { id, url }),
  goBack: (id) => ipcRenderer.invoke('nav:back', id),
  goForward: (id) => ipcRenderer.invoke('nav:forward', id),
  reload: (id) => ipcRenderer.invoke('nav:reload', id),

  // window controls
  minimizeWindow: () => ipcRenderer.invoke('win:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('win:maximize'),
  closeWindow: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:isMaximized'),

  // reserve extra overlay height for a floating menu/find-bar (see main.js)
  setOverlayExtra: (px) => ipcRenderer.send('ui:setOverlayExtra', px),

  // relay a wheel event that landed on the overlay's grown strip (outside
  // any open menu) so main.js can feed it to the page under the cursor —
  // the page keeps scrolling while a popup menu is open
  forwardWheel: (p) => ipcRenderer.send('ui:forwardWheel', p),

  // a mousedown landed on the PAGE (relayed via tab-preload.js and
  // main.js) — the overlay's floating menus should close
  onUiClickAway: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('ui:click-away', listener);
    return () => ipcRenderer.removeListener('ui:click-away', listener);
  },

  // manual window drag (fire-and-forget for smooth tracking)
  getWindowPosition: () => ipcRenderer.invoke('win:getPosition'),
  setWindowPosition: (x, y) => ipcRenderer.send('win:setPosition', { x, y }),
  windowDragStart: () => ipcRenderer.send('win:dragStart'),
  windowDragEnd: () => ipcRenderer.send('win:dragEnd'),

  // find in page
  findStart: (id, text, forward) => ipcRenderer.invoke('find:start', { id, text, forward }),
  findNext: (id, text, forward) => ipcRenderer.invoke('find:next', { id, text, forward }),
  findStop: (id) => ipcRenderer.invoke('find:stop', id),

  // zoom
  zoomIn: (id) => ipcRenderer.invoke('zoom:in', id),
  zoomOut: (id) => ipcRenderer.invoke('zoom:out', id),
  zoomReset: (id) => ipcRenderer.invoke('zoom:reset', id),

  // bookmarks
  getBookmarks: () => ipcRenderer.invoke('bookmarks:list'),
  addBookmark: (url, title, favicon) => ipcRenderer.invoke('bookmarks:add', { url, title, favicon }),
  removeBookmark: (id) => ipcRenderer.invoke('bookmarks:remove', id),
  removeBookmarkByUrl: (url) => ipcRenderer.invoke('bookmarks:removeByUrl', url),
  // bookmark chip right-click: rename / re-URL, and drag-to-reorder
  updateBookmark: (id, patch) => ipcRenderer.invoke('bookmarks:update', { id, patch }),
  reorderBookmarks: (orderedIds) => ipcRenderer.send('bookmarks:reorder', orderedIds),
  // Bookmark folders for the bar's folder chips: right-click a folder chip
  // offers rename and delete, both resolved in main.js (a delete there only
  // unfiles the members — it never deletes bookmarks). Shapes match the
  // daybreak:// bridge in tab-preload.js so both UIs behave identically.
  // reorderFolders carries the folder-chip order from the bar's drag commit
  // — folder chips drag-reorder among themselves, same gesture as the chips.
  listFolders: () => ipcRenderer.invoke('folders:list'),
  createFolder: (name) => ipcRenderer.invoke('folders:create', name),
  renameFolder: (id, name) => ipcRenderer.invoke('folders:rename', { id, name }),
  deleteFolder: (id) => ipcRenderer.invoke('folders:delete', id),
  reorderFolders: (orderedIds) => ipcRenderer.send('folders:reorder', orderedIds),

  // The URL bar's right-click menu reads the clipboard through the main
  // process (the same trusted reader the internal pages use) — "Paste and
  // go" and "Paste" both need the text without leaving the sandbox.
  readClipboardText: () => ipcRenderer.invoke('clip:read'),

  // settings (adBlockEnabled lives in here too — see settings:get/set in main.js)
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),

  // downloads — the toolbar button's badge and popover read the same store
  // the Downloads page uses; the folder calls open the main process's
  // native directory picker and return the effective folder.
  getDownloads: () => ipcRenderer.invoke('downloads:list'),
  clearDownloads: () => ipcRenderer.invoke('downloads:clear'),
  openDownload: (id) => ipcRenderer.invoke('downloads:open', id),
  // Open a finished download as a tab of THIS window (file:// in the
  // built-in viewer) instead of handing it to the OS default app.
  openDownloadInDaybreak: (id) => ipcRenderer.invoke('downloads:openInDaybreak', id),
  showDownloadInFolder: (id) => ipcRenderer.invoke('downloads:showInFolder', id),
  // Stop a running download (partials are cleaned up in the main process)
  // and continue an interrupted one from where its bytes stand.
  cancelDownload: (id) => ipcRenderer.invoke('downloads:cancel', id),
  resumeDownload: (id) => ipcRenderer.invoke('downloads:resume', id),
  // Pause keeps every byte (sidecar + partial stay, sockets stop); Resume
  // continues from the exact offset. Cancel deletes — these two never do.
  pauseDownload: (id) => ipcRenderer.invoke('downloads:pause', id),
  // Retry a failed download from scratch (partial deleted, same history
  // row) — the tray's failed-row action next to Resume.
  retryDownload: (id) => ipcRenderer.invoke('downloads:retry', id),
  getDownloadFolder: () => ipcRenderer.invoke('downloads:getFolder'),
  chooseDownloadFolder: () => ipcRenderer.invoke('downloads:chooseFolder'),
  resetDownloadFolder: () => ipcRenderer.invoke('downloads:resetFolder'),
  // Per-site download folders, driven from the site-info popup's Downloads
  // section (Settings → Site settings lists the same rules). The rule is
  // keyed by the site's EXACT host and is OFF by default: choosing a folder
  // turns it on, the toggle parks it, remove clears it.
  getSiteDownloadFolders: () => ipcRenderer.invoke('downloads:getSiteFolders'),
  setSiteDownloadFolder: (origin) => ipcRenderer.invoke('downloads:setSiteFolder', { origin }),
  setSiteDownloadFolderEnabled: (origin, enabled) => ipcRenderer.invoke('downloads:setSiteFolderEnabled', { origin, enabled }),
  removeSiteDownloadFolder: (origin) => ipcRenderer.invoke('downloads:removeSiteFolder', { origin }),

  // ad blocker — the shield button in the URL bar: per-site state (allowed
  // ads? how many requests blocked here?), the per-site allow flip, and
  // links into the Ad blocker page's lists. Global on/off reuses
  // setSettings({ adBlockEnabled }).
  getAdblockState: () => ipcRenderer.invoke('adblock:getState'),
  getAdblockSiteState: (url) => ipcRenderer.invoke('adblock:siteState', { url }),
  setAdblockSiteAllowed: (origin, allowed) => ipcRenderer.invoke('adblock:setSiteAllowed', { origin, allowed }),
  addBlockedSite: (site) => ipcRenderer.invoke('adblock:addBlockSite', site),
  removeBlockedSite: (site) => ipcRenderer.invoke('adblock:removeBlockSite', site),
  removeAllowedSite: (site) => ipcRenderer.invoke('adblock:removeAllowedSite', site),
  resetAdblockStats: () => ipcRenderer.invoke('adblock:resetStats'),

  // main.js announces every store change (bookmarks, downloads, settings,
  // adblock, favicons, clipboard…) on this channel; the overlay's badges
  // subscribe the same way the internal pages do.
  onStoreChanged: (callback) => {
    const listener = (_event, kind) => callback(kind);
    ipcRenderer.on('store:changed', listener);
    return () => ipcRenderer.removeListener('store:changed', listener);
  },

  // push events from main
  onUpdate: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('tabs:update', listener);
    return () => ipcRenderer.removeListener('tabs:update', listener);
  },
  onWinState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('win:state', listener);
    return () => ipcRenderer.removeListener('win:state', listener);
  },
  // Cross-window tab drag: main.js tells THIS window's overlay to show its
  // insertion line while a tab dragged in another window hovers over this
  // window's strip band ({ x } in content coordinates), and to clear it
  // (null) when the drag moves on or ends.
  onDropHint: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('tabs:dropHint', listener);
    return () => ipcRenderer.removeListener('tabs:dropHint', listener);
  },
  onFocusUrlbar: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('focus-urlbar', listener);
    return () => ipcRenderer.removeListener('focus-urlbar', listener);
  },
  onFindOpen: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('find:open', listener);
    return () => ipcRenderer.removeListener('find:open', listener);
  },
  onFindResult: (callback) => {
    const listener = (_event, result) => callback(result);
    ipcRenderer.on('find:result', listener);
    return () => ipcRenderer.removeListener('find:result', listener);
  },
  onBookmarkToggleRequest: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('bookmark:toggle-request', listener);
    return () => ipcRenderer.removeListener('bookmark:toggle-request', listener);
  },

  // save-password bar: main.js pushes a prompt after a login form was
  // submitted on the active tab. The payload carries ONLY the host, the
  // username and the mode (save/update) — the password never crosses IPC
  // to this overlay; the answer is fire-and-forget, validated in main.
  onPwPrompt: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('pw:prompt', listener);
    return () => ipcRenderer.removeListener('pw:prompt', listener);
  },
  respondPasswordPrompt: (action) => ipcRenderer.send('pw:prompt-respond', action),

  // site-permission bubble: main.js pushes a request while the asking tab is
  // active (one at a time; background tabs park theirs). The payload names
  // the site, the favicon, and the human-readable permission list — never a
  // raw callback. Allow / Block are remembered for the site in the main
  // process; dismiss just denies this once.
  onPermPrompt: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('perm:prompt', listener);
    return () => ipcRenderer.removeListener('perm:prompt', listener);
  },
  respondPermissionPrompt: (payload) => ipcRenderer.send('perm:respond', payload),

  // Site-info popup (the button in front of the URL bar): reads the current
  // site's full page-info picture (connection security, cookie count and the
  // effective permission settings, plus the site's forced website theme),
  // writes per-site exceptions, clears the site's cookies + storage, resets
  // its permission exceptions and sets how the WEBSITE renders (dark / light
  // / its own default — separate from the browser theme, applied per site
  // through the tab's own protocol client). Every value is validated and
  // persisted in main.js — this bridge never sees the stores directly. The
  // read names the active tab ({ tabId, url }), so the answer always
  // describes what the tab is showing right now.
  getPermissionSiteState: (payload) => ipcRenderer.invoke('perm:siteState', payload),
  setPermissionSiteRule: (origin, kind, value) => ipcRenderer.invoke('perm:setSiteRule', { origin, kind, value }),
  clearSiteData: (origin) => ipcRenderer.invoke('perm:clearSiteData', { origin }),
  resetPermissionSite: (origin) => ipcRenderer.invoke('perm:resetSite', { origin }),
  setSiteTheme: (origin, mode) => ipcRenderer.invoke('site:setTheme', { origin, mode }),
  // Per-site no-picture mode: the popup's Pictures row flips a site between
  // its normal images ('default') and a picture-less page ('block'). The
  // map lives in site-images.json in the main process.
  setSiteImages: (origin, mode) => ipcRenderer.invoke('site:setImages', { origin, mode }),

  // Offline reading (1.6.0): the site-info popup's "Save page for offline
  // use" action saves the CURRENT tab of this window as one self-contained
  // MHTML file; when that tab is a saved page, the popup's Remove action
  // deletes the copy again. The list/open pair serves the popup's link
  // into the Saved pages manager. Everything is validated and persisted in
  // the main process — this bridge never touches the store or the disk.
  savePageOffline: () => ipcRenderer.invoke('page:saveOffline'),
  getSavedPages: () => ipcRenderer.invoke('page:savedList'),
  openSavedPage: (id) => ipcRenderer.invoke('page:savedOpen', id),
  updateSavedPage: (id) => ipcRenderer.invoke('page:savedUpdate', id),
  removeSavedPage: (id) => ipcRenderer.invoke('page:savedRemove', id),

  // App lock (1.6.0): the main menu's "Lock Daybreak" action (the toolbar
  // overlay is unlocked when the menu is reachable, so locking from here is
  // always legitimate) plus the push that grays the chrome while the lock
  // cover is up.
  lockNow: () => ipcRenderer.invoke('lock:lockNow'),
  lockState: () => ipcRenderer.invoke('lock:state'),
  onLockChanged: (callback) => {
    const listener = (_event, locked) => callback(locked);
    ipcRenderer.on('lock:changed', listener);
    return () => ipcRenderer.removeListener('lock:changed', listener);
  },

  // Private-window theme: the window is the private unit, so the dark-look
  // override (and the way back to the light chrome) is per window.
  togglePrivateTheme: () => ipcRenderer.invoke('win:togglePrivateTheme')
});

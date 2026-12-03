const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // tabs — privacy is a WINDOW property, not a per-tab option: a tab is
  // private when it belongs to a private window. createPrivateWindow is
  // the incognito entry point (menu item / Ctrl+Shift+N) and opens a
  // whole separate window whose tabs are all private by construction.
  // opts: { pinned, background } — background opens the tab without
  // switching to it (bookmark middle-click / Ctrl+click).
  createTab: (url, opts) => ipcRenderer.invoke('tabs:create', url, opts),
  createPrivateWindow: () => ipcRenderer.invoke('win:newPrivateWindow'),
  switchTab: (id) => ipcRenderer.invoke('tabs:switch', id),
  closeTab: (id) => ipcRenderer.invoke('tabs:close', id),
  closeOtherTabs: (id) => ipcRenderer.invoke('tabs:closeOthers', id),
  duplicateTab: (id) => ipcRenderer.invoke('tabs:duplicate', id),
  togglePinTab: (id) => ipcRenderer.invoke('tabs:togglePin', id),
  toggleMuteTab: (id) => ipcRenderer.invoke('tabs:toggleMute', id),
  viewSource: (id) => ipcRenderer.invoke('tabs:viewSource', id),
  reopenClosedTab: () => ipcRenderer.invoke('tabs:reopenClosed'),
  reorderTabs: (orderedIds) => ipcRenderer.send('tabs:reorder', orderedIds),
  // tab tear-off: drag a tab out of the strip and release it below the
  // toolbar — it moves into a new window placed at the cursor's position
  detachTab: (id) => ipcRenderer.invoke('tabs:detach', id),

  // tab groups: membership lives on the tab, the group record on the
  // window. addTabToGroup(tabId, null) creates a fresh group holding that
  // tab; groupId must belong to the tab's own window (main.js validates).
  addTabToGroup: (tabId, groupId) => ipcRenderer.invoke('tabs:groupAdd', tabId, groupId),
  removeTabFromGroup: (tabId) => ipcRenderer.invoke('tabs:groupRemove', tabId),
  setGroupProps: (groupId, patch) => ipcRenderer.invoke('tabs:groupProps', groupId, patch),
  ungroupTabGroup: (groupId) => ipcRenderer.invoke('tabs:groupUngroup', groupId),
  closeTabGroup: (groupId) => ipcRenderer.invoke('tabs:groupClose', groupId),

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
  listFolders: () => ipcRenderer.invoke('folders:list'),
  createFolder: (name) => ipcRenderer.invoke('folders:create', name),
  renameFolder: (id, name) => ipcRenderer.invoke('folders:rename', { id, name }),
  deleteFolder: (id) => ipcRenderer.invoke('folders:delete', id),

  // settings (adBlockEnabled lives in here too — see settings:get/set in main.js)
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),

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

  // Site-info popup (the small button in front of the URL bar): reads the
  // current site's effective permission settings, writes per-site
  // exceptions and resets them. Every value is validated and persisted in
  // main.js (permissions.json) — this bridge never sees the rules directly.
  getPermissionSiteState: (url) => ipcRenderer.invoke('perm:siteState', url),
  setPermissionSiteRule: (origin, kind, value) => ipcRenderer.invoke('perm:setSiteRule', { origin, kind, value }),
  resetPermissionSite: (origin) => ipcRenderer.invoke('perm:resetSite', { origin })
});

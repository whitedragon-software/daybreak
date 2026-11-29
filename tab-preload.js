const { contextBridge, ipcRenderer } = require('electron');

// A bare mousedown relay for the page itself. The toolbar overlay only
// covers the strip at the top of the window, so clicks on the page never
// reach the overlay document — without this relay, an open dropdown menu
// stayed open (and kept its reserved, unclickable strip over the page)
// after the user had clearly clicked somewhere else. Runs in every page
// (web sites and internal pages alike); it exposes nothing, it only sends.
window.addEventListener('mousedown', () => {
  try { ipcRenderer.send('page:click'); } catch (e) { /* must never break a page */ }
}, true);

// ---- login capture (every http/https page) ----
//
// When a form containing a password field is submitted, the typed login is
// relayed to the main process, which decides whether a "Save password?"
// bar is worth showing (identical credentials already stored, blocklisted
// hosts and the "Offer to save passwords" setting are all checked THERE —
// this listener only reports). It runs in web pages, so everything here is
// defensive: nothing it does may ever break or delay the site.
//
// daybreak:// and file:// pages are excluded by protocol, so internal pages
// (which share this preload) are never captured. The password exists in
// this message only — it is never written, logged or exposed anywhere else,
// and the toolbar bar it may produce only ever sees the host and username.
(function () {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

  var lastSent = { user: '', pass: '', at: 0 };

  // Best-effort username: an explicit autocomplete/email field wins, then
  // the nearest non-empty text-like input BEFORE the password field (the
  // classic layout), then anything text-like after it. No match → ''.
  function findUsername(form, pw) {
    var inputs = Array.prototype.slice.call(form.querySelectorAll('input'));
    var explicit = form.querySelector('input[autocomplete="username"], input[type="email"]');
    if (explicit && explicit.value) return explicit.value;
    var idx = inputs.indexOf(pw);
    var i;
    for (i = idx - 1; i >= 0; i--) {
      var t = inputs[i].type;
      if ((t === 'text' || t === 'email' || t === '') && inputs[i].value) return inputs[i].value;
    }
    for (i = idx + 1; i < inputs.length; i++) {
      var t2 = inputs[i].type;
      if ((t2 === 'text' || t2 === 'email' || t2 === '') && inputs[i].value) return inputs[i].value;
    }
    return '';
  }

  function report(root) {
    try {
      if (!root || !root.querySelector) return;
      var pw = root.querySelector('input[type="password"]');
      if (!pw || !pw.value) return;
      var user = findUsername(root, pw);
      // Re-submitting the exact same login within a few seconds (Enter plus
      // a click on the sign-in button both firing, say) must not queue two
      // captures.
      if (user === lastSent.user && pw.value === lastSent.pass && Date.now() - lastSent.at < 4000) return;
      lastSent = { user: user, pass: pw.value, at: Date.now() };
      ipcRenderer.send('pw:capture', { origin: location.origin, username: user, password: pw.value });
    } catch (err) { /* must never break the page */ }
  }

  // Real form submits (the common case), capture-phase so the page's own
  // handlers cannot swallow it.
  document.addEventListener('submit', function (e) {
    try { report(e.target); } catch (err) { /* ignore */ }
  }, true);

  // Sign-in buttons in forms whose submit event is prevented by site
  // script (AJAX logins that call preventDefault first).
  document.addEventListener('click', function (e) {
    try {
      var btn = e.target.closest('input[type="submit"], button[type="submit"], button:not([type])');
      if (!btn) return;
      var form = btn.form || btn.closest('form');
      if (form) report(form);
    } catch (err) { /* ignore */ }
  }, true);

  // Formless SPA logins: pressing Enter inside a password field reports
  // whatever container (form, or nearest block) holds it.
  document.addEventListener('keydown', function (e) {
    try {
      if (e.key !== 'Enter') return;
      var t = e.target;
      if (!t || t.tagName !== 'INPUT' || t.type !== 'password' || !t.value) return;
      var root = t.closest('form') || t.closest('div') || document.body;
      if (root) report(root);
    } catch (err) { /* ignore */ }
  }, true);
})();

// This preload is attached to every tab's WebContentsView, including tabs
// showing arbitrary websites — so the bridge is only exposed when the
// document being loaded is one of our own internal "daybreak://" pages.
// Regular http/https pages never see window.internalAPI.
if (window.location.protocol === 'daybreak:') {
  contextBridge.exposeInMainWorld('internalAPI', {
    getBookmarks: () => ipcRenderer.invoke('bookmarks:list'),
    addBookmark: (url, title) => ipcRenderer.invoke('bookmarks:add', { url, title }),
    updateBookmark: (id, patch) => ipcRenderer.invoke('bookmarks:update', { id, patch }),
    removeBookmark: (id) => ipcRenderer.invoke('bookmarks:remove', id),

    getHistory: () => ipcRenderer.invoke('history:list'),
    removeHistory: (id) => ipcRenderer.invoke('history:remove', id),
    clearHistory: () => ipcRenderer.invoke('history:clear'),

    // Export/import for bookmarks and history (.json). The file path is
    // NEVER passed here from the page — the main process owns the native
    // save/open dialogs; the page only picks the data kind.
    exportData: (kind) => ipcRenderer.invoke('data:export', kind),
    importData: (kind) => ipcRenderer.invoke('data:import', kind),

    // New Tab "Frequently visited" tile preferences (see the tiles IPC
    // section in main.js): hide/restore tiles on the grid, persist a drag
    // order, and open a URL as a tab of the sender's own window — the
    // tiles' middle-click / Ctrl+click behavior, same as the bookmark chips.
    hideTile: (url) => ipcRenderer.invoke('tiles:hide', url),
    restoreTiles: () => ipcRenderer.invoke('tiles:restore'),
    setTileOrder: (urls) => ipcRenderer.invoke('tiles:order', urls),
    openInTab: (url, opts) => ipcRenderer.invoke('tabs:create', url, opts || {}),

    getSettings: () => ipcRenderer.invoke('settings:get'),
    setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),

    getDownloads: () => ipcRenderer.invoke('downloads:list'),
    openDownload: (id) => ipcRenderer.invoke('downloads:open', id),
    showDownloadInFolder: (id) => ipcRenderer.invoke('downloads:showInFolder', id),
    clearDownloads: () => ipcRenderer.invoke('downloads:clear'),

    getMetrics: () => ipcRenderer.invoke('perf:getMetrics'),

    // Saved-logins management for daybreak://passwords. The list payload
    // never contains passwords — reveal/copy return or use one entry's
    // password at a time, by id, inside the main process (copy goes through
    // the clipboard there; the plaintext never round-trips for that).
    getPasswords: () => ipcRenderer.invoke('pw:list'),
    revealPassword: (id) => ipcRenderer.invoke('pw:reveal', id),
    copyPassword: (id) => ipcRenderer.invoke('pw:copy', id),
    addPassword: (payload) => ipcRenderer.invoke('pw:save', payload),
    updatePassword: (id, patch) => ipcRenderer.invoke('pw:update', { id, patch }),
    deletePassword: (id) => ipcRenderer.invoke('pw:delete', id),
    clearPasswords: () => ipcRenderer.invoke('pw:clear'),
    unblockSite: (host) => ipcRenderer.invoke('pw:unblock', host),

    // Error pages (daybreak://error): retry the failed URL, or — only after
    // the user explicitly clicked through the certificate warning — accept
    // the certificate for that host and load again. The main process
    // resolves the tab from the sender; the page itself never learns its
    // tab id, and both sends are validated there before anything happens.
    errorRetry: (url) => ipcRenderer.send('error:retry', url),
    errorAcceptCert: (url) => ipcRenderer.send('error:accept-cert', url)
  });
}

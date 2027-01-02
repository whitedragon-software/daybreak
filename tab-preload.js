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

// ---- tab lifecycle signals (every page) ----
//
// Two tiny pings the main process's tiered tab lifecycle needs. All the
// DOM work (snapshot collection) happens in the MAIN process; this block
// only reports the moments, and everything here is wrapped so it can never
// break or delay a site.
//
//   - visibilitychange: the moment a page goes hidden is when its scroll +
//     form snapshot is taken. This is the Chromium-recommended moment —
//     NOT beforeunload, which pages can block or skip and which never runs
//     when a renderer is killed outright (a freeze or a discard).
//   - the first user input (input/change, capture phase): marks the tab
//     "form-dirty", which makes it untouchable — never throttled, frozen
//     or discarded — until its next real navigation.
document.addEventListener('visibilitychange', function () {
  try { ipcRenderer.send('page:visibility', document.hidden === true); } catch (e) { /* never break the page */ }
}, false);

(function () {
  var dirty = false;
  var mark = function () {
    if (dirty) return;
    dirty = true;
    try { ipcRenderer.send('page:form-dirty'); } catch (e) { /* ignore */ }
    document.removeEventListener('input', mark, true);
    document.removeEventListener('change', mark, true);
  };
  document.addEventListener('input', mark, true);
  document.addEventListener('change', mark, true);
})();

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

  // A field the username may never come from: site search boxes, url /
  // redirect / came-from / otp inputs (the classic hidden helpers that
  // carry the site's own address as their VALUE — grabbing one of those is
  // exactly how "the autofill fills the website url" happened), captchas.
  function junkField(el) {
    var m = (el.name || '') + ' ' + (el.id || '') + ' ' + (el.autocomplete || '') + ' ' + (el.placeholder || '');
    return /search|url|site|redirect|return|came[_-]?from|captcha|otp|one[_-]?time|two[_-]?factor|code/i.test(m);
  }
  function visible(el) {
    return !!(el.offsetParent || el.getClientRects().length);
  }
  // A value that reads as an address is never a username.
  function urlLike(v) {
    return /^https?:\/\//i.test(v) || /^www\./i.test(v);
  }

  // Best-effort username: an explicit autocomplete/email field wins, then
  // the nearest non-empty text-like input BEFORE the password field (the
  // classic layout), then anything text-like after it. Every candidate is
  // checked: visible, not a junk field, not URL-valued. No match → ''.
  function findUsername(form, pw) {
    var inputs = Array.prototype.slice.call(form.querySelectorAll('input'));
    var explicit = form.querySelector('input[autocomplete="username"], input[type="email"]');
    if (explicit && explicit.value && visible(explicit) && !urlLike(explicit.value)) return explicit.value;
    var idx = inputs.indexOf(pw);
    var i;
    for (i = idx - 1; i >= 0; i--) {
      var el = inputs[i];
      var t = el.type;
      if (el === pw || !el.value) continue;
      if (t !== 'text' && t !== 'email') continue;
      if (!visible(el) || junkField(el) || urlLike(el.value)) continue;
      return el.value;
    }
    for (i = idx + 1; i < inputs.length; i++) {
      var el2 = inputs[i];
      var t2 = el2.type;
      if (el2 === pw || !el2.value) continue;
      if (t2 !== 'text' && t2 !== 'email') continue;
      if (!visible(el2) || junkField(el2) || urlLike(el2.value)) continue;
      return el2.value;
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

// ---- login-field suggestions (every http/https page) ----
//
// Focusing or clicking a login field — a username-type input that belongs to
// a form with a password field, or the password field itself — opens a small
// dropdown under the field listing the accounts saved for this site; picking
// one fills both fields at once, the way a desktop browser's password
// manager does. The dropdown is built here, in the preload's isolated world:
// page scripts see the element (they would see any DOM node) but can never
// reach the IPC behind it, and the fill goes through the same native-setter
// + input/change sequence the context-menu fill uses, so framework-managed
// inputs notice it.
//
// Everything is defensive — this runs inside arbitrary websites. Any failure
// just means no dropdown; it must never break or delay the page.
(function () {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

  var box = null;        // the dropdown element while open
  var rows = [];         // [{ id, username, el }]
  var activeIdx = -1;    // keyboard highlight
  var fieldCtx = null;   // { field, isPassword } while open
  var querying = false;  // a pw:suggest round-trip is in flight
  var pickFocusPending = 0; // timestamp: the pick's own focus move, ignore that one focusin

  function visible(el) { return !!(el.offsetParent || el.getClientRects().length); }

  // Fill through the native value setter + input/change events, so sites
  // whose inputs are framework-managed register the change.
  function setVal(el, v) {
    if (!el) return;
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var d = Object.getOwnPropertyDescriptor(proto, 'value');
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // The visible password field that pairs with `el`: the one inside the
  // same form, or — for formless SPA logins — the nearest one by vertical
  // distance, and only while it actually sits next to the field (so an
  // ordinary site search box on a page that also has a login form somewhere
  // else never triggers the dropdown).
  function pwFieldFor(el) {
    var list = Array.prototype.filter.call(
      document.querySelectorAll('input[type="password"]:not([disabled]):not([readonly])'),
      visible
    );
    if (!list.length) return null;
    var scope = el && el.closest && el.closest('form');
    if (scope) {
      for (var i = 0; i < list.length; i++) { if (scope.contains(list[i])) return list[i]; }
      return null; // the field's own form has no password field — not a login form
    }
    var best = null, bestD = Infinity;
    var tr = el.getBoundingClientRect();
    for (var j = 0; j < list.length; j++) {
      var d = Math.abs(list[j].getBoundingClientRect().top - tr.top);
      if (d < bestD) { bestD = d; best = list[j]; }
    }
    return (best && bestD <= 260) ? best : null;
  }

  // Is `el` a field the suggestion dropdown belongs on?
  function loginFieldInfo(el) {
    if (!el || el.tagName !== 'INPUT' || el.disabled || el.readOnly) return null;
    if (!visible(el)) return null;
    if (el.type === 'password') return { field: el, isPassword: true };
    if (el.type === 'text' || el.type === 'email' || el.type === '') {
      if (pwFieldFor(el)) return { field: el, isPassword: false };
    }
    return null;
  }

  // The username field that pairs with a password field: the first visible
  // text-like input before it in the same form, else the first text-like
  // input in the form at all.
  function userFieldFor(pw) {
    var scope = pw.closest('form') || document.body;
    var inputs = Array.prototype.slice.call(scope.querySelectorAll('input'));
    var idx = inputs.indexOf(pw);
    var i, cand = null;
    for (i = idx - 1; i >= 0; i--) {
      var t = inputs[i].type;
      if (inputs[i] === pw) continue;
      if (t === 'text' || t === 'email' || t === '') { if (visible(inputs[i])) return inputs[i]; if (!cand) cand = inputs[i]; }
    }
    if (!cand) {
      for (i = 0; i < inputs.length; i++) {
        if (inputs[i] === pw) continue;
        var t2 = inputs[i].type;
        if (t2 === 'text' || t2 === 'email' || t2 === '') { cand = inputs[i]; break; }
      }
    }
    return cand;
  }

  function closeBox() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    rows = [];
    activeIdx = -1;
    fieldCtx = null;
    document.removeEventListener('mousedown', outsideClose, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('input', onFieldInput, true);
  }

  function outsideClose(e) {
    if (!box) return;
    if (fieldCtx && (e.target === fieldCtx.field)) return; // clicking the field keeps it open
    if (box.contains(e.target)) return;
    closeBox();
  }

  function onFieldInput(e) {
    if (!box || !fieldCtx || e.target !== fieldCtx.field) return;
    // Typing filters the list live (empty text shows everything); when
    // nothing matches, the dropdown goes away.
    var q = String(fieldCtx.field.value || '').toLowerCase();
    var any = false;
    for (var i = 0; i < rows.length; i++) {
      var hit = !q || String(rows[i].username || '').toLowerCase().indexOf(q) !== -1;
      rows[i].el.style.display = hit ? '' : 'none';
      if (hit) any = true;
    }
    if (!any) { closeBox(); return; }
    setActive(-1);
    place();
  }

  function onKey(e) {
    if (!box) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      var vis = rows.filter(function (r) { return r.el.style.display !== 'none'; });
      if (!vis.length) return;
      e.preventDefault();
      var cur = vis.indexOf(rows[activeIdx]);
      var next = e.key === 'ArrowDown' ? (cur + 1) % vis.length : (cur - 1 + vis.length) % vis.length;
      setActive(rows.indexOf(vis[next]));
    } else if (e.key === 'Enter') {
      if (activeIdx >= 0 && rows[activeIdx] && rows[activeIdx].el.style.display !== 'none') {
        e.preventDefault();
        e.stopPropagation();
        choose(rows[activeIdx].id);
      }
    } else if (e.key === 'Escape') {
      if (box) { e.stopPropagation(); closeBox(); }
    }
  }

  function setActive(i) {
    activeIdx = i;
    rows.forEach(function (r, ri) { r.el.style.background = ri === activeIdx ? '#f1f3f4' : ''; });
  }

  function place() {
    if (!box || !fieldCtx) return;
    var r = fieldCtx.field.getBoundingClientRect();
    box.style.left = Math.round(r.left + window.scrollX) + 'px';
    box.style.top = Math.round(r.bottom + window.scrollY + 2) + 'px';
    box.style.minWidth = Math.max(220, Math.round(r.width)) + 'px';
  }

  function choose(id) {
    var ctx = fieldCtx;
    pickFocusPending = Date.now();
    closeBox();
    if (!ctx) return;
    ipcRenderer.invoke('pw:fillById', id).then(function (res) {
      if (!res || !res.ok || typeof res.password !== 'string') return;
      var pw = ctx.isPassword ? ctx.field : pwFieldFor(ctx.field);
      if (!pw) return;
      var uf = userFieldFor(pw);
      // An entry whose stored username is empty (or a URL the main process
      // refused to hand out) leaves the field alone — never written over
      // with an empty string.
      var uname = String(res.username || '');
      if (uf && uname) setVal(uf, uname);
      setVal(pw, res.password);
      pw.focus(); // fires the one focusin pickFocusPending swallows — the
                  // freshly filled password field must not re-offer the list
    }).catch(function () { /* never break the page */ });
  }

  function letterAvatar(username) {
    var av = document.createElement('div');
    av.style.cssText = 'width:22px;height:22px;border-radius:50%;background:#1a73e8;color:#fff;' +
      'font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center;flex-shrink:0;';
    av.textContent = (String(username || '')[0] || '?').toUpperCase();
    return av;
  }

  function rowEl(it, favicon) {
    var r = document.createElement('div');
    r.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 14px;cursor:pointer;white-space:nowrap;';
    // Avatar: the account's custom picture (chosen on the Passwords page)
    // wins, then the SITE'S OWN FAVICON — the page being filled carries it
    // in its <link rel="icon"> tags, so it costs no IPC and no network —
    // and finally the initial letter. A broken image swaps back to the
    // letter rather than showing a broken-image glyph.
    var src = it.icon || favicon || '';
    var av;
    if (src) {
      av = document.createElement('img');
      av.alt = '';
      av.style.cssText = 'width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0;';
      av.referrerPolicy = 'no-referrer';
      av.addEventListener('error', function () {
        if (av.parentNode) av.parentNode.replaceChild(letterAvatar(it.username), av);
      });
      av.src = src;
    } else {
      av = letterAvatar(it.username);
    }
    var label = document.createElement('div');
    label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;';
    label.textContent = it.username || '(no username)';
    r.appendChild(av);
    r.appendChild(label);
    // pointerdown + preventDefault keeps focus in the field (no blur race)
    // while the fill happens.
    r.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      choose(it.id);
    });
    r.addEventListener('mousemove', function () {
      var i = -1;
      for (var j = 0; j < rows.length; j++) { if (rows[j].el === r) { i = j; break; } }
      setActive(i);
    });
    return r;
  }

  // The site's own favicon, straight from the document's icon <link> tags
  // (apple-touch variants first — usually the largest — then the classic
  // ones). Resolved against the document's base URI, so relative hrefs on
  // deep pages (href="icons/favicon.png" under /blog/) still point at the
  // right URL. Empty string when the page declares none; the rows then fall
  // back to the letter avatar.
  function siteFavicon() {
    try {
      var probe = document.querySelector('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]');
      if (!probe || !probe.getAttribute('href')) probe = document.querySelector('link[rel~="icon"]');
      var href = probe && probe.getAttribute('href');
      if (!href) return '';
      return new URL(href, document.baseURI || location.href).href;
    } catch (err) { return ''; }
  }

  function openWith(items, info) {
    closeBox();
    fieldCtx = info;
    box = document.createElement('div');
    box.setAttribute('data-daybreak-autofill', '1');
    box.style.cssText = 'position:absolute;z-index:2147483647;background:#fff;border:1px solid #dadce0;' +
      'border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.22);color:#202124;padding:4px 0;' +
      'font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:340px;overflow:hidden;';
    var fav = siteFavicon();
    rows = items.map(function (it) {
      var r = rowEl(it, fav);
      box.appendChild(r);
      return { id: it.id, username: it.username, el: r };
    });
    var foot = document.createElement('div');
    foot.style.cssText = 'border-top:1px solid #e0e0e0;margin-top:4px;padding:7px 14px;font-size:12px;' +
      'color:#5f6368;cursor:pointer;white-space:nowrap;';
    foot.textContent = 'Manage passwords\u2026';
    foot.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      closeBox();
      ipcRenderer.send('page:drop-link', 'daybreak://passwords');
    });
    box.appendChild(foot);
    document.body.appendChild(box);
    place();
    // Listen on the capture phase so the page cannot swallow these.
    document.addEventListener('mousedown', outsideClose, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('input', onFieldInput, true);
  }

  function maybeOpen(el) {
    var info = loginFieldInfo(el);
    if (!info) return;
    if (box && fieldCtx && fieldCtx.field === info.field) return; // already showing for this field
    if (querying) return;
    querying = true;
    ipcRenderer.invoke('pw:suggest', {}).then(function (res) {
      querying = false;
      if (!res || !res.items || !res.items.length) return;
      // The focus may have moved on while the round-trip ran.
      var now = loginFieldInfo(document.activeElement);
      if (!now || now.field !== el) return;
      openWith(res.items, now);
    }).catch(function () { querying = false; });
  }

  document.addEventListener('focusin', function (e) {
    try {
      // The pick itself moves focus to the filled password field; that one
      // focusin must not instantly re-offer the same list. A real refocus
      // (or click, which goes through the mousedown path) still opens.
      if (pickFocusPending && Date.now() - pickFocusPending < 400) { pickFocusPending = 0; return; }
      maybeOpen(e.target);
    } catch (err) { /* never break the page */ }
  });
  // A click into an already-focused field (no new focusin) re-offers the list.
  document.addEventListener('mousedown', function (e) {
    try { maybeOpen(e.target); } catch (err) { /* ignore */ }
  }, true);
  // Scrolling or resizing moves the field away from the dropdown — close
  // rather than track, like the desktop browsers do for their own popups.
  document.addEventListener('scroll', function () { if (box) closeBox(); }, true);
  window.addEventListener('resize', function () { if (box) closeBox(); });
  window.addEventListener('pagehide', function () { closeBox(); });
})();

// ---- drag a link out to open it in a new tab ----
//
// Dragging a link (or an image) and releasing it now opens it as a NEW tab
// of this window: dropped onto the page it used to either navigate the
// current tab away or do nothing, and dropped outside the window it used to
// vanish. The relay only REPORTS the URL — main.js resolves the sender's
// window and validates before anything opens.
//
// What is deliberately left alone:
//   - the app's own reorder drags (New Tab tiles, bookmarks page rows) mark
//     themselves with a data type / attribute and are skipped entirely;
//   - drops into editable fields still insert the URL text there;
//   - drop targets the page itself accepted (a dragover that was
//     preventDefault()-ed) belong to the page — its drop handler runs;
//   - a drag that never really moved is treated as a click, not a gesture.
(function () {
  var tracked = null; // { url, x, y, moved, handled } while a link/image drag is live
  var acceptedByPage = false; // the page preventDefault()-ed the last dragover

  function usable(url) {
    return !!url && (/^https?:/i.test(url) || /^daybreak:/i.test(url));
  }

  document.addEventListener('dragstart', function (e) {
    try {
      var t = e.target;
      if (t && t.closest && t.closest('[data-daybreak-nodrag]')) { tracked = null; return; }
      // Bubble phase, so the app pages' own dragstart handlers have already
      // run and their marker is visible in the drag store.
      var types = e.dataTransfer && e.dataTransfer.types ? e.dataTransfer.types : [];
      for (var i = 0; i < types.length; i++) {
        if (String(types[i]).indexOf('daybreak-reorder') !== -1) { tracked = null; return; }
      }
      var url = '';
      if (t && t.closest) {
        var a = t.closest('a[href]');
        if (a && a.href) url = a.href;
        else if (t.tagName === 'IMG' && t.src) url = t.src;
      }
      if (!usable(url)) { tracked = null; return; }
      tracked = { url: url, x: e.screenX, y: e.screenY, moved: false, handled: false };
      acceptedByPage = false;
    } catch (err) { tracked = null; }
  }, false);

  document.addEventListener('dragover', function (e) {
    if (!tracked) return;
    try {
      if (Math.abs(e.screenX - tracked.x) > 8 || Math.abs(e.screenY - tracked.y) > 8) tracked.moved = true;
      acceptedByPage = !!e.defaultPrevented;
    } catch (err) { /* ignore */ }
  }, false);

  document.addEventListener('drop', function (e) {
    if (!tracked || tracked.handled) return;
    try {
      var t = e.target;
      if (t && t.closest && t.closest('input, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) { tracked = null; return; }
      if (acceptedByPage || e.defaultPrevented) { tracked = null; return; }
      if (!tracked.moved) { tracked = null; return; }
      e.preventDefault();
      tracked.handled = true;
      ipcRenderer.send('page:drop-link', tracked.url);
    } catch (err) { tracked = null; }
  }, false);

  document.addEventListener('dragend', function (e) {
    if (!tracked) return;
    var drag = tracked;
    tracked = null;
    try {
      if (drag.handled) return;
      // dropEffect 'none' means the drop was cancelled (Escape) or landed
      // outside any drop target — including outside the window. That is
      // exactly the "dragged it out" gesture: open the link in a new tab.
      var cancelled = !e.dataTransfer || e.dataTransfer.dropEffect === 'none';
      if (cancelled && drag.moved) ipcRenderer.send('page:drop-link', drag.url);
    } catch (err) { /* never break the page */ }
  }, false);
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
    // Manual order for bookmarks — the bookmarks page's drag-reorder and its
    // Sort A→Z action send either a bare id array (top level) or a scoped
    // { ids, folderId } payload here; main.js validates both shapes.
    reorderBookmarks: (payload) => ipcRenderer.send('bookmarks:reorder', payload),

    // Bookmark folders: one flat level of named groups. Members are
    // bookmarks whose folderId points at a folder; deleting a folder moves
    // its members back to the top level (never deletes them). reorderFolders
    // carries the folder order from a drag commit (the manager page and the
    // bar's folder chips share the same gesture contract).
    listFolders: () => ipcRenderer.invoke('folders:list'),
    createFolder: (name) => ipcRenderer.invoke('folders:create', name),
    renameFolder: (id, name) => ipcRenderer.invoke('folders:rename', { id, name }),
    deleteFolder: (id) => ipcRenderer.invoke('folders:delete', id),
    reorderFolders: (orderedIds) => ipcRenderer.send('folders:reorder', orderedIds),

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
    // getFrequentTiles is the frequency view itself: main.js ranks sites by
    // visit counts from history (bookmarks anywhere — folders included —
    // boost their site) and returns the capped, hidden-filtered grid list.
    getFrequentTiles: () => ipcRenderer.invoke('tiles:frequent'),
    hideTile: (url) => ipcRenderer.invoke('tiles:hide', url),
    restoreTiles: () => ipcRenderer.invoke('tiles:restore'),
    setTileOrder: (urls) => ipcRenderer.invoke('tiles:order', urls),
    openInTab: (url, opts) => ipcRenderer.invoke('tabs:create', url, opts || {}),

    getSettings: () => ipcRenderer.invoke('settings:get'),
    setSettings: (partial) => ipcRenderer.invoke('settings:set', partial),

    // Environment readout for the page shell: internal pages run dark by
    // default inside a private window (unless the user toggled that window
    // to the light look), and normal windows follow the global theme.
    getEnv: () => ipcRenderer.invoke('internal:env'),

    getDownloads: () => ipcRenderer.invoke('downloads:list'),
    openDownload: (id) => ipcRenderer.invoke('downloads:open', id),
    // Open a finished download as a tab of the sender's window (file:// in
    // the built-in viewer) instead of handing it to the OS default app.
    openDownloadInDaybreak: (id) => ipcRenderer.invoke('downloads:openInDaybreak', id),
    showDownloadInFolder: (id) => ipcRenderer.invoke('downloads:showInFolder', id),
    clearDownloads: () => ipcRenderer.invoke('downloads:clear'),
    // Stop a running download (the main process cleans up the partial bytes
    // and its sidecar) and continue an interrupted one from where its bytes
    // stand — the Download settings section on the same page tunes how.
    cancelDownload: (id) => ipcRenderer.invoke('downloads:cancel', id),
    resumeDownload: (id) => ipcRenderer.invoke('downloads:resume', id),
    // Pause keeps every byte (sidecar + partial stay, sockets stop); Resume
    // continues from the exact offset. Cancel deletes — these two never do.
    pauseDownload: (id) => ipcRenderer.invoke('downloads:pause', id),
    // Retry a failed download from scratch: the partial bytes are deleted
    // and the URL is re-requested fresh, attached to the SAME history row.
    retryDownload: (id) => ipcRenderer.invoke('downloads:retry', id),
    // Enterprise integrity: verify a completed download against a published
    // digest ("sha-256=…", "md5: …" or a bare hash — the algorithm is
    // recognized automatically). The verdict lands on the entry as
    // entry.checksum and the row renders it.
    verifyDownload: (id, digest) => ipcRenderer.invoke('downloads:verify', id, digest),
    // The download folder (Settings → Downloads → Location). choose opens
    // the native directory picker in the main process; the page only ever
    // sees the folder path for display.
    getDownloadFolder: () => ipcRenderer.invoke('downloads:getFolder'),
    chooseDownloadFolder: () => ipcRenderer.invoke('downloads:chooseFolder'),
    resetDownloadFolder: () => ipcRenderer.invoke('downloads:resetFolder'),
    // Per-site download folders (Settings → Site settings, and the site-info
    // popup's Downloads section): one site gets its own directory for
    // everything downloaded from its exact host. set opens the same native
    // picker (and turns the rule ON); toggle parks the rule without losing
    // the folder; remove clears it so the site falls back to the normal
    // Location.
    getSiteDownloadFolders: () => ipcRenderer.invoke('downloads:getSiteFolders'),
    setSiteDownloadFolder: (origin) => ipcRenderer.invoke('downloads:setSiteFolder', { origin }),
    setSiteDownloadFolderEnabled: (origin, enabled) => ipcRenderer.invoke('downloads:setSiteFolderEnabled', { origin, enabled }),
    removeSiteDownloadFolder: (origin) => ipcRenderer.invoke('downloads:removeSiteFolder', { origin }),

    // Ad blocker page (daybreak://adblock): master switch rides setSettings,
    // the per-site allow/block lists and the statistics live here.
    getAdblockState: () => ipcRenderer.invoke('adblock:getState'),
    allowSiteAds: (site) => ipcRenderer.invoke('adblock:setSiteAllowed', { origin: site, allowed: true }),
    addBlockedSite: (site) => ipcRenderer.invoke('adblock:addBlockSite', site),
    removeBlockedSite: (site) => ipcRenderer.invoke('adblock:removeBlockSite', site),
    removeAllowedSite: (site) => ipcRenderer.invoke('adblock:removeAllowedSite', site),
    resetAdblockStats: () => ipcRenderer.invoke('adblock:resetStats'),

    // Clipboard history app (daybreak://clipboard). The store lives in the
    // main process (it watches the system clipboard there); the page reads
    // it, puts an entry back on the clipboard, and removes single entries or
    // everything. Copying a password from the Passwords page is suppressed
    // in the main process, so the store never records one.
    getClipboard: () => ipcRenderer.invoke('clipboard:list'),
    copyClipboardItem: (id) => ipcRenderer.invoke('clipboard:copy', id),
    removeClipboardItem: (id) => ipcRenderer.invoke('clipboard:remove', id),
    clearClipboard: () => ipcRenderer.invoke('clipboard:clear'),
    // The export/import pair: a native save / open dialog in the main
    // process, then the file is written or parsed THERE (the renderer never
    // touches a path). Export returns {ok, path, count}; import returns
    // {ok, imported, skipped, total} — the page reports both counts.
    exportClipboard: () => ipcRenderer.invoke('clipboard:export'),
    importClipboard: () => ipcRenderer.invoke('clipboard:import'),

    // Time app reminders (daybreak://time). The list lives in the main
    // process so a due reminder fires a system notification even when no
    // Time page is open; the page edits it through these calls.
    reminderList: () => ipcRenderer.invoke('time:reminders:list'),
    reminderAdd: (payload) => ipcRenderer.invoke('time:reminders:add', payload),
    reminderUpdate: (id, patch) => ipcRenderer.invoke('time:reminders:update', id, patch),
    reminderDelete: (id) => ipcRenderer.invoke('time:reminders:delete', id),

    // Notes app (daybreak://notes). list returns metadata only (titles and
    // timestamps — the doc list never waits on every document's body);
    // get/save/delete operate on one document. save with no id creates;
    // content is the editor's own HTML.
    getNotes: () => ipcRenderer.invoke('notes:list'),
    getNote: (id) => ipcRenderer.invoke('notes:get', id),
    saveNote: (payload) => ipcRenderer.invoke('notes:save', payload),
    deleteNote: (id) => ipcRenderer.invoke('notes:delete', id),

    // Calendar app (daybreak://calendar). list returns calendars + events;
    // saveEvent upserts one event (no id creates); deleteEvent removes one;
    // saveCalendars rewrites the calendar list (names/colors only — event
    // data lives on events, never here).
    getCalendar: () => ipcRenderer.invoke('calendar:list'),
    saveCalendarEvent: (payload) => ipcRenderer.invoke('calendar:saveEvent', payload),
    deleteCalendarEvent: (id) => ipcRenderer.invoke('calendar:deleteEvent', id),
    saveCalendars: (list) => ipcRenderer.invoke('calendar:saveCalendars', list),

    // New Tab weather widget. All three run their network in the main
    // process (cached there): current = forecast for coordinates
    // (unit 'c' | 'f'), geocode = place search for the location picker,
    // locate = the automatic first location from IP geolocation.
    weatherCurrent: (lat, lon, unit) => ipcRenderer.invoke('weather:current', lat, lon, unit),
    weatherGeocode: (query) => ipcRenderer.invoke('weather:geocode', query),
    weatherLocate: () => ipcRenderer.invoke('weather:locate'),

    // "Paste as plain text" in the Notes app's right-click menu: the sync
    // legacy path cannot promise plain text, so the menu asks the main
    // process for the clipboard's text directly. internalAPI exists only
    // on daybreak:// pages (web content never sees this bridge).
    readClipboardText: () => ipcRenderer.invoke('clip:read'),
    // The Notes app's right-click "Paste": both flavors (text + HTML) read
    // in the main process, so pasting works even when the document lost
    // focus to the menu — the renderer's own paste command cannot be
    // trusted in that state.
    readClipboardAll: () => ipcRenderer.invoke('clip:readAll'),

    getMetrics: () => ipcRenderer.invoke('perf:getMetrics'),

    // Archived tabs ("deep parking") for the Performance page's list: park
    // is a tab-strip action (right-click → Archive tab, overlay bridge),
    // the page owns the list, the restore and the clearing. restoreArchived
    // opens the parked URL as a tab of the sender's OWN window and replays
    // the parked scroll+form snapshot once it finishes loading.
    getArchivedTabs: () => ipcRenderer.invoke('archived:list'),
    restoreArchivedTab: (id) => ipcRenderer.invoke('archived:restore', id),
    removeArchivedTab: (id) => ipcRenderer.invoke('archived:remove', id),
    clearArchivedTabs: () => ipcRenderer.invoke('archived:clear'),

    // Saved-logins management for daybreak://passwords. The list payload
    // never contains passwords — reveal/copy return or use one entry's
    // password at a time, by id, inside the main process (copy goes through
    // the clipboard there; the plaintext never round-trips for that).
    getPasswords: () => ipcRenderer.invoke('pw:list'),
    reorderPasswords: (orderedIds) => ipcRenderer.invoke('pw:reorder', orderedIds),
    revealPassword: (id) => ipcRenderer.invoke('pw:reveal', id),
    copyPassword: (id) => ipcRenderer.invoke('pw:copy', id),
    addPassword: (payload) => ipcRenderer.invoke('pw:save', payload),
    updatePassword: (id, patch) => ipcRenderer.invoke('pw:update', { id, patch }),
    deletePassword: (id) => ipcRenderer.invoke('pw:delete', id),
    clearPasswords: () => ipcRenderer.invoke('pw:clear'),
    unblockSite: (host) => ipcRenderer.invoke('pw:unblock', host),
    // Per-login pictures: upload runs the native file dialog inside the
    // main process (the page never touches a file path) and stores a
    // downscaled data URL on the entry; remove clears it again. Both are
    // used by the Passwords page's edit dialog.
    uploadPasswordIcon: (id) => ipcRenderer.invoke('pw:uploadIcon', id),
    removePasswordIcon: (id) => ipcRenderer.invoke('pw:removeIcon', id),

    // The decrypted note text and the current 2FA code, on the same
    // one-at-a-time contract as revealPassword: the caller names one entry
    // and gets that one secret. The 2FA SEED itself never leaves the main
    // process — the page only ever receives the code for the current
    // 30-second window plus the seconds left in it.
    revealNotes: (id) => ipcRenderer.invoke('pw:notes', id),
    totpCode: (id) => ipcRenderer.invoke('pw:totp', id),
    // Crypto-grade password generator (options: length 8-64, upper,
    // digits, symbols). Nothing is stored — the caller saves the result
    // into an entry through the normal add/update path.
    generatePassword: (opts) => ipcRenderer.invoke('pw:generate', opts),
    // Soft deletion: trashing hides an entry everywhere (autofill, the
    // fill menus, capture) without destroying it; restore brings it back
    // exactly as it was; emptyTrash applies the irreversible delete in
    // bulk to everything currently in the trash.
    trashPassword: (id) => ipcRenderer.invoke('pw:trash', id),
    restorePassword: (id) => ipcRenderer.invoke('pw:restore', id),
    emptyTrash: () => ipcRenderer.invoke('pw:emptyTrash'),

    // Vault folders (one flat level of named groups over logins and notes
    // alike). The folder LIST rides inside the pw:list payload (so the
    // rail, the editor dropdown and the auto-sync all read one snapshot);
    // these three manage it. Deleting a folder only unfles its members —
    // nothing an entry holds is ever destroyed. Moves are pw:update
    // patches with a folderId (null = top level).
    createPasswordFolder: (name) => ipcRenderer.invoke('pw:folderCreate', name),
    renamePasswordFolder: (id, name) => ipcRenderer.invoke('pw:folderRename', { id, name }),
    deletePasswordFolder: (id) => ipcRenderer.invoke('pw:folderDelete', id),

    // Site permissions (Settings → Site settings): read the defaults and
    // every site exception, set a per-kind default (ask/allow/block), add
    // or remove a per-site rule. The on-page prompt bubble answers through
    // the toolbar overlay's own bridge instead.
    getPermissionRules: () => ipcRenderer.invoke('perm:getRules'),
    setPermissionDefault: (kind, value) => ipcRenderer.invoke('perm:setDefault', { kind, value }),
    setPermissionSiteRule: (origin, kind, value) => ipcRenderer.invoke('perm:setSiteRule', { origin, kind, value }),
    removePermissionSiteRule: (origin, kind) => ipcRenderer.invoke('perm:removeSiteRule', { origin, kind }),
    // The other two per-site stores the Site settings page manages: the
    // forced website theme and the no-picture mode. Writing 'default'
    // removes the rule (main.js deletes the key), so the page never needs a
    // separate remove call.
    setSiteTheme: (origin, mode) => ipcRenderer.invoke('site:setTheme', { origin, mode }),
    setSiteImages: (origin, mode) => ipcRenderer.invoke('site:setImages', { origin, mode }),

    // The PDF viewer (daybreak://pdf): fetch the document's bytes through
    // the main process (net.fetch for the web, the filesystem for file://),
    // and hand the document URL to the tab's downloadURL for the Download
    // button — which lands it in the regular download queue.
    pdfFetchSource: (url) => ipcRenderer.invoke('pdf:fetchSource', { url }),
    pdfDownload: (url) => ipcRenderer.invoke('pdf:download', { url }),

    // The reader's pen set: strokes persist per document (pdf-annotations.json
    // in the profile) — the page loads its document's map on boot and saves
    // debounced after every change.
    pdfAnnLoad: (key) => ipcRenderer.invoke('pdf:annLoad', { key }),
    pdfAnnSave: (key, pages) => ipcRenderer.invoke('pdf:annSave', { key, pages }),

    // The Screenshot app (daybreak://screenshot): capture, edit and keep
    // screenshots. shotCapture names the capture mode ('visible' | 'full' |
    // 'window' | 'screen'); extra carries the page picker's explicit tab id
    // (capture THAT page even though it sits in the background) and the
    // hide-while-capturing option. Gallery images are <img> URLs on the gated
    // daybreak://shotimg route, not IPC.
    shotCapture: (mode, extra) => ipcRenderer.invoke('shot:take', { mode: mode || 'visible', tabId: (extra && extra.tabId) || '', hideWindow: extra ? extra.hideWindow : undefined }),
    shotTabs: () => ipcRenderer.invoke('shot:tabs'),
    shotPending: (id) => ipcRenderer.invoke('shot:pending', { id }),
    shotSave: (payload) => ipcRenderer.invoke('shot:save', payload),
    shotCopy: (png) => ipcRenderer.invoke('shot:copy', { png }),
    shotList: () => ipcRenderer.invoke('shot:list'),
    shotRename: (id, title) => ipcRenderer.invoke('shot:rename', { id, title }),
    shotDelete: (id) => ipcRenderer.invoke('shot:delete', { id }),
    shotDiscard: (id) => ipcRenderer.invoke('shot:discard', { id }),
    shotOpen: (id) => ipcRenderer.invoke('shot:open', { id }),
    shotReveal: (id) => ipcRenderer.invoke('shot:reveal', { id }),

    // Error pages (daybreak://error): retry the failed URL, or — only after
    // the user explicitly clicked through the certificate warning — accept
    // the certificate for that host and load again. The main process
    // resolves the tab from the sender; the page itself never learns its
    // tab id, and both sends are validated there before anything happens.
    errorRetry: (url) => ipcRenderer.send('error:retry', url),
    errorAcceptCert: (url) => ipcRenderer.send('error:accept-cert', url),

    // The shared page store (see main.js): daybreak:// pages are separate
    // origins — each owns an isolated localStorage and the storage event
    // never crosses between them — so the state two internal pages both
    // need (the Tasks list, the clock style, the weather places, the
    // world-clock zones) lives in the main process. These two mirror
    // localStorage's get/set contract, and the push below arrives with the
    // new VALUE attached so a page re-renders without re-reading. Regular
    // websites never see this bridge, so they can neither read a key nor
    // subscribe to its changes.
    sharedStoreGet: (key) => ipcRenderer.invoke('sharedstore:get', key),
    sharedStoreSet: (key, value) => ipcRenderer.invoke('sharedstore:set', key, value),
    onSharedStore: (callback) => {
      const listener = (_event, payload) => {
        try { callback(payload); } catch (err) { /* a broken page must not kill the push */ }
      };
      ipcRenderer.on('dbstore:changed', listener);
      return () => ipcRenderer.removeListener('dbstore:changed', listener);
    },

    // Store-change push from main.js: every persistence funnel announces
    // the changed data kind ('bookmarks', 'passwords', 'history',
    // 'downloads', 'settings', 'savedpages'), and the internal pages
    // re-fetch and re-render themselves in place — no manual reload after a
    // change made somewhere else. Regular websites never get this bridge,
    // so they can neither subscribe nor be affected by the message.
    onStoreChanged: (callback) => {
      const listener = (_event, kind) => {
        try { callback(kind); } catch (err) { /* a broken page must not kill the push */ }
      };
      ipcRenderer.on('store:changed', listener);
      return () => ipcRenderer.removeListener('store:changed', listener);
    },

    // ---- app lock + vault lock (1.6.0, internal pages only) ----
    // lockState is read by the Settings page's Lock section and by the
    // lock cover itself; lockUnlock is the cover's one call, and
    // lockSetPassword / lockLockNow serve the Settings page (main.js
    // validates the sender side of every one of these and refuses
    // destructive calls while the browser is locked).
    lockState: () => ipcRenderer.invoke('lock:state'),
    lockSetPassword: (current, next) => ipcRenderer.invoke('lock:setPassword', current, next),
    lockRemovePassword: (current) => ipcRenderer.invoke('lock:removePassword', current),
    lockUnlock: (pw) => ipcRenderer.invoke('lock:unlock', pw),
    lockNow: () => ipcRenderer.invoke('lock:lockNow'),
    // The cover's exit cue (1.6.0): main.js broadcasts lock:bye to every
    // window's cover right after a correct unlock, and each lock page plays
    // its fade-out with it — the views themselves come off one beat later
    // (see unlockBrowser), so the reveal reads as one motion.
    onLockBye: (callback) => {
      const listener = () => {
        try { callback(); } catch (err) { /* a broken page must not kill the push */ }
      };
      ipcRenderer.on('lock:bye', listener);
      return () => ipcRenderer.removeListener('lock:bye', listener);
    },
    // The Passwords page's vault gate: state read at boot, unlock by
    // password, and the sidebar's "Lock now" — all answered by main.js,
    // which also refuses reveal/copy/TOTP while the vault is sealed.
    vaultState: () => ipcRenderer.invoke('lock:state'),
    vaultUnlock: (pw) => ipcRenderer.invoke('pw:vaultUnlock', pw),
    vaultLock: () => ipcRenderer.invoke('pw:vaultLock'),

    // ---- currency (1.6.0, the app + the New Tab widget) ----
    // One call returns the shared USD rates table — main.js owns the
    // network, the 30-minute cache and the offline fallback, so the page
    // never polls. force=true (the app's Refresh button) skips the cache.
    currencyRates: (force) => ipcRenderer.invoke('currency:rates', force === true),

    // ---- translate (1.6.0, the app + the right-click flow + the widget) ----
    // The engine lives in main.js and speaks to the provider the Settings
    // card picked (the built-ins — Google, MyMemory, LibreTranslate, DeepL —
    // or one of the user's own), falling back to the persisted history cache
    // offline; the page asks one IPC and renders the answer. prefs
    // read/write the Settings card's values (the automatic target language
    // among them — the same one the right-click flow and the widget use);
    // providers:test runs one live request through an unsaved provider
    // definition (the form's Test button); history is the offline tier's
    // window: list, remove one, clear all.
    translateText: (text, from, to) => ipcRenderer.invoke('translate:text', { text, from, to }),
    translatePrefs: () => ipcRenderer.invoke('translate:prefs'),
    translateSetPrefs: (patch) => ipcRenderer.invoke('translate:prefs:set', patch),
    translateProvidersTest: (raw) => ipcRenderer.invoke('translate:providers:test', raw),
    translateHistory: () => ipcRenderer.invoke('translate:history'),
    translateHistoryRemove: (id) => ipcRenderer.invoke('translate:history:remove', id),
    translateHistoryClear: () => ipcRenderer.invoke('translate:history:clear'),

    // ---- saved pages (1.6.0, offline reading) ----
    // The manager page lists what is on disk; save runs on the CURRENT tab
    // of the asking window (used by the site-info popup through the overlay
    // bridge, so the sender resolves to that tab), open loads a saved copy
    // as a new tab, update re-fetches the source URL into a fresh copy
    // (main process, offscreen), remove deletes the file and the entry.
    getSavedPages: () => ipcRenderer.invoke('page:savedList'),
    savePageOffline: () => ipcRenderer.invoke('page:saveOffline'),
    openSavedPage: (id) => ipcRenderer.invoke('page:savedOpen', id),
    updateSavedPage: (id) => ipcRenderer.invoke('page:savedUpdate', id),
    removeSavedPage: (id) => ipcRenderer.invoke('page:savedRemove', id)
  });
}

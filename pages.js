// Generates the internal "daybreak://" pages. Plain strings, no build step —
// each page is a full HTML document with inline CSS/JS, talking to main
// process only through window.internalAPI (see tab-preload.js).
//
// SECURITY NOTE: every page-controlled string (titles, URLs, favicons,
// download filenames all come from web content) MUST go through escapeHtml
// before it touches an HTML string. These pages run with the privileged
// internalAPI bridge (they could wipe history, change settings), so markup
// injected through e.g. a page title would be a real vulnerability, not a
// cosmetic bug.

const pkg = require('./package.json');

// Developer identity shown on the About page. The Organization row follows
// package.json's `organization` field (the company of record — the same
// name the exe's Company metadata and the installer publisher carry);
// the Developer row stays the person who wrote the app, because package
// json's `author` field is consumed by electron-builder as the LEGAL
// COMPANY name (it becomes the exe's CompanyName), so it can no longer
// double as the developer credit without the two drifting apart. These
// constants are the source of truth for the Developer row; aboutPage()
// reads `organization` first and only falls back here when the field is
// missing, so the package metadata and the rendered credits cannot drift
// apart. The source-code entry deliberately displays as "Daybreak" (the
// tooltip and the href carry the real repository URL).
const DEVELOPER = { name: 'WhiteDragon303', url: 'https://github.com/whitedragon303' };
const ORGANIZATION = { name: 'WhiteDragon Software', url: 'https://github.com/whitedragon-software' };
const SOURCE_CODE = { name: 'Daybreak', url: 'https://github.com/whitedragon-software/daybreak' };

// Normalizes a package.json author-style field: npm allows it to be either
// a plain string ("Name") or an object ({ name, url }). `fallback` supplies
// whatever the field itself does not carry (it may be omitted entirely).
function credit(meta, fallback) {
  const fb = fallback || {};
  const m = (meta && typeof meta === 'object') ? meta : (meta ? { name: String(meta) } : {});
  return {
    name: m.name || fb.name,
    url: m.url || fb.url || ''
  };
}

const BASE_STYLE = `
  :root {
    --bg: #ffffff;
    --panel: #f8f9fa;
    --text: #202124;
    --text-dim: #5f6368;
    --border: #dadce0;
    --accent: #1a73e8;
    --hover: #f1f3f4;
    --danger: #d93025;
  }
  body.dark {
    --bg: #202124;
    --panel: #292a2d;
    --text: #e8eaed;
    --text-dim: #9aa0a6;
    --border: #3c4043;
    --accent: #8ab4f8;
    --hover: #3c4043;
    --danger: #f28b82;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    background: var(--bg);
    color: var(--text);
    transition: background .15s ease, color .15s ease;
  }
  .wrap { max-width: 720px; margin: 0 auto; padding: 32px 24px; }
  h1 { font-size: 19px; font-weight: 600; margin: 0 0 20px; letter-spacing: -.01em; }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
  }
  .row:hover { background: var(--hover); }
  .row .main { min-width: 0; flex: 1; }
  .row .title { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .url { font-size: 11px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .meta { font-size: 11px; color: var(--text-dim); flex-shrink: 0; }
  .row a.title-link { color: var(--text); text-decoration: none; }
  .row a.title-link:hover { text-decoration: underline; }
  button.icon-btn {
    border: none; background: transparent; color: var(--text-dim); cursor: pointer;
    font-size: 12px; padding: 4px 10px; border-radius: 4px; flex-shrink: 0;
  }
  button.icon-btn:hover { background: var(--border); color: var(--text); }
  .empty { color: var(--text-dim); font-size: 13px; padding: 24px 20px; text-align: center; }
  .toolbar { display: flex; gap: 8px; margin-bottom: 16px; }
  input[type="text"], input[type="search"] {
    flex: 1; padding: 8px 12px; border: 1px solid var(--border); border-radius: 6px;
    font-size: 13px; outline: none; color: var(--text); background: var(--bg);
  }
  input[type="text"]:focus, input[type="search"]:focus { border-color: var(--accent); }
  select {
    padding: 6px; border: 1px solid var(--border); border-radius: 6px;
    background: var(--bg); color: var(--text); font-size: 13px;
  }
  button.action {
    padding: 8px 16px; border: none; border-radius: 6px; background: var(--accent);
    color: #fff; font-size: 13px; cursor: pointer;
  }
  button.action:hover { filter: brightness(0.92); }
  button.action.danger { background: var(--danger); }
  .progress-track { height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; margin-top: 4px; width: 160px; }
  .progress-fill { height: 100%; background: var(--accent); }
  .apps-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
  .app-card {
    display: block; text-decoration: none; color: var(--text);
    background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
    padding: 18px; transition: border-color .12s ease, transform .12s ease;
  }
  .app-card:hover { border-color: var(--accent); transform: translateY(-1px); }
  .app-card-mark {
    width: 30px; height: 30px; border-radius: 8px; background: var(--accent);
    margin-bottom: 12px; display: flex; align-items: center; justify-content: center;
    font-size: 13px; font-weight: 600; color: #fff;
  }
  .app-card-name { font-size: 13px; font-weight: 600; margin-bottom: 4px; }
  .app-card-desc { font-size: 11px; color: var(--text-dim); line-height: 1.5; }
  button.secondary {
    padding: 8px 16px; border: 1px solid var(--border); border-radius: 6px;
    background: transparent; color: var(--text); font-size: 13px; cursor: pointer;
  }
  button.secondary:hover { background: var(--hover); }
  .ctx-menu {
    position: fixed; z-index: 60; min-width: 190px; padding: 4px 0;
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
    box-shadow: 0 6px 24px rgba(0,0,0,.16);
  }
  .ctx-item { padding: 7px 14px; font-size: 12.5px; color: var(--text); cursor: pointer; white-space: nowrap; }
  .ctx-item:hover { background: var(--hover); }
  #toast {
    position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%) translateY(8px);
    max-width: 80%; padding: 9px 16px; border-radius: 8px; background: var(--text); color: var(--bg);
    font-size: 12.5px; opacity: 0; pointer-events: none; z-index: 70;
    transition: opacity .18s ease, transform .18s ease; word-break: break-all;
  }
  #toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  /* ---- motion ----
     One short entrance for a page's own sections: a transform-only rise
     (GPU-composited, zero layout cost) that runs ONCE per load, with a
     light stagger so the content settles in instead of popping. Menus pop
     from their anchor corner; buttons get a matched press feel. Everything
     collapses to instant under prefers-reduced-motion. */
  @keyframes dbRise { from { opacity: 0; transform: translateY(9px); } to { opacity: 1; transform: none; } }
  .wrap > *, .pn-col > * { animation: dbRise .3s cubic-bezier(.2, .7, .3, 1) backwards; }
  .wrap > *:nth-child(2), .pn-col > *:nth-child(2) { animation-delay: .04s; }
  .wrap > *:nth-child(3), .pn-col > *:nth-child(3) { animation-delay: .08s; }
  .wrap > *:nth-child(4), .pn-col > *:nth-child(4) { animation-delay: .12s; }
  .wrap > *:nth-child(n+5), .pn-col > *:nth-child(n+5) { animation-delay: .16s; }
  @keyframes dbPop { from { opacity: 0; transform: scale(.97) translateY(-3px); } to { opacity: 1; transform: none; } }
  .ctx-menu { animation: dbPop .13s cubic-bezier(.2, .7, .3, 1); transform-origin: top left; }
  button.action, button.secondary, button.icon-btn {
    transition: filter .12s ease, background-color .12s ease, border-color .12s ease,
                color .12s ease, transform .08s ease;
  }
  button.action:active, button.secondary:active, button.icon-btn:active { transform: translateY(0.5px); }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: .01ms !important; animation-delay: 0ms !important;
      transition-duration: .01ms !important;
    }
  }
`;

// Shared helper injected into EVERY internal page's <script> block, ahead
// of the page's own code. The page scripts are plain strings built in this
// file — they run in the RENDERER, where this module's own escapeHtml does
// not exist, so every page that renders page-controlled strings (bookmark
// titles, history rows, download names, new-tab tiles) needs its own copy.
// Forgetting this was a real bug: with data present the page's render()
// pass threw "escapeHtml is not defined" and the page hung on its
// "Loading…" state forever (empty lists skipped the helper, which made the
// breakage look random — "works with no data, Loading… forever with data").
const SCRIPT_COMMON = `
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var _toastTimer = null;
  function showToast(msg) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = String(msg == null ? '' : msg);
    t.classList.add('show');
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3500);
  }
  function basename(p) { return String(p == null ? '' : p).split(/[\\\\/]/).pop(); }
  // ---- page theme ----
  // One decision rule for every internal page (the shell's THEME_INIT and
  // any page that re-applies the theme after a settings sync): normal
  // windows follow the global theme, private windows go dark on their own
  // unless the user toggled that window to the light look. Async because
  // the private flag lives in the main process (internal:env).
  function __dbApplyDark(s) {
    var envP = window.internalAPI && window.internalAPI.getEnv
      ? window.internalAPI.getEnv().catch(function () { return null; })
      : Promise.resolve(null);
    envP.then(function (env) {
      var dark = (env && env.priv) ? !env.privLight : !!(s && s.theme === 'dark');
      document.body.classList.toggle('dark', dark);
    }).catch(function () {
      document.body.classList.toggle('dark', !!(s && s.theme === 'dark'));
    });
  }
  // ---- store auto-sync ----
  // main.js announces every bookmarks / passwords / history / downloads /
  // settings change ('store:changed', one argument naming the kind). A page
  // registers the kinds it cares about here; the registered refresh runs in
  // place, so an open manager page always shows current data — a bookmark
  // added from the star button, a password saved from the save bar or a
  // download finishing elsewhere all appear without a manual reload.
  var _storeSync = {};
  function onStoreSync(kind, fn) { _storeSync[kind] = fn; }
  if (window.internalAPI && window.internalAPI.onStoreChanged) {
    window.internalAPI.onStoreChanged(function (kind) {
      var fn = _storeSync[kind];
      if (fn) { try { fn(); } catch (err) { /* a failed refresh must not break anything else */ } }
    });
  }
  // ---- the shared page store ----
  // daybreak:// pages are separate origins — this page's localStorage is
  // its own, and the storage event never carries between two daybreak://
  // documents — so the state two pages share (the Tasks list, the clock
  // style, the weather places, the world-clock zones) is held by the main
  // process and pushed here. dbStoreGet caches the last value per key, so
  // the per-second tickers call it for free instead of re-reading and
  // re-parsing localStorage every tick; dbStoreSet updates the cache and
  // hands the value to main.js, which echoes the authoritative copy back
  // to EVERY open internal page as a 'dbstore' DOM event. A page listens
  // exactly where it used to listen for the storage event:
  //   document.addEventListener('dbstore', function (e) {
  //     if (e.detail.key === 'dbTasks') { ... e.detail.value ... }
  //   });
  var dbStoreCache = {};
  var dbStoreWaiters = {};
  var dbStorePending = {}; // stringified own writes awaiting their echo, per key
  function dbStoreGet(key, cb) {
    if (Object.prototype.hasOwnProperty.call(dbStoreCache, key)) { cb(dbStoreCache[key]); return; }
    if (!window.internalAPI || typeof window.internalAPI.sharedStoreGet !== 'function') {
      // No bridge (a page rendered outside the app): answer asynchronously —
      // a synchronous cb here could run page callbacks while the page's own
      // script is still midway through its declarations.
      setTimeout(function () { cb(null); }, 0);
      return;
    }
    (dbStoreWaiters[key] = dbStoreWaiters[key] || []).push(cb);
    if (dbStoreWaiters[key].length > 1) return; // a read for this key is already in flight
    window.internalAPI.sharedStoreGet(key).then(function (v) {
      dbStoreCache[key] = v === undefined ? null : v;
      var ws = dbStoreWaiters[key] || []; delete dbStoreWaiters[key];
      for (var i = 0; i < ws.length; i++) { try { ws[i](dbStoreCache[key]); } catch (err) { /* cosmetic */ } }
    }).catch(function () {
      dbStoreCache[key] = null;
      var ws = dbStoreWaiters[key] || []; delete dbStoreWaiters[key];
      for (var i = 0; i < ws.length; i++) { try { ws[i](null); } catch (err) { /* cosmetic */ } }
    });
  }
  function dbStoreSet(key, value) {
    dbStoreCache[key] = value;
    (dbStorePending[key] = dbStorePending[key] || []).push(JSON.stringify(value));
    if (window.internalAPI && typeof window.internalAPI.sharedStoreSet === 'function') {
      window.internalAPI.sharedStoreSet(key, value).catch(function () {
        (dbStorePending[key] = dbStorePending[key] || []).pop(); // the write never happened
      });
    }
  }
  if (window.internalAPI && typeof window.internalAPI.onSharedStore === 'function') {
    window.internalAPI.onSharedStore(function (payload) {
      if (!payload || typeof payload.key !== 'string') return;
      // Own-write echo? The storage event never fired in the WRITING
      // document, and this must behave the same: the local state is already
      // this value or something newer, so re-applying the echo could only
      // regress a fast second save (write an item, write another, the first
      // echo lands late — it must not wipe the second). Match the echo
      // against the oldest pending write and swallow it; only REMOTE
      // changes (another document's write, or a write this page has not
      // made) reach the page as a 'dbstore' event.
      var q = dbStorePending[payload.key];
      if (q && q.length) {
        try {
          if (JSON.stringify(payload.value) === q[0]) { q.shift(); return; }
          var at = q.indexOf(JSON.stringify(payload.value));
          if (at !== -1) { q.splice(at, 1); return; }
        } catch (err) { /* fall through and apply */ }
      }
      dbStoreCache[payload.key] = payload.value === undefined ? null : payload.value;
      try {
        document.dispatchEvent(new CustomEvent('dbstore', { detail: { key: payload.key, value: payload.value } }));
      } catch (err) { /* the page simply skips this notice */ }
    });
  }
`;

// Applied first in every internal page so the theme choice carries over
// into daybreak:// pages too (real websites aren't touched — that's
// standard browser behavior, not something a page shell should force).
// Normal windows follow the global theme; a PRIVATE window goes dark on
// its own — the same rule the toolbar follows — unless the user toggled
// that window back to the light look (the per-window privLight flag read
// through internal:env). The subscription keeps pages in step: flipping
// the private toggle (or the global theme in Settings) broadcasts the
// settings store, so every open internal page re-decides and re-classes
// itself live, no reload. Guarded: a failed theme lookup must never kill
// the page's own script — everything below it in the same <script> block
// would never run.
const THEME_INIT = `
  (function () {
    function refreshPageTheme() {
      if (!window.internalAPI || !window.internalAPI.getSettings) return;
      window.internalAPI.getSettings().then(function (s) {
        __dbApplyDark(s);
      }).catch(function () {});
    }
    refreshPageTheme();
    onStoreSync('settings', refreshPageTheme);
  })();
`;

// opts.plainTitle keeps the browser-shell pages (the New Tab dashboard) on
// a ONE-WORD document title: the tab strip shows exactly "New Tab" there,
// never "New Tab — Daybreak" — and every creation path now agrees on that
// name (a cold tab reads it from page-title-updated, a park-hit tab adopts
// the parked document's own title, and both must land on the same words or
// the strip shows two different names for the same page).
function shell(title, bodyHtml, script, opts) {
  const plainTitle = !!(opts && opts.plainTitle);
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${plainTitle ? title : title + ' — Daybreak'}</title>
<style>${BASE_STYLE}</style>
</head>
<body>
<div class="wrap">
${bodyHtml}
</div>
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// ------------------------------------------------------------------
// Shared structure for the internal pages.
//
// Every internal page except the New Tab page (which keeps its own
// centered layout) and the 2FA app (a standalone static file) is built
// on the same skeleton: a fixed left navigation — the Daybreak mark, a
// search box on top, one pill link per page with the current page
// highlighted — next to a single scrolling column of section cards.
// Settings uses the same visual language but keeps its own sidebar,
// whose links jump between its sections instead of between pages.
//
// The sidebar search live-filters the page: rows marked data-filter are
// hidden when they don't match, cards marked data-filtergroup collapse
// when none of their rows are left, and a shared "no results" line
// appears when nothing matches at all. Pages that re-render their lists
// (bookmarks, history, downloads, performance) call panelFilter() again
// after every render — it is defined in the same <script> block, ahead
// of the page's own code.
// ------------------------------------------------------------------
const PANEL_STYLE = `
  .pn-root { background: #f1f3f4; min-height: 100vh; --card: #ffffff; }
  body.dark .pn-root { background: #202124; --card: #292a2d; }
  .pn-nav {
    position: fixed; top: 0; bottom: 0; left: 0; width: 236px;
    padding: 14px 8px 20px; overflow-y: auto;
    background: var(--bg); border-right: 1px solid var(--border);
  }
  .pn-brand {
    display: flex; align-items: center; gap: 9px;
    padding: 4px 16px 14px; font-size: 13px; font-weight: 600; color: var(--text);
  }
  .pn-brand-mark {
    width: 15px; height: 15px; border-radius: 50%; flex-shrink: 0;
    border: 2px solid var(--accent); border-bottom-color: transparent;
    transform: rotate(-45deg);
  }
  .pn-search { position: relative; margin: 0 8px 14px; }
  .pn-search input {
    width: 100%; padding: 9px 12px 9px 34px; border: 1px solid transparent;
    border-radius: 18px; background: #f1f3f4; color: var(--text);
    font-size: 13px; outline: none;
  }
  body.dark .pn-search input { background: var(--hover); }
  .pn-search input:focus { background: var(--bg); border-color: var(--accent); }
  .pn-search svg {
    position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
    width: 14px; height: 14px; fill: none; stroke: var(--text-dim); stroke-width: 2;
  }
  .pn-item {
    display: block; padding: 9px 16px; margin: 1px 0;
    border-radius: 0 18px 18px 0; text-decoration: none;
    color: var(--text-dim); font-size: 13px; line-height: 1.3;
  }
  .pn-item:hover { background: var(--hover); color: var(--text); }
  .pn-item.active {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent); font-weight: 600;
  }
  .pn-sep { height: 1px; background: var(--border); margin: 12px 14px; }
  .pn-main { margin-left: 236px; padding: 28px 0 120px; }
  /* The column follows the available width now (up to a sane ceiling) —
     the old 672px cap left the cards as a narrow strip in the middle of
     wide windows, which wasted most of the page. */
  .pn-col { max-width: 1080px; margin: 0 auto; padding: 0 24px; }
  .p-card { background: var(--card); border-radius: 12px; padding: 4px 0 2px; margin-bottom: 20px; }
  .p-head {
    display: flex; align-items: center; justify-content: space-between;
    flex-wrap: wrap; row-gap: 8px;
    gap: 12px; padding: 14px 20px 10px;
  }
  /* The title keeps its natural width and the action buttons wrap to a
     second line when the header is too narrow for both — the old single-line
     layout let a wide button row squeeze the heading down to an ellipsis. */
  .p-head h2 {
    font-size: 15px; font-weight: 600; margin: 0; min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .p-actions { display: flex; gap: 8px; flex-shrink: 0; }
  .p-lede { font-size: 12px; color: var(--text-dim); line-height: 1.5; padding: 0 20px 8px; }
  .p-row { display: flex; align-items: center; gap: 14px; padding: 11px 20px; border-top: 1px solid var(--border); }
  .p-row:hover { background: var(--hover); }
  .p-main { flex: 1; min-width: 0; }
  .p-title { font-size: 13.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .p-sub { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
  .p-meta { font-size: 11px; color: var(--text-dim); flex-shrink: 0; }
  a.p-title-link {
    color: var(--text); text-decoration: none; min-width: 0; flex: 1;
    display: flex; align-items: center; gap: 10px;
  }
  a.p-title-link:hover { text-decoration: underline; }
  /* Credit / value columns are sized to match the row titles — an unstyled
     inline element here would fall back to the browser's default size and
     render visibly larger than the text around it. */
  .p-ctl { font-size: 13.5px; color: var(--text); flex-shrink: 0; }
  .p-logo {
    width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0;
    border: 2px solid var(--accent); border-bottom-color: transparent;
    transform: rotate(-45deg);
  }
  .p-pre {
    white-space: pre-wrap; word-break: break-word; margin: 0;
    font-family: ui-monospace, Consolas, Menlo, monospace;
    font-size: 12px; line-height: 1.5; color: var(--text);
    padding: 14px 20px 16px; border-top: 1px solid var(--border);
  }
  button.secondary.danger-text { color: var(--danger); }
  .pn-hide { display: none !important; }
  /* Clipboard history rows: the copied text is the row's title, clamped to
     three lines (copies can be long; the full text still lands on the
     clipboard when the row is clicked). */
  .clip-text {
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
    overflow: hidden; white-space: normal; word-break: break-word;
  }
  @media (max-width: 760px) {
    .pn-nav { position: static; width: auto; height: auto; border-right: none; border-bottom: 1px solid var(--border); }
    .pn-main { margin-left: 0; }
  }
`;

const PANEL_SCRIPT = `
  // ---- sidebar search: hide non-matching rows ([data-filter]), collapse
  // cards left without visible rows ([data-filtergroup]), and show the
  // shared "no results" line when nothing matches. Escape clears.
  function panelFilter() {
    var box = document.getElementById('pnSearch');
    if (!box) return;
    var q = box.value.trim().toLowerCase();
    var any = false;
    document.querySelectorAll('[data-filter]').forEach(function (row) {
      var hit = !q || row.textContent.toLowerCase().indexOf(q) >= 0;
      row.classList.toggle('pn-hide', !hit);
      if (hit) any = true;
    });
    document.querySelectorAll('[data-filtergroup]').forEach(function (g) {
      var empty = !!q && g.querySelectorAll('[data-filter]:not(.pn-hide)').length === 0;
      g.classList.toggle('pn-hide', empty);
    });
    var nr = document.getElementById('pnNoResults');
    if (nr) nr.classList.toggle('pn-hide', !(q && !any));
  }
  (function () {
    var box = document.getElementById('pnSearch');
    if (!box) return;
    box.addEventListener('input', panelFilter);
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { box.value = ''; panelFilter(); box.blur(); }
    });
  })();

  // ---- links marked data-ext open inside Daybreak (the shared credit-link
  // contract): a plain click opens the URL as a new tab of this window,
  // middle click or Ctrl/Cmd+click opens it in the background, and if the
  // tab bridge is missing the open-tab call the link falls back to a plain
  // navigation of the current tab — still inside Daybreak either way.
  (function () {
    function openCredit(url, background) {
      if (window.internalAPI && typeof window.internalAPI.openInTab === 'function') {
        var p = window.internalAPI.openInTab(url, { background: !!background });
        if (p && typeof p.catch === 'function') {
          p.catch(function () { window.location.href = url; });
        }
        return;
      }
      window.location.href = url;
    }
    document.querySelectorAll('a[data-ext]').forEach(function (a) {
      var url = a.getAttribute('href');
      if (!url) return;
      a.addEventListener('auxclick', function (e) {
        if (e.button === 1) { e.preventDefault(); openCredit(url, true); }
      });
      a.addEventListener('click', function (e) {
        e.preventDefault();
        openCredit(url, e.ctrlKey || e.metaKey);
      });
    });
  })();
`;

// The shared page skeleton. `active` is the nav id of the current page
// (settings / bookmarks / history / downloads / apps / performance / about);
// `search` is the sidebar search placeholder — omitted on pages with
// nothing to filter (view source, error pages).
function panelShell(opts) {
  const active = String(opts.active || '');
  const NAV_ITEMS = [
    ['settings', 'Settings', 'daybreak://settings'],
    ['bookmarks', 'Bookmarks', 'daybreak://bookmarks'],
    ['history', 'History', 'daybreak://history'],
    ['downloads', 'Downloads', 'daybreak://downloads'],
    ['passwords', 'Passwords', 'daybreak://passwords'],
    ['apps', 'Apps', 'daybreak://apps'],
    ['performance', 'Performance', 'daybreak://performance']
  ];
  const navHtml = NAV_ITEMS.map((it) =>
    '<a class="pn-item' + (it[0] === active ? ' active' : '') + '" href="' + it[2] + '">' + it[1] + '</a>'
  ).join('') +
    '<div class="pn-sep"></div>' +
    '<a class="pn-item' + (active === 'about' ? ' active' : '') + '" href="daybreak://about">About Daybreak</a>';
  const searchHtml = opts.search
    ? '<div class="pn-search">' +
      '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>' +
      '<input type="search" id="pnSearch" placeholder="' + escapeHtml(opts.search) + '" autocomplete="off" aria-label="' + escapeHtml(opts.search) + '">' +
      '</div>'
    : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${opts.title} — Daybreak</title>
<style>${BASE_STYLE}${PANEL_STYLE}</style>
</head>
<body>
<div class="pn-root">
<aside class="pn-nav">
  <div class="pn-brand"><span class="pn-brand-mark" aria-hidden="true"></span>Daybreak</div>
  ${searchHtml}
  <nav aria-label="Daybreak pages">${navHtml}</nav>
</aside>
<main class="pn-main">
<div class="pn-col">
${opts.body || ''}
</div>
</main>
</div>
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${PANEL_SCRIPT}
${opts.script || ''}</script>
</body>
</html>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// The New Tab page: a search-first hero above a small widget dashboard —
// the Weather widget (automatic location, worldwide picker) and the
// Recently visited widget (drag to reorder) side by side, with the
// Frequently visited tiles below. The widgets are pure page code over the
// existing bridges: weather data arrives through main.js's cached IPC, the
// recent list is the visit history, and both widgets persist their own
// layout in localStorage.
function newTabPage() {
  const body = `
    <style>
      /* The New Tab page is a full-window dashboard, not a reading column:
         the shared shell wraps every page in .wrap { max-width:720px }, which
         is exactly the "start page only fills the middle of the screen with
         dead margins on both sides" complaint. Resetting it here (the same
         move the Performance page makes) hands the width back to the hero and
         the widget board below. */
      .wrap { max-width: none; margin: 0; padding: 0; }
      /* ---- hero ----
         Vivaldi's start page opens with just a search field on a quiet
         page — no greeting line, no emblem taking vertical space. The
         hero is a compact centered column: one quiet brand block (the
         Daybreak ring above the lowercase name) and the search box with
         one Apps pill. The search sits DOWN the page the way Chrome and
         Vivaldi place theirs — roughly the upper third — not hugging the
         window's top edge: the top padding is a clamp, so a tall window
         gets the classic breathing room while a short one never pushes
         the widgets off screen. The clamp is LOWER than it was (the
         dead space above the search used to be empty padding; the brand
         block now fills it, so the padding itself can shrink and the
         search box lands where it always did). */
      .nb-hero { display:flex; flex-direction:column; align-items:center; padding-top:clamp(34px, 9vh, 120px); }
      /* ---- brand block ----
         The old empty gap between the window's top edge and the search
         box now carries a quiet brand: the Daybreak ring — the same mark
         the toolbar and the About page wear (an accent ring, open at the
         bottom, tilted so the opening reads as a sun clearing the
         horizon) — above the lowercase name in a light weight. Both are
         deliberately understated so the page keeps its calm, and
         unselectable so a drag across the hero doesn't grab the name. */
      .nb-brand { display:flex; flex-direction:column; align-items:center; margin-bottom:16px; user-select:none; -webkit-user-select:none; }
      .nb-brandmark { width:40px; height:40px; border-radius:50%; border:3px solid var(--accent); border-bottom-color:transparent; transform:rotate(-45deg); margin-bottom:13px; }
      .nb-wordmark { font-size:27px; font-weight:300; letter-spacing:.015em; color:var(--text); line-height:1; }
      /* ---- widget dashboard ----
         A Vivaldi-shaped board: three equal columns on wide windows (Vivaldi's
         start page packs its cards as thirds — Weather / Privacy / Date and
         Tasks / Currency / Feeds all share rows of three), widgets are ONE
         column wide by default so three cards share a row, and every card is
         compact — small paddings, small header type, bounded list bodies — so
         the dashboard reads dense and balanced instead of towering. The size
         toggle on each card flips it to the full row when something genuinely
         needs the width. The board spans most of the window with a bounded
         max so huge displays keep readable cards, and it carries bottom
         padding so the "Add widget" pill floats clear of the window's bottom
         edge instead of touching it.
         The side padding is a clamp, not a constant: on a wide window the
         board keeps generous margins, and as the window narrows the margins
         scale down WITH it but never below a floor — the old fixed 22px read
         as "the margins shrink away" once cards got tight. */
      /* The board is narrower than before (1000px) so cards read compact
         on huge displays too, and the side padding floor is RAISED again
         (28px, was 22px): the margin is what stops the board reading as
         "stuck to the glass", so the floor is generous and the clamp only
         then scales it down with the window — the margins shrink WITH the
         window but the 28px floor is guaranteed at any width. */
      .nb-dash { width:100%; max-width:1000px; margin:24px auto 0; padding:0 clamp(28px, 7vw, 88px) 86px; box-sizing:border-box; }
      /* The column count steps down EARLY — 3-up only above 1080px, 2-up
         above 720px — so a narrowing window drops a column while the cards
         are still comfortable instead of squeezing three into cramped
         strips. The 28px gutter (was 18, before that 12) is the space
         BETWEEN the cards: each round of "the widgets sit too close
         together" raised it, and this round raised it again because even
         the 18px gutter still read as neighbors nearly touching on the
         three-across rows — a full two-hands gutter keeps every card
         clearly its own object at every width, and since the gap feeds the
         row height too, rows breathe just as well. */
      .nb-grid { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:28px; }
      .nb-card.nb-half { grid-column:span 1; }
      .nb-card.nb-full { grid-column:1 / -1; }
      @media (max-width: 1080px) {
        .nb-grid { grid-template-columns:repeat(2, minmax(0,1fr)); }
        .nb-card.nb-half { grid-column:span 1; }
        .nb-card.nb-full { grid-column:1 / -1; }
      }
      @media (max-width: 720px) {
        .nb-grid { grid-template-columns:1fr; }
        .nb-card.nb-half, .nb-card.nb-full { grid-column:1 / -1; }
      }
      /* Equal heights, the Vivaldi rule: every card in a row stretches to
         the row's height (the grid's default stretch, no align-items:start
         to fight it), and each card is a flex COLUMN so its body — the list,
         the clock rows, the tiles grid — grows to absorb the difference
         instead of leaving a dead zone under a short card. The result is a
         board where nothing sits too big or too low: cards in a row are all
         exactly as tall as the tallest card in that row, and their content
         distributes across the shared height. overflow:hidden keeps the
         header buttons and rounded corners inside the card at any width. */
      .nb-card { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:7px 10px 9px; min-width:0; box-sizing:border-box;
                 display:flex; flex-direction:column; overflow:hidden;
                 transition:border-color .15s ease; }
      .nb-card:hover { border-color:color-mix(in srgb, var(--accent) 28%, var(--border)); }
      /* List widgets scroll INSIDE the card, and every list body is CAPPED:
         the old uncapped flex let one listy widget (a long recent history,
         a busy task list) stretch its whole row to page length — the single
         biggest reason the board read as "widgets too big". A half card's
         list now tops out at 168px (about six rows) and scrolls the rest;
         a full-width card gets 190px. The equal-height row stretch still
         applies, but the tallest card in a row is now bounded, so every
         row reads compact. */
      .rv-list, .rn-list, .cl-list, .tk-list { flex:1 1 auto; min-height:56px; max-height:168px; overflow-y:auto; overscroll-behavior:contain; }
      .nb-card.nb-full .rv-list, .nb-card.nb-full .rn-list, .nb-card.nb-full .cl-list, .nb-card.nb-full .tk-list { max-height:190px; flex:0 1 auto; }
      .nb-card.nb-full #tiles { flex:0 1 auto; }
      #tiles { flex:1 1 auto; max-height:168px; overflow-y:auto; overscroll-behavior:contain; }
      .rv-list::-webkit-scrollbar, .rn-list::-webkit-scrollbar, .cl-list::-webkit-scrollbar, .tk-list::-webkit-scrollbar { width:8px; }
      .rv-list::-webkit-scrollbar-thumb, .rn-list::-webkit-scrollbar-thumb, .cl-list::-webkit-scrollbar-thumb, .tk-list::-webkit-scrollbar-thumb {
        background:var(--border); border-radius:4px;
      }
      .rv-list::-webkit-scrollbar-track, .rn-list::-webkit-scrollbar-track, .cl-list::-webkit-scrollbar-track, .tk-list::-webkit-scrollbar-track { background:transparent; }
      /* ---- Vivaldi-style widget management ----
         Every card is a widget: its header is the drag handle (the whole
         card reorders live while dragging, DOM order IS the saved order),
         a × on the header removes it, and "Add widget" below the grid
         brings a removed one back. */
      .nb-cardhead[data-drag] { cursor: grab; }
      .nb-card.nb-dragging { opacity: .45; }
      .nb-card.nb-dropring { box-shadow: 0 0 0 1.5px var(--accent) inset; }
      .nb-card .nb-wremove { visibility: hidden; }
      .nb-card:hover .nb-wremove { visibility: visible; }
      .nb-cardhead[data-drag] .nb-cardtitle::before {
        content: ''; display: inline-block; width: 8px; margin-left: -14px; margin-right: 6px;
        border-top: 2px dotted var(--text-dim); opacity: .55; transform: translateY(-3px);
      }
      .nb-addrow { margin-top:12px; display: flex; }
      .nb-addbtn {
        display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 12px;
        border: 1px dashed var(--border); border-radius: 999px; background: transparent;
        color: var(--text-dim); font-size: 11.5px; cursor: pointer;
        transition: color .1s ease, border-color .1s ease;
      }
      .nb-addbtn:hover { color: var(--accent); border-color: var(--accent); }
      .nb-addbtn svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
      /* The header never wraps and never overflows: the title shrinks with
         an ellipsis while the button group keeps its size, so on a narrow
         card the NAME clips before any button is pushed out of the card. */
      .nb-cardhead { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:5px; flex-wrap:nowrap; flex-shrink:0; }
      .nb-cardtitle { flex:1 1 auto; min-width:0; font-size:10px; color:var(--text-dim); text-transform:uppercase; letter-spacing:.06em; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .nb-cardhead > div { flex-shrink:0; display:flex; gap:2px; }
      .nb-iconbtn {
        display:inline-flex; align-items:center; justify-content:center; gap:5px;
        height:21px; min-width:21px; padding:0 5px; border:none; border-radius:11px;
        background:transparent; color:var(--text-dim); cursor:pointer; font-size:11px; flex-shrink:0;
        transition:background-color .1s ease,color .1s ease;
      }
      .nb-iconbtn:hover { background:var(--hover); color:var(--text); }
      .nb-iconbtn svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
      /* the size toggle (half &harr; full width) — the icon must MATCH the
         action: a HALF card shows the outward arrows ("expand me to full
         width"), a FULL card shows the inward ones ("shrink me back").
         Both paths used to draw the same inward arrows, so the button
         looked frozen no matter which state the card was in. */
      .nb-card.nb-half .nb-wsize .nb-ws-in { display:none; }
      .nb-card.nb-full .nb-wsize .nb-ws-out { display:none; }
      /* ---- weather widget ---- */
      .wx-place { font-size:11.5px; color:var(--text); font-weight:600; margin-bottom:5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .wx-now { display:flex; align-items:center; gap:10px; }
      .wx-icon svg { width:30px; height:30px; fill:none; stroke:var(--text); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; display:block; }
      .wx-temp { font-size:22px; font-weight:600; letter-spacing:-.02em; color:var(--text); line-height:1; }
      .wx-temp sup { font-size:11px; font-weight:500; color:var(--text-dim); }
      .wx-condbox { min-width:0; margin-left:2px; }
      .wx-cond { font-size:11px; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .wx-hl { font-size:9.5px; color:var(--text-dim); margin-top:2px; white-space:nowrap; }
      /* The three little stat boxes became ONE quiet line — the boxes
         made this card the tallest thing in its row, which set the whole
         row's height and read as "the weather widget is huge". A single
         hover-tinted line keeps the data, costs one text row. */
      .wx-meta { display:flex; align-items:center; flex-wrap:wrap; gap:1px 10px; margin-top:7px; padding:5px 8px;
                 background:var(--hover); border-radius:7px; font-size:10.5px; color:var(--text-dim); min-width:0; }
      .wx-meta b { color:var(--text); font-weight:600; font-variant-numeric:tabular-nums; }
      .wx-strip { display:grid; grid-template-columns:repeat(5,1fr); gap:5px; margin-top:8px; }
      .wx-h { text-align:center; padding:5px 2px 4px; border-radius:7px; background:var(--hover); min-width:0; }
      .wx-h b { display:block; font-size:9.5px; color:var(--text-dim); font-weight:500; }
      .wx-h svg { width:14px; height:14px; fill:none; stroke:var(--text); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; margin:3px 0 2px; }
      .wx-h i { font-style:normal; font-size:10.5px; color:var(--text); font-weight:600; }
      .wx-days { margin-top:6px; }
      .wx-day { display:flex; align-items:center; gap:9px; padding:3px 2px; border-top:1px solid var(--border); font-size:11px; color:var(--text); }
      .wx-day span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .wx-day svg { width:15px; height:15px; fill:none; stroke:var(--text); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; flex-shrink:0; }
      .wx-day .wx-hl2 { font-size:10.5px; color:var(--text-dim); white-space:nowrap; font-variant-numeric:tabular-nums; }
      .wx-msg { font-size:11.5px; color:var(--text-dim); line-height:1.6; padding:6px 0 3px; }
      .wx-skel { padding:8px 0 4px; }
      .wx-skel i { display:block; height:9px; border-radius:5px; background:var(--hover); margin-bottom:8px; }
      .wx-skel i:nth-child(1) { width:55%; height:12px; }
      .wx-skel i:nth-child(2) { width:80%; }
      .wx-skel i:nth-child(3) { width:40%; }
      /* ---- currency widget (1.6.0) ----
         The app and this widget share ONE main-process rates table and ONE
         shared-store pair, so the widget is a small mirror of the app:
         amount + from/to + the live result, nothing else. */
      .cw-body { min-height:0; }
      .cw-msg { font-size:11.5px; color:var(--text-dim); line-height:1.6; padding:6px 0 3px; }
      .cw-row { display:flex; align-items:center; gap:6px; }
      .cw-row input, .cw-row select {
        min-width:0; padding:6px 8px; border:1px solid var(--border); border-radius:8px;
        background:var(--panel); color:var(--text); font-size:12px; outline:none;
      }
      .cw-row input { width:76px; flex-shrink:0; }
      .cw-row select { flex:1; }
      .cw-out { margin-top:9px; font-size:15.5px; font-weight:650; letter-spacing:-.01em; color:var(--text); font-variant-numeric:tabular-nums; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .cw-sub { font-size:10px; color:var(--text-dim); margin-top:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .cw-foot { margin-top:8px; flex-shrink:0; }
      .cw-foot a { display:inline-flex; align-items:center; gap:6px; font-size:11px; color:var(--text-dim); text-decoration:none; }
      .cw-foot a svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.7; }
      .cw-foot a:hover { color:var(--accent); }
      /* ---- translate widget (1.6.0) ----
         A compact mirror of the Translate app, the way the Currency widget
         mirrors the Currency app: source + target languages on one row, a
         small input, and the answer underneath with the provider stamp.
         The engine, the provider preference and the offline tier are all
         the main process's shared ones — the widget is one IPC, no private
         fetching. */
      .tw-body { min-height:0; display:flex; flex-direction:column; }
      .tw-msg { font-size:11.5px; color:var(--text-dim); line-height:1.6; padding:6px 0 3px; }
      .tw-row { display:flex; align-items:center; gap:6px; }
      .tw-row select {
        min-width:0; flex:1; padding:6px 8px; border:1px solid var(--border); border-radius:8px;
        background:var(--panel); color:var(--text); font-size:12px; outline:none;
      }
      .tw-swap {
        width:26px; height:26px; flex-shrink:0; border-radius:50%;
        border:1px solid var(--border); background:var(--panel); color:var(--text-dim);
        cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;
        transition:border-color .1s ease, color .1s ease;
      }
      .tw-swap:hover { border-color:var(--accent); color:var(--accent); }
      .tw-swap svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
      .tw-input {
        margin-top:8px; width:100%; box-sizing:border-box; resize:none;
        padding:8px 10px; border:1px solid var(--border); border-radius:8px;
        background:var(--panel); color:var(--text); font-size:12.5px; line-height:1.5;
        outline:none; font-family:inherit;
      }
      .tw-input:focus { border-color:var(--accent); }
      .tw-input::placeholder { color:var(--text-dim); }
      .tw-out {
        margin-top:8px; flex:1 1 auto; min-height:30px; overflow-y:auto; overscroll-behavior:contain;
        font-size:12.5px; line-height:1.55; color:var(--text); white-space:pre-wrap; word-break:break-word;
      }
      .tw-out.busy { opacity:.55; }
      .tw-out .tw-idle { color:var(--text-dim); font-size:11.5px; }
      .tw-sub { font-size:10px; color:var(--text-dim); margin-top:5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex-shrink:0; }
      .tw-foot { margin-top:8px; flex-shrink:0; }
      .tw-foot a { display:inline-flex; align-items:center; gap:6px; font-size:11px; color:var(--text-dim); text-decoration:none; }
      .tw-foot a svg { width:12px; height:12px; fill:none; stroke:currentColor; stroke-width:1.7; }
      .tw-foot a:hover { color:var(--accent); }
      /* ---- home background (1.6.0) ----
         The user's backdrop, chosen on this page itself: White is the plain
         theme surface (the shipped default — nothing paints), Aurora is a
         fixed soft gradient (two dawn glows and a cool counter-glow, no
         animation — a static gradient costs one paint), Black flips the
         page to a dark base with light hero ink, and Custom lays the
         uploaded picture under everything. The cards keep their own panel
         surfaces, so only the HERO elements sit directly on the backdrop —
         those get light-ink overrides on the dark backdrops.
         The visible backdrop is painted by two fixed full-viewport layers
         (see nbApplyBackground): a change crossfades the new layer in over
         the old one, so even White→Black glides instead of snapping. The
         body classes below stay as the base beneath the layers (overscroll
         rubber-banding never bares white under a Black backdrop) and drive
         the ink overrides. */
      body.nb-bg-aurora {
        background:
          radial-gradient(900px 520px at 12% -8%, rgba(232, 179, 75, .20), transparent 60%),
          radial-gradient(1100px 640px at 88% 12%, rgba(96, 165, 250, .16), transparent 62%),
          radial-gradient(900px 600px at 50% 108%, rgba(45, 212, 191, .12), transparent 58%);
        background-attachment: fixed;
      }
      body.nb-bg-black { background: #0b0c10; background-attachment: fixed; }
      body.nb-bg-custom { background-size: cover; background-position: center; background-repeat: no-repeat; background-attachment: fixed; }
      .nb-bglayer { position:fixed; inset:0; z-index:-1; pointer-events:none; opacity:0;
                    background-size:cover; background-position:center; background-repeat:no-repeat;
                    transition:opacity .5s ease; }
      .nb-bglayer.show { opacity:1; }
      body.nb-bg-black .nb-wordmark, body.nb-bg-custom .nb-wordmark { color: rgba(255, 255, 255, .93); text-shadow: 0 1px 16px rgba(0, 0, 0, .4); }
      .nb-wordmark { transition: color .5s ease; }
      /* ---- the Background button, at the BOTTOM of the page ----
         A quiet fixed pill centered on the bottom edge — out of the hero's
         way, reachable at any scroll position, and its picker opens UPWARD
         from it. The wrapper (not the body) is the positioning parent, so
         the popover needs no coordinate math at open time. */
      .nb-bottom { position:fixed; left:0; right:0; bottom:16px; display:flex; justify-content:center; z-index:55; pointer-events:none; }
      .nb-bottomwrap { position:relative; pointer-events:auto; }
      #nbBgBtn {
        display:flex; align-items:center; gap:6px; font-size:11.5px; color:var(--text-dim);
        border:1px solid var(--border); border-radius:999px; padding:6px 14px 6px 12px; cursor:pointer;
        background:var(--panel); box-shadow:0 2px 14px rgba(15, 23, 42, .10);
        transition:border-color .15s ease, color .15s ease, background-color .3s ease, box-shadow .15s ease;
      }
      #nbBgBtn:hover { border-color:var(--accent); color:var(--text); }
      body.nb-bg-black #nbBgBtn, body.nb-bg-custom #nbBgBtn {
        color: rgba(255, 255, 255, .72); border-color: rgba(255, 255, 255, .24); background: rgba(10, 11, 14, .55);
        box-shadow: 0 2px 14px rgba(0, 0, 0, .4);
      }
      body.nb-bg-black #nbBgBtn:hover, body.nb-bg-custom #nbBgBtn:hover {
        color:#fff; border-color: rgba(255, 255, 255, .55);
      }
      /* the picker popover: anchored above the bottom pill, it scales in
         from its own bottom edge (one .16s motion, no layout thrash) */
      #nbBgPop {
        position:absolute; bottom:calc(100% + 10px); left:50%;
        width:230px; background:var(--bg); border:1px solid var(--border);
        border-radius:12px; box-shadow:0 12px 40px rgba(0,0,0,.24); padding:8px;
        transform-origin:50% 100%;
        transform:translateX(-50%) translateY(6px) scale(.96);
        opacity:0; visibility:hidden; pointer-events:none;
        transition:opacity .16s ease, transform .16s ease, visibility 0s linear .16s;
      }
      #nbBgPop.open {
        opacity:1; visibility:visible; pointer-events:auto;
        transform:translateX(-50%) translateY(0) scale(1);
        transition:opacity .16s ease, transform .16s ease;
      }
      /* the picker swatches */
      .nb-bg-opt {
        display:flex; align-items:center; gap:9px; width:100%; text-align:left;
        padding:7px 9px; border:none; border-radius:8px; background:transparent;
        color:var(--text); font-size:12.5px; cursor:pointer;
      }
      .nb-bg-opt:hover { background:var(--hover); }
      .nb-bg-opt.active { color:var(--accent); font-weight:600; }
      .nb-swatch { width:16px; height:16px; border-radius:5px; border:1px solid var(--border); flex-shrink:0; }
      .nb-sw-white { background:#ffffff; }
      .nb-sw-aurora { background: radial-gradient(circle at 30% 30%, rgba(232,179,75,.9), rgba(96,165,250,.75) 70%); }
      .nb-sw-black { background:#0b0c10; }
      .nb-sw-custom { background: repeating-linear-gradient(45deg, #d9dce3 0 4px, #f2f4f8 4px 8px); }
      /* ---- motion (1.6.0 polish) ----
         One-shot entrance animations only: the hero blocks rise into place
         on the first paint, and the widget cards run the same small
         rise-in with a tiny per-card stagger (the .nb-enter class carries
         it; the page script removes the class again the moment each
         animation ends, so a later reorder can never re-trigger anything).
         Nothing loops, so the resting CPU cost is exactly zero. Users who
         ask the OS for reduced motion get the page without any of it. */
      .nb-hero > * { animation: nb-in .4s cubic-bezier(.22,.7,.3,1) both; }
      .nb-hero > .nb-hero-row { animation-delay: .06s; }
      .nb-card.nb-enter { animation: nb-in .45s cubic-bezier(.22,.7,.3,1) both; }
      .nb-addrow.nb-enter { animation: nb-in .45s cubic-bezier(.22,.7,.3,1) both; }
      @keyframes nb-in {
        from { opacity:0; transform:translateY(10px) scale(.985); }
        to { opacity:1; transform:none; }
      }
      @media (prefers-reduced-motion: reduce) {
        .nb-hero > *, .nb-card.nb-enter, .nb-addrow.nb-enter, #nbBgPop { animation:none !important; transition:none !important; }
        .nb-bglayer { transition:none !important; }
      }
      /* weather location picker — positioned absolutely in DOCUMENT
         coordinates, so scrolling the page carries it together with the
         button that opened it (a fixed popover stayed glued to the
         viewport while the button scrolled away, which read as the
         results bar detaching from its search field). */
      .wx-pop {
        position:absolute; z-index:60; width:330px; max-width:92vw; display:none;
        background:var(--bg); border:1px solid var(--border); border-radius:12px;
        box-shadow:0 12px 40px rgba(0,0,0,.24); padding:12px;
      }
      .wx-pop input[type="search"] {
        width:100%; box-sizing:border-box; padding:8px 11px; border:1px solid var(--border); border-radius:8px;
        background:var(--panel); color:var(--text); font-size:12.5px; outline:none;
      }
      .wx-pop input[type="search"]:focus { border-color:var(--accent); }
      .wx-poplist { max-height:218px; overflow-y:auto; margin-top:8px; }
      .wx-row {
        display:flex; align-items:center; gap:9px; padding:7px 9px; border-radius:8px;
        font-size:12.5px; color:var(--text); cursor:pointer; line-height:1.35;
      }
      .wx-row:hover { background:var(--hover); }
      .wx-row.cur { color:var(--accent); font-weight:600; }
      .wx-row .wx-rmain { flex:1; min-width:0; }
      .wx-row .wx-rsub { font-size:10.5px; color:var(--text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:1px; }
      .wx-row .wx-rdel { border:none; background:transparent; color:var(--text-dim); cursor:pointer; font-size:13px; padding:2px 6px; border-radius:5px; flex-shrink:0; }
      .wx-row .wx-rdel:hover { background:color-mix(in srgb, var(--danger) 12%, transparent); color:var(--danger); }
      .wx-popfoot { display:flex; justify-content:space-between; gap:8px; margin-top:8px; }
      .wx-popfoot button {
        border:1px solid var(--border); background:transparent; color:var(--text-dim);
        font-size:11.5px; border-radius:999px; padding:5px 12px; cursor:pointer;
      }
      .wx-popfoot button:hover { color:var(--text); border-color:var(--accent); }
      /* ---- recently visited widget ---- */
      .rv-list { display:flex; flex-direction:column; }
      .rv-row {
        display:flex; align-items:center; gap:9px; padding:5px 7px; border-radius:8px;
        cursor:grab; text-decoration:none; color:inherit; min-width:0;
        transition:background-color .1s ease; border:1px solid transparent;
      }
      .rv-row:hover { background:var(--hover); }
      .rv-row.dragging { opacity:.45; cursor:grabbing; }
      .rv-row .rv-ic { width:22px; height:22px; border-radius:6px; flex-shrink:0; display:flex; align-items:center; justify-content:center; color:#fff; font-size:11px; font-weight:600; overflow:hidden; }
      .rv-row .rv-ic img { width:22px; height:22px; border-radius:6px; object-fit:cover; display:block; }
      .rv-row .rv-main { display:block; flex:1; min-width:0; }
      /* Titles are <span>s — inline boxes ignore overflow/ellipsis, so a
         long title painted right through the card boundary (the row's own
         box stayed put while the text ran over). Blockifying the row's
         text spans is what actually arms the ellipsis. */
      .rv-row .rv-title { display:block; font-size:11.5px; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .rv-row .rv-sub { display:block; font-size:9.5px; color:var(--text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:1px; }
      .rv-row .rv-time { font-size:9.5px; color:var(--text-dim); flex-shrink:0; white-space:nowrap; }
      .rv-empty { font-size:12px; color:var(--text-dim); line-height:1.6; padding:4px 2px 2px; }
      /* ---- recent notes widget ---- */
      .rn-list { display:flex; flex-direction:column; }
      .rn-row {
        display:flex; align-items:flex-start; gap:9px; padding:5px 7px; border-radius:8px;
        text-decoration:none; color:inherit; min-width:0; border:1px solid transparent;
        transition:background-color .1s ease;
      }
      .rn-row:hover { background:var(--hover); }
      .rn-row .rn-ic {
        width:22px; height:22px; border-radius:6px; flex-shrink:0; margin-top:1px;
        display:flex; align-items:center; justify-content:center;
        background:color-mix(in srgb, var(--accent) 14%, transparent); color:var(--accent);
      }
      .rn-row .rn-ic svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
      .rn-row .rn-main { flex:1; min-width:0; }
      .rn-row .rn-title { display:block; font-size:11.5px; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .rn-row .rn-sub { display:block; font-size:9.5px; color:var(--text-dim); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:1px; }
      .rn-row .rn-time { font-size:9.5px; color:var(--text-dim); flex-shrink:0; white-space:nowrap; margin-top:3px; }
      .rn-foot { margin-top:6px; }
      .rn-foot a { font-size:11px; color:var(--text-dim); text-decoration:none; display:inline-flex; align-items:center; gap:5px; padding:4px 6px; border-radius:7px; }
      .rn-foot a:hover { color:var(--accent); background:var(--hover); }
      .rn-foot svg { width:11px; height:11px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
      .rn-empty { font-size:12px; color:var(--text-dim); line-height:1.6; padding:4px 2px 2px; }
      .rn-empty a { color:var(--accent); text-decoration:none; }
      /* ---- clipboard history widget ---- */
      .cl-list { display:flex; flex-direction:column; }
      .cl-row {
        display:flex; align-items:flex-start; gap:8px; padding:5px 7px; border-radius:8px;
        cursor:pointer; min-width:0; border:1px solid transparent;
        transition:background-color .1s ease;
      }
      .cl-row:hover { background:var(--hover); }
      .cl-row .cl-txt {
        flex:1; min-width:0; font-size:11px; color:var(--text); line-height:1.4; white-space:pre-wrap;
        word-break:break-word; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
        font-family:ui-monospace, 'Cascadia Mono', 'Source Code Pro', Menlo, Consolas, monospace;
      }
      .cl-row .cl-time { font-size:9.5px; color:var(--text-dim); flex-shrink:0; white-space:nowrap; margin-top:3px; }
      .cl-empty { font-size:12px; color:var(--text-dim); line-height:1.6; padding:4px 2px 2px; }
      .cl-hint { font-size:10px; color:var(--text-dim); padding:2px 8px 0; }
      /* ---- tiles card ---- */
      #tiles { margin-top:2px; }
      #restoreRow { margin-top:8px; }
      /* ---- time widget (Vivaldi's clock card: a refined face + digital
         readout, or the flip clock — the style choice lives in the Time
         app and applies here too; ticking only while the page shows) ---- */
      .tmw-face svg { width:60px; height:60px; display:block; }
      .tmw-now { display:flex; align-items:center; gap:12px; }
      .tmw-digital { min-width:0; }
      .tmw-time { font-size:21px; font-weight:600; letter-spacing:-.01em; color:var(--text); line-height:1.1; font-variant-numeric:tabular-nums; }
      .tmw-time .tmw-sec { font-size:12px; font-weight:500; color:var(--text-dim); }
      .tmw-date { font-size:11px; color:var(--text-dim); margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      /* flip mode, widget size: six flip cards (HH:MM:SS) + a small date/AM-PM column.
         The row must NEVER overflow its card: the clock keeps its natural size
         (flex-shrink:0) and the date/AM-PM column flexes down with an ellipsis —
         the old fixed-width column pushed the time past the card edge and the
         overflow:hidden card clipped it (the "time expands over the widget" report). */
      .tmw-fliprow { display:flex; align-items:center; gap:10px; min-width:0; max-width:100%; }
      #tmwFlipClock { min-width:0; flex-shrink:0; }
      .tmw-side { flex:1 1 auto; min-width:0; overflow:hidden; }
      .tmw-secline { font-size:12px; color:var(--text-dim); font-weight:600; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .tmw-ampmline { font-size:9px; font-weight:700; letter-spacing:.07em; color:var(--accent); margin-top:3px; }
      /* shared flip-card mechanics (same look as the Time app, scaled) */
      .fk { display:flex; align-items:center; gap:4px; flex-shrink:0; }
      .fk-card { position:relative; width:24px; height:34px; border-radius:5px; perspective:130px;
                 background:linear-gradient(180deg, color-mix(in srgb, var(--text) 8%, var(--panel)), color-mix(in srgb, var(--text) 2%, var(--panel)));
                 border:1px solid var(--border); box-shadow:0 1px 2px rgba(0,0,0,.10); font-size:19px; }
      .fk-half { position:absolute; left:0; right:0; height:50%; overflow:hidden; }
      .fk-half span { position:absolute; left:0; right:0; height:200%; display:flex; align-items:center; justify-content:center;
                      font-weight:650; color:var(--text); font-variant-numeric:tabular-nums;
                      font-family:system-ui, -apple-system, 'Segoe UI', sans-serif; }
      .fk-top { top:0; border-radius:4px 4px 0 0; } .fk-top span { top:0; }
      .fk-bot { bottom:0; border-radius:0 0 4px 4px; } .fk-bot span { bottom:0; }
      .fk-top::after { content:''; position:absolute; left:0; right:0; bottom:0; height:1px; background:rgba(0,0,0,.28); }
      body.dark .fk-top::after { background:rgba(0,0,0,.45); }
      .fk-ftop, .fk-fbot { backface-visibility:hidden; }
      .fk-ftop { z-index:2; transform-origin:50% 100%; }
      .fk-fbot { z-index:2; transform-origin:50% 0%; }
      .fk-colon { font-size:19px; font-weight:650; color:var(--text-dim); padding-bottom:2px; font-variant-numeric:tabular-nums; }
      /* the seconds pair reads one step quieter than HH:MM — same mechanics,
         slightly smaller card so the hour/minute group stays the leader */
      .fk-card.fk-sec { width:19px; height:27px; border-radius:4px; font-size:15px; perspective:100px; }
      .fk-card.fk-sec .fk-half span { font-size:15px; }
      .fk-colon.fk-colon-sec { font-size:15px; padding-bottom:1px; }
      .fk-card, .fk-half span { line-height:1; }
      .tmw-rows { margin-top:auto; padding-top:7px; }
      .tmw-zrow { display:flex; align-items:center; gap:8px; padding:3px 0; border-top:1px solid var(--border); font-size:11px; color:var(--text); }
      .tmw-zrow span:first-child { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .tmw-zrow b { font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .tmw-zrow i { font-style:normal; font-size:9.5px; color:var(--text-dim); white-space:nowrap; }
      .tmw-empty { font-size:11.5px; color:var(--text-dim); line-height:1.5; padding:4px 2px 2px; }
      .tmw-empty a { color:var(--accent); text-decoration:none; }
      .rn-foot { margin-top:auto; padding-top:6px; }
      .cl-hint { margin-top:auto; }
      /* ---- tasks widget ---- */
      .tk-quick { display:flex; align-items:center; gap:2px; margin-bottom:5px; border:1px solid var(--border); border-radius:8px;
                  padding:1px 3px 1px 9px; background:var(--bg); flex-shrink:0; }
      .tk-quick:focus-within { border-color:var(--accent); }
      .tk-quick input { flex:1; min-width:0; border:none; outline:none; background:transparent; color:var(--text); font-size:11.5px; padding:5px 0; }
      .tk-quick input::placeholder { color:var(--text-dim); }
      .tk-quick .nb-iconbtn { height:22px; }
      .tk-row { display:flex; align-items:flex-start; gap:8px; padding:4px 4px 4px 2px; border-radius:8px; min-width:0; }
      .tk-row:hover { background:var(--hover); }
      .tk-chk { width:15px; height:15px; border-radius:5px; border:1.5px solid var(--text-dim); flex-shrink:0; margin-top:1px;
                cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;
                background:transparent; transition:background-color .12s ease, border-color .12s ease; }
      .tk-row.done .tk-chk { background:var(--accent); border-color:var(--accent); }
      .tk-chk svg { width:9px; height:9px; fill:none; stroke:#fff; stroke-width:2.6; stroke-linecap:round; stroke-linejoin:round; opacity:0; }
      .tk-row.done .tk-chk svg { opacity:1; }
      .tk-main { flex:1; min-width:0; }
      .tk-title { display:block; font-size:11.5px; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .tk-row.done .tk-title { text-decoration:line-through; color:var(--text-dim); }
      .tk-due { display:block; font-size:9.5px; color:var(--text-dim); margin-top:1px; }
      .tk-due.over { color:var(--danger); }
      .tk-del { border:none; background:transparent; color:var(--text-dim); cursor:pointer; font-size:13px; padding:1px 6px;
                border-radius:5px; flex-shrink:0; visibility:hidden; line-height:1.4; }
      .tk-row:hover .tk-del { visibility:visible; }
      .tk-del:hover { background:color-mix(in srgb, var(--danger) 12%, transparent); color:var(--danger); }
      .tk-empty { font-size:12px; color:var(--text-dim); line-height:1.6; padding:4px 2px 2px; }
      /* Narrow-window polish: the card internals tighten smoothly instead of
         colliding — a smaller clock face and tighter weather numbers.
         Combined with the early column step-downs and the ellipsizing
         header, nothing overflows or escapes its card at any width down to
         the window minimum. */
      @media (max-width: 900px) {
        #q { padding:12px 15px !important; font-size:13px !important; }
        .tmw-face svg { width:50px; height:50px; }
        .tmw-time { font-size:19px; }
        .wx-temp { font-size:20px; }
        .wx-icon svg { width:26px; height:26px; }
        .fk-card { width:20px; height:29px; font-size:16px; }
        .fk-card .fk-half span { font-size:16px; }
        .fk-card.fk-sec { width:16px; height:23px; font-size:13px; }
        .fk-card.fk-sec .fk-half span { font-size:13px; }
        .fk-colon { font-size:16px; }
      }
      @media (max-width: 760px) {
        .nb-dash { padding-bottom:86px; }
        /* the brand shrinks with the window: on a short/narrow viewport the
           hero must not eat the widget board's room */
        .nb-hero { padding-top:24px; }
        .nb-brandmark { width:30px; height:30px; border-width:2.5px; margin-bottom:9px; }
        .nb-wordmark { font-size:21px; }
        .wx-strip { gap:4px; }
        .tmw-now, .tmw-fliprow { gap:8px; }
        /* the flip pair steps down once more here: at two-grid columns a
           long date plus full-size cards could still crowd the row */
        .fk-card { width:18px; height:26px; font-size:14px; }
        .fk-card .fk-half span { font-size:14px; }
        .fk-card.fk-sec { width:14px; height:21px; font-size:12px; }
        .fk-card.fk-sec .fk-half span { font-size:12px; }
        .fk-colon { font-size:14px; }
        .fk-colon.fk-colon-sec { font-size:12px; }
      }
    </style>

    <div class="nb-hero">
      <div class="nb-brand">
        <span class="nb-brandmark" aria-hidden="true"></span>
        <div class="nb-wordmark">daybreak</div>
      </div>
      <div style="width:100%;max-width:500px;position:relative">
        <input type="search" id="q" placeholder="Search or enter address" autofocus
          style="width:100%;box-sizing:border-box;padding:13px 18px;border:1px solid var(--border);border-radius:999px;
                 font-size:14px;outline:none;color:var(--text);background:var(--panel);transition:border-color .12s ease,box-shadow .12s ease">
      </div>

      <div class="nb-hero-row" style="display:flex;gap:8px;margin-top:14px">
        <a href="daybreak://apps" style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--text-dim);text-decoration:none;
           border:1px solid var(--border);border-radius:999px;padding:6px 14px 6px 12px;transition:border-color .12s ease,color .12s ease"
           onmouseover="this.style.borderColor='var(--accent)';this.style.color='var(--text)'"
           onmouseout="this.style.borderColor='var(--border)';this.style.color='var(--text-dim)'">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <rect x="4" y="4" width="7" height="7" rx="1.3"/><rect x="13" y="4" width="7" height="7" rx="1.3"/>
            <rect x="4" y="13" width="7" height="7" rx="1.3"/><rect x="13" y="13" width="7" height="7" rx="1.3"/>
          </svg>
          Apps
        </a>
      </div>
    </div>

    <div class="nb-dash">
      <div class="nb-grid" id="nbGrid">
        <section class="nb-card nb-w nb-half" id="timeCard" data-widget="time" aria-label="Time">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Time</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn" id="tmwStyleBtn" title="Switch between the analog and the flip clock">
                <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M11 7.5h.01M15 7.5h.01M7 16.5h.01M11 16.5h.01M15 16.5h.01"/></svg>
              </button>
              <button class="nb-iconbtn nb-wsize" data-size="time" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="time" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="tmw-now" id="tmwAnalog">
            <div class="tmw-face" id="tmwFace" aria-hidden="true"></div>
            <div class="tmw-digital">
              <div class="tmw-time" id="tmwTime">--:--</div>
              <div class="tmw-date" id="tmwDate">&mdash;</div>
            </div>
          </div>
          <div class="tmw-fliprow" id="tmwFlip" style="display:none">
            <div id="tmwFlipClock" aria-hidden="true"></div>
            <div class="tmw-side">
              <div class="tmw-secline" id="tmwFlipDate">&mdash;</div>
              <div class="tmw-ampmline" id="tmwAmpm">&mdash;</div>
            </div>
          </div>
          <div class="tmw-rows" id="tmwRows"></div>
        </section>

        <section class="nb-card nb-w nb-half" id="wxCard" data-widget="weather" aria-label="Weather">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Weather</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn" id="wxUnitBtn" title="Switch between Celsius and Fahrenheit">&deg;C</button>
              <button class="nb-iconbtn" id="wxLocBtn" title="Change location">
                <svg viewBox="0 0 24 24"><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>
              </button>
              <button class="nb-iconbtn nb-wsize" data-size="weather" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="weather" title="Remove widget">&times;</button>
            </div>
          </div>
          <div id="wxBody">
            <div class="wx-msg">Detecting your location&hellip;</div>
          </div>
        </section>

        <section class="nb-card nb-w nb-half" id="curCard" data-widget="currency" aria-label="Currency">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Currency</div>
            <div style="display:flex;gap:2px">
              <a class="nb-iconbtn" href="daybreak://currency" title="Open the Currency app" style="text-decoration:none">
                <svg viewBox="0 0 24 24"><path d="M12 3v18M16 7.5c0-1.7-1.8-2.5-4-2.5s-4 .9-4 2.6c0 3.6 8 2 8 5.9 0 1.7-1.8 2.7-4 2.7s-4-1-4-2.7"/></svg>
              </a>
              <button class="nb-iconbtn nb-wsize" data-size="currency" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="currency" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="cw-body" id="cwBody">
            <div class="cw-msg">Loading rates&hellip;</div>
          </div>
          <div class="cw-foot">
            <a href="daybreak://currency">Open Currency</a>
          </div>
        </section>

        <section class="nb-card nb-w nb-half" id="trCard" data-widget="translate" aria-label="Translate">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Translate</div>
            <div style="display:flex;gap:2px">
              <a class="nb-iconbtn" href="daybreak://translate" title="Open the Translate app" style="text-decoration:none">
                <svg viewBox="0 0 24 24"><path d="M4 5h7M7.5 5c0 4.2-1.6 7.4-4.5 9.5"/><path d="M5.5 9.5c1.2 2.2 3.2 3.9 5.5 5"/><path d="M12.5 20l4-10 4 10M13.8 16.5h5.4"/></svg>
              </a>
              <button class="nb-iconbtn nb-wsize" data-size="translate" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="translate" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="tw-body" id="trWBody">
            <div class="tw-msg">Loading the translator&hellip;</div>
          </div>
          <div class="tw-foot">
            <a href="daybreak://translate">Open Translate</a>
          </div>
        </section>

        <section class="nb-card nb-w nb-half" id="recentCard" data-widget="recent" aria-label="Recently visited">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Recently visited</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn nb-wsize" data-size="recent" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="recent" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="rv-list" id="recentList"><div class="rv-empty">Pages you visit will appear here.</div></div>
        </section>

        <section class="nb-card nb-w nb-half" id="notesCard" data-widget="notes" aria-label="Recent notes">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Recent notes</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn nb-wsize" data-size="notes" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="notes" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="rn-list" id="notesWList"><div class="rn-empty">Documents you edit in the Notes app will appear here.</div></div>
          <div class="rn-foot">
            <a href="daybreak://notes">
              <svg viewBox="0 0 24 24"><rect x="4" y="4" width="12" height="16" rx="2"/><path d="M16 9h4v11a1.5 1.5 0 0 1-1.5 1.5H8"/><path d="M7.5 8.5h5M7.5 12h5M7.5 15.5h3"/></svg>
              Open Notes
            </a>
          </div>
        </section>

        <section class="nb-card nb-w nb-half" id="tasksCard" data-widget="tasks" aria-label="Tasks">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Tasks</div>
            <div style="display:flex;gap:2px">
              <a class="nb-iconbtn" href="daybreak://tasks" title="Open the Tasks app" style="text-decoration:none">
                <svg viewBox="0 0 24 24"><path d="M7 12.5l3.5 3.5L17 9.5"/></svg>
              </a>
              <button class="nb-iconbtn nb-wsize" data-size="tasks" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="tasks" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="tk-quick">
            <input type="text" id="tasksQuick" placeholder="Add a task&hellip;" aria-label="Add a task">
            <button class="nb-iconbtn" id="tasksQuickAdd" title="Add the task">
              <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
          <div class="tk-list" id="tasksWList"><div class="tk-empty">Nothing to do &mdash; add your first task above.</div></div>
        </section>

        <section class="nb-card nb-w nb-half" id="clipCard" data-widget="clip" aria-label="Clipboard history">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle">Clipboard history</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn nb-wsize" data-size="clip" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="clip" title="Remove widget">&times;</button>
            </div>
          </div>
          <div class="cl-list" id="clipWList"><div class="cl-empty">Nothing copied yet &mdash; copies made anywhere land here.</div></div>
          <div class="cl-hint">Click an entry to put it back on the clipboard.</div>
        </section>

        <section class="nb-card nb-w nb-half" id="tilesCard" data-widget="tiles" aria-label="Frequently visited">
          <div class="nb-cardhead" data-drag draggable="true" title="Drag to move this widget">
            <div class="nb-cardtitle" id="tilesLabel" style="display:none">Frequently visited</div>
            <div style="display:flex;gap:2px">
              <button class="nb-iconbtn nb-wsize" data-size="tiles" title="Switch between half and full width">
                <svg viewBox="0 0 24 24"><path class="nb-ws-in" d="M9.5 9.5L4 4M9.5 4v5.5H4M14.5 14.5L20 20M14.5 20v-5.5H20"/><path class="nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/></svg>
              </button>
              <button class="nb-iconbtn nb-wremove" data-remove="tiles" title="Remove widget">&times;</button>
            </div>
          </div>
          <div id="tiles"></div>
          <div id="restoreRow" style="display:none">
            <button class="icon-btn" id="restoreBtn" style="border:1px solid var(--border);border-radius:999px;padding:4px 12px;font-size:11px"></button>
          </div>
        </section>
      </div>

      <div class="nb-addrow">
        <button class="nb-addbtn" id="nbAddBtn">
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Add widget
        </button>
      </div>
    </div>

    <!-- The Background control lives at the BOTTOM of the page (1.6.0): a
         quiet fixed pill on the bottom edge, with its picker opening upward
         from it. White is the plain theme surface, Aurora the soft dawn
         gradient, Black a dark backdrop with light hero ink, and Custom
         picture opens the native image picker (the image is downscaled here
         and stored as a data URL in settings, so it follows the profile).
         The two layers above the dash are the crossfade pair: a change
         paints the new backdrop on the hidden layer and fades it in over
         the old one, so the switch glides instead of snapping. -->
    <div class="nb-bglayer" id="nbBgA" aria-hidden="true"></div>
    <div class="nb-bglayer" id="nbBgB" aria-hidden="true"></div>
    <div class="nb-bottom">
      <div class="nb-bottomwrap">
        <button id="nbBgBtn" aria-haspopup="true" aria-expanded="false">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
            <rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M3.5 15.5 9 10l6.5 6.5"/><circle cx="15.5" cy="8" r="1.6"/>
          </svg>
          Background
        </button>
        <div id="nbBgPop" role="menu" aria-label="Home background">
          <button class="nb-bg-opt" data-bg="white"><span class="nb-swatch nb-sw-white"></span>White</button>
          <button class="nb-bg-opt" data-bg="aurora"><span class="nb-swatch nb-sw-aurora"></span>Aurora</button>
          <button class="nb-bg-opt" data-bg="black"><span class="nb-swatch nb-sw-black"></span>Black</button>
          <button class="nb-bg-opt" data-bg="custom" id="nbBgCustomOpt"><span class="nb-swatch nb-sw-custom"></span>Custom picture&hellip;</button>
          <input type="file" id="nbBgFile" accept="image/*" style="display:none">
        </div>
      </div>
    </div>

    <div id="nbAddMenu" class="ctx-menu" style="display:none"></div>

    <div id="wxPop" class="wx-pop"></div>
    <div id="tileMenu" class="ctx-menu" style="display:none"></div>
    <div id="recentMenu" class="ctx-menu" style="display:none"></div>
    <div id="tileEditor" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:50">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:18px;width:340px;max-width:90vw;box-shadow:0 10px 34px rgba(0,0,0,.22)">
        <div style="font-size:13.5px;font-weight:600;margin-bottom:12px">Edit tile</div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Name</div>
        <input type="text" id="editName" style="width:100%;margin-bottom:10px" placeholder="Falls back to the URL when empty">
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">URL</div>
        <input type="text" id="editUrl" style="width:100%;margin-bottom:14px">
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="editCancel">Cancel</button>
          <button class="action" id="editSave">Save</button>
        </div>
      </div>
    </div>
  `;

  const script = `
    var engines = {
      google: 'https://www.google.com/search?q=',
      bing: 'https://www.bing.com/search?q=',
      duckduckgo: 'https://duckduckgo.com/?q='
    };
    var q = document.getElementById('q');
    q.addEventListener('focus', function () { q.style.borderColor = 'var(--accent)'; });
    q.addEventListener('blur', function () { q.style.borderColor = 'var(--border)'; });
    q.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var val = q.value.trim();
      if (!val) return;
      window.internalAPI.getSettings().then(function (settings) {
        var isUrl = /^[a-z][a-z0-9+.-]*:\\/\\//i.test(val) || /^[\\w-]+(\\.[\\w-]+)+(:\\d+)?(\\/.*)?$/i.test(val);
        location.href = isUrl
          ? (/^[a-z][a-z0-9+.-]*:\\/\\//i.test(val) ? val : 'https://' + val)
          : (engines[settings.searchEngine] || engines.google) + encodeURIComponent(val);
      });
    });

    function hueFor(str) {
      var h = 0;
      for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
      return h;
    }
    function tile(url, title, favicon, id) {
      var host = '';
      try { host = new URL(url).hostname.replace(/^www\\./, ''); } catch (e) { host = url; }
      var letter = (host[0] || '?').toUpperCase();
      var hue = hueFor(host);
      // Everything below is page-controlled — escape before it enters markup.
      var safeUrl = escapeHtml(url);
      var safeHost = escapeHtml(host);
      var safeTitle = escapeHtml(title || host);
      var safeLetter = escapeHtml(letter);
      var iconHtml = favicon
        ? '<img src="' + escapeHtml(favicon) + '" alt="" style="width:28px;height:28px;flex-shrink:0;border-radius:7px;object-fit:cover" onerror="this.remove()">'
        : '<div style="width:28px;height:28px;flex-shrink:0;border-radius:7px;display:flex;align-items:center;justify-content:center;' +
            'background:hsl(' + hue + ',55%,45%);color:#fff;font-size:12.5px;font-weight:600">' + safeLetter + '</div>';
      return '<a href="' + safeUrl + '" data-url="' + safeUrl + '" data-id="' + escapeHtml(id || '') + '" draggable="true" ' +
        'style="text-decoration:none;color:inherit;display:flex;align-items:center;gap:9px;' +
        'padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--panel);cursor:pointer;' +
        'transition:border-color .12s ease,transform .12s ease" ' +
        'onmouseover="this.style.borderColor=\\'var(--accent)\\';this.style.transform=\\'translateY(-1px)\\'" ' +
        'onmouseout="this.style.borderColor=\\'var(--border)\\';this.style.transform=\\'none\\'">' +
        iconHtml +
        '<div style="min-width:0"><div style="font-size:12px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + safeTitle + '</div>' +
        '<div style="font-size:10px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + safeHost + '</div></div></a>';
    }
    // ---- Frequently visited tiles ----
    // The grid is a FREQUENCY view, not a bookmark dump: main.js ranks
    // sites by how often they are actually visited (visit counts from the
    // persistent history) and boosts sites that are bookmarked — anywhere
    // in the bookmark tree, folders included — so a saved entry point still
    // shows even when it lives inside a folder and was only visited a few
    // times. One tile per site (origin), opening the page of that site the
    // user actually lands on most. Interactions mirror the bookmarks bar
    // chips: left click opens the site in this tab, middle click / Ctrl+click
    // open a background tab, right click opens a tile menu, and dragging
    // reorders the grid. Hiding is non-destructive — "Show hidden tiles"
    // brings everything back — and never deletes the underlying bookmark.
    var tileData = { frequent: [], bookmarks: [], settings: {} };
    var dragEl = null;

    function tileList() {
      var s = tileData.settings || {};
      var hidden = {};
      (s.hiddenTiles || []).forEach(function (u) { hidden[u] = true; });
      // The frequent list arrives score-ordered from main.js (visits +
      // bookmark boost, recency tie-break) and already capped; hiding
      // matches the tile's URL OR its whole site (origin) — the user hid
      // the site, not one page of it.
      var picked = (tileData.frequent || []).filter(function (t) {
        return !hidden[t.url] && !hidden[t.origin];
      });
      var pos = {};
      (s.tileOrder || []).forEach(function (u, i) { if (pos[u] === undefined) pos[u] = i; });
      picked.sort(function (a, b) {
        var ia = pos[a.url] === undefined ? 9999 : pos[a.url];
        var ib = pos[b.url] === undefined ? 9999 : pos[b.url];
        if (ia !== ib) return ia - ib;
        return 0; // Array.sort is stable: ties keep the score order from main.js
      });
      return picked;
    }

    function refreshTiles() {
      return Promise.all([window.internalAPI.getFrequentTiles(), window.internalAPI.getBookmarks(), window.internalAPI.getSettings()]).then(function (res) {
        tileData.frequent = Array.isArray(res[0]) ? res[0] : [];
        tileData.bookmarks = Array.isArray(res[1]) ? res[1] : [];
        tileData.settings = res[2] || {};
        renderTiles();
      });
    }

    function renderTiles() {
      var el = document.getElementById('tiles');
      var label = document.getElementById('tilesLabel');
      var restoreRow = document.getElementById('restoreRow');
      var picked = tileList();
      var hiddenCount = ((tileData.settings || {}).hiddenTiles || []).length;
      restoreRow.style.display = hiddenCount ? 'block' : 'none';
      if (hiddenCount) document.getElementById('restoreBtn').textContent = 'Show ' + hiddenCount + ' hidden tile' + (hiddenCount === 1 ? '' : 's');
      if (!picked.length) {
        label.style.display = hiddenCount ? 'block' : 'none';
        el.innerHTML = hiddenCount
          ? '<div style="font-size:12px;color:var(--text-dim);padding:4px 2px">All tiles are hidden. Use "Show hidden tiles" below to bring them back.</div>'
          : '<div style="font-size:12px;color:var(--text-dim);padding:4px 2px">Sites you visit the most will appear here.</div>';
        return;
      }
      label.style.display = 'block';
      el.innerHTML = '<div id="tilesGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px">' +
        picked.map(function (t) { return tile(t.url, t.title, t.favicon, t.bookmarkId); }).join('') + '</div>';
      wireTiles();
    }

    function wireTiles() {
      var grid = document.getElementById('tilesGrid');
      if (!grid) return;
      grid.querySelectorAll('a[data-url]').forEach(function (t) {
        var url = t.getAttribute('data-url');
        // Middle click and Ctrl/Cmd+click open a background tab, like the
        // bookmarks bar chips; a plain click keeps the link's own behavior.
        t.addEventListener('auxclick', function (e) {
          if (e.button === 1) { e.preventDefault(); window.internalAPI.openInTab(url, { background: true }); }
        });
        t.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); window.internalAPI.openInTab(url, { background: true }); }
        });
        t.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          openTileMenu(e.clientX, e.clientY, url, t.getAttribute('data-id'));
        });
        t.addEventListener('dragstart', function (e) {
          dragEl = t;
          t.style.opacity = '0.45';
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', url); } catch (err) { /* drag store can be unavailable early */ }
            // Marks this as the app's own reorder drag, so the link-drag
            // relay in tab-preload.js leaves it alone (a dropped tile must
            // reorder the grid, never open the site in a new tab).
            try { e.dataTransfer.setData('application/x-daybreak-reorder', '1'); } catch (err2) { /* same guard */ }
          }
        });
        t.addEventListener('dragend', function () {
          t.style.opacity = '';
          persistDomOrder();
        });
        t.addEventListener('dragover', function (e) {
          if (!dragEl || dragEl === t) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          var r = t.getBoundingClientRect();
          var before = (e.clientX - r.left) < r.width / 2;
          if (before && t.previousSibling !== dragEl) grid.insertBefore(dragEl, t);
          else if (!before && t.nextSibling !== dragEl) grid.insertBefore(dragEl, t.nextSibling);
        });
      });
    }

    // The drag gesture reorders the DOM live; on drop the visible order is
    // persisted (settings.tileOrder) and the grid re-renders from state, so
    // what is displayed is always exactly what was saved.
    function persistDomOrder() {
      var grid = document.getElementById('tilesGrid');
      dragEl = null;
      if (!grid) return;
      var urls = [];
      grid.querySelectorAll('a[data-url]').forEach(function (t) { urls.push(t.getAttribute('data-url')); });
      window.internalAPI.setTileOrder(urls).then(function (s) {
        tileData.settings = s || tileData.settings;
        renderTiles();
      });
    }

    // ---- Tile context menu ----
    var menuEl = document.getElementById('tileMenu');
    var menuCtx = { url: '', id: '' };
    function closeTileMenu() { menuEl.style.display = 'none'; }
    function openTileMenu(x, y, url, id) {
      menuCtx = { url: url, id: id };
      // "Edit tile…" only exists for tiles backed by a real bookmark (the
      // edit lands on that bookmark, keeping the bar and the star in sync);
      // a tile that exists purely because the user visits the site has no
      // bookmark to edit, so its menu is just open / background / hide.
      menuEl.innerHTML =
        '<div class="ctx-item" data-act="open">Open</div>' +
        '<div class="ctx-item" data-act="background">Open in background tab</div>' +
        (id ? '<div class="ctx-item" data-act="edit">Edit tile...</div>' : '') +
        '<div class="ctx-item" data-act="hide">Hide from New Tab</div>';
      menuEl.querySelectorAll('.ctx-item').forEach(function (item) {
        item.addEventListener('click', function () {
          var act = item.getAttribute('data-act');
          closeTileMenu();
          if (act === 'open') location.href = menuCtx.url;
          else if (act === 'background') window.internalAPI.openInTab(menuCtx.url, { background: true });
          else if (act === 'edit') openTileEditor(menuCtx.id, menuCtx.url);
          else if (act === 'hide') window.internalAPI.hideTile(menuCtx.url).then(function (s) { tileData.settings = s || tileData.settings; renderTiles(); });
        });
      });
      menuEl.style.display = 'block';
      var r = menuEl.getBoundingClientRect();
      menuEl.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
      menuEl.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    }

    // ---- Tile editor ----
    // Same conventions as the bookmarks bar's editor: the URL is resolved
    // by the main process with the address-bar rules, and an emptied name
    // falls back to the URL. The change lands on the underlying bookmark,
    // so the bookmarks bar and the star state stay in sync automatically.
    // (Tiles that are not backed by a bookmark never open this editor —
    // their context menu simply has no Edit entry.)
    var editorEl = document.getElementById('tileEditor');
    var editCtx = null;
    function closeTileEditor() { editorEl.style.display = 'none'; editCtx = null; }
    function openTileEditor(id, url) {
      var b = tileData.bookmarks.find(function (x) { return x.id === id && x.url === url; }) ||
              tileData.bookmarks.find(function (x) { return x.url === url; });
      if (!b) return;
      editCtx = b;
      document.getElementById('editName').value = b.title === b.url ? '' : (b.title || '');
      document.getElementById('editUrl').value = b.url;
      editorEl.style.display = 'flex';
      document.getElementById('editName').focus();
    }
    function saveTileEditor() {
      if (!editCtx) { closeTileEditor(); return; }
      window.internalAPI.updateBookmark(editCtx.id, {
        title: document.getElementById('editName').value,
        url: document.getElementById('editUrl').value
      }).then(function (list) {
        tileData.bookmarks = Array.isArray(list) ? list : tileData.bookmarks;
        closeTileEditor();
        renderTiles();
      });
    }

    // ---- Recently visited widget ----
    // A personal shortcut rail over the visit history: the newest real
    // page per URL, newest first, drag-to-reorder persisted locally. A
    // "Remove from list" hides the page from the moment it was removed —
    // visiting it again brings it back, which is the point of the widget.
    var recentOrder = [];
    var recentRemoved = {};
    try {
      recentOrder = JSON.parse(localStorage.getItem('nbRecentOrder') || '[]');
      if (!Array.isArray(recentOrder)) recentOrder = [];
      recentRemoved = JSON.parse(localStorage.getItem('nbRecentRemoved') || '{}');
      if (!recentRemoved || typeof recentRemoved !== 'object') recentRemoved = {};
    } catch (e) { recentOrder = []; recentRemoved = {}; }

    function relTime(ts) {
      var s = Math.max(1, Math.round((Date.now() - ts) / 1000));
      if (s < 60) return 'just now';
      var m = Math.round(s / 60);
      if (m < 60) return m + ' min ago';
      var h = Math.round(m / 60);
      if (h < 24) return h + ' h ago';
      var d = Math.round(h / 24);
      if (d < 7) return d + ' d ago';
      return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    function hostOf(url) {
      try { return new URL(url).hostname.replace(/^www\\./, ''); } catch (e) { return url; }
    }

    function renderRecent(list) {
      var el = document.getElementById('recentList');
      if (!list.length) {
        el.innerHTML = '<div class="rv-empty">Pages you visit will appear here.</div>';
        return;
      }
      el.innerHTML = list.map(function (it) {
        var host = hostOf(it.url);
        var safeUrl = escapeHtml(it.url);
        var hue = hueFor(host);
        var icon = it.favicon
          ? '<span class="rv-ic"><img src="' + escapeHtml(it.favicon) + '" alt="" onerror="this.remove()"></span>'
          : '<span class="rv-ic" style="background:hsl(' + hue + ',55%,45%)">' + escapeHtml((host[0] || '?').toUpperCase()) + '</span>';
        return '<a class="rv-row" href="' + safeUrl + '" data-url="' + safeUrl + '" draggable="true">' +
          icon +
          '<span class="rv-main"><span class="rv-title">' + escapeHtml(it.title || host) + '</span>' +
          '<span class="rv-sub">' + escapeHtml(host) + '</span></span>' +
          '<span class="rv-time">' + escapeHtml(relTime(it.timestamp)) + '</span></a>';
      }).join('');
      el.querySelectorAll('.rv-row').forEach(function (row) {
        var url = row.getAttribute('data-url');
        row.addEventListener('auxclick', function (e) {
          if (e.button === 1) { e.preventDefault(); window.internalAPI.openInTab(url, { background: true }); }
        });
        row.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); window.internalAPI.openInTab(url, { background: true }); }
        });
        row.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          openRecentMenu(e.clientX, e.clientY, url);
        });
        row.addEventListener('dragstart', function (e) {
          dragEl = row;
          row.classList.add('dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('application/x-daybreak-reorder', '1'); } catch (err) { /* cosmetic */ }
          }
        });
        row.addEventListener('dragend', function () {
          row.classList.remove('dragging');
          persistRecentOrder();
        });
        row.addEventListener('dragover', function (e) {
          if (!dragEl || dragEl === row || !dragEl.classList || !dragEl.classList.contains('rv-row')) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          var r = row.getBoundingClientRect();
          var before = (e.clientY - r.top) < r.height / 2;
          if (before && row.previousSibling !== dragEl) el.insertBefore(dragEl, row);
          else if (!before && row.nextSibling !== dragEl) el.insertBefore(dragEl, row.nextSibling);
        });
      });
    }

    function refreshRecent() {
      window.internalAPI.getHistory().then(function (rows) {
        if (!Array.isArray(rows)) return;
        // Newest real visit per URL, hidden entries (removed after their
        // last visit) filtered, then the manual order applied on top.
        var best = {};
        rows.forEach(function (r) {
          if (!r || !/^https?:\\/\\//i.test(String(r.url || ''))) return;
          if (recentRemoved[r.url] && r.timestamp <= recentRemoved[r.url]) return;
          if (!best[r.url] || r.timestamp > best[r.url].timestamp) best[r.url] = r;
        });
        var list = Object.keys(best).map(function (u) { return best[u]; });
        var pos = {};
        recentOrder.forEach(function (u, i) { if (pos[u] === undefined) pos[u] = i; });
        list.sort(function (a, b) {
          var ia = pos[a.url] === undefined ? 9999 : pos[a.url];
          var ib = pos[b.url] === undefined ? 9999 : pos[b.url];
          if (ia !== ib) return ia - ib;
          return b.timestamp - a.timestamp; // newer first among unordered
        });
        renderRecent(list.slice(0, 8));
      }).catch(function () { /* the empty state stays */ });
    }

    // ---- Recent notes widget ----
    // The Notes app's document list, newest first. Rows deep-link into the
    // app (?doc=<id> opens that exact document) and the list re-renders
    // itself from the store broadcast whenever a note changes anywhere —
    // the widget holds no state of its own, so a sync is one IPC read.
    var NOTE_COUNT = 6;
    function relTime(ts) {
      var d = Date.now() - Number(ts || 0);
      if (d < 60e3) return 'just now';
      if (d < 3600e3) return Math.floor(d / 60e3) + 'm ago';
      if (d < 86400e3) return Math.floor(d / 3600e3) + 'h ago';
      if (d < 7 * 86400e3) return Math.floor(d / 86400e3) + 'd ago';
      var dt = new Date(Number(ts));
      return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    function refreshNotesWidget() {
      var el = document.getElementById('notesWList');
      if (!el) return;
      window.internalAPI.getNotes().then(function (docs) {
        if (!Array.isArray(docs)) return;
        if (!docs.length) {
          el.innerHTML = '<div class="rn-empty">No documents yet &mdash; <a href="daybreak://notes">open the Notes app</a> to write one.</div>';
          return;
        }
        el.innerHTML = docs.slice(0, NOTE_COUNT).map(function (d) {
          return '<a class="rn-row" href="daybreak://notes?doc=' + encodeURIComponent(d.id || '') + '">' +
            '<span class="rn-ic"><svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 15.5h6M9 8.5h2.5"/></svg></span>' +
            '<span class="rn-main"><span class="rn-title">' + escapeHtml(d.title || 'Untitled document') + '</span></span>' +
            '<span class="rn-time">' + escapeHtml(relTime(d.updatedAt)) + '</span>' +
            '</a>';
        }).join('');
      }).catch(function () { /* the empty state stays */ });
    }

    // ---- Clipboard history widget ----
    // The store the Clipboard history app serves (main.js watches the
    // system clipboard): newest first, click copies the entry back to the
    // clipboard. Re-renders from the store broadcast, no polling of its own.
    var CLIP_COUNT = 7;
    function refreshClipWidget() {
      var el = document.getElementById('clipWList');
      if (!el) return;
      window.internalAPI.getClipboard().then(function (items) {
        if (!Array.isArray(items)) return;
        if (!items.length) {
          el.innerHTML = '<div class="cl-empty">Nothing copied yet &mdash; copies made anywhere land here.</div>';
          return;
        }
        el.innerHTML = items.slice(0, CLIP_COUNT).map(function (it) {
          return '<div class="cl-row" data-id="' + escapeHtml(it.id || '') + '" title="Copy this entry to the clipboard">' +
            '<span class="cl-txt">' + escapeHtml(String(it.text || '').slice(0, 400)) + '</span>' +
            '<span class="cl-time">' + escapeHtml(relTime(it.timestamp)) + '</span>' +
            '</div>';
        }).join('');
        el.querySelectorAll('.cl-row').forEach(function (row) {
          row.addEventListener('click', function () {
            window.internalAPI.copyClipboardItem(row.getAttribute('data-id')).then(function (res) {
              showToast(res && res.ok ? 'Copied \u2014 paste it anywhere' : ((res && res.error) || 'That copy is gone'));
            }).catch(function () { showToast('Could not copy that entry'); });
          });
        });
      }).catch(function () { /* the empty state stays */ });
    }

    // ---- Tasks widget ----
    // The open items of the Tasks app (daybreak://tasks). The list lives in
    // the MAIN process's shared store — daybreak:// pages are separate
    // origins, so this page's localStorage could never carry it between the
    // two (the old storage-event wiring silently showed each page only its
    // own writes) — and every change, made here or in the app, is pushed
    // back with the new value attached. Open tasks only — finished work
    // stays in the app until "Clear completed".
    var taskList = [];
    function taskId() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
    function fmtTaskDue(ts) {
      var d = new Date(ts);
      var today = new Date();
      var dayMs = 24 * 60 * 60 * 1000;
      var midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      if (ts < midnight) return { label: 'Overdue \u00b7 ' + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), over: true };
      if (ts < midnight + dayMs) return { label: 'Today', over: false };
      if (ts < midnight + 2 * dayMs) return { label: 'Tomorrow', over: false };
      return { label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), over: false };
    }
    function renderTasksWidget() {
      var el = document.getElementById('tasksWList');
      if (!el) return;
      var open = taskList.filter(function (t) { return !t.done; });
      open.sort(function (a, b) {
        var da = a.due || Infinity, db = b.due || Infinity;
        if (da !== db) return da - db;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      if (!open.length) {
        el.innerHTML = '<div class="tk-empty">Nothing to do &mdash; add your first task above.</div>';
        return;
      }
      el.innerHTML = open.slice(0, 8).map(function (t) {
        var due = t.due ? fmtTaskDue(t.due) : null;
        return '<div class="tk-row" data-id="' + escapeHtml(t.id) + '">' +
          '<button class="tk-chk" data-chk="' + escapeHtml(t.id) + '" title="Mark done">' +
            '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>' +
          '<span class="tk-main"><span class="tk-title">' + escapeHtml(t.title || 'Untitled task') + '</span>' +
          (due ? '<span class="tk-due' + (due.over ? ' over' : '') + '">' + escapeHtml(due.label) + '</span>' : '') +
          '</span>' +
          '<button class="tk-del" data-del="' + escapeHtml(t.id) + '" title="Delete task">&times;</button>' +
          '</div>';
      }).join('');
      el.querySelectorAll('button[data-chk]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var t = taskList.find(function (x) { return x.id === btn.getAttribute('data-chk'); });
          if (!t) return;
          t.done = true;
          t.doneAt = Date.now();
          saveTasks(taskList);
        });
      });
      el.querySelectorAll('button[data-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          saveTasks(taskList.filter(function (x) { return x.id !== btn.getAttribute('data-del'); }));
        });
      });
    }
    function saveTasks(list) {
      taskList = Array.isArray(list) ? list : [];
      dbStoreSet('dbTasks', taskList);
      renderTasksWidget();
    }
    function quickAddTask() {
      var input = document.getElementById('tasksQuick');
      var title = (input.value || '').trim();
      if (!title) return;
      taskList.unshift({ id: taskId(), title: title.slice(0, 300), done: false, createdAt: Date.now(), due: 0 });
      saveTasks(taskList);
      input.value = '';
      input.focus();
    }
    document.getElementById('tasksQuickAdd').addEventListener('click', quickAddTask);
    document.getElementById('tasksQuick').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); quickAddTask(); }
    });
    // The Tasks app (another document) changed the shared list — the main
    // process pushes the new value here the moment it happens.
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbTasks') {
        taskList = Array.isArray(e.detail.value) ? e.detail.value : [];
        renderTasksWidget();
      }
    });
    dbStoreGet('dbTasks', function (v) {
      taskList = Array.isArray(v) ? v : [];
      // One-time upgrade: tasks saved under THIS page's own localStorage by
      // an older build move into the shared store (deduped by id — the Tasks
      // app runs the same migration on its side) and the legacy key drops.
      if (!taskList.length) {
        try {
          var legacy = JSON.parse(localStorage.getItem('dbTasks') || '[]');
          if (Array.isArray(legacy) && legacy.length) {
            var seen = {};
            taskList.forEach(function (t) { if (t && t.id) seen[t.id] = 1; });
            legacy.forEach(function (t) { if (t && t.id && !seen[t.id]) { taskList.push(t); seen[t.id] = 1; } });
            dbStoreSet('dbTasks', taskList);
          }
        } catch (e2) { /* nothing to migrate */ }
      }
      try { localStorage.removeItem('dbTasks'); } catch (e3) { /* cosmetic */ }
      renderTasksWidget();
    });
    renderTasksWidget();

    function persistRecentOrder() {
      var el = document.getElementById('recentList');
      dragEl = null;
      if (!el) return;
      var urls = [];
      el.querySelectorAll('.rv-row').forEach(function (r) { urls.push(r.getAttribute('data-url')); });
      recentOrder = urls;
      try { localStorage.setItem('nbRecentOrder', JSON.stringify(recentOrder)); } catch (e) { /* session-only then */ }
    }

    var recentMenu = document.getElementById('recentMenu');
    var recentCtxUrl = '';
    function closeRecentMenu() { recentMenu.style.display = 'none'; }
    function openRecentMenu(x, y, url) {
      recentCtxUrl = url;
      recentMenu.innerHTML =
        '<div class="ctx-item" data-act="open">Open</div>' +
        '<div class="ctx-item" data-act="background">Open in background tab</div>' +
        '<div class="ctx-item" data-act="remove">Remove from list</div>';
      recentMenu.querySelectorAll('.ctx-item').forEach(function (item) {
        item.addEventListener('click', function () {
          var act = item.getAttribute('data-act');
          closeRecentMenu();
          if (act === 'open') location.href = recentCtxUrl;
          else if (act === 'background') window.internalAPI.openInTab(recentCtxUrl, { background: true });
          else if (act === 'remove') {
            recentRemoved[recentCtxUrl] = Date.now();
            try { localStorage.setItem('nbRecentRemoved', JSON.stringify(recentRemoved)); } catch (e) { /* session-only */ }
            refreshRecent();
          }
        });
      });
      recentMenu.style.display = 'block';
      var r = recentMenu.getBoundingClientRect();
      recentMenu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
      recentMenu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    }

    // ---- Weather widget ----
    // Data comes from main.js's cached IPC (Open-Meteo for forecasts and
    // place search, IP geolocation for the automatic first location), so
    // the widget itself only renders: one location picked from the saved
    // list, current conditions, the next five hours and a three-day
    // outlook. The saved list, the picked place and the unit live in the
    // MAIN process's shared store ('dbWeather', one atomic object) —
    // daybreak:// pages are separate origins, so the old per-page
    // localStorage keys could never carry a place added in the Weather app
    // over to this widget. The store push re-renders the widget from either
    // side, deduped by a signature of the loaded config so this page's own
    // save echo never triggers a second fetch.
    var wx = { locs: [], cur: 0, unit: 'c' };
    var wxLoadedSig = '';
    function wxApplyConf(c) {
      if (!c || typeof c !== 'object') return;
      wx.locs = Array.isArray(c.locs) ? c.locs : [];
      wx.cur = parseInt(c.cur, 10) || 0;
      if (wx.cur >= wx.locs.length) wx.cur = Math.max(0, wx.locs.length - 1);
      wx.unit = c.unit === 'f' ? 'f' : 'c';
      var ub = document.getElementById('wxUnitBtn');
      if (ub) ub.textContent = wx.unit === 'c' ? '\u00b0C' : '\u00b0F';
    }
    function wxSig() {
      var p = wxCur();
      return wx.unit + '|' + wx.cur + '|' + (p ? p.name + ',' + (Math.round(p.lat * 1000) / 1000) + ',' + (Math.round(p.lon * 1000) / 1000) : '-');
    }
    function wxSave() {
      dbStoreSet('dbWeather', { locs: wx.locs, cur: wx.cur, unit: wx.unit });
    }
    function wxCur() { return wx.locs[wx.cur] || wx.locs[0] || null; }

    // WMO weather interpretation codes (Open-Meteo) → label + icon kind.
    function wxLabel(code) {
      var L = { 0:'Clear sky',1:'Mainly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Rime fog',
        51:'Light drizzle',53:'Drizzle',55:'Dense drizzle',56:'Freezing drizzle',57:'Freezing drizzle',
        61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',
        71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',
        80:'Light showers',81:'Showers',82:'Violent showers',85:'Snow showers',86:'Heavy snow showers',
        95:'Thunderstorm',96:'Thunderstorm, hail',99:'Thunderstorm, hail' };
      return L[code] || 'Cloudy';
    }
    function wxKind(code) {
      if (code === 0) return 'clear';
      if (code === 1 || code === 2) return 'partly';
      if (code === 3) return 'cloud';
      if (code === 45 || code === 48) return 'fog';
      if (code >= 51 && code <= 57) return 'drizzle';
      if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
      if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
      if (code >= 95) return 'thunder';
      return 'cloud';
    }
    function wxSvg(kind, day) {
      var sun = '<circle cx="12" cy="12" r="4.2"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>';
      var moon = '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>';
      var cloud = '<path d="M6.5 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 16.5 9a3.9 3.9 0 0 1 1 7.7"/>';
      var drops = function (n) {
        var s = '';
        for (var i = 0; i < n; i++) s += '<path d="M' + (8 + i * 3.6) + ' 19l1-2.4" stroke-width="1.7"/>';
        return s;
      };
      var flakes = '<path d="M8 19.6h.01M11.6 19.6h.01M15.2 19.6h.01" stroke-width="2.4"/>';
      var bolt = '<path d="M12.6 13.5l-2.4 4.2h2.8l-1.6 3.8"/>';
      if (kind === 'clear') return '<svg viewBox="0 0 24 24">' + (day ? sun : moon) + '</svg>';
      if (kind === 'partly') return '<svg viewBox="0 0 24 24">' + (day ? '<circle cx="8.4" cy="7.4" r="2.9"/><path d="M8.4 2.6v1.4M3.6 7.4h-1.4M4.9 3.9l1 1M13.3 3.9l-1 1" stroke-width="1.6"/>' : '<path d="M18.6 8.2a5 5 0 0 1-4.4-4.4A4.6 4.6 0 1 0 18.6 8.2z"/>') + cloud + '</svg>';
      if (kind === 'cloud') return '<svg viewBox="0 0 24 24">' + cloud + '</svg>';
      if (kind === 'fog') return '<svg viewBox="0 0 24 24">' + cloud + '<path d="M5 20.2h14M7 22h10" stroke-width="1.6"/></svg>';
      if (kind === 'drizzle') return '<svg viewBox="0 0 24 24">' + cloud + drops(3) + '</svg>';
      if (kind === 'rain') return '<svg viewBox="0 0 24 24">' + cloud + '<path d="M8 18.6l1.4-3.4M12 20l1.4-3.4M16 18.6l1.4-3.4" stroke-width="1.7"/></svg>';
      if (kind === 'snow') return '<svg viewBox="0 0 24 24">' + cloud + flakes + '</svg>';
      if (kind === 'thunder') return '<svg viewBox="0 0 24 24">' + cloud + bolt + '</svg>';
      return '<svg viewBox="0 0 24 24">' + cloud + '</svg>';
    }

    function wxLoading() {
      var el = document.getElementById('wxBody');
      el.innerHTML = '<div class="wx-place">' + escapeHtml(wxCur() ? wxCur().name : 'Detecting your location&hellip;') + '</div>' +
        '<div class="wx-skel"><i></i><i></i><i></i></div>';
    }
    function wxError(msg, retryLabel) {
      var el = document.getElementById('wxBody');
      el.innerHTML = '<div class="wx-msg">' + escapeHtml(msg) + '</div>' +
        '<div style="display:flex;gap:8px;margin-top:6px">' +
        '<button class="nb-iconbtn" id="wxRetry" style="border:1px solid var(--border);border-radius:999px;height:28px;padding:0 12px">' + escapeHtml(retryLabel || 'Retry') + '</button>' +
        '<button class="nb-iconbtn" id="wxPick" style="border:1px solid var(--border);border-radius:999px;height:28px;padding:0 12px">Choose a city</button>' +
        '</div>';
      document.getElementById('wxRetry').addEventListener('click', wxLoad);
      document.getElementById('wxPick').addEventListener('click', function (e) { openWxPop(e); });
    }

    function renderWeather(data) {
      var c = data && data.current;
      if (!c) { wxError('Weather is not available for this place right now.'); return; }
      var kind = wxKind(c.weather_code), day = c.is_day !== 0;
      var deg = wx.unit === 'f' ? '&deg;F' : '&deg;C';
      var windUnit = wx.unit === 'f' ? 'mph' : 'km/h';
      var el = document.getElementById('wxBody');
      var hourly = '';
      try {
        var times = data.hourly && data.hourly.time ? data.hourly.time : [];
        var idx = times.indexOf(String(c.time || ''));
        if (idx < 0) {
          for (var t = 0; t < times.length; t++) { if (times[t] > String(c.time || '')) { idx = t; break; } }
        }
        if (idx >= 0) {
          var cells = '';
          for (var i = idx; i < Math.min(times.length, idx + 5); i++) {
            var hh = String(times[i]).slice(11, 16);
            cells += '<div class="wx-h"><b>' + escapeHtml(i === idx ? 'Now' : hh) + '</b>' +
              wxSvg(wxKind(data.hourly.weather_code[i]), 1) +
              '<i>' + Math.round(data.hourly.temperature_2m[i]) + '&deg;</i></div>';
          }
          if (cells) hourly = '<div class="wx-strip">' + cells + '</div>';
        }
      } catch (e) { hourly = ''; }
      var days = '';
      try {
        var dts = data.daily && data.daily.time ? data.daily.time : [];
        var names = ['Today', 'Tomorrow'];
        for (var d = 0; d < Math.min(3, dts.length); d++) {
          var dn = d < names.length ? names[d] : new Date(dts[d] + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
          days += '<div class="wx-day"><span>' + escapeHtml(dn) + '</span>' +
            wxSvg(wxKind(data.daily.weather_code[d]), 1) +
            '<span class="wx-hl2">' + Math.round(data.daily.temperature_2m_max[d]) + '&deg; / ' + Math.round(data.daily.temperature_2m_min[d]) + '&deg;</span></div>';
        }
        if (days) days = '<div class="wx-days">' + days + '</div>';
      } catch (e2) { days = ''; }
      el.innerHTML =
        '<div class="wx-place">' + escapeHtml(wxCur() ? wxCur().name : '') + '</div>' +
        '<div class="wx-now">' +
          '<span class="wx-icon">' + wxSvg(kind, day) + '</span>' +
          '<span class="wx-temp">' + Math.round(c.temperature_2m) + '<sup>' + deg + '</sup></span>' +
          '<span class="wx-condbox"><span class="wx-cond">' + escapeHtml(wxLabel(c.weather_code)) + '</span>' +
          '<span class="wx-hl">H ' + Math.round(data.daily && data.daily.temperature_2m_max ? data.daily.temperature_2m_max[0] : c.temperature_2m) + '&deg; &middot; L ' + Math.round(data.daily && data.daily.temperature_2m_min ? data.daily.temperature_2m_min[0] : c.temperature_2m) + '&deg;</span></span>' +
        '</div>' +
        '<div class="wx-meta">' +
          '<span>Feels <b>' + Math.round(c.apparent_temperature) + '&deg;</b></span>' +
          '<span>Humidity <b>' + Math.round(c.relative_humidity_2m) + '%</b></span>' +
          '<span>Wind <b>' + Math.round(c.wind_speed_10m) + ' ' + windUnit + '</b></span>' +
        '</div>' +
        hourly + days;
    }

    function wxLoad() {
      var loc = wxCur();
      if (!loc) { wxDetect(true); return; }
      wxLoadedSig = wxSig(); // dedupes the store echo against this very fetch
      wxLoading();
      window.internalAPI.weatherCurrent(loc.lat, loc.lon, wx.unit).then(function (res) {
        if (res && res.ok) renderWeather(res.data);
        else wxError('Weather is not available right now — check the connection.');
      }).catch(function () { wxError('Weather is not available right now — check the connection.'); });
    }

    function wxDetect(openPickerAfter) {
      var el = document.getElementById('wxBody');
      el.innerHTML = '<div class="wx-msg">Detecting your location&hellip;</div>';
      window.internalAPI.weatherLocate().then(function (res) {
        if (res && res.ok && res.place) {
          // Reuse an identical saved place instead of stacking duplicates.
          var hit = wx.locs.findIndex(function (l) { return Math.abs(l.lat - res.place.lat) < 0.05 && Math.abs(l.lon - res.place.lon) < 0.05; });
          if (hit === -1) { wx.locs.push(res.place); hit = wx.locs.length - 1; }
          wx.cur = hit;
          wxSave();
          wxLoad();
          if (openPickerAfter) renderWxPop('');
        } else {
          wxError('Could not detect your location automatically. Search for your city below.');
          if (openPickerAfter) renderWxPop('');
        }
      }).catch(function () {
        wxError('Could not detect your location automatically. Search for your city below.');
        if (openPickerAfter) renderWxPop('');
      });
    }

    document.getElementById('wxUnitBtn').addEventListener('click', function () {
      wx.unit = wx.unit === 'c' ? 'f' : 'c';
      wxSave();
      this.textContent = wx.unit === 'c' ? '\\u00b0C' : '\\u00b0F';
      wxLoad();
    });
    document.getElementById('wxUnitBtn').textContent = wx.unit === 'c' ? '\\u00b0C' : '\\u00b0F';

    // ---- location picker popover ----
    var wxPop = document.getElementById('wxPop');
    var wxSearchTimer = null;
    function closeWxPop() { wxPop.style.display = 'none'; }
    function openWxPop() {
      renderWxPop('');
      var btn = document.getElementById('wxLocBtn').getBoundingClientRect();
      wxPop.style.display = 'block';
      var r = wxPop.getBoundingClientRect();
      // Absolute positioning measures from the document origin, but
      // getBoundingClientRect() measures from the viewport — add the
      // current scroll offsets so the card lands exactly under the button
      // and then travels with the page when it scrolls.
      var left = Math.min(btn.left + window.scrollX, window.innerWidth + window.scrollX - r.width - 10);
      var top = btn.bottom + window.scrollY + 6;
      // When the card would reach past the document's bottom edge, flip it
      // above the button instead (it clamps against the document top).
      if (top + r.height > document.documentElement.scrollHeight - 8) {
        top = Math.max(8, btn.top + window.scrollY - r.height - 6);
      }
      wxPop.style.left = Math.max(8, left) + 'px';
      wxPop.style.top = top + 'px';
      var inp = wxPop.querySelector('input');
      if (inp) inp.focus();
    }
    function renderWxPop(q) {
      var rows = '';
      wx.locs.forEach(function (l, i) {
        rows += '<div class="wx-row' + (i === wx.cur ? ' cur' : '') + '" data-i="' + i + '">' +
          '<span class="wx-rmain"><span>' + escapeHtml(l.name) + '</span></span>' +
          (l.auto ? '<span style="font-size:9.5px;color:var(--text-dim);border:1px solid var(--border);border-radius:999px;padding:1px 7px;flex-shrink:0">Auto</span>' : '') +
          '<button class="wx-rdel" data-del="' + i + '" title="Remove">&times;</button></div>';
      });
      var body = rows
        ? '<div class="wx-poplist" id="wxSaved">' + rows + '</div>'
        : '<div class="wx-msg">No saved places yet. Search for a city below, or use your current location.</div>';
      wxPop.innerHTML =
        '<input type="search" placeholder="Search any city worldwide&hellip;" value="' + escapeHtml(q || '') + '" aria-label="Search for a city">' +
        '<div class="wx-poplist" id="wxResults"></div>' + body +
        '<div class="wx-popfoot"><button id="wxDetectBtn">Use my location</button><button id="wxCloseBtn">Done</button></div>';
      var inp = wxPop.querySelector('input');
      inp.addEventListener('input', function () {
        if (wxSearchTimer) clearTimeout(wxSearchTimer);
        var val = inp.value.trim();
        wxSearchTimer = setTimeout(function () { wxSearch(val); }, 380);
      });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeWxPop(); });
      wxPop.querySelectorAll('.wx-row').forEach(function (row) {
        row.addEventListener('click', function (e) {
          if (e.target.closest('.wx-rdel')) return;
          wx.cur = parseInt(row.getAttribute('data-i'), 10) || 0;
          wxSave();
          closeWxPop();
          wxLoad();
        });
      });
      wxPop.querySelectorAll('.wx-rdel').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var i = parseInt(btn.getAttribute('data-del'), 10);
          wx.locs.splice(i, 1);
          if (wx.cur >= wx.locs.length) wx.cur = Math.max(0, wx.locs.length - 1);
          wxSave();
          if (!wx.locs.length) { closeWxPop(); wxDetect(false); }
          else { renderWxPop(''); wxLoad(); }
        });
      });
      wxPop.querySelector('#wxDetectBtn').addEventListener('click', function () { closeWxPop(); wxDetect(false); });
      wxPop.querySelector('#wxCloseBtn').addEventListener('click', closeWxPop);
    }
    function wxSearch(q) {
      var box = document.getElementById('wxResults');
      if (!box) return;
      if (!q) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="wx-msg">Searching&hellip;</div>';
      window.internalAPI.weatherGeocode(q).then(function (res) {
        if (!box.isConnected) return;
        var list = res && res.ok && Array.isArray(res.results) ? res.results : [];
        if (!list.length) { box.innerHTML = '<div class="wx-msg">No place found for "' + escapeHtml(q) + '".</div>'; return; }
        box.innerHTML = list.map(function (r, i) {
          var sub = [r.admin1, r.country].filter(Boolean).join(', ');
          return '<div class="wx-row" data-ri="' + i + '"><span class="wx-rmain"><span>' + escapeHtml(r.name) + '</span>' +
            (sub ? '<span class="wx-rsub">' + escapeHtml(sub) + '</span>' : '') + '</span></div>';
        }).join('');
        box.querySelectorAll('.wx-row').forEach(function (row) {
          row.addEventListener('click', function () {
            var r = list[parseInt(row.getAttribute('data-ri'), 10)];
            if (!r) return;
            var place = { name: r.name + (r.country ? ', ' + r.country : ''), lat: r.latitude, lon: r.longitude };
            var hit = wx.locs.findIndex(function (l) { return Math.abs(l.lat - place.lat) < 0.05 && Math.abs(l.lon - place.lon) < 0.05; });
            if (hit === -1) { wx.locs.push(place); hit = wx.locs.length - 1; }
            wx.cur = hit;
            wxSave();
            closeWxPop();
            wxLoad();
          });
        });
      }).catch(function () {
        if (box.isConnected) box.innerHTML = '<div class="wx-msg">Search is not available right now.</div>';
      });
    }
    document.getElementById('wxLocBtn').addEventListener('click', function (e) {
      if (wxPop.style.display === 'block') { closeWxPop(); return; }
      openWxPop();
    });
    document.addEventListener('mousedown', function (e) {
      if (wxPop.style.display === 'block' && !wxPop.contains(e.target) && !e.target.closest('#wxLocBtn')) closeWxPop();
    });
    window.addEventListener('blur', closeWxPop);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeWxPop(); });

    // Refresh the open weather widget every 10 minutes while its page is
    // actually visible AND the widget is actually on the board; a hidden
    // New Tab tab (or a removed Weather widget) skips the fetch entirely.
    function wxCardShown() {
      var c = document.getElementById('wxCard');
      return !!(c && c.style.display !== 'none');
    }
    setInterval(function () {
      if (document.hidden || !wxCur() || !wxCardShown()) return;
      wxLoad();
    }, 10 * 60 * 1000);

    // The Weather app (another document) changed the shared config — a place
    // added there, a unit flip, a re-pick — lands here with the new value and
    // the widget re-fetches (skipped when the echo merely repeats what this
    // page just loaded).
    document.addEventListener('dbstore', function (e) {
      if (!e.detail || e.detail.key !== 'dbWeather') return;
      wxApplyConf(e.detail.value);
      if (wxCardShown() && wxSig() !== wxLoadedSig) wxLoad();
    });
    dbStoreGet('dbWeather', function (v) {
      if (v) wxApplyConf(v);
      else {
        // One-time upgrade: the per-page localStorage keys an older build
        // used move into the shared store, so the Weather app sees them.
        try {
          var legacy = {
            locs: JSON.parse(localStorage.getItem('nbWxLocs') || '[]'),
            cur: parseInt(localStorage.getItem('nbWxCur') || '0', 10) || 0,
            unit: localStorage.getItem('nbWxUnit') === 'f' ? 'f' : 'c'
          };
          if (Array.isArray(legacy.locs) && legacy.locs.length) { wxApplyConf(legacy); dbStoreSet('dbWeather', legacy); }
        } catch (e2) { /* nothing to migrate */ }
      }
      try {
        localStorage.removeItem('nbWxLocs');
        localStorage.removeItem('nbWxCur');
        localStorage.removeItem('nbWxUnit');
      } catch (e3) { /* cosmetic */ }
      // The initial fetch waits for the config on purpose: a first-run
      // detection must never race the saved place list another page holds —
      // otherwise detection could overwrite it before it was even applied.
      if (!wxCur()) { if (wxCardShown()) wxDetect(false); }
      else if (wxCardShown() && wxSig() !== wxLoadedSig) wxLoad();
    });

    // ---- Home background (1.6.0, the bottom-pill picker + crossfade) ----
    // The page's own backdrop picker, persisted in the global settings (not
    // this page's localStorage) so every new tab opens the same way and the
    // choice follows the profile. White = the plain theme surface, Aurora =
    // a fixed soft gradient, Black = a dark base with light hero ink, and
    // Custom lays the uploaded picture under everything (the picture is
    // downscaled HERE before it is stored, so settings.json stays small).
    // ---- backdrop painting (two crossfade layers) ----
    // The backdrop is painted by two fixed layers (#nbBgA / #nbBgB): the
    // active one shows, and a change paints the NEW backdrop on the hidden
    // layer and crossfades it in over the old one — White→Black glides
    // instead of snapping. The first application (before the page has ever
    // shown a backdrop) is instant, no pointless fade from nothing. The
    // body classes still flip alongside, driving the light-ink overrides
    // and the base color beneath the layers.
    var nbBgLayerId = null;   // which layer is showing: 'A', 'B', or null (nothing yet)
    var nbBgStyle = '';       // the style string the active layer carries
    function nbBgStyleFor(b, custom) {
      if (b === 'aurora') return 'radial-gradient(900px 520px at 12% -8%, rgba(232,179,75,.20), transparent 60%), radial-gradient(1100px 640px at 88% 12%, rgba(96,165,250,.16), transparent 62%), radial-gradient(900px 600px at 50% 108%, rgba(45,212,191,.12), transparent 58%)';
      if (b === 'black') return '#0b0c10';
      if (b === 'custom') return custom ? 'url("' + custom + '")' : '';
      return 'var(--bg)'; // white: the plain theme surface (theme-aware in private windows too)
    }
    function nbApplyBackground(s) {
      var b = (s && typeof s.homeBackground === 'string') ? s.homeBackground : 'white';
      var custom = (s && typeof s.homeBackgroundCustom === 'string') ? s.homeBackgroundCustom : '';
      if (b === 'custom' && !custom) b = 'white';
      document.body.classList.remove('nb-bg-white', 'nb-bg-aurora', 'nb-bg-black', 'nb-bg-custom');
      document.body.classList.add('nb-bg-' + b);
      if (b === 'custom') document.body.style.backgroundImage = 'url("' + custom + '")';
      else document.body.style.backgroundImage = '';
      var style = nbBgStyleFor(b, custom);
      var a = document.getElementById('nbBgA'), c = document.getElementById('nbBgB');
      if (nbBgLayerId === null || style === nbBgStyle) {
        // First paint (or the same backdrop re-applied by a store push):
        // put it on the active layer with no transition at all.
        var el = nbBgLayerId === 'B' ? c : a;
        el.style.transition = 'none';
        el.style.background = style;
        el.style.opacity = '';
        el.classList.add('show');
        void el.offsetWidth;
        el.style.transition = '';
        (el === a ? c : a).classList.remove('show');
        nbBgLayerId = (el === a) ? 'A' : 'B';
        nbBgStyle = style;
      } else {
        // A real change: paint the hidden layer with the new backdrop and
        // crossfade the pair (.5s, one-shot — the layers then sit still).
        var showEl = nbBgLayerId === 'A' ? c : a;
        var hideEl = nbBgLayerId === 'A' ? a : c;
        showEl.style.background = style;
        void showEl.offsetWidth;
        showEl.classList.add('show');
        hideEl.classList.remove('show');
        nbBgLayerId = (showEl === a) ? 'A' : 'B';
        nbBgStyle = style;
      }
      document.querySelectorAll('.nb-bg-opt').forEach(function (o) {
        o.classList.toggle('active', o.getAttribute('data-bg') === b);
      });
    }
    // The cards' one-shot entrance: each visible card gets the .nb-enter
    // class with a small per-card delay, and the class (plus the inline
    // delay) is removed the moment its animation ends — so a later drag
    // reorder or size flip can never re-trigger anything, and the resting
    // page is fully static. The one-card form plays the same rise-in for a
    // freshly re-added widget (delay 0 — instant feedback for the add).
    function nbPlayEntrance(card) {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (card) {
        card.classList.add('nb-enter');
        card.addEventListener('animationend', function h() {
          card.classList.remove('nb-enter');
          card.style.animationDelay = '';
          card.removeEventListener('animationend', h);
        });
        return;
      }
      var i = 0;
      document.querySelectorAll('.nb-grid .nb-card').forEach(function (c) {
        if (c.style.display === 'none') return;
        c.style.animationDelay = (i++ * 45) + 'ms';
        nbPlayEntrance(c);
      });
      var addrow = document.querySelector('.nb-dash .nb-addrow');
      if (addrow) { addrow.style.animationDelay = (i * 45) + 'ms'; nbPlayEntrance(addrow); }
    }
    nbPlayEntrance();
    function nbBgRefresh() {
      window.internalAPI.getSettings().then(nbApplyBackground).catch(function () { /* keep the current backdrop */ });
    }
    (function () {
      var pop = document.getElementById('nbBgPop');
      var btn = document.getElementById('nbBgBtn');
      function closePop() {
        pop.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      }
      function openPop() {
        pop.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        nbBgRefresh();
      }
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (pop.classList.contains('open')) { closePop(); return; }
        openPop();
      });
      document.addEventListener('mousedown', function (e) {
        if (pop.classList.contains('open') && !pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) closePop();
      });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
      window.addEventListener('blur', closePop);
      // Scrolling dismisses the picker the same way a click does — it is a
      // fixed popover, and stranding it over moved content reads as a bug.
      document.addEventListener('scroll', function () {
        if (pop.classList.contains('open')) closePop();
      }, true);
      // Preset picks are one settings write; Custom opens the image picker.
      pop.querySelectorAll('.nb-bg-opt[data-bg]').forEach(function (opt) {
        opt.addEventListener('click', function () {
          var b = opt.getAttribute('data-bg');
          if (b === 'custom') {
            document.getElementById('nbBgFile').click();
            closePop();
            return;
          }
          window.internalAPI.setSettings({ homeBackground: b, homeBackgroundCustom: '' }).then(function () { nbBgRefresh(); }).catch(function () { showToast('Could not save the background'); });
        });
      });
      // Custom upload: read → decode → downscale to ≤1920px wide → JPEG →
      // settings. The downscale keeps the data URL (and settings.json)
      // small; a rare result over ~3 MB re-encodes at 1280px before saving.
      document.getElementById('nbBgFile').addEventListener('change', function () {
        var file = this.files && this.files[0];
        this.value = '';
        if (!file) return;
        if (!/^image\\//.test(file.type)) { showToast('That file is not an image'); return; }
        var reader = new FileReader();
        reader.onload = function () {
          var img = new Image();
          img.onload = function () {
            try {
              var maxW = 1920;
              var w = img.naturalWidth || img.width;
              var h = img.naturalHeight || img.height;
              if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
              var cv = document.createElement('canvas');
              cv.width = w; cv.height = h;
              cv.getContext('2d').drawImage(img, 0, 0, w, h);
              var data = cv.toDataURL('image/jpeg', 0.85);
              if (data.length > 3145728) {
                // Re-encode once at 1280px / lower quality before giving up.
                w = 1280;
                h = Math.round((img.naturalHeight || img.height) * 1280 / (img.naturalWidth || img.width));
                cv.width = w; cv.height = h;
                cv.getContext('2d').drawImage(img, 0, 0, w, h);
                data = cv.toDataURL('image/jpeg', 0.72);
              }
              if (data.length > 3145728) { showToast('That picture is too large'); return; }
              window.internalAPI.setSettings({ homeBackground: 'custom', homeBackgroundCustom: data })
                .then(function () { nbBgRefresh(); showToast('Background updated'); })
                .catch(function () { showToast('Could not save the background'); });
            } catch (err) { showToast('That picture could not be used'); }
          };
          img.onerror = function () { showToast('That picture could not be read'); };
          img.src = reader.result;
        };
        reader.onerror = function () { showToast('That picture could not be read'); };
        reader.readAsDataURL(file);
      });
      nbBgRefresh();
    })();

    // ---- Currency widget (1.6.0) ----
    // A compact mirror of the Currency app over the SAME shared pieces:
    // one main-process rates table (cached 30 minutes there — the widget
    // never polls, never re-fetches while it is off the board) and one
    // shared-store pair ('currencyPrefs') so the app and the widget stay
    // in step from either side.
    var cwRates = null, cwStale = false;
    var cwPrefs = { from: 'USD', to: 'EUR', amount: '1' };
    var cwLoadedSig = '';
    function cwShown() {
      var card = document.getElementById('curCard');
      return card && card.style.display !== 'none';
    }
    function cwSig() { return cwPrefs.from + '>' + cwPrefs.to; }
    function cwFmt(n) {
      if (!Number.isFinite(n)) return '\u2014';
      if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
      if (Math.abs(n) >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
      return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
    }
    function cwConvert(v) {
      if (!cwRates) return null;
      var f = cwRates[cwPrefs.from], t = cwRates[cwPrefs.to];
      if (!Number.isFinite(f) || !Number.isFinite(t)) return null;
      return v * t / f;
    }
    function cwSavePrefs() {
      try { dbStoreSet('currencyPrefs', cwPrefs); } catch (e) { /* session-only then */ }
    }
    function cwRender() {
      var body = document.getElementById('cwBody');
      if (!body) return;
      if (!cwRates) {
        body.innerHTML = '<div class="cw-msg">Rates are unavailable \u2014 they load when the browser is online.</div>';
        return;
      }
      var codes = Object.keys(cwRates).sort(function (a, b) { return a.localeCompare(b); });
      function opts(sel) {
        var html = '';
        for (var i = 0; i < codes.length; i++) html += '<option value="' + escapeHtml(codes[i]) + '">' + escapeHtml(codes[i]) + '</option>';
        sel.innerHTML = html;
        sel.value = codes.indexOf(sel.getAttribute('data-cur')) !== -1 ? sel.getAttribute('data-cur') : codes[0];
      }
      var amt = (typeof cwPrefs.amount === 'string' && cwPrefs.amount) ? cwPrefs.amount : '1';
      body.innerHTML =
        '<div class="cw-row"><input type="text" id="cwAmt" inputmode="decimal" value="' + escapeHtml(amt) + '" aria-label="Amount" spellcheck="false">' +
        '<select id="cwFrom" data-cur="' + escapeHtml(cwPrefs.from) + '" aria-label="From currency"></select>' +
        '<select id="cwTo" data-cur="' + escapeHtml(cwPrefs.to) + '" aria-label="To currency"></select></div>' +
        '<div class="cw-out" id="cwOut">&mdash;</div>' +
        '<div class="cw-sub" id="cwSub"></div>';
      opts(document.getElementById('cwFrom'));
      opts(document.getElementById('cwTo'));
      cwPrefs.from = document.getElementById('cwFrom').value;
      cwPrefs.to = document.getElementById('cwTo').value;
      function recompute() {
        var v = parseFloat(String(document.getElementById('cwAmt').value).replace(/[^0-9.eE+\-]/g, ''));
        var out = cwConvert(Number.isFinite(v) ? v : 0);
        document.getElementById('cwOut').textContent = cwRates ? (Number.isFinite(v) ? cwFmt(v) : '0') + ' ' + cwPrefs.from + ' = ' + cwFmt(out) + ' ' + cwPrefs.to : '\u2014';
        var one = cwConvert(1);
        document.getElementById('cwSub').textContent = (cwRates && Number.isFinite(one))
          ? '1 ' + cwPrefs.to + ' = ' + cwFmt(1 / one) + ' ' + cwPrefs.from + (cwStale ? ' \u00b7 offline rates' : '')
          : '';
      }
      document.getElementById('cwAmt').addEventListener('input', recompute);
      document.getElementById('cwAmt').addEventListener('change', function () { cwPrefs.amount = this.value; cwSavePrefs(); });
      document.getElementById('cwFrom').addEventListener('change', function () { cwPrefs.from = this.value; cwSavePrefs(); recompute(); });
      document.getElementById('cwTo').addEventListener('change', function () { cwPrefs.to = this.value; cwSavePrefs(); recompute(); });
      recompute();
    }
    function cwLoad() {
      if (!cwShown()) return;
      window.internalAPI.currencyRates(false).then(function (res) {
        if (res && res.ok) { cwRates = res.rates; cwStale = !!res.stale; cwLoadedSig = cwSig(); }
        else { cwRates = null; }
        cwRender();
      }).catch(function () { cwRates = null; cwRender(); });
    }
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'currencyPrefs' && e.detail.value && typeof e.detail.value === 'object') {
        cwPrefs = Object.assign(cwPrefs, e.detail.value);
        if (cwShown() && cwLoadedSig !== cwSig() && cwRates) { cwLoadedSig = cwSig(); cwRender(); }
      }
    });
    dbStoreGet('currencyPrefs', function (v) {
      if (v && typeof v === 'object') cwPrefs = Object.assign(cwPrefs, v);
      cwLoad();
    });

    // ---- translate widget (1.6.0) ----
    // The same shape the Currency widget has with its app: one shared main
    // process engine (provider preference + offline history tier included),
    // one small store pair ('translateWidgetPrefs') for the remembered
    // language pair, no private fetching and no polling. The language
    // pickers come from the same table the app renders from.
    var TW_LANGS = ${JSON.stringify(LANGUAGES)};
    var twPrefs = { from: 'auto', to: '' };
    var twSeq = 0, twDebounce = null;
    function twLangName(code) { return TW_LANGS[code] || code || ''; }
    function twShown() {
      var card = document.getElementById('trCard');
      return card && card.style.display !== 'none';
    }
    function twFillSelect(sel, withAuto) {
      var opts = withAuto ? ['<option value="auto">Detect</option>'] : [];
      var codes = Object.keys(TW_LANGS);
      for (var i = 0; i < codes.length; i++) {
        opts.push('<option value="' + escapeHtml(codes[i]) + '">' + escapeHtml(twLangName(codes[i])) + '</option>');
      }
      sel.innerHTML = opts.join('');
    }
    function twSavePrefs() {
      try { dbStoreSet('translateWidgetPrefs', twPrefs); } catch (e) { /* session-only then */ }
    }
    function twSetBusy(busy) {
      var out = document.getElementById('twOut');
      if (out) out.classList.toggle('busy', !!busy);
    }
    function twMetaOf(res) {
      var bits = [];
      if (res.detected) bits.push(twLangName(res.detected));
      bits.push('\\u2192 ' + twLangName(res.to));
      if (res.providerName) bits.push(res.providerName);
      if (res.stale) bits.push('offline');
      return bits.join(' \\u00b7 ');
    }
    function twTranslate() {
      var src = document.getElementById('twSrc');
      var out = document.getElementById('twOut');
      var sub = document.getElementById('twSub');
      if (!src || !out) return;
      var text = src.value.trim();
      if (!text) {
        twSeq++;
        twSetBusy(false);
        out.innerHTML = '<div class="tw-idle">Type something to translate.</div>';
        sub.textContent = '';
        return;
      }
      var mine = ++twSeq;
      twSetBusy(true);
      window.internalAPI.translateText(text, twPrefs.from || 'auto', twPrefs.to || 'en').then(function (res) {
        if (mine !== twSeq) return; // a newer request answered first
        twSetBusy(false);
        if (res && res.ok) {
          // The answer is engine content: textContent only, never markup.
          out.textContent = res.result || '';
          sub.textContent = twMetaOf(res);
        } else if (res && res.reason === 'offline') {
          out.innerHTML = '<div class="tw-idle">Offline, and this text was never translated before.</div>';
          sub.textContent = '';
        } else {
          out.innerHTML = '<div class="tw-idle">The translation could not be completed.</div>';
          sub.textContent = '';
        }
      }).catch(function () {
        if (mine !== twSeq) return;
        twSetBusy(false);
        out.innerHTML = '<div class="tw-idle">The translation could not be completed.</div>';
        sub.textContent = '';
      });
    }
    function twQueue() {
      if (twDebounce) clearTimeout(twDebounce);
      twDebounce = setTimeout(twTranslate, 700);
    }
    function twRender() {
      var body = document.getElementById('trWBody');
      if (!body) return;
      body.innerHTML =
        '<div class="tw-row">' +
        '<select id="twFrom" aria-label="Translate from"></select>' +
        '<button class="tw-swap" id="twSwap" title="Swap the two languages" aria-label="Swap languages">' +
        '<svg viewBox="0 0 24 24"><path d="M7 4v13"/><polyline points="3.5 13.5 7 17 10.5 13.5"/><path d="M17 20V7"/><polyline points="13.5 10.5 17 7 20.5 10.5"/></svg>' +
        '</button>' +
        '<select id="twTo" aria-label="Translate into"></select></div>' +
        '<textarea id="twSrc" class="tw-input" rows="2" placeholder="Type to translate&hellip;" spellcheck="false"></textarea>' +
        '<div class="tw-out" id="twOut"><div class="tw-idle">Type something to translate.</div></div>' +
        '<div class="tw-sub" id="twSub"></div>';
      twFillSelect(document.getElementById('twFrom'), true);
      twFillSelect(document.getElementById('twTo'), false);
      document.getElementById('twFrom').value = twPrefs.from || 'auto';
      document.getElementById('twTo').value = TW_LANGS[twPrefs.to] ? twPrefs.to : 'en';
      twPrefs.from = document.getElementById('twFrom').value;
      twPrefs.to = document.getElementById('twTo').value;
      document.getElementById('twFrom').addEventListener('change', function () {
        twPrefs.from = this.value; twSavePrefs(); twTranslate();
      });
      document.getElementById('twTo').addEventListener('change', function () {
        twPrefs.to = this.value; twSavePrefs(); twTranslate();
      });
      document.getElementById('twSwap').addEventListener('click', function () {
        var f = twPrefs.from, t = twPrefs.to;
        twPrefs.from = t;
        twPrefs.to = (f === 'auto') ? t : f;
        document.getElementById('twFrom').value = twPrefs.from;
        document.getElementById('twTo').value = twPrefs.to;
        twSavePrefs();
        twTranslate();
      });
      var src = document.getElementById('twSrc');
      src.addEventListener('input', twQueue);
      src.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (twDebounce) clearTimeout(twDebounce); twTranslate(); }
      });
      twTranslate();
    }
    function twLoad() {
      if (!twShown()) return;
      // The target language seeds from the app's own setting (the same one
      // the right-click flow uses), then the widget's remembered pair wins.
      window.internalAPI.translatePrefs().then(function (p) {
        if (!twPrefs.to && p && p.to) twPrefs.to = p.to;
        twRender();
      }).catch(function () { twRender(); });
    }
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'translateWidgetPrefs' && e.detail.value && typeof e.detail.value === 'object') {
        var next = Object.assign({}, twPrefs, e.detail.value);
        if (next.from !== twPrefs.from || next.to !== twPrefs.to) {
          twPrefs = next;
          if (twShown() && document.getElementById('twFrom')) {
            document.getElementById('twFrom').value = twPrefs.from || 'auto';
            document.getElementById('twTo').value = TW_LANGS[twPrefs.to] ? twPrefs.to : 'en';
          }
        }
      }
    });
    dbStoreGet('translateWidgetPrefs', function (v) {
      if (v && typeof v === 'object') twPrefs = Object.assign(twPrefs, v);
      twLoad();
    });

    onStoreSync('bookmarks', refreshTiles);
    onStoreSync('history', function () { refreshTiles(); refreshRecent(); });
    onStoreSync('settings', function () { refreshTiles(); nbBgRefresh(); });
    onStoreSync('favicons', function () { refreshTiles(); refreshRecent(); });
    onStoreSync('notes', refreshNotesWidget);     // a note saved/deleted anywhere re-renders the widget
    onStoreSync('clipboard', refreshClipWidget);  // every new copy lands in the widget live

    refreshTiles().catch(function () {});
    refreshRecent();
    refreshNotesWidget();
    refreshClipWidget();

    // ---- Time widget ----
    // The home-screen clock. Two interchangeable faces sharing ONE choice
    // with the Time app (the choice lives in the main process's shared
    // store — daybreak:// pages are separate origins, so the storage event
    // could never carry it between the two documents; the store push does):
    //   analog — a refined dial (layered bezel, face plate, glass glint,
    //     60 minute ticks, faceted hands, springy second hand) beside the
    //     digital readout;
    //   flip   — a split-flap clock: each digit sits in a card whose top
    //     half swings down on every change, the way a station board turns.
    // The tick runs once a second and ONLY while the page is visible AND
    // the card is on the board — a hidden New Tab owns NO timer at all
    // (the interval is cancelled, not merely short-circuited), which is a
    // strictly cheaper idle contract than waking to return early.
    var tmwHour, tmwMin, tmwSec;
    // The clock style, cached: the tick reads it EVERY second, so it must
    // never touch storage (localStorage or IPC) on the hot path — the cache
    // is filled once here and updated by the store push.
    var clockStyleCache = 'analog';
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbClockStyle') {
        clockStyleCache = e.detail.value === 'flip' ? 'flip' : 'analog';
        tmwApplyStyle(clockStyleCache);
        tmwTick();
      }
    });
    dbStoreGet('dbClockStyle', function (v) {
      if (v) clockStyleCache = v === 'flip' ? 'flip' : 'analog';
      else {
        // One-time upgrade from this page's own localStorage key.
        try { var lv = localStorage.getItem('tmClockStyle'); if (lv === 'flip' || lv === 'analog') { clockStyleCache = lv; dbStoreSet('dbClockStyle', lv); } } catch (e) { /* cosmetic */ }
      }
      try { localStorage.removeItem('tmClockStyle'); } catch (e2) { /* cosmetic */ }
      tmwApplyStyle(clockStyleCache);
      tmwTick();
    });
    // ---- the analog face (shared proportions with the Time app hero) ----
    (function () {
      var NS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      function el(name, attrs, parent) {
        var n = document.createElementNS(NS, name);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        (parent || svg).appendChild(n);
        return n;
      }
      // Hand shadow filter: the same raised-metal depth the Time app's face
      // has (separate document, so the id cannot collide).
      var defs = el('defs');
      var flt = document.createElementNS(NS, 'filter');
      flt.setAttribute('id', 'dbHandShadow');
      flt.setAttribute('x', '-40%'); flt.setAttribute('y', '-40%');
      flt.setAttribute('width', '180%'); flt.setAttribute('height', '180%');
      var sh = document.createElementNS(NS, 'feDropShadow');
      sh.setAttribute('dx', '0'); sh.setAttribute('dy', '1.1');
      sh.setAttribute('stdDeviation', '0.8'); sh.setAttribute('flood-opacity', '0.33');
      flt.appendChild(sh);
      defs.appendChild(flt);
      // Layered bezel: outer ring, a subtle inner-shadow ring, a raised face
      // plate, and the hairline highlight that catches the top edge.
      el('circle', { cx: 50, cy: 50, r: 48, fill: 'var(--hover)', stroke: 'var(--border)', 'stroke-width': 1.6 });
      el('circle', { cx: 50, cy: 50, r: 44.8, fill: 'none', stroke: 'color-mix(in srgb, var(--text) 11%, transparent)', 'stroke-width': 1 });
      el('circle', { cx: 50, cy: 50, r: 43, fill: 'var(--panel)' });
      el('circle', { cx: 50, cy: 50, r: 42.2, fill: 'none', stroke: 'rgba(255,255,255,.10)', 'stroke-width': 0.7 });
      // A soft glint across the top-left — the glass reflection cue.
      el('path', { d: 'M16.5 32 A 40.5 40.5 0 0 1 50 9.5', fill: 'none', stroke: 'rgba(255,255,255,.5)', 'stroke-width': 2.6, 'stroke-linecap': 'round', opacity: 0.35 });
      // Sixty minute ticks with heavier quarters over them.
      var i, a, r1;
      for (i = 0; i < 60; i++) {
        if (i % 5 === 0) continue;
        a = i * 6 * Math.PI / 180;
        el('line', { x1: 50 + 39.5 * Math.sin(a), y1: 50 - 39.5 * Math.cos(a), x2: 50 + 42 * Math.sin(a), y2: 50 - 42 * Math.cos(a), stroke: 'var(--text-dim)', 'stroke-width': 0.7, opacity: 0.55, 'stroke-linecap': 'round' });
      }
      for (i = 0; i < 12; i++) {
        var major = i % 3 === 0;
        a = i * 30 * Math.PI / 180;
        r1 = major ? 34.5 : 38.5;
        el('line', { x1: 50 + r1 * Math.sin(a), y1: 50 - r1 * Math.cos(a), x2: 50 + 42 * Math.sin(a), y2: 50 - 42 * Math.cos(a), stroke: major ? 'var(--text)' : 'var(--text-dim)', 'stroke-width': major ? 2.6 : 1.7, 'stroke-linecap': 'round' });
      }
      // Numerals at the quarters only — the card is 60px, all twelve would
      // smear into dots at this scale.
      [12, 3, 6, 9].forEach(function (n, idx) {
        var ang = idx * 90 * Math.PI / 180;
        var tx = el('text', { x: 50 + 28.5 * Math.sin(ang), y: 50 - 28.5 * Math.cos(ang), 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 10, 'font-weight': 700, fill: 'var(--text)', opacity: 0.95 });
        tx.textContent = n;
      });
      // Hands: each is a GROUP so a thin bright facet rides the same
      // rotation — the facet is what reads as machined metal instead of a
      // flat painted stick. The shadow filter rides the group as well.
      function gHand(len, tail, wMain, wFacet) {
        var g = document.createElementNS(NS, 'g');
        g.style.transformBox = 'view-box';
        g.style.transformOrigin = '50px 50px';
        g.setAttribute('filter', 'url(#dbHandShadow)');
        el('line', { x1: 50, y1: 50 + tail, x2: 50, y2: 50 - len, stroke: 'var(--text)', 'stroke-width': wMain, 'stroke-linecap': 'round' }, g);
        el('line', { x1: 50 - wMain / 5, y1: 50 + tail * 0.4, x2: 50 - wMain / 5, y2: 50 - len + 3, stroke: 'var(--panel)', 'stroke-width': wFacet, 'stroke-linecap': 'round', opacity: 0.5 }, g);
        svg.appendChild(g);
        return g;
      }
      tmwHour = gHand(23, 4.5, 5.4, 1.8);
      tmwHour.style.transition = 'transform 1s linear';
      tmwMin = gHand(34.5, 5.5, 3.6, 1.4);
      tmwMin.style.transition = 'transform 1s linear';
      // Second hand: hairline accent with a ringed counterweight tail — and
      // a tame mechanical landing (the old wild overshoot bounced visibly at
      // this dial size).
      var gsec = document.createElementNS(NS, 'g');
      gsec.style.transformBox = 'view-box';
      gsec.style.transformOrigin = '50px 50px';
      gsec.setAttribute('filter', 'url(#dbHandShadow)');
      el('line', { x1: 50, y1: 50 + 10, x2: 50, y2: 50 - 37.5, stroke: 'var(--accent)', 'stroke-width': 1.5, 'stroke-linecap': 'round' }, gsec);
      el('circle', { cx: 50, cy: 50 + 10, r: 2.6, fill: 'var(--panel)', stroke: 'var(--accent)', 'stroke-width': 1.5 }, gsec);
      gsec.style.transition = 'transform .55s cubic-bezier(.35, 1.25, .55, 1)';
      svg.appendChild(gsec);
      tmwSec = gsec;
      el('circle', { cx: 50, cy: 50, r: 3.1, fill: 'var(--accent)' });
      el('circle', { cx: 50, cy: 50, r: 3.1, fill: 'none', stroke: 'var(--text)', 'stroke-width': 0.8, opacity: 0.35 });
      el('circle', { cx: 50, cy: 50, r: 1.2, fill: 'var(--panel)' });
      document.getElementById('tmwFace').appendChild(svg);
    })();
    // ---- the flip clock (widget scale) ----
    // Six cards — HH:MM:SS — the seconds flip in the SAME split-flap cards
    // as the hours and minutes now (they used to be a plain text readout,
    // which is the "seconds are not in the flip clock format" report); the
    // seconds pair is one card size quieter so HH:MM stays the leader.
    // setFlipCard drives the half-flap animation and locks the card's two
    // halves in sync.
    var tmwFlipCards = null; // [hh, hh, mm, mm, ss, ss]
    (function () {
      var host = document.getElementById('tmwFlipClock');
      var wrap = document.createElement('div');
      wrap.className = 'fk';
      function card(secCard) {
        var c = document.createElement('div');
        c.className = 'fk-card' + (secCard ? ' fk-sec' : '');
        c.innerHTML = '<div class="fk-half fk-top"><span></span></div>' +
          '<div class="fk-half fk-bot"><span></span></div>' +
          '<div class="fk-half fk-top fk-ftop"><span></span></div>' +
          '<div class="fk-half fk-bot fk-fbot"><span></span></div>';
        c._cur = null;
        wrap.appendChild(c);
        return c;
      }
      function colon(secColon) {
        var el = document.createElement('div');
        el.className = 'fk-colon' + (secColon ? ' fk-colon-sec' : '');
        el.textContent = ':';
        wrap.appendChild(el);
        return el;
      }
      var c1 = card(false), c2 = card(false);
      colon(false);
      var c3 = card(false), c4 = card(false);
      colon(true);
      var c5 = card(true), c6 = card(true);
      tmwFlipCards = [c1, c2, c3, c4, c5, c6];
      host.appendChild(wrap);
    })();
    // parkHalves writes ONE consistent resting state: both static halves and
    // both flaps read v, the falling flap rests at 0deg over the top half,
    // the rising flap rests folded at 90deg. Every path that leaves the card
    // at rest (first paint, settle, freeze repair) goes through here.
    function parkHalves(card, v) {
      card.children[0].firstChild.textContent = v;
      card.children[1].firstChild.textContent = v;
      card.children[2].firstChild.textContent = v;
      card.children[3].firstChild.textContent = v;
      card.children[2].style.transition = 'none';
      card.children[2].style.transform = 'rotateX(0deg)';
      card.children[3].style.transition = 'none';
      card.children[3].style.transform = 'rotateX(90deg)';
    }
    function setFlipCard(card, v) {
      var staticTop = card.children[0], staticBot = card.children[1];
      var flipTop = card.children[2], flipBot = card.children[3];
      // Teardown FIRST: a flip still in flight (a fast-follow change, or a
      // page that was hidden/frozen mid-flip) has its listener removed and
      // its settle body run SYNCHRONOUSLY, parking all four halves at the
      // previous target. The resting state is now always consistent before
      // anything below arms a new animation.
      if (card._settleFn) {
        flipBot.removeEventListener('transitionend', card._settleFn);
        var stale = card._settleFn;
        card._settleFn = null;
        stale();
      }
      if (card._t2) { clearTimeout(card._t2); card._t2 = null; }
      // The freeze repair: a page paused (Memory Saver, a hidden tab, a
      // throttled renderer) mid-flip resumes with _cur ALREADY equal to the
      // new value while the card still paints top=old / bottom=new. Without
      // this the early return below used to keep that mismatched card on
      // screen until the digit changed again — up to an hour for the hour
      // and minute cards, and it is the exact "first half is four, second
      // half is five" report. _settled says whether the resting halves
      // really show _cur; any mismatch is repainted in place.
      if (card._cur === v) {
        if (!card._settled) parkHalves(card, v);
        return;
      }
      var old = card._cur;
      card._cur = v;
      card._settled = false;
      if (old === null) { // first paint: no animation
        card._settled = true;
        parkHalves(card, v);
        return;
      }
      staticTop.firstChild.textContent = old;
      staticBot.firstChild.textContent = v;
      flipTop.firstChild.textContent = old;
      flipBot.firstChild.textContent = v;
      flipTop.style.transition = 'none';
      flipTop.style.transform = 'rotateX(0deg)';
      flipBot.style.transition = 'none';
      flipBot.style.transform = 'rotateX(90deg)';
      void card.offsetWidth; // flush before the flip transition arms
      // The old choreography (0.24s fold + 0.24s pause + 0.24s rise, settled
      // at 560 ms) kept the card reading top=old / bottom=new for over HALF
      // of every second — with seconds flipping every second, the clock
      // looked permanently half-changed. The flap now folds .13s and rises
      // .13s right behind it: the mismatched frame lasts ~0.26s, one crisp
      // flick, and the card rests matched for the rest of the second.
      flipTop.style.transition = 'transform .13s cubic-bezier(.42,.05,.68,.5)';
      flipBot.style.transition = 'transform .13s cubic-bezier(.2,.6,.35,1) .13s';
      flipTop.style.transform = 'rotateX(-90deg)';
      flipBot.style.transform = 'rotateX(0deg)';
      // Completion: the rising flap's transitionend is the natural end; the
      // timer is the safety net for throttled pages that swallow the event.
      // EITHER path locks the card in sync — both resting halves read v and
      // the flaps park at rest, so the halves can never drift apart.
      var settled = false;
      var settle = function () {
        if (settled) return;
        settled = true;
        flipBot.removeEventListener('transitionend', settle);
        card._settleFn = null;
        card._t2 = null;
        card._settled = true;
        parkHalves(card, v);
      };
      card._settleFn = settle;
      flipBot.addEventListener('transitionend', settle);
      card._t2 = setTimeout(settle, 340);
    }
    function tmwApplyStyle(style) {
      var isFlip = style === 'flip';
      document.getElementById('tmwAnalog').style.display = isFlip ? 'none' : '';
      document.getElementById('tmwFlip').style.display = isFlip ? '' : 'none';
      var btn = document.getElementById('tmwStyleBtn');
      if (btn) btn.title = isFlip ? 'Switch to the analog clock' : 'Switch to the flip clock';
    }
    document.getElementById('tmwStyleBtn').addEventListener('click', function () {
      var next = clockStyleCache === 'flip' ? 'analog' : 'flip';
      clockStyleCache = next;
      dbStoreSet('dbClockStyle', next); // the echo re-applies it everywhere
      tmwApplyStyle(next);
      tmwTick();
    });
    // One hand-rotation helper for the widget clock: writes the CSS angle and
    // returns whether the jump was too big to animate (a hidden page resuming
    // must NOT sweep its second hand through every missed degree — it snaps).
    function tmwTurnHand(el, deg) {
      var prev = el._deg === undefined ? 0 : el._deg;
      el._deg = deg;
      var delta = Math.abs(deg - prev);
      if (delta > 30) { // resync: cross the seam or come back from hidden
        el.style.transition = 'none';
        el.style.transform = 'rotate(' + deg + 'deg)';
        void el.getBoundingClientRect(); // flush before transitions re-arm
        el.style.transition = '';
        return;
      }
      el.style.transform = 'rotate(' + deg + 'deg)';
    }
    // The world-clock list, cached the same way: the tick reads it every
    // second and the old code re-parsed localStorage on EVERY tick.
    var tmwZones = [];
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbWorldZones') {
        tmwZones = Array.isArray(e.detail.value) ? e.detail.value.filter(function (z) { return typeof z === 'string' && z; }) : [];
      }
    });
    dbStoreGet('dbWorldZones', function (v) {
      tmwZones = Array.isArray(v) ? v.filter(function (z) { return typeof z === 'string' && z; }) : [];
      if (!v) {
        // One-time upgrade from this page's own localStorage key.
        try {
          var legacy = JSON.parse(localStorage.getItem('tmWorldZones') || '[]');
          if (Array.isArray(legacy) && legacy.length) {
            tmwZones = legacy.filter(function (z) { return typeof z === 'string' && z; });
            dbStoreSet('dbWorldZones', tmwZones);
          }
        } catch (e2) { /* nothing to migrate */ }
      }
      try { localStorage.removeItem('tmWorldZones'); } catch (e3) { /* cosmetic */ }
    });
    function tmwZoneLabel(z) { return String(z).split('/').pop().replace(/_/g, ' '); }
    function tmwZoneTime(now, z) {
      try { return now.toLocaleTimeString('en-US', { timeZone: z, hour: 'numeric', minute: '2-digit' }); }
      catch (e) { return '--:--'; }
    }
    var tmwTimer = null;
    function tmwStop() {
      if (tmwTimer) { clearInterval(tmwTimer); tmwTimer = null; }
    }
    function tmwStart() {
      tmwStop();
      tmwTick();
      tmwTimer = setInterval(tmwTick, 1000);
    }
    function tmwTick() {
      if (document.hidden) return;
      var card = document.getElementById('timeCard');
      if (!card || card.style.display === 'none') return; // removed from the board: no work
      var now = new Date();
      var h12 = now.getHours() % 12 === 0 ? 12 : now.getHours() % 12;
      var m = now.getMinutes(), s = now.getSeconds();
      var ampm = now.getHours() < 12 ? 'AM' : 'PM';
      if (clockStyleCache === 'analog') {
        var h = now.getHours() % 12;
        if (tmwHour) {
          tmwTurnHand(tmwHour, (h + m / 60) * 30);
          tmwTurnHand(tmwMin, (m + s / 60) * 6);
          tmwTurnHand(tmwSec, s * 6);
        }
        document.getElementById('tmwTime').textContent = h12 + ':' + String(m).padStart(2, '0') + ' ' + ampm;
      } else if (tmwFlipCards) {
        var hh = String(h12).padStart(2, '0'), mm = String(m).padStart(2, '0'), ss2 = String(s).padStart(2, '0');
        setFlipCard(tmwFlipCards[0], hh[0]);
        setFlipCard(tmwFlipCards[1], hh[1]);
        setFlipCard(tmwFlipCards[2], mm[0]);
        setFlipCard(tmwFlipCards[3], mm[1]);
        setFlipCard(tmwFlipCards[4], ss2[0]);
        setFlipCard(tmwFlipCards[5], ss2[1]);
        document.getElementById('tmwAmpm').textContent = ampm;
        document.getElementById('tmwFlipDate').textContent = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      }
      document.getElementById('tmwDate').textContent = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      var rows = document.getElementById('tmwRows');
      var zones = tmwZones;
      // A zone read can land while this function's var is still hoisting
      // (the store echo is synchronous under some tooling) — empty list, no
      // crash.
      if (!zones || !zones.length) {
        rows.innerHTML = '<div class="tmw-empty">World clocks you add in the <a href="daybreak://time">Time app</a> show up here.</div>';
        return;
      }
      rows.innerHTML = zones.slice(0, 4).map(function (z) {
        return '<div class="tmw-zrow"><span>' + escapeHtml(tmwZoneLabel(z)) + '</span><b>' + escapeHtml(tmwZoneTime(now, z)) + '</b></div>';
      }).join('');
    }
    tmwApplyStyle(clockStyleCache);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) tmwStop(); else tmwStart();
    });
    tmwStart();

    // ---- Vivaldi-style widget management ----
    // The dashboard is a widget board now. Each card is a widget the user
    // owns: grab its header and the card reorders live among the others
    // (the visible order IS the saved order), the × on the header takes a
    // widget off the board, and the "Add widget" pill below the grid lists
    // every removed widget to bring one back. The layout lives in
    // localStorage as one ordered id list — hidden widgets keep their DOM
    // and state (display:none, never destroyed), so restoring one costs no
    // re-fetch of weather data or history and all the wiring survives.
    var WIDGET_LABELS = { time: 'Time', weather: 'Weather', currency: 'Currency', translate: 'Translate', recent: 'Recently visited', notes: 'Recent notes', tasks: 'Tasks', clip: 'Clipboard history', tiles: 'Frequently visited' };
    var WIDGET_IDS = ['time', 'weather', 'currency', 'translate', 'recent', 'notes', 'tasks', 'clip', 'tiles'];
    var nbGrid = document.getElementById('nbGrid');
    var nbWidgetOrder = [];
    try {
      nbWidgetOrder = JSON.parse(localStorage.getItem('nbWidgetOrder') || 'null') || [];
      if (!Array.isArray(nbWidgetOrder)) nbWidgetOrder = [];
      nbWidgetOrder = nbWidgetOrder.filter(function (id) { return WIDGET_IDS.indexOf(id) !== -1; });
      WIDGET_IDS.forEach(function (id) { if (nbWidgetOrder.indexOf(id) === -1) nbWidgetOrder.push(id); }); // upgrade: new widgets join the board
    } catch (e) { nbWidgetOrder = WIDGET_IDS.slice(); }
    // Upgrades from the old 3-widget board: a stale order carrying only the
    // original trio keeps those first and appends the newcomers at the end.
    // (The pre-4.0-era hardcoded full-width tiles card also becomes a normal
    // half card here — full width is now a choice, not a default.)
    function saveWidgetOrder() {
      try { localStorage.setItem('nbWidgetOrder', JSON.stringify(nbWidgetOrder)); } catch (e) { /* session-only then */ }
    }
    // ---- per-widget width (half | full) ----
    // Every widget starts at half width so two can share a row; the toggle
    // on each header flips it. Sizes persist in their own localStorage map
    // so an order drag never has to touch them.
    var nbWidgetSizes = {};
    try {
      nbWidgetSizes = JSON.parse(localStorage.getItem('nbWidgetSizes') || 'null') || {};
      if (!nbWidgetSizes || typeof nbWidgetSizes !== 'object' || Array.isArray(nbWidgetSizes)) nbWidgetSizes = {};
    } catch (e) { nbWidgetSizes = {}; }
    function applyWidgetSize(id) {
      var card = widgetCard(id);
      if (!card) return;
      var full = nbWidgetSizes[id] === 'full';
      card.classList.toggle('nb-full', full);
      card.classList.toggle('nb-half', !full);
      var btn = card.querySelector('.nb-wsize');
      if (btn) btn.title = full ? 'Make this widget half width' : 'Make this widget full width';
    }
    function saveWidgetSizes() {
      try { localStorage.setItem('nbWidgetSizes', JSON.stringify(nbWidgetSizes)); } catch (e) { /* session-only then */ }
    }
    WIDGET_IDS.forEach(applyWidgetSize);
    nbGrid.querySelectorAll('.nb-wsize[data-size]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-size');
        nbWidgetSizes[id] = nbWidgetSizes[id] === 'full' ? 'half' : 'full';
        saveWidgetSizes();
        applyWidgetSize(id);
      });
    });
    function widgetCard(id) { return document.querySelector('.nb-card[data-widget="' + id + '"]'); }
    // Layout = move every active card into saved order (appendChild moves,
    // it does not re-render) and hide the rest. Nothing is rebuilt, so a
    // reorder costs a couple of DOM moves, not a data refresh.
    function applyWidgetLayout() {
      nbWidgetOrder.forEach(function (id) {
        var card = widgetCard(id);
        if (!card) return;
        card.style.display = '';
        nbGrid.appendChild(card);
      });
      WIDGET_IDS.forEach(function (id) {
        if (nbWidgetOrder.indexOf(id) !== -1) return;
        var card = widgetCard(id);
        if (card) card.style.display = 'none';
      });
    }
    // ---- drag-to-reorder whole cards ----
    var dragCardEl = null;
    nbGrid.querySelectorAll('.nb-cardhead[data-drag]').forEach(function (head) {
      var card = head.closest('.nb-card');
      head.addEventListener('dragstart', function (e) {
        if (dragEl) return; // a row/tile drag is in flight; the board does not react
        dragCardEl = card;
        card.classList.add('nb-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('application/x-daybreak-reorder', '1'); } catch (err) { /* cosmetic */ }
        }
      });
      head.addEventListener('dragend', function () {
        card.classList.remove('nb-dragging');
        if (dragCardEl !== card) return;
        dragCardEl = null;
        nbGrid.querySelectorAll('.nb-card').forEach(function (c) { c.classList.remove('nb-dropring'); });
        nbWidgetOrder = [];
        nbGrid.querySelectorAll('.nb-card[data-widget]').forEach(function (c) {
          if (c.style.display !== 'none') nbWidgetOrder.push(c.getAttribute('data-widget'));
        });
        WIDGET_IDS.forEach(function (id) { if (nbWidgetOrder.indexOf(id) === -1 && widgetCard(id) && widgetCard(id).style.display !== 'none') nbWidgetOrder.push(id); });
        saveWidgetOrder();
        renderAddMenu();
      });
    });
    nbGrid.querySelectorAll('.nb-card').forEach(function (card) {
      card.addEventListener('dragover', function (e) {
        if (!dragCardEl || dragCardEl === card || dragEl) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        var r = card.getBoundingClientRect();
        // On the multi-column board the pointer's side of the TARGET decides:
        // hovering a card in the SAME visual row as the dragged one reads the
        // left/right half (drop before/after in that row), any other card
        // reads the top/bottom half — the old height-only rule dropped a
        // same-row drag on the wrong side half the time.
        var sameRow = dragCardEl.getBoundingClientRect().top - r.top < r.height / 2
                   && r.top - dragCardEl.getBoundingClientRect().top < r.height / 2;
        var after = sameRow ? (e.clientX > r.left + r.width / 2) : (e.clientY > r.top + r.height / 2);
        if (after && card.nextSibling !== dragCardEl) nbGrid.insertBefore(dragCardEl, card.nextSibling);
        else if (!after && card.previousSibling !== dragCardEl) nbGrid.insertBefore(dragCardEl, card);
        card.classList.add('nb-dropring');
      });
      card.addEventListener('dragleave', function () { card.classList.remove('nb-dropring'); });
    });
    // ---- remove (×) + the Add widget menu ----
    function renderAddMenu() {
      var missing = WIDGET_IDS.filter(function (id) { return nbWidgetOrder.indexOf(id) === -1; });
      var menu = document.getElementById('nbAddMenu');
      if (!missing.length) {
        menu.innerHTML = '<div class="ctx-item" style="pointer-events:none;color:var(--text-dim)">Every widget is on the board</div>';
      } else {
        menu.innerHTML = missing.map(function (id) {
          return '<div class="ctx-item" data-add="' + id + '">' + escapeHtml(WIDGET_LABELS[id] || id) + '</div>';
        }).join('');
        menu.querySelectorAll('.ctx-item[data-add]').forEach(function (item) {
          item.addEventListener('click', function () {
            closeAddMenu();
            var id = item.getAttribute('data-add');
            nbWidgetOrder.push(id);
            saveWidgetOrder();
            applyWidgetLayout();
            renderAddMenu();
            nbPlayEntrance(widgetCard(id)); // the restored card rises in once, on its own
            if (id === 'weather') { if (!wxCur()) wxDetect(false); else wxLoad(); } // a restored card never shows stale data
            if (id === 'currency') cwLoad(); // a restored card fetches the shared table immediately
            if (id === 'translate') twLoad(); // a restored card reads the shared prefs + renders at once
            if (id === 'notes') refreshNotesWidget();
            if (id === 'clip') refreshClipWidget();
            if (id === 'time') tmwTick(); // repaint the clock the moment it returns
          });
        });
      }
    }
    var addMenu = document.getElementById('nbAddMenu');
    function closeAddMenu() { addMenu.style.display = 'none'; }
    document.getElementById('nbAddBtn').addEventListener('click', function (e) {
      if (addMenu.style.display === 'block') { closeAddMenu(); return; }
      renderAddMenu();
      addMenu.style.display = 'block';
      var r = addMenu.getBoundingClientRect();
      addMenu.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - r.width - 8)) + 'px';
      addMenu.style.top = Math.max(8, e.clientY - r.height - 8) + 'px';
    });
    nbGrid.querySelectorAll('.nb-wremove').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-remove');
        nbWidgetOrder = nbWidgetOrder.filter(function (x) { return x !== id; });
        saveWidgetOrder();
        var card = widgetCard(id);
        if (card) card.style.display = 'none';
        renderAddMenu();
        showToast((WIDGET_LABELS[id] || 'Widget') + ' removed — "Add widget" brings it back');
      });
    });
    document.addEventListener('mousedown', function (e) {
      if (addMenu.style.display === 'block' && !addMenu.contains(e.target) && !e.target.closest('#nbAddBtn')) closeAddMenu();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAddMenu(); });
    window.addEventListener('blur', closeAddMenu);
    // Scrolling dismisses the picker too. The popup is position:fixed, so a
    // scroll used to strand it over whatever content moved underneath — the
    // only way out was a click somewhere. Capture phase so it catches
    // scrolling inside the widget cards' inner lists as well.
    document.addEventListener('scroll', function () {
      if (addMenu.style.display === 'block') closeAddMenu();
    }, true);
    applyWidgetLayout();
    saveWidgetOrder(); // the seeded/upgrade order persists at boot, so the key always exists

    // One-time wiring: everything below survives the re-renders above
    // (only the grids themselves are rebuilt per render).
    document.addEventListener('dragover', function (e) { if (dragEl || dragCardEl) e.preventDefault(); });
    document.addEventListener('drop', function (e) { if (dragEl || dragCardEl) e.preventDefault(); }); // dropping a dragged tile or widget must never navigate the page
    document.addEventListener('mousedown', function (e) {
      if (menuEl.style.display === 'block' && !menuEl.contains(e.target)) closeTileMenu();
      if (recentMenu.style.display === 'block' && !recentMenu.contains(e.target)) closeRecentMenu();
    });
    // The tile menus are fixed popovers too — scrolling dismisses them like
    // any native context menu.
    document.addEventListener('scroll', function () {
      if (menuEl.style.display === 'block') closeTileMenu();
      if (recentMenu.style.display === 'block') closeRecentMenu();
    }, true);
    window.addEventListener('blur', function () { closeTileMenu(); closeRecentMenu(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeTileMenu(); closeRecentMenu(); if (editCtx) closeTileEditor(); }
    });
    document.getElementById('editCancel').addEventListener('click', closeTileEditor);
    document.getElementById('editSave').addEventListener('click', saveTileEditor);
    ['editName', 'editUrl'].forEach(function (eid) {
      document.getElementById(eid).addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveTileEditor(); }
      });
    });
    editorEl.addEventListener('mousedown', function (e) { if (e.target === editorEl) closeTileEditor(); });
    document.getElementById('restoreBtn').addEventListener('click', function () {
      window.internalAPI.restoreTiles().then(function (s) { tileData.settings = s || tileData.settings; renderTiles(); });
    });
  `;
  // plainTitle: the tab strip reads "New Tab" — one consistent name from
  // every open path (cold load, park-hit adoption, session restore).
  return shell('New Tab', body, script, { plainTitle: true });
}

function bookmarksPage() {
  const body = `
    <style>
      /* Page-scoped: the manager is a two-pane layout — a folder rail on
         the left, the scoped bookmark list on the right — the same shape
         as the desktop bookmark managers, so the folder scope, the counts
         and the actions are all visible in one glance instead of being
         spread across separate cards and a dropdown. */
      .bm-manager { display: flex; align-items: stretch; padding: 0 0 10px; }
      .bm-rail {
        width: 224px; flex-shrink: 0; border-right: 1px solid var(--border);
        padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 2px;
      }
      .bm-rail-label {
        font-size: 10px; color: var(--text-dim); text-transform: uppercase;
        letter-spacing: .07em; padding: 10px 10px 5px;
      }
      .bm-rail-item {
        display: flex; align-items: center; gap: 8px;
        padding: 8px 10px; border-radius: 8px; cursor: pointer;
        font-size: 12.5px; color: var(--text);
      }
      .bm-rail-item:hover { background: var(--hover); }
      .bm-rail-item.active {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent); font-weight: 600;
      }
      .bm-rail-item .r-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bm-rail-item .r-count { font-size: 10.5px; color: var(--text-dim); flex-shrink: 0; font-weight: 400; }
      .bm-rail-item.active .r-count { color: var(--accent); }
      .bm-rail-item .r-act { display: none; flex-shrink: 0; }
      .bm-rail-item:hover .r-act { display: inline-flex; gap: 2px; }
      .bm-rail-item .r-act button {
        border: none; background: transparent; color: var(--text-dim); cursor: pointer;
        font-size: 11px; padding: 2px 6px; border-radius: 4px;
      }
      .bm-rail-item .r-act button:hover { background: var(--border); color: var(--text); }
      .bm-rail-item .r-act button.danger-text { color: var(--danger); }
      .bm-newfolder {
        display: flex; align-items: center; gap: 8px; padding: 8px 10px;
        border: 1px dashed var(--border); border-radius: 8px;
        color: var(--text-dim); font-size: 12.5px; cursor: pointer; margin-top: 8px;
      }
      .bm-newfolder:hover { color: var(--accent); border-color: var(--accent); }
      .bm-list-pane { flex: 1; min-width: 0; }
      /* Row actions sit behind a hover reveal so the resting list reads as
         content, not a wall of buttons. */
      .p-row .row-act { display: inline-flex; gap: 2px; flex-shrink: 0; opacity: 0; transition: opacity .12s ease; }
      .p-row:hover .row-act, .p-row:focus-within .row-act { opacity: 1; }
      .bm-page-row { cursor: grab; }
      .bm-page-row.row-dragging { opacity: 0.5; }
      /* Rail entries light up while a dragged row is aimed at them: dropping
         there files the bookmark into that scope — a folder (drag into) or
         the top level (drag out), the way the desktop bookmark managers do
         it between their tree and the list. */
      .bm-rail-item.rail-drop-target {
        background: color-mix(in srgb, var(--accent) 16%, transparent);
        outline: 1.5px dashed var(--accent);
        outline-offset: -2px;
      }
      .drag-dots {
        color: var(--text-dim); font-size: 12px; flex-shrink: 0;
        cursor: grab; letter-spacing: -2px; padding-right: 2px;
        user-select: none;
      }
      .folder-glyph { width: 16px; height: 12px; flex-shrink: 0; }
      .folder-tag {
        display: inline-block; font-size: 10.5px; color: var(--accent);
        background: color-mix(in srgb, var(--accent) 12%, transparent);
        border-radius: 999px; padding: 1px 8px; margin-right: 6px; vertical-align: 1px;
      }
      @media (max-width: 640px) {
        .bm-manager { flex-direction: column; }
        .bm-rail { width: auto; border-right: none; border-bottom: 1px solid var(--border); }
      }
    </style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Bookmarks</h2>
        <span class="p-meta" id="bmCount"></span>
        <div class="p-actions">
          <button class="secondary" id="openAllBtn">Open all in tabs</button>
          <button class="secondary" id="sortBtn">Sort A&#8202;&#8594;&#8202;Z</button>
          <button class="secondary" id="exportBtn">Export JSON</button>
          <button class="secondary" id="importBtn">Import JSON</button>
        </div>
      </div>
      <div class="bm-manager">
        <aside class="bm-rail" id="bmRail" aria-label="Folders and scopes"></aside>
        <div class="bm-list-pane"><div id="list"><div class="empty">Loading&#8230;</div></div></div>
      </div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching bookmarks</div>

    <div id="bmMenu" class="ctx-menu" style="display:none"></div>

    <div id="folderBackdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:50">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:18px;width:340px;max-width:90vw;box-shadow:0 10px 34px rgba(0,0,0,.22)">
        <div id="folderDlgTitle" style="font-size:13.5px;font-weight:600;margin-bottom:12px">New folder</div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Name</div>
        <input type="text" id="folderName" placeholder="Folder name" spellcheck="false" style="width:100%;margin-bottom:14px">
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="folderCancel">Cancel</button>
          <button class="action" id="folderSave">Save</button>
        </div>
      </div>
    </div>

    <div id="bmEditBackdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:50">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:18px;width:340px;max-width:90vw;box-shadow:0 10px 34px rgba(0,0,0,.22)">
        <div style="font-size:13.5px;font-weight:600;margin-bottom:12px">Edit bookmark</div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Name</div>
        <input type="text" id="bmEditName" spellcheck="false" style="width:100%;margin-bottom:10px">
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">URL</div>
        <input type="text" id="bmEditUrl" spellcheck="false" style="width:100%;margin-bottom:14px">
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="bmEditCancel">Cancel</button>
          <button class="action" id="bmEditSave">Save</button>
        </div>
      </div>
    </div>
  `;
  const script = `
    var all = [];
    var folders = [];
    var scope = 'all';            // 'all' = every bookmark, '' = top level, otherwise a folder id
    var listEl = document.getElementById('list');
    var railEl = document.getElementById('bmRail');
    var dragEl = null;
    var railDropScope = null;     // rail entry currently aimed at during a row drag ('' = top level, folder id, null = none)
    var pendingMoveId = null;     // bookmark awaiting the "New folder…" flow

    // Rows are draggable whenever the sidebar search box is empty. What a
    // drop does depends on where it lands: aiming at a rail entry (a
    // folder, or the top level) MOVES the dragged bookmark there — that
    // works from any scope, the mixed "All bookmarks" view included —
    // while dropping between rows reorders the current scope, which is
    // only safe in a single-folder / top-level scope (a partial order over
    // the mixed view would push rows into the wrong place, so from there a
    // drag either lands on a rail target or snaps back).
    function searchActive() {
      var box = document.getElementById('pnSearch');
      return !!(box && box.value && box.value.trim());
    }
    function dragAllowed() {
      return !searchActive();
    }
    function clearRailDropHighlight() {
      railEl.querySelectorAll('.bm-rail-item.rail-drop-target').forEach(function (el) { el.classList.remove('rail-drop-target'); });
    }
    function folderById(id) {
      return folders.find(function (f) { return f.id === id; }) || null;
    }
    function folderNameOf(b) {
      var f = b.folderId ? folderById(b.folderId) : null;
      return f ? f.name : '';
    }
    function scoped() {
      if (scope === 'all') return all.slice();
      return all.filter(function (b) { return scope === '' ? !b.folderId : b.folderId === scope; });
    }

    function load() {
      return Promise.all([window.internalAPI.getBookmarks(), window.internalAPI.listFolders()]).then(function (res) {
        all = Array.isArray(res[0]) ? res[0] : [];
        folders = Array.isArray(res[1]) ? res[1] : [];
        // The scope's folder can vanish (a delete in another tab or window)
        // — fall back to the overview rather than an empty selection.
        if (scope !== 'all' && scope !== '' && !folderById(scope)) scope = 'all';
        render();
      });
    }

    var FOLDER_SVG = '<svg class="folder-glyph" viewBox="0 0 20 15" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round">' +
      '<path d="M1.5 2.5c0-.6.4-1 1-1h5l2 2.5h8c.6 0 1 .4 1 1v8.5c0 .6-.4 1-1 1h-15c-.6 0-1-.4-1-1z"/></svg>';
    var PLUS_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
      '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';

    // ---- folder rail (the left pane): scope switcher + folders ----
    function renderRail() {
      var topCount = all.filter(function (b) { return !b.folderId; }).length;
      function item(scopeValue, label, count, isFolder) {
        var cls = 'bm-rail-item' + (scope === scopeValue ? ' active' : '');
        var acts = '';
        if (isFolder) {
          acts = '<span class="r-act">' +
            '<button type="button" data-frename="' + escapeHtml(scopeValue) + '" title="Rename folder">Rename</button>' +
            '<button type="button" class="danger-text" data-fdelete="' + escapeHtml(scopeValue) + '" title="Delete folder">Delete</button>' +
            '</span>';
        }
        return '<div class="' + cls + '" role="button" tabindex="0" data-scope="' + escapeHtml(scopeValue) + '">' + (isFolder ? FOLDER_SVG : '') +
          '<span class="r-name">' + escapeHtml(label) + '</span>' + acts +
          '<span class="r-count">' + count + '</span></div>';
      }
      var html = item('all', 'All bookmarks', all.length, false) + item('', 'Top level', topCount, false);
      if (folders.length) html += '<div class="bm-rail-label">Folders</div>';
      folders.forEach(function (f) {
        var n = all.filter(function (b) { return b.folderId === f.id; }).length;
        html += item(f.id, f.name, n, true);
      });
      html += '<div class="bm-newfolder" id="newFolderBtn" role="button" tabindex="0">' + PLUS_SVG + '<span>New folder</span></div>';
      railEl.innerHTML = html;
      railEl.querySelectorAll('.bm-rail-item').forEach(function (it) {
        it.addEventListener('click', function () {
          scope = it.getAttribute('data-scope');
          render();
        });
      });
      railEl.querySelectorAll('button[data-frename]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          openFolderDialog(btn.getAttribute('data-frename'));
        });
      });
      railEl.querySelectorAll('button[data-fdelete]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var id = btn.getAttribute('data-fdelete');
          var f = folderById(id);
          if (!f) return;
          var n = all.filter(function (b) { return b.folderId === id; }).length;
          if (!window.confirm('Delete folder "' + f.name + '"?' + (n ? '\\n\\nIts ' + n + ' bookmark' + (n === 1 ? '' : 's') + ' move back to the top level — nothing is deleted.' : ''))) return;
          window.internalAPI.deleteFolder(id).then(function () {
            if (scope === id) scope = 'all';
            showToast('Folder deleted');
            load();
          });
        });
      });
      document.getElementById('newFolderBtn').addEventListener('click', function () { openFolderDialog(null); });
    }

    function rowHtml(b) {
      var icon = b.favicon
        ? '<img src="' + escapeHtml(b.favicon) + '" alt="" style="width:16px;height:16px;border-radius:3px;flex-shrink:0" onerror="this.remove()">'
        : '<span style="width:16px;height:16px;border-radius:3px;flex-shrink:0;background:var(--border);display:inline-block"></span>';
      var folderTag = (scope === 'all' && b.folderId)
        ? '<span class="folder-tag">' + escapeHtml(folderNameOf(b) || 'Folder') + '</span>'
        : '';
      // data-daybreak-nodrag keeps the page's link-drag relay out of the way:
      // dragging a row reorders the list, it never opens the row's site.
      return '<div class="p-row bm-page-row" data-filter data-bm-id="' + escapeHtml(b.id) + '" draggable="true" data-daybreak-nodrag>' +
        '<span class="drag-dots" title="Drag to reorder">&#8942;&#8942;</span>' +
        '<a class="p-title-link" href="' + escapeHtml(b.url) + '">' + icon +
        '<span style="min-width:0"><div class="p-title">' + escapeHtml(b.title || b.url) + '</div>' +
        '<div class="p-sub">' + folderTag + escapeHtml(b.url) + '</div></span></a>' +
        '<span class="row-act">' +
        '<button class="icon-btn" data-edit="' + escapeHtml(b.id) + '">Edit</button>' +
        '<button class="icon-btn" data-move="' + escapeHtml(b.id) + '">Move</button>' +
        '<button class="icon-btn" data-remove="' + escapeHtml(b.id) + '">Remove</button>' +
        '</span></div>';
    }

    function finishRowDrag() {
      if (!dragEl) return;
      dragEl.classList.remove('row-dragging');
      var droppedId = dragEl.getAttribute('data-bm-id');
      var target = railDropScope;
      dragEl = null;
      clearRailDropHighlight();
      railDropScope = null;
      if (target !== null) {
        // Dropped ON a rail entry: file the bookmark there — into the
        // folder (drag in) or out to the top level (drag out), from any
        // scope. "All bookmarks" is a virtual view and never a destination,
        // and dropping on the entry the row already lives in falls through
        // to the plain reorder below (it acts like an in-scope drop).
        var dropped = all.find(function (x) { return x.id === droppedId; });
        var currentFid = dropped && dropped.folderId ? dropped.folderId : null;
        var wanted = target === '' ? null : target;
        if (wanted !== currentFid) {
          var f = wanted ? folderById(wanted) : null;
          window.internalAPI.updateBookmark(droppedId, { folderId: wanted }).then(function () {
            showToast(f ? 'Bookmark moved to "' + f.name + '"' : 'Bookmark moved to the top level');
            load();
          }).catch(function () { load(); });
          return;
        }
      }
      if (scope === 'all' || searchActive()) { load(); return; } // no safe reorder from the mixed view — snap the preview back
      var ids = [];
      listEl.querySelectorAll('.p-row[data-bm-id]').forEach(function (r) { ids.push(r.getAttribute('data-bm-id')); });
      // Scoped: every dragged row joins the current scope's folder (no-op
      // while staying inside one scope), then takes the dropped order.
      window.internalAPI.reorderBookmarks({ ids: ids, folderId: scope === '' ? null : scope });
      // The reorder channel is fire-and-forget; re-fetching now is safe —
      // IPC messages from this page are processed in order, so the list
      // read back already reflects the new order.
      load();
    }

    // Rail drop targeting during a row drag: the rail entry under the
    // cursor (a folder or the top level — never the virtual "All bookmarks"
    // view) lights up and becomes the drop destination. Purely visual
    // tracking here; the actual move happens on dragend in finishRowDrag,
    // which reads railDropScope. Aiming at the rail never triggers the
    // row-to-row reorder preview — the pointer is not over any row there.
    document.addEventListener('dragover', function (e) {
      if (!dragEl) return;
      var t = e.target;
      var item = t && t.closest ? t.closest('.bm-rail-item') : null;
      var s = item ? item.getAttribute('data-scope') : null;
      // '' (the top level) is a real destination; 'all' and "no item" are not.
      var wanted = (s === null || s === 'all') ? null : s;
      if (wanted !== railDropScope) {
        clearRailDropHighlight();
        if (wanted !== null && item) {
          item.classList.add('rail-drop-target');
          railDropScope = wanted;
        } else {
          railDropScope = null;
        }
      }
    });

    function wireRow(row) {
      var id = row.getAttribute('data-bm-id');
      var rm = row.querySelector('button[data-remove]');
      if (rm) rm.addEventListener('click', function () {
        window.internalAPI.removeBookmark(id).then(load);
      });
      var mv = row.querySelector('button[data-move]');
      if (mv) mv.addEventListener('click', function () {
        var r = mv.getBoundingClientRect();
        openMoveMenu(id, Math.round(r.left), Math.round(r.bottom + 4));
      });
      var ed = row.querySelector('button[data-edit]');
      if (ed) ed.addEventListener('click', function () { openBmEditDialog(id); });
      var link = row.querySelector('a.p-title-link');
      if (link) {
        var href = link.getAttribute('href');
        // Same conventions as the bookmarks bar chips: plain click follows
        // the link in this tab, Ctrl/Cmd+click and middle-click open a
        // background tab.
        link.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); window.internalAPI.openInTab(href, { background: true }); }
        });
        link.addEventListener('auxclick', function (e) {
          if (e.button === 1) { e.preventDefault(); window.internalAPI.openInTab(href, { background: true }); }
        });
      }
      // Drag-to-reorder + drag-into-folder: hold a row, move it between the
      // others or over a rail entry, drop (see finishRowDrag for how the
      // drop is resolved).
      row.addEventListener('dragstart', function (e) {
        if (!dragAllowed()) { e.preventDefault(); return; }
        dragEl = row;
        railDropScope = null;
        clearRailDropHighlight();
        row.classList.add('row-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('application/x-daybreak-reorder', '1'); } catch (err) { /* guard anyway below */ }
          try { e.dataTransfer.setData('text/plain', ''); } catch (err2) { /* same */ }
        }
      });
      row.addEventListener('dragend', finishRowDrag);
      row.addEventListener('dragover', function (e) {
        if (!dragEl || dragEl === row) return;
        if (scope === 'all') return; // the mixed view never reorders — a rail drop is the only move from here
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        var r = row.getBoundingClientRect();
        var before = e.clientY < r.top + r.height / 2;
        if (before) listEl.insertBefore(dragEl, row);
        else if (row.nextSibling !== dragEl) listEl.insertBefore(dragEl, row.nextSibling);
      });
    }

    function render() {
      renderRail();
      var count = document.getElementById('bmCount');
      var shown = scoped();
      if (count) count.textContent = shown.length ? shown.length + ' bookmark' + (shown.length === 1 ? '' : 's') : '';

      if (!shown.length) {
        var emptyText = scope === 'all'
          ? 'No bookmarks yet'
          : (scope === '' ? 'No top-level bookmarks' : 'This folder is empty');
        listEl.innerHTML = '<div class="empty">' + emptyText + '</div>';
      } else {
        // Stored order IS the manual order now (the bar, the tiles and this
        // page all render the same array) — no reversing on top of it.
        listEl.innerHTML = shown.map(rowHtml).join('');
        listEl.querySelectorAll('.p-row[data-bm-id]').forEach(wireRow);
      }
      panelFilter();
    }

    // ---- move-to-folder menu (a row's Move button) ----
    var menuEl = document.getElementById('bmMenu');
    function closeMoveMenu() { menuEl.style.display = 'none'; }
    function openMoveMenu(id, x, y) {
      var b = all.find(function (x2) { return x2.id === id; });
      if (!b) return;
      var items = ['<div class="ctx-item" data-fid="">Top level</div>'];
      folders.forEach(function (f) {
        if (f.id !== b.folderId) items.push('<div class="ctx-item" data-fid="' + escapeHtml(f.id) + '">' + escapeHtml(f.name) + '</div>');
      });
      items.push('<div class="ctx-item" data-new="1">New folder&#8230;</div>');
      menuEl.innerHTML = items.join('');
      menuEl.querySelectorAll('.ctx-item').forEach(function (item) {
        item.addEventListener('click', function () {
          var fid = item.getAttribute('data-fid');
          var isNew = item.getAttribute('data-new') === '1';
          closeMoveMenu();
          if (isNew) { pendingMoveId = id; openFolderDialog(null); return; }
          window.internalAPI.updateBookmark(id, { folderId: fid === '' ? null : fid }).then(function () {
            showToast('Bookmark moved');
            load();
          });
        });
      });
      menuEl.style.display = 'block';
      var r = menuEl.getBoundingClientRect();
      menuEl.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
      menuEl.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    }
    document.addEventListener('mousedown', function (e) {
      if (menuEl.style.display === 'block' && !menuEl.contains(e.target)) closeMoveMenu();
    });
    window.addEventListener('blur', closeMoveMenu);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMoveMenu(); });

    // ---- new / rename folder dialog ----
    var backdrop = document.getElementById('folderBackdrop');
    var editingFolderId = null;
    function closeFolderDialog() { backdrop.style.display = 'none'; editingFolderId = null; }
    function openFolderDialog(id) {
      editingFolderId = id;
      var f = id ? folderById(id) : null;
      document.getElementById('folderDlgTitle').textContent = f ? 'Rename folder' : 'New folder';
      document.getElementById('folderName').value = f ? f.name : '';
      backdrop.style.display = 'flex';
      document.getElementById('folderName').focus();
    }
    function saveFolderDialog() {
      var name = document.getElementById('folderName').value;
      var wasRename = !!editingFolderId;
      var call = wasRename
        ? window.internalAPI.renameFolder(editingFolderId, name)
        : window.internalAPI.createFolder(name);
      call.then(function (res) {
        if (!res || res.ok === false) { showToast(res && res.error ? res.error : 'Could not save the folder'); return; }
        var targetFolderId = res.folder ? res.folder.id : editingFolderId;
        closeFolderDialog();
        if (!wasRename && pendingMoveId) {
          var mid = pendingMoveId;
          pendingMoveId = null;
          window.internalAPI.updateBookmark(mid, { folderId: targetFolderId }).then(function () {
            showToast('Bookmark moved');
            load();
          });
          return;
        }
        showToast(wasRename ? 'Folder renamed' : 'Folder created');
        load();
      });
    }
    document.getElementById('folderCancel').addEventListener('click', closeFolderDialog);
    document.getElementById('folderSave').addEventListener('click', saveFolderDialog);
    document.getElementById('folderName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveFolderDialog(); }
    });
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closeFolderDialog(); });

    // ---- edit bookmark dialog (name + URL, same rules as the bar editor:
    //      the main process resolves the URL like the address bar, and an
    //      emptied name falls back to the URL) ----
    var bmEditBackdrop = document.getElementById('bmEditBackdrop');
    var bmEditId = null;
    function closeBmEditDialog() { bmEditBackdrop.style.display = 'none'; bmEditId = null; }
    function openBmEditDialog(id) {
      var b = all.find(function (x) { return x.id === id; });
      if (!b) return;
      bmEditId = id;
      document.getElementById('bmEditName').value = b.title === b.url ? '' : (b.title || '');
      document.getElementById('bmEditUrl').value = b.url;
      bmEditBackdrop.style.display = 'flex';
      document.getElementById('bmEditName').focus();
    }
    function saveBmEditDialog() {
      if (!bmEditId) { closeBmEditDialog(); return; }
      window.internalAPI.updateBookmark(bmEditId, {
        title: document.getElementById('bmEditName').value,
        url: document.getElementById('bmEditUrl').value
      }).then(function () {
        closeBmEditDialog();
        showToast('Bookmark updated');
        load();
      });
    }
    document.getElementById('bmEditCancel').addEventListener('click', closeBmEditDialog);
    document.getElementById('bmEditSave').addEventListener('click', saveBmEditDialog);
    document.getElementById('bmEditName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('bmEditUrl').focus(); }
    });
    document.getElementById('bmEditUrl').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveBmEditDialog(); }
    });
    bmEditBackdrop.addEventListener('mousedown', function (e) { if (e.target === bmEditBackdrop) closeBmEditDialog(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && bmEditBackdrop.style.display === 'flex') { e.preventDefault(); closeBmEditDialog(); }
    });

    window.internalAPI.getBookmarks().then(function (list) { all = list || []; return window.internalAPI.listFolders(); }).then(function (fl) { folders = fl || []; render(); }).catch(function () { render(); });
    document.getElementById('openAllBtn').addEventListener('click', function () {
      var shown = scoped();
      if (!shown.length) return;
      shown.forEach(function (b) { window.internalAPI.openInTab(b.url, { background: true }); });
      showToast('Opened ' + shown.length + ' bookmark' + (shown.length === 1 ? '' : 's') + ' in background tabs');
    });
    document.getElementById('sortBtn').addEventListener('click', function () {
      var shown = scoped();
      if (shown.length < 2) return;
      var sorted = shown.slice().sort(function (a, b) {
        return String(a.title || a.url).localeCompare(String(b.title || b.url), undefined, { sensitivity: 'base' });
      });
      window.internalAPI.reorderBookmarks({ ids: sorted.map(function (b) { return b.id; }), folderId: scope === '' ? null : scope });
      showToast('Bookmarks sorted alphabetically');
      load();
    });
    document.getElementById('exportBtn').addEventListener('click', function () {
      window.internalAPI.exportData('bookmarks').then(function (res) {
        if (res && res.ok) showToast('Exported ' + res.count + ' bookmark' + (res.count === 1 ? '' : 's') + ' to ' + basename(res.path));
        else if (res && !res.canceled) showToast(res.error || 'Export failed');
      });
    });
    document.getElementById('importBtn').addEventListener('click', function () {
      window.internalAPI.importData('bookmarks').then(function (res) {
        if (res && res.ok) {
          showToast('Imported ' + res.imported + ' bookmark' + (res.imported === 1 ? '' : 's') + (res.skipped ? ' (' + res.skipped + ' skipped)' : ''));
          load();
        } else if (res && !res.canceled) showToast(res.error || 'Import failed');
      });
    });

    // Auto-sync: any bookmark or folder change — made here, on the bar, on
    // the star button, in the New Tab tiles or in another window —
    // re-renders the rail and the list without a manual reload.
    onStoreSync('bookmarks', load);
  `;
  return panelShell({ title: 'Bookmarks', active: 'bookmarks', search: 'Search bookmarks', body: body, script: script });
}
function historyPage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>History</h2>
        <div class="p-actions">
          <button class="secondary" id="exportBtn">Export JSON</button>
          <button class="secondary" id="importBtn">Import JSON</button>
          <button class="secondary danger-text" id="clearBtn">Clear all</button>
        </div>
      </div>
      <div id="list"><div class="empty">Loading…</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching history</div>
  `;
  const script = `
    var all = [];
    // The sidebar search box (panelFilter) filters these rows live by their
    // text — title, URL and timestamp.
    function render(list) {
      var el = document.getElementById('list');
      if (!list.length) {
        el.innerHTML = '<div class="empty">No history yet</div>';
      } else {
        el.innerHTML = list.slice().reverse().map(function (h) {
          var date = new Date(h.timestamp);
          return '<div class="p-row" data-filter>' +
            '<a class="p-title-link" href="' + escapeHtml(h.url) + '"><span style="min-width:0">' +
            '<div class="p-title">' + escapeHtml(h.title || h.url) + '</div>' +
            '<div class="p-sub">' + escapeHtml(h.url) + '</div></span></a>' +
            '<span class="p-meta">' + date.toLocaleString('en-US') + '</span>' +
            '<button class="icon-btn" data-id="' + escapeHtml(h.id) + '">Remove</button></div>';
        }).join('');
        el.querySelectorAll('button[data-id]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            window.internalAPI.removeHistory(btn.getAttribute('data-id')).then(function (list) { all = list; render(all); });
          });
        });
      }
      panelFilter();
    }
    window.internalAPI.getHistory().then(function (list) { all = list; render(all); });
    document.getElementById('clearBtn').addEventListener('click', function () {
      window.internalAPI.clearHistory().then(function () { all = []; render(all); });
    });
    // Auto-sync: entries are written while browsing (or removed/cleared
    // from anywhere), so an open History page refreshes itself instead of
    // showing last load's rows.
    onStoreSync('history', function () {
      window.internalAPI.getHistory().then(function (list) { all = list; render(all); });
    });
    document.getElementById('exportBtn').addEventListener('click', function () {
      window.internalAPI.exportData('history').then(function (res) {
        if (res && res.ok) showToast('Exported ' + res.count + ' history item' + (res.count === 1 ? '' : 's') + ' to ' + basename(res.path));
        else if (res && !res.canceled) showToast(res.error || 'Export failed');
      });
    });
    document.getElementById('importBtn').addEventListener('click', function () {
      window.internalAPI.importData('history').then(function (res) {
        if (res && res.ok) {
          showToast('Imported ' + res.imported + ' history item' + (res.imported === 1 ? '' : 's') + (res.skipped ? ' (' + res.skipped + ' skipped)' : ''));
          window.internalAPI.getHistory().then(function (list) { all = list; render(all); });
        } else if (res && !res.canceled) showToast(res.error || 'Import failed');
      });
    });
  `;
  return panelShell({ title: 'History', active: 'history', search: 'Search history', body: body, script: script });
}

// Settings — built like a desktop browser's settings home: a fixed left
// navigation (search box on top, one link per section) next to the ACTIVE
// section's card. Clicking a nav item shows ONLY that section — the page
// never scrolls top-to-bottom through the whole settings document anymore.
// Sections: Appearance, Search engine, On startup, Downloads, Privacy and
// security, Site settings, Performance, About Daybreak.
// Every other internal page (except the New Tab page and the 2FA app)
// shares the same visual language through panelShell() — sidebar with a
// search box and page links on the left, section cards on the right — but
// only Settings' sidebar links swap its own sections in and out.
// Every control saves the instant it changes (there is no Save button) —
// main.js re-layouts every window and re-pushes state on settings:set, so
// theme, bookmarks-bar and ad-blocker changes land everywhere at once.
// Each control maps onto an existing settings.json key, so this page adds
// no new IPC and no new persistence:
//   theme, showBookmarksBar → Appearance
//   searchEngine            → Search engine (radio list)
//   homepage                → On startup
//   adBlockEnabled          → Privacy and security
//   memorySaverEnabled      → Performance
//   (Downloads / About are actions and links, no new keys)
function settingsPage() {
  // The Developer row is the person (DEVELOPER above — package.json's
  // `author` is the legal company name now, see the constants' comment);
  // the Organization row still follows package.json when present.
  const dev = credit(DEVELOPER, DEVELOPER);
  const org = credit(pkg.organization, ORGANIZATION);
  const link = (c, label) => c.url
    ? `<a data-ext href="${escapeHtml(c.url)}" title="${escapeHtml(c.url)}" style="color:var(--accent);text-decoration:none;font-size:inherit">${escapeHtml(label || c.name)}</a>`
    : `<span style="color:var(--text-dim)">${escapeHtml(c.name || '—')}</span>`;
  const body = `
    <style>
      /* Page-scoped layout: reset the shared .wrap column so the fixed
         sidebar + scrolling content structure can take over. */
      .wrap { max-width: none; margin: 0; padding: 0; }
      .st-root { background: #f1f3f4; min-height: 100vh; --card: #ffffff; }
      body.dark .st-root { background: #202124; --card: #292a2d; }
      .st-nav {
        position: fixed; top: 0; bottom: 0; left: 0; width: 236px;
        padding: 14px 8px 20px; overflow-y: auto;
        background: var(--bg); border-right: 1px solid var(--border);
      }
      .st-search { position: relative; margin: 0 8px 14px; }
      .st-search input {
        width: 100%; padding: 9px 12px 9px 34px; border: 1px solid transparent;
        border-radius: 18px; background: #f1f3f4; color: var(--text);
        font-size: 13px; outline: none;
      }
      body.dark .st-search input { background: var(--hover); }
      .st-search input:focus { background: var(--bg); border-color: var(--accent); }
      .st-search svg {
        position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
        width: 14px; height: 14px; fill: none; stroke: var(--text-dim); stroke-width: 2;
      }
      .st-nav-item {
        display: block; width: 100%; text-align: left; padding: 9px 16px;
        border: none; background: transparent; color: var(--text-dim);
        font-size: 13px; line-height: 1.3; border-radius: 0 18px 18px 0;
        cursor: pointer; margin: 1px 0;
      }
      .st-nav-item:hover { background: var(--hover); color: var(--text); }
      .st-nav-item.active {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent); font-weight: 600;
      }
      .st-nav-label { padding: 16px 16px 5px; font-size: 11px; color: var(--text-dim); }
      .st-nav-sep { height: 1px; background: var(--border); margin: 12px 14px; }
      .st-main { margin-left: 236px; padding: 28px 0 120px; }
      /* Same widening as the panel pages' .pn-col — Settings cards must
         fill the window too, not sit in a narrow middle strip. */
      .st-col { max-width: 1080px; margin: 0 auto; padding: 0 24px; }
      section { scroll-margin-top: 20px; margin-bottom: 20px; }
      .card { background: var(--card); border-radius: 12px; padding: 4px 0 2px; }
      .card h2 { font-size: 15px; font-weight: 600; margin: 0; padding: 16px 20px 6px; }
      .srow {
        display: flex; align-items: center; gap: 16px;
        padding: 12px 20px; border-top: 1px solid var(--border);
      }
      .srow .s-main { flex: 1; min-width: 0; }
      .srow .s-title { font-size: 13.5px; color: var(--text); }
      .srow .s-desc { font-size: 12px; color: var(--text-dim); margin-top: 2px; line-height: 1.5; }
      /* Sized to match .s-title: an unstyled inline element here (the credit
         links below) would fall back to the browser's default font size and
         render visibly larger than the text around it. */
      .s-ctl { flex-shrink: 0; display: flex; align-items: center; gap: 8px; font-size: 13.5px; }
      .s-ctl .s-unit { color: var(--text-dim); font-size: 12px; white-space: nowrap; }
      .s-ctl input[type="number"] {
        padding: 6px 9px; border: 1px solid var(--border); border-radius: 6px;
        background: var(--bg); color: var(--text); font-size: 12.5px; outline: none;
      }
      .s-ctl input[type="number"]:focus { border-color: var(--accent); }
      .st-home input[type="text"] { width: 240px; }
      /* Site settings: grouped per-site rule blocks — one quiet group per
         origin with its remembered settings as sub-lines, so a site with
         several rules reads as one entry instead of N loose rows. */
      .srow.ss-site { align-items: flex-start; }
      .srow.ss-site .s-title { margin-bottom: 3px; }
      .srow.ss-site .s-desc.ss-rule { padding: 1px 0; }
      .s-ctl select + select { margin-left: 6px; }
      .se-option {
        display: flex; align-items: flex-start; gap: 14px;
        padding: 13px 20px; cursor: pointer; border-top: 1px solid var(--border);
      }
      .se-option:hover { background: var(--hover); }
      .se-option input {
        margin: 2px 0 0; width: 16px; height: 16px;
        accent-color: var(--accent); flex-shrink: 0; cursor: pointer;
      }
      .se-option .s-main { flex: 1; min-width: 0; }
      .se-option .s-title { display: block; font-size: 13.5px; color: var(--text); }
      .se-option .s-desc { display: block; font-size: 12px; color: var(--text-dim); margin-top: 2px; }
      /* Pill toggle switch (checkbox is real and focusable, only visuals are custom) */
      .switch { position: relative; display: inline-block; width: 38px; height: 20px; flex-shrink: 0; }
      .switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
      .switch .track {
        position: absolute; inset: 0; border-radius: 10px; background: var(--border);
        transition: background .14s ease; pointer-events: none;
      }
      .switch .track::after {
        content: ""; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px;
        border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25);
        transition: transform .14s ease;
      }
      .switch input:checked + .track { background: var(--accent); }
      .switch input:checked + .track::after { transform: translateX(18px); }
      .switch input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
      button.secondary.danger-text { color: var(--danger); }
      #noResults { padding: 48px 0; }
      @media (max-width: 760px) {
        .st-nav { position: static; width: auto; height: auto; border-right: none; border-bottom: 1px solid var(--border); }
        .st-main { margin-left: 0; }
      }
    </style>
    <div class="st-root">
      <aside class="st-nav">
        <div class="st-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>
          <input type="search" id="stSearch" placeholder="Search settings" autocomplete="off" aria-label="Search settings">
        </div>
        <nav aria-label="Settings sections">
          <button class="st-nav-item active" data-goto="appearance">Appearance</button>
          <button class="st-nav-item" data-goto="search">Search engine</button>
          <button class="st-nav-item" data-goto="startup">On startup</button>
          <button class="st-nav-item" data-goto="lock">Lock</button>
          <div class="st-nav-label">Advanced</div>
          <button class="st-nav-item" data-goto="downloads">Downloads</button>
          <button class="st-nav-item" data-goto="privacy">Privacy and security</button>
          <button class="st-nav-item" data-goto="sitesettings">Site settings</button>
          <button class="st-nav-item" data-goto="performance">Performance</button>
          <div class="st-nav-sep"></div>
          <button class="st-nav-item" data-goto="about">About Daybreak</button>
        </nav>
      </aside>
      <main class="st-main">
        <div class="st-col">
          <section id="sec-appearance" data-section="appearance">
            <div class="card">
              <h2>Appearance</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Theme</div>
                  <div class="s-desc">Applies to the toolbar, menus and every internal page; websites keep their own look</div>
                </div>
                <div class="s-ctl">
                  <select id="theme" aria-label="Theme">
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Show bookmarks bar</div>
                  <div class="s-desc">Shows your bookmarks under the address bar in every window</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="showBookmarksBar" aria-label="Show bookmarks bar"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">New tab background</div>
                  <div class="s-desc">White, the Aurora gradient, Black, or your own picture — picked on the home page itself with its Background button at the bottom of the page</div>
                </div>
                <div class="s-ctl"><button class="secondary" id="openHomeBackground">Open home page</button></div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">PDF viewer theme</div>
                  <div class="s-desc">The chrome around PDF documents — the reader is white by default and the document pages keep their own colors either way; the toolbar switch applies the same choice</div>
                </div>
                <div class="s-ctl">
                  <select id="pdfViewerTheme" aria-label="PDF viewer theme">
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
              </div>
            </div>
          </section>
          <section id="sec-search" data-section="search">
            <div class="card">
              <h2>Search engine</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Search engine used in the address bar</div>
                  <div class="s-desc">Anything typed that is not a URL is sent to this engine</div>
                </div>
              </div>
              <label class="se-option"><input type="radio" name="searchEngine" value="google"><span class="s-main"><span class="s-title">Google</span><span class="s-desc">google.com</span></span></label>
              <label class="se-option"><input type="radio" name="searchEngine" value="bing"><span class="s-main"><span class="s-title">Bing</span><span class="s-desc">bing.com</span></span></label>
              <label class="se-option"><input type="radio" name="searchEngine" value="duckduckgo"><span class="s-main"><span class="s-title">DuckDuckGo</span><span class="s-desc">duckduckgo.com</span></span></label>
            </div>
          </section>
          <section id="sec-startup" data-section="startup">
            <div class="card">
              <h2>On startup</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Homepage</div>
                  <div class="s-desc">Opened when Daybreak starts and whenever a new tab is created</div>
                </div>
                <div class="s-ctl st-home">
                  <input type="text" id="homepage" placeholder="daybreak://newtab" spellcheck="false" aria-label="Homepage">
                  <button class="icon-btn" id="homepageReset" title="Reset to the New Tab page">Reset</button>
                </div>
              </div>
            </div>
          </section>
          <section id="sec-lock" data-section="lock">
            <div class="card">
              <h2>Lock</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Lock Daybreak</div>
                  <div class="s-desc">Cover the whole browser behind the lock password: on launch, whenever a window is minimized, when the computer sleeps, and on demand with Ctrl+Shift+L or the menu's “Lock Daybreak”</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="appLockEnabled" aria-label="Lock Daybreak"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Lock the Passwords page</div>
                  <div class="s-desc">The vault starts closed on every fresh load of daybreak://passwords and hides reveal, copy and 2FA codes behind the same password until it is unlocked</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="pwVaultLock" aria-label="Lock the Passwords page"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Lock password</div>
                  <div class="s-desc" id="lockPwStatus">Checking…</div>
                  <div id="lockPwEditor" style="display:none;margin-top:10px;max-width:420px">
                    <div id="lockCurRow" style="margin-bottom:8px">
                      <input type="password" id="lockCurPw" placeholder="Current lock password" autocomplete="off" aria-label="Current lock password" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    </div>
                    <input type="password" id="lockNewPw" placeholder="New lock password" autocomplete="off" aria-label="New lock password" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <div style="display:flex;gap:8px;margin-top:10px">
                      <button class="secondary" id="lockPwCancel">Cancel</button>
                      <button class="secondary" id="lockPwSave">Save password</button>
                    </div>
                  </div>
                </div>
                <div class="s-ctl"><button class="secondary" id="lockPwBtn">Set…</button><button class="secondary danger-text" id="lockPwRemove" style="display:none">Remove</button></div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Lock screen background</div>
                  <div class="s-desc" id="lockBgDesc">Automatically follows the home page's backdrop — White with White, Aurora with Aurora, Black with Black — or pin the lock screen to its own choice here</div>
                </div>
                <div class="s-ctl">
                  <select id="lockBgSelect" aria-label="Lock screen background">
                    <option value="auto">Auto — follow the home page</option>
                    <option value="white">White</option>
                    <option value="aurora">Aurora</option>
                    <option value="black">Black</option>
                    <option value="custom">Custom picture…</option>
                  </select>
                  <input type="file" id="lockBgFile" accept="image/*" style="display:none">
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Lock now</div>
                  <div class="s-desc">Cover this browser with the lock screen immediately, regardless of the switches above</div>
                </div>
                <div class="s-ctl"><button class="secondary" id="lockNowBtn">Lock Daybreak</button></div>
              </div>
            </div>
          </section>
          <section id="sec-downloads" data-section="downloads">
            <div class="card">
              <h2>Downloads</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Location</div>
                  <div class="s-desc" id="dlFolderPath">Each download is saved here automatically — no save dialog, duplicate names get " (1)" appended</div>
                </div>
                <div class="s-ctl">
                  <button class="secondary" id="dlFolderChange">Change…</button>
                  <button class="secondary" id="dlFolderReset" title="Use the system's Downloads folder again">Use default</button>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Download list</div>
                  <div class="s-desc">Live progress and past downloads, on its own page</div>
                </div>
                <div class="s-ctl"><button class="secondary" id="openDownloads">Open page</button></div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Clear the download list</div>
                  <div class="s-desc">Removes the list entries; files already on disk are untouched</div>
                </div>
                <div class="s-ctl"><button class="secondary danger-text" id="clearDownloads">Clear list</button></div>
              </div>
            </div>
          </section>
          <section id="sec-privacy" data-section="privacy">
            <div class="card">
              <h2>Privacy and security</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Block ads &amp; trackers</div>
                  <div class="s-desc">Blocks known ad/tracker domains in every window, private ones included</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="adBlockEnabled" aria-label="Block ads and trackers"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Delete browsing history</div>
                  <div class="s-desc">Removes every entry from the History page; cannot be undone</div>
                </div>
                <div class="s-ctl"><button class="secondary danger-text" id="clearHistory">Delete…</button></div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Offer to save passwords</div>
                  <div class="s-desc">Asks to save logins you submit on websites; saved ones live on the Passwords page</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="savePasswords" aria-label="Offer to save passwords"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Auto-fill passwords</div>
                  <div class="s-desc">Fills the saved username and password into a matching site's login form while the fields are still empty; only saved sites are affected</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="autoFillPasswords" aria-label="Auto-fill passwords"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Saved passwords</div>
                  <div class="s-desc">Reveal, copy, edit or delete the logins Daybreak has saved</div>
                </div>
                <div class="s-ctl"><button class="secondary" id="openPasswords">Open page</button></div>
              </div>
            </div>
          </section>
          <section id="sec-performance" data-section="performance">
            <div class="card">
              <h2>Performance</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Memory Saver</div>
                  <div class="s-desc">A three-tier lifecycle for background tabs. After 30&nbsp;seconds hidden, timers and animations throttle. After the freeze delay below, a tab with no media or live connection is frozen — JavaScript pauses, everything else stays in memory, and returning to the tab resumes it instantly, in place. Daybreak never reloads a frozen tab to unfreeze it, however long it sat in the background; the renderer is only ever rebuilt when it has actually crashed, or — deliberately, under the two pressure thresholds below — when the system runs short of memory. Active tabs, pinned tabs, anything playing audio, pages using the camera or a live connection, and pages you typed into are never touched.</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="memorySaverEnabled" aria-label="Memory Saver"><span class="track"></span></label>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Freeze inactive tabs after</div>
                  <div class="s-desc">How long a hidden tab keeps running before it is frozen in place — any value from 1 to 60 minutes</div>
                </div>
                <div class="s-ctl">
                  <input type="number" id="freezeDelayMin" min="1" max="60" step="1" aria-label="Freeze delay in minutes" style="width:76px">
                  <span class="s-unit">minutes</span>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Discard tabs when free memory falls below</div>
                  <div class="s-desc">The last resort: a discarded tab reloads when you return to it. Any value from 0 (never discard) to 16384 MB. Never applies to protected tabs or the sites below.</div>
                </div>
                <div class="s-ctl">
                  <input type="number" id="discardRamMB" min="0" max="16384" step="128" aria-label="Free memory threshold in megabytes" style="width:92px">
                  <span class="s-unit">MB free</span>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Frozen tab cap</div>
                  <div class="s-desc">Once this many tabs sit frozen, the oldest ones are discarded to make room — 0 to 500, where 0 means no cap</div>
                </div>
                <div class="s-ctl">
                  <input type="number" id="frozenTabCap" min="0" max="500" step="1" aria-label="Frozen tab cap" style="width:76px">
                  <span class="s-unit">tabs</span>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Never discard these sites</div>
                  <div class="s-desc">One host per line, subdomains included automatically — <span style="font-family:ui-monospace,Consolas,monospace">mail.example.com</span> covers <span style="font-family:ui-monospace,Consolas,monospace">calendar.mail.example.com</span>. These tabs may still be throttled or frozen, but they are never discarded.</div>
                  <textarea id="neverDiscardSites" rows="4" spellcheck="false" aria-label="Sites that are never discarded" style="width:100%;max-width:560px;margin-top:8px;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;font-family:ui-monospace,Consolas,monospace;outline:none;resize:vertical"></textarea>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Live picture</div>
                  <div class="s-desc">See every process, the live tier counts and the archived-tab list on the Performance page</div>
                </div>
                <div class="s-ctl"><button class="secondary" id="openPerformance">Open page</button></div>
              </div>
            </div>
          </section>
          <section id="sec-sitesettings" data-section="sitesettings">
            <div class="card">
              <h2>Site settings</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Permissions websites ask for</div>
                  <div class="s-desc">The default for every site. "Ask" shows a prompt under the toolbar when a site needs something; answering Allow or Block there can remember that site — remembered choices are listed under Site rules.</div>
                </div>
              </div>
              <div id="permDefaults"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Site rules</div>
                  <div class="s-desc">Choices remembered for one site — a site rule always wins over the defaults above. Grouped by site; Remove falls that site back to the defaults.</div>
                </div>
                <div class="s-ctl"><select id="permAddKind" aria-label="Permission"></select><select id="permAddValue" aria-label="Setting"><option value="allow">Allow</option><option value="block">Block</option></select></div>
              </div>
              <div id="permSites"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-desc">Add a rule — type a site, pick the permission and the setting, then press Add</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="permOrigin" placeholder="https://example.com" spellcheck="false" aria-label="Site" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <button class="secondary" id="permAddBtn">Add</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="card">
              <h2>Website theme rules</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Force how one site renders</div>
                  <div class="s-desc">Dark uses the site's own dark styling and auto-darkens sites without one; Light forces the light look. The site-info popup's Website theme section sets the same rule.</div>
                </div>
              </div>
              <div id="siteThemeRules"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-desc">Add a theme rule — type a site and pick how it should render</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="siteThemeOrigin" placeholder="https://example.com" spellcheck="false" aria-label="Site for the theme rule" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <select id="siteThemeValue" aria-label="Theme"><option value="dark">Dark</option><option value="light">Light</option></select>
                    <button class="secondary" id="siteThemeAddBtn">Add</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="card">
              <h2>Pictures</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Load pages without images</div>
                  <div class="s-desc">A site on this list loads text and layout only — photos, thumbnails and banner graphics never load. Handy for slow or metered connections; the site-info popup sets the same rule.</div>
                </div>
              </div>
              <div id="siteImageRules"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-desc">Add a site — its pages will load without images</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="siteImageOrigin" placeholder="https://example.com" spellcheck="false" aria-label="Site for the no-picture rule" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <button class="secondary" id="siteImageAddBtn">Add</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="card">
              <h2>Download folders</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Give one site its own download folder</div>
                  <div class="s-desc">Everything downloaded from that exact host lands there; every other download keeps the folder chosen under Downloads &rarr; Location. A rule matches the exact host only: <strong>demo.sth.com</strong> never applies to <strong>sth.com</strong> or another subdomain. Rules are off by default — pick a folder to turn one on, and the toggle switches it off without losing the folder.</div>
                </div>
              </div>
              <div id="dlSiteFolders"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-desc">Add a site folder rule — type a host (paths are ignored; only the exact host matches), then pick its folder</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="dlSiteOrigin" placeholder="demo.example.com" spellcheck="false" aria-label="Site for the download folder" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <button class="secondary" id="dlSiteAddBtn">Choose folder&hellip;</button>
                  </div>
                </div>
              </div>
            </div>
          </section>
          <section id="sec-about" data-section="about">
            <div class="card">
              <h2>About Daybreak</h2>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Daybreak ${escapeHtml(pkg.version)}</div>
                  <div class="s-desc">Electron ${escapeHtml(process.versions.electron || '—')} · Chromium ${escapeHtml(process.versions.chrome || '—')} · Node ${escapeHtml(process.versions.node || '—')}</div>
                </div>
              </div>
              <div class="srow"><div class="s-main"><div class="s-title">Developer</div></div><div class="s-ctl">${link(dev)}</div></div>
              <div class="srow"><div class="s-main"><div class="s-title">Organization</div></div><div class="s-ctl">${link(org)}</div></div>
              <div class="srow"><div class="s-main"><div class="s-title">Source code</div></div><div class="s-ctl">${link(SOURCE_CODE, SOURCE_CODE.name)}</div></div>
            </div>
          </section>
          <div class="empty" id="noResults" style="display:none">No settings match your search</div>
        </div>
      </main>
    </div>
  `;
  const script = `
    var API = window.internalAPI;

    // Clamp for the free-form Memory Saver numbers. null/undefined/empty/
    // non-numeric input falls back to that control's shipped default; an
    // explicit number (0 included) is clamped to the nearest legal value —
    // typing 0 minutes lands on 1, -5 MB on 0, 99999 on the ceiling. The
    // same rules live in main.js's settings:set so a hand-edited file can
    // never disagree with what the page shows.
    function clampNum(raw, lo, hi, fb) {
      if (raw === null || raw === undefined || raw === '') return fb;
      var n = Number(raw);
      if (n !== n) return fb; // a non-numeric raw never equals itself
      return Math.max(lo, Math.min(hi, Math.round(n)));
    }

    // ---------- load current values ----------
    API.getSettings().then(function (s) {
      s = s || {};
      document.getElementById('theme').value = s.theme === 'dark' ? 'dark' : 'light';
      document.getElementById('showBookmarksBar').checked = !!s.showBookmarksBar;
      document.getElementById('adBlockEnabled').checked = s.adBlockEnabled !== false;
      document.getElementById('memorySaverEnabled').checked = s.memorySaverEnabled === true;
      // Free-form number inputs, through the shared clamp: a missing or
      // junk stored value lands on the shipped default, a real number is
      // clamped to its legal range (mirroring main.js's settings:set).
      document.getElementById('freezeDelayMin').value = String(clampNum(s.freezeDelayMin, 1, 60, 3));
      document.getElementById('discardRamMB').value = String(clampNum(s.discardRamMB, 0, 16384, 0));
      document.getElementById('frozenTabCap').value = String(clampNum(s.frozenTabCap, 0, 500, 0));
      document.getElementById('neverDiscardSites').value = s.neverDiscardSites || '';
      document.getElementById('savePasswords').checked = s.savePasswords !== false;
      document.getElementById('autoFillPasswords').checked = s.autoFillPasswords !== false;
      document.getElementById('homepage').value = s.homepage || 'daybreak://newtab';
      var radio = document.querySelector('input[name="searchEngine"][value="' + (s.searchEngine || 'google') + '"]');
      if (radio) radio.checked = true;
      document.getElementById('pdfViewerTheme').value = s.pdfViewerTheme === 'dark' ? 'dark' : 'light';
      lockBgPaint(s);
      __dbApplyDark(s);
    }).catch(function () {});

    document.getElementById('pdfViewerTheme').addEventListener('change', function () {
      API.setSettings({ pdfViewerTheme: this.value }).catch(function () { showToast('Could not save the setting'); });
    });

    // ---------- lock (1.6.0) ----------
    // Both switches live behind the lock password's existence: without one,
    // arming them cannot be saved (main.js keeps the switch inert but the
    // page asks for a password FIRST, so the user is never surprised at the
    // next launch). lockState also carries hasPassword, so the password row
    // renders Set… / Change… / Remove accordingly.
    function lockPaint(ls) {
      var has = ls && ls.hasPassword;
      document.getElementById('lockPwStatus').textContent = has
        ? 'A lock password is set \u2014 it guards the browser lock and the Passwords page.'
        : 'No lock password yet \u2014 set one first; both switches below only work with one.';
      document.getElementById('lockPwBtn').textContent = has ? 'Change\u2026' : 'Set\u2026';
      document.getElementById('lockPwRemove').style.display = has ? '' : 'none';
      // While the user is interacting with a switch, an async refresh must
      // not snap it back under their cursor — same rule as the auto-sync.
      var ae = document.activeElement ? document.activeElement.id : '';
      if (!has) {
        document.getElementById('appLockEnabled').disabled = true;
        document.getElementById('pwVaultLock').disabled = true;
        if (ae !== 'appLockEnabled') document.getElementById('appLockEnabled').checked = false;
        if (ae !== 'pwVaultLock') document.getElementById('pwVaultLock').checked = false;
      } else {
        document.getElementById('appLockEnabled').disabled = false;
        document.getElementById('pwVaultLock').disabled = false;
        if (ae !== 'appLockEnabled') document.getElementById('appLockEnabled').checked = ls.appLockEnabled === true;
        if (ae !== 'pwVaultLock') document.getElementById('pwVaultLock').checked = ls.pwVaultLock === true;
      }
    }
    function lockStateRefresh() {
      if (API.lockState) API.lockState().then(lockPaint).catch(function () {});
    }
    lockStateRefresh();
    onStoreSync('settings', lockStateRefresh);
    onStoreSync('settings', lockBgSync); // a backdrop change made in another window repaints the row live
    document.getElementById('lockPwBtn').addEventListener('click', function () {
      var ed = document.getElementById('lockPwEditor');
      ed.style.display = ed.style.display === 'none' ? '' : 'none';
      if (API.lockState) {
        API.lockState().then(function (ls) {
          document.getElementById('lockCurRow').style.display = (ls && ls.hasPassword) ? '' : 'none';
        }).catch(function () { document.getElementById('lockCurRow').style.display = ''; });
      }
      document.getElementById('lockCurPw').value = '';
      document.getElementById('lockNewPw').value = '';
    });
    document.getElementById('lockPwCancel').addEventListener('click', function () {
      document.getElementById('lockPwEditor').style.display = 'none';
    });
    document.getElementById('lockPwRemove').addEventListener('click', function () {
      if (!API.lockRemovePassword) return;
      var cur = window.prompt('Enter the current lock password to remove it. Both lock switches will be turned off.');
      if (cur === null) return;
      API.lockRemovePassword(cur).then(function (res) {
        if (res && res.ok) {
          showToast('Lock password removed \u2014 both lock switches are off');
          lockStateRefresh();
        } else {
          showToast((res && res.error) || 'The password could not be removed.');
        }
      }).catch(function () { showToast('The password could not be removed.'); });
    });
    document.getElementById('lockPwSave').addEventListener('click', function () {
      if (!API.lockSetPassword) return;
      var cur = document.getElementById('lockCurPw').value;
      var next = document.getElementById('lockNewPw').value;
      if (!next) { showToast('Enter a new password'); return; }
      API.lockSetPassword(cur, next).then(function (res) {
        if (res && res.ok) {
          document.getElementById('lockPwEditor').style.display = 'none';
          showToast('Lock password saved');
          lockStateRefresh();
        } else {
          showToast((res && res.error) || 'The password could not be saved.');
        }
      }).catch(function () { showToast('The password could not be saved.'); });
    });
    document.getElementById('appLockEnabled').addEventListener('change', function (e) {
      var on = e.target.checked;
      if (on) {
        if (API.lockState) {
          API.lockState().then(function (ls) {
            if (ls && ls.hasPassword) save({ appLockEnabled: true });
            else { e.target.checked = false; showToast('Set a lock password first (below)'); }
          }).catch(function () { e.target.checked = false; });
        }
      } else {
        save({ appLockEnabled: false });
      }
    });
    document.getElementById('pwVaultLock').addEventListener('change', function (e) {
      var on = e.target.checked;
      if (on) {
        if (API.lockState) {
          API.lockState().then(function (ls) {
            if (ls && ls.hasPassword) save({ pwVaultLock: true });
            else { e.target.checked = false; showToast('Set a lock password first (below)'); }
          }).catch(function () { e.target.checked = false; });
        }
      } else {
        save({ pwVaultLock: false });
      }
    });
    document.getElementById('lockNowBtn').addEventListener('click', function () {
      if (!API.lockNow) return;
      API.lockNow().then(function (res) {
        if (res && !res.ok) showToast((res && res.error) || 'Set a lock password first.');
      }).catch(function () {});
    });
    document.getElementById('openHomeBackground').addEventListener('click', function () {
      if (API && typeof API.openInTab === 'function') API.openInTab('daybreak://newtab');
      else window.location.href = 'daybreak://newtab';
    });

    // ---------- lock screen background (1.6.0) ----------
    // The lock cover mirrors the home page's backdrop by default ('auto' —
    // the same auto rule main.js's lockBackdrop applies when it serves the
    // cover); picking an explicit value here pins it. The custom picture
    // runs the same in-page downscale → JPEG → data-URL pipeline as the
    // home page's picker, so settings.json stays small and the cover never
    // loads anything but the stored image.
    function lockBgEffective(lb, hb, hasCustom) {
      if (lb === 'white' || lb === 'aurora' || lb === 'black') return lb;
      if (lb === 'custom' && hasCustom) return 'custom';
      return (hb === 'aurora' || hb === 'black') ? hb : 'white';
    }
    function lockBgPaint(s) {
      s = s || {};
      var lb = typeof s.lockBackground === 'string' ? s.lockBackground : 'auto';
      var sel = document.getElementById('lockBgSelect');
      if (sel) {
        if (document.activeElement !== sel) sel.value = lb;
        var eff = lockBgEffective(lb, s.homeBackground, typeof s.lockBackgroundCustom === 'string' && s.lockBackgroundCustom.length > 0);
        var names = { white: 'White', aurora: 'Aurora', black: 'Black', custom: 'your picture' };
        var desc = document.getElementById('lockBgDesc');
        if (desc) desc.textContent = lb === 'auto'
          ? 'Following the home page \u2014 the lock screen shows ' + (names[eff] || 'White') + '.'
          : 'Pinned to ' + (names[eff] || 'White') + ' \u2014 the home page no longer drives it.';
      }
    }
    function lockBgSync() {
      API.getSettings().then(lockBgPaint).catch(function () { /* keep what is shown */ });
    }
    document.getElementById('lockBgSelect').addEventListener('change', function (e) {
      var v = e.target.value;
      if (v === 'custom') {
        document.getElementById('lockBgFile').click(); // the paint happens when the picture lands
        return;
      }
      save({ lockBackground: v }, lockBgPaint);
    });
    document.getElementById('lockBgFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      if (!file) { lockBgSync(); return; } // the dialog was cancelled — snap the select back to the truth
      if (!/^image\\//.test(file.type)) { showToast('That file is not an image'); lockBgSync(); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var maxW = 1920;
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            cv.getContext('2d').drawImage(img, 0, 0, w, h);
            var data = cv.toDataURL('image/jpeg', 0.85);
            if (data.length > 3145728) {
              // Re-encode once at 1280px / lower quality before giving up.
              w = 1280;
              h = Math.round((img.naturalHeight || img.height) * 1280 / (img.naturalWidth || img.width));
              cv.width = w; cv.height = h;
              cv.getContext('2d').drawImage(img, 0, 0, w, h);
              data = cv.toDataURL('image/jpeg', 0.72);
            }
            if (data.length > 3145728) { showToast('That picture is too large'); lockBgSync(); return; }
            save({ lockBackground: 'custom', lockBackgroundCustom: data }, lockBgPaint);
          } catch (err) { showToast('That picture could not be used'); lockBgSync(); }
        };
        img.onerror = function () { showToast('That picture could not be read'); lockBgSync(); };
        img.src = reader.result;
      };
      reader.onerror = function () { showToast('That picture could not be read'); lockBgSync(); };
      reader.readAsDataURL(file);
    });

    // ---------- save on change (no Save button) ----------
    function save(patch, after) {
      API.setSettings(patch).then(function (s) {
        __dbApplyDark(s);
        if (after) after(s);
      }).catch(function () { showToast('Could not save the setting'); });
    }
    document.getElementById('theme').addEventListener('change', function (e) {
      save({ theme: e.target.value });
    });
    document.getElementById('showBookmarksBar').addEventListener('change', function (e) {
      save({ showBookmarksBar: e.target.checked });
    });
    document.getElementById('adBlockEnabled').addEventListener('change', function (e) {
      save({ adBlockEnabled: e.target.checked });
    });
    document.getElementById('memorySaverEnabled').addEventListener('change', function (e) {
      save({ memorySaverEnabled: e.target.checked });
    });
    document.getElementById('freezeDelayMin').addEventListener('change', function (e) {
      var v = clampNum(e.target.value, 1, 60, 3);
      e.target.value = String(v);
      save({ freezeDelayMin: v });
    });
    document.getElementById('discardRamMB').addEventListener('change', function (e) {
      var v = clampNum(e.target.value, 0, 16384, 1024);
      e.target.value = String(v);
      save({ discardRamMB: v });
    });
    document.getElementById('frozenTabCap').addEventListener('change', function (e) {
      var v = clampNum(e.target.value, 0, 500, 12);
      e.target.value = String(v);
      save({ frozenTabCap: v });
    });
    var neverDiscardInput = document.getElementById('neverDiscardSites');
    var neverDiscardTimer = null;
    neverDiscardInput.addEventListener('input', function () {
      if (neverDiscardTimer) clearTimeout(neverDiscardTimer);
      neverDiscardTimer = setTimeout(function () {
        neverDiscardTimer = null;
        save({ neverDiscardSites: neverDiscardInput.value });
      }, 500);
    });
    document.getElementById('savePasswords').addEventListener('change', function (e) {
      save({ savePasswords: e.target.checked });
    });
    document.getElementById('autoFillPasswords').addEventListener('change', function (e) {
      save({ autoFillPasswords: e.target.checked });
    });
    document.querySelectorAll('input[name="searchEngine"]').forEach(function (r) {
      r.addEventListener('change', function (e) { save({ searchEngine: e.target.value }); });
    });
    var homepage = document.getElementById('homepage');
    homepage.addEventListener('change', function () {
      var v = homepage.value.trim() || 'daybreak://newtab';
      homepage.value = v;
      save({ homepage: v });
    });
    document.getElementById('homepageReset').addEventListener('click', function () {
      homepage.value = 'daybreak://newtab';
      save({ homepage: 'daybreak://newtab' });
    });

    // ---------- actions (the destructive ones confirm first) ----------
    document.getElementById('openDownloads').addEventListener('click', function () {
      if (API && typeof API.openInTab === 'function') API.openInTab('daybreak://downloads');
      else window.location.href = 'daybreak://downloads';
    });
    document.getElementById('openPasswords').addEventListener('click', function () {
      if (API && typeof API.openInTab === 'function') API.openInTab('daybreak://passwords');
      else window.location.href = 'daybreak://passwords';
    });
    document.getElementById('openPerformance').addEventListener('click', function () {
      if (API && typeof API.openInTab === 'function') API.openInTab('daybreak://performance');
      else window.location.href = 'daybreak://performance';
    });
    document.getElementById('clearDownloads').addEventListener('click', function () {
      if (!window.confirm('Clear the download list? Files already on disk are not touched.')) return;
      API.clearDownloads().then(function () { showToast('Download list cleared'); });
    });
    document.getElementById('clearHistory').addEventListener('click', function () {
      if (!window.confirm('Delete all browsing history? This cannot be undone.')) return;
      API.clearHistory().then(function () { showToast('Browsing history deleted'); });
    });

    // ---------- Downloads: the save location ----------
    // The folder picker runs in the main process (native dialog); the page
    // only ever shows the resulting path. Empty = the system's own
    // Downloads folder, which is also the out-of-the-box default.
    function fmtDlFolder(res) {
      var pathEl = document.getElementById('dlFolderPath');
      var resetBtn = document.getElementById('dlFolderReset');
      if (!pathEl || !res) return;
      var eff = String(res.effective || '');
      var tail = eff.split(/[\\\\/]/).pop() || eff;
      pathEl.innerHTML = (res.isDefault
        ? '<b>' + escapeHtml(tail) + '</b> \u2014 the system default Downloads folder'
        : '<b>' + escapeHtml(tail) + '</b>') +
        '<br><span style="word-break:break-all">' + escapeHtml(eff) + '</span>';
      if (resetBtn) resetBtn.style.display = res.isDefault ? 'none' : '';
    }
    function loadDlFolder() {
      if (API && typeof API.getDownloadFolder === 'function') {
        API.getDownloadFolder().then(fmtDlFolder).catch(function () {});
      }
    }
    loadDlFolder();
    document.getElementById('dlFolderChange').addEventListener('click', function () {
      if (API && typeof API.chooseDownloadFolder !== 'function') return;
      API.chooseDownloadFolder().then(function (res) {
        if (res && res.ok) { fmtDlFolder(res); showToast('Download folder updated'); }
      }).catch(function () {});
    });
    document.getElementById('dlFolderReset').addEventListener('click', function () {
      if (API && typeof API.resetDownloadFolder !== 'function') return;
      API.resetDownloadFolder().then(function (res) {
        if (res && res.ok) { fmtDlFolder(res); showToast('Back to the default Downloads folder'); }
      }).catch(function () {});
    });
    onStoreSync('settings', loadDlFolder);

    // ---------- Site settings: permission defaults + site exceptions ----------
    // One row per permission kind (the Ask/Allow/Block default), then every
    // remembered site rule GROUPED BY SITE (one compact block per origin —
    // the setting each kind is pinned to, and one Remove that falls the
    // whole site back to the defaults), then the add form's pickers in the
    // section header. All values live in the main process's permissions.json;
    // the bridge calls validate everything there, so a bad origin or an
    // unknown kind simply returns not-ok and the toast says so instead of
    // silently keeping stale UI.
    var permLabels = {};
    function permSettingLabel(v) { return v === 'allow' ? 'Allowed' : v === 'block' ? 'Blocked' : 'Ask'; }
    function renderPermRules(rules) {
      var d = document.getElementById('permDefaults');
      var s = document.getElementById('permSites');
      if (!d) return;
      var html = '';
      (rules.kinds || []).forEach(function (k) {
        var label = (rules.labels && rules.labels[k]) || k;
        var cur = (rules.defaults && rules.defaults[k]) || 'ask';
        html += '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(label) + '</div></div>' +
          '<div class="s-ctl"><select data-pkind="' + escapeHtml(k) + '" aria-label="' + escapeHtml(label) + '">' +
          '<option value="ask"' + (cur === 'ask' ? ' selected' : '') + '>Ask (default)</option>' +
          '<option value="allow"' + (cur === 'allow' ? ' selected' : '') + '>Allow</option>' +
          '<option value="block"' + (cur === 'block' ? ' selected' : '') + '>Block</option>' +
          '</select></div></div>';
      });
      d.innerHTML = html;
      d.querySelectorAll('select[data-pkind]').forEach(function (sel) {
        sel.addEventListener('change', function () {
          API.setPermissionDefault(sel.getAttribute('data-pkind'), sel.value).then(function (res) {
            if (res && res.ok === false) showToast('Could not save the setting');
          }).catch(function () { showToast('Could not save the setting'); });
        });
      });
      // Site rules grouped by origin — one quiet group header per site,
      // one row per remembered kind, one Remove per site (not per kind).
      var sites = rules.sites || [];
      if (!sites.length) {
        s.innerHTML = '<div class="srow"><div class="s-main"><div class="s-desc">No site rules yet — every site follows the defaults above until a prompt is answered with Allow or Block, or a rule is added below.</div></div></div>';
      } else {
        var byOrigin = {};
        sites.forEach(function (r) { (byOrigin[r.origin] = byOrigin[r.origin] || []).push(r); });
        s.innerHTML = Object.keys(byOrigin).sort().map(function (origin) {
          var rows = byOrigin[origin].map(function (r) {
            var kl = (rules.labels && rules.labels[r.kind]) || r.kind;
            return '<div class="s-desc ss-rule">' + escapeHtml(kl) + ' — ' + permSettingLabel(r.setting) + '</div>';
          }).join('');
          return '<div class="srow ss-site"><div class="s-main"><div class="s-title">' + escapeHtml(origin) + '</div>' + rows + '</div>' +
            '<div class="s-ctl"><button class="icon-btn" data-porigin="' + escapeHtml(origin) + '">Remove</button></div></div>';
        }).join('');
      }
      s.querySelectorAll('button[data-porigin]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var origin = btn.getAttribute('data-porigin');
          var kinds = sites.filter(function (r) { return r.origin === origin; });
          // Remove kind by kind until the site is clean; each call is
          // independent, so the last one leaves nothing behind.
          var chain = Promise.resolve();
          kinds.forEach(function (r) {
            chain = chain.then(function () {
              return API.removePermissionSiteRule(origin, r.kind);
            });
          });
          chain.then(loadPermRules).catch(function () { showToast('Could not remove the rule'); loadPermRules(); });
        });
      });
    }
    function loadPermRules() {
      if (!API || typeof API.getPermissionRules !== 'function') return;
      API.getPermissionRules().then(function (rules) {
        if (!rules) return;
        permLabels = rules.labels || {};
        renderPermRules(rules);
        renderSiteThemeRules(rules.themes || []);
        renderSiteImageRules(rules.images || []);
        var ak = document.getElementById('permAddKind');
        if (ak) {
          ak.innerHTML = (rules.kinds || []).map(function (k) {
            return '<option value="' + escapeHtml(k) + '">' + escapeHtml(permLabels[k] || k) + '</option>';
          }).join('');
        }
      }).catch(function () { /* page opened outside Daybreak — nothing to fill */ });
    }
    loadPermRules();
    document.getElementById('permAddBtn').addEventListener('click', function () {
      var origin = document.getElementById('permOrigin').value.trim();
      if (!origin) { showToast('Type a site first, e.g. https://example.com'); return; }
      if (!/^https?:\\/\\//i.test(origin)) origin = 'https://' + origin;
      API.setPermissionSiteRule(origin, document.getElementById('permAddKind').value, document.getElementById('permAddValue').value)
        .then(function (res) {
          if (res && res.ok === false) { showToast('That site is not a valid URL'); return; }
          document.getElementById('permOrigin').value = '';
          showToast('Site rule saved');
          loadPermRules();
        })
        .catch(function () { showToast('Could not save the rule'); });
    });
    document.getElementById('permOrigin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('permAddBtn').click(); }
    });

    // ---------- Site settings: website theme + no-picture rules ----------
    // Both ride the same perm:getRules read (main.js attaches the flat
    // lists), are written through their dedicated handlers, and are removed
    // by writing the default back — one Add row per card, one Remove per
    // row, exactly the Site rules rhythm.
    function renderSiteThemeRules(rows) {
      var el = document.getElementById('siteThemeRules');
      if (!el) return;
      if (!rows.length) {
        el.innerHTML = '<div class="srow"><div class="s-main"><div class="s-desc">No theme rules yet — every site renders with its own look.</div></div></div>';
        return;
      }
      el.innerHTML = rows.map(function (r) {
        return '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(r.origin) + '</div>' +
          '<div class="s-desc">' + (r.value === 'dark' ? 'Dark' : 'Light') + '</div></div>' +
          '<div class="s-ctl"><button class="icon-btn" data-stheme="' + escapeHtml(r.origin) + '">Remove</button></div></div>';
      }).join('');
      el.querySelectorAll('button[data-stheme]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          API.setSiteTheme(btn.getAttribute('data-stheme'), 'default').then(loadPermRules)
            .catch(function () { showToast('Could not remove the rule'); loadPermRules(); });
        });
      });
    }
    function renderSiteImageRules(rows) {
      var el = document.getElementById('siteImageRules');
      if (!el) return;
      if (!rows.length) {
        el.innerHTML = '<div class="srow"><div class="s-main"><div class="s-desc">No sites on the list — every site loads its pictures.</div></div></div>';
        return;
      }
      el.innerHTML = rows.map(function (r) {
        return '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(r.origin) + '</div>' +
          '<div class="s-desc">Pictures blocked</div></div>' +
          '<div class="s-ctl"><button class="icon-btn" data-simg="' + escapeHtml(r.origin) + '">Remove</button></div></div>';
      }).join('');
      el.querySelectorAll('button[data-simg]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          API.setSiteImages(btn.getAttribute('data-simg'), 'default').then(loadPermRules)
            .catch(function () { showToast('Could not remove the rule'); loadPermRules(); });
        });
      });
    }
    document.getElementById('siteThemeAddBtn').addEventListener('click', function () {
      var origin = document.getElementById('siteThemeOrigin').value.trim();
      if (!origin) { showToast('Type a site first, e.g. https://example.com'); return; }
      if (!/^https?:\\/\\//i.test(origin)) origin = 'https://' + origin;
      API.setSiteTheme(origin, document.getElementById('siteThemeValue').value)
        .then(function (res) {
          if (res && res.ok === false) { showToast('That site is not a valid URL'); return; }
          document.getElementById('siteThemeOrigin').value = '';
          showToast('Theme rule saved');
          loadPermRules();
        })
        .catch(function () { showToast('Could not save the rule'); });
    });
    document.getElementById('siteThemeOrigin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('siteThemeAddBtn').click(); }
    });
    document.getElementById('siteImageAddBtn').addEventListener('click', function () {
      var origin = document.getElementById('siteImageOrigin').value.trim();
      if (!origin) { showToast('Type a site first, e.g. https://example.com'); return; }
      if (!/^https?:\\/\\//i.test(origin)) origin = 'https://' + origin;
      API.setSiteImages(origin, 'block')
        .then(function (res) {
          if (res && res.ok === false) { showToast('That site is not a valid URL'); return; }
          document.getElementById('siteImageOrigin').value = '';
          showToast('Pictures blocked for that site');
          loadPermRules();
        })
        .catch(function () { showToast('Could not save the rule'); });
    });
    document.getElementById('siteImageOrigin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('siteImageAddBtn').click(); }
    });

    // ---------- Site settings: per-site download folders ----------
    // One site, one folder: every file downloaded FROM that exact host lands
    // in its own directory, everything else keeps the folder chosen under
    // Downloads → Location. Each rule has its own On/Off toggle (off by
    // default — choosing a folder turns it on; the toggle parks it without
    // losing the folder). The rules live in settings.json in the main
    // process (settings.siteDownloadFolders, keyed by the bare host); the
    // picker runs THERE, so this page only ever sees the folder path for
    // display.
    function renderSiteFolders(res) {
      var el = document.getElementById('dlSiteFolders');
      if (!el) return;
      var rows = (res && res.folders) || [];
      if (!rows.length) {
        el.innerHTML = '<div class="srow"><div class="s-main"><div class="s-desc">No site folders yet — every download goes to the general Location until a rule is added below.</div></div></div>';
        return;
      }
      el.innerHTML = rows.map(function (r) {
        var on = r.enabled !== false;
        return '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(r.origin) +
          ' <span class="sf-state" style="font-size:10px;font-weight:700;letter-spacing:.05em;color:' + (on ? 'var(--accent)' : 'var(--text-dim)') + '">' + (on ? 'ON' : 'OFF') + '</span></div>' +
          '<div class="s-desc">' + escapeHtml(r.folder) + (r.exists ? '' : ' — this folder no longer exists; downloads fall back to the general Location') + '</div></div>' +
          '<div class="s-ctl"><label class="sf-switch"><input type="checkbox" data-sftoggle="' + escapeHtml(r.origin) + '"' + (on ? ' checked' : '') + ' aria-label="Toggle the rule for ' + escapeHtml(r.origin) + '"><span class="track"></span></label>' +
          '<button class="icon-btn" data-sfchange="' + escapeHtml(r.origin) + '">Change</button>' +
          '<button class="icon-btn" data-sfremove="' + escapeHtml(r.origin) + '">Remove</button></div></div>';
      }).join('');
      var style = document.getElementById('dlSiteSwitchStyle');
      if (!style) {
        style = document.createElement('style');
        style.id = 'dlSiteSwitchStyle';
        style.textContent = '.sf-switch { position:relative; display:inline-block; width:34px; height:18px; flex-shrink:0; vertical-align:middle; }' +
          '.sf-switch input { position:absolute; opacity:0; width:100%; height:100%; margin:0; cursor:pointer; }' +
          '.sf-switch .track { position:absolute; inset:0; background:var(--border); border-radius:10px; transition:background .15s ease; }' +
          '.sf-switch .track::after { content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:var(--card); transition:transform .15s ease; }' +
          '.sf-switch input:checked + .track { background:var(--accent); }' +
          '.sf-switch input:checked + .track::after { transform:translateX(16px); }' +
          '.s-ctl { display:flex; align-items:center; gap:6px; }';
        document.head.appendChild(style);
      }
      el.querySelectorAll('input[data-sftoggle]').forEach(function (chk) {
        chk.addEventListener('change', function () {
          API.setSiteDownloadFolderEnabled(chk.getAttribute('data-sftoggle'), chk.checked).then(function (out) {
            if (out && out.ok === false) { showToast('Could not update the rule'); loadSiteFolders(); return; }
            showToast(chk.checked ? 'The rule is on — downloads from that host use their folder' : 'The rule is off — that host uses the general folder again');
            loadSiteFolders();
          }).catch(function () { showToast('Could not update the rule'); loadSiteFolders(); });
        });
      });
      el.querySelectorAll('button[data-sfchange]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          API.setSiteDownloadFolder(btn.getAttribute('data-sfchange')).then(function (out) {
            if (out && out.ok === false && out.error) showToast(out.error);
            loadSiteFolders();
          }).catch(function () { showToast('Could not change the folder'); });
        });
      });
      el.querySelectorAll('button[data-sfremove]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          API.removeSiteDownloadFolder(btn.getAttribute('data-sfremove')).then(function () {
            showToast('The site uses the general download folder again');
            loadSiteFolders();
          }).catch(function () { showToast('Could not remove the rule'); });
        });
      });
    }
    function loadSiteFolders() {
      if (!API || typeof API.getSiteDownloadFolders !== 'function') return;
      API.getSiteDownloadFolders().then(renderSiteFolders).catch(function () {});
    }
    loadSiteFolders();
    document.getElementById('dlSiteAddBtn').addEventListener('click', function () {
      var origin = document.getElementById('dlSiteOrigin').value.trim();
      if (!origin) { showToast('Type a site first, e.g. https://example.com'); return; }
      if (!/^https?:\\/\\//i.test(origin)) origin = 'https://' + origin;
      API.setSiteDownloadFolder(origin).then(function (out) {
        if (out && out.ok) {
          document.getElementById('dlSiteOrigin').value = '';
          showToast('Downloads from ' + out.origin + ' will go to their own folder');
          loadSiteFolders();
        } else if (out && out.error) {
          showToast(out.error);
        }
      }).catch(function () { showToast('Could not set the folder'); });
    });
    document.getElementById('dlSiteOrigin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('dlSiteAddBtn').click(); }
    });

    // ---------- sidebar: one section at a time ----------
    // Chrome-style section pages: clicking a nav item shows ONLY that
    // section — the page never scrolls top-to-bottom through several
    // sections anymore. A section taller than the window still scrolls
    // within itself (a long list such as Site settings stays reachable),
    // but two sections are never on screen at once. The active nav item is
    // therefore just the shown section; no scroll-spy exists anymore.
    var navItems = document.querySelectorAll('.st-nav-item[data-goto]');
    var sections = document.querySelectorAll('section[data-section]');
    var currentSection = 'appearance';
    function setActive(id) {
      navItems.forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-goto') === id);
      });
    }
    function showSection(id, keepHash) {
      var target = document.getElementById('sec-' + id);
      if (!target) return;
      currentSection = id;
      sections.forEach(function (sec) { sec.style.display = (sec === target) ? '' : 'none'; });
      setActive(id);
      // The previous section's scroll position must not leak into this one.
      window.scrollTo(0, 0);
      // Reflect the section in the URL (replaceState — no history entries)
      // so daybreak://settings#performance is re-loadable and copyable.
      if (keepHash !== false) {
        try { history.replaceState(null, '', '#' + id); } catch (e) { /* not fatal */ }
      }
    }
    navItems.forEach(function (b) {
      b.addEventListener('click', function () {
        showSection(b.getAttribute('data-goto'));
      });
    });
    // Deep link: daybreak://settings#<section> — sent by the URL-bar
    // site-info popup's "Manage in Settings" button (#sitesettings) and by
    // the standalone Performance page's settings link (#performance). The
    // short wait lets the layout settle so the section shows with correct
    // geometry. Unknown hashes fall through harmlessly to Appearance.
    var hashSection = (location.hash || '').replace(/^#/, '');
    if (hashSection && document.getElementById('sec-' + hashSection)) {
      setTimeout(function () { showSection(hashSection); }, 80);
    }
    showSection(currentSection, false);

    // ---------- settings search: hide non-matching rows, collapse empty sections ----------
    // Searching is the ONE state where several sections show at once
    // (filtered to matching rows) — results across sections have to be
    // reachable somewhere. Clearing the search restores the single-section
    // view of whatever section was active before.
    var searchBox = document.getElementById('stSearch');
    function applyFilter() {
      var q = searchBox.value.trim().toLowerCase();
      if (!q) {
        sections.forEach(function (sec) {
          sec.querySelectorAll('.srow, .se-option').forEach(function (row) { row.style.display = ''; });
        });
        showSection(currentSection, false);
        document.getElementById('noResults').style.display = 'none';
        return;
      }
      var any = false;
      sections.forEach(function (sec) {
        var rows = sec.querySelectorAll('.srow, .se-option');
        var shown = 0;
        rows.forEach(function (row) {
          var hit = row.textContent.toLowerCase().indexOf(q) >= 0;
          row.style.display = hit ? '' : 'none';
          if (hit) shown++;
        });
        var visible = shown > 0;
        sec.style.display = visible ? '' : 'none';
        if (visible) any = true;
      });
      document.getElementById('noResults').style.display = any ? 'none' : '';
    }
    searchBox.addEventListener('input', applyFilter);
    searchBox.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        searchBox.value = '';
        applyFilter();
        searchBox.blur();
      }
    });

    // ---------- credit links open inside Daybreak (same wiring as the About page) ----------
    (function () {
      function openCredit(url, background) {
        if (API && typeof API.openInTab === 'function') {
          var p = API.openInTab(url, { background: !!background });
          if (p && typeof p.catch === 'function') {
            p.catch(function () { window.location.href = url; });
          }
          return;
        }
        window.location.href = url;
      }
      document.querySelectorAll('a[data-ext]').forEach(function (a) {
        var url = a.getAttribute('href');
        if (!url) return;
        a.addEventListener('auxclick', function (e) {
          if (e.button === 1) { e.preventDefault(); openCredit(url, true); }
        });
        a.addEventListener('click', function (e) {
          e.preventDefault();
          openCredit(url, e.ctrlKey || e.metaKey);
        });
      });
    })();

    // ---------- auto-sync: settings changed in another window ----------
    // Re-apply the current values so the page never shows a stale toggle,
    // but skip the control the user is typing in — a change made elsewhere
    // must not stomp an in-progress edit.
    onStoreSync('settings', function () {
      API.getSettings().then(function (s) {
        s = s || {};
        var activeId = document.activeElement ? document.activeElement.id : '';
        if (activeId !== 'theme') document.getElementById('theme').value = s.theme === 'dark' ? 'dark' : 'light';
        if (activeId !== 'showBookmarksBar') document.getElementById('showBookmarksBar').checked = !!s.showBookmarksBar;
        if (activeId !== 'adBlockEnabled') document.getElementById('adBlockEnabled').checked = s.adBlockEnabled !== false;
        if (activeId !== 'memorySaverEnabled') document.getElementById('memorySaverEnabled').checked = s.memorySaverEnabled === true;
        if (activeId !== 'freezeDelayMin') {
          document.getElementById('freezeDelayMin').value = String(clampNum(s.freezeDelayMin, 1, 60, 3));
        }
        if (activeId !== 'discardRamMB') document.getElementById('discardRamMB').value = String(clampNum(s.discardRamMB, 0, 16384, 0));
        if (activeId !== 'frozenTabCap') document.getElementById('frozenTabCap').value = String(clampNum(s.frozenTabCap, 0, 500, 0));
        if (activeId !== 'neverDiscardSites') document.getElementById('neverDiscardSites').value = s.neverDiscardSites || '';
        if (activeId !== 'savePasswords') document.getElementById('savePasswords').checked = s.savePasswords !== false;
        if (activeId !== 'autoFillPasswords') document.getElementById('autoFillPasswords').checked = s.autoFillPasswords !== false;
        if (activeId !== 'homepage') document.getElementById('homepage').value = s.homepage || 'daybreak://newtab';
        var wanted = s.searchEngine || 'google';
        var radio = document.querySelector('input[name="searchEngine"][value="' + wanted + '"]');
        if (radio && !radio.checked && document.activeElement !== radio) {
          document.querySelectorAll('input[name="searchEngine"]').forEach(function (r2) { r2.checked = false; });
          radio.checked = true;
        }
        __dbApplyDark(s);
      }).catch(function () {});
      // Permission rules ride the same broadcast (main.js announces them
      // through the settings kind): defaults and site rules changed in
      // another window re-render here, and a dropdown the user is NOT
      // holding follows along. Per-site download folders ride it too.
      loadPermRules();
      loadSiteFolders();
    });
  `;
  return shell('Settings', body, script);
}

function downloadsPage() {
  const body = `
    <style>
      /* The Download settings section: the panel shell ships no switch and
         no select chrome of its own, so this page carries the few pieces it
         needs (page-scoped, same visual language as the Settings page). */
      .dl-switch { position: relative; display: inline-block; width: 38px; height: 20px; flex-shrink: 0; }
      .dl-switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
      .dl-switch .track { position: absolute; inset: 0; background: var(--border); border-radius: 10px; transition: background .15s ease; }
      .dl-switch .track::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--card); transition: transform .15s ease; }
      .dl-switch input:checked + .track { background: var(--accent); }
      .dl-switch input:checked + .track::after { transform: translateX(18px); }
      .dl-switch input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
      .p-ctl select { font-family: inherit; font-size: 12.5px; color: var(--text); background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 5px 8px; outline: none; cursor: pointer; }
      .p-ctl select:disabled { opacity: .45; cursor: default; }
      .p-ctl button.secondary { font-size: 12px; padding: 5px 10px; }
      .p-row.dl-off { opacity: .55; }
      .dl-errline { color: var(--danger); font-size: 11.5px; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* The diagnostics line (plan §5.4): probe/first-byte/socket/retry
         aggregates, dimmer than the progress line so it reads as metadata. */
      .dl-diagline { color: var(--text-dim); font-size: 10.5px; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .75; }
    </style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Downloads</h2>
        <div class="p-actions"><button class="secondary danger-text" id="clearBtn">Clear list</button></div>
      </div>
      <div id="dlVerifyStrip" style="display:none;padding:10px 14px;border-bottom:1px solid var(--border);background:var(--panel)">
        <div style="font-size:12.5px;font-weight:600;margin-bottom:2px" id="dlVerifyName"></div>
        <div style="font-size:11.5px;color:var(--text-dim);margin-bottom:6px">Paste the digest the publisher published — "sha-256=9f86d0…", "SHA1: …" or just the hash. MD5, SHA-1, SHA-256 and SHA-512 are supported and the algorithm is recognized automatically.</div>
        <div style="display:flex;gap:8px;align-items:center">
          <input id="dlVerifyInput" type="text" spellcheck="false" placeholder="e.g. 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" style="flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--text);background:var(--card);border:1px solid var(--border);border-radius:8px;padding:6px 9px;outline:none">
          <button class="secondary" id="dlVerifyGo">Check</button>
          <button class="secondary" id="dlVerifyClose">Close</button>
        </div>
        <div class="dl-errline" id="dlVerifyErr" style="display:none"></div>
      </div>
      <div id="list"><div class="empty">Loading…</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching downloads</div>
    <section class="p-card" id="dlSettingsCard">
      <div class="p-head">
        <h2>Download settings</h2>
      </div>
      <div class="p-row">
        <div class="p-main">
          <div class="p-title">Turbo downloads</div>
          <div class="p-sub">Large files are fetched as several parallel connections when the server supports it. Small files, throttled servers and anything unusual automatically fall back to the standard download.</div>
        </div>
        <div class="p-ctl"><label class="dl-switch"><input type="checkbox" id="dlAccel" aria-label="Turbo downloads"><span class="track"></span></label></div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Parallel connections per download</div>
          <div class="p-sub">How many connections one download may split into — more connections usually mean more of your bandwidth on busy servers. Once a piece finishes, the biggest remaining piece is split again on a fresh connection, so finished connections never sit idle</div>
        </div>
        <div class="p-ctl">
          <select id="dlConn" aria-label="Parallel connections">
            <option value="1">1 connection</option>
            <option value="2">2 connections</option>
            <option value="4">4 connections</option>
            <option value="6">6 connections</option>
            <option value="8">8 connections</option>
            <option value="12">12 connections</option>
            <option value="16">16 connections</option>
            <option value="24">24 connections</option>
            <option value="32">32 connections</option>
          </select>
        </div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Connection ramp-up — experimental</div>
          <div class="p-sub">Start each download with half of its connection budget and add one connection every couple of seconds only while the total speed keeps climbing — kinder to servers and middleboxes that dislike connection bursts, and it stops on its own when more connections stop helping. Default off: every connection opens at once</div>
        </div>
        <div class="p-ctl"><label class="dl-switch"><input type="checkbox" id="dlRamp" aria-label="Connection ramp-up"><span class="track"></span></label></div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Split files larger than</div>
          <div class="p-sub">Files below this size use a single connection — splitting tiny files costs more than it saves</div>
        </div>
        <div class="p-ctl">
          <select id="dlSplit" aria-label="Split threshold">
            <option value="1">1 MB</option>
            <option value="2">2 MB</option>
            <option value="5">5 MB</option>
            <option value="10">10 MB</option>
            <option value="20">20 MB</option>
          </select>
        </div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Auto-retry attempts</div>
          <div class="p-sub">Every connection and the download itself retry this many times with backoff, and the whole download keeps auto-resuming on a growing delay — a dropped network heals itself, the partial file is never lost, and only a truly stubborn download settles as Failed with a Resume button</div>
        </div>
        <div class="p-ctl">
          <select id="dlRetry" aria-label="Auto-retry attempts">
            <option value="3">3 attempts</option>
            <option value="8">8 attempts</option>
            <option value="16">16 attempts</option>
            <option value="30">30 attempts</option>
          </select>
        </div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Speed limit</div>
          <div class="p-sub">A cap for one download's total speed across all of its connections — leave it unlimited for full speed</div>
        </div>
        <div class="p-ctl">
          <select id="dlCap" aria-label="Speed limit">
            <option value="0">Unlimited</option>
            <option value="512">512 KB/s</option>
            <option value="1024">1 MB/s</option>
            <option value="2048">2 MB/s</option>
            <option value="5120">5 MB/s</option>
            <option value="10240">10 MB/s</option>
          </select>
        </div>
      </div>
      <div class="p-row">
        <div class="p-main">
          <div class="p-title">Max parallel downloads</div>
          <div class="p-sub">How many downloads run at the same time — further downloads wait in the queue and start the moment a slot frees. "Start now" on a queued download jumps the queue</div>
        </div>
        <div class="p-ctl">
          <select id="dlMaxPar" aria-label="Max parallel downloads">
            <option value="0">Unlimited</option>
            <option value="1">1 at a time</option>
            <option value="2">2 at a time</option>
            <option value="3">3 at a time</option>
            <option value="5">5 at a time</option>
            <option value="8">8 at a time</option>
          </select>
        </div>
      </div>
      <div class="p-row" data-turbo-dep>
        <div class="p-main">
          <div class="p-title">Total bandwidth limit</div>
          <div class="p-sub">A cap for ALL running downloads combined, shared fairly between them and rebalanced as downloads start and finish — leave it unlimited for full speed. Applies to Turbo downloads</div>
        </div>
        <div class="p-ctl">
          <select id="dlGlobalCap" aria-label="Total bandwidth limit">
            <option value="0">Unlimited</option>
            <option value="1024">1 MB/s</option>
            <option value="5120">5 MB/s</option>
            <option value="10240">10 MB/s</option>
            <option value="51200">50 MB/s</option>
            <option value="102400">100 MB/s</option>
          </select>
        </div>
      </div>
      <div class="p-row">
        <div class="p-main">
          <div class="p-title">Location</div>
          <div class="p-sub" id="dlFolderPath">Each download is saved here automatically — no save dialog, duplicate names get " (1)" appended</div>
        </div>
        <div class="p-ctl">
          <button class="secondary" id="dlFolderChange">Change…</button>
          <button class="secondary" id="dlFolderReset" title="Use the system's Downloads folder again">Use default</button>
        </div>
      </div>
    </section>
  `;
  const script = `
    function fmt(n) {
      if (!n || n <= 0) return '0 B';
      var units = ['B', 'KB', 'MB', 'GB']; var i = 0;
      while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
      return n.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
    }
    function etaTxt(sec) {
      if (!isFinite(sec) || sec <= 0) return '';
      if (sec < 60) return Math.ceil(sec) + 's left';
      var m = Math.floor(sec / 60);
      if (m < 60) return m + 'm ' + Math.round(sec % 60) + 's left';
      return Math.floor(m / 60) + 'h ' + (m % 60) + 'm left';
    }
    function diagTxt(d) {
      // Phase 1 (§5.4): the per-download measurement aggregates, as one dim
      // line — first-byte and probe times, live/peak/average socket count
      // (the number that settles the per-host ceiling question), retries,
      // stalls, dynamic splits, and the slowest segment when it lags the
      // median noticeably (the imbalance signal).
      var g = d.diag;
      if (!g) return '';
      var parts = [];
      if (g.ttfbMs != null && g.ttfbMs >= 0) parts.push('first byte ' + g.ttfbMs + ' ms');
      if (g.probeMs != null && g.probeMs >= 0) parts.push('probe ' + g.probeMs + ' ms');
      if (g.peak > 0) {
        // A running download shows live/peak; a finished or failed one
        // keeps the aggregates as its record.
        parts.push(d.state === 'progressing'
          ? (g.socks + '/' + g.peak + ' sockets live (avg ' + (g.avg || 0) + ')')
          : ('peak ' + g.peak + ' sockets (avg ' + (g.avg || 0) + ')'));
      }
      if (g.retries > 0) parts.push('retries ' + g.retries);
      if (g.stalls > 0) parts.push('stalls ' + g.stalls);
      if (g.splits > 0) parts.push('splits ' + g.splits);
      if (g.medBps > 0 && g.slowBps > 0 && g.medBps > g.slowBps * 1.5) parts.push('slowest segment ' + fmt(g.slowBps) + '/s');
      return parts.join(' \\u00b7 ');
    }
    function row(d) {
      // Honest percent: FLOOR, never round, with one decimal inside the last
      // percent. Rounding showed "100%" while the tail was still streaming
      // (99.5%+ displayed as finished), which read as a frozen download —
      // the "stuck at a hundred percent" report — and hid the real remaining
      // bytes. The decimals keep the last percent visibly moving.
      var pctRaw = d.total > 0 ? (d.received / d.total) * 100 : 0;
      var pct = Math.min(100, pctRaw);
      var pctTxt = pct >= 99 ? (Math.floor(pct * 10) / 10).toFixed(1) : String(Math.floor(pct));
      var size = d.total > 0 ? (fmt(d.received) + ' of ' + fmt(d.total)) : fmt(d.received);
      var id = escapeHtml(d.id);
      var err = (d.state === 'interrupted' && d.error) ? '<div class="dl-errline">' + escapeHtml(d.error) + '</div>' : '';
      var diag = diagTxt(d);
      // Enterprise integrity (the aria2 --checksum / FDM verify feature):
      // the recorded checksum verdict, if the user verified this file.
      var cks = '';
      var cksColor = 'var(--text-dim)';
      if (d.checksum) {
        if (d.checksum.verifying) {
          cks = 'Verifying ' + String(d.checksum.algo || '').toUpperCase() + '\u2026';
        } else if (d.checksum.error) {
          cks = 'Checksum could not be computed: ' + d.checksum.error;
          cksColor = 'var(--danger)';
        } else if (d.checksum.ok) {
          cks = 'Checksum verified \u2014 ' + String(d.checksum.algo || '').toUpperCase() + ' matches the digest you gave';
          cksColor = 'var(--accent)';
        } else {
          cks = 'CHECKSUM MISMATCH \u2014 the file does not match the ' + String(d.checksum.algo || '').toUpperCase() + ' digest you gave (do not trust this copy)';
          cksColor = 'var(--danger)';
        }
      }
      var bar = '';
      var status;
      var line;
      if (d.state === 'completed') {
        status = 'Completed';
        line = fmt(d.total > 0 ? d.total : d.received);
      } else if (d.state === 'cancelled') {
        status = 'Cancelled';
        line = '';
      } else if (d.state === 'finishing') {
        // The engine's endgame: all bytes counted, sockets done, the file
        // being closed and verified. This is the honest replacement for the
        // old silent sit at 100% — the row says exactly what is happening.
        status = 'Finishing\u2026';
        line = size;
        bar = '<div class="progress-track"><div class="progress-fill" style="width:100%"></div></div>';
      } else if (d.state === 'paused') {
        // Stop means kept: the row shows exactly how much is on disk, and
        // Continue/Resume picks up from the exact offset (Cancel deletes).
        status = 'Stopped';
        line = size;
        bar = '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>';
      } else if (d.state === 'queued') {
        // The enterprise download queue (aria2 --max-concurrent-downloads):
        // every slot taken — this row waits and starts the moment one
        // frees. "Start now" jumps the queue on purpose.
        status = 'Queued';
        line = (size ? size + ' \u2014 ' : '') + 'waiting for a free download slot';
        bar = '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>';
      } else if (d.state === 'interrupted') {
        status = 'Failed';
        line = size;
      } else {
        status = pctTxt + '%' + (d.speed > 0 ? ' · ' + fmt(d.speed) + '/s' : '') +
          (d.connections > 1 ? ' · ' + d.connections + ' connections' : (d.connections === 1 ? ' · 1 connection' : ''));
        var eta = (d.speed > 0 && d.total > 0) ? ' — ' + etaTxt((d.total - d.received) / d.speed) : '';
        line = size + eta;
        bar = '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>';
      }
      var actions = '';
      if (d.state === 'completed') {
        actions = '<button class="icon-btn" data-open="' + id + '">Open</button>' +
          '<button class="icon-btn" data-inapp="' + id + '">Open in Daybreak</button>' +
          '<button class="icon-btn" data-show="' + id + '">Show in folder</button>' +
          '<button class="icon-btn" data-verify="' + id + '" title="Check the file against a published MD5 / SHA-1 / SHA-256 / SHA-512 digest">Verify</button>';
      } else if (d.state === 'progressing') {
        // Stop keeps bytes, Cancel deletes them — the copy makes the
        // difference explicit. Stop is the button the user asked for:
        // halting a running download must never require killing the
        // internet or throwing the partial away.
        actions = '<button class="icon-btn" data-pause="' + id + '" title="Stop the download — what is already downloaded is kept; Continue picks up from there">Stop</button>' +
          '<button class="icon-btn" data-cancel="' + id + '" title="Cancel the download and delete the partial file">Cancel</button>';
      } else if (d.state === 'paused') {
        actions = (d.resumable ? '<button class="icon-btn" data-resume="' + id + '" title="Continue from where it stopped">Resume</button>' : '') +
          (d.url ? '<button class="icon-btn" data-retry="' + id + '" title="Throw the partial away and start over">Retry from start</button>' : '') +
          '<button class="icon-btn" data-cancel="' + id + '" title="Cancel the download and delete the partial file">Cancel</button>';
      } else if (d.state === 'queued') {
        actions = '<button class="icon-btn" data-resume="' + id + '" title="Start it now — it jumps the queue">Start now</button>' +
          '<button class="icon-btn" data-cancel="' + id + '" title="Remove it from the queue">Cancel</button>';
      } else if (d.state === 'interrupted' && d.resumable) {
        // Failed rows carry BOTH recovery buttons: Continue picks up from
        // the bytes already on disk (the normal path — an interrupted
        // download loses nothing), Retry throws the partial away and starts
        // the file over, for a partial that looks broken or a file that
        // changed on the server.
        actions = '<button class="icon-btn" data-resume="' + id + '">Continue</button>' +
          (d.url ? '<button class="icon-btn" data-retry="' + id + '">Retry</button>' : '') +
          (d.savePath ? '<button class="icon-btn" data-show="' + id + '">Show partial</button>' : '');
      }
      // filename/url come from the remote server (Content-Disposition, the
      // download URL) — page-controlled, so escaped.
      return '<div class="p-row" data-filter><div class="p-main"><div class="p-title">' + escapeHtml(d.filename) + '</div><div class="p-sub">' + escapeHtml(d.url) + '</div>' +
        (line ? '<div style="font-size:11px;color:var(--text-dim);margin-top:2px">' + line + '</div>' : '') +
        err + (diag ? '<div class="dl-diagline">' + escapeHtml(diag) + '</div>' : '') +
        (cks ? '<div style="font-size:10.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + cksColor + '">' + escapeHtml(cks) + '</div>' : '') + bar +
        '</div><span class="p-meta">' + status + '</span>' + actions + '</div>';
    }
    var lastList = [];
    function render(list) {
      lastList = list || [];
      var el = document.getElementById('list');
      if (!list.length) {
        el.innerHTML = '<div class="empty">No downloads yet</div>';
      } else {
        el.innerHTML = list.slice().reverse().map(row).join('');
        el.querySelectorAll('[data-open]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.openDownload(b.getAttribute('data-open')); });
        });
        el.querySelectorAll('[data-inapp]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.openDownloadInDaybreak(b.getAttribute('data-inapp')); });
        });
        el.querySelectorAll('[data-show]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.showDownloadInFolder(b.getAttribute('data-show')); });
        });
        el.querySelectorAll('[data-cancel]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.cancelDownload(b.getAttribute('data-cancel')); });
        });
        el.querySelectorAll('[data-pause]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.pauseDownload(b.getAttribute('data-pause')); });
        });
        el.querySelectorAll('[data-resume]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.resumeDownload(b.getAttribute('data-resume')); });
        });
        el.querySelectorAll('[data-retry]').forEach(function (b) {
          b.addEventListener('click', function () { window.internalAPI.retryDownload(b.getAttribute('data-retry')); });
        });
        el.querySelectorAll('[data-verify]').forEach(function (b) {
          b.addEventListener('click', function () { openVerify(b.getAttribute('data-verify')); });
        });
      }
      panelFilter();
    }
    // ---- the verify strip (enterprise integrity, the FDM verify action) ----
    // Lives OUTSIDE #list on purpose: the list re-renders on every store
    // sync, and a form inside it would be destroyed mid-typing. The strip
    // fills with the file's name, the digest goes to the main process, and
    // the verdict lands on the entry (rendered under the row) when the
    // streaming hash finishes.
    var verifyId = '';
    function openVerify(id) {
      var d = lastList.find(function (x) { return x.id === id; });
      if (!d) return;
      verifyId = id;
      document.getElementById('dlVerifyName').textContent = 'Verify ' + d.filename;
      var errEl = document.getElementById('dlVerifyErr');
      errEl.style.display = 'none';
      var inp = document.getElementById('dlVerifyInput');
      inp.value = (d.checksum && d.checksum.expected) || '';
      document.getElementById('dlVerifyStrip').style.display = 'block';
      inp.focus();
    }
    function closeVerify() {
      verifyId = '';
      document.getElementById('dlVerifyStrip').style.display = 'none';
      document.getElementById('dlVerifyErr').style.display = 'none';
      document.getElementById('dlVerifyInput').value = '';
    }
    function runVerify() {
      var inp = document.getElementById('dlVerifyInput');
      var errEl = document.getElementById('dlVerifyErr');
      errEl.style.display = 'none';
      if (!verifyId) return;
      window.internalAPI.verifyDownload(verifyId, inp.value).then(function (res) {
        if (res && res.ok) { closeVerify(); refresh(); }
        else {
          errEl.textContent = (res && res.error) || 'The digest could not be checked.';
          errEl.style.display = 'block';
        }
      });
    }
    document.getElementById('dlVerifyGo').addEventListener('click', runVerify);
    document.getElementById('dlVerifyClose').addEventListener('click', closeVerify);
    document.getElementById('dlVerifyInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') runVerify();
      if (e.key === 'Escape') closeVerify();
    });
    var timer = null;
    function refresh() {
      window.internalAPI.getDownloads().then(function (list) {
        render(list);
        // 'finishing' rows keep the poll alive too: the finalization flip is
        // broadcast immediately, but the poll is the belt-and-braces path —
        // a row must never sit at "Finishing…" on a stale page.
        var anyActive = list.some(function (d) { return d.state === 'progressing' || d.state === 'finishing'; });
        if (anyActive && !timer) timer = setInterval(refresh, 500);
        if (!anyActive && timer) { clearInterval(timer); timer = null; }
      });
    }
    refresh();
    document.getElementById('clearBtn').addEventListener('click', function () {
      window.internalAPI.clearDownloads().then(render);
    });
    // Auto-sync: a download started, progressed or finished anywhere shows
    // up here immediately (progress polling keeps running on top of it).
    onStoreSync('downloads', refresh);

    // ---- Download settings ----
    // Every value lives in the shared settings store, so the engine in the
    // main process reads the live numbers for the next download and the
    // Settings page's own Download section stays in sync for free.
    function paint(s) {
      if (!s) return;
      var accel = s.downloadAccelerator !== false;
      var accelEl = document.getElementById('dlAccel');
      if (accelEl) accelEl.checked = accel;
      var connEl = document.getElementById('dlConn');
      var splitEl = document.getElementById('dlSplit');
      var retryEl = document.getElementById('dlRetry');
      var capEl = document.getElementById('dlCap');
      var rampEl = document.getElementById('dlRamp');
      var gcapEl = document.getElementById('dlGlobalCap');
      var pick = function (el, v) {
        if (!el || !el.options) return;
        for (var i = 0; i < el.options.length; i++) {
          if (el.options[i].value === String(v)) { el.value = String(v); return; }
        }
      };
      pick(connEl, s.downloadConnections || 16);
      pick(splitEl, s.downloadSplitThreshold || 1);
      pick(retryEl, s.downloadRetries || 8);
      pick(capEl, s.downloadSpeedCap || 0);
      pick(gcapEl, s.downloadGlobalCapKBps || 0);
      var maxParEl = document.getElementById('dlMaxPar');
      pick(maxParEl, s.downloadMaxParallel || 0);
      if (rampEl) rampEl.checked = s.downloadRampUp === true;
      [connEl, splitEl, retryEl, capEl, rampEl, gcapEl].forEach(function (el) { if (el) el.disabled = !accel; });
      document.querySelectorAll('[data-turbo-dep]').forEach(function (r) { r.classList.toggle('dl-off', !accel); });
    }
    function save(patch) {
      window.internalAPI.setSettings(patch).then(paint);
    }
    window.internalAPI.getSettings().then(paint);
    onStoreSync('settings', function () { window.internalAPI.getSettings().then(paint); });
    document.getElementById('dlAccel').addEventListener('change', function () {
      save({ downloadAccelerator: this.checked });
    });
    document.getElementById('dlConn').addEventListener('change', function () {
      save({ downloadConnections: parseInt(this.value, 10) || 16 });
    });
    document.getElementById('dlRamp').addEventListener('change', function () {
      save({ downloadRampUp: this.checked });
    });
    document.getElementById('dlSplit').addEventListener('change', function () {
      save({ downloadSplitThreshold: parseInt(this.value, 10) || 1 });
    });
    document.getElementById('dlRetry').addEventListener('change', function () {
      save({ downloadRetries: parseInt(this.value, 10) || 8 });
    });
    document.getElementById('dlCap').addEventListener('change', function () {
      save({ downloadSpeedCap: parseInt(this.value, 10) || 0 });
    });
    document.getElementById('dlMaxPar').addEventListener('change', function () {
      save({ downloadMaxParallel: parseInt(this.value, 10) || 0 });
    });
    document.getElementById('dlGlobalCap').addEventListener('change', function () {
      save({ downloadGlobalCapKBps: parseInt(this.value, 10) || 0 });
    });
    var folderEl = document.getElementById('dlFolderPath');
    function paintFolder(res) {
      if (!folderEl || !res) return;
      folderEl.textContent = res.isDefault
        ? "Saved into the system's Downloads folder — " + res.effective
        : "Each download is saved here automatically — " + res.effective;
    }
    window.internalAPI.getDownloadFolder().then(paintFolder);
    document.getElementById('dlFolderChange').addEventListener('click', function () {
      window.internalAPI.chooseDownloadFolder().then(function (res) { if (res && res.ok) paintFolder({ effective: res.effective, isDefault: false }); });
    });
    document.getElementById('dlFolderReset').addEventListener('click', function () {
      window.internalAPI.resetDownloadFolder().then(function (res) { if (res && res.ok) paintFolder({ effective: res.effective, isDefault: true }); });
    });
  `;
  return panelShell({ title: 'Downloads', active: 'downloads', search: 'Search downloads', body: body, script: script });
}

// Ad blocker control center (daybreak://adblock). One page for the whole
// engine: the master switch, the lifetime statistics (total + the sites the
// blocker actually fired on), and the two per-site lists — sites where ads
// are allowed (the shield button's "always allow on this site" lands here)
// and extra hosts blocked by hand on top of the built-in list. All values
// live in the main process (settings.json + adblock-stats.json); every
// bridge call validates there, so this page never touches the stores
// directly and re-renders on the adblock/settings broadcasts.
function adblockPage() {
  const body = `
    <style>
      .ab-switch { position: relative; display: inline-block; width: 38px; height: 20px; flex-shrink: 0; }
      .ab-switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
      .ab-switch .track {
        position: absolute; inset: 0; border-radius: 10px; background: var(--border);
        transition: background .14s ease; pointer-events: none;
      }
      .ab-switch .track::after {
        content: ""; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px;
        border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25);
        transition: transform .14s ease;
      }
      .ab-switch input:checked + .track { background: var(--accent); }
      .ab-switch input:checked + .track::after { transform: translateX(18px); }
      .ab-total { display: flex; align-items: baseline; gap: 10px; padding: 12px 20px 4px; }
      .ab-total .num { font-size: 26px; font-weight: 600; color: var(--text); letter-spacing: -.01em; }
      .ab-total .lbl { font-size: 12px; color: var(--text-dim); }
      .ab-addrow { display: flex; gap: 8px; padding: 10px 20px 14px; flex-wrap: wrap; }
      .ab-addrow input {
        flex: 1; min-width: 180px; padding: 7px 10px; border: 1px solid var(--border);
        border-radius: 6px; background: var(--bg); color: var(--text); font-size: 12.5px; outline: none;
      }
      .ab-addrow input:focus { border-color: var(--accent); }
      .ab-site { font-size: 13px; }
      .ab-offnote { color: var(--text-dim); }
    </style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Ad blocker</h2>
        <div class="p-actions"><span class="p-ctl" id="abStateLabel"></span></div>
      </div>
      <div class="p-lede">Blocks requests to known ad and tracker domains before they load, and hides leftover ad containers on the page — in every window, private ones included. Turn it off globally here, or let ads through on individual sites with the lists below.</div>
      <div class="p-row si-row-switch">
        <div class="p-main">
          <div class="p-title ab-site">Block ads and trackers</div>
          <div class="p-sub">The master switch for the whole engine</div>
        </div>
        <label class="ab-switch"><input type="checkbox" id="abEnabled" aria-label="Block ads and trackers"><span class="track"></span></label>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Statistics</h2>
        <div class="p-actions"><button class="secondary danger-text" id="abResetStats">Reset statistics</button></div>
      </div>
      <div class="ab-total"><span class="num" id="abTotal">0</span><span class="lbl">ad and tracker requests blocked in total</span></div>
      <div id="abBySite"><div class="empty">Nothing blocked yet</div></div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Sites where ads are allowed</h2></div>
      <div class="p-lede">On these sites nothing is blocked at all — the ad blocker steps aside completely, exactly like the shield button's "always allow on this site".</div>
      <div id="abAllowList"></div>
      <div class="ab-addrow">
        <input type="text" id="abAllowInput" placeholder="example.com" spellcheck="false" aria-label="Site to allow ads on">
        <button class="secondary" id="abAllowAdd">Allow ads</button>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Always blocked sites</h2></div>
      <div class="p-lede">Extra hosts blocked by hand on top of the built-in ad list. A site here also covers its subdomains (example.com blocks cdn.example.com), and it wins over the allow list above.</div>
      <div id="abBlockList"></div>
      <div class="ab-addrow">
        <input type="text" id="abBlockInput" placeholder="ads.example.com" spellcheck="false" aria-label="Site to block ads on">
        <button class="secondary" id="abBlockAdd">Block site</button>
      </div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching rows</div>
  `;
  const script = `
    var state = null;
    function siteRow(site, btnLabel, action, cls) {
      return '<div class="p-row" data-filter><div class="p-main"><div class="p-title ab-site">' + escapeHtml(site) + '</div></div>' +
        '<button class="icon-btn ' + (cls || '') + '" data-site="' + escapeHtml(site) + '" data-act="' + action + '">' + btnLabel + '</button></div>';
    }
    function render() {
      var s = state || { enabled: true, allowed: [], blocked: [], total: 0, bySite: [] };
      var sw = document.getElementById('abEnabled');
      if (sw) sw.checked = s.enabled !== false;
      var lbl = document.getElementById('abStateLabel');
      if (lbl) {
        lbl.textContent = s.enabled !== false ? 'Blocking' : 'Off';
        lbl.className = 'p-ctl' + (s.enabled !== false ? '' : ' ab-offnote');
      }
      var totalEl = document.getElementById('abTotal');
      if (totalEl) totalEl.textContent = String(s.total || 0);
      var byEl = document.getElementById('abBySite');
      if (byEl) {
        if (!s.bySite || !s.bySite.length) byEl.innerHTML = '<div class="empty">Nothing blocked yet</div>';
        else byEl.innerHTML = s.bySite.map(function (r) {
          return '<div class="p-row" data-filter><div class="p-main"><div class="p-title ab-site">' + escapeHtml(r.site) + '</div></div>' +
            '<span class="p-meta">' + Number(r.count).toLocaleString('en-US') + ' blocked</span></div>';
        }).join('');
      }
      var allowEl = document.getElementById('abAllowList');
      if (allowEl) {
        allowEl.innerHTML = (!s.allowed || !s.allowed.length)
          ? '<div class="p-row"><div class="p-main"><div class="p-sub">No exceptions — the blocker runs everywhere.</div></div></div>'
          : s.allowed.map(function (site) { return siteRow(site, 'Remove', 'unallow', 'danger-text'); }).join('');
      }
      var blockEl = document.getElementById('abBlockList');
      if (blockEl) {
        blockEl.innerHTML = (!s.blocked || !s.blocked.length)
          ? '<div class="p-row"><div class="p-main"><div class="p-sub">No hand-added sites — the built-in list is doing the work.</div></div></div>'
          : s.blocked.map(function (site) { return siteRow(site, 'Remove', 'unblock', 'danger-text'); }).join('');
      }
      panelFilter();
    }
    function applyState(s) { state = s; render(); }
    function load() {
      window.internalAPI.getAdblockState().then(applyState).catch(function () {});
    }
    load();
    onStoreSync('adblock', load);
    onStoreSync('settings', load);
    document.getElementById('abEnabled').addEventListener('change', function (e) {
      window.internalAPI.setSettings({ adBlockEnabled: e.target.checked }).then(applyState);
    });
    document.getElementById('abAllowAdd').addEventListener('click', function () {
      var input = document.getElementById('abAllowInput');
      var v = (input.value || '').trim();
      if (!v) { showToast('Type a site first, e.g. example.com'); return; }
      // Allow = the per-site allow list; main.js validates and normalizes
      // the input ("https://example.com/x" collapses to example.com).
      window.internalAPI.allowSiteAds(v).then(function (res) {
        if (res && res.ok === false) { showToast(res.error || 'That is not a valid site address'); return; }
        input.value = '';
        showToast('Ads are allowed on ' + v.trim());
        applyState(res);
      }).catch(function () { showToast('Could not save the site'); });
    });
    document.getElementById('abBlockAdd').addEventListener('click', function () {
      var input = document.getElementById('abBlockInput');
      var v = (input.value || '').trim();
      if (!v) { showToast('Type a site first, e.g. ads.example.com'); return; }
      window.internalAPI.addBlockedSite(v).then(function (res) {
        if (res && res.ok === false) { showToast(res.error || 'That is not a valid site address'); return; }
        input.value = '';
        showToast('Blocking ' + v.trim() + ' and its subdomains');
        applyState(res);
      }).catch(function () { showToast('Could not save the site'); });
    });
    document.getElementById('abAllowInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('abAllowAdd').click(); }
    });
    document.getElementById('abBlockInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('abBlockAdd').click(); }
    });
    document.getElementById('abResetStats').addEventListener('click', function () {
      if (!window.confirm('Reset the blocked-request statistics? The site lists are not touched.')) return;
      window.internalAPI.resetAdblockStats().then(applyState);
    });
    document.body.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn) return;
      var site = btn.getAttribute('data-site');
      if (btn.getAttribute('data-act') === 'unallow') {
        window.internalAPI.removeAllowedSite(site).then(applyState);
      } else if (btn.getAttribute('data-act') === 'unblock') {
        window.internalAPI.removeBlockedSite(site).then(applyState);
      }
    });
  `;
  return panelShell({ title: 'Ad blocker', active: '', search: 'Search sites and stats', body: body, script: script });
}

// Saved logins (daybreak://passwords). Renders the main-process store's
// metadata only — the payload from pw:list never contains passwords, and a
// revealed password is written into its row with textContent, never markup.
// Never-save hosts get their own card so "Never" on the save bar is always
// reversible from here.
function passwordsPage() {
  const body = `
    <style>
      /* ---- Full-screen Proton Pass vault ----
         The one internal page that runs without the shared shell: it fills
         the window edge to edge with its own three panes — the category
         rail, the item list and the detail pane — the shape a dedicated
         password manager uses. Styled after Proton Pass's app window: the
         panes are glued edge to edge with hairline separators (no floating
         cards, no outer margins), the interaction color is Proton purple,
         text sits at .85/.6 alpha over white or a near-black purple base,
         and detail fields are full-width rows ruled off by hairlines
         instead of boxed cards. */
      html, body { height: 100%; }
      body { overflow: hidden; }
      .pwpro-root { height: 100vh; display: flex; flex-direction: column; }
      /* Proton's design tokens, applied page-wide (the modals included):
         purple #6d4aff interactions; dark theme on a near-black purple
         base with the sidebar one step darker than the content. */
      body {
        --accent: #6d4aff;
        --text: rgba(0, 0, 0, .85);
        --text-dim: rgba(0, 0, 0, .65);
        --border: rgba(0, 0, 0, .1);
        --hover: rgba(0, 0, 0, .055);
        --bg: #ffffff;
        --panel: #ffffff;
        --card: #ffffff;
        --pw-sidebg: #f7f7fa;
      }
      body.dark {
        --accent: #8f7bff;
        --text: rgba(255, 255, 255, .9);
        --text-dim: rgba(255, 255, 255, .6);
        --border: rgba(255, 255, 255, .11);
        --hover: rgba(255, 255, 255, .07);
        --bg: #141318;
        --panel: #1c1b22;
        --card: #1c1b22;
        --pw-sidebg: #0e0d12;
      }
      .pw-warn {
        margin: 0; padding: 9px 16px; font-size: 12px; color: var(--text); flex-shrink: 0;
        background: color-mix(in srgb, var(--danger) 12%, transparent);
        border-bottom: 1px solid var(--border);
      }
      .pwpro {
        flex: 1; min-height: 0;
        display: flex; gap: 0; padding: 0;
      }
      .pwpro-content { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .pwpro-panes {
        flex: 1; min-height: 0;
        display: grid; grid-template-columns: minmax(300px, 400px) minmax(0, 1fr);
        gap: 0;
      }
      .pwpro-side, .pwpro-listpane, .pwpro-detail {
        border-radius: 0; min-height: 0; min-width: 0;
      }
      .pwpro-side {
        width: 232px; flex-shrink: 0;
        background: var(--pw-sidebg); border-right: 1px solid var(--border);
        padding: 14px 10px 12px;
        display: flex; flex-direction: column; gap: 12px; overflow: hidden;
      }
      .pwpro-listpane { background: var(--bg); border-right: 1px solid var(--border); display: flex; flex-direction: column; }
      .pwpro-detail { background: var(--bg); }
      /* Top bar: the centered search and the purple New item button, the
         Proton Pass header shape. */
      .pwpro-top {
        display: flex; align-items: center; gap: 14px;
        padding: 10px 16px; background: var(--bg); border-bottom: 1px solid var(--border); flex-shrink: 0;
      }
      .pwpro-top .pwpro-search { flex: 1; max-width: 560px; margin: 0 auto; }
      .pwpro-top .pwpro-new { width: auto; padding: 0 16px; flex-shrink: 0; }
      .pwpro-brand { display: flex; align-items: center; gap: 9px; padding: 0 9px; font-size: 13.5px; font-weight: 600; color: var(--text); flex-shrink: 0; letter-spacing: -.01em; }
      .pwpro-mark {
        width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
        border: 2px solid var(--accent); border-bottom-color: transparent;
        transform: rotate(-45deg);
      }
      .pwpro-new {
        width: 100%; text-align: center; flex-shrink: 0; height: 36px; border-radius: 8px;
        border: none; background: var(--accent); color: #fff; font-size: 12.5px; font-weight: 600;
        cursor: pointer; transition: filter .1s ease;
      }
      .pwpro-new:hover { filter: brightness(1.08); }
      .pwpro-cats { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
      .pcat {
        display: flex; align-items: center; gap: 9px;
        padding: 7px 10px; border-radius: 8px; font-size: 12.5px;
        color: var(--text); cursor: pointer; border: none;
        background: transparent; text-align: left; width: 100%; flex-shrink: 0;
        transition: background-color .1s ease;
      }
      .pcat:hover { background: var(--hover); }
      .pcat.active {
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent); font-weight: 600;
      }
      .pcat.danger { color: var(--danger); }
      .pcat svg { width: 15px; height: 15px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
      .pcat svg .f { fill: currentColor; stroke: none; }
      .pcat-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .pcat-count { font-size: 10.5px; color: var(--text-dim); flex-shrink: 0; }
      .pcat.active .pcat-count { color: var(--accent); }
      /* Folder rail rows: hover Rename/Delete actions (same pattern as the
         bookmarks manager's rail) and the drop highlight while a dragged
         row is aimed at the folder. */
      .pcat-act { display: none; gap: 2px; flex-shrink: 0; }
      .pcat:hover .pcat-act { display: inline-flex; }
      .pcat-act button {
        border: none; background: transparent; color: var(--text-dim);
        font-size: 10px; cursor: pointer; padding: 2px 4px; border-radius: 4px;
      }
      .pcat-act button:hover { background: var(--border); color: var(--text); }
      .pcat-act button.danger-text { color: var(--danger); }
      .pcat.rail-drop-target { background: color-mix(in srgb, var(--accent) 24%, transparent); }
      .pcat-new {
        display: flex; align-items: center; gap: 8px; padding: 6px 10px;
        border-radius: 8px; font-size: 12px; color: var(--text-dim);
        cursor: pointer; border: none; background: transparent; text-align: left; width: 100%;
      }
      .pcat-new:hover { background: var(--hover); color: var(--text); }
      .pcat-new svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; flex-shrink: 0; }
      .pcat-sep { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--text-dim); padding: 8px 10px 2px; flex-shrink: 0; }
      .pwpro-side-foot { padding-top: 8px; display: flex; flex-direction: column; gap: 1px; flex-shrink: 0; }
      /* Accent theme: the vault's own color choice, independent of the
         browser theme. Proton purple is the out-of-the-box look; five
         further tints one click away. The attribute sits on <body>, so the
         modals outside the three panes follow too. */
      body[data-pwaccent="purple"] { --accent: #6d4aff; }
      body.dark[data-pwaccent="purple"] { --accent: #8f7bff; }
      body[data-pwaccent="blue"] { --accent: #1a73e8; }
      body.dark[data-pwaccent="blue"] { --accent: #8ab4f8; }
      body[data-pwaccent="green"] { --accent: #12855c; }
      body.dark[data-pwaccent="green"] { --accent: #4ec48f; }
      body[data-pwaccent="rose"] { --accent: #d23b6d; }
      body.dark[data-pwaccent="rose"] { --accent: #ef8aab; }
      body[data-pwaccent="orange"] { --accent: #d96c0f; }
      body.dark[data-pwaccent="orange"] { --accent: #f2a35c; }
      body[data-pwaccent="teal"] { --accent: #0d7f95; }
      body.dark[data-pwaccent="teal"] { --accent: #56c0d4; }
      .pwpro-theme { padding: 6px 9px 2px; flex-shrink: 0; }
      .pwpro-theme-label {
        font-size: 10px; letter-spacing: .08em; text-transform: uppercase;
        color: var(--text-dim); margin-bottom: 7px; font-weight: 600;
      }
      .pwpro-swatches { display: flex; gap: 7px; flex-wrap: wrap; }
      .pw-swatch {
        width: 18px; height: 18px; border-radius: 50%; cursor: pointer;
        border: none; padding: 0; flex-shrink: 0; position: relative;
        transition: transform .1s ease;
      }
      .pw-swatch:hover { transform: scale(1.15); }
      .pw-swatch.active { box-shadow: 0 0 0 2px var(--card), 0 0 0 3.5px var(--text-dim); }
      .pwpro-footbtn {
        border: none; background: transparent; cursor: pointer;
        font-size: 12px; color: var(--text-dim); text-align: left;
        padding: 6px 10px; border-radius: 6px;
        transition: background-color .1s ease, color .1s ease;
      }
      .pwpro-footbtn:hover { background: var(--hover); color: var(--text); }
      .pwpro-footbtn.danger-text { color: var(--danger); }
      .pwpro-footbtn.danger-text:hover { background: color-mix(in srgb, var(--danger) 10%, transparent); color: var(--danger); }
      a.pwpro-navlink {
        font-size: 12px; color: var(--text-dim); text-decoration: none;
        padding: 6px 10px; border-radius: 6px; margin-top: 3px;
      }
      a.pwpro-navlink:hover { background: var(--hover); color: var(--text); }
      .pwpro-listpane { display: flex; flex-direction: column; }
      .pwpro-listhead { display: flex; align-items: center; gap: 8px; padding: 16px 16px 8px; flex-shrink: 0; }
      .pwpro-listtitlewrap { flex: 1; min-width: 0; }
      .pwpro-listtitle { font-size: 14px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -.01em; }
      .pwpro-listcount { font-size: 11px; color: var(--text-dim); margin-top: 2px; }
      .pwpro-search { position: relative; flex: 1; }
      .pwpro-search input {
        width: 100%; padding: 8px 12px 8px 32px; border: 1px solid var(--border);
        border-radius: 8px; background: transparent; color: var(--text);
        font-size: 12.5px; outline: none; transition: border-color .12s ease, background-color .12s ease;
      }
      .pwpro-search input:focus { background: var(--hover); border-color: var(--accent); }
      .pwpro-search svg {
        position: absolute; left: 11px; top: 50%; transform: translateY(-50%);
        width: 13px; height: 13px; fill: none; stroke: var(--text-dim); stroke-width: 2;
        stroke-linecap: round;
      }
      .pwmon-chips { display: flex; gap: 8px; padding: 0 16px 10px; flex-wrap: wrap; flex-shrink: 0; }
      .pwmon-chip {
        border: 1px solid var(--border); background: transparent; color: var(--text);
        border-radius: 999px; padding: 5px 13px; font-size: 12px; cursor: pointer;
        transition: background-color .1s ease, border-color .1s ease, color .1s ease;
      }
      .pwmon-chip:hover { background: var(--hover); }
      .pwmon-chip.active {
        border-color: var(--accent); color: var(--accent);
        background: color-mix(in srgb, var(--accent) 12%, transparent);
      }
      .pwmon-chip b { font-weight: 600; }
      .pwpro-items { flex: 1; min-height: 0; overflow-y: auto; padding: 0 8px 14px; }
      .pwrow {
        display: flex; align-items: center; gap: 11px;
        padding: 8px 11px; border-radius: 8px; cursor: pointer;
        transition: background-color .1s ease;
      }
      .pwrow:hover { background: var(--hover); }
      .pwrow.sel { background: color-mix(in srgb, var(--accent) 12%, transparent); }
      .pwrow.row-dragging { opacity: 0.5; }
      .pw-avatar {
        width: 30px; height: 30px; border-radius: 8px; flex-shrink: 0;
        object-fit: cover; display: inline-block;
      }
      .pw-avatar.pw-avatar-lg { width: 42px; height: 42px; }
      span.pw-avatar {
        color: #fff; font-size: 12px; font-weight: 600;
        display: inline-flex; align-items: center; justify-content: center;
      }
      span.pw-avatar.pw-avatar-lg { font-size: 15px; }
      #iconPreview { width: 30px; height: 30px; border-radius: 8px; object-fit: cover; border: 1px solid var(--border); background: var(--hover); flex-shrink: 0; }
      .pwrow-main { flex: 1; min-width: 0; }
      .pwrow-title { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .pwrow-sub { font-size: 11px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
      .pw-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
      .pw-star { width: 13px; height: 13px; flex-shrink: 0; fill: var(--accent); stroke: none; }
      .pw-meta { font-size: 10.5px; color: var(--text-dim); flex-shrink: 0; }
      .pwpro-detail { overflow-y: auto; padding: 24px 30px 32px; }
      #pwDetail > * { max-width: 620px; }
      .pw-empty-detail { color: var(--text-dim); font-size: 12.5px; text-align: center; padding: 30vh 10px 0; margin: 0 auto; }
      .pw-detail-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
      .pw-detail-headtext { min-width: 0; }
      .pw-detail-title { font-size: 17.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -.01em; }
      .pw-detail-sub { font-size: 12px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 3px; }
      .pw-lede { font-size: 12.5px; color: var(--text-dim); line-height: 1.65; margin: 12px 0 0; }
      /* Detail fields are full-width rows ruled off by a bottom hairline —
         label in tiny caps on top, the value and its actions on one row —
         the Proton Pass field shape, instead of each field being its own
         bordered card. */
      .pw-field {
        background: transparent; border: none; border-bottom: 1px solid var(--border);
        border-radius: 0; padding: 12px 2px; margin: 0 0 2px;
      }
      .pw-field-label { font-size: 10.5px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .07em; font-weight: 600; margin-bottom: 7px; }
      .pw-field-row { display: flex; align-items: center; gap: 10px; }
      .pw-field-row .pw-field-value { flex: 1; }
      .pw-field-value { min-width: 0; font-size: 13.5px; word-break: break-all; }
      .pw-folder-tag {
        display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 9px;
        font-size: 10px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent);
        vertical-align: 1px;
      }
      .pw-editor select {
        width: 100%; padding: 7px 9px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg); color: var(--text); font-size: 12.5px; outline: none;
      }
      .pw-editor select:focus { border-color: var(--accent); }
      .pw-field-value.mono { font-family: ui-monospace, Consolas, Menlo, monospace; letter-spacing: .05em; }
      .pw-strength-inline { font-size: 10.5px; margin-top: 3px; }
      .pw-totp-bar { width: 42px; height: 4px; border-radius: 2px; background: var(--border); overflow: hidden; flex-shrink: 0; }
      .pw-totp-fill { height: 100%; background: var(--accent); }
      .pw-note-pre {
        white-space: pre-wrap; word-break: break-word;
        font: 12px/1.55 ui-monospace, Consolas, Menlo, monospace;
        background: var(--hover); border-radius: 8px; padding: 13px; margin: 10px 0 0;
      }
      .pw-meta-line { font-size: 11px; color: var(--text-dim); margin-top: 14px; }
      .pw-detail-actions { display: flex; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
      /* The vault's own button geometry: slightly rounder and slimmer than
         the shared pages' buttons, so nothing here reads as a slab.
         Applies page-wide (the modals included). */
      button.action, button.secondary { border-radius: 8px; }
      button.action { padding: 7px 15px; height: 32px; font-size: 12.5px; }
      button.secondary { height: 32px; padding: 6px 13px; font-size: 12.5px; }
      /* ---- generator ---- */
      .pw-gen-ctl { padding: 4px 10px 14px; display: flex; flex-direction: column; gap: 10px; }
      .pw-gen-row { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--text); }
      .pw-gen-row label { flex: 1; min-width: 0; }
      .pw-gen-out {
        font-family: ui-monospace, Consolas, Menlo, monospace;
        font-size: 16px; line-height: 1.5; background: var(--hover);
        padding: 16px 14px; border-radius: 8px; word-break: break-all;
        text-align: center; letter-spacing: .04em; margin-top: 10px;
      }
      input[type="range"] { accent-color: var(--accent); flex: 1.4; }
      input[type="checkbox"] { accent-color: var(--accent); }
      /* ---- editor modal ---- */
      .pw-ed-kind { display: flex; gap: 8px; margin-bottom: 14px; }
      .pw-ed-kind button { flex: 1; height: 32px; }
      .pw-ed-kind button.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); }
      .pw-ed-label { font-size: 11px; color: var(--text-dim); margin-bottom: 5px; }
      .pw-editor { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 22px; width: 440px; max-width: 92vw; max-height: 86vh; overflow-y: auto; box-shadow: 0 16px 48px rgba(0,0,0,.18); }
      .pw-editor input[type="text"] { border-radius: 8px; }
      textarea {
        width: 100%; min-height: 110px; padding: 8px 10px; border: 1px solid var(--border);
        border-radius: 8px; background: var(--bg); color: var(--text);
        font: 12.5px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
        outline: none; resize: vertical;
      }
      textarea:focus { border-color: var(--accent); }
      .pw-gen-pop {
        position: fixed; z-index: 60; background: var(--card, var(--bg)); border: 1px solid var(--border);
        border-radius: 12px; padding: 14px; width: 300px; box-shadow: 0 10px 34px rgba(0,0,0,.22);
      }
      .pw-gen-pop-title { font-size: 12px; font-weight: 600; margin-bottom: 10px; }
      .pw-gen-pop .pw-gen-out { font-size: 13px; padding: 10px; margin-top: 0; }
      .pw-hide { display: none !important; }
      @media (max-width: 980px) {
        body { overflow: auto; }
        .pwpro-root { height: auto; min-height: 100vh; }
        .pwpro { display: block; }
        .pwpro-content { display: block; }
        .pwpro-panes { display: block; }
        .pwpro-top { flex-wrap: wrap; }
        .pwpro-cats { flex-direction: row; flex-wrap: wrap; overflow: visible; }
        .pcat { width: auto; }
        .pcat-sep { width: 100%; padding-top: 2px; }
        .pwpro-side-foot { flex-direction: row; flex-wrap: wrap; }
        a.pwpro-navlink { margin-top: 0; }
        .pwpro-items { max-height: 46vh; }
        .pwpro-detail { padding: 16px; min-height: 300px; }
        .pw-empty-detail { padding: 60px 10px 0; }
      }
    </style>
    <div class="pwpro-root">
      <div class="pw-warn pw-hide" id="warnBox">Password saving is unavailable because this system offers no encrypted credential storage. Existing entries still show, but new ones cannot be saved.</div>
      <!-- Vault lock (1.6.0): the full-cover gate shown while the vault is
           locked. It paints over the panes, so nothing underneath can be
           read; main.js refuses every secret-serving call while the gate is
           up, so the gate is enforced on both sides of the IPC.
           SEAL-FIRST: the gate's opaque backdrop is visible from the very
           first paint — the page never renders its panes in the clear and
           then covers them (the content flash that used to precede the
           gate). Only the card waits for the state read: an unarmed vault
           hides the gate within its first beat and shows just its own
           background, a sealed vault animates the card in. -->
      <div id="pwGate" style="position:fixed;inset:0;z-index:90;background:var(--bg);align-items:center;justify-content:center;display:flex">
        <div id="pwGateCard" style="display:none;width:min(360px,86vw);text-align:center;background:var(--pw-sidebg);border:1px solid var(--border);border-radius:18px;padding:34px 30px 28px;box-shadow:0 18px 60px rgba(0,0,0,.18);animation:pwg-in .42s cubic-bezier(.22,.7,.3,1) both">
          <div class="pwpro-mark" style="width:30px;height:30px;margin:0 auto 16px;"></div>
          <div style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:6px">Vault locked</div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:20px">Enter your lock password to open the Passwords page</div>
          <input type="password" id="pwGateInput" autocomplete="off" spellcheck="false" aria-label="Lock password"
            style="width:100%;box-sizing:border-box;padding:11px 14px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font-size:14px;outline:none;text-align:center;letter-spacing:.12em;transition:border-color .18s ease">
          <button id="pwGateGo" style="width:100%;margin-top:12px;padding:10px;border:none;border-radius:10px;background:var(--accent);color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:filter .15s ease,transform .15s ease">Unlock vault</button>
          <div id="pwGateErr" style="min-height:18px;margin-top:14px;font-size:12px;color:var(--danger)"></div>
        </div>
      </div>
      <style>
        @keyframes pwg-in { from { opacity:0; transform:translateY(12px) scale(.965); } to { opacity:1; transform:none; } }
        #pwGateCard.shake { animation: pwg-shake .38s cubic-bezier(.36,.07,.19,.97); }
        @keyframes pwg-shake {
          10%, 90% { transform: translateX(-1px); }
          20%, 80% { transform: translateX(2px); }
          30%, 50%, 70% { transform: translateX(-4px); }
          40%, 60% { transform: translateX(4px); }
        }
        #pwGateGo:hover { filter: brightness(1.06); }
        #pwGateGo:active { transform: scale(.985); }
        #pwGateInput:focus { border-color: var(--accent); }
        @media (prefers-reduced-motion: reduce) { #pwGateCard, #pwGateCard.shake { animation: none !important; } }
      </style>
      <div class="pwpro">
        <aside class="pwpro-side">
          <div class="pwpro-brand"><span class="pwpro-mark" aria-hidden="true"></span>Passwords</div>
          <nav class="pwpro-cats" id="pwCats" aria-label="Password categories"></nav>
          <div class="pwpro-theme">
            <div class="pwpro-theme-label">Theme</div>
            <div class="pwpro-swatches" id="pwSwatches"></div>
          </div>
          <div class="pwpro-side-foot">
            <button class="pwpro-footbtn" id="pwGateLockBtn" type="button">Lock now</button>
            <button class="pwpro-footbtn" id="importBtn" type="button">Import JSON</button>
            <button class="pwpro-footbtn" id="exportBtn" type="button">Export JSON</button>
            <button class="pwpro-footbtn danger-text" id="clearBtn" type="button">Delete all data</button>
            <a class="pwpro-navlink" href="daybreak://settings">Settings</a>
          </div>
        </aside>
        <div class="pwpro-content">
          <div class="pwpro-top">
            <div class="pwpro-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>
              <input type="search" id="pwSearch" placeholder="Search passwords" autocomplete="off" aria-label="Search passwords">
            </div>
            <button class="action pwpro-new" id="newItemBtn">+ New item</button>
          </div>
          <div class="pwpro-panes">
            <section class="pwpro-listpane">
              <div class="pwpro-listhead">
                <div class="pwpro-listtitlewrap">
                  <div class="pwpro-listtitle" id="listTitle">All items</div>
                  <div class="pwpro-listcount" id="listCount"></div>
                </div>
                <button class="secondary danger-text pw-hide" id="emptyTrashBtn" type="button">Empty trash</button>
              </div>
              <div class="pwmon-chips pw-hide" id="monChips"></div>
              <div class="pwpro-items" id="pwList"><div class="empty">Loading&hellip;</div></div>
            </section>
            <section class="pwpro-detail" id="pwDetail">
              <div class="pw-empty-detail">Select an item to see its details</div>
            </section>
          </div>
        </div>
      </div>
    </div>

    <div id="pwBackdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:50">
      <div class="pw-editor">
        <div id="pwEditorTitle" style="font-size:13.5px;font-weight:600;margin-bottom:12px">New item</div>
        <div class="pw-ed-kind" id="edKindRow">
          <button class="secondary" id="edKindLogin" type="button">Login</button>
          <button class="secondary" id="edKindNote" type="button">Secure note</button>
        </div>
        <div id="edLoginFields">
          <div class="pw-ed-label">Label (optional)</div>
          <input type="text" id="editName" spellcheck="false" style="width:100%;margin-bottom:10px">
          <div class="pw-ed-label">Site</div>
          <input type="text" id="editOrigin" placeholder="https://example.com" spellcheck="false" style="width:100%;margin-bottom:10px">
          <div class="pw-ed-label">Username</div>
          <input type="text" id="editUser" spellcheck="false" style="width:100%;margin-bottom:10px">
          <div class="pw-ed-label">Password</div>
          <div style="display:flex;gap:8px;margin-bottom:4px">
            <input type="text" id="editPass" spellcheck="false" style="flex:1">
            <button class="secondary" id="genBtn" type="button" title="Generate a strong password">&#10022; Generate</button>
          </div>
          <div class="pw-strength-inline" id="edStrength"></div>
          <div class="pw-ed-label" style="margin-top:10px">2FA secret (base32 or otpauth:// URI &mdash; optional)</div>
          <input type="text" id="editTotp" spellcheck="false" style="width:100%;margin-bottom:10px">
        </div>
        <div id="edNoteFields" style="display:none">
          <div class="pw-ed-label">Name</div>
          <input type="text" id="editNoteName" spellcheck="false" style="width:100%;margin-bottom:10px">
        </div>
        <div class="pw-ed-label">Folder</div>
        <select id="editFolder" aria-label="Folder" style="margin-bottom:10px"></select>
        <div class="pw-ed-label">Note</div>
        <textarea id="editNotes" placeholder="Anything you want to keep with this item &mdash; encrypted like the passwords"></textarea>
        <div id="iconRow" style="display:none">
          <div class="pw-ed-label" style="margin-top:12px">Picture &mdash; shown next to this login in the site's login popup (the site's favicon shows until you upload one)</div>
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
            <img id="iconPreview" alt="">
            <button class="secondary" id="iconChoose">Choose image&#8230;</button>
            <button class="secondary" id="iconRemove" style="display:none">Remove</button>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="secondary" id="editCancel">Cancel</button>
          <button class="action" id="editSave">Save</button>
        </div>
      </div>
    </div>

    <div id="pwFolderBackdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:55">
      <div class="pw-editor" style="width:360px">
        <div id="pwFolderTitle" style="font-size:13.5px;font-weight:600;margin-bottom:12px">New folder</div>
        <input type="text" id="pwFolderName" placeholder="Folder name" spellcheck="false" style="width:100%;margin-bottom:14px">
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="pwFolderCancel">Cancel</button>
          <button class="action" id="pwFolderSave">Save</button>
        </div>
      </div>
    </div>

    <div id="genPop" class="pw-gen-pop" style="display:none">
      <div class="pw-gen-pop-title">Password generator</div>
      <div class="pw-gen-out mono" id="genPopOut">&hellip;</div>
      <div class="pw-gen-row" style="margin-top:12px"><label for="genLen">Length <b id="genLenVal">20</b></label><input type="range" id="genLen" min="8" max="64" value="20"></div>
      <div class="pw-gen-row"><label for="genUpper">Uppercase letters</label><input type="checkbox" id="genUpper" checked></div>
      <div class="pw-gen-row"><label for="genDigits">Digits</label><input type="checkbox" id="genDigits" checked></div>
      <div class="pw-gen-row"><label for="genSyms">Symbols</label><input type="checkbox" id="genSyms" checked></div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="secondary" id="genRegen" style="flex:1">Generate</button>
        <button class="action" id="genUse" style="flex:1">Use password</button>
      </div>
    </div>
  `;
  const script = `
    var data = { available: true, items: [], folders: [], neverSave: [], health: { weakIds: [], reusedIds: [], oldIds: [] } };
    var view = 'all';          // all | favorites | logins | notes | folder:<id> | security | generator | never | trash
    var monGroup = 'weak';     // active monitor group while view === 'security'
    var searchQ = '';          // lowercase text of the list-pane search box
    var selectedId = null;
    var revealed = {};         // id -> true while the password is revealed
    var noteShown = {};        // id -> true while the note text is revealed
    var editingId = null;
    var editingKind = 'login';
    var totpTimer = null;
    var genOpts = { length: 20, upper: true, digits: true, symbols: true };
    var genPassword = '';
    var genStrength = 3;
    var api = window.internalAPI;
    var dragEl = null;         // row being dragged (move-to-folder / reorder)
    var railDropId = null;     // folder rail entry currently aimed at during a row drag
    var folderDialogId = null; // folder dialog: null = create, otherwise rename this id

    var STRENGTH_LABELS = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
    var STRENGTH_COLORS = ['#d93025', '#e8710a', '#f9ab00', '#188038', '#188038'];

    // ---- category icons (static markup, same stroke language as the shell) ----
    function svgIcon(name) {
      var paths = {
        all: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>',
        star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"></path>',
        key: '<circle cx="8" cy="15" r="4.5"></circle><path d="M11.2 11.8L20 3M15.5 7.5l3 3"></path>',
        note: '<path d="M6 2.5h9l4 4v15H6z"></path><path d="M15 2.5v4h4M9 12.5h6M9 16.5h6"></path>',
        shield: '<path d="M12 2.5l7.5 3v6c0 5-3.2 8.5-7.5 10-4.3-1.5-7.5-5-7.5-10v-6z"></path><path d="M9 12l2 2 4-4.5"></path>',
        dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"></rect><circle cx="8.3" cy="8.3" r="1.5" class="f"></circle><circle cx="15.7" cy="8.3" r="1.5" class="f"></circle><circle cx="8.3" cy="15.7" r="1.5" class="f"></circle><circle cx="15.7" cy="15.7" r="1.5" class="f"></circle>',
        nosave: '<circle cx="12" cy="12" r="8.5"></circle><path d="M6 6l12 12"></path>',
        folder: '<path d="M3 7c0-1.1.9-2 2-2h4.5l2 2.5H19c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2z"></path>',
        trash: '<path d="M4 6.5h16M9 6.5V4h6v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6"></path>'
      };
      return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
    }
    var PLUS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';

    // ---- folder helpers ----
    function foldersList() { return data.folders || []; }
    function folderById(id) { return foldersList().find(function (f) { return f.id === id; }) || null; }
    function folderNameOf(it) { var f = it && it.folderId ? folderById(it.folderId) : null; return f ? f.name : ''; }
    function viewFolderId() { return view.indexOf('folder:') === 0 ? view.slice(7) : null; }

    // ---- avatar chain: uploaded picture, then the site's own favicon,
    // then a colored initial — the same rule the login dropdown uses.
    function hueFor(str) {
      var s = String(str || '');
      var h = 0;
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
      return h;
    }
    function avatarHtml(it, size) {
      var cls = 'pw-avatar' + (size ? ' pw-avatar-' + size : '');
      if (it.icon) return '<img class="' + cls + '" src="' + escapeHtml(it.icon) + '" alt="">';
      var host = it.kind === 'note' ? (it.name || '?') : String(it.host || it.origin || '?');
      var letter = (host[0] || '?').toUpperCase();
      var hue = hueFor(host);
      if (it.favicon) {
        return '<img class="' + cls + '" src="' + escapeHtml(it.favicon) + '" alt="" data-letter="' + escapeHtml(letter) + '" data-hue="' + hue + '">';
      }
      return '<span class="' + cls + '" style="background:hsl(' + hue + ',55%,45%)">' + escapeHtml(letter) + '</span>';
    }
    function wireAvatarFallbacks(scopeEl) {
      (scopeEl || document).querySelectorAll('img.pw-avatar[data-letter]').forEach(function (img) {
        img.addEventListener('error', function () {
          var span = document.createElement('span');
          span.className = img.className.indexOf('pw-avatar-lg') !== -1 ? 'pw-avatar pw-avatar-lg' : 'pw-avatar';
          span.style.background = 'hsl(' + (img.getAttribute('data-hue') || '0') + ',55%,45%)';
          span.textContent = img.getAttribute('data-letter') || '?';
          if (img.parentNode) img.parentNode.replaceChild(span, img);
        });
      });
    }

    function displayTitle(it) {
      return it.name || (it.kind === 'note' ? 'Untitled note' : (it.host || it.username || it.origin || 'Untitled login'));
    }
    function fmtDate(ts) {
      var d = Number(ts);
      return d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    }
    function searchActive() {
      var b = document.getElementById('pwSearch');
      return !!(b && b.value.trim());
    }
    function liveItems() {
      return (data.items || []).filter(function (it) { return !it.trashedAt; });
    }
    function monitorIds() {
      var ids = {};
      var h = data.health || {};
      (h[monGroup + 'Ids'] || []).forEach(function (id) { ids[id] = true; });
      return ids;
    }
    function monitorCount() {
      var h = data.health || {};
      var all = {};
      ['weakIds', 'reusedIds', 'oldIds'].forEach(function (k) { (h[k] || []).forEach(function (id) { all[id] = true; }); });
      return Object.keys(all).length;
    }
    // The search box filters the CURRENT category's items in place — a
    // data-driven filter (rows that do not match are simply not rendered),
    // so there is no DOM hiding to redo after every render pass.
    function matchesQuery(it) {
      if (!searchQ) return true;
      var hay = [displayTitle(it), it.username, it.host, it.origin]
        .map(function (x) { return String(x == null ? '' : x); }).join(' ').toLowerCase();
      return hay.indexOf(searchQ) >= 0;
    }
    function itemsInView() {
      var rows;
      if (view === 'trash') {
        rows = (data.items || []).filter(function (it) { return !!it.trashedAt; });
      } else if (view === 'security') {
        var ids = monitorIds();
        rows = liveItems().filter(function (it) { return it.kind !== 'note' && ids[it.id]; });
      } else {
        var live = liveItems();
        if (view === 'favorites') rows = live.filter(function (it) { return it.favorite; });
        else if (view === 'logins') rows = live.filter(function (it) { return it.kind !== 'note'; });
        else if (view === 'notes') rows = live.filter(function (it) { return it.kind === 'note'; });
        else if (viewFolderId()) rows = live.filter(function (it) { return it.folderId === viewFolderId(); });
        else rows = live;
      }
      if (searchQ) rows = rows.filter(matchesQuery);
      return rows;
    }
    function neverHostsInView() {
      return (data.neverSave || []).filter(function (h) {
        return !searchQ || String(h).toLowerCase().indexOf(searchQ) >= 0;
      });
    }

    var CATS = [
      { key: 'all', label: 'All items', icon: 'all' },
      { key: 'favorites', label: 'Favorites', icon: 'star' },
      { sep: 'Categories' },
      { key: 'logins', label: 'Logins', icon: 'key' },
      { key: 'notes', label: 'Secure notes', icon: 'note' },
      { sep: 'Tools' },
      { key: 'security', label: 'Pass monitor', icon: 'shield' },
      { key: 'generator', label: 'Generator', icon: 'dice' },
      { key: 'never', label: 'Never save', icon: 'nosave' },
      { sep: '' },
      { key: 'trash', label: 'Trash', icon: 'trash', danger: true }
    ];
    function countFor(key) {
      if (key === 'generator') return null;
      if (key === 'security') return monitorCount();
      if (key === 'never') return (data.neverSave || []).length;
      if (key === 'all') return liveItems().length;
      if (key === 'favorites') return liveItems().filter(function (it) { return it.favorite; }).length;
      if (key === 'logins') return liveItems().filter(function (it) { return it.kind !== 'note'; }).length;
      if (key === 'notes') return liveItems().filter(function (it) { return it.kind === 'note'; }).length;
      if (key === 'trash') return (data.items || []).length - liveItems().length;
      return null;
    }
    function renderCats() {
      var el = document.getElementById('pwCats');
      if (!el) return;
      el.innerHTML = '';
      function sep(label) {
        var s = document.createElement('div');
        s.className = 'pcat-sep';
        s.textContent = label;
        el.appendChild(s);
      }
      function catButton(c) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'pcat' + (view === c.key ? ' active' : '') + (c.danger ? ' danger' : '');
        var n = countFor(c.key);
        b.innerHTML = svgIcon(c.icon) +
          '<span class="pcat-label">' + escapeHtml(c.label) + '</span>' +
          (n !== null ? '<span class="pcat-count">' + n + '</span>' : '');
        b.addEventListener('click', function () { switchView(c.key); });
        el.appendChild(b);
        return b;
      }
      CATS.forEach(function (c) {
        if (c.sep !== undefined) {
          if (c.sep === 'Tools') {
            // The folder section (its separator, one row per folder with
            // hover Rename/Delete, and the New folder button) slots in
            // between the item categories and the tools.
            var folders = foldersList();
            if (folders.length) sep('Folders');
            folders.forEach(function (f) {
              var n = liveItems().filter(function (it) { return it.folderId === f.id; }).length;
              // A row is a DIV, not a <button>: real <button> children inside
              // a <button> are invalid HTML and the parser hoists them out of
              // their hover-actions span (Rename/Delete then leak onto the
              // row and the count lands outside). A div keeps the row,
              // the hover actions and the count exactly where the CSS puts
              // them; keyboard users get Enter/Space on the row itself.
              var b = document.createElement('div');
              b.className = 'pcat' + (view === 'folder:' + f.id ? ' active' : '');
              b.setAttribute('role', 'button');
              b.setAttribute('tabindex', '0');
              b.setAttribute('data-folder-id', f.id);
              b.innerHTML = svgIcon('folder') +
                '<span class="pcat-label">' + escapeHtml(f.name) + '</span>' +
                '<span class="pcat-act">' +
                '<button type="button" data-frename="' + escapeHtml(f.id) + '" title="Rename folder">Rename</button>' +
                '<button type="button" class="danger-text" data-fdelete="' + escapeHtml(f.id) + '" title="Delete folder">Delete</button>' +
                '</span>' +
                '<span class="pcat-count">' + n + '</span>';
              b.addEventListener('click', function () { switchView('folder:' + f.id); });
              b.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchView('folder:' + f.id); }
              });
              el.appendChild(b);
            });
            var nb = document.createElement('button');
            nb.type = 'button';
            nb.className = 'pcat-new';
            nb.innerHTML = PLUS_SVG + '<span>New folder</span>';
            nb.addEventListener('click', function () { openFolderDialog(null); });
            el.appendChild(nb);
            sep('Tools');
            return;
          }
          if (!c.sep) return;
          sep(c.sep);
          return;
        }
        catButton(c);
      });
      wireRailFolderActions(el);
    }
    // Hover Rename / Delete on the folder rows (same contract as the
    // bookmarks manager's rail: a delete only unfles its members).
    function wireRailFolderActions(el) {
      el.querySelectorAll('button[data-frename]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          openFolderDialog(btn.getAttribute('data-frename'));
        });
      });
      el.querySelectorAll('button[data-fdelete]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var id = btn.getAttribute('data-fdelete');
          var f = folderById(id);
          if (!f) return;
          var n = liveItems().filter(function (it) { return it.folderId === id; }).length;
          if (!window.confirm('Delete folder "' + f.name + '"?' + (n ? '\\n\\nIts ' + n + ' item' + (n === 1 ? '' : 's') + ' move back to the top level — nothing is deleted.' : ''))) return;
          try {
            api.deletePasswordFolder(id).then(function () {
              if (view === 'folder:' + id) view = 'all';
              showToast('Folder deleted');
              load();
            }).catch(vaultFail);
          } catch (err) { vaultFail(); }
        });
      });
    }
    function switchView(key) {
      view = key;
      selectedId = null;
      render();
    }

    function render() {
      var warn = document.getElementById('warnBox');
      if (warn) warn.classList.toggle('pw-hide', !!data.available);
      renderCats();
      renderList();
      renderDetail();
    }

    // The never-save blocklist, rendered as a category: rows live in the
    // list pane, the explainer sits in the detail pane. A site on this
    // list never raises the "Save password?" bar again; "Allow again"
    // removes it from the list and the prompts return.
    function renderNeverSave() {
      var el = document.getElementById('pwList');
      if (!el) return;
      var hosts = neverHostsInView();
      if (!hosts.length) {
        var t = searchQ ? ('No sites match "' + searchQ + '".') : 'No sites are on the never-save list.';
        el.innerHTML = '<div class="empty">' + escapeHtml(t) + '</div>';
        return;
      }
      el.innerHTML = hosts.map(function (h) {
        var hue = hueFor(h);
        return '<div class="pwrow">' +
          '<span class="pw-avatar" style="background:hsl(' + hue + ',55%,45%)">' + escapeHtml((h[0] || '?').toUpperCase()) + '</span>' +
          '<div class="pwrow-main"><div class="pwrow-title">' + escapeHtml(h) + '</div>' +
          '<div class="pwrow-sub">Save prompts are turned off here</div></div>' +
          '<button class="icon-btn" data-host="' + escapeHtml(h) + '">Allow again</button></div>';
      }).join('');
      el.querySelectorAll('button[data-host]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          api.unblockSite(btn.getAttribute('data-host')).then(function () {
            showToast('Saving will be offered again on this site');
            load();
          });
        });
      });
    }

    var LIST_TITLES = {
      all: 'All items', favorites: 'Favorites', logins: 'Logins',
      notes: 'Secure notes', security: 'Pass monitor',
      generator: 'Generator', never: 'Never save', trash: 'Trash'
    };
    var EMPTY_TEXTS = {
      all: 'No saved items yet. Sign in on a website and Daybreak will offer to save it, or use "New item" on the left.',
      favorites: 'No favorites yet. Open an item and use "Add to favorites".',
      logins: 'No logins saved yet. Sign in on a website, or use "New item" on the left.',
      notes: 'No secure notes yet. Use "New item" and pick "Secure note".',
      security: 'Nothing to fix here — every login looks strong and unique.',
      trash: 'The trash is empty.',
      folder: 'No items in this folder yet. Drag rows onto it in the rail, or pick it in the editor\\'s Folder dropdown.'
    };
    function renderList() {
      var titleEl = document.getElementById('listTitle');
      var vf = viewFolderId();
      var vFolder = vf ? folderById(vf) : null;
      if (titleEl) titleEl.textContent = vFolder ? vFolder.name : (LIST_TITLES[view] || 'All items');
      var countEl = document.getElementById('listCount');
      var emptyBtn = document.getElementById('emptyTrashBtn');
      var chips = document.getElementById('monChips');
      var el = document.getElementById('pwList');
      if (!el) return;
      if (view === 'generator') {
        if (countEl) countEl.textContent = '';
        if (emptyBtn) emptyBtn.classList.add('pw-hide');
        if (chips) chips.classList.add('pw-hide');
        el.innerHTML = generatorControlsHtml();
        wireGeneratorControls(el);
        return;
      }
      if (view === 'never') {
        var hosts = neverHostsInView();
        if (countEl) countEl.textContent = hosts.length + (hosts.length === 1 ? ' site' : ' sites');
        if (emptyBtn) emptyBtn.classList.add('pw-hide');
        if (chips) chips.classList.add('pw-hide');
        renderNeverSave();
        return;
      }
      var rows = itemsInView();
      if (countEl) countEl.textContent = rows.length + (rows.length === 1 ? ' item' : ' items');
      if (emptyBtn) emptyBtn.classList.toggle('pw-hide', !(view === 'trash' && rows.length));
      if (chips) {
        if (view === 'security') { chips.classList.remove('pw-hide'); renderMonChips(); }
        else chips.classList.add('pw-hide');
      }
      if (!rows.length) {
        var t = searchQ ? ('No items match "' + searchQ + '".') : (EMPTY_TEXTS[vFolder ? 'folder' : view] || 'Nothing here.');
        el.innerHTML = '<div class="empty">' + escapeHtml(t) + '</div>';
        return;
      }
      el.innerHTML = rows.map(rowHtml).join('');
      wireRows(el);
      wireAvatarFallbacks(el);
    }
    function rowHtml(it) {
      var title = displayTitle(it);
      var sub = it.kind === 'note' ? 'Secure note' : (it.username || '(no username)');
      // In the mixed "All items" view a row shows which folder it sits in —
      // the same tag the bookmarks manager's mixed view uses.
      var folderTag = (view === 'all' && it.folderId && folderNameOf(it))
        ? '<span class="pw-folder-tag">' + escapeHtml(folderNameOf(it)) + '</span>'
        : '';
      var strength = (it.strength != null) ? it.strength : 0;
      var dot = (it.kind !== 'note' && !it.trashedAt)
        ? '<span class="pw-dot" title="' + escapeHtml(STRENGTH_LABELS[strength]) + ' password" style="background:' + STRENGTH_COLORS[strength] + '"></span>'
        : '';
      var star = it.favorite ? '<svg class="pw-star" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"></path></svg>' : '';
      var meta = it.trashedAt ? '<span class="pw-meta">In trash</span>' : '';
      return '<div class="pwrow' + (it.id === selectedId ? ' sel' : '') + '" data-id="' + escapeHtml(it.id) + '">' +
        avatarHtml(it) +
        '<div class="pwrow-main"><div class="pwrow-title">' + escapeHtml(title) + '</div>' +
        '<div class="pwrow-sub">' + folderTag + escapeHtml(sub) + '</div></div>' +
        star + dot + meta +
        '</div>';
    }
    function wireRows(el) {
      el.querySelectorAll('.pwrow').forEach(function (row) {
        row.addEventListener('click', function () { selectItem(row.getAttribute('data-id')); });
      });
      // Rows are draggable in every item view. What a drop does depends on
      // where it lands: aiming at a rail folder MOVES the row into that
      // folder (from any view, search included), while dropping between
      // rows reorders — which stays limited to the plain "All items" view
      // with no search text (a partial order over a filtered view would
      // push hidden rows to the end; the same rule as before).
      el.querySelectorAll('.pwrow').forEach(function (row) {
        row.draggable = true;
        // data-daybreak-nodrag keeps the page's link-drag relay out of the
        // way: dragging a row files/reorders it, it never opens the site.
        row.setAttribute('data-daybreak-nodrag', '1');
        row.addEventListener('dragstart', function (e) {
          dragEl = row;
          row.classList.add('row-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* reorder works without it */ }
            try { e.dataTransfer.setData('application/x-daybreak-reorder', '1'); } catch (err2) { /* optional marker */ }
          }
        });
        row.addEventListener('dragend', finishRowDrag);
        row.addEventListener('dragover', function (e) {
          // The between-rows reorder preview only exists where a reorder
          // can actually be committed; folder aiming is tracked separately.
          if (!dragEl || dragEl === row || view !== 'all' || searchActive() || railDropId !== null) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          var r = row.getBoundingClientRect();
          var before = e.clientY < r.top + r.height / 2;
          if (before) el.insertBefore(dragEl, row);
          else if (row.nextSibling !== dragEl) el.insertBefore(dragEl, row.nextSibling);
        });
      });
    }
    function clearRailDropHighlight() {
      var el = document.getElementById('pwCats');
      if (el) el.querySelectorAll('.pcat.rail-drop-target').forEach(function (n) { n.classList.remove('rail-drop-target'); });
    }
    function finishRowDrag() {
      if (!dragEl) return;
      dragEl.classList.remove('row-dragging');
      var droppedId = dragEl.getAttribute('data-id');
      var target = railDropId;
      dragEl = null;
      clearRailDropHighlight();
      railDropId = null;
      if (target) {
        // Dropped ON a rail folder: file the item there, from any view.
        // Dropping on the folder the row already lives in is a no-op.
        var dropped = (data.items || []).find(function (x) { return x.id === droppedId; });
        if (dropped && dropped.folderId !== target) {
          var f = folderById(target);
          api.updatePassword(droppedId, { folderId: target }).then(function () {
            showToast(f ? 'Moved to "' + f.name + '"' : 'Item moved');
            load();
          }).catch(function () { load(); });
          return;
        }
      }
      // No folder target: a drop in the reorderable view commits the shown
      // order, anywhere else just snaps the preview back.
      if (view !== 'all' || searchActive() || !reorderableList(document.getElementById('pwList'))) { load(); return; }
      var ids = [];
      document.getElementById('pwList').querySelectorAll('.pwrow').forEach(function (r) { ids.push(r.getAttribute('data-id')); });
      api.reorderPasswords(ids).then(load);
    }
    function reorderableList(el) {
      // The list the drag started in must still be the full, unfiltered
      // "All items" set — a store sync mid-drag may have switched views.
      return view === 'all' && !searchActive() &&
        el && el.querySelectorAll('.pwrow').length === liveItems().length;
    }
    // Rail drop targeting during a row drag: the folder entry under the
    // cursor lights up and becomes the drop destination (mirrors the
    // bookmarks manager). The actual move happens on dragend.
    document.addEventListener('dragover', function (e) {
      if (!dragEl) return;
      var t = e.target;
      var item = t && t.closest ? t.closest('.pcat[data-folder-id]') : null;
      var wanted = item ? item.getAttribute('data-folder-id') : null;
      if (wanted !== railDropId) {
        clearRailDropHighlight();
        railDropId = wanted;
        if (wanted && item) item.classList.add('rail-drop-target');
      }
    }, true);
    function renderMonChips() {
      var el = document.getElementById('monChips');
      if (!el) return;
      var h = data.health || {};
      var groups = [['weak', 'Weak'], ['reused', 'Reused'], ['old', 'Old passwords']];
      el.innerHTML = groups.map(function (g) {
        var n = (h[g[0] + 'Ids'] || []).length;
        return '<button type="button" class="pwmon-chip' + (monGroup === g[0] ? ' active' : '') + '" data-group="' + g[0] + '">' + escapeHtml(g[1]) + ' <b>' + n + '</b></button>';
      }).join('');
      el.querySelectorAll('button[data-group]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          monGroup = btn.getAttribute('data-group');
          selectedId = null;
          render();
        });
      });
    }

    function selectItem(id) {
      selectedId = id;
      renderList();
      renderDetail();
    }

    // ---- detail pane ----
    function renderDetail() {
      stopTotp();
      var el = document.getElementById('pwDetail');
      if (!el) return;
      if (view === 'never') { renderNeverDetail(el); return; }
      if (view === 'generator') { renderGeneratorDetail(el); return; }
      var it = (data.items || []).find(function (x) { return x.id === selectedId; });
      if (!it) {
        el.innerHTML = '<div class="pw-empty-detail">Select an item to see its details</div>';
        return;
      }
      if (it.kind === 'note') renderNoteDetail(el, it); else renderLoginDetail(el, it);
    }
    function renderNeverDetail(el) {
      el.innerHTML =
        '<div class="pw-detail-headtext"><div class="pw-detail-title">Never save</div>' +
        '<div class="pw-detail-sub">Sites Daybreak no longer asks to save passwords on</div></div>' +
        '<p class="pw-lede">When you sign in on a site and pick "Never save" on the prompt, the site lands on this list. Daybreak will not raise the save prompt for it again — handy for banks, shared computers and sites where saving is not allowed.</p>' +
        '<p class="pw-lede">To start saving on a site once more, use "Allow again" next to it in the list on the left. The prompt returns the next time you sign in there.</p>';
    }
    function detailHeadHtml(it) {
      var sub = it.kind === 'note'
        ? 'Secure note'
        : ((it.host || it.origin || 'No site saved') + (it.trashedAt ? ' · In trash' : ''));
      return '<div class="pw-detail-head">' + avatarHtml(it, 'lg') +
        '<div class="pw-detail-headtext">' +
        '<div class="pw-detail-title">' + escapeHtml(displayTitle(it)) + '</div>' +
        '<div class="pw-detail-sub">' + escapeHtml(sub) + '</div>' +
        '</div></div>';
    }
    // The Folder row (only when the item sits in one): "Change" opens the
    // editor, where the Folder dropdown covers moves in both directions.
    // Fields are small cards: label on top, value + actions on one row.
    function folderFieldHtml(it) {
      if (!folderNameOf(it)) return '';
      return '<div class="pw-field"><div class="pw-field-label">Folder</div>' +
        '<div class="pw-field-row"><div class="pw-field-value">' + escapeHtml(folderNameOf(it)) + '</div>' +
        '<button class="icon-btn" data-act="edit">Change</button></div></div>';
    }
    function metaLineHtml(it) {
      var parts = ['Saved ' + fmtDate(it.createdAt), 'Updated ' + fmtDate(it.updatedAt)];
      if (it.trashedAt) parts.push('In trash since ' + fmtDate(it.trashedAt));
      return '<div class="pw-meta-line">' + escapeHtml(parts.join(' · ')) + '</div>';
    }
    function actionsHtml(it) {
      if (it.trashedAt) {
        return '<div class="pw-detail-actions">' +
          '<button class="action" data-act="restore">Restore</button>' +
          '<button class="secondary danger-text" data-act="delete-forever">Delete forever</button>' +
          '</div>';
      }
      return '<div class="pw-detail-actions">' +
        '<button class="action" data-act="edit">Edit</button>' +
        '<button class="secondary" data-act="fav">' + (it.favorite ? 'Remove favorite' : 'Add to favorites') + '</button>' +
        '<button class="secondary danger-text" data-act="trash">Move to trash</button>' +
        '</div>';
    }
    function renderLoginDetail(el, it) {
      var shown = !!revealed[it.id];
      var strength = (it.strength != null) ? it.strength : 0;
      var html = detailHeadHtml(it);
      html += '<div class="pw-field"><div class="pw-field-label">Username</div>' +
        '<div class="pw-field-row"><div class="pw-field-value">' + escapeHtml(it.username || '—') + '</div>' +
        '<button class="icon-btn" data-act="copy-user">Copy</button></div></div>';
      html += '<div class="pw-field"><div class="pw-field-label">Password</div>' +
        '<div class="pw-field-row"><div class="pw-field-value"><div class="mono" id="pwVal" data-id="' + escapeHtml(it.id) + '">' + (shown ? '' : '&#8226;&#8226;&#8226;&#8226;&#8226;&#8226;&#8226;&#8226;') + '</div>' +
        '<div class="pw-strength-inline" style="color:' + STRENGTH_COLORS[strength] + '">' + (it.hasPassword ? escapeHtml(STRENGTH_LABELS[strength]) : 'No password stored') + '</div></div>' +
        (it.hasPassword ? '<button class="icon-btn" data-act="reveal">' + (shown ? 'Hide' : 'Show') + '</button>' +
        '<button class="icon-btn" data-act="copy-pass">Copy</button>' : '') +
        '</div></div>';
      if (it.origin) {
        html += '<div class="pw-field"><div class="pw-field-label">Website</div>' +
          '<div class="pw-field-row"><div class="pw-field-value">' + escapeHtml(it.host || it.origin) + '</div>' +
          '<button class="icon-btn" data-act="open-site">Open</button></div></div>';
      }
      html += folderFieldHtml(it);
      if (it.hasTotp) {
        html += '<div class="pw-field"><div class="pw-field-label">2FA code</div>' +
          '<div class="pw-field-row"><div class="pw-field-value mono" id="totpValue">&#8230;</div>' +
          '<div class="pw-totp-bar"><div class="pw-totp-fill" id="totpBar"></div></div>' +
          '<button class="icon-btn" data-act="copy-totp">Copy</button></div></div>';
      }
      if (it.hasNotes) {
        html += '<div class="pw-field"><div class="pw-field-label">Note</div>' +
          '<div class="pw-field-row"><div class="pw-field-value" id="noteVal">' + (noteShown[it.id] ? '' : 'Hidden') + '</div>' +
          '<button class="icon-btn" data-act="toggle-note">' + (noteShown[it.id] ? 'Hide' : 'Show') + '</button></div></div>';
      }
      html += metaLineHtml(it) + actionsHtml(it);
      el.innerHTML = html;
      wireDetail(el, it);
      if (shown) fillRevealed(it.id);
      if (it.hasNotes && noteShown[it.id]) fillNote(it.id);
      if (it.hasTotp && !it.trashedAt) startTotp(it.id);
    }
    function renderNoteDetail(el, it) {
      var html = detailHeadHtml(it);
      html += folderFieldHtml(it);
      html += '<div class="pw-note-pre" id="noteVal">Loading&#8230;</div>';
      html += metaLineHtml(it) + actionsHtml(it);
      el.innerHTML = html;
      wireDetail(el, it);
      // A secure note IS its own content, so the detail view shows it
      // decrypted right away — same contract as the big password managers.
      api.revealNotes(it.id).then(function (t) {
        var span = document.getElementById('noteVal');
        if (span) span.textContent = (typeof t === 'string' && t) ? t : '(empty note)';
      }).catch(function () {
        var span = document.getElementById('noteVal');
        if (span) span.textContent = '';
      });
    }
    function wireDetail(el, it) {
      el.querySelectorAll('button[data-act]').forEach(function (btn) {
        btn.addEventListener('click', function () { detailAction(btn.getAttribute('data-act'), it.id); });
      });
    }
    function detailAction(act, id) {
      var it = (data.items || []).find(function (x) { return x.id === id; });
      if (!it) return;
      if (act === 'reveal') {
        if (revealed[id]) delete revealed[id]; else revealed[id] = true;
        renderDetail();
      } else if (act === 'copy-pass') {
        api.copyPassword(id).then(function (res) {
          if (res && res.ok === false) showToast(res.error || 'There is no readable password stored for this entry.');
          else showToast('Password copied to the clipboard');
        }).catch(function () { showToast('Could not copy the password'); });
      } else if (act === 'copy-user') {
        copyText(it.username || '');
      } else if (act === 'copy-totp') {
        api.totpCode(id).then(function (res) {
          if (res && res.code) copyText(res.code);
        });
      } else if (act === 'open-site') {
        if (it.origin) api.openInTab(it.origin);
      } else if (act === 'toggle-note') {
        if (noteShown[id]) delete noteShown[id]; else noteShown[id] = true;
        renderDetail();
      } else if (act === 'edit') {
        openEditor(it);
      } else if (act === 'fav') {
        api.updatePassword(id, { favorite: !it.favorite }).then(load);
      } else if (act === 'trash') {
        api.trashPassword(id).then(function () {
          showToast('Moved to trash');
          selectedId = null;
          load();
        });
      } else if (act === 'restore') {
        api.restorePassword(id).then(function () { showToast('Restored'); load(); });
      } else if (act === 'delete-forever') {
        if (!window.confirm('Delete this item forever? This cannot be undone.')) return;
        api.deletePassword(id).then(function () {
          showToast('Deleted forever');
          selectedId = null;
          load();
        });
      }
    }
    function fillRevealed(id) {
      api.revealPassword(id).then(function (pw) {
        var span = document.getElementById('pwVal');
        if (span && span.getAttribute('data-id') === id) {
          span.textContent = (typeof pw === 'string' && pw !== '[object Object]') ? pw : '';
        }
      });
    }
    function fillNote(id) {
      api.revealNotes(id).then(function (t) {
        var span = document.getElementById('noteVal');
        if (span && typeof t === 'string') span.textContent = t;
      });
    }
    function copyText(t) {
      var val = String(t == null ? '' : t);
      if (!val) { showToast('Nothing to copy'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(function () { showToast('Copied to the clipboard'); }, function () { fallbackCopy(val); });
        return;
      }
      fallbackCopy(val);
    }
    function fallbackCopy(val) {
      var ta = document.createElement('textarea');
      ta.value = val;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); showToast('Copied to the clipboard'); } catch (e) { /* best effort */ }
      document.body.removeChild(ta);
    }

    // ---- live 2FA code (polls once a second while the detail shows the item) ----
    // The tick also pauses while the page is HIDDEN: each poll is an IPC
    // round trip into the main process, and a background Passwords tab used
    // to keep that cadence up for a code nobody could read. Hiding stops
    // the timer; coming back restarts it against the same item (totpItemId
    // remembers what was showing), so the code is current again the moment
    // the tab is on screen. The code element disappearing (navigating to
    // another item) still stops the tick for good, exactly as before.
    var totpItemId = null;
    function stopTotp() {
      totpItemId = null;
      if (totpTimer) { clearInterval(totpTimer); totpTimer = null; }
    }
    function startTotp(id) {
      stopTotp();
      totpItemId = id;
      var tick = function () {
        api.totpCode(id).then(function (res) {
          var codeEl = document.getElementById('totpValue');
          if (!codeEl) { stopTotp(); return; }
          if (res && res.code) {
            codeEl.textContent = String(res.code).replace(/^(.{3})/, '$1 ');
            var bar = document.getElementById('totpBar');
            if (bar && res.period) bar.style.width = Math.round((res.remaining / res.period) * 100) + '%';
          }
        }).catch(function () { /* keep the last code on a failed poll */ });
      };
      tick();
      totpTimer = setInterval(tick, 1000);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (totpTimer) { clearInterval(totpTimer); totpTimer = null; }
      } else if (totpItemId !== null && !totpTimer) {
        startTotp(totpItemId);
      }
    });

    // ---- generator ----
    function generatorControlsHtml() {
      return '<div class="pw-gen-ctl">' +
        '<div class="pw-gen-row"><label for="genLenCtl">Length <b id="genLenVal">' + genOpts.length + '</b></label>' +
        '<input type="range" id="genLenCtl" min="8" max="64" value="' + genOpts.length + '"></div>' +
        '<div class="pw-gen-row"><label for="genUpperCtl">Uppercase letters</label>' +
        '<input type="checkbox" id="genUpperCtl"' + (genOpts.upper ? ' checked' : '') + '></div>' +
        '<div class="pw-gen-row"><label for="genDigitsCtl">Digits</label>' +
        '<input type="checkbox" id="genDigitsCtl"' + (genOpts.digits ? ' checked' : '') + '></div>' +
        '<div class="pw-gen-row"><label for="genSymsCtl">Symbols</label>' +
        '<input type="checkbox" id="genSymsCtl"' + (genOpts.symbols ? ' checked' : '') + '></div>' +
        '<div class="pw-lede">The generated password appears on the right. "Use in new login" opens the editor with it filled in.</div>' +
        '</div>';
    }
    function wireGeneratorControls(el) {
      var len = el.querySelector('#genLenCtl');
      var lenVal = el.querySelector('#genLenVal');
      if (len) {
        len.addEventListener('input', function () {
          genOpts.length = Number(len.value) || 20;
          if (lenVal) lenVal.textContent = String(genOpts.length);
          syncGenPopControls();
          regen();
        });
      }
      [['genUpperCtl', 'upper'], ['genDigitsCtl', 'digits'], ['genSymsCtl', 'symbols']].forEach(function (pair) {
        var box = el.querySelector('#' + pair[0]);
        if (box) {
          box.addEventListener('change', function () {
            genOpts[pair[1]] = !!box.checked;
            syncGenPopControls();
            regen();
          });
        }
      });
    }
    function renderGeneratorDetail(el) {
      if (!genPassword) regen();
      var strength = genStrength != null ? genStrength : 3;
      el.innerHTML =
        '<div class="pw-detail-head"><span class="pw-avatar pw-avatar-lg" style="background:var(--accent)">' + '&#10022;' + '</span>' +
        '<div class="pw-detail-headtext"><div class="pw-detail-title">Password generator</div>' +
        '<div class="pw-detail-sub">Random, generated on this device with crypto-grade randomness</div></div></div>' +
        '<div class="pw-gen-out" id="genOut">' + escapeHtml(genPassword || '\\u2026') + '</div>' +
        '<div class="pw-strength-inline" id="genStrength" style="color:' + STRENGTH_COLORS[strength] + ';margin-top:8px">' + escapeHtml(STRENGTH_LABELS[strength]) + '</div>' +
        '<div class="pw-detail-actions">' +
        '<button class="action" data-gact="regen">Generate</button>' +
        '<button class="secondary" data-gact="copy">Copy</button>' +
        '<button class="secondary" data-gact="use">Use in new login</button>' +
        '</div>';
      el.querySelectorAll('button[data-gact]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var act = btn.getAttribute('data-gact');
          if (act === 'regen') regen();
          else if (act === 'copy') copyText(genPassword);
          else if (act === 'use') openEditor(null, genPassword);
        });
      });
    }
    function regen() {
      api.generatePassword(genOpts).then(function (res) {
        if (!res || typeof res.password !== 'string') return;
        genPassword = res.password;
        genStrength = res.strength != null ? res.strength : 3;
        var out = document.getElementById('genOut');
        if (out) out.textContent = genPassword;
        var st = document.getElementById('genStrength');
        if (st) {
          st.textContent = STRENGTH_LABELS[genStrength];
          st.style.color = STRENGTH_COLORS[genStrength];
        }
        var pout = document.getElementById('genPopOut');
        if (pout) pout.textContent = genPassword;
      }).catch(function () { /* generator unavailable — leave the placeholder */ });
    }

    // ---- editor dialog ----
    var backdrop = document.getElementById('pwBackdrop');
    function closeEditor() {
      backdrop.style.display = 'none';
      editingId = null;
      closeGenPop();
    }
    function syncKindRow() {
      var login = editingKind === 'login';
      document.getElementById('edKindLogin').classList.toggle('active', login);
      document.getElementById('edKindNote').classList.toggle('active', !login);
      document.getElementById('edLoginFields').style.display = login ? 'block' : 'none';
      document.getElementById('edNoteFields').style.display = login ? 'none' : 'block';
    }
    // A local copy of the main-process strength scorer, for the live meter
    // under the editor's password field — same thresholds, same penalties,
    // no IPC needed while typing.
    var COMMON_PASSWORDS = ['password', 'password1', 'password123', '123456', '1234567', '12345678', '123456789', '1234567890', 'qwerty', 'qwerty123', 'abc123', 'iloveyou', 'admin', 'admin123', 'welcome', 'welcome1', 'monkey', 'letmein', 'dragon', 'sunshine', 'princess', 'football', 'baseball', 'shadow', 'michael', 'ninja', 'mustang', 'superman', 'trustno1', 'hello123', '111111', '000000', '123123', '123321', '654321', '1q2w3e4r', 'zaq12wsx'];
    function scorePassword(pw) {
      var s = String(pw || '');
      if (!s) return null;
      var low = s.toLowerCase();
      if (COMMON_PASSWORDS.indexOf(low) !== -1) return 0;
      var classes = 0;
      if (/[a-z]/.test(s)) classes++;
      if (/[A-Z]/.test(s)) classes++;
      if (/[0-9]/.test(s)) classes++;
      if (/[^A-Za-z0-9]/.test(s)) classes++;
      var poolSize = { 1: 26, 2: 52, 3: 62, 4: 90 }[classes] || 26;
      var entropy = s.length * Math.log2(poolSize);
      if (/^(.)\\1+$/.test(s)) entropy = Math.min(entropy, 6);
      if (/(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(s)) entropy -= 14;
      if (/(.)\\1{2,}/.test(s)) entropy -= 10;
      if (/^[0-9]+$/.test(s) && s.length < 12) entropy = Math.min(entropy, 18);
      if (entropy < 28) return 0;
      if (entropy < 40) return 1;
      if (entropy < 56) return 2;
      if (entropy < 76) return 3;
      return 4;
    }
    function updateEdStrength() {
      var el = document.getElementById('edStrength');
      if (!el) return;
      var score = scorePassword(document.getElementById('editPass').value);
      if (score === null) { el.textContent = ''; return; }
      el.textContent = STRENGTH_LABELS[score] + ' password';
      el.style.color = STRENGTH_COLORS[score];
    }
    function syncIconControls(item) {
      var row = document.getElementById('iconRow');
      var prev = document.getElementById('iconPreview');
      var removeBtn = document.getElementById('iconRemove');
      if (!row) return;
      // Editing only: a picture belongs to a saved entry, so the New dialog
      // hides the section entirely.
      if (!item || item.kind === 'note') { row.style.display = 'none'; prev.removeAttribute('src'); removeBtn.style.display = 'none'; return; }
      row.style.display = 'block';
      if (item.icon) { prev.src = item.icon; removeBtn.style.display = ''; }
      else if (item.favicon) { prev.src = item.favicon; removeBtn.style.display = 'none'; }
      else { prev.removeAttribute('src'); removeBtn.style.display = 'none'; }
    }
    // The editor's Folder dropdown: No folder + every folder, plus a
    // "New folder…" entry that opens the folder dialog right from the
    // editor and files the item into the folder it creates. Opening from
    // inside a folder view preselects that folder for NEW items; editing
    // shows the item's current membership.
    function syncFolderSelect(item) {
      var sel = document.getElementById('editFolder');
      if (!sel) return;
      var vf = viewFolderId();
      var current = item ? (item.folderId || '') : (vf || '');
      var html = '<option value="">No folder</option>';
      foldersList().forEach(function (f) {
        html += '<option value="' + escapeHtml(f.id) + '">' + escapeHtml(f.name) + '</option>';
      });
      html += '<option value="__new__">New folder&#8230;</option>';
      sel.innerHTML = html;
      sel.value = current && folderById(current) ? current : '';
      if (sel.value !== current) sel.value = '';
    }
    // Picking "New folder…" flips back to the previous choice (nothing is
    // chosen yet), opens the folder dialog and — on success — selects the
    // freshly created folder in this dropdown, so Save files the item
    // straight into it. The option itself is inserted here: the dropdown's
    // options were built when the editor opened, so the new folder has none
    // yet and a bare sel.value assignment would silently do nothing.
    document.getElementById('editFolder').addEventListener('change', function () {
      if (this.value !== '__new__') return;
      var sel = this;
      var prev = sel.getAttribute('data-prev') || '';
      sel.value = prev;
      openFolderDialog(null, function (newId) {
        if (!newId) return;
        var opt = sel.querySelector('option[value="' + newId.replace(/"/g, '\\"') + '"]');
        if (!opt) {
          opt = document.createElement('option');
          opt.value = newId;
          var f = folderById(newId);
          opt.textContent = f ? f.name : 'Folder';
          var marker = sel.querySelector('option[value="__new__"]');
          if (marker) sel.insertBefore(opt, marker); else sel.appendChild(opt);
        }
        sel.value = newId;
        sel.setAttribute('data-prev', newId);
      });
    });
    document.getElementById('editFolder').addEventListener('focus', function () {
      this.setAttribute('data-prev', this.value || '');
    });
    function openEditor(item, presetPassword) {
      editingId = item ? item.id : null;
      editingKind = item ? (item.kind === 'note' ? 'note' : 'login') : (view === 'notes' ? 'note' : 'login');
      document.getElementById('pwEditorTitle').textContent = item ? 'Edit item' : 'New item';
      document.getElementById('edKindRow').style.display = item ? 'none' : 'flex';
      syncKindRow();
      document.getElementById('editName').value = item ? (item.name || '') : '';
      document.getElementById('editOrigin').value = item ? (item.origin || '') : '';
      document.getElementById('editUser').value = item ? (item.username || '') : '';
      var passEl = document.getElementById('editPass');
      passEl.value = presetPassword || '';
      passEl.placeholder = item ? 'Type a new password to replace the stored one' : '';
      var totpEl = document.getElementById('editTotp');
      totpEl.value = '';
      totpEl.placeholder = item ? 'Leave empty to keep the stored seed' : 'e.g. JBSWY3DPEHPK3PXP or an otpauth:// URI';
      document.getElementById('editNoteName').value = item ? (item.name || '') : '';
      syncFolderSelect(item);
      var notesEl = document.getElementById('editNotes');
      notesEl.value = '';
      notesEl.placeholder = item ? 'Loading the stored note\\u2026' : 'Anything you want to keep with this item — encrypted like the passwords';
      updateEdStrength();
      syncIconControls(item);
      backdrop.style.display = 'flex';
      (item ? document.getElementById('editUser') : document.getElementById('editOrigin')).focus();
      if (item && item.hasNotes) {
        api.revealNotes(item.id).then(function (t) {
          if (editingId === item.id) notesEl.value = typeof t === 'string' ? t : '';
        }).catch(function () { /* leave the field empty */ });
      }
    }
    function saveEditor() {
      var notes = document.getElementById('editNotes').value;
      var folderSel = document.getElementById('editFolder');
      var folderId = folderSel && folderSel.value ? folderSel.value : null;
      var call;
      if (editingKind === 'login') {
        var name = document.getElementById('editName').value.trim();
        var origin = document.getElementById('editOrigin').value.trim();
        var username = document.getElementById('editUser').value;
        var password = document.getElementById('editPass').value;
        var totp = document.getElementById('editTotp').value;
        if (!editingId && !origin) { showToast('The site is required'); return; }
        if (editingId) {
          var patch = { name: name, username: username, notes: notes, folderId: folderId };
          if (password) patch.password = password;
          if (totp.trim()) patch.totp = totp;
          if (origin) patch.origin = origin;
          call = api.updatePassword(editingId, patch);
        } else {
          call = api.addPassword({ kind: 'login', name: name, origin: origin, username: username, password: password, notes: notes, totp: totp, folderId: folderId });
        }
      } else {
        var noteName = document.getElementById('editNoteName').value.trim();
        if (!editingId && !noteName) { showToast('Give the note a name'); return; }
        if (editingId) {
          call = api.updatePassword(editingId, { name: noteName, notes: notes, folderId: folderId });
        } else {
          call = api.addPassword({ kind: 'note', name: noteName, notes: notes, folderId: folderId });
        }
      }
      call.then(function (res) {
        if (res && res.ok === false) { showToast(res.error || 'Could not save the item'); return; }
        var wasEdit = !!editingId;
        closeEditor();
        showToast(wasEdit ? 'Item updated' : 'Item saved');
        load();
      }).catch(function () {
        // A rejected call means the encrypted store could not be written
        // (for instance an unavailable OS credential store) — say so instead
        // of leaving the dialog hanging with no feedback.
        showToast('Could not save the item');
      });
    }

    // ---- generator popover (inside the editor) ----
    var genPop = document.getElementById('genPop');
    function closeGenPop() { if (genPop) genPop.style.display = 'none'; }
    function syncGenPopControls() {
      if (!genPop) return;
      var len = document.getElementById('genLen');
      if (len) { len.value = String(genOpts.length); document.getElementById('genLenVal').textContent = String(genOpts.length); }
      var up = document.getElementById('genUpper'); if (up) up.checked = !!genOpts.upper;
      var dg = document.getElementById('genDigits'); if (dg) dg.checked = !!genOpts.digits;
      var sy = document.getElementById('genSyms'); if (sy) sy.checked = !!genOpts.symbols;
    }
    function openGenPop() {
      if (!genPop) return;
      var btn = document.getElementById('genBtn');
      var r = btn.getBoundingClientRect();
      genPop.style.display = 'block';
      var pr = genPop.getBoundingClientRect();
      genPop.style.left = Math.max(10, Math.min(r.left, window.innerWidth - pr.width - 10)) + 'px';
      genPop.style.top = Math.max(10, Math.min(r.bottom + 6, window.innerHeight - pr.height - 10)) + 'px';
      syncGenPopControls();
      if (!genPassword) regen();
    }
    document.getElementById('genBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      if (genPop.style.display === 'block') closeGenPop(); else openGenPop();
    });
    document.getElementById('genLen').addEventListener('input', function () {
      genOpts.length = Number(this.value) || 20;
      document.getElementById('genLenVal').textContent = String(genOpts.length);
      var ctl = document.getElementById('genLenCtl');
      if (ctl) ctl.value = String(genOpts.length);
      regen();
    });
    [['genUpper', 'upper'], ['genDigits', 'digits'], ['genSyms', 'symbols']].forEach(function (pair) {
      document.getElementById(pair[0]).addEventListener('change', function () {
        genOpts[pair[1]] = !!this.checked;
        syncGenPopControls();
        regen();
      });
    });
    document.getElementById('genRegen').addEventListener('click', function () { regen(); });
    document.getElementById('genUse').addEventListener('click', function () {
      document.getElementById('editPass').value = genPassword || '';
      updateEdStrength();
      closeGenPop();
    });
    document.addEventListener('mousedown', function (e) {
      if (!genPop || genPop.style.display !== 'block') return;
      if (genPop.contains(e.target) || e.target === document.getElementById('genBtn')) return;
      closeGenPop();
    });

    // ---- list-pane search: filters the active category in place ----
    var searchBox = document.getElementById('pwSearch');
    if (searchBox) {
      searchBox.addEventListener('input', function () {
        searchQ = searchBox.value.trim().toLowerCase();
        renderList();
      });
      searchBox.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          searchBox.value = '';
          searchQ = '';
          renderList();
          searchBox.blur();
        }
      });
    }

    // ---- vault lock (1.6.0) ----
    // With the vault lock armed in Settings, the page opens SEALED: the
    // gate covers every pane until the lock password is entered, and
    // main.js refuses each secret-serving call while the seal is up, so
    // the gate holds even against a misbehaving caller. "Lock now" in the
    // sidebar closes it again at once. Without the setting (or with no
    // password set) the vault behaves exactly as before.
    // SEAL-FIRST (the security fix): the gate's opaque backdrop ships
    // visible from the first paint, so no pane, list or note is ever on
    // screen before the state read comes back — the content flash that
    // used to precede the gate is structurally impossible now. Only the
    // CARD waits: an unarmed vault hides the whole gate inside its first
    // beat, a sealed one animates the card in.
    function gateShow() {
      var g = document.getElementById('pwGate');
      var c = document.getElementById('pwGateCard');
      g.style.display = 'flex';
      c.style.display = 'block';
      c.classList.remove('shake');
      void c.offsetWidth; // restart the entrance animation on every seal
      var inp = document.getElementById('pwGateInput');
      inp.value = '';
      document.getElementById('pwGateErr').textContent = '';
      setTimeout(function () { try { inp.focus(); } catch (e) { /* cosmetic */ } }, 40);
    }
    function gateHide() {
      document.getElementById('pwGate').style.display = 'none';
    }
    function gateAttempt() {
      var inp = document.getElementById('pwGateInput');
      var card = document.getElementById('pwGateCard');
      var pw = inp.value;
      if (!pw) { inp.focus(); return; }
      api.vaultUnlock(pw).then(function (res) {
        if (res && res.ok) { gateHide(); }
        else {
          document.getElementById('pwGateErr').textContent = (res && res.error) || 'Wrong password.';
          card.classList.remove('shake');
          void card.offsetWidth; // the same wrong-password shake the lock cover gives
          card.classList.add('shake');
          inp.value = '';
          inp.focus();
        }
      }).catch(function () {
        document.getElementById('pwGateErr').textContent = 'The unlock attempt failed \u2014 try again.';
        inp.focus();
      });
    }
    document.getElementById('pwGateGo').addEventListener('click', gateAttempt);
    document.getElementById('pwGateInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); gateAttempt(); }
    });
    document.getElementById('pwGateLockBtn').addEventListener('click', function () {
      api.vaultLock().then(function () { gateShow(); }).catch(function () { /* cosmetic */ });
    });
    (function () {
      if (!api.vaultState) { gateHide(); return; } // an older main process — the gate simply never arms
      api.vaultState().then(function (s) {
        if (s && s.pwVaultLock === true && s.vaultUnlocked !== true) gateShow();
        else gateHide();
      }).catch(function () { gateHide(); /* same face an unarmed vault wears */ });
    })();

    // ---- data load + top-level wiring ----
    function load() {
      return api.getPasswords().then(function (d) {
        data = d || data;
        if (selectedId && !(data.items || []).some(function (x) { return x.id === selectedId; })) selectedId = null;
        // The folder behind the current view can vanish (deleted in another
        // window) — fall back to All items rather than an empty selection.
        var vf = viewFolderId();
        if (vf && !folderById(vf)) view = 'all';
        render();
      });
    }

    document.getElementById('newItemBtn').addEventListener('click', function () { openEditor(null); });
    document.getElementById('emptyTrashBtn').addEventListener('click', function () {
      if (!window.confirm('Permanently delete everything in the trash? This cannot be undone.')) return;
      api.emptyTrash().then(function () {
        showToast('Trash emptied');
        selectedId = null;
        load();
      });
    });
    document.getElementById('clearBtn').addEventListener('click', function () {
      if (!(data.items || []).length && !foldersList().length) return;
      if (!window.confirm('Delete every saved item — logins, secure notes, 2FA seeds, the trash and the folders? This cannot be undone.')) return;
      selectedId = null;
      api.clearPasswords().then(function () {
        showToast('All saved items deleted');
        load();
      });
    });
    document.getElementById('exportBtn').addEventListener('click', function () {
      if (!(data.items || []).length) { showToast('No saved items to export'); return; }
      // The one export that leaves the app with readable secrets — always
      // behind this explicit warning, and the file carries the same note.
      if (!window.confirm('Export ' + data.items.length + ' item' + (data.items.length === 1 ? '' : 's') + '?\\n\\nThe file is written UNENCRYPTED — anyone who can read it can read your passwords, 2FA seeds and secure notes. Keep it somewhere safe and delete it after importing.')) return;
      api.exportData('passwords').then(function (res) {
        if (res && res.ok) showToast('Exported ' + res.count + ' item' + (res.count === 1 ? '' : 's') + ' to ' + basename(res.path));
        else if (res && !res.canceled) showToast(res.error || 'Export failed');
      });
    });
    document.getElementById('importBtn').addEventListener('click', function () {
      api.importData('passwords').then(function (res) {
        if (res && res.ok) {
          showToast('Imported ' + res.imported + ' item' + (res.imported === 1 ? '' : 's') + (res.skipped ? ' (' + res.skipped + ' skipped)' : ''));
          load();
        } else if (res && !res.canceled) showToast(res.error || 'Import failed');
      });
    });

    document.getElementById('edKindLogin').addEventListener('click', function () { editingKind = 'login'; syncKindRow(); });
    document.getElementById('edKindNote').addEventListener('click', function () { editingKind = 'note'; syncKindRow(); });
    document.getElementById('editPass').addEventListener('input', updateEdStrength);
    // Picture upload / removal: the page only names the entry — the file
    // dialog, the reading and the downscale all happen in the main process,
    // which hands back a small data URL to show here.
    document.getElementById('iconChoose').addEventListener('click', function () {
      if (!editingId) return;
      api.uploadPasswordIcon(editingId).then(function (res) {
        if (!res) return;
        if (res.ok === false) { if (!res.canceled) showToast(res.error || 'Could not set the picture'); return; }
        var item = (data.items || []).find(function (x) { return x.id === editingId; });
        if (item && res.icon) item.icon = res.icon;
        syncIconControls(item);
        showToast('Picture updated');
        render();
      });
    });
    document.getElementById('iconRemove').addEventListener('click', function () {
      if (!editingId) return;
      api.removePasswordIcon(editingId).then(function () {
        var item = (data.items || []).find(function (x) { return x.id === editingId; });
        if (item) delete item.icon;
        syncIconControls(item);
        showToast('Picture removed');
        render();
      });
    });
    document.getElementById('editCancel').addEventListener('click', closeEditor);
    document.getElementById('editSave').addEventListener('click', saveEditor);
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closeEditor(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && backdrop.style.display === 'flex') { e.preventDefault(); closeEditor(); }
    });
    ['editName', 'editOrigin', 'editUser', 'editPass', 'editTotp', 'editNoteName'].forEach(function (fid) {
      document.getElementById(fid).addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveEditor(); }
      });
    });

    // ---- folder dialog (rail New folder / Rename) ----
    var folderBackdrop = document.getElementById('pwFolderBackdrop');
    var folderDialogDone = null; // optional callback(id) after a successful create
    function openFolderDialog(id, onDone) {
      folderDialogId = id || null;
      folderDialogDone = onDone || null;
      var f = id ? folderById(id) : null;
      document.getElementById('pwFolderTitle').textContent = f ? 'Rename folder' : 'New folder';
      document.getElementById('pwFolderName').value = f ? f.name : '';
      folderBackdrop.style.display = 'flex';
      document.getElementById('pwFolderName').focus();
      if (f) document.getElementById('pwFolderName').select();
    }
    function closeFolderDialog() {
      folderBackdrop.style.display = 'none';
      folderDialogId = null;
      folderDialogDone = null;
    }
    // Vault IPC failures must never be silent: a missing or stale
    // tab-preload.js (files updated one by one instead of together) makes
    // every api.* call throw or reject — the toast below turns that into a
    // visible message instead of a dead button.
    function vaultFail() {
      showToast('Could not reach the password vault. Make sure ALL Daybreak files are from the same update.');
    }
    function saveFolderDialog() {
      var name = document.getElementById('pwFolderName').value.trim();
      if (folderDialogId) {
        if (!name) { showToast('The folder needs a name'); return; }
        try {
          api.renamePasswordFolder(folderDialogId, name).then(function () {
            closeFolderDialog();
            showToast('Folder renamed');
            load();
          }).catch(vaultFail);
        } catch (err) { vaultFail(); }
      } else {
        try {
          api.createPasswordFolder(name || 'New folder').then(function (res) {
            var done = folderDialogDone; // captured first: closeFolderDialog clears it
            closeFolderDialog();
            if (res && res.ok) showToast('Folder created');
            // The callback wants to select the new folder id — run it once
            // load() has refreshed the in-memory list, not before.
            load().then(function () {
              if (done) done(res && res.id);
            }).catch(function () { /* selection is best-effort */ });
          }).catch(vaultFail);
        } catch (err) { vaultFail(); }
      }
    }
    document.getElementById('pwFolderSave').addEventListener('click', saveFolderDialog);
    document.getElementById('pwFolderCancel').addEventListener('click', closeFolderDialog);
    folderBackdrop.addEventListener('mousedown', function (e) { if (e.target === folderBackdrop) closeFolderDialog(); });
    document.getElementById('pwFolderName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveFolderDialog(); }
      if (e.key === 'Escape') { e.preventDefault(); closeFolderDialog(); }
    });

    // ---- vault accent theme ----
    // The vault carries its own color choice, independent of the browser
    // theme: Proton purple out of the box, five further tints one click
    // away. The choice persists in settings.json (settings.pwAccent) and
    // every passwords page follows it live through the settings broadcast.
    var PW_ACCENTS = [
      { key: 'purple', swatch: '#6d4aff' },
      { key: 'blue', swatch: '#1a73e8' },
      { key: 'green', swatch: '#12855c' },
      { key: 'rose', swatch: '#d23b6d' },
      { key: 'orange', swatch: '#d96c0f' },
      { key: 'teal', swatch: '#0d7f95' }
    ];
    function applyPwAccent(key) {
      var wanted = PW_ACCENTS.some(function (a) { return a.key === key; }) ? key : 'purple';
      // Every tint (the Proton purple default included) rides the same
      // data-pwaccent attribute, so switching is always one class flip.
      document.body.dataset.pwaccent = wanted;
      var sw = document.getElementById('pwSwatches');
      if (sw) sw.querySelectorAll('.pw-swatch').forEach(function (s) {
        s.classList.toggle('active', s.getAttribute('data-accent') === wanted);
      });
    }
    function renderPwSwatches() {
      var el = document.getElementById('pwSwatches');
      if (!el) return;
      el.innerHTML = PW_ACCENTS.map(function (a) {
        return '<button type="button" class="pw-swatch" data-accent="' + a.key + '" title="' + a.key.charAt(0).toUpperCase() + a.key.slice(1) + ' theme" style="background:' + a.swatch + '" aria-label="' + a.key + ' theme"></button>';
      }).join('');
      el.querySelectorAll('.pw-swatch').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-accent');
          applyPwAccent(key);
          if (api && typeof api.setSettings === 'function') {
            api.setSettings({ pwAccent: key }).catch(function () { showToast('Could not save the theme'); });
          }
        });
      });
    }
    renderPwSwatches();
    if (api && typeof api.getSettings === 'function') {
      api.getSettings().then(function (s) { applyPwAccent(s && s.pwAccent); }).catch(function () {});
    }

    // No bridge at all (page viewed outside Daybreak) throws synchronously —
    // the shells must still render instead of hanging on "Loading…".
    try {
      load().catch(function () { render(); });
    } catch (e) {
      render();
    }

    // Auto-sync: a login saved from the save bar, edited in another window
    // or imported elsewhere appears here without a manual reload. The
    // revealed state survives the refresh (it lives outside the render).
    // The 'favicons' kind keeps the avatars in step with every other
    // surface: pw:list fills entries without their own stored icon from the
    // shared favicon cache, so a site visited for the first time AFTER its
    // login was saved picks up the real icon here the moment any tab
    // learns it (main.js debounces the announcement).
    onStoreSync('passwords', function () { load(); });
    onStoreSync('favicons', function () { load(); });
    // An accent picked on another window's passwords page re-colors this
    // one the same way.
    onStoreSync('settings', function () {
      if (api && typeof api.getSettings === 'function') {
        api.getSettings().then(function (s) { applyPwAccent(s && s.pwAccent); }).catch(function () {});
      }
    });
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Passwords — Daybreak</title>
<style>${BASE_STYLE}</style>
</head>
<body>
${body}
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

function aboutPage() {
  // The Developer row is the person (DEVELOPER above — package.json's
  // `author` is the legal company name now, see the constants' comment);
  // the Organization row still follows package.json when present.
  const dev = credit(DEVELOPER, DEVELOPER);
  const org = credit(pkg.organization, ORGANIZATION);
  const link = (c, label) => c.url
    ? `<a data-ext href="${escapeHtml(c.url)}" title="${escapeHtml(c.url)}" style="color:var(--accent);text-decoration:none;font-size:inherit">${escapeHtml(label || c.name)}</a>`
    : `<span style="color:var(--text-dim)">${escapeHtml(c.name || '—')}</span>`;
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>About Daybreak</h2></div>
      <div class="p-row" data-filter>
        <span class="p-logo" aria-hidden="true"></span>
        <div class="p-main">
          <div class="p-title">Daybreak ${escapeHtml(pkg.version)}</div>
          <div class="p-sub">Electron ${escapeHtml(process.versions.electron || '—')} · Chromium ${escapeHtml(process.versions.chrome || '—')} · Node ${escapeHtml(process.versions.node || '—')}</div>
        </div>
      </div>
      <div class="p-row" data-filter>
        <div class="p-main"><div class="p-title">Developer</div></div>
        <div class="p-ctl">${link(dev)}</div>
      </div>
      <div class="p-row" data-filter>
        <div class="p-main"><div class="p-title">Organization</div></div>
        <div class="p-ctl">${link(org)}</div>
      </div>
      <div class="p-row" data-filter>
        <div class="p-main"><div class="p-title">Source code</div></div>
        <div class="p-ctl">${link(SOURCE_CODE)}</div>
      </div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching rows</div>
  `;
  // The data-ext credit wiring (plain click opens a tab inside Daybreak,
  // middle click / Ctrl+click opens it in the background, graceful fallback
  // to plain navigation) ships with the shared panel script — the page has
  // no script of its own.
  return panelShell({ title: 'About', active: 'about', search: 'Search', body: body, script: '' });
}

// Main-process-side escaper for strings that are baked into page HTML HERE
// (view-source content, error-page URLs/hosts). This one never runs in a
// renderer; the renderer copies get SCRIPT_COMMON above via shell().
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function viewSourcePage(url, html) {
  const body = `
    <section class="p-card">
      <div class="p-head"><h2 style="white-space:normal">Source of ${escapeHtml(url || '')}</h2></div>
      <pre class="p-pre">${escapeHtml(html || '')}</pre>
    </section>
  `;
  return panelShell({ title: 'View Source', active: '', body: body, script: '' });
}

// ------------------------------------------------------------------
// Notes (daybreak://notes) — the Apps hub's writing app.
//
// A Google-Docs-shaped editor: a document-list sidebar, a borderless
// document title, a Docs-style toolbar (styles, fonts, sizes, colors,
// alignment, lists, checklists, links, indent, horizontal rules, clear
// formatting), a white "paper" canvas with print/PDF support, autosave,
// word count — plus Markdown shortcuts as you type (headings, lists,
// quotes, bold/italic/code, checklists, rules) and REAL formula rendering
// through the bundled KaTeX: $$…$$/$…$ converts on the space key, the
// toolbar inserts display formulas, and double-clicking any formula opens
// a live TeX editor popover. Documents persist in notes.json (main.js).
// ------------------------------------------------------------------
function notesPage() {
  const body = `
    <style>
      /* ---- full-screen writing app: sidebar + editor, no shell ---- */
      html, body { height: 100%; }
      body { overflow: hidden; }
      .nt-root { height: 100vh; display: flex; }
      /* sidebar: document list */
      .nt-side {
        width: 240px; flex-shrink: 0; display: flex; flex-direction: column;
        background: #f6f8fa; border-right: 1px solid var(--border);
      }
      body.dark .nt-side { background: #232427; }
      .nt-brand {
        display: flex; align-items: center; gap: 9px; padding: 16px 16px 10px;
        font-size: 13.5px; font-weight: 600; color: var(--text); letter-spacing: -.01em;
      }
      .nt-mark {
        width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
        border: 2px solid var(--accent); border-bottom-color: transparent; transform: rotate(-45deg);
      }
      .nt-new {
        margin: 2px 12px 10px; height: 34px; border: none; border-radius: 17px;
        background: var(--accent); color: #fff; font-size: 12.5px; font-weight: 600;
        cursor: pointer; transition: filter .1s ease; flex-shrink: 0;
      }
      .nt-new:hover { filter: brightness(1.06); }
      .nt-search { position: relative; margin: 0 12px 8px; flex-shrink: 0; }
      .nt-search input {
        width: 100%; padding: 7px 10px 7px 28px; border: 1px solid transparent; border-radius: 8px;
        background: var(--hover); color: var(--text); font-size: 12.5px; outline: none;
        transition: background-color .12s ease, border-color .12s ease;
      }
      .nt-search input:focus { background: var(--bg); border-color: var(--accent); }
      .nt-search svg {
        position: absolute; left: 9px; top: 50%; transform: translateY(-50%);
        width: 12px; height: 12px; fill: none; stroke: var(--text-dim); stroke-width: 2; stroke-linecap: round;
      }
      .nt-list { flex: 1; min-height: 0; overflow-y: auto; padding: 2px 6px 10px; }
      .nt-docrow {
        padding: 8px 10px; border-radius: 8px; cursor: pointer; position: relative;
        transition: background-color .1s ease;
      }
      .nt-docrow:hover { background: var(--hover); }
      .nt-docrow.cur { background: color-mix(in srgb, var(--accent) 13%, transparent); }
      .nt-docrow.cur::before {
        content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px;
        border-radius: 2px; background: var(--accent);
      }
      .nt-docrow-title { font-size: 12.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nt-docrow-date { font-size: 10.5px; color: var(--text-dim); margin-top: 2px; }
      .nt-docrow-del {
        position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
        display: none; border: none; background: transparent; color: var(--text-dim);
        cursor: pointer; font-size: 11px; padding: 3px 6px; border-radius: 5px;
      }
      .nt-docrow:hover .nt-docrow-del { display: block; }
      .nt-docrow-del:hover { background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger); }
      .nt-side-foot { flex-shrink: 0; padding: 8px 16px 12px; border-top: 1px solid var(--border); }
      .nt-side-foot a { font-size: 11.5px; color: var(--text-dim); text-decoration: none; }
      .nt-side-foot a:hover { color: var(--text); }
      /* main column */
      .nt-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .nt-topbar {
        height: 46px; flex-shrink: 0; display: flex; align-items: center; gap: 10px;
        padding: 0 14px; background: var(--bg); border-bottom: 1px solid var(--border);
      }
      .nt-title {
        flex: 1; min-width: 0; max-width: 520px; border: none; outline: none; background: transparent;
        font-size: 16px; color: var(--text); padding: 6px 8px; border-radius: 6px;
      }
      .nt-title:hover { background: var(--hover); }
      .nt-title:focus { background: var(--hover); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent); }
      .nt-status { font-size: 11px; color: var(--text-dim); flex-shrink: 0; white-space: nowrap; }
      .nt-count { font-size: 11px; color: var(--text-dim); flex-shrink: 0; white-space: nowrap; }
      .nt-tb-btn {
        border: none; background: transparent; color: var(--text-dim); cursor: pointer;
        height: 28px; padding: 0 9px; border-radius: 14px; font-size: 11.5px; flex-shrink: 0;
        transition: background-color .1s ease, color .1s ease;
      }
      .nt-tb-btn:hover { background: var(--hover); color: var(--text); }
      .nt-tb-btn.danger-text:hover { color: var(--danger); }
      /* toolbar */
      .nt-toolbar {
        height: 40px; flex-shrink: 0; display: flex; align-items: center;
        padding: 0 10px; background: var(--bg); border-bottom: 1px solid var(--border);
        overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
      }
      .nt-toolbar::-webkit-scrollbar { display: none; }
      .nt-sep { width: 1px; height: 22px; background: var(--border); margin: 0 6px; flex-shrink: 0; }
      .nt-tb {
        display: inline-flex; align-items: center; justify-content: center;
        width: 28px; height: 28px; border: none; border-radius: 4px; flex-shrink: 0;
        background: transparent; color: var(--text); cursor: pointer;
        transition: background-color .1s ease;
      }
      .nt-tb:hover { background: var(--hover); }
      .nt-tb.on { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
      .nt-tb svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
      .nt-tb svg .f { fill: currentColor; stroke: none; }
      /* The GitHub Markdown mode switch is the one toolbar control a Docs
         grammar of bare icons hides — and the one people look for when a
         note "should render like a README". It gets a labeled pill so the
         feature is discoverable, while every other control stays an icon. */
      .nt-tb.nt-tb-labeled { width: auto; padding: 0 9px; gap: 5px; border: 1px solid var(--border); border-radius: 999px; }
      .nt-tb.nt-tb-labeled:hover { border-color: var(--accent); }
      .nt-tb.nt-tb-labeled span { font-size: 10.5px; font-weight: 650; letter-spacing: .02em; white-space: nowrap; }
      .nt-sel {
        height: 26px; border: 1px solid transparent; border-radius: 4px; background: transparent;
        color: var(--text); font-size: 12px; outline: none; cursor: pointer; flex-shrink: 0;
        max-width: 128px; padding: 0 4px;
      }
      .nt-sel:hover { border-color: var(--border); background: var(--hover); }
      .nt-sel option { background: var(--bg); color: var(--text); }
      /* canvas + paper */
      .nt-canvas { flex: 1; min-height: 0; overflow-y: auto; background: #f1f3f4; }
      body.dark .nt-canvas { background: #1b1c1f; }
      .nt-empty { max-width: 420px; margin: 18vh auto 0; text-align: center; }
      .nt-empty-mark {
        width: 52px; height: 52px; margin: 0 auto 16px; border-radius: 50%;
        border: 3px solid var(--accent); border-bottom-color: transparent; transform: rotate(-45deg);
      }
      .nt-empty-title { font-size: 14.5px; color: var(--text); margin-bottom: 6px; font-weight: 600; }
      .nt-empty-sub { font-size: 12px; color: var(--text-dim); margin-bottom: 18px; line-height: 1.6; }
      .nt-page {
        width: 816px; min-height: 1056px; margin: 26px auto 30px; background: #ffffff;
        padding: 88px 96px; box-shadow: 0 1px 3px rgba(0,0,0,.18), 0 4px 14px rgba(0,0,0,.06);
      }
      .nt-doc {
        outline: none; color: #202124; font-size: 15px; line-height: 1.62;
        font-family: Arial, 'Segoe UI', sans-serif; word-wrap: break-word;
      }
      .nt-doc:empty::before { content: attr(data-placeholder); color: #9aa0a6; }
      .nt-doc h1 { font-size: 26px; line-height: 1.3; margin: 22px 0 10px; }
      .nt-doc h2 { font-size: 21px; line-height: 1.3; margin: 20px 0 9px; }
      .nt-doc h3 { font-size: 17.5px; line-height: 1.35; margin: 18px 0 8px; }
      .nt-doc p { margin: 0 0 10px; }
      .nt-doc blockquote {
        margin: 14px 0; padding: 2px 18px; border-left: 3px solid #dadce0;
        color: #5f6368; font-style: italic;
      }
      .nt-doc code {
        font-family: 'Courier New', ui-monospace, Consolas, monospace; font-size: 13px;
        background: #f1f3f4; border-radius: 3px; padding: 1.5px 5px;
      }
      .nt-doc hr { border: none; border-top: 1px solid #dadce0; margin: 20px 0; }
      .nt-doc ul, .nt-doc ol { margin: 10px 0; padding-left: 28px; }
      .nt-doc img { max-width: 100%; }
      .nt-doc a { color: #1a73e8; }
      /* deeper headings + real code blocks + tables (GFM markdown render) */
      .nt-doc h4 { font-size: 16px; line-height: 1.35; margin: 16px 0 7px; }
      .nt-doc h5 { font-size: 14.5px; line-height: 1.35; margin: 15px 0 6px; }
      .nt-doc h6 { font-size: 13px; color: #5f6368; line-height: 1.35; margin: 14px 0 6px; }
      .nt-doc pre {
        background: #f6f8fa; border: 1px solid #e3e6ea; border-radius: 8px;
        padding: 12px 14px; margin: 14px 0; overflow-x: auto;
        font-family: 'Courier New', ui-monospace, Consolas, monospace; font-size: 12.5px; line-height: 1.55;
        white-space: pre; word-wrap: normal; color: #202124;
      }
      .nt-doc pre code { background: transparent; padding: 0; font-size: inherit; border-radius: 0; }
      .nt-doc table {
        border-collapse: collapse; margin: 14px 0; max-width: 100%;
        font-size: 13.5px; display: block; overflow-x: auto;
      }
      .nt-doc th, .nt-doc td {
        border: 1px solid #dadce0; padding: 6px 12px; text-align: left; min-width: 64px;
      }
      .nt-doc th { background: #f1f3f4; font-weight: 600; }
      .nt-doc s, .nt-doc strike { color: inherit; }
      /* ---- GitHub Markdown mode ---- */
      .nt-toolbar.nt-disabled { opacity: .4; pointer-events: none; }
      #ntGhWrap { width: 100%; max-width: 1012px; margin: 0 auto; background: var(--bg); min-height: 100%; }
      .nt-gh-tabs {
        display: flex; align-items: center; gap: 4px; padding: 10px 16px 0;
        border-bottom: 1px solid var(--border); position: sticky; top: 0;
        background: var(--bg); z-index: 5;
      }
      .nt-gh-tab {
        border: none; background: transparent; cursor: pointer; color: var(--text-dim);
        font-size: 13px; padding: 7px 13px 9px; border-bottom: 2px solid transparent; line-height: 1.4;
      }
      .nt-gh-tab:hover { color: var(--text); }
      .nt-gh-tab.on { color: var(--text); font-weight: 600; border-bottom-color: var(--accent); }
      .nt-gh-hint { margin-left: auto; font-size: 10.5px; color: var(--text-dim); padding: 0 2px 8px 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      #ntGhSrc {
        display: block; width: 100%; box-sizing: border-box; min-height: 60vh; padding: 16px 22px 40px;
        border: none; outline: none; resize: none; background: transparent; color: var(--text);
        font-family: ui-monospace, 'Cascadia Mono', 'Source Code Pro', Menlo, Consolas, monospace;
        font-size: 14px; line-height: 1.65; tab-size: 4;
      }
      #ntGhFrame { min-height: 60vh; }
      /* right-click context menu (Google-Docs style: icon rows, separators,
         disabled states, right-aligned shortcut hints, submenus) */
      .nt-ctx {
        position: fixed; z-index: 80; min-width: 218px; padding: 6px;
        background: var(--bg); border: 1px solid var(--border); border-radius: 12px;
        box-shadow: 0 12px 40px rgba(0,0,0,.22), 0 2px 8px rgba(0,0,0,.08);
        user-select: none; -webkit-user-select: none;
      }
      .nt-ctx-item {
        display: flex; align-items: center; gap: 9px; padding: 6px 10px;
        border-radius: 8px; font-size: 12.5px; color: var(--text); cursor: pointer;
        line-height: 1.35;
      }
      .nt-ctx-item:hover { background: var(--hover); }
      .nt-ctx-item.dis { color: var(--text-dim); opacity: .55; pointer-events: none; }
      .nt-ctx-item .ni { width: 16px; height: 16px; flex-shrink: 0; display: inline-flex; }
      .nt-ctx-item .ni svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; display: block; }
      .nt-ctx-item .nl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nt-ctx-item .nk { font-size: 10.5px; color: var(--text-dim); flex-shrink: 0; padding-left: 14px; }
      .nt-ctx-item .na { font-size: 11px; color: var(--text-dim); flex-shrink: 0; }
      .nt-ctx-sep { height: 1px; background: var(--border); margin: 5px 8px; }
      .nt-ctx-foot {
        display: flex; justify-content: space-between; gap: 14px;
        padding: 6px 10px 3px; font-size: 10.5px; color: var(--text-dim);
        border-top: 1px solid var(--border); margin-top: 5px;
      }
      .nt-ctx-foot span:last-child { text-align: right; }
      /* the table-size picker inside Insert ▸ Table */
      .nt-ctx-grid {
        display: grid; grid-template-columns: repeat(5, 16px); grid-template-rows: repeat(5, 16px);
        gap: 3px; padding: 8px 10px; background: var(--bg);
      }
      .nt-ctx-grid b {
        border: 1px solid var(--border); border-radius: 3px; cursor: pointer;
        background: var(--hover);
      }
      .nt-ctx-grid b.on { background: var(--accent); border-color: var(--accent); }
      /* checklists */
      .nt-doc ul.nt-check { list-style: none; padding-left: 6px; }
      .nt-doc ul.nt-check li { position: relative; padding-left: 26px; }
      .nt-doc ul.nt-check li::before { content: none; }
      .nt-check-box {
        position: absolute; left: 2px; top: 5px; width: 14px; height: 14px;
        border: 1.5px solid #5f6368; border-radius: 3px; cursor: pointer;
        background: #fff; box-sizing: border-box;
      }
      .nt-check-box.checked { background: var(--accent); border-color: var(--accent); }
      .nt-check-box.checked::after {
        content: ''; position: absolute; left: 3.5px; top: .5px; width: 4px; height: 8px;
        border: solid #fff; border-width: 0 1.8px 1.8px 0; transform: rotate(42deg);
      }
      li.nt-checked { color: #5f6368; text-decoration: line-through; }
      /* formulas */
      .ntx { cursor: pointer; color: #000; border-radius: 3px; }
      .ntx:hover { background: rgba(26,115,232,.1); }
      .ntx-block { display: block; text-align: center; margin: 14px 0; overflow-x: auto; padding: 2px 0; }
      .ntx-editing { outline: 2px solid var(--accent); }
      /* popovers (formula editor, link) */
      .nt-pop {
        position: fixed; z-index: 60; background: var(--bg); border: 1px solid var(--border);
        border-radius: 10px; padding: 12px; width: 330px; box-shadow: 0 10px 34px rgba(0,0,0,.24);
      }
      .nt-pop-title { font-size: 12px; font-weight: 600; margin-bottom: 8px; color: var(--text); }
      .nt-pop textarea {
        width: 100%; min-height: 74px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--panel); color: var(--text);
        font: 12px/1.5 'Courier New', ui-monospace, Consolas, monospace;
        outline: none; resize: vertical; box-sizing: border-box;
      }
      .nt-pop textarea:focus { border-color: var(--accent); }
      .nt-pop-preview {
        min-height: 44px; margin-top: 8px; padding: 8px 10px; border-radius: 8px;
        background: #f8f9fa; color: #202124; font-size: 14px; overflow-x: auto;
      }
      body.dark .nt-pop-preview { background: #292a2d; }
      .nt-pop-preview:empty::before { content: 'Preview'; color: #9aa0a6; font-size: 12px; }
      .nt-pop-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
      .nt-pop .nt-linkrow { display: flex; gap: 8px; }
      .nt-pop input[type="text"] {
        flex: 1; padding: 7px 10px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--panel); color: var(--text); font-size: 12.5px; outline: none;
      }
      .nt-pop input[type="text"]:focus { border-color: var(--accent); }
      /* markdown modal */
      .nt-md-backdrop {
        position: fixed; left: 0; top: 0; right: 0; bottom: 0; background: rgba(0,0,0,.35);
        display: none; align-items: center; justify-content: center; z-index: 55;
      }
      .nt-md-card {
        background: var(--bg); border: 1px solid var(--border); border-radius: 14px;
        padding: 18px; width: 560px; max-width: 92vw; box-shadow: 0 16px 48px rgba(0,0,0,.2);
      }
      .nt-md-card textarea {
        width: 100%; min-height: 220px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--panel); color: var(--text); font: 12.5px/1.55 'Courier New', ui-monospace, Consolas, monospace;
        outline: none; resize: vertical; box-sizing: border-box;
      }
      .nt-md-hint { font-size: 11px; color: var(--text-dim); margin: 8px 0 12px; line-height: 1.6; }
      /* color inputs ride hidden next to their toolbar buttons */
      .nt-color { width: 0; height: 0; border: none; padding: 0; position: absolute; opacity: 0; pointer-events: none; }
      /* print: only the paper */
      @media print {
        .nt-side, .nt-topbar, .nt-toolbar, #toast, .nt-pop, .nt-md-backdrop { display: none !important; }
        .nt-canvas { background: #fff; overflow: visible; }
        .nt-page { box-shadow: none; margin: 0; width: auto; min-height: 0; padding: 0; }
        .ntx:hover { background: none; }
      }
    </style>

    <div class="nt-root">
      <aside class="nt-side">
        <div class="nt-brand"><span class="nt-mark" aria-hidden="true"></span>Notes</div>
        <button class="nt-new" id="ntNewBtn">+ New doc</button>
        <div class="nt-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>
          <input type="search" id="ntSearch" placeholder="Search documents" autocomplete="off" aria-label="Search documents">
        </div>
        <nav class="nt-list" id="ntList" aria-label="Documents"></nav>
        <div class="nt-side-foot"><a href="daybreak://apps">&larr; All apps</a></div>
      </aside>
      <main class="nt-main">
        <div class="nt-topbar">
          <input id="ntTitle" class="nt-title" placeholder="Untitled document" spellcheck="false" aria-label="Document title">
          <span class="nt-status" id="ntSaveState"></span>
          <span class="nt-count" id="ntCount" title="Words in this document"></span>
          <button class="nt-tb-btn" id="ntPrintBtn" title="Print or save as PDF (Ctrl+P)">Print</button>
          <button class="nt-tb-btn danger-text" id="ntDeleteBtn" title="Delete this document">Delete</button>
        </div>
        <div class="nt-toolbar" id="ntToolbar">
          <button class="nt-tb" id="tbUndo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24"><path d="M8.5 5.5L4 10l4.5 4.5"/><path d="M4 10h9.5a6.5 6.5 0 0 1 0 13H9"/></svg></button>
          <button class="nt-tb" id="tbRedo" title="Redo (Ctrl+Y)"><svg viewBox="0 0 24 24"><path d="M15.5 5.5L20 10l-4.5 4.5"/><path d="M20 10h-9.5a6.5 6.5 0 0 0 0 13H15"/></svg></button>
          <span class="nt-sep"></span>
          <select class="nt-sel" id="selStyle" title="Paragraph style" aria-label="Paragraph style">
            <option value="P">Normal text</option>
            <option value="H1">Heading 1</option>
            <option value="H2">Heading 2</option>
            <option value="H3">Heading 3</option>
            <option value="BLOCKQUOTE">Quote</option>
          </select>
          <select class="nt-sel" id="selFont" title="Font" aria-label="Font">
            <option value="">Font</option>
            <optgroup label="Sans-serif">
              <option value="Arial, 'Helvetica Neue', Helvetica, sans-serif">Arial</option>
              <option value="Helvetica, Arial, sans-serif">Helvetica</option>
              <option value="Verdana, Geneva, DejaVu Sans, sans-serif">Verdana</option>
              <option value="'Trebuchet MS', 'Segoe UI', Tahoma, sans-serif">Trebuchet MS</option>
              <option value="Tahoma, Verdana, 'DejaVu Sans', sans-serif">Tahoma</option>
              <option value="Calibri, Carlito, 'Segoe UI', sans-serif">Calibri</option>
              <option value="Candara, Caladea, sans-serif">Candara</option>
              <option value="Corbel, 'Liberation Sans', sans-serif">Corbel</option>
              <option value="'Segoe UI', 'SF Pro Text', Roboto, Ubuntu, sans-serif">Segoe UI</option>
              <option value="Roboto, 'Noto Sans', 'Liberation Sans', sans-serif">Roboto</option>
              <option value="'Noto Sans', 'Open Sans', 'Segoe UI', sans-serif">Noto Sans</option>
              <option value="'Open Sans', 'Noto Sans', Arial, sans-serif">Open Sans</option>
              <option value="Lato, 'Segoe UI', Arial, sans-serif">Lato</option>
              <option value="Inter, Roboto, 'Segoe UI', sans-serif">Inter</option>
              <option value="Ubuntu, 'Liberation Sans', 'Segoe UI', sans-serif">Ubuntu</option>
              <option value="'Liberation Sans', Arial, 'Noto Sans', sans-serif">Liberation Sans</option>
              <option value="Impact, 'Arial Narrow', sans-serif">Impact</option>
              <option value="'Comic Sans MS', 'Comic Neue', 'Segoe UI', cursive">Comic Sans MS</option>
              <option value="'Trebuchet MS', 'Segoe UI', Tahoma, sans-serif">Trebuchet MS</option>
              <option value="'Franklin Gothic Medium', 'Franklin Gothic', 'Arial Narrow', Arial, sans-serif">Franklin Gothic</option>
              <option value="'Century Gothic', 'URW Gothic', 'Avant Garde', Futura, sans-serif">Century Gothic</option>
              <option value="Bahnschrift, 'DIN Alternate', 'Franklin Gothic Medium', 'Segoe UI', sans-serif">Bahnschrift</option>
              <option value="'Arial Black', 'Arial Bold', Gadget, sans-serif">Arial Black</option>
              <option value="'Lucida Grande', 'Lucida Sans Unicode', 'Lucida Sans', Tahoma, sans-serif">Lucida Grande</option>
              <option value="'PT Sans', 'Noto Sans', 'Liberation Sans', Arial, sans-serif">PT Sans</option>
              <option value="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">System UI</option>
            </optgroup>
            <optgroup label="Serif">
              <option value="Georgia, 'Noto Serif', 'Liberation Serif', serif">Georgia</option>
              <option value="'Times New Roman', 'Liberation Serif', 'Nimbus Roman', serif">Times New Roman</option>
              <option value="Cambria, Caladea, Georgia, serif">Cambria</option>
              <option value="Constantia, 'Palatino Linotype', Georgia, serif">Constantia</option>
              <option value="Garamond, 'EB Garamond', Georgia, serif">Garamond</option>
              <option value="'Palatino Linotype', Palatino, 'Book Antiqua', 'URW Palladio L', serif">Palatino</option>
              <option value="'Book Antiqua', 'Palatino Linotype', Palatino, serif">Book Antiqua</option>
              <option value="'Bookman Old Style', 'URW Bookman', Bookman, serif">Bookman Old Style</option>
              <option value="'Noto Serif', 'Liberation Serif', Georgia, serif">Noto Serif</option>
              <option value="'Liberation Serif', 'Times New Roman', 'Nimbus Roman', serif">Liberation Serif</option>
              <option value="Optima, Candara, 'Segoe UI', sans-serif">Optima</option>
              <option value="Baskerville, 'Baskerville Old Face', 'Palatino Linotype', 'URW Palladio L', Georgia, serif">Baskerville</option>
              <option value="'American Typewriter', 'Courier Prime', 'Courier New', 'Bookman Old Style', serif">American Typewriter</option>
              <option value="Didot, 'Bodoni MT', 'Bodoni 72', 'Times New Roman', serif">Didot</option>
              <option value="'Hoefler Text', 'Bodoni MT', Georgia, 'Liberation Serif', serif">Hoefler Text</option>
              <option value="Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif">Charter</option>
              <option value="'PT Serif', 'Noto Serif', 'Liberation Serif', Georgia, serif">PT Serif</option>
              <option value="Rockwell, 'Rockwell Nova', 'Roboto Slab', 'DejaVu Serif', serif">Rockwell</option>
            </optgroup>
            <optgroup label="Monospace">
              <option value="'Courier New', 'Liberation Mono', 'Courier Prime', monospace">Courier New</option>
              <option value="Consolas, 'Liberation Mono', Menlo, monospace">Consolas</option>
              <option value="Menlo, Monaco, Consolas, 'DejaVu Sans Mono', monospace">Menlo</option>
              <option value="Monaco, Menlo, Consolas, monospace">Monaco</option>
              <option value="'Cascadia Code', 'Cascadia Mono', Consolas, 'Fira Code', monospace">Cascadia Code</option>
              <option value="'Fira Code', 'Cascadia Code', Consolas, monospace">Fira Code</option>
              <option value="'Source Code Pro', 'Cascadia Mono', Consolas, monospace">Source Code Pro</option>
              <option value="'Liberation Mono', 'Courier New', monospace">Liberation Mono</option>
              <option value="'DejaVu Sans Mono', 'Liberation Mono', Menlo, monospace">DejaVu Sans Mono</option>
              <option value="'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, monospace">JetBrains Mono</option>
              <option value="'IBM Plex Mono', 'Cascadia Mono', Consolas, 'Liberation Mono', monospace">IBM Plex Mono</option>
              <option value="'Roboto Mono', 'DejaVu Sans Mono', 'Liberation Mono', Menlo, monospace">Roboto Mono</option>
              <option value="'Ubuntu Mono', 'DejaVu Sans Mono', 'Liberation Mono', monospace">Ubuntu Mono</option>
              <option value="'PT Mono', 'DejaVu Sans Mono', 'Liberation Mono', monospace">PT Mono</option>
              <option value="'Courier Prime', 'Courier New', 'Liberation Mono', monospace">Courier Prime</option>
              <option value="'SF Mono', Menlo, Monaco, 'Cascadia Mono', 'Segoe UI Mono', monospace">SF Mono</option>
            </optgroup>
          </select>
          <select class="nt-sel" id="selSize" title="Font size" aria-label="Font size">
            <option value="">Size</option>
            <option value="11">11</option><option value="12">12</option><option value="13">13</option>
            <option value="14">14</option><option value="15">15</option><option value="16">16</option>
            <option value="18">18</option><option value="20">20</option><option value="24">24</option>
            <option value="28">28</option><option value="32">32</option>
          </select>
          <span class="nt-sep"></span>
          <button class="nt-tb" data-cmd="bold" title="Bold (Ctrl+B)"><svg viewBox="0 0 24 24"><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="1.9"/></svg></button>
          <button class="nt-tb" data-cmd="italic" title="Italic (Ctrl+I)"><svg viewBox="0 0 24 24"><line x1="14.5" y1="5" x2="9.5" y2="19"/><path d="M16 5h-5M13 19H8"/></svg></button>
          <button class="nt-tb" data-cmd="underline" title="Underline (Ctrl+U)"><svg viewBox="0 0 24 24"><path d="M7 4v7a5 5 0 0 0 10 0V4"/><line x1="6" y1="20" x2="18" y2="20"/></svg></button>
          <button class="nt-tb" data-cmd="strikeThrough" title="Strikethrough"><svg viewBox="0 0 24 24"><path d="M7 4v4M17 4v4M5 12h14M7 16v3M17 16v3"/><path d="M7 4h10M7 20h10" opacity="0"/><path d="M8.5 16.5c.8 1.6 2.6 2.5 4.4 2.5 2.4 0 4-1.2 4-3 0-4-8-2.5-8-6.5 0-1.7 1.5-3 3.9-3 1.7 0 3.1.7 3.9 1.9" opacity="0"/><path d="M7 20c1 1 2.6 1.6 4.5 1.6 3 0 5-1.5 5-3.6 0-4.5-9-3-9-7.5C7.5 8.5 9.5 7 12 7"/></svg></button>
          <button class="nt-tb" data-cmd="superscript" title="Superscript"><svg viewBox="0 0 24 24"><path d="M5 19L12 7l7 12"/><path d="M16.5 6.5c0-1 .8-1.8 1.8-1.8s1.7.7 1.7 1.6c0 1.4-2.5 2.7-3.5 3.7h3.6" stroke-width="1.4"/></svg></button>
          <button class="nt-tb" data-cmd="subscript" title="Subscript"><svg viewBox="0 0 24 24"><path d="M5 17L12 5l7 12"/><path d="M16.5 19.5c0-1 .8-1.8 1.8-1.8s1.7.7 1.7 1.6c0 1.4-2.5 2.7-3.5 3.7h3.6" stroke-width="1.4" transform="translate(0,-3.5)"/></svg></button>
          <span class="nt-sep"></span>
          <button class="nt-tb" id="tbForeColor" title="Text color"><svg viewBox="0 0 24 24"><path d="M11.5 4L5 19M12.5 4L19 19M7.2 14h8.6" /><path d="M4.5 4.5h0" opacity="0"/></svg><svg viewBox="0 0 24 24" style="position:absolute"><path d="M3 19h18v3H3z" class="f" opacity="0"/></svg></button>
          <button class="nt-tb" id="tbHilite" title="Highlight color"><svg viewBox="0 0 24 24"><path d="M9 15l-4 4 3 1 3-3M14.5 4.5l5 5L11 18H6v-5z"/></svg></button>
          <button class="nt-tb" id="tbLink" title="Insert link (Ctrl+K)"><svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5"/></svg></button>
          <button class="nt-tb" data-cmd="removeFormat" title="Clear formatting"><svg viewBox="0 0 24 24"><path d="M7 5h10M9.5 5l2.5 10h-5zM5 19h8"/><line x1="16" y1="15" x2="21" y2="20"/><line x1="21" y1="15" x2="16" y2="20"/></svg></button>
          <span class="nt-sep"></span>
          <button class="nt-tb" data-cmd="insertUnorderedList" title="Bulleted list"><svg viewBox="0 0 24 24"><line x1="9" y1="6.5" x2="20" y2="6.5"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="17.5" x2="20" y2="17.5"/><circle cx="5" cy="6.5" r="1.4" class="f"/><circle cx="5" cy="12" r="1.4" class="f"/><circle cx="5" cy="17.5" r="1.4" class="f"/></svg></button>
          <button class="nt-tb" data-cmd="insertOrderedList" title="Numbered list"><svg viewBox="0 0 24 24"><line x1="9.5" y1="6.5" x2="20" y2="6.5"/><line x1="9.5" y1="12" x2="20" y2="12"/><line x1="9.5" y1="17.5" x2="20" y2="17.5"/><text x="3.5" y="8.5" font-size="7" fill="currentColor" stroke="none">1</text><text x="3.5" y="14" font-size="7" fill="currentColor" stroke="none">2</text><text x="3.5" y="19.5" font-size="7" fill="currentColor" stroke="none">3</text></svg></button>
          <button class="nt-tb" id="tbChecklist" title="Checklist"><svg viewBox="0 0 24 24"><rect x="4" y="4.5" width="6.5" height="6.5" rx="1.5"/><path d="M5.8 7.6l1.5 1.6 2.6-3" stroke-width="1.6"/><line x1="14" y1="8" x2="20.5" y2="8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><line x1="14" y1="17" x2="20.5" y2="17"/></svg></button>
          <button class="nt-tb" data-cmd="outdent" title="Decrease indent"><svg viewBox="0 0 24 24"><line x1="10" y1="6.5" x2="20" y2="6.5"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="17.5" x2="20" y2="17.5"/><path d="M3 7v10"/><path d="M6.5 9.5L4 12l2.5 2.5"/></svg></button>
          <button class="nt-tb" data-cmd="indent" title="Increase indent"><svg viewBox="0 0 24 24"><line x1="10" y1="6.5" x2="20" y2="6.5"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="17.5" x2="20" y2="17.5"/><path d="M3 7v10"/><path d="M4 9.5L6.5 12 4 14.5"/></svg></button>
          <span class="nt-sep"></span>
          <button class="nt-tb" data-cmd="justifyLeft" title="Align left"><svg viewBox="0 0 24 24"><line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="17.5" x2="17" y2="17.5"/></svg></button>
          <button class="nt-tb" data-cmd="justifyCenter" title="Align center"><svg viewBox="0 0 24 24"><line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="6" y1="17.5" x2="18" y2="17.5"/></svg></button>
          <button class="nt-tb" data-cmd="justifyRight" title="Align right"><svg viewBox="0 0 24 24"><line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="7" y1="17.5" x2="20" y2="17.5"/></svg></button>
          <button class="nt-tb" data-cmd="justifyFull" title="Justify"><svg viewBox="0 0 24 24"><line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17.5" x2="20" y2="17.5"/></svg></button>
          <span class="nt-sep"></span>
          <button class="nt-tb" id="tbFormula" title="Insert formula (KaTeX)"><svg viewBox="0 0 24 24"><path d="M5 19c2.8 0 3.4-2.6 3.8-5.5C9.2 10.4 9.6 7 12.5 7"/><path d="M6.5 11h8"/><path d="M14.5 11c2.5 0 3 2 3 4s.7 4 3.5 4" stroke-width="1.6"/></svg></button>
          <button class="nt-tb" data-cmd="insertHorizontalRule" title="Horizontal rule"><svg viewBox="0 0 24 24"><line x1="4" y1="12" x2="20" y2="12" stroke-width="1.9"/><line x1="8" y1="7" x2="16" y2="7" opacity=".45"/><line x1="8" y1="17" x2="16" y2="17" opacity=".45"/></svg></button>
          <button class="nt-tb nt-tb-labeled" id="tbGhMode" title="GitHub Markdown mode — write raw Markdown, preview it exactly like a github.com README"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14"/><path d="M6.5 9.5l2.5 2.5-2.5 2.5"/><path d="M15 9.5h3M15 12h3M15 14.5h3"/></svg><span>GitHub MD</span></button>
          <button class="nt-tb" id="tbMdAuto" title="Markdown auto-format is on — click to turn it off"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14.5V9.5l2.5 3 2.5-3v5"/><path d="M16.5 9.5v5M16.5 14.5l-2-2.2M16.5 14.5l2-2.2" transform="translate(0,.4)"/></svg></button>
          <button class="nt-tb" id="tbMarkdown" title="Insert Markdown (paste and convert)"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14.5V9.5l2.5 3 2.5-3v5"/><path d="M16.5 9.5v5M16.5 14.5l-2-2.2M16.5 14.5l2-2.2" transform="translate(0,.4)"/></svg></button>
          <input type="color" id="foreColorInput" class="nt-color" value="#202124">
          <input type="color" id="hiliteInput" class="nt-color" value="#fff475">
        </div>
        <div class="nt-canvas" id="ntCanvas">
          <div class="nt-empty" id="ntEmpty" style="display:none">
            <div class="nt-empty-mark" aria-hidden="true"></div>
            <div class="nt-empty-title">No document open</div>
            <div class="nt-empty-sub">Create a document to start writing. Everything autosaves on this device &mdash; with rich text, Markdown shortcuts and real math formulas.</div>
            <button class="nt-new" id="ntEmptyNew" style="margin:0 auto; width:150px">+ New doc</button>
          </div>
          <div class="nt-page" id="ntPage" style="display:none">
            <div id="ntDoc" class="nt-doc markdown-body" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Document body" data-placeholder="Start writing &mdash; Markdown shortcuts like '# ', '- ' and '**bold**' work as you type"></div>
          </div>
          <!-- GitHub Markdown mode: a real github.com-shaped writing surface.
               Write = a raw Markdown source editor; Preview = the source
               rendered with marked + GitHub's own stylesheet inside an
               ISOLATED FRAME, so the preview can be genuinely dark on dark
               chrome (and light on light chrome) without touching the rich
               editor's white paper anywhere else on the page. -->
          <div id="ntGhWrap" style="display:none">
            <div class="nt-gh-tabs">
              <button class="nt-gh-tab on" id="ntGhTabWrite" type="button">Write</button>
              <button class="nt-gh-tab" id="ntGhTabPreview" type="button">Preview</button>
              <span class="nt-gh-hint">GitHub-flavored Markdown &mdash; the Preview renders with GitHub&rsquo;s own stylesheet, README-style.</span>
            </div>
            <textarea id="ntGhSrc" spellcheck="false" placeholder="# Heading&#10;&#10;Write Markdown here &mdash; **bold**, *italic*, &#96;code&#96;, - lists, [ ] task lists, tables, &#96;&#96;&#96; fences, $math$&hellip;"></textarea>
            <iframe id="ntGhFrame" title="Markdown preview" style="display:none;width:100%;border:none;background:transparent"></iframe>
          </div>
        </div>
      </main>
    </div>

    <div id="ntFormulaPop" class="nt-pop" style="display:none">
      <div class="nt-pop-title">Edit formula</div>
      <textarea id="ntTex" spellcheck="false" placeholder="LaTeX, e.g. \\frac{a}{b} or \\sum_{i=1}^{n} i^2"></textarea>
      <div class="nt-pop-preview" id="ntTexPreview"></div>
      <div class="nt-pop-actions">
        <button class="secondary danger-text" id="ntTexRemove">Remove</button>
        <button class="secondary" id="ntTexCancel">Cancel</button>
        <button class="action" id="ntTexDone">Done</button>
      </div>
    </div>

    <div id="ntLinkPop" class="nt-pop" style="display:none; width:300px">
      <div class="nt-pop-title">Link</div>
      <div class="nt-linkrow">
        <input type="text" id="ntLinkUrl" placeholder="https://example.com" spellcheck="false">
        <button class="action" id="ntLinkApply">Apply</button>
      </div>
      <div class="nt-pop-actions">
        <button class="secondary danger-text" id="ntLinkRemove">Remove link</button>
      </div>
    </div>

    <div id="ntMdBackdrop" class="nt-md-backdrop">
      <div class="nt-md-card">
        <div class="nt-pop-title">Insert Markdown</div>
        <textarea id="ntMdText" spellcheck="false" placeholder="Paste or type Markdown here&hellip;"></textarea>
        <div class="nt-md-hint">GitHub-flavored Markdown, rendered the way github.com renders it: # headings, **bold**, *italic*, ~~strike~~, &#96;code&#96;, code fences, $inline$ and $$display$$ formulas, - / 1. lists, [ ] task lists, &gt; quotes, tables, images, --- rules and [text](url) links. This dialog converts on Insert even when Markdown auto-format is off.</div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="ntMdCancel">Cancel</button>
          <button class="action" id="ntMdInsert">Insert into document</button>
        </div>
      </div>
    </div>

    <div id="ntImagePop" class="nt-pop" style="display:none; width:300px">
      <div class="nt-pop-title">Insert image from URL</div>
      <div class="nt-linkrow">
        <input type="text" id="ntImgUrl" placeholder="https://example.com/pic.png" spellcheck="false">
        <button class="action" id="ntImgApply">Insert</button>
      </div>
    </div>

    <!-- the in-page right-click menu (Google-Docs style) — built fresh on
         every open from a model array; submenus render as nested cards -->
    <div id="ntCtx" class="nt-ctx" style="display:none"></div>
    <div id="ntCtxSub" class="nt-ctx" style="display:none"></div>
  `;

  const script = `
    var api = window.internalAPI;
    var docs = [];
    var currentId = null;
    var current = null;
    var searchQ = '';
    var saveTimer = null;
    var doc = document.getElementById('ntDoc');
    var titleEl = document.getElementById('ntTitle');
    var listEl = document.getElementById('ntList');
    var stateEl = document.getElementById('ntSaveState');
    var countEl = document.getElementById('ntCount');
    var emptyEl = document.getElementById('ntEmpty');
    var pageEl = document.getElementById('ntPage');
    var formulaPop = document.getElementById('ntFormulaPop');
    var texEl = document.getElementById('ntTex');
    var texPreview = document.getElementById('ntTexPreview');
    var editingFormula = null; // the .ntx span being edited; null while inserting a new one
    var linkPop = document.getElementById('ntLinkPop');
    var mdBackdrop = document.getElementById('ntMdBackdrop');
    var savedRange = null; // the document selection, kept alive across toolbar clicks

    function hasKatex() { return typeof katex !== 'undefined'; }

    // ---- KaTeX rendering ----
    function renderTexInto(el, tex, display) {
      if (hasKatex()) {
        try { katex.render(tex, el, { displayMode: !!display, throwOnError: false, strict: false }); return; }
        catch (e) { /* fall through to the plain-text fallback */ }
      }
      el.textContent = tex;
    }
    function formulaSpan(tex, display) {
      var s = document.createElement('span');
      s.className = 'ntx' + (display ? ' ntx-block' : '');
      s.setAttribute('contenteditable', 'false');
      s.setAttribute('data-tex', tex);
      renderTexInto(s, tex, display);
      return s;
    }
    // The saved HTML carries each formula's rendered output for fidelity;
    // re-rendering on open guarantees the current KaTeX always draws it.
    function renderAllFormulas(root) {
      (root || doc).querySelectorAll('.ntx').forEach(function (s) {
        renderTexInto(s, s.getAttribute('data-tex') || '', s.classList.contains('ntx-block'));
      });
    }

    // ---- sanitization (for stored content and everything pasted) ----
    function sanitizeNode(root) {
      root.querySelectorAll('script,style,iframe,object,embed,link,meta,form,base').forEach(function (n) { n.remove(); });
      root.querySelectorAll('*').forEach(function (n) {
        for (var i = n.attributes.length - 1; i >= 0; i--) {
          var a = n.attributes[i];
          var name = (a.name || '').toLowerCase();
          if (name.indexOf('on') === 0) { n.removeAttribute(a.name); continue; }
          if ((name === 'href' || name === 'src' || name === 'xlink:href') && /^\\s*javascript:/i.test(a.value)) n.removeAttribute(a.name);
        }
      });
    }
    function sanitizeHtml(html) {
      var d = new DOMParser().parseFromString(String(html == null ? '' : html), 'text/html');
      sanitizeNode(d.body);
      return d.body.innerHTML;
    }

    // ---- autosave ----
    function setSaveState(t) { stateEl.textContent = t || ''; }
    function flushSave() {
      if (!current) return Promise.resolve();
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      // GitHub Markdown mode edits the document's md source; the rich HTML
      // field rides along unchanged so neither mode ever clobbers the other.
      var payload = { id: currentId, title: titleEl.value, content: doc.innerHTML };
      if (ghActive()) payload.md = ghSrc.value;
      return api.saveNote(payload).then(function (res) {
        if (res && res.updatedAt) current.updatedAt = res.updatedAt;
        setSaveState('Saved');
      }).catch(function () { setSaveState('Could not save'); });
    }
    function scheduleSave() {
      if (!current) return;
      setSaveState('Saving\\u2026');
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveTimer = null; flushSave(); }, 700);
    }
    // Leaving the tab (switching away, minimizing) flushes the pending
    // autosave at once — the last keystrokes must never ride on a debounce
    // that outlives the page.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && current && saveTimer) flushSave();
    });

    // ---- word count ----
    function updateCount() {
      if (!current) { countEl.textContent = ''; return; }
      var text = ghActive() ? ghSrc.value : (doc.innerText || '').replace(/[\\u00a0\\u200b]/g, ' ');
      var words = text.split(/\\s+/).filter(function (w) { return w.length; }).length;
      countEl.textContent = words + (words === 1 ? ' word' : ' words');
    }

    // ---- document list ----
    function syncList() {
      return api.getNotes().then(function (list) {
        docs = list || [];
        renderList();
        // A document deleted in another window while open here: drop back
        // to the empty state instead of editing a ghost.
        if (currentId && !docs.some(function (d) { return d.id === currentId; })) {
          currentId = null; current = null;
          showEmpty();
        }
        // Opening the app with nothing open resumes the most recently
        // edited document.
        if (!currentId && docs.length) openDoc(docs[0].id);
        else if (!currentId) showEmpty();
      }).catch(function () { /* the list stays as-is */ });
    }
    function renderList() {
      var q = searchQ.toLowerCase();
      var rows = docs.filter(function (d) { return !q || String(d.title || '').toLowerCase().indexOf(q) !== -1; });
      listEl.innerHTML = '';
      if (!rows.length) {
        var empty = document.createElement('div');
        empty.style.cssText = 'font-size:11.5px;color:var(--text-dim);padding:10px 8px;text-align:center';
        empty.textContent = q ? ('No documents match "' + q + '"') : 'No documents yet';
        listEl.appendChild(empty);
        return;
      }
      rows.forEach(function (d) {
        var row = document.createElement('div');
        row.className = 'nt-docrow' + (d.id === currentId ? ' cur' : '');
        row.dataset.docId = d.id; // the right-click menu's delete targets this
        var t = document.createElement('div');
        t.className = 'nt-docrow-title';
        t.textContent = d.id === currentId ? (titleEl.value || 'Untitled document') : (d.title || 'Untitled document');
        var dt = document.createElement('div');
        dt.className = 'nt-docrow-date';
        dt.textContent = fmtDate(d.updatedAt);
        var del = document.createElement('button');
        del.className = 'nt-docrow-del';
        del.type = 'button';
        del.textContent = 'Delete';
        del.title = 'Delete this document';
        del.addEventListener('click', function (e) { e.stopPropagation(); deleteDoc(d.id); });
        row.appendChild(t); row.appendChild(dt); row.appendChild(del);
        row.addEventListener('click', function () { openDoc(d.id); });
        listEl.appendChild(row);
      });
    }
    function fmtDate(ts) {
      var d = Number(ts);
      if (!d) return '';
      var dt = new Date(d);
      var now = new Date();
      var sameDay = dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth() && dt.getDate() === now.getDate();
      return sameDay
        ? ('Edited ' + dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))
        : ('Edited ' + dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    }

    // ---- open / create / delete ----
    function showEmpty() {
      emptyEl.style.display = '';
      pageEl.style.display = 'none';
      ghWrap.style.display = 'none'; // never leave a stale GitHub surface on an empty editor
      document.getElementById('ntToolbar').classList.remove('nt-disabled');
      titleEl.value = '';
      countEl.textContent = '';
      setSaveState('');
    }
    function showEditor() {
      emptyEl.style.display = 'none';
      pageEl.style.display = '';
    }
    function openDoc(id) {
      if (currentId === id) return;
      var p = saveTimer ? flushSave() : Promise.resolve();
      p.then(function () { return api.getNote(id); }).then(function (d) {
        if (!d) { showToast('That document no longer exists'); syncList(); return; }
        currentId = d.id;
        current = d;
        savedRange = null;
        titleEl.value = d.title || '';
        doc.innerHTML = sanitizeHtml(d.content || '');
        normalizeChecklists();
        normalizeCodeBlocks();
        renderAllFormulas(doc);
        setSaveState('Saved');
        showEditor();
        applyGhState(); // a document last edited in GitHub Markdown mode opens there again
        updateCount();
        renderList();
      }).catch(function () { showToast('Could not open the document'); });
    }
    function createDoc() {
      api.saveNote({ title: '', content: '' }).then(function (res) {
        if (!res || !res.id) return;
        syncList();
        openDoc(res.id);
        setTimeout(function () { titleEl.focus(); }, 60);
      }).catch(function () { showToast('Could not create the document'); });
    }
    function deleteDoc(id) {
      var d = docs.find(function (x) { return x.id === id; });
      var name = d ? (d.title || 'Untitled document') : 'this document';
      if (!window.confirm('Delete "' + name + '"? This cannot be undone.')) return;
      api.deleteNote(id).then(function () {
        if (id === currentId) { currentId = null; current = null; showEmpty(); }
        showToast('Document deleted');
        syncList();
      }).catch(function () { showToast('Could not delete the document'); });
    }

    // ---- checklists ----
    function normalizeChecklists() {
      // marked's GFM task lists arrive as <li><input type="checkbox" disabled>…
      // inside plain <ul> elements — convert them to the editor's own inert
      // checkbox spans (which the click-toggle below already understands) so
      // GitHub task lists are tickable here like any other checklist.
      doc.querySelectorAll('li > input[type="checkbox"]').forEach(function (inp) {
        var li = inp.parentElement;
        var checked = inp.hasAttribute('checked');
        var box = document.createElement('span');
        box.className = 'nt-check-box' + (checked ? ' checked' : '');
        box.setAttribute('contenteditable', 'false');
        li.insertBefore(box, li.firstChild);
        li.classList.toggle('nt-checked', checked);
        inp.remove();
        var ul = li.parentElement;
        if (ul && (ul.tagName || '').toLowerCase() === 'ul') {
          ul.classList.add('nt-check');
          // Mark the list as converted-from-GFM: a mixed GitHub list can
          // hold plain items between task items, and those must stay plain
          // (GitHub renders no box for them) — the fill pass below is for
          // the editor's own typed checklists only.
          ul.setAttribute('data-gh', '1');
        }
      });
      doc.querySelectorAll('ul.nt-check li').forEach(function (li) {
        var ul = li.parentElement;
        if (ul && ul.getAttribute && ul.getAttribute('data-gh') === '1') return;
        if (!li.querySelector('.nt-check-box')) {
          var box = document.createElement('span');
          box.className = 'nt-check-box';
          box.setAttribute('contenteditable', 'false');
          li.insertBefore(box, li.firstChild);
        }
        li.classList.toggle('nt-checked', !!li.querySelector('.nt-check-box.checked'));
      });
    }
    doc.addEventListener('click', function (e) {
      var box = e.target.closest ? e.target.closest('.nt-check-box') : null;
      if (!box) return;
      box.classList.toggle('checked');
      var li = box.closest('li');
      if (li) li.classList.toggle('nt-checked', box.classList.contains('checked'));
      scheduleSave();
    });

    // ---- selection helpers ----
    doc.addEventListener('blur', function () {
      var s = window.getSelection();
      savedRange = (s && s.rangeCount) ? s.getRangeAt(0).cloneRange() : null;
    });
    function focusDoc() {
      if (emptyEl.style.display !== 'none') return; // no document open
      doc.focus();
      if (savedRange) {
        try {
          var s = window.getSelection();
          s.removeAllRanges();
          s.addRange(savedRange);
        } catch (e) { /* the stored range may reference removed nodes */ }
      }
    }
    function blockOfSelection() {
      var s = window.getSelection();
      if (!s.rangeCount) return null;
      var n = s.anchorNode;
      if (!n || !doc.contains(n)) return null;
      var el = (n.nodeType === 3) ? n.parentElement : n;
      while (el && el !== doc) {
        var tag = (el.tagName || '').toLowerCase();
        if (tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'li' || tag === 'blockquote' || tag === 'div') return el;
        el = el.parentElement;
      }
      return doc;
    }
    function blockTextToCaret() {
      var s = window.getSelection();
      if (!s.rangeCount || !s.isCollapsed) return null;
      var block = blockOfSelection();
      if (!block) return null;
      try {
        var r = document.createRange();
        r.setStart(block, 0);
        r.setEnd(s.anchorNode, s.anchorOffset);
        return r.toString();
      } catch (e) { return null; }
    }
    function deleteToBlockStart() {
      var s = window.getSelection();
      var block = blockOfSelection();
      if (!block || !s.rangeCount) return;
      try {
        var r = document.createRange();
        r.setStart(block, 0);
        r.setEnd(s.anchorNode, s.anchorOffset);
        r.deleteContents();
      } catch (e) { /* nothing to delete */ }
    }
    function caretInfo() {
      var s = window.getSelection();
      if (!s.rangeCount || !s.isCollapsed) return null;
      var node = s.anchorNode;
      if (!node || node.nodeType !== 3 || !doc.contains(node)) return null;
      return { node: node, offset: s.anchorOffset };
    }
    // Replaces the last tailLen characters before the caret with the given
    // node and follows it with a non-breaking space (the space key that
    // triggered the conversion). Returns the caret after the space.
    function swapTailWithNode(info, tailLen, node) {
      try {
        var r = document.createRange();
        r.setStart(info.node, Math.max(0, info.offset - tailLen));
        r.setEnd(info.node, info.offset);
        r.deleteContents();
        r.insertNode(node);
        var after = document.createTextNode('\\u00a0');
        if (node.parentNode) node.parentNode.insertBefore(after, node.nextSibling);
        var s = window.getSelection();
        var r2 = document.createRange();
        r2.setStart(after, 1);
        r2.collapse(true);
        s.removeAllRanges();
        s.addRange(r2);
      } catch (e) { /* a failed conversion must never eat the keystroke */ }
      scheduleSave();
      updateCount();
    }
    function wrapSpan(text, tag) {
      var el = document.createElement(tag);
      el.textContent = text;
      return el;
    }
    function insertNodeAtCaret(node, blockFollow) {
      var s = window.getSelection();
      if (s && s.rangeCount) {
        var r = s.getRangeAt(0);
        r.deleteContents();
        r.insertNode(node);
      } else {
        doc.appendChild(node);
      }
      if (blockFollow) {
        var p = document.createElement('p');
        p.innerHTML = '<br>';
        if (node.parentNode) node.parentNode.insertBefore(p, node.nextSibling);
        try {
          var r2 = document.createRange();
          r2.setStart(p, 0);
          r2.collapse(true);
          s.removeAllRanges();
          s.addRange(r2);
        } catch (e) { /* caret placement is cosmetic */ }
      }
    }

    // ---- Markdown as you type ----
    function tryInlineMarkdown() {
      if (!markdownAuto()) return false; // auto-format off: keep every symbol literal
      var info = caretInfo();
      if (!info) return false;
      var before = info.node.textContent.slice(0, info.offset);
      var m;
      if ((m = /\\$\\$([^$]+?)\\$\\$$/.exec(before))) {
        if (!m[1].trim()) return false;
        swapTailWithNode(info, m[0].length, formulaSpan(m[1], true)); return true;
      }
      // Inline $..$ is picky: no space hugging the delimiters and the segment
      // must look like math (see inlineMd's mathyTex) — "cost $5 to $10 today"
      // must never eat itself into a broken formula.
      if ((m = /\\$([^$\\n]+?)\\$$/.exec(before))) {
        if (!mathyTex(m[1])) return false;
        swapTailWithNode(info, m[0].length, formulaSpan(m[1], false)); return true;
      }
      if ((m = /\\*\\*\\*([^*\\n]+?)\\*\\*\\*$/.exec(before))) { swapTailWithNode(info, m[0].length, wrapBoldItalic(m[1])); return true; }
      if ((m = /\\*\\*([^*\\n]+?)\\*\\*$/.exec(before))) { swapTailWithNode(info, m[0].length, wrapSpan(m[1], 'b')); return true; }
      if ((m = /(?<!\\*)\\*([^*\\n]+?)\\*(?!\\*)$/.exec(before))) { swapTailWithNode(info, m[0].length, wrapSpan(m[1], 'i')); return true; }
      if ((m = /~~([^~\\n]+?)~~$/.exec(before))) { swapTailWithNode(info, m[0].length, wrapSpan(m[1], 's')); return true; }
      if ((m = /\\x60([^\\x60\\n]+?)\\x60$/.exec(before))) { swapTailWithNode(info, m[0].length, wrapSpan(m[1], 'code')); return true; }
      return false;
    }
    function wrapBoldItalic(text) {
      var b = document.createElement('b');
      var i = document.createElement('i');
      i.textContent = text;
      b.appendChild(i);
      return b;
    }
    function makeChecklistOfCurrent(checked) {
      var block = blockOfSelection();
      var li = block && block.closest ? block.closest('li') : null;
      var ul = li ? li.parentElement : null;
      if (ul && ul.tagName === 'UL') {
        ul.classList.add('nt-check');
        if (li && !li.querySelector('.nt-check-box')) {
          var box = document.createElement('span');
          box.className = 'nt-check-box' + (checked ? ' checked' : '');
          box.setAttribute('contenteditable', 'false');
          li.insertBefore(box, li.firstChild);
          if (checked) li.classList.add('nt-checked');
        }
      }
      scheduleSave();
      refreshToolbarState();
    }

    // ---- toolbar ----
    try { document.execCommand('styleWithCSS', false, true); } catch (e) { /* cosmetic */ }
    document.getElementById('ntToolbar').addEventListener('mousedown', function (e) {
      // Keep the document selection alive across toolbar clicks — otherwise
      // every button would first have to restore what the user selected.
      if (e.target.closest && e.target.closest('select')) return;
      e.preventDefault();
    });
    function fmtBlock(tag) {
      var before = '';
      try { before = String(document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) {}
      document.execCommand('formatBlock', false, tag);
      var after = '';
      try { after = String(document.queryCommandValue('formatBlock') || '').toLowerCase(); } catch (e) {}
      if (after === before) {
        try { document.execCommand('formatBlock', false, '<' + tag.toLowerCase() + '>'); } catch (e) {}
      }
      scheduleSave();
      refreshToolbarState();
    }
    function syncStyleSelect() {
      var v = '';
      try { v = String(document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, ''); } catch (e) {}
      document.getElementById('selStyle').value = ({ h1: 'H1', h2: 'H2', h3: 'H3', blockquote: 'BLOCKQUOTE', p: 'P', div: 'P' }[v] || 'P');
    }
    function refreshToolbarState() {
      var tracked = ['bold', 'italic', 'underline', 'strikeThrough', 'superscript', 'subscript', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'];
      document.querySelectorAll('.nt-tb[data-cmd]').forEach(function (btn) {
        var c = btn.getAttribute('data-cmd');
        var on = false;
        if (tracked.indexOf(c) !== -1) { try { on = document.queryCommandState(c); } catch (e) { on = false; } }
        btn.classList.toggle('on', !!on);
      });
      syncStyleSelect();
    }
    document.addEventListener('selectionchange', refreshToolbarState);
    document.querySelectorAll('.nt-tb[data-cmd]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (emptyEl.style.display !== 'none') { showToast('Create a document first'); return; }
        focusDoc();
        document.execCommand(btn.getAttribute('data-cmd'), false, null);
        scheduleSave();
        setTimeout(refreshToolbarState, 0);
      });
    });
    document.getElementById('tbUndo').addEventListener('click', function () {
      if (emptyEl.style.display !== 'none') return;
      focusDoc(); document.execCommand('undo', false, null); scheduleSave();
    });
    document.getElementById('tbRedo').addEventListener('click', function () {
      if (emptyEl.style.display !== 'none') return;
      focusDoc(); document.execCommand('redo', false, null); scheduleSave();
    });
    document.getElementById('selStyle').addEventListener('change', function () {
      if (emptyEl.style.display !== 'none') return;
      focusDoc(); fmtBlock(this.value);
    });
    document.getElementById('selFont').addEventListener('change', function () {
      if (!this.value || emptyEl.style.display !== 'none') { this.value = ''; return; }
      focusDoc();
      document.execCommand('fontName', false, this.value);
      this.value = '';
      scheduleSave();
    });
    document.getElementById('selSize').addEventListener('change', function () {
      if (!this.value || emptyEl.style.display !== 'none') { this.value = ''; return; }
      focusDoc();
      applyFontSize(Number(this.value));
      this.value = '';
      scheduleSave();
    });
    // execCommand('fontSize') only speaks sizes 1-7; with styleWithCSS on,
    // Chromium emits 'xxx-large' spans, which are rewritten to real pixels.
    function applyFontSize(px) {
      document.execCommand('fontSize', false, '7');
      doc.querySelectorAll('span[style]').forEach(function (s) {
        if ((s.getAttribute('style') || '').indexOf('xxx-large') !== -1) s.style.fontSize = px + 'px';
      });
      doc.querySelectorAll('font[size="7"]').forEach(function (f) {
        var s = document.createElement('span');
        s.style.fontSize = px + 'px';
        while (f.firstChild) s.appendChild(f.firstChild);
        if (f.parentNode) f.parentNode.replaceChild(s, f);
      });
    }
    document.getElementById('tbForeColor').addEventListener('click', function () { document.getElementById('foreColorInput').click(); });
    document.getElementById('foreColorInput').addEventListener('input', function () {
      focusDoc(); document.execCommand('foreColor', false, this.value); scheduleSave();
    });
    document.getElementById('tbHilite').addEventListener('click', function () { document.getElementById('hiliteInput').click(); });
    document.getElementById('hiliteInput').addEventListener('input', function () {
      focusDoc(); document.execCommand('hiliteColor', false, this.value); scheduleSave();
    });
    document.getElementById('tbChecklist').addEventListener('click', function () {
      if (emptyEl.style.display !== 'none') { showToast('Create a document first'); return; }
      focusDoc();
      var wasList = false;
      try { wasList = document.queryCommandState('insertUnorderedList'); } catch (e) {}
      document.execCommand('insertUnorderedList', false, null);
      if (!wasList) makeChecklistOfCurrent(false);
      scheduleSave();
      setTimeout(refreshToolbarState, 0);
    });

    // ---- formula popover ----
    function updateTexPreview() {
      texPreview.innerHTML = '';
      var tex = texEl.value.trim();
      if (!tex) return;
      if (hasKatex()) {
        try { texPreview.innerHTML = katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false }); return; }
        catch (e) { texPreview.textContent = tex; return; }
      }
      texPreview.textContent = tex;
    }
    function openFormulaPopover(existing) {
      editingFormula = existing || null;
      texEl.value = existing ? (existing.getAttribute('data-tex') || '') : '';
      updateTexPreview();
      formulaPop.style.display = 'block';
      var top = 96, left = (window.innerWidth - 330) / 2;
      if (existing) {
        var r = existing.getBoundingClientRect();
        top = r.bottom + 8;
        left = r.left;
      }
      formulaPop.style.top = Math.max(8, Math.min(top, window.innerHeight - 280)) + 'px';
      formulaPop.style.left = Math.max(8, Math.min(left, window.innerWidth - 346)) + 'px';
      if (editingFormula) editingFormula.classList.add('ntx-editing');
      texEl.focus();
    }
    function closeFormulaPopover() {
      if (editingFormula) editingFormula.classList.remove('ntx-editing');
      editingFormula = null;
      formulaPop.style.display = 'none';
    }
    texEl.addEventListener('input', updateTexPreview);
    texEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.getElementById('ntTexDone').click(); }
      if (e.key === 'Escape') { e.preventDefault(); closeFormulaPopover(); }
    });
    document.getElementById('ntTexDone').addEventListener('click', function () {
      var tex = texEl.value.trim();
      if (!tex) { closeFormulaPopover(); return; }
      if (editingFormula) {
        editingFormula.setAttribute('data-tex', tex);
        renderTexInto(editingFormula, tex, editingFormula.classList.contains('ntx-block'));
        scheduleSave();
      } else {
        focusDoc();
        insertNodeAtCaret(formulaSpan(tex, true), true);
        scheduleSave();
        updateCount();
      }
      closeFormulaPopover();
    });
    document.getElementById('ntTexCancel').addEventListener('click', closeFormulaPopover);
    document.getElementById('ntTexRemove').addEventListener('click', function () {
      if (editingFormula && editingFormula.parentNode) editingFormula.remove();
      closeFormulaPopover();
      scheduleSave();
    });
    document.getElementById('tbFormula').addEventListener('click', function () {
      if (emptyEl.style.display !== 'none') { showToast('Create a document first'); return; }
      focusDoc();
      openFormulaPopover(null);
    });
    doc.addEventListener('dblclick', function (e) {
      var f = e.target.closest ? e.target.closest('.ntx') : null;
      if (f) { e.preventDefault(); openFormulaPopover(f); }
    });
    document.addEventListener('mousedown', function (e) {
      if (formulaPop.style.display !== 'block') return;
      if (formulaPop.contains(e.target) || (e.target.closest && e.target.closest('#tbFormula'))) return;
      closeFormulaPopover();
    });

    // ---- link popover ----
    function openLinkPopover() {
      if (emptyEl.style.display !== 'none') { showToast('Create a document first'); return; }
      var sel = window.getSelection();
      if (!sel || sel.isCollapsed) { showToast('Select the text to link first'); return; }
      focusDoc();
      linkPop.style.display = 'block';
      var top = 96;
      if (savedRange && savedRange.getBoundingClientRect) {
        var r = savedRange.getBoundingClientRect();
        if (r && (r.top || r.bottom)) top = r.bottom + 8;
      }
      linkPop.style.top = Math.max(8, Math.min(top, window.innerHeight - 130)) + 'px';
      linkPop.style.left = Math.max(8, Math.min((window.innerWidth - 300) / 2, window.innerWidth - 308)) + 'px';
      var urlEl = document.getElementById('ntLinkUrl');
      urlEl.value = '';
      urlEl.focus();
    }
    document.getElementById('tbLink').addEventListener('click', openLinkPopover);
    document.getElementById('ntLinkApply').addEventListener('click', function () {
      var url = document.getElementById('ntLinkUrl').value.trim();
      linkPop.style.display = 'none';
      if (!url) return;
      if (!/^https?:\\/\\//i.test(url)) url = 'https://' + url;
      focusDoc();
      document.execCommand('createLink', false, url);
      scheduleSave();
    });
    document.getElementById('ntLinkRemove').addEventListener('click', function () {
      linkPop.style.display = 'none';
      focusDoc();
      document.execCommand('unlink', false, null);
      scheduleSave();
    });
    document.getElementById('ntLinkUrl').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('ntLinkApply').click(); }
      if (e.key === 'Escape') linkPop.style.display = 'none';
    });
    document.addEventListener('mousedown', function (e) {
      if (linkPop.style.display !== 'block') return;
      if (linkPop.contains(e.target) || (e.target.closest && e.target.closest('#tbLink'))) return;
      linkPop.style.display = 'none';
    });

    // ---- Markdown ----
    // A per-app switch (the M↓ toolbar button): when ON, plain-text pastes
    // that clearly ARE markdown convert and the typing shortcuts run; when
    // OFF nothing converts implicitly and only the explicit paths (this
    // dialog, the right-click "Render Markdown") do. The switch exists so
    // the editor never surprises a user who wants their asterisks and
    // dollar signs kept literally.
    var mdAuto = null;
    function markdownAuto() {
      if (mdAuto === null) {
        try { mdAuto = localStorage.getItem('ntMdAuto') !== 'off'; }
        catch (e) { mdAuto = true; }
      }
      return mdAuto;
    }
    function setMarkdownAuto(on) {
      mdAuto = !!on;
      try { localStorage.setItem('ntMdAuto', mdAuto ? 'on' : 'off'); } catch (e) { /* session-only then */ }
      var b = document.getElementById('tbMdAuto');
      b.classList.toggle('on', mdAuto);
      b.title = mdAuto ? 'Markdown auto-format is on — click to turn it off'
                       : 'Markdown auto-format is off — click to turn it on';
      showToast(mdAuto ? 'Markdown auto-format on' : 'Markdown auto-format off — nothing converts unless you ask');
    }

    // ---- GitHub-style markdown rendering ----
    // The document element carries the "markdown-body" class and GitHub's
    // own stylesheet (GitHub's, injected by the vendor bundle), so every
    // rendered block — headings, code fences, GFM tables, task lists,
    // blockquotes, links — looks exactly the way it does on github.com,
    // while the Docs-style toolbar formatting still wins via inline styles
    // wherever the user applies it. Parsing is marked (the GFM parser), with
    // a custom inline-math extension so $…$ / $$…$$ become the same inert
    // formula spans the rest of the editor already renders with KaTeX; the
    // hand-written block parser below stays as the fallback for a failed
    // vendor load, so the editor can never lose the markdown path.
    function markedParse(md) {
      if (!(window.marked && typeof window.marked.parse === 'function')) return null;
      try {
        var html = window.marked.parse(String(md == null ? '' : md), { gfm: true, async: false });
        return typeof html === 'string' ? html : null;
      } catch (e) {
        return null;
      }
    }
    // The math extension registers ONCE (re-registering the same name just
    // replaces, but one boot-time call keeps the parser identical for every
    // document and every conversion path).
    (function () {
      if (!(window.marked && typeof window.marked.use === 'function')) return;
      try {
        window.marked.use({
          gfm: true,
          extensions: [{
            name: 'inlineMath',
            level: 'inline',
            start: function (src) { var i = src.indexOf('$'); return i === -1 ? undefined : i; },
            tokenizer: function (src) {
              var m = /^\\$\\$([^$]+?)\\$\\$/.exec(src);
              if (m) return { type: 'inlineMath', raw: m[0], tex: m[1], display: true };
              m = /^\\$([^$\\n]+?)\\$/.exec(src);
              if (m && mathyTex(m[1])) return { type: 'inlineMath', raw: m[0], tex: m[1], display: false };
              return undefined;
            },
            renderer: function (token) { return texSpan(token.tex, token.display, true); }
          }]
        });
      } catch (e) { /* extension is optional; the parser still works without it */ }
    })();
    // Inline pass. Formulas convert first so $..$ segments survive the other
    // replacements. The inline $..$ rule is deliberately picky: the segment
    // must touch both delimiters (no space right after $ or right before $)
    // AND contain at least one math-y character — prose like "cost $5 to $10
    // today" must never turn into a broken formula.
    function mathyTex(tex) {
      if (!tex || /^\\s/.test(tex) || /\\s$/.test(tex)) return false;
      return /[\\^_{}\\\\]|[-+*/=<>|]|\\d/.test(tex);
    }
    function texSpan(tex, display, raw) {
      // raw: the caller passes UNescaped TeX (the marked extension sees the
      // source before any escaping) — escape here so the attribute can
      // never break. The inlineMd path passes pre-escaped text and keeps
      // raw off.
      var val = raw ? escapeHtml(tex) : tex;
      return '<span class="ntx' + (display ? ' ntx-block' : '') + '" contenteditable="false" data-tex="' + val + '"></span>';
    }
    function inlineMd(s) {
      var out = escapeHtml(s);
      out = out.replace(/\\$\\$([^$]+?)\\$\\$/g, function (all, tex) { return tex.trim() ? texSpan(tex, true) : all; });
      out = out.replace(/\\$([^$\\n]+?)\\$/g, function (all, tex) { return mathyTex(tex) ? texSpan(tex, false) : all; });
      out = out.replace(/\\*\\*\\*([^*\\n]+?)\\*\\*\\*/g, '<b><i>$1</i></b>');
      out = out.replace(/\\*\\*([^*\\n]+?)\\*\\*/g, '<b>$1</b>');
      out = out.replace(/(?<!\\*)\\*([^*\\n]+?)\\*(?!\\*)/g, '<i>$1</i>');
      out = out.replace(/~~([^~\\n]+?)~~/g, '<s>$1</s>');
      out = out.replace(/\\x60([^\\x60\\n]+?)\\x60/g, '<code>$1</code>');
      out = out.replace(/!\\[([^\\]\\n]*)\\]\\((https?:[^)\\s]+|data:image\\/[^)\\s]+?)\\)/g, '<img src="$2" alt="$1">');
      out = out.replace(/\\[([^\\]\\n]+)\\]\\((https?:[^)\\s]+)\\)/g, '<a href="$2">$1</a>');
      return out;
    }
    function isTableSep(t) {
      if (!t || t.indexOf('|') === -1) return false;
      return /^\\|?\\s*:?-{1,}:?\\s*(\\|\\s*:?-{1,}:?\\s*)*\\|?$/.test(t);
    }
    function splitRow(t) {
      return t.trim().replace(/^\\|/, '').replace(/\\|$/, '').split('|').map(function (c) { return c.trim(); });
    }
    // Block pass: GitHub-flavored markdown through marked (headings 1–6,
    // fenced code with the language kept, GFM tables with alignment, task
    // lists, autolinks, images, nested lists and blockquotes — styled by
    // GitHub's own stylesheet on the .markdown-body document). Raw HTML in
    // the source passes through marked, so the result is SANITIZED here
    // (scripts, handlers and javascript: URLs stripped) before any of it
    // reaches the editor. If the vendor bundle did not load, the same input
    // still renders through the built-in block parser below — the markdown
    // path can never be lost.
    function markdownToHtml(md) {
      var gh = markedParse(md);
      if (gh !== null) return sanitizeHtml(gh);
      var lines = String(md == null ? '' : md).replace(/\\r\\n?/g, '\\n').split('\\n');
      var out = [];
      var listOpen = null; // 'ul' | 'ol' | 'check'
      var inCode = false, codeBuf = [];
      var quoteBuf = null;
      var para = [];
      function closeList() {
        if (!listOpen) return;
        out.push('</' + (listOpen === 'check' ? 'ul' : listOpen) + '>');
        listOpen = null;
      }
      function closeQuote() {
        if (quoteBuf === null) return;
        out.push('<blockquote>' + quoteBuf.map(inlineMd).join('<br>') + '</blockquote>');
        quoteBuf = null;
      }
      function flushPara() {
        if (!para.length) return;
        out.push('<p>' + para.map(inlineMd).join(' ') + '</p>');
        para = [];
      }
      function closeAll() { flushPara(); closeQuote(); closeList(); }
      var idx = 0;
      while (idx < lines.length) {
        var raw = lines[idx];
        var t = raw.trim();
        var fence = /^(\\x60{3,}|~{3,})\\s*(\\S*)\\s*$/.exec(t);
        if (fence) {
          closeAll();
          if (!inCode) { inCode = true; codeBuf = []; }
          else { out.push('<pre><code>' + escapeHtml(codeBuf.join('\\n')) + '</code></pre>'); inCode = false; }
          idx++;
          continue;
        }
        if (inCode) { codeBuf.push(raw); idx++; continue; }
        if (!t) { closeAll(); idx++; continue; }
        var m;
        // GFM table: header row here, the ---|--- separator directly below.
        if (idx + 1 < lines.length && t.indexOf('|') !== -1 && isTableSep(lines[idx + 1].trim())) {
          closeAll();
          var head = splitRow(t);
          var aligns = splitRow(lines[idx + 1]).map(function (c) {
            var l = c.charAt(0) === ':', r = c.charAt(c.length - 1) === ':';
            return l && r ? ' style="text-align:center"' : (r ? ' style="text-align:right"' : (l ? ' style="text-align:left"' : ''));
          });
          var th = '';
          for (var c = 0; c < head.length; c++) th += '<th' + (aligns[c] || '') + '>' + inlineMd(head[c]) + '</th>';
          out.push('<table><thead><tr>' + th + '</tr></thead><tbody>');
          idx += 2;
          while (idx < lines.length && lines[idx].trim() && lines[idx].indexOf('|') !== -1) {
            var cells = splitRow(lines[idx]);
            var tr = '';
            for (var c2 = 0; c2 < head.length; c2++) tr += '<td>' + inlineMd(cells[c2] || '') + '</td>';
            out.push('<tr>' + tr + '</tr>');
            idx++;
          }
          out.push('</tbody></table>');
          continue;
        }
        if ((m = /^(#{1,6})\\s+(.*)$/.exec(t))) {
          closeAll();
          out.push('<h' + m[1].length + '>' + inlineMd(m[2]) + '</h' + m[1].length + '>');
          idx++;
          continue;
        }
        if (/^(-{3,}|\\*{3,}|_{3,})$/.test(t)) { closeAll(); out.push('<hr>'); idx++; continue; }
        if ((m = /^>\\s?(.*)$/.exec(t))) {
          flushPara(); closeList();
          if (quoteBuf === null) quoteBuf = [];
          if (m[1]) quoteBuf.push(m[1]);
          idx++;
          continue;
        }
        var want = null, itemHtml = null, isCheck = false, checkState = false;
        if ((m = /^[-*+]\\s+\\[( |x|X)\\]\\s+(.*)$/.exec(t))) { want = 'check'; isCheck = true; checkState = (m[1].toLowerCase() === 'x'); itemHtml = m[2]; }
        else if ((m = /^[-*+]\\s+(.*)$/.exec(t))) { want = 'ul'; itemHtml = m[1]; }
        else if ((m = /^\\d+[.)]\\s+(.*)$/.exec(t))) { want = 'ol'; itemHtml = m[1]; }
        if (want) {
          flushPara(); closeQuote();
          if (listOpen !== want) { closeList(); out.push(want === 'check' ? '<ul class="nt-check">' : '<' + want + '>'); listOpen = want; }
          var boxHtml = isCheck ? ('<span class="nt-check-box' + (checkState ? ' checked' : '') + '" contenteditable="false"></span>') : '';
          out.push('<li>' + boxHtml + inlineMd(itemHtml) + '</li>');
          idx++;
          continue;
        }
        closeQuote(); closeList();
        para.push(t);
        idx++;
      }
      if (inCode) out.push('<pre><code>' + escapeHtml(codeBuf.join('\\n')) + '</code></pre>');
      closeAll();
      return out.join('');
    }
    // Conservative paste detection — the goal is to render REAL markdown (a
    // README, a note copied from an editor) and never mangle ordinary prose.
    // A lone list or a single **phrase** stays literal; the signals must add
    // up before anything converts.
    function looksLikeMarkdown(text) {
      var ls = String(text == null ? '' : text).replace(/\\r\\n?/g, '\\n').split('\\n');
      var nonEmpty = 0, headings = 0, listLines = 0, quotes = 0, links = 0, marks = 0, fences = 0, tables = 0, checks = 0;
      for (var i = 0; i < ls.length; i++) {
        var t = ls[i].trim();
        if (!t) continue;
        nonEmpty++;
        if (/^(\\x60{3,}|~{3,})/.test(t)) { fences++; continue; }
        if (/^#{1,6}\\s+\\S/.test(t)) { headings++; continue; }
        if (i + 1 < ls.length && t.indexOf('|') !== -1 && isTableSep(ls[i + 1].trim())) { tables++; continue; }
        if (/^\\s*[-*+]\\s+\\[[ xX]\\]\\s+\\S/.test(ls[i])) { checks++; continue; }
        if (/^>\\s?\\S/.test(t)) { quotes++; continue; }
        if (/^\\s*([-*+]|\\d+[.)])\\s+\\S/.test(ls[i])) { listLines++; continue; }
        if (/\\[[^\\]\\n]+\\]\\([^)\\s]+\\)/.test(t)) { links++; continue; }
        if (/\\*\\*[^*\\n]+\\*\\*/.test(t) || /\\x60[^\\x60\\n]+\\x60/.test(t) || /~~[^~\\n]+~~/.test(t)) { marks++; continue; }
      }
      if (fences || tables || checks) return true; // unambiguous on their own
      // A display formula is never prose — $$…$$ always converts (the picky
      // inline $…$ rule below still guards money like "$5 to $10").
      var displayMath = false;
      for (var d = 0; d < ls.length; d++) {
        if (/\\$\\$[^$]+\\$\\$/.test(ls[d])) { displayMath = true; break; }
      }
      if (displayMath) return true;
      if (headings >= 2) return true;
      if (headings >= 1 && (listLines + quotes + links + marks) >= 1) return true;
      if (links >= 2) return true;
      var sig = headings + listLines + quotes + links + marks;
      return sig >= 4 && nonEmpty > 0 && sig / nonEmpty >= 0.5 && (headings + quotes) >= 1;
    }
    // True when an HTML clipboard flavor carries real formatted content —
    // any block/inline formatting tag beyond a bare code shell. Copying raw
    // markdown out of a plain-text viewer or a "Raw" view produces an HTML
    // flavor that is just one <pre>; that shell is ignored so the markdown
    // path can take over.
    function richHtmlMeans(html) {
      try {
        var d = new DOMParser().parseFromString(String(html || ''), 'text/html');
        var rich = d.body.querySelectorAll('p,h1,h2,h3,h4,h5,h6,div,table,ul,ol,li,b,strong,i,em,u,s,blockquote,a,img,hr,section,article,span[style],font').length;
        var code = d.body.querySelectorAll('pre, code').length;
        return rich > code;
      } catch (e) { return true; }
    }
    // Render Markdown of a given text into the current document (used by the
    // insert modal and the right-click "Render Markdown").
    function insertMarkdownHtml(md) {
      document.execCommand('insertHTML', false, markdownToHtml(md));
      normalizeChecklists();
      normalizeCodeBlocks();
      renderAllFormulas(doc);
      scheduleSave();
      updateCount();
    }
    // ---- Markdown insert modal ----
    document.getElementById('tbMarkdown').addEventListener('click', function () {
      if (emptyEl.style.display !== 'none') { showToast('Create a document first'); return; }
      mdBackdrop.style.display = 'flex';
      var ta = document.getElementById('ntMdText');
      ta.value = '';
      ta.focus();
    });
    document.getElementById('ntMdCancel').addEventListener('click', function () { mdBackdrop.style.display = 'none'; });
    mdBackdrop.addEventListener('mousedown', function (e) { if (e.target === mdBackdrop) mdBackdrop.style.display = 'none'; });
    document.getElementById('ntMdText').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') mdBackdrop.style.display = 'none';
    });
    document.getElementById('ntMdInsert').addEventListener('click', function () {
      var md = document.getElementById('ntMdText').value;
      mdBackdrop.style.display = 'none';
      if (!md.trim()) return;
      focusDoc();
      insertMarkdownHtml(md);
    });
    // The auto-format toggle: on by default, remembered per app.
    document.getElementById('tbMdAuto').addEventListener('click', function () {
      setMarkdownAuto(!markdownAuto());
    });

    // ---- editing events ----
    doc.addEventListener('input', function () { scheduleSave(); updateCount(); });
    // One pipeline for EVERY paste (the real paste event and the
    // right-click menu's Paste, which reads the clipboard over IPC because
    // the editor command silently fails once the menu has taken focus):
    // rich HTML is sanitized, detected markdown renders, plain text stays
    // literal. plainWanted = Ctrl/Cmd+Shift+V or the "Paste as plain text"
    // item — everything lands literal.
    function pasteFlavors(html, text, plainWanted) {
      var outHtml = null;
      if (html && !plainWanted && richHtmlMeans(html)) {
        // Real formatted content (web page, document) — keep it, sanitized.
        outHtml = sanitizeHtml(html);
      } else if (!plainWanted && markdownAuto() && text && looksLikeMarkdown(text)) {
        // The clipboard is markdown (a README pasted as plain text, a note
        // copied from a code editor, a "Raw" copy) — render it.
        outHtml = markdownToHtml(text);
      } else if (html && !plainWanted && text === '') {
        outHtml = sanitizeHtml(html);
      } else if (text || html) {
        // Ordinary text stays ordinary: literal characters, paragraph breaks
        // at blank lines. Shift+paste always lands here.
        var src = text || html.replace(/<[^>]+>/g, ' ');
        var parts = String(src).split(/\\n{2,}/);
        outHtml = parts.map(function (p) {
          return '<p>' + escapeHtml(p).replace(/\\n/g, '<br>') + '</p>';
        }).join('');
      }
      if (outHtml !== null && outHtml !== '') document.execCommand('insertHTML', false, outHtml);
      normalizeChecklists();
      normalizeCodeBlocks();
      renderAllFormulas(doc);
      scheduleSave();
      updateCount();
    }
    doc.addEventListener('paste', function (e) {
      if (!current) { e.preventDefault(); return; }
      var cd = e.clipboardData || window.clipboardData;
      if (!cd) return;
      var html = cd.getData('text/html');
      var text = cd.getData('text/plain');
      e.preventDefault();
      pasteFlavors(html, text, e.shiftKey);
    });
    // Dropping rich content straight into the editor bypasses the paste
    // sanitizer — plain drops of files or markup are refused (copy/paste is
    // the supported path and runs through sanitizeHtml).
    doc.addEventListener('drop', function (e) { e.preventDefault(); });

    // ---- code blocks ----
    // A real editing mode: Enter inserts a newline, Tab inserts spaces,
    // Escape leaves. Markdown shortcuts are suspended while the caret is
    // inside a <pre> so typed markup stays literal.
    function caretInCodeBlock() {
      var s = window.getSelection();
      if (!s.rangeCount) return null;
      var n = s.anchorNode;
      if (!n || !doc.contains(n)) return null;
      var el = (n.nodeType === 3) ? n.parentElement : n;
      while (el && el !== doc) {
        if ((el.tagName || '').toLowerCase() === 'pre') return el;
        el = el.parentElement;
      }
      return null;
    }
    function insertCodeBlock(lang) {
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      if (lang) code.className = 'lang-' + String(lang).replace(/[^\\w-]/g, '');
      code.appendChild(document.createTextNode('\\u200b')); // caret anchor for the empty block
      pre.appendChild(code);
      insertNodeAtCaret(pre, false);
      var s = window.getSelection();
      if (s) {
        try {
          var r = document.createRange();
          r.setStart(code.firstChild, 0);
          r.collapse(true);
          s.removeAllRanges();
          s.addRange(r);
        } catch (e2) { /* cosmetic */ }
      }
      scheduleSave();
    }
    // Keep every pre a <pre><code> pair and give empty ones a caret anchor.
    function normalizeCodeBlocks() {
      doc.querySelectorAll('pre').forEach(function (pre) {
        var code = pre.querySelector('code');
        if (!code) {
          code = document.createElement('code');
          while (pre.firstChild) code.appendChild(pre.firstChild);
          pre.appendChild(code);
        }
        if (code.textContent === '') code.appendChild(document.createTextNode('\\u200b'));
      });
    }
    function exitCodeBlock(pre) {
      var p = document.createElement('p');
      p.innerHTML = '<br>';
      if (pre && pre.parentNode) pre.parentNode.insertBefore(p, pre.nextSibling);
      else doc.appendChild(p);
      try {
        var s = window.getSelection();
        var r = document.createRange();
        r.setStart(p, 0);
        r.collapse(true);
        s.removeAllRanges();
        s.addRange(r);
      } catch (e) { /* cosmetic */ }
      doc.focus();
      scheduleSave();
    }

    doc.addEventListener('keydown', function (e) {
      // Code-block mode runs first and short-circuits everything markdown.
      var codePre = caretInCodeBlock();
      if (codePre) {
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          try {
            var r = document.createRange();
            r.setStart(window.getSelection().anchorNode, window.getSelection().anchorOffset);
            r.deleteContents();
            r.insertNode(document.createTextNode('\\n'));
            r.collapse(false);
            var s = window.getSelection();
            s.removeAllRanges(); s.addRange(r);
          } catch (e2) { /* keep the keystroke */ }
          scheduleSave();
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          try { document.execCommand('insertText', false, '  '); } catch (e2) { /* cosmetic */ }
          scheduleSave();
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); exitCodeBlock(codePre); return; }
        if (e.key === 'Backspace' && codePre.textContent.replace(/\\u200b/g, '') === '') {
          e.preventDefault();
          codePre.remove();
          insertNodeAtCaret(document.createElement('p'), false);
          scheduleSave();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (current) flushSave(); return; }
        if (e.key === 'Escape' && formulaPop.style.display === 'block') { e.preventDefault(); closeFormulaPopover(); return; }
        return; // no markdown shortcuts inside code
      }
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!markdownAuto()) return; // auto-format off: literal space
        var bt = blockTextToCaret();
        if (bt !== null) {
          var t = bt.trim();
          if (/^#{1,6}$/.test(t)) {
            e.preventDefault();
            deleteToBlockStart();
            fmtBlock('H' + t.length);
            return;
          }
          if (t === '>') { e.preventDefault(); deleteToBlockStart(); fmtBlock('BLOCKQUOTE'); return; }
          if (t === '-' || t === '*' || t === '+') {
            e.preventDefault();
            deleteToBlockStart();
            document.execCommand('insertUnorderedList', false, null);
            scheduleSave(); refreshToolbarState();
            return;
          }
          if (/^1[.)]$/.test(t)) {
            e.preventDefault();
            deleteToBlockStart();
            document.execCommand('insertOrderedList', false, null);
            scheduleSave(); refreshToolbarState();
            return;
          }
          if (t === '[]' || t === '[ ]') {
            e.preventDefault();
            deleteToBlockStart();
            document.execCommand('insertUnorderedList', false, null);
            makeChecklistOfCurrent(false);
            return;
          }
          if (t === '[x]' || t === '[X]') {
            e.preventDefault();
            deleteToBlockStart();
            document.execCommand('insertUnorderedList', false, null);
            makeChecklistOfCurrent(true);
            return;
          }
        }
        if (tryInlineMarkdown()) e.preventDefault();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        var bt2 = blockTextToCaret();
        if (bt2 !== null) {
          var t2 = bt2.trim();
          if (/^(-{3,}|\\*{3,}|_{3,})$/.test(t2)) {
            e.preventDefault();
            deleteToBlockStart();
            document.execCommand('insertHorizontalRule', false, null);
            document.execCommand('insertParagraph', false, null);
            scheduleSave(); updateCount();
            return;
          }
          var f = /^(\\x60{3,})(\\S*)$/.exec(t2);
          if (f) {
            e.preventDefault();
            deleteToBlockStart();
            insertCodeBlock(f[2]);
            updateCount();
            return;
          }
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openLinkPopover(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (current) flushSave(); return; }
      if (e.key === 'Escape' && formulaPop.style.display === 'block') { e.preventDefault(); closeFormulaPopover(); }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'p') {
        if (!current) return;
        e.preventDefault();
        window.print();
      }
    });

    // ---- top bar ----
    titleEl.addEventListener('input', function () {
      scheduleSave();
      renderList(); // the open document's row title follows the title field live
    });
    document.getElementById('ntNewBtn').addEventListener('click', createDoc);
    document.getElementById('ntEmptyNew').addEventListener('click', createDoc);
    document.getElementById('ntDeleteBtn').addEventListener('click', function () {
      if (currentId) deleteDoc(currentId); else showToast('No document open');
    });
    document.getElementById('ntPrintBtn').addEventListener('click', function () {
      if (!current) { showToast('Create a document first'); return; }
      flushSave().then(function () { window.print(); });
    });
    document.getElementById('ntSearch').addEventListener('input', function () {
      searchQ = this.value.trim();
      renderList();
    });

    // ---- right-click context menu (Google-Docs style) ----
    // Built fresh on every open from a model array, so the items always
    // reflect the current selection, the element under the cursor (a
    // formula, a link) and the document state. Submenus render into a
    // second card; the table entry renders a size-picker grid.
    var ntCtx = document.getElementById('ntCtx');
    var ntCtxSub = document.getElementById('ntCtxSub');
    var ntImagePop = document.getElementById('ntImagePop');

    function ic(svg) { return '<span class="ni"><svg viewBox="0 0 24 24">' + svg + '</svg></span>'; }
    var ICONS = {
      cut: '<path d="M8 6l8 12M16 6L8 18"/><circle cx="6" cy="19" r="1.7"/><circle cx="18" cy="19" r="1.7"/>',
      copy: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
      paste: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7"/><path d="M9 10.5h6M9 14h6M9 17.5h3.5"/>',
      select: '<path d="M4 5h2M9 5h2M14 5h2M19 5h1v2M20 10v2M20 15v2M20 18.5V20h-2M14 20h-2M9 20H7M4 18.5V20h2M4 15v2M4 10v2M4 6.5V8"/><rect x="8" y="9" width="8" height="6" rx="1" opacity=".5"/>',
      bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="1.9"/>',
      italic: '<line x1="14.5" y1="5" x2="9.5" y2="19"/><path d="M16 5h-5M13 19H8"/>',
      underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4"/><line x1="6" y1="20" x2="18" y2="20"/>',
      strike: '<path d="M8.5 16.5c.8 1.6 2.6 2.5 4.4 2.5 2.4 0 4-1.2 4-3 0-4-8-2.5-8-6.5 0-1.7 1.5-3 3.9-3 1.7 0 3.1.7 3.9 1.9"/><line x1="5" y1="10.5" x2="19" y2="10.5"/>',
      sup: '<path d="M5 19L12 7l7 12"/><path d="M16.5 6.5c0-1 .8-1.8 1.8-1.8s1.7.7 1.7 1.6c0 1.4-2.5 2.7-3.5 3.7h3.6" stroke-width="1.4"/>',
      sub: '<path d="M5 17L12 5l7 12"/><path d="M16.5 19.5c0-1 .8-1.8 1.8-1.8s1.7.7 1.7 1.6c0 1.4-2.5 2.7-3.5 3.7h3.6" stroke-width="1.4" transform="translate(0,-3.5)"/>',
      clear: '<path d="M7 5h10M9.5 5l2.5 10h-5zM5 19h8"/><line x1="16" y1="15" x2="21" y2="20"/><line x1="21" y1="15" x2="16" y2="20"/>',
      para: '<line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="17.5" x2="17" y2="17.5"/>',
      h1: '<text x="4" y="16" font-size="12" font-weight="700" fill="currentColor" stroke="none">H</text><text x="15" y="10" font-size="8" fill="currentColor" stroke="none">1</text>',
      h2: '<text x="4" y="16" font-size="12" font-weight="700" fill="currentColor" stroke="none">H</text><text x="15" y="10" font-size="8" fill="currentColor" stroke="none">2</text>',
      h3: '<text x="4" y="16" font-size="12" font-weight="700" fill="currentColor" stroke="none">H</text><text x="15" y="10" font-size="8" fill="currentColor" stroke="none">3</text>',
      quote: '<path d="M9.5 8c-2.6.6-4 2.4-4 5.2V16h4.3v-4.3H7.6c.1-1.6.9-2.6 2.4-3.1zM17.5 8c-2.6.6-4 2.4-4 5.2V16h4.3v-4.3h-2.2c.1-1.6.9-2.6 2.4-3.1z" fill="currentColor" stroke="none"/>',
      link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5"/>',
      formula: '<path d="M5 19c2.8 0 3.4-2.6 3.8-5.5C9.2 10.4 9.6 7 12.5 7"/><path d="M6.5 11h8"/><path d="M14.5 11c2.5 0 3 2 3 4s.7 4 3.5 4" stroke-width="1.6"/>',
      image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 15.5l-4.5-4.5L9 18.5"/>',
      table: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><line x1="3.5" y1="10" x2="20.5" y2="10"/><line x1="3.5" y1="14.5" x2="20.5" y2="14.5"/><line x1="9.5" y1="5" x2="9.5" y2="19"/><line x1="15" y1="5" x2="15" y2="19"/>',
      check: '<rect x="4" y="4.5" width="6.5" height="6.5" rx="1.5"/><path d="M5.8 7.6l1.5 1.6 2.6-3" stroke-width="1.6"/><line x1="14" y1="8" x2="20.5" y2="8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><line x1="14" y1="17" x2="20.5" y2="17"/>',
      code: '<path d="M8 7l-4.5 5L8 17M16 7l4.5 5L16 17"/>',
      rule: '<line x1="4" y1="12" x2="20" y2="12" stroke-width="1.9"/><line x1="8" y1="7" x2="16" y2="7" opacity=".45"/><line x1="8" y1="17" x2="16" y2="17" opacity=".45"/>',
      md: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14.5V9.5l2.5 3 2.5-3v5"/><path d="M16.5 9.5v5M16.5 14.5l-2-2.2M16.5 14.5l2-2.2" transform="translate(0,.4)"/>',
      doc: '<path d="M6 3.5h8l4.5 4.5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14 3.5V8h4.5"/>',
      trash: '<path d="M5 7h14M10 7V5.5A1.5 1.5 0 0 1 11.5 4h1A1.5 1.5 0 0 1 14 5.5V7M7 7l1 12.5a1 1 0 0 0 1 .9h6a1 1 0 0 0 1-.9L17 7"/>',
      arrow: '<path d="M9 6l6 6-6 6"/>',
      print: '<path d="M7 8V4h10v4M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2"/><rect x="7" y="14" width="10" height="6.5" rx="1"/>'
    };

    // The item model: {sep} | {label, icon, key, dis, act} | {label, icon, items}
    // | {grid}. Everything that runs through execCommand focuses the document
    // first so the command lands on the selection the right-click kept.
    var ctxPlace = null; // { x, y }
    function selCollapsed() {
      var s = window.getSelection();
      return !s || s.isCollapsed || s.rangeCount === 0;
    }
    function inDocSelection() {
      var s = window.getSelection();
      if (!s || s.rangeCount === 0 || s.isCollapsed) return false;
      var n = s.anchorNode;
      return !!(n && doc.contains(n));
    }
    function selectionText() {
      var s = window.getSelection();
      return s ? s.toString() : '';
    }
    function pastePlain() {
      focusDoc();
      // Resilience chain, best route first: the main-process reader (the
      // only one that cannot be refused), then the web Clipboard API, then
      // a plain execCommand. The Linux native clipboard reader can throw
      // mid-read, so one failed route must fall through to the next —
      // "could not read from clipboard" is only honest when EVERY route
      // refused.
      function insertPlain(t) {
        t = String(t == null ? '' : t);
        if (!t) { showToast('The clipboard is empty'); return; }
        var parts = t.split(/\\n{2,}/);
        var out = parts.map(function (p) { return '<p>' + escapeHtml(p).replace(/\\n/g, '<br>') + '</p>'; }).join('');
        document.execCommand('insertHTML', false, out);
        scheduleSave(); updateCount();
      }
      var viaMain = api && typeof api.readClipboardText === 'function'
        ? api.readClipboardText().then(insertPlain).catch(function () { return Promise.reject(new Error('main-route-failed')); })
        : Promise.reject(new Error('no-main-route'));
      var viaWeb = (navigator.clipboard && navigator.clipboard.readText)
        ? navigator.clipboard.readText().then(insertPlain)
        : Promise.reject(new Error('no-web-clipboard'));
      viaMain.catch(function () {
        viaWeb.catch(function () {
          try {
            if (document.execCommand('paste')) return;
          } catch (e) { /* refused */ }
          showToast('Paste as plain text is blocked here — use Ctrl+Shift+V');
        });
      });
    }
    function insertTableAtCaret(rows, cols) {
      var html = '<table><tbody>';
      for (var r = 0; r < rows; r++) {
        html += '<tr>';
        for (var c = 0; c < cols; c++) html += '<td><br></td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
      focusDoc();
      document.execCommand('insertHTML', false, html);
      var td = doc.querySelector('td');
      if (td) {
        try {
          var s = window.getSelection();
          var r = document.createRange();
          r.selectNodeContents(td);
          r.collapse(true);
          s.removeAllRanges();
          s.addRange(r);
        } catch (e) { /* cosmetic */ }
      }
      scheduleSave(); updateCount();
    }
    function renderMarkdownSelection() {
      var md = selectionText();
      if (!md.trim()) return;
      focusDoc();
      document.execCommand('insertHTML', false, markdownToHtml(md));
      normalizeChecklists();
      normalizeCodeBlocks();
      renderAllFormulas(doc);
      scheduleSave(); updateCount();
      showToast('Markdown rendered');
    }
    function openImagePopover(x, y) {
      ntImagePop.style.display = 'block';
      ntImagePop.style.top = Math.max(8, Math.min(y + 8, window.innerHeight - 140)) + 'px';
      ntImagePop.style.left = Math.max(8, Math.min(x - 150, window.innerWidth - 308)) + 'px';
      var inp = document.getElementById('ntImgUrl');
      inp.value = '';
      setTimeout(function () { inp.focus(); }, 30);
    }
    document.getElementById('ntImgApply').addEventListener('click', function () {
      var url = document.getElementById('ntImgUrl').value.trim();
      ntImagePop.style.display = 'none';
      if (!url) return;
      if (!/^https?:\\/\\//i.test(url) && !/^data:image\\//i.test(url)) url = 'https://' + url;
      focusDoc();
      document.execCommand('insertHTML', false, '<img src="' + escapeHtml(url) + '" alt="">');
      scheduleSave(); updateCount();
    });
    document.getElementById('ntImgUrl').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); document.getElementById('ntImgApply').click(); }
      if (e.key === 'Escape') ntImagePop.style.display = 'none';
    });
    document.addEventListener('mousedown', function (e) {
      if (ntImagePop.style.display !== 'block') return;
      if (ntImagePop.contains(e.target)) return;
      ntImagePop.style.display = 'none';
    });

    function closeCtx() {
      ntCtx.style.display = 'none';
      ntCtxSub.style.display = 'none';
    }
    function placeCard(card, x, y) {
      card.style.display = 'block';
      card.style.left = '0px';
      card.style.top = '0px';
      var w = card.offsetWidth, h = card.offsetHeight;
      var left = (x + w > window.innerWidth - 8) ? Math.max(8, x - w) : x;
      var top = (y + h > window.innerHeight - 8) ? Math.max(8, y - h) : y;
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    }
    function renderItemInto(el, it) {
      var row = document.createElement('div');
      row.className = 'nt-ctx-item' + (it.dis ? ' dis' : '');
      row.innerHTML = (it.icon ? ic(it.icon) : '<span class="ni"></span>') +
        '<span class="nl">' + escapeHtml(it.label) + '</span>' +
        (it.key ? '<span class="nk">' + escapeHtml(it.key) + '</span>' : '') +
        (it.items ? '<span class="na">' + '&#8250;' + '</span>' : '');
      if (!it.dis) {
        if (it.items) {
          row.addEventListener('mouseenter', function () { openSub(row, it.items); });
          row.addEventListener('mouseleave', function () {
            setTimeout(function () {
              if (!ntCtxSub.matches(':hover')) ntCtxSub.style.display = 'none';
            }, 120);
          });
        } else {
          row.addEventListener('mouseenter', function () { ntCtxSub.style.display = 'none'; });
          // Swallow mousedown: the default would move focus off the editor
          // and collapse the live selection, so Copy found nothing to copy,
          // Cut nothing to cut and Paste no caret to paste at — the three
          // "dead" menu items. With the default prevented the editor keeps
          // its focus, selection and caret until the click fires the action.
          row.addEventListener('mousedown', function (e) { e.preventDefault(); });
          row.addEventListener('click', function (e) {
            e.stopPropagation();
            closeCtx();
            try { it.act(); } catch (err) { /* one bad action must not kill the menu */ }
          });
        }
      }
      el.appendChild(row);
    }
    function openSub(anchorRow, items) {
      ntCtxSub.innerHTML = '';
      var gridItem = null;
      items.forEach(function (it) {
        if (it.grid) { gridItem = it; return; }
        renderItemInto(ntCtxSub, it);
      });
      if (gridItem) {
        // the 5x5 table-size picker
        var grid = document.createElement('div');
        grid.className = 'nt-ctx-grid';
        for (var r = 1; r <= 5; r++) {
          for (var c = 1; c <= 5; c++) {
            (function (rr, cc) {
              var cell = document.createElement('b');
              cell.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the editor's caret alive
              cell.addEventListener('mouseenter', function () {
                grid.querySelectorAll('b').forEach(function (b, i2) {
                  b.classList.toggle('on', ((Math.floor(i2 / 5) + 1) <= rr) && ((i2 % 5) + 1) <= cc);
                });
              });
              cell.addEventListener('click', function (e) {
                e.stopPropagation();
                closeCtx();
                gridItem.act(rr, cc);
              });
              grid.appendChild(cell);
            })(r, c);
          }
        }
        grid.addEventListener('mouseleave', function () {
          grid.querySelectorAll('b').forEach(function (b) { b.classList.remove('on'); });
        });
        ntCtxSub.appendChild(grid);
      }
      var rect = anchorRow.getBoundingClientRect();
      var x = rect.right + 2, y = rect.top - 6;
      ntCtxSub.style.display = 'block';
      ntCtxSub.style.left = '0px'; ntCtxSub.style.top = '0px';
      var w = ntCtxSub.offsetWidth, h = ntCtxSub.offsetHeight;
      if (x + w > window.innerWidth - 8) x = Math.max(8, rect.left - w - 2);
      if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
      ntCtxSub.style.left = x + 'px';
      ntCtxSub.style.top = y + 'px';
    }
    function openNotesContextMenu(e) {
      var hitFormula = e.target.closest ? e.target.closest('.ntx') : null;
      var hitLink = e.target.closest ? e.target.closest('.nt-doc a[href]') : null;
      var hitRow = e.target.closest ? e.target.closest('#ntList .nt-docrow') : null;
      var hasDoc = emptyEl.style.display === 'none';
      var sel = !selCollapsed();
      // Snapshot the selection the menu was opened with. The menu rows
      // swallow mousedown so the live selection survives anyway; this
      // refresh keeps savedRange in step for the actions that must call
      // focusDoc() (a caret restored where the user right-clicked).
      (function () {
        var s0 = window.getSelection();
        if (s0 && s0.rangeCount && s0.anchorNode && doc.contains(s0.anchorNode)) {
          savedRange = s0.getRangeAt(0).cloneRange();
        }
      })();
      // The menu rows prevent mousedown, so the editor usually still owns a
      // live selection when an action fires; restore the saved one only
      // when it genuinely went away (the editor was never focused).
      function ensureDocSelection() {
        var s = window.getSelection();
        if (!(s && s.rangeCount && s.anchorNode && doc.contains(s.anchorNode))) focusDoc();
      }
      function copySelectionFallback() {
        var t = selectionText();
        if (t && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(t).then(function () { showToast('Copied as plain text'); }, function () {});
        }
      }
      var menu = [];
      menu.push({ label: 'Cut', icon: ICONS.cut, key: 'Ctrl+X', dis: sel ? false : true, act: function () {
        ensureDocSelection();
        if (!document.execCommand('cut')) { // fell back only when the command is refused
          copySelectionFallback();
          document.execCommand('delete');
        }
        scheduleSave();
      } });
      menu.push({ label: 'Copy', icon: ICONS.copy, key: 'Ctrl+C', dis: sel ? false : true, act: function () {
        ensureDocSelection();
        if (!document.execCommand('copy')) copySelectionFallback();
      } });
      if (hitFormula) {
        menu.push({ label: 'Copy formula TeX', icon: ICONS.copy, act: function () {
          var tex = hitFormula.getAttribute('data-tex') || '';
          if (navigator.clipboard) navigator.clipboard.writeText(tex).then(function () { showToast('TeX copied'); }, function () {});
        } });
      }
      if (hitLink) {
        menu.push({ label: 'Copy link address', icon: ICONS.copy, act: function () {
          if (navigator.clipboard) navigator.clipboard.writeText(hitLink.getAttribute('href') || '').then(function () { showToast('Link copied'); }, function () {});
        } });
      }
      menu.push({ label: 'Paste', icon: ICONS.paste, key: 'Ctrl+V', act: function () {
        if (!current) { showToast('Create a document first'); return; }
        ensureDocSelection();
        // The clipboard is read in the MAIN process (both flavors) and run
        // through the same pipeline as a real paste: sanitize / markdown /
        // plain. The renderer's own paste command is the last resort — it
        // silently fails in unfocused states, which is exactly what a
        // context-menu click is. If the main read comes back empty-handed
        // (some Linux clipboard layers throw mid-read) the web Clipboard
        // API and then the plain paste command each get a turn before any
        // "blocked" toast is honest.
        function pasteViaWebText() {
          if (!(navigator.clipboard && navigator.clipboard.readText)) return Promise.reject(new Error('no-web-clipboard'));
          return navigator.clipboard.readText().then(function (t) {
            pasteFlavors('', String(t == null ? '' : t), false);
          });
        }
        if (api && typeof api.readClipboardAll === 'function') {
          api.readClipboardAll().then(function (c) {
            c = c || {};
            var h = c.html || '', t = c.text || '';
            if (h || t) { pasteFlavors(h, t, false); return; }
            // Both flavors empty: either the clipboard is genuinely empty or
            // the native read failed. Try the web Clipboard API before
            // claiming anything to the user.
            pasteViaWebText().catch(function () {
              try { if (document.execCommand('paste')) return; } catch (e) { /* refused */ }
              showToast('The clipboard is empty');
            });
          }).catch(function () {
            pasteViaWebText().catch(function () {
              if (document.execCommand('paste')) return;
              showToast('Paste is blocked here — use Ctrl+V');
            });
          });
        } else if (!document.execCommand('paste')) {
          showToast('Paste is blocked here — use Ctrl+V');
        }
      } });
      menu.push({ label: 'Paste as plain text', icon: ICONS.paste, act: pastePlain });
      menu.push({ label: 'Select all', icon: ICONS.select, key: 'Ctrl+A', dis: !hasDoc, act: function () {
        focusDoc();
        var r = document.createRange();
        r.selectNodeContents(doc);
        var s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      } });
      menu.push({ sep: true });
      if (hitFormula) {
        menu.push({ label: 'Edit formula', icon: ICONS.formula, act: function () { openFormulaPopover(hitFormula); } });
        menu.push({ label: 'Remove formula', icon: ICONS.trash, act: function () {
          if (hitFormula.parentNode) hitFormula.remove();
          scheduleSave();
        } });
        menu.push({ sep: true });
      }
      menu.push({ label: 'Bold', icon: ICONS.bold, key: 'Ctrl+B', dis: !hasDoc, act: function () { focusDoc(); document.execCommand('bold'); scheduleSave(); } });
      menu.push({ label: 'Italic', icon: ICONS.italic, key: 'Ctrl+I', dis: !hasDoc, act: function () { focusDoc(); document.execCommand('italic'); scheduleSave(); } });
      menu.push({ label: 'Underline', icon: ICONS.underline, key: 'Ctrl+U', dis: !hasDoc, act: function () { focusDoc(); document.execCommand('underline'); scheduleSave(); } });
      menu.push({ label: 'Strikethrough', icon: ICONS.strike, dis: !hasDoc, act: function () { focusDoc(); document.execCommand('strikeThrough'); scheduleSave(); } });
      menu.push({ label: 'Superscript', icon: ICONS.sup, dis: !hasDoc, act: function () { focusDoc(); document.execCommand('superscript'); scheduleSave(); } });
      menu.push({ label: 'Subscript', icon: ICONS.sub, dis: !hasDoc, act: function () { focusDoc(); document.execCommand('subscript'); scheduleSave(); } });
      menu.push({ label: 'Clear formatting', icon: ICONS.clear, dis: !hasDoc, act: function () { focusDoc(); document.execCommand('removeFormat'); scheduleSave(); } });
      menu.push({ sep: true });
      menu.push({ label: 'Paragraph', icon: ICONS.para, items: [
        { label: 'Normal text', act: function () { focusDoc(); fmtBlock('P'); } },
        { label: 'Heading 1', icon: ICONS.h1, act: function () { focusDoc(); fmtBlock('H1'); } },
        { label: 'Heading 2', icon: ICONS.h2, act: function () { focusDoc(); fmtBlock('H2'); } },
        { label: 'Heading 3', icon: ICONS.h3, act: function () { focusDoc(); fmtBlock('H3'); } },
        { label: 'Heading 4', act: function () { focusDoc(); fmtBlock('H4'); } },
        { label: 'Heading 5', act: function () { focusDoc(); fmtBlock('H5'); } },
        { label: 'Heading 6', act: function () { focusDoc(); fmtBlock('H6'); } },
        { label: 'Quote', icon: ICONS.quote, act: function () { focusDoc(); fmtBlock('BLOCKQUOTE'); } }
      ] });
      menu.push({ label: 'Insert', icon: ICONS.doc, items: [
        { label: 'Link', icon: ICONS.link, key: 'Ctrl+K', dis: !hasDoc || selCollapsed(), act: openLinkPopover },
        { label: 'Formula', icon: ICONS.formula, dis: !hasDoc, act: function () { focusDoc(); openFormulaPopover(null); } },
        { label: 'Image from URL', icon: ICONS.image, dis: !hasDoc, act: function () { openImagePopover(e.clientX, e.clientY); } },
        { label: 'Table', icon: ICONS.table, dis: !hasDoc, items: [], grid: true, act: insertTableAtCaret },
        { label: 'Checklist', icon: ICONS.check, dis: !hasDoc, act: function () {
          focusDoc();
          document.execCommand('insertUnorderedList', false, null);
          makeChecklistOfCurrent(false);
        } },
        { label: 'Code block', icon: ICONS.code, dis: !hasDoc, act: function () { focusDoc(); insertCodeBlock(''); updateCount(); } },
        { label: 'Horizontal rule', icon: ICONS.rule, dis: !hasDoc, act: function () { focusDoc(); document.execCommand('insertHorizontalRule'); scheduleSave(); } },
        { label: 'Markdown from text', icon: ICONS.md, dis: !hasDoc, act: function () { document.getElementById('tbMarkdown').click(); } }
      ] });
      menu.push({ label: 'Markdown', icon: ICONS.md, items: [
        { label: 'Render Markdown', dis: !inDocSelection(), act: renderMarkdownSelection },
        { label: 'Insert Markdown', dis: !hasDoc, act: function () { document.getElementById('tbMarkdown').click(); } },
        { label: (markdownAuto() ? 'Auto-format: on' : 'Auto-format: off'), act: function () { setMarkdownAuto(!markdownAuto()); } }
      ] });
      menu.push({ sep: true });
      menu.push({ label: 'Print', icon: ICONS.print, key: 'Ctrl+P', dis: !hasDoc, act: function () { flushSave().then(function () { window.print(); }); } });
      if (hitRow) {
        menu.push({ sep: true });
        menu.push({ label: 'New document', icon: ICONS.doc, act: createDoc });
        menu.push({ label: 'Delete "' + (rowTitle(hitRow) || 'Untitled document') + '"', icon: ICONS.trash, act: function () { deleteDoc(hitRow.dataset.docId); } });
      }
      ntCtx.innerHTML = '';
      menu.forEach(function (it) {
        if (it.sep) { var s = document.createElement('div'); s.className = 'nt-ctx-sep'; ntCtx.appendChild(s); return; }
        renderItemInto(ntCtx, it);
      });
      var foot = document.createElement('div');
      foot.className = 'nt-ctx-foot';
      var words = current ? (countEl.textContent || '0 words') : 'No document open';
      foot.innerHTML = '<span>Notes</span><span>' + escapeHtml(words) + '</span>';
      ntCtx.appendChild(foot);
      placeCard(ntCtx, e.clientX, e.clientY);
    }
    function rowTitle(row) {
      var t = row.querySelector('.nt-docrow-title');
      return t ? t.textContent : '';
    }
    document.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      closeCtx();
      openNotesContextMenu(e);
    });
    document.addEventListener('mousedown', function (e) {
      if (ntCtx.style.display !== 'block') return;
      if (ntCtx.contains(e.target) || ntCtxSub.contains(e.target)) return;
      closeCtx();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && ntCtx.style.display === 'block') { e.preventDefault(); closeCtx(); }
    });
    document.getElementById('ntCanvas').addEventListener('wheel', closeCtx, { passive: true });
    window.addEventListener('blur', closeCtx);

    // ---- GitHub Markdown mode ----
    // A per-document writing surface exactly like editing a README on
    // github.com: Write shows the raw Markdown source, Preview renders it
    // with marked + GitHub's OWN stylesheet inside an isolated frame (so
    // dark chrome gets GitHub's dark README styling without ever touching
    // the rich editor's white paper), and autosave rides the same 700 ms
    // debounce as the rich editor — the source persists as the document's
    // md field, independent of its rich-text HTML.
    var ghWrap = document.getElementById('ntGhWrap');
    var ghSrc = document.getElementById('ntGhSrc');
    var ghFrame = document.getElementById('ntGhFrame');
    var ghTabWrite = document.getElementById('ntGhTabWrite');
    var ghTabPreview = document.getElementById('ntGhTabPreview');
    var tbGhMode = document.getElementById('tbGhMode');
    var ghFrameReady = false;
    var ghTab = 'write';
    var ghPreviewTimer = null;
    function ghActive() { return !!(currentId && ghWrap && ghWrap.style.display !== 'none'); }
    function ghEnabled(id) {
      try { return localStorage.getItem('ntGhMode:' + id) === '1'; } catch (e) { return false; }
    }
    function setGhEnabled(id, on) {
      try { localStorage.setItem('ntGhMode:' + id, on ? '1' : '0'); } catch (e) { /* session-only then */ }
    }
    // The preview frame carries BOTH GitHub stylesheets; the theme decides
    // which one is live. One skeleton document is written once, then every
    // render only replaces the body's content — no reload flicker.
    function ghFrameBody() {
      if (ghFrameReady) return ghFrame.contentDocument ? ghFrame.contentDocument.getElementById('ghBody') : null;
      var fd = ghFrame.contentDocument;
      if (!fd) return null;
      fd.open();
      fd.write('<!doctype html><html><head><meta charset="utf-8">' +
        // The ONE vendor bundle does everything: it sets window.katex and
        // window.marked here inside the frame AND injects both stylesheets
        // itself (<style id="ghLightCss"> with the KaTeX css + GitHub light,
        // <style id="ghDarkCss"> dark, injected disabled) — same ids as the
        // old <link> pair, so the toggle below works unchanged. One file,
        // one request, hard-cached.
        '<script src="daybreak://vendor/notes_render.js"><\\/script>' +
        '<style>html,body{margin:0;background:transparent}' +
        '.markdown-body{max-width:980px;margin:0 auto;padding:45px 32px;box-sizing:border-box;min-height:100vh}' +
        '.ntx{display:inline-block}.ntx-block{display:block;text-align:center;margin:8px 0}</style>' +
        '</head><body><div class="markdown-body" id="ghBody"></div></body></html>');
      fd.close();
      ghFrameReady = true;
      return fd.getElementById('ghBody');
    }
    function ghSyncTheme() {
      var fd = ghFrame.contentDocument;
      if (!fd) return;
      var dark = document.body.classList.contains('dark');
      var lightCss = fd.getElementById('ghLightCss');
      var darkCss = fd.getElementById('ghDarkCss');
      if (lightCss) lightCss.disabled = dark;
      if (darkCss) darkCss.disabled = !dark;
    }
    function ghSyncHeight() {
      var fd = ghFrame.contentDocument;
      if (!fd || ghFrame.style.display === 'none') return;
      var h = Math.max(fd.documentElement.scrollHeight, fd.body ? fd.body.scrollHeight : 0);
      ghFrame.style.height = Math.max(h, 320) + 'px';
    }
    function ghRenderPreview() {
      var body = ghFrameBody();
      if (!body) return;
      body.innerHTML = markdownToHtml(ghSrc.value || '');
      renderAllFormulas(body);
      ghSyncTheme();
      ghSyncHeight();
    }
    function ghQueuePreview() {
      if (ghTab !== 'preview') return;
      if (ghPreviewTimer) clearTimeout(ghPreviewTimer);
      ghPreviewTimer = setTimeout(function () { ghPreviewTimer = null; ghRenderPreview(); }, 250);
    }
    function setGhTab(t) {
      ghTab = t;
      var onWrite = t === 'write';
      ghTabWrite.classList.toggle('on', onWrite);
      ghTabPreview.classList.toggle('on', !onWrite);
      ghSrc.style.display = onWrite ? 'block' : 'none';
      ghFrame.style.display = onWrite ? 'none' : 'block';
      if (!onWrite) { ghRenderPreview(); setTimeout(ghSyncHeight, 60); }
    }
    ghTabWrite.addEventListener('click', function () { setGhTab('write'); });
    ghTabPreview.addEventListener('click', function () { setGhTab('preview'); });
    ghSrc.addEventListener('input', function () { scheduleSave(); updateCount(); ghQueuePreview(); });
    window.addEventListener('resize', ghSyncHeight);
    onStoreSync('settings', ghSyncTheme);
    // Rich text -> Markdown, for the first switch of a document that has
    // only rich content. Best-effort over the editor's own shapes: headings,
    // bold/italic/strike, inline code, links, images, lists (nested, with
    // the editor's tickable checklists), quotes, code blocks, rules, tables
    // and rendered formulas back to their TeX. Anything exotic degrades to
    // its text.
    function htmlToMd(html) {
      var root = document.createElement('div');
      root.innerHTML = String(html == null ? '' : html);
      root.querySelectorAll('.ntx').forEach(function (s) {
        var tex = s.getAttribute('data-tex') || '';
        s.replaceWith(document.createTextNode(s.classList.contains('ntx-block') ? '$$\\n' + tex + '\\n$$' : '$' + tex + '$'));
      });
      function inline(node) {
        var out = '';
        node.childNodes.forEach(function (n) {
          if (n.nodeType === 3) { out += String(n.nodeValue || '').replace(/\\s+/g, ' '); return; }
          if (n.nodeType !== 1) return;
          var tag = (n.tagName || '').toLowerCase();
          if (tag === 'br') { out += '\\n'; return; }
          var t = inline(n).trim();
          if (!t && tag !== 'img' && tag !== 'a') return;
          if (tag === 'b' || tag === 'strong') out += '**' + t + '**';
          else if (tag === 'i' || tag === 'em') out += '*' + t + '*';
          else if (tag === 's' || tag === 'del' || tag === 'strike') out += '~~' + t + '~~';
          else if (tag === 'code') out += '\\x60' + n.textContent.replace(/\\s+/g, ' ').trim() + '\\x60';
          else if (tag === 'a') out += '[' + (inline(n).trim() || n.getAttribute('href') || '') + '](' + (n.getAttribute('href') || '') + ')';
          else if (tag === 'img') out += '![' + (n.getAttribute('alt') || '') + '](' + (n.getAttribute('src') || '') + ')';
          else out += inline(n);
        });
        return out;
      }
      function checkOf(li) {
        var box = li.querySelector ? li.querySelector('.nt-check-box') : null;
        if (!box) return null;
        return box.classList.contains('checked') ? '[x] ' : '[ ] ';
      }
      function block(node, depth) {
        var tag = (node.tagName || '').toLowerCase();
        var pad = depth > 0 ? new Array(depth * 2 + 1).join(' ') : '';
        switch (tag) {
          case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
            return pad + new Array(Number(tag.slice(1)) + 1).join('#') + ' ' + inline(node).trim();
          case 'p': case 'div': case 'section': case 'article': {
            var inner = inline(node).trim();
            if (inner) return pad + inner;
            return null;
          }
          case 'blockquote': {
            var q = [];
            node.childNodes.forEach(function (n) {
              if (n.nodeType !== 1) return;
              var r = block(n, depth);
              if (r) q.push(r);
            });
            if (!q.length) q.push(inline(node).trim());
            return q.map(function (l) { return pad + '> ' + l; }).join('\\n');
          }
          case 'pre': {
            var code = node.querySelector('code') || node;
            return pad + '\\x60\\x60\\x60\\n' + (code.textContent || '').replace(/\\n+$/, '') + '\\n' + pad + '\\x60\\x60\\x60';
          }
          case 'hr':
            return pad + '---';
          case 'ul': case 'ol': {
            var out = [];
            var i = 1;
            node.childNodes.forEach(function (n) {
              if (n.nodeType !== 1 || (n.tagName || '').toLowerCase() !== 'li') return;
              var bullet = tag === 'ol' ? (i + '. ') : '- ';
              i++;
              var li = n;
              // inline/text children first, nested lists rendered after at one
              // deeper indent level
              var txtParts = [];
              var nested = [];
              li.childNodes.forEach(function (c) {
                if (c.nodeType === 1) {
                  var ct = (c.tagName || '').toLowerCase();
                  if (ct === 'ul' || ct === 'ol') { nested.push(block(c, depth + 1)); return; }
                }
                txtParts.push(c);
              });
              var probe = document.createElement('div');
              txtParts.forEach(function (c) { probe.appendChild(c.cloneNode(true)); });
              var liText = inline(probe).replace(/\\s+/g, ' ').trim();
              out.push(pad + bullet + (checkOf(li) || '') + liText);
              nested.forEach(function (nl) { if (nl) out.push(nl); });
            });
            return out.join('\\n');
          }
          case 'table': {
            var rows = [];
            var header = null;
            node.querySelectorAll('tr').forEach(function (tr) {
              var cells = [];
              tr.querySelectorAll('th,td').forEach(function (c) { cells.push(inline(c).replace(/\\|/g, '\\\\|').replace(/\\s+/g, ' ').trim()); });
              if (!cells.length) return;
              if (header === null && tr.querySelector('th')) { header = cells; return; }
              rows.push(cells);
            });
            if (!header) return null;
            var padRow = function (cells) {
              var full = cells.slice();
              while (full.length < header.length) full.push('');
              return pad + '| ' + full.slice(0, header.length).join(' | ') + ' |';
            };
            var sep = pad + '| ' + header.map(function () { return '---'; }).join(' | ') + ' |';
            return [padRow(header), sep].concat(rows.map(padRow)).join('\\n');
          }
          default:
            return pad + inline(node).trim();
        }
      }
      var parts = [];
      root.childNodes.forEach(function (n) {
        if (n.nodeType === 1) { var r = block(n, 0); if (r) parts.push(r); }
        else if (n.nodeType === 3 && String(n.nodeValue || '').trim()) parts.push(String(n.nodeValue).trim());
      });
      return parts.join('\\n\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
    }
    function enterGhMode() {
      if (!current) return;
      var md = current.md || '';
      var hadRich = sanitizeHtml(current.content || '').replace(/<[^>]*>/g, '').trim().length > 0;
      if (!md.trim() && hadRich) {
        md = htmlToMd(current.content || '');
        current.md = md;
        showToast('Markdown seeded from this document\u2019s rich text');
      }
      ghSrc.value = md;
      pageEl.style.display = 'none';
      ghWrap.style.display = '';
      document.getElementById('ntToolbar').classList.add('nt-disabled');
      setGhTab('write');
      updateCount();
      setSaveState('Saved');
    }
    function exitGhMode() {
      ghWrap.style.display = 'none';
      document.getElementById('ntToolbar').classList.remove('nt-disabled');
      pageEl.style.display = '';
      updateCount();
    }
    function applyGhState() {
      if (!currentId) return;
      tbGhMode.classList.toggle('on', ghEnabled(currentId));
      if (ghEnabled(currentId)) enterGhMode();
      else if (ghActive()) exitGhMode(); // a doc opened rich while the previous one was in GitHub mode
    }
    function toggleGhMode() {
      if (!currentId) { showToast('Open a document first'); return; }
      if (saveTimer) flushSave();
      var on = !ghEnabled(currentId);
      setGhEnabled(currentId, on);
      tbGhMode.classList.toggle('on', on);
      if (on) { enterGhMode(); showToast('GitHub Markdown mode \u2014 raw Markdown in, github.com rendering out'); }
      else { exitGhMode(); showToast('Back to the rich-text editor'); }
    }
    tbGhMode.addEventListener('click', toggleGhMode);

    // ---- boot ----
    // A deep link (daybreak://notes?doc=<id>, used by the Recent notes
    // widget) opens that exact document instead of the most recent one.
    syncList().then(function () {
      var m = /[?&]doc=([^&]+)/.exec(location.search || '');
      if (m) {
        var want = decodeURIComponent(m[1]);
        if (want && docs.some(function (d) { return d.id === want; })) openDoc(want);
      }
    });
    onStoreSync('notes', syncList);
    refreshToolbarState();
    (function () { // reflect the persisted markdown auto-format state
      var b = document.getElementById('tbMdAuto');
      b.classList.toggle('on', markdownAuto());
      b.title = markdownAuto() ? 'Markdown auto-format is on — click to turn it off'
                              : 'Markdown auto-format is off — click to turn it on';
    })();
  `;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Notes — Daybreak</title>
<!-- The ONE vendor bundle: sets window.katex and window.marked (a failed
     load falls back to the built-in parser below, never to a broken editor)
     AND injects the renderer stylesheets itself. Injection waits for
     DOMContentLoaded, so the rules land after the page's own stylesheet and
     win the ties against the page's .nt-doc rules — the same "loads last"
     discipline the old body-end <link> had, in one file and one request. -->
<script src="daybreak://vendor/notes_render.js"></script>
<style>${BASE_STYLE}${body}</style>
</head>
<body>
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// The Calendar app (daybreak://calendar, an app in the Apps hub). A Proton
// Calendar-shaped planner: a left rail with a "New event" button, a mini
// month navigator with event dots and a color-dotted calendar list, and a
// main area that flips between Day, Week and Month views of the same data.
// Events persist in calendar.json through main.js (calendar:* IPC) and any
// open Calendar page re-renders itself in place via the store auto-sync.
//
// Interactions: click an empty day/hour to create an event prefilled with
// that slot, click a chip to edit it, drag chips between days in the month
// view to move them (time of day and duration survive), and use the mini
// calendar to jump. Keyboard: T today, arrows navigate, D/W/M switch views.
// Calendar visibility toggles ride localStorage; events never do.
function calendarPage() {
  const body = `
    <style>
      /* ---- full-screen planner: rail + main, no shell ---- */
      html, body { height: 100%; }
      body { overflow: hidden; }
      .cal-root { height: 100vh; display: flex; }
      /* The accent lives on BODY, not .cal-root: the event dialog is a
         sibling of .cal-root, and every control inside it that paints with
         the accent (the Save button, the all-day switch, the calendar
         picker's selected ring) resolved var(--cal-accent) to nothing —
         transparent backgrounds that read as a white button on the white
         dialog, the "add button cannot show" bug. */
      body { --cal-accent: #6d4aff; }
      body.dark { --cal-accent: #8f7bff; }
      .cal-side {
        width: 264px; flex-shrink: 0; display: flex; flex-direction: column;
        background: #f6f8fa; border-right: 1px solid var(--border);
      }
      body.dark .cal-side { background: #232427; }
      .cal-brand {
        display: flex; align-items: center; gap: 9px; padding: 16px 16px 12px;
        font-size: 13.5px; font-weight: 600; color: var(--text); letter-spacing: -.01em;
      }
      .cal-mark {
        width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
        border: 2px solid var(--cal-accent); border-bottom-color: transparent; transform: rotate(-45deg);
      }
      .cal-new {
        margin: 2px 12px 12px; height: 36px; border: none; border-radius: 18px;
        background: var(--cal-accent); color: #fff; font-size: 12.5px; font-weight: 600;
        cursor: pointer; transition: filter .1s ease; flex-shrink: 0;
      }
      .cal-new:hover { filter: brightness(1.08); }
      .cal-mini { padding: 0 12px; flex-shrink: 0; }
      .cal-mini-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
      .cal-mini-label { font-size: 12px; font-weight: 600; color: var(--text); }
      .cal-mini-nav { display: flex; gap: 2px; }
      .cal-mini-nav button {
        width: 22px; height: 22px; border: none; border-radius: 6px; background: transparent;
        color: var(--text-dim); cursor: pointer; font-size: 14px; line-height: 1;
      }
      .cal-mini-nav button:hover { background: var(--hover); color: var(--text); }
      .cal-mini-grid { display: grid; grid-template-columns: repeat(7, 1fr); row-gap: 1px; }
      .cal-mini-dow { font-size: 9.5px; color: var(--text-dim); text-align: center; padding: 3px 0 4px; text-transform: uppercase; letter-spacing: .04em; }
      .cal-mini-day {
        position: relative; height: 26px; border: none; background: transparent; border-radius: 50%;
        font-size: 11px; color: var(--text); cursor: pointer; font-variant-numeric: tabular-nums;
      }
      .cal-mini-day:hover { background: var(--hover); }
      .cal-mini-day.dim { color: var(--text-dim); opacity: .6; }
      .cal-mini-day.today { background: var(--cal-accent); color: #fff; font-weight: 600; }
      .cal-mini-day.sel { box-shadow: inset 0 0 0 1.5px var(--cal-accent); }
      .cal-mini-day .dot {
        position: absolute; left: 50%; bottom: 1px; transform: translateX(-50%);
        width: 3.5px; height: 3.5px; border-radius: 50%; background: var(--cal-accent);
      }
      .cal-mini-day.today .dot { background: #fff; }
      .cal-cals { margin-top: 16px; padding: 0 12px; overflow-y: auto; }
      .cal-side-title { font-size: 10px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .06em; margin: 0 4px 7px; }
      .cal-calrow {
        display: flex; align-items: center; gap: 9px; padding: 6px 8px; border-radius: 8px;
        cursor: pointer; font-size: 12.5px; color: var(--text); user-select: none;
      }
      .cal-calrow:hover { background: var(--hover); }
      .cal-calrow.off { color: var(--text-dim); }
      .cal-dot { width: 12px; height: 12px; border-radius: 4px; flex-shrink: 0; position: relative; }
      .cal-calrow.off .cal-dot::after {
        content: ''; position: absolute; left: -2px; right: -2px; top: 5px; height: 1.5px;
        background: currentColor; transform: rotate(-45deg);
      }
      .cal-side-foot { flex-shrink: 0; margin-top: auto; padding: 10px 16px 14px; border-top: 1px solid var(--border); }
      .cal-side-foot a { font-size: 11.5px; color: var(--text-dim); text-decoration: none; }
      .cal-side-foot a:hover { color: var(--text); }
      /* ---- calendar management (user-created categories) ---- */
      .cal-addcal {
        margin: 6px 4px 0; height: 26px; padding: 0 10px 0 6px; border: 1px dashed var(--border);
        border-radius: 8px; background: transparent; color: var(--text-dim); font-size: 11.5px;
        cursor: pointer; display: inline-flex; align-items: center; gap: 5px; transition: color .1s ease, border-color .1s ease;
      }
      .cal-addcal:hover { color: var(--cal-accent); border-color: var(--cal-accent); }
      .cal-addcal svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
      .cal-calrow { position: relative; }
      .cal-calrow .cal-calmenu {
        width: 20px; height: 20px; border: none; background: transparent; color: var(--text-dim);
        border-radius: 5px; cursor: pointer; font-size: 13px; line-height: 1; flex-shrink: 0;
        display: none; align-items: center; justify-content: center; padding: 0;
      }
      .cal-calrow:hover .cal-calmenu { display: inline-flex; }
      .cal-calrow .cal-calmenu:hover { background: var(--hover); color: var(--text); }
      /* the calendar editor shares the event dialog chrome */
      .cal-swatches { display: flex; gap: 7px; flex-wrap: wrap; }
      .cal-swatch {
        width: 24px; height: 24px; border-radius: 50%; border: none; cursor: pointer; padding: 0;
        outline: 2px solid transparent; outline-offset: 2px;
      }
      .cal-swatch.on { outline-color: var(--cal-accent); }
      /* ---- main column ---- */
      .cal-main { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--bg); }
      .cal-topbar {
        height: 52px; flex-shrink: 0; display: flex; align-items: center; gap: 8px;
        padding: 0 16px; border-bottom: 1px solid var(--border);
      }
      .cal-btn {
        height: 30px; padding: 0 14px; border: none; border-radius: 15px; cursor: pointer;
        background: var(--cal-accent); color: #fff; font-size: 12px; font-weight: 600; flex-shrink: 0;
      }
      .cal-btn:hover { filter: brightness(1.08); }
      .cal-navbtn {
        width: 28px; height: 28px; border: none; border-radius: 14px; background: transparent;
        color: var(--text); cursor: pointer; font-size: 15px; line-height: 1; flex-shrink: 0;
      }
      .cal-navbtn:hover { background: var(--hover); }
      .cal-range { font-size: 15px; font-weight: 600; color: var(--text); margin-left: 4px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cal-views { margin-left: auto; display: flex; background: var(--hover); border-radius: 15px; padding: 2px; flex-shrink: 0; }
      .cal-views button {
        height: 26px; padding: 0 14px; border: none; border-radius: 13px; background: transparent;
        color: var(--text-dim); font-size: 12px; cursor: pointer;
      }
      .cal-views button:hover { color: var(--text); }
      .cal-views button.on { background: var(--bg); color: var(--text); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.14); }
      .cal-body { flex: 1; min-height: 0; overflow: auto; position: relative; }
      /* ---- month view ---- */
      .cal-mv { display: flex; flex-direction: column; height: 100%; min-height: 480px; }
      .cal-mv-dow { display: grid; grid-template-columns: repeat(7, 1fr); flex-shrink: 0; border-bottom: 1px solid var(--border); }
      .cal-mv-dow span { font-size: 10px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .05em; padding: 7px 10px; text-align: right; }
      .cal-mv-grid { flex: 1; display: grid; grid-template-columns: repeat(7, 1fr); grid-auto-rows: minmax(96px, 1fr); }
      .cal-cell {
        border-top: 1px solid var(--border); border-left: 1px solid var(--border); padding: 5px 6px 3px;
        position: relative; min-width: 0; overflow: hidden; cursor: pointer;
      }
      .cal-cell:nth-child(7n + 1) { border-left: none; }
      .cal-cell.other .cal-num { color: var(--text-dim); opacity: .55; }
      .cal-cell .cal-num {
        font-size: 11.5px; color: var(--text); font-variant-numeric: tabular-nums;
        width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
      }
      .cal-cell.today .cal-num { background: var(--cal-accent); color: #fff; font-weight: 700; }
      .cal-cell.dropok { background: color-mix(in srgb, var(--cal-accent) 8%, transparent); }
      .cal-chip {
        display: flex; align-items: center; gap: 5px; margin-top: 3px; padding: 2px 7px;
        border-radius: 6px; font-size: 11px; color: var(--text); cursor: grab; min-width: 0;
        border-left: 3px solid var(--cal-accent); background: color-mix(in srgb, var(--cal-accent) 14%, transparent);
      }
      .cal-chip:active { cursor: grabbing; }
      .cal-chip .t { color: var(--text-dim); font-size: 10px; flex-shrink: 0; font-variant-numeric: tabular-nums; }
      .cal-chip .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
      .cal-chip.allday { border-left-color: transparent; background: var(--cal-accent); color: #fff; }
      .cal-chip.allday .t { display: none; }
      .cal-more { font-size: 10px; color: var(--text-dim); padding: 3px 7px 1px; border-radius: 5px; cursor: pointer; }
      .cal-more:hover { color: var(--text); background: var(--hover); }
      /* ---- week / day view ---- */
      .cal-wv { display: flex; flex-direction: column; height: 100%; }
      .cal-wv-head { display: flex; flex-shrink: 0; border-bottom: 1px solid var(--border); background: var(--bg); position: sticky; top: 0; z-index: 5; }
      .cal-gutter { width: 64px; flex-shrink: 0; }
      .cal-wv-dayhead {
        flex: 1; min-width: 0; text-align: center; padding: 8px 0 7px; cursor: pointer;
        border-left: 1px solid var(--border);
      }
      .cal-wv-dayhead:hover { background: var(--hover); }
      .cal-wv-dayhead .dw { font-size: 10px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .05em; }
      .cal-wv-dayhead .dn { font-size: 15px; color: var(--text); margin-top: 2px; font-variant-numeric: tabular-nums; }
      .cal-wv-dayhead.today .dn { width: 26px; height: 26px; line-height: 26px; margin: 2px auto 0; border-radius: 50%; background: var(--cal-accent); color: #fff; font-weight: 700; }
      .cal-wv-allday { display: flex; flex-shrink: 0; border-bottom: 1px solid var(--border); min-height: 30px; }
      .cal-wv-allday .cal-gutter { font-size: 9.5px; color: var(--text-dim); display: flex; align-items: center; justify-content: flex-end; padding-right: 8px; }
      .cal-ad-cell { flex: 1; min-width: 0; border-left: 1px solid var(--border); padding: 2px 3px; display: flex; flex-direction: column; gap: 2px; }
      .cal-wv-scroll { flex: 1; overflow-y: auto; position: relative; }
      .cal-wv-times { display: flex; }
      .cal-wv-gutter { width: 64px; flex-shrink: 0; }
      .cal-wv-gutter span { display: block; height: 48px; font-size: 10px; color: var(--text-dim); text-align: right; padding: 2px 8px 0 0; font-variant-numeric: tabular-nums; }
      .cal-wv-canvas { flex: 1; display: flex; position: relative; }
      .cal-wv-col { flex: 1; min-width: 0; position: relative; border-left: 1px solid var(--border); }
      .cal-wv-col .hourline { position: absolute; left: 0; right: 0; height: 1px; background: var(--border); pointer-events: none; }
      .cal-wv-col.today-col { background: color-mix(in srgb, var(--cal-accent) 4%, transparent); }
      .cal-ev {
        position: absolute; left: 2px; right: 3px; border-radius: 7px; overflow: hidden;
        background: color-mix(in srgb, var(--cal-accent) 16%, var(--bg));
        border-left: 3px solid var(--cal-accent); padding: 3px 7px;
        font-size: 11px; color: var(--text); cursor: grab; min-height: 20px;
      }
      .cal-ev:active { cursor: grabbing; }
      .cal-ev .et { font-size: 9.5px; color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .cal-ev .el { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cal-nowline { position: absolute; left: 0; right: 0; height: 2px; background: #d93025; z-index: 4; pointer-events: none; }
      .cal-nowline::before { content: ''; position: absolute; left: -4px; top: -3px; width: 8px; height: 8px; border-radius: 50%; background: #d93025; }
      /* ---- event dialog ---- */
      .cal-backdrop { position: fixed; left: 0; top: 0; right: 0; bottom: 0; background: rgba(0,0,0,.4); display: none; align-items: center; justify-content: center; z-index: 70; }
      .cal-dialog {
        background: var(--bg); border: 1px solid var(--border); border-radius: 14px;
        width: 460px; max-width: 92vw; box-shadow: 0 18px 60px rgba(0,0,0,.3);
        padding: 18px 20px; max-height: 88vh; overflow-y: auto;
      }
      .cal-dialog h3 { margin: 0 0 14px; font-size: 15px; color: var(--text); }
      .cal-f { margin-bottom: 12px; }
      .cal-f label { display: block; font-size: 10.5px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 5px; }
      .cal-f input[type="text"], .cal-f textarea, .cal-f input[type="date"], .cal-f input[type="time"], .cal-f select {
        width: 100%; box-sizing: border-box; padding: 8px 11px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--panel); color: var(--text); font-size: 13px; outline: none;
      }
      .cal-f input:focus, .cal-f textarea:focus, .cal-f select:focus { border-color: var(--cal-accent); }
      .cal-f textarea { min-height: 64px; resize: vertical; font-family: inherit; }
      .cal-frow { display: flex; gap: 10px; }
      .cal-frow .cal-f { flex: 1; min-width: 0; }
      .cal-switchrow { display: flex; align-items: center; justify-content: space-between; padding: 4px 0 10px; }
      .cal-switchrow span { font-size: 12.5px; color: var(--text); }
      .cal-switch { position: relative; width: 36px; height: 20px; border-radius: 10px; background: var(--border); cursor: pointer; transition: background .12s ease; flex-shrink: 0; border: none; }
      .cal-switch::after { content: ''; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .12s ease; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
      .cal-switch.on { background: var(--cal-accent); }
      .cal-switch.on::after { left: 18px; }
      .cal-colrow { display: flex; gap: 8px; flex-wrap: wrap; }
      .cal-colpick {
        display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px 5px 6px;
        border: 1px solid var(--border); border-radius: 999px; cursor: pointer; font-size: 12px; color: var(--text);
        background: transparent;
      }
      .cal-colpick.on { border-color: var(--cal-accent); box-shadow: 0 0 0 1px var(--cal-accent) inset; }
      .cal-colpick i { width: 13px; height: 13px; border-radius: 50%; }
      .cal-dialog-actions { display: flex; align-items: center; gap: 8px; margin-top: 16px; }
      .cal-dialog-actions .spacer { flex: 1; }
      .cal-ghost {
        height: 30px; padding: 0 14px; border: 1px solid var(--border); border-radius: 15px;
        background: transparent; color: var(--text); font-size: 12.5px; cursor: pointer;
      }
      .cal-ghost:hover { background: var(--hover); }
      .cal-danger { color: var(--danger) !important; }
      /* ---- event context menu (right-click a chip) ---- */
      .cal-ctx {
        position: fixed; z-index: 80; min-width: 190px; padding: 5px 0; display: none;
        background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
        box-shadow: 0 10px 34px rgba(0,0,0,.22);
      }
      .cal-ctx-item {
        padding: 7px 14px; font-size: 12.5px; color: var(--text); cursor: pointer; white-space: nowrap;
      }
      .cal-ctx-item:hover { background: var(--hover); }
      .cal-ctx-item.danger { color: var(--danger); }
      .cal-ctx-item.danger:hover { background: color-mix(in srgb, var(--danger) 10%, transparent); }
      .cal-ctx-sep { height: 1px; background: var(--border); margin: 5px 0; }
      .cal-ctx-head {
        padding: 5px 14px 7px; font-size: 11px; color: var(--text-dim);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 260px;
      }
      .cal-primary {
        height: 30px; padding: 0 16px; border: none; border-radius: 15px; background: var(--cal-accent);
        color: #fff; font-size: 12.5px; font-weight: 600; cursor: pointer;
      }
      .cal-primary:hover { filter: brightness(1.08); }
      @media print { .cal-side, .cal-topbar { display: none !important; } }
    </style>

    <div class="cal-root">
      <aside class="cal-side">
        <div class="cal-brand"><span class="cal-mark" aria-hidden="true"></span>Calendar</div>
        <button class="cal-new" id="calNewBtn">+ New event</button>
        <div class="cal-mini">
          <div class="cal-mini-head">
            <span class="cal-mini-label" id="miniLabel"></span>
            <span class="cal-mini-nav">
              <button id="miniPrev" title="Previous month" aria-label="Previous month">&lsaquo;</button>
              <button id="miniNext" title="Next month" aria-label="Next month">&rsaquo;</button>
            </span>
          </div>
          <div class="cal-mini-grid" id="miniGrid"></div>
        </div>
        <div class="cal-cals">
          <div class="cal-side-title">Calendars</div>
          <div id="calList"></div>
          <button class="cal-addcal" id="calAddBtn" title="Create a new calendar">
            <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>New calendar
          </button>
        </div>
        <div class="cal-side-foot">
          <div style="display:flex;gap:6px;margin-bottom:8px">
            <button class="cal-ghost" id="calImportBtn" style="height:26px;font-size:11.5px;flex:1">Import</button>
            <button class="cal-ghost" id="calExportBtn" style="height:26px;font-size:11.5px;flex:1">Export</button>
          </div>
          <a href="daybreak://apps">&larr; All apps</a>
        </div>
      </aside>
      <main class="cal-main">
        <div class="cal-topbar">
          <button class="cal-btn" id="todayBtn">Today</button>
          <button class="cal-navbtn" id="prevBtn" title="Previous" aria-label="Previous">&lsaquo;</button>
          <button class="cal-navbtn" id="nextBtn" title="Next" aria-label="Next">&rsaquo;</button>
          <div class="cal-range" id="rangeLabel"></div>
          <div class="cal-views">
            <button data-view="day">Day</button>
            <button data-view="week">Week</button>
            <button data-view="month">Month</button>
          </div>
        </div>
        <div class="cal-body" id="calBody"></div>
      </main>
    </div>

    <div id="calBackdrop" class="cal-backdrop">
      <div class="cal-dialog" role="dialog" aria-label="Event">
        <h3 id="calDlgTitle">New event</h3>
        <div class="cal-f"><label for="dlgTitle">Title</label>
          <input type="text" id="dlgTitle" placeholder="Add a title" spellcheck="false"></div>
        <div class="cal-f"><label>Calendar</label><div class="cal-colrow" id="dlgCals"></div></div>
        <div class="cal-switchrow"><span>All-day event</span><button class="cal-switch" id="dlgAllDay" aria-label="All-day event"></button></div>
        <div class="cal-frow">
          <div class="cal-f"><label for="dlgStartD">Starts</label>
            <input type="date" id="dlgStartD"></div>
          <div class="cal-f" id="dlgStartTimeWrap"><label for="dlgStartT">Time</label>
            <input type="time" id="dlgStartT"></div>
        </div>
        <div class="cal-frow">
          <div class="cal-f"><label for="dlgEndD">Ends</label>
            <input type="date" id="dlgEndD"></div>
          <div class="cal-f" id="dlgEndTimeWrap"><label for="dlgEndT">Time</label>
            <input type="time" id="dlgEndT"></div>
        </div>
        <div class="cal-f"><label for="dlgLoc">Location</label>
          <input type="text" id="dlgLoc" placeholder="Optional" spellcheck="false"></div>
        <div class="cal-f"><label for="dlgNotes">Notes</label>
          <textarea id="dlgNotes" placeholder="Optional"></textarea></div>
        <div class="cal-dialog-actions">
          <button class="cal-ghost cal-danger" id="dlgDelete" style="display:none">Delete event</button>
          <span class="spacer"></span>
          <button class="cal-ghost" id="dlgCancel">Cancel</button>
          <button class="cal-primary" id="dlgSave">Save</button>
        </div>
      </div>
    </div>

    <div id="calCtx" class="cal-ctx"></div>

    <div id="calEditBackdrop" class="cal-backdrop">
      <div class="cal-dialog" role="dialog" aria-label="Calendar">
        <h3 id="calEditTitle">New calendar</h3>
        <div class="cal-f"><label for="calEditName">Name</label>
          <input type="text" id="calEditName" placeholder="Calendar name" spellcheck="false" maxlength="60"></div>
        <div class="cal-f"><label>Color</label><div class="cal-swatches" id="calEditColors"></div></div>
        <div class="cal-dialog-actions">
          <button class="cal-ghost cal-danger" id="calEditDelete" style="display:none">Delete calendar</button>
          <span class="spacer"></span>
          <button class="cal-ghost" id="calEditCancel">Cancel</button>
          <button class="cal-primary" id="calEditSave">Save</button>
        </div>
      </div>
    </div>
  `;

  const script = `
    var API = window.internalAPI;
    var store = { calendars: [], events: [] };
    var hidden = {};
    var state = { view: 'month', anchor: new Date() };
    try {
      var v = localStorage.getItem('calView');
      if (v === 'day' || v === 'week' || v === 'month') state.view = v;
      var a = localStorage.getItem('calAnchor');
      if (a && /^\\d{4}-\\d{2}-\\d{2}$/.test(a)) state.anchor = parseDate(a);
      (JSON.parse(localStorage.getItem('calHidden') || '[]') || []).forEach(function (id) { hidden[id] = true; });
    } catch (e) { /* defaults hold */ }
    function parseDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
    function dstr(d) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function tstr(d) {
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    function startOfWeek(d, weekStartsOn) {
      var s = startOfDay(d);
      var diff = (s.getDay() - weekStartsOn + 7) % 7;
      return addDays(s, -diff);
    }
    // Locale-correct first day of week (US Sunday, most of Europe Monday),
    // with a Monday fallback for engines without Intl week info.
    var WEEK_START = 1;
    try {
      var loc = new Intl.Locale(navigator.language || 'en');
      if (loc && loc.weekInfo && typeof loc.weekInfo.firstDay === 'number') WEEK_START = loc.weekInfo.firstDay % 7;
    } catch (e) { WEEK_START = 1; }
    var DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var DOW_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function dowOrder() {
      var order = [];
      for (var i = 0; i < 7; i++) order.push(DOW_NAMES[(WEEK_START + i) % 7]);
      return order;
    }
    function calById(id) { return store.calendars.find(function (c) { return c.id === id; }) || store.calendars[0] || { id: '', name: 'Calendar', color: '#6d4aff' }; }
    function calColor(id) { return calById(id).color || '#6d4aff'; }
    function visibleEvents() {
      return store.events.filter(function (ev) { return !hidden[ev.calId]; });
    }
    // Events touching a given day. The event end is an EXCLUSIVE instant:
    // an event ending exactly at local midnight belongs to the PREVIOUS
    // day only, so the test is "end > dayStart", not ">=" — a one-day
    // all-day event (start midnight, end next midnight) must paint one
    // cell, not two.
    function eventsOn(dayStart, dayEnd) {
      return visibleEvents().filter(function (ev) { return ev.start < dayEnd && ev.end > dayStart; });
    }
    function fmtTime(ms) {
      var d = new Date(ms);
      return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }
    function fmtDay(ms) {
      var d = new Date(ms);
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    // ---- render dispatch ----
    var body = document.getElementById('calBody');
    function render() {
      try { localStorage.setItem('calView', state.view); localStorage.setItem('calAnchor', dstr(state.anchor)); } catch (e) { /* session-only */ }
      document.querySelectorAll('.cal-views button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === state.view); });
      renderMini();
      renderCalList();
      if (state.view === 'month') renderMonth();
      else if (state.view === 'week') renderWeek(7);
      else renderWeek(1);
    }

    // ---- mini calendar ----
    function renderMini() {
      var label = document.getElementById('miniLabel');
      var grid = document.getElementById('miniGrid');
      var first = new Date(state.anchor.getFullYear(), state.anchor.getMonth(), 1);
      var gridStart = startOfWeek(first, WEEK_START);
      label.textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      var html = dowOrder().map(function (d) { return '<span class="cal-mini-dow">' + d + '</span>'; }).join('');
      var today = dstr(new Date());
      var sel = dstr(state.anchor);
      var evDays = {};
      visibleEvents().forEach(function (ev) {
        var s = startOfDay(new Date(ev.start));
        // Same exclusive-end rule as the views: back off 1 ms so an event
        // ending on a midnight dots only the days it really covers.
        var e = startOfDay(new Date(Math.max(ev.end - 1, ev.start)));
        for (var d = s; d <= e; d = addDays(d, 1)) evDays[dstr(d)] = true;
      });
      for (var i = 0; i < 42; i++) {
        var d = addDays(gridStart, i);
        var ds = dstr(d);
        html += '<button class="cal-mini-day' + (d.getMonth() !== first.getMonth() ? ' dim' : '') +
          (ds === today ? ' today' : '') + (ds === sel ? ' sel' : '') + '" data-date="' + ds + '" title="' + ds + '">' +
          d.getDate() + (evDays[ds] ? '<span class="dot"></span>' : '') + '</button>';
      }
      grid.innerHTML = html;
      grid.querySelectorAll('.cal-mini-day').forEach(function (b) {
        b.addEventListener('click', function () {
          state.anchor = parseDate(b.dataset.date);
          render();
        });
      });
    }

    function shift(dir) {
      if (state.view === 'month') {
        state.anchor = new Date(state.anchor.getFullYear(), state.anchor.getMonth() + dir, 1);
      } else if (state.view === 'week') {
        state.anchor = addDays(state.anchor, 7 * dir);
      } else {
        state.anchor = addDays(state.anchor, dir);
      }
      render();
    }

    // ---- calendar list (visibility toggles + management) ----
    // A click toggles visibility as before; the pencil that appears on
    // hover — and right-clicking the row — opens the calendar editor
    // (rename, recolor, delete), so the user can build their own set of
    // calendars on top of the three defaults.
    function renderCalList() {
      var el = document.getElementById('calList');
      el.innerHTML = store.calendars.map(function (c) {
        return '<div class="cal-calrow' + (hidden[c.id] ? ' off' : '') + '" data-id="' + escapeHtml(c.id) + '">' +
          '<span class="cal-dot" style="background:' + escapeHtml(c.color) + '"></span>' +
          '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escapeHtml(c.name) + '</span>' +
          '<button class="cal-calmenu" data-edit="' + escapeHtml(c.id) + '" title="Edit calendar">&#9998;</button></div>';
      }).join('');
      el.querySelectorAll('.cal-calrow').forEach(function (row) {
        row.addEventListener('click', function (e) {
          if (e.target.closest('.cal-calmenu')) return; // the pencil opens the editor, not a toggle
          var id = row.dataset.id;
          hidden[id] = !hidden[id];
          if (!hidden[id]) delete hidden[id];
          try { localStorage.setItem('calHidden', JSON.stringify(Object.keys(hidden))); } catch (e2) { /* session-only */ }
          render();
        });
        row.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          openCalendarEditor(row.dataset.id);
        });
      });
      el.querySelectorAll('.cal-calmenu').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          openCalendarEditor(btn.getAttribute('data-edit'));
        });
      });
    }

    // ---- calendar editor (create / rename / recolor / delete) ----
    // The dialog writes the WHOLE calendar list back through
    // calendar:saveCalendars: an entry without an id creates a new calendar
    // (the main process mints the id, so events can never orphan), a change
    // to name/color edits in place, and removing an entry deletes the
    // calendar — its events fold into the first surviving one (main.js
    // does the folding; nothing is lost). The last calendar cannot be
    // deleted: the planner needs at least one target.
    var CAL_COLORS = ['#6d4aff', '#1a73e8', '#188038', '#d93025', '#f9ab00', '#ea4aaa'];
    var calEditBackdrop = document.getElementById('calEditBackdrop');
    var calEditCtx = null; // null = create; { id } = edit
    var calEditColor = CAL_COLORS[0];
    function openCalendarEditor(id) {
      var existing = id ? store.calendars.find(function (c) { return c.id === id; }) : null;
      if (id && !existing) return;
      calEditCtx = existing ? { id: existing.id } : null;
      calEditColor = existing ? (existing.color || CAL_COLORS[0]) : CAL_COLORS[store.calendars.length % CAL_COLORS.length];
      document.getElementById('calEditTitle').textContent = existing ? 'Edit calendar' : 'New calendar';
      document.getElementById('calEditName').value = existing ? (existing.name === existing.id ? '' : (existing.name || '')) : '';
      var sw = document.getElementById('calEditColors');
      sw.innerHTML = CAL_COLORS.map(function (c) {
        return '<button class="cal-swatch' + (c === calEditColor ? ' on' : '') + '" data-color="' + c + '" style="background:' + c + '" aria-label="Color ' + c + '"></button>';
      }).join('');
      sw.querySelectorAll('.cal-swatch').forEach(function (b) {
        b.addEventListener('click', function () {
          calEditColor = b.getAttribute('data-color');
          sw.querySelectorAll('.cal-swatch').forEach(function (x) { x.classList.toggle('on', x === b); });
        });
      });
      var del = document.getElementById('calEditDelete');
      del.style.display = existing ? '' : 'none';
      if (existing) {
        var n = store.events.filter(function (ev) { return ev.calId === existing.id; }).length;
        del.textContent = 'Delete calendar';
        del.title = n ? ('Its ' + n + ' event' + (n === 1 ? '' : 's') + ' will move to ' + (store.calendars.find(function (c) { return c.id !== existing.id; }) || { name: 'the first calendar' }).name) : '';
      }
      calEditBackdrop.style.display = 'flex';
      document.getElementById('calEditName').focus();
    }
    function closeCalendarEditor() { calEditBackdrop.style.display = 'none'; calEditCtx = null; }
    function saveCalendarEditor() {
      var name = document.getElementById('calEditName').value.trim() || (calEditCtx ? '' : 'New calendar');
      var list = store.calendars.map(function (c) {
        return (calEditCtx && c.id === calEditCtx.id) ? { id: c.id, name: name || c.name, color: calEditColor } : { id: c.id, name: c.name, color: c.color };
      });
      if (!calEditCtx) list.push({ name: name, color: calEditColor });
      API.saveCalendars(list).then(function (res) {
        if (res && res.ok === false) { showToast('The planner needs at least one calendar'); return; }
        closeCalendarEditor();
        refresh();
      }).catch(function () { showToast('Could not save the calendar'); });
    }
    function deleteCalendarFromEditor() {
      if (!calEditCtx) return;
      if (store.calendars.length <= 1) { showToast('The planner needs at least one calendar'); return; }
      var cur = store.calendars.find(function (c) { return c.id === calEditCtx.id; });
      if (!cur) { closeCalendarEditor(); return; }
      var n = store.events.filter(function (ev) { return ev.calId === cur.id; }).length;
      var target = store.calendars.find(function (c) { return c.id !== cur.id; });
      var msg = n
        ? ('Delete "' + cur.name + '"? Its ' + n + ' event' + (n === 1 ? '' : 's') + ' will move to "' + (target ? target.name : 'the first calendar') + '".')
        : ('Delete the calendar "' + cur.name + '"?');
      if (!window.confirm(msg)) return;
      var list = store.calendars.filter(function (c) { return c.id !== calEditCtx.id; }).map(function (c) { return { id: c.id, name: c.name, color: c.color }; });
      API.saveCalendars(list).then(function (res) {
        if (res && res.ok === false) { showToast('The planner needs at least one calendar'); return; }
        closeCalendarEditor();
        refresh();
      }).catch(function () { showToast('Could not delete the calendar'); });
    }
    document.getElementById('calAddBtn').addEventListener('click', function () { openCalendarEditor(null); });
    document.getElementById('calEditCancel').addEventListener('click', closeCalendarEditor);
    document.getElementById('calEditSave').addEventListener('click', saveCalendarEditor);
    document.getElementById('calEditDelete').addEventListener('click', deleteCalendarFromEditor);
    calEditBackdrop.addEventListener('mousedown', function (e) { if (e.target === calEditBackdrop) closeCalendarEditor(); });
    document.getElementById('calEditName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveCalendarEditor(); }
      if (e.key === 'Escape') closeCalendarEditor();
    });

    // ---- import / export ----
    // The whole planner (calendars + events) as one .json file, through the
    // same native save/open dialogs the Bookmarks and History pages use —
    // the page can never name a path itself. Imports merge: calendars are
    // matched by name and events dedupe, so re-importing a file never
    // doubles anything and nothing already saved is overwritten.
    document.getElementById('calExportBtn').addEventListener('click', function () {
      API.exportData('calendar').then(function (res) {
        if (res && res.ok) showToast('Exported ' + res.count + ' event' + (res.count === 1 ? '' : 's') + ' to ' + basename(res.path));
        else if (res && res.canceled) { /* the user closed the dialog */ }
        else showToast((res && res.error) || 'Export failed');
      }).catch(function () { showToast('Export failed'); });
    });
    document.getElementById('calImportBtn').addEventListener('click', function () {
      API.importData('calendar').then(function (res) {
        if (res && res.ok) showToast('Imported ' + res.imported + ' event' + (res.imported === 1 ? '' : 's') + (res.skipped ? (', skipped ' + res.skipped) : ''));
        else if (res && res.canceled) { /* the user closed the dialog */ }
        else showToast((res && res.error) || 'Import failed');
      }).catch(function () { showToast('Import failed'); });
    });

    // ---- month view ----
    function chipHtml(ev) {
      var allDay = ev.allDay === true;
      var c = calColor(ev.calId);
      var time = allDay ? '' : fmtTime(ev.start);
      return '<div class="cal-chip' + (allDay ? ' allday' : '') + '" draggable="true" data-ev="' + escapeHtml(ev.id) + '" style="border-left-color:' + c + (allDay ? '' : ';background:color-mix(in srgb, ' + c + ' 15%, transparent)') + '" title="' + escapeHtml(ev.title || '(no title)') + (allDay ? ' \u00b7 all day' : ' \u00b7 ' + fmtTime(ev.start) + (ev.end - ev.start > 60 * 1000 ? ' \u2013 ' + fmtTime(ev.end) : '')) + '">' +
        '<span class="t">' + time + '</span><span class="l">' + escapeHtml(ev.title || '(no title)') + '</span></div>';
    }

    function renderMonth() {
      var first = new Date(state.anchor.getFullYear(), state.anchor.getMonth(), 1);
      var gridStart = startOfWeek(first, WEEK_START);
      var today = dstr(new Date());
      var dow = dowOrder();
      var html = '<div class="cal-mv"><div class="cal-mv-dow">' + dow.map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div><div class="cal-mv-grid" id="mvGrid">';
      for (var i = 0; i < 42; i++) {
        var d = addDays(gridStart, i);
        var ds = dstr(d);
        var dayStart = d.getTime();
        var dayEnd = addDays(d, 1).getTime();
        var evs = eventsOn(dayStart, dayEnd);
        html += '<div class="cal-cell' + (d.getMonth() !== first.getMonth() ? ' other' : '') + (ds === today ? ' today' : '') + '" data-date="' + ds + '">' +
          '<span class="cal-num">' + d.getDate() + '</span>';
        evs.sort(function (a, b) { return (a.allDay === b.allDay) ? (a.start - b.start) : ((a.allDay ? 0 : 1) - (b.allDay ? 0 : 1)); });
        var max = 3;
        evs.slice(0, max).forEach(function (ev) { html += chipHtml(ev); });
        if (evs.length > max) html += '<div class="cal-more" data-date="' + ds + '">+' + (evs.length - max) + ' more</div>';
        html += '</div>';
      }
      html += '</div></div>';
      body.innerHTML = html;
      wireChips();
      wireMonthGrid();
      document.getElementById('rangeLabel').textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }

    function wireMonthGrid() {
      body.querySelectorAll('.cal-cell').forEach(function (cell) {
        var ds = cell.dataset.date;
        cell.addEventListener('click', function (e) {
          if (e.target.closest('.cal-chip') || e.target.closest('.cal-more')) return;
          openDialog(null, parseDate(ds), 9 * 60, 10 * 60, false);
        });
        cell.addEventListener('dragover', function (e) {
          if (!draggingEvent) return;
          e.preventDefault();
          cell.classList.add('dropok');
        });
        cell.addEventListener('dragleave', function () { cell.classList.remove('dropok'); });
        cell.addEventListener('drop', function (e) {
          if (!draggingEvent) return;
          e.preventDefault();
          cell.classList.remove('dropok');
          var ev = store.events.find(function (x) { return x.id === draggingEvent; });
          draggingEvent = null;
          if (!ev) return;
          var day = parseDate(ds);
          var dur = ev.end - ev.start;
          var sOld = new Date(ev.start);
          var ns = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sOld.getHours(), sOld.getMinutes()).getTime();
          saveEvent({ id: ev.id, calId: ev.calId, title: ev.title, allDay: ev.allDay, start: ns, end: ns + dur, location: ev.location, notes: ev.notes });
        });
      });
      body.querySelectorAll('.cal-more').forEach(function (m) {
        m.addEventListener('click', function (e) {
          e.stopPropagation();
          state.view = 'day';
          state.anchor = parseDate(m.dataset.date);
          render();
        });
      });
    }

    // ---- week / day view ----
    var HOUR_H = 48;
    function renderWeek(nDays) {
      var dow = dowOrder();
      var today = dstr(new Date());
      var rangeStart = state.view === 'week' ? startOfWeek(state.anchor, WEEK_START) : startOfDay(state.anchor);
      var days = [];
      for (var i = 0; i < nDays; i++) days.push(addDays(rangeStart, i));
      var lastDay = addDays(days[days.length - 1], 1);
      var head = '<div class="cal-gutter"></div>';
      days.forEach(function (d) {
        var ds = dstr(d);
        head += '<div class="cal-wv-dayhead' + (ds === today ? ' today' : '') + '" data-date="' + ds + '">' +
          '<div class="dw">' + DOW_FULL[d.getDay()] + '</div><div class="dn">' + d.getDate() + '</div></div>';
      });
      var allDayCells = days.map(function (d) {
        var evs = eventsOn(d.getTime(), addDays(d, 1).getTime()).filter(function (ev) { return ev.allDay === true; });
        return '<div class="cal-ad-cell" data-date="' + dstr(d) + '">' + evs.map(function (ev) { return chipHtml(ev); }).join('') + '</div>';
      }).join('');
      var gut = '';
      for (var h = 0; h < 24; h++) {
        var hh = (h % 12) || 12;
        gut += '<span>' + (h === 0 ? '' : hh + (h < 12 ? ' AM' : ' PM')) + '</span>';
      }
      var cols = days.map(function (d) {
        var ds = dstr(d);
        var lines = '';
        for (var h2 = 1; h2 < 24; h2++) lines += '<div class="hourline" style="top:' + (h2 * HOUR_H) + 'px"></div>';
        return '<div class="cal-wv-col' + (ds === today ? ' today-col' : '') + '" data-date="' + ds + '">' + lines + '</div>';
      }).join('');
      body.innerHTML =
        '<div class="cal-wv">' +
          '<div class="cal-wv-head">' + head + '</div>' +
          '<div class="cal-wv-allday"><div class="cal-gutter">All day</div>' + allDayCells + '</div>' +
          '<div class="cal-wv-scroll" id="wvScroll">' +
            '<div class="cal-wv-times" style="height:' + (24 * HOUR_H) + 'px">' +
              '<div class="cal-wv-gutter">' + gut + '</div>' +
              '<div class="cal-wv-canvas" id="wvCanvas">' + cols + '</div>' +
            '</div>' +
            '<div class="cal-nowline" id="nowLine" style="display:none"></div>' +
          '</div>' +
        '</div>';
      // Timed events: lane-packed per column so overlaps sit side by side.
      days.forEach(function (d, di) {
        var col = body.querySelectorAll('.cal-wv-col')[di];
        if (!col) return;
        var dayStart = d.getTime(), dayEnd = addDays(d, 1).getTime();
        var evs = eventsOn(dayStart, dayEnd).filter(function (ev) { return ev.allDay !== true; });
        evs.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });
        // Simple lane packing: assign each event the first lane where it
        // does not overlap the lane's last end; lane width splits evenly.
        var lanes = []; // [{ until }] per lane
        var placed = evs.map(function (ev) {
          var lane = -1;
          for (var li = 0; li < lanes.length; li++) {
            if (Math.min(ev.end, dayEnd) > lanes[li].until) { lane = li; break; }
          }
          if (lane === -1) { lanes.push({ until: 0 }); lane = lanes.length - 1; }
          lanes[lane].until = Math.max(lanes[lane].until, Math.min(ev.end, dayEnd));
          return { ev: ev, lane: lane };
        });
        var laneCount = Math.max(1, lanes.length);
        placed.forEach(function (p) {
          var ev = p.ev;
          var top = Math.max(0, Math.floor((ev.start - dayStart) / 60000) / 60 * HOUR_H);
          var bottomRaw = Math.ceil((Math.min(ev.end, dayEnd) - dayStart) / 60000) / 60 * HOUR_H;
          var height = Math.max(20, bottomRaw - top - 1);
          var widthPct = 100 / laneCount;
          var leftPct = widthPct * p.lane;
          var c = calColor(ev.calId);
          var el = document.createElement('div');
          el.className = 'cal-ev';
          el.draggable = true;
          el.dataset.ev = ev.id;
          el.style.top = top + 'px';
          el.style.height = height + 'px';
          el.style.left = 'calc(' + leftPct + '% + 2px)';
          el.style.width = 'calc(' + widthPct + '% - 5px)';
          el.style.borderLeftColor = c;
          el.style.background = 'color-mix(in srgb, ' + c + ' 16%, var(--bg))';
          el.title = (ev.title || '(no title)') + ' · ' + fmtTime(ev.start) + ' – ' + fmtTime(ev.end);
          el.innerHTML = '<div class="el">' + escapeHtml(ev.title || '(no title)') + '</div>' +
            '<div class="et">' + fmtTime(ev.start) + (ev.end - ev.start > 60 * 1000 ? ' – ' + fmtTime(ev.end) : '') + '</div>';
          col.appendChild(el);
        });
      });
      wireChips();
      wireWeekGrid();
      updateNowLine();
      document.getElementById('rangeLabel').textContent = nDays === 1
        ? days[0].toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
        : days[0].toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + ' – ' + days[days.length - 1].toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
      // Scroll to a sensible hour (7 AM, or 90 min before now when today).
      var sc = document.getElementById('wvScroll');
      if (sc) {
        var initTop = 7 * HOUR_H;
        if (days.some(function (d) { return dstr(d) === today; })) {
          var now = new Date();
          initTop = Math.max(0, (now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_H - 90);
        }
        sc.scrollTop = Math.min(initTop, 24 * HOUR_H - sc.clientHeight);
      }
    }

    function wireWeekGrid() {
      body.querySelectorAll('.cal-wv-dayhead').forEach(function (h) {
        h.addEventListener('click', function () {
          state.view = 'day';
          state.anchor = parseDate(h.dataset.date);
          render();
        });
      });
      body.querySelectorAll('.cal-wv-col').forEach(function (col) {
        col.addEventListener('click', function (e) {
          if (e.target.closest('.cal-ev')) return;
          var r = col.getBoundingClientRect();
          var minutes = Math.floor(Math.max(0, e.clientY - r.top) / HOUR_H * 60 / 30) * 30;
          minutes = Math.min(23 * 60 + 30, Math.max(0, minutes));
          var day = parseDate(col.dataset.date);
          var dur = 60;
          openDialog(null, day, minutes, minutes + dur, false);
        });
        col.addEventListener('dragover', function (e) {
          if (!draggingEvent) return;
          e.preventDefault();
        });
        col.addEventListener('drop', function (e) {
          if (!draggingEvent) return;
          e.preventDefault();
          var ev = store.events.find(function (x) { return x.id === draggingEvent; });
          draggingEvent = null;
          if (!ev) return;
          var r = col.getBoundingClientRect();
          var minutes = Math.floor(Math.max(0, e.clientY - r.top) / HOUR_H * 60 / 15) * 15;
          var day = parseDate(col.dataset.date);
          var dur = ev.end - ev.start;
          var ns = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() + minutes * 60000;
          saveEvent({ id: ev.id, calId: ev.calId, title: ev.title, allDay: false, start: ns, end: ns + dur, location: ev.location, notes: ev.notes });
        });
      });
      body.querySelectorAll('.cal-ad-cell').forEach(function (cell) {
        cell.addEventListener('click', function (e) {
          if (e.target.closest('.cal-chip')) return;
          openDialog(null, parseDate(cell.dataset.date), 0, 24 * 60, true);
        });
      });
    }

    // Current-time indicator in week/day views. The line is positioned
    // relative to the SCROLL container (its offsetParent-style anchor), so
    // the per-minute update is one style write — nothing else re-renders.
    function updateNowLine() {
      var line = document.getElementById('nowLine');
      var canvas = document.getElementById('wvCanvas');
      var scrollEl = document.getElementById('wvScroll');
      if (!line || !canvas || !scrollEl) return;
      var now = new Date();
      var ds = dstr(now);
      var col = canvas.querySelector('.cal-wv-col[data-date="' + ds + '"]');
      if (!col) { line.style.display = 'none'; return; }
      var scRect = scrollEl.getBoundingClientRect();
      var canvasRect = canvas.getBoundingClientRect();
      var colRect = col.getBoundingClientRect();
      var mins = now.getHours() * 60 + now.getMinutes();
      line.style.display = 'block';
      line.style.top = (canvasRect.top - scRect.top + mins / 60 * HOUR_H) + 'px';
      line.style.left = (colRect.left - scRect.left) + 'px';
      line.style.right = Math.max(0, scRect.right - colRect.right) + 'px';
    }
    // The now-line repaint owns a timer only while the page is visible —
    // hidden, it stops entirely (a background Calendar tab used to wake
    // every minute to redraw a line nobody could see).
    var nowLineTimer = null;
    function nowLineStart() {
      if (nowLineTimer) return;
      updateNowLine();
      nowLineTimer = setInterval(updateNowLine, 60 * 1000);
    }
    function nowLineStop() {
      if (nowLineTimer) { clearInterval(nowLineTimer); nowLineTimer = null; }
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) nowLineStop(); else nowLineStart();
    });
    nowLineStart();

    // ---- chip wiring (edit + month drag + right-click menu) ----
    var draggingEvent = null;
    function wireChips() {
      body.querySelectorAll('.cal-chip, .cal-ev').forEach(function (chip) {
        var id = chip.dataset.ev;
        chip.addEventListener('click', function (e) {
          e.stopPropagation();
          var ev = store.events.find(function (x) { return x.id === id; });
          if (ev) openDialog(ev);
        });
        chip.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          e.stopPropagation();
          openEventCtx(e.clientX, e.clientY, id);
        });
        chip.addEventListener('dragstart', function (e) {
          draggingEvent = id;
          chip.style.opacity = '.5';
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', 'cal-event:' + id); } catch (err) { /* cosmetic */ }
          }
        });
        chip.addEventListener('dragend', function () {
          chip.style.opacity = '';
          draggingEvent = null;
        });
      });
    }

    // ---- event context menu ----
    // Right-click an event chip anywhere (month, week or day view) and the
    // menu offers Edit, Duplicate and Delete directly — deleting used to be
    // reachable only through the edit dialog, which read as "I cannot
    // delete an event" to anyone who tried the right-click first.
    var calCtx = document.getElementById('calCtx');
    var calCtxEv = '';
    function closeCalCtx() { calCtx.style.display = 'none'; calCtxEv = ''; }
    function openEventCtx(x, y, evId) {
      var ev = store.events.find(function (c) { return c.id === evId; });
      if (!ev) return;
      calCtxEv = evId;
      calCtx.innerHTML =
        '<div class="cal-ctx-head">' + escapeHtml(ev.title || '(no title)') + '</div>' +
        '<div class="cal-ctx-item" data-act="edit">Edit event...</div>' +
        '<div class="cal-ctx-item" data-act="duplicate">Duplicate</div>' +
        '<div class="cal-ctx-sep"></div>' +
        '<div class="cal-ctx-item danger" data-act="delete">Delete event</div>';
      calCtx.querySelectorAll('.cal-ctx-item').forEach(function (item) {
        item.addEventListener('click', function () {
          var act = item.getAttribute('data-act');
          var id = calCtxEv;
          closeCalCtx();
          var cur = store.events.find(function (c) { return c.id === id; });
          if (!cur) return;
          if (act === 'edit') openDialog(cur);
          else if (act === 'delete') API.deleteCalendarEvent(id).then(function () { refresh(); });
          else if (act === 'duplicate') {
            saveEvent({
              calId: cur.calId, title: cur.title, allDay: cur.allDay,
              start: cur.start, end: cur.end, location: cur.location, notes: cur.notes
            });
          }
        });
      });
      calCtx.style.display = 'block';
      var r = calCtx.getBoundingClientRect();
      calCtx.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
      calCtx.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    }
    document.addEventListener('mousedown', function (e) {
      if (calCtx.style.display === 'block' && !calCtx.contains(e.target)) closeCalCtx();
    });
    window.addEventListener('blur', closeCalCtx);

    // ---- event dialog ----
    var backdrop = document.getElementById('calBackdrop');
    var dlg = { id: null, calId: null };
    function calRadioRow(selectedId) {
      return store.calendars.map(function (c) {
        return '<button class="cal-colpick' + (c.id === selectedId ? ' on' : '') + '" data-id="' + escapeHtml(c.id) + '">' +
          '<i style="background:' + escapeHtml(c.color) + '"></i>' + escapeHtml(c.name) + '</button>';
      }).join('');
    }
    function openDialog(ev, day, startMin, endMin, allDay) {
      dlg.id = ev ? ev.id : null;
      dlg.calId = ev ? ev.calId : (store.calendars[0] ? store.calendars[0].id : '');
      var d = day || state.anchor;
      var sd = ev ? new Date(ev.start) : (allDay ? startOfDay(d) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor((startMin || 540) / 60), (startMin || 540) % 60));
      var ed = ev ? new Date(ev.end) : (allDay ? addDays(startOfDay(d), 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor((endMin || 600) / 60), (endMin || 600) % 60));
      document.getElementById('calDlgTitle').textContent = ev ? 'Edit event' : 'New event';
      document.getElementById('dlgTitle').value = ev ? (ev.title || '') : '';
      document.getElementById('dlgCals').innerHTML = calRadioRow(dlg.calId);
      document.querySelectorAll('#dlgCals .cal-colpick').forEach(function (b) {
        b.addEventListener('click', function () {
          dlg.calId = b.dataset.id;
          document.querySelectorAll('#dlgCals .cal-colpick').forEach(function (x) { x.classList.toggle('on', x === b); });
        });
      });
      var ad = ev ? ev.allDay === true : !!allDay;
      document.getElementById('dlgAllDay').classList.toggle('on', ad);
      document.getElementById('dlgStartD').value = dstr(sd);
      document.getElementById('dlgEndD').value = dstr(ad ? new Date(ed.getTime() - 1) : ed);
      document.getElementById('dlgStartT').value = ad ? '' : tstr(sd);
      document.getElementById('dlgEndT').value = ad ? '' : tstr(ed);
      document.getElementById('dlgStartTimeWrap').style.display = ad ? 'none' : '';
      document.getElementById('dlgEndTimeWrap').style.display = ad ? 'none' : '';
      document.getElementById('dlgLoc').value = ev ? (ev.location || '') : '';
      document.getElementById('dlgNotes').value = ev ? (ev.notes || '') : '';
      document.getElementById('dlgDelete').style.display = ev ? '' : 'none';
      backdrop.style.display = 'flex';
      document.getElementById('dlgTitle').focus();
    }
    function closeDialog() { backdrop.style.display = 'none'; dlg.id = null; }
    function readDialog() {
      var ad = document.getElementById('dlgAllDay').classList.contains('on');
      var sd = parseDate(document.getElementById('dlgStartD').value || dstr(state.anchor));
      var edRaw = parseDate(document.getElementById('dlgEndD').value || document.getElementById('dlgStartD').value || dstr(state.anchor));
      var start, end;
      if (ad) {
        start = sd.getTime();
        end = addDays(edRaw, 1).getTime(); // all-day ends at local midnight of the following day
      } else {
        var st = (document.getElementById('dlgStartT').value || '09:00').split(':');
        var et = (document.getElementById('dlgEndT').value || '10:00').split(':');
        start = new Date(sd.getFullYear(), sd.getMonth(), sd.getDate(), +st[0] || 0, +st[1] || 0).getTime();
        end = new Date(edRaw.getFullYear(), edRaw.getMonth(), edRaw.getDate(), +et[0] || 0, +et[1] || 0).getTime();
        if (end <= start) end = start + 60 * 60000;
      }
      return {
        id: dlg.id || undefined,
        calId: dlg.calId,
        title: document.getElementById('dlgTitle').value.trim() || 'Untitled event',
        allDay: ad,
        start: start,
        end: end,
        location: document.getElementById('dlgLoc').value.trim(),
        notes: document.getElementById('dlgNotes').value
      };
    }
    function saveEvent(payload) {
      return API.saveCalendarEvent(payload).then(function () { refresh(); });
    }
    document.getElementById('dlgAllDay').addEventListener('click', function () {
      this.classList.toggle('on');
      var on = this.classList.contains('on');
      document.getElementById('dlgStartTimeWrap').style.display = on ? 'none' : '';
      document.getElementById('dlgEndTimeWrap').style.display = on ? 'none' : '';
      document.getElementById('dlgStartT').value = on ? '' : '09:00';
      document.getElementById('dlgEndT').value = on ? '' : '10:00';
    });
    document.getElementById('dlgSave').addEventListener('click', function () {
      var p = readDialog();
      closeDialog();
      saveEvent(p);
    });
    document.getElementById('dlgCancel').addEventListener('click', closeDialog);
    document.getElementById('dlgDelete').addEventListener('click', function () {
      if (!dlg.id) return;
      var id = dlg.id;
      closeDialog();
      API.deleteCalendarEvent(id).then(function () { refresh(); });
    });
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closeDialog(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeDialog(); closeCalCtx(); if (calEditCtx || calEditBackdrop.style.display === 'flex') closeCalendarEditor(); return; }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (e.key === 't' || e.key === 'T') { goToday(); }
      else if (e.key === 'd' || e.key === 'D') { state.view = 'day'; render(); }
      else if (e.key === 'w' || e.key === 'W') { state.view = 'week'; render(); }
      else if (e.key === 'm' || e.key === 'M') { state.view = 'month'; render(); }
      else if (e.key === 'ArrowLeft') shift(-1);
      else if (e.key === 'ArrowRight') shift(1);
    });

    // ---- toolbar ----
    function goToday() {
      state.anchor = new Date();
      render();
    }
    document.getElementById('miniPrev').addEventListener('click', function () { shift(-1); });
    document.getElementById('miniNext').addEventListener('click', function () { shift(1); });
    document.getElementById('todayBtn').addEventListener('click', goToday);
    document.getElementById('prevBtn').addEventListener('click', function () { shift(-1); });
    document.getElementById('nextBtn').addEventListener('click', function () { shift(1); });
    document.querySelectorAll('.cal-views button').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.dataset.view; render(); });
    });
    document.getElementById('calNewBtn').addEventListener('click', function () {
      openDialog(null, state.anchor, 9 * 60, 10 * 60, false);
    });

    // ---- boot + auto-sync ----
    function refresh() {
      return API.getCalendar().then(function (data) {
        if (data && Array.isArray(data.calendars) && Array.isArray(data.events)) {
          store = data;
          if (!store.calendars.some(function (c) { return c.id === dlg.calId; }) && store.calendars.length) {
            dlg.calId = store.calendars[0].id;
          }
        }
        render();
      });
    }
    onStoreSync('calendar', refresh);
    refresh();
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Calendar — Daybreak</title>
<style>${BASE_STYLE}</style>
</head>
<body>
${body}
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// The Weather app (daybreak://weather, an app in the Apps hub). A full-page
// forecast built on the SAME Open-Meteo IPC the New Tab widget uses — one
// cached main-process request serves both, and the saved places / picked
// location / unit live on the same localStorage keys, so the app and the
// widget are two views of one configuration. The page adds the things a
// widget is too small for: a details grid (pressure, UV, cloud cover, wind
// bearing), a 24-hour strip and a seven-day outlook with range bars.
function weatherPage() {
  const style = `
    html, body { height: 100%; }
    body { overflow-y: auto; }
    .wx-root { max-width: 1080px; margin: 0 auto; padding: 26px 30px 40px; }
    /* ---- top bar ---- */
    .wx-top { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; flex-wrap: wrap; }
    .wx-brand {
      display: flex; align-items: center; gap: 9px; margin-right: auto;
      font-size: 17px; font-weight: 650; color: var(--text); letter-spacing: -.01em;
    }
    .wx-mark {
      width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
      border: 2px solid var(--accent); border-bottom-color: transparent; transform: rotate(-45deg);
    }
    .wx-searchbox { position: relative; }
    .wx-searchbox input[type="search"] {
      width: 250px; padding: 8px 13px; border: 1px solid var(--border); border-radius: 999px;
      background: var(--panel); color: var(--text); font-size: 12.5px; outline: none;
    }
    .wx-searchbox input[type="search"]:focus { border-color: var(--accent); }
    .wx-results {
      display: none; position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 40;
      max-height: 250px; overflow-y: auto; background: var(--bg); border: 1px solid var(--border);
      border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.22); padding: 6px;
    }
    .wx-results.open { display: block; }
    .wx-chipbtn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 34px; min-width: 34px; padding: 0 13px; border: 1px solid var(--border); border-radius: 999px;
      background: var(--panel); color: var(--text); font-size: 12.5px; font-weight: 600; cursor: pointer;
      transition: border-color .1s ease, color .1s ease, background-color .1s ease;
    }
    .wx-chipbtn:hover { border-color: var(--accent); color: var(--accent); }
    .wx-chipbtn svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    /* The refresh button's arrows spin while a fetch is in flight — the
       motion is the only feedback the header gives (the hero swaps to its
       skeleton half a second later, when the fetch actually starts). */
    .wx-chipbtn.wx-refreshing svg { animation: wx-spin .8s linear infinite; }
    @keyframes wx-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    /* ---- saved place chips ---- */
    .wx-places { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 16px; }
    .wx-places:empty { display: none; }
    .wx-placechip {
      display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 6px 0 12px;
      border: 1px solid var(--border); border-radius: 999px; background: var(--panel);
      font-size: 12px; color: var(--text); cursor: pointer; max-width: 260px;
    }
    .wx-placechip:hover { border-color: var(--accent); }
    .wx-placechip.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); font-weight: 600; }
    .wx-placechip .wx-pname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wx-placechip .wx-pdel {
      width: 18px; height: 18px; border: none; border-radius: 50%; background: transparent;
      color: var(--text-dim); font-size: 12px; line-height: 1; cursor: pointer; flex-shrink: 0;
    }
    .wx-placechip .wx-pdel:hover { background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); }
    /* ---- hero ---- */
    .wx-hero {
      border-radius: 18px; padding: 26px 30px 24px; color: #fff; position: relative; overflow: hidden;
      background: linear-gradient(155deg, #3f7fd0 0%, #5f9ad8 45%, #8fbde3 100%);
    }
    body.dark .wx-hero { background: linear-gradient(155deg, #17304e 0%, #21456e 55%, #2c5a88 100%); }
    .wx-hero.is-night { background: linear-gradient(155deg, #232a4d 0%, #2e3a66 55%, #41508a 100%); }
    body.dark .wx-hero.is-night { background: linear-gradient(155deg, #141a33 0%, #1f2748 55%, #2c3762 100%); }
    .wx-hero-loc { font-size: 15px; font-weight: 600; opacity: .96; letter-spacing: -.01em; }
    .wx-hero-upd { font-size: 11px; opacity: .72; margin-top: 3px; }
    .wx-hero-main { display: flex; align-items: center; gap: 26px; margin-top: 18px; flex-wrap: wrap; }
    .wx-hero-icon svg { width: 110px; height: 110px; fill: none; stroke: #fff; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; display: block; filter: drop-shadow(0 2px 6px rgba(0,0,0,.18)); }
    .wx-hero-temp { font-size: 64px; font-weight: 600; letter-spacing: -.03em; line-height: 1; }
    .wx-hero-temp sup { font-size: 26px; font-weight: 500; opacity: .85; }
    .wx-hero-condbox { min-width: 0; }
    .wx-hero-cond { font-size: 16px; font-weight: 600; }
    .wx-hero-hl { font-size: 13px; opacity: .85; margin-top: 4px; }
    .wx-skel-hero { height: 170px; }
    /* ---- details grid ---- */
    .wx-details { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 12px; }
    @media (max-width: 860px) { .wx-details { grid-template-columns: repeat(2, 1fr); } }
    .wx-detail {
      background: var(--panel); border: 1px solid var(--border); border-radius: 13px; padding: 12px 14px; min-width: 0;
    }
    .wx-detail-label { display: flex; align-items: center; gap: 6px; font-size: 10px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; }
    .wx-detail-label svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
    .wx-detail-val { font-size: 17px; font-weight: 600; color: var(--text); margin-top: 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wx-detail-sub { font-size: 10.5px; color: var(--text-dim); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wx-wind-arrow { display: inline-block; transition: none; }
    /* ---- hourly strip ---- */
    .wx-section { margin-top: 18px; }
    .wx-sectitle { font-size: 11px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; margin-bottom: 9px; }
    .wx-hourwrap {
      display: flex; gap: 8px; overflow-x: auto; padding-bottom: 6px; overscroll-behavior-x: contain;
    }
    .wx-hourwrap::-webkit-scrollbar { height: 8px; }
    .wx-hourwrap::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }
    .wx-hourwrap::-webkit-scrollbar-track { background: transparent; }
    .wx-hour {
      flex: 0 0 auto; width: 74px; text-align: center; padding: 11px 4px 10px; border-radius: 12px;
      background: var(--panel); border: 1px solid var(--border); min-width: 0;
    }
    .wx-hour.now { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--panel)); }
    .wx-hour b { display: block; font-size: 10.5px; color: var(--text-dim); font-weight: 600; }
    .wx-hour svg { width: 22px; height: 22px; fill: none; stroke: var(--text); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; margin: 7px 0 6px; }
    .wx-hour i { font-style: normal; font-size: 13px; color: var(--text); font-weight: 600; display: block; }
    .wx-hour span { display: block; font-size: 9.5px; color: var(--text-dim); margin-top: 3px; }
    /* ---- 7-day outlook ---- */
    .wx-weeklist { background: var(--panel); border: 1px solid var(--border); border-radius: 13px; padding: 4px 16px; }
    .wx-wrow { display: flex; align-items: center; gap: 14px; padding: 11px 0; border-top: 1px solid var(--border); font-size: 12.5px; color: var(--text); min-width: 0; }
    .wx-wrow:first-child { border-top: none; }
    .wx-wrow .wx-wday { width: 96px; flex-shrink: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wx-wrow svg { width: 21px; height: 21px; fill: none; stroke: var(--text); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
    .wx-wrow .wx-wpop { width: 44px; flex-shrink: 0; font-size: 10.5px; color: var(--text-dim); text-align: right; font-variant-numeric: tabular-nums; }
    .wx-wrow .wx-wmin { width: 34px; flex-shrink: 0; text-align: right; color: var(--text-dim); font-variant-numeric: tabular-nums; }
    .wx-wrow .wx-wmax { width: 34px; flex-shrink: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
    .wx-wtrack { flex: 1; height: 5px; border-radius: 3px; background: var(--hover); position: relative; min-width: 60px; }
    .wx-wband { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(90deg, #6aa6e0, #e0a33f); }
    .wx-sunrow { display: flex; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
    .wx-suncell {
      flex: 1; min-width: 200px; display: flex; align-items: center; gap: 11px;
      background: var(--panel); border: 1px solid var(--border); border-radius: 13px; padding: 12px 15px;
    }
    .wx-suncell svg { width: 19px; height: 19px; fill: none; stroke: var(--accent); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
    .wx-suncell .wx-sunlabel { font-size: 10px; color: var(--text-dim); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; }
    .wx-suncell .wx-sunval { font-size: 13.5px; color: var(--text); font-weight: 600; margin-top: 2px; }
    /* ---- messages ---- */
    .wx-msgcard {
      background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 26px;
      font-size: 12.5px; color: var(--text-dim); line-height: 1.7; text-align: center;
    }
    .wx-msgcard .wx-actions2 { display: flex; gap: 8px; justify-content: center; margin-top: 12px; }
    .wx-skel i { display: block; height: 10px; border-radius: 5px; background: var(--hover); margin-bottom: 9px; }
    .wx-footnote { margin-top: 22px; font-size: 10.5px; color: var(--text-dim); text-align: center; }
    .wx-footnote a { color: var(--text-dim); }
  `;

  const body = `
    <style>${style}</style>
    <div class="wx-root">
      <header class="wx-top">
        <div class="wx-brand"><span class="wx-mark"></span>Weather</div>
        <div class="wx-searchbox">
          <input type="search" id="wxSearch" placeholder="Search any city worldwide&hellip;" autocomplete="off" aria-label="Search for a city">
          <div class="wx-results" id="wxResults"></div>
        </div>
        <button class="wx-chipbtn" id="wxDetectBtn" title="Use my current location">
          <svg viewBox="0 0 24 24"><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>
          My location
        </button>
        <button class="wx-chipbtn" id="wxUnitBtn" title="Switch between Celsius and Fahrenheit">&deg;C</button>
        <button class="wx-chipbtn" id="wxRefreshBtn" title="Refresh the forecast now">
          <svg viewBox="0 0 24 24"><path d="M20 11.5A8 8 0 1 0 18.9 16"/><path d="M20 4v7.5h-7.5"/></svg>
          Refresh
        </button>
      </header>

      <div class="wx-places" id="wxPlaces"></div>

      <section class="wx-hero" id="wxHero">
        <div class="wx-skel"><i style="width:38%;height:16px"></i><i style="width:64%"></i><i style="width:46%"></i><i style="width:28%"></i></div>
      </section>

      <section class="wx-details" id="wxDetails"></section>

      <section class="wx-section" id="wxHourSection" style="display:none">
        <div class="wx-sectitle">Next 24 hours</div>
        <div class="wx-hourwrap" id="wxHourly"></div>
      </section>

      <section class="wx-section" id="wxWeekSection" style="display:none">
        <div class="wx-sectitle">7-day outlook</div>
        <div class="wx-weeklist" id="wxWeek"></div>
        <div class="wx-sunrow" id="wxSun"></div>
      </section>

      <div class="wx-footnote">Forecast data by <a href="https://open-meteo.com" data-ext>Open-Meteo</a> &middot; refreshed every 10 minutes while this page is open</div>
    </div>
  `;

  const script = `
    // One configuration shared with the New Tab widget: the saved places, the
    // picked one and the unit live in the MAIN process's shared store
    // ('dbWeather', one atomic object) — daybreak:// pages are separate
    // origins, so the old per-page localStorage keys could never carry a
    // city added HERE over to the widget. Both views re-render from the
    // store push, deduped by a signature of the loaded config so this
    // page's own save echo never triggers a second fetch.
    var wx = { locs: [], cur: 0, unit: 'c' };
    var wxLoadedSig = '';
    function wxApplyConf(c) {
      if (!c || typeof c !== 'object') return;
      wx.locs = Array.isArray(c.locs) ? c.locs : [];
      wx.cur = parseInt(c.cur, 10) || 0;
      if (wx.cur >= wx.locs.length) wx.cur = Math.max(0, wx.locs.length - 1);
      wx.unit = c.unit === 'f' ? 'f' : 'c';
    }
    function wxSig() {
      var p = wxCur();
      return wx.unit + '|' + wx.cur + '|' + (p ? p.name + ',' + (Math.round(p.lat * 1000) / 1000) + ',' + (Math.round(p.lon * 1000) / 1000) : '-');
    }

    function wxSave() {
      dbStoreSet('dbWeather', { locs: wx.locs, cur: wx.cur, unit: wx.unit });
    }
    function wxCur() { return wx.locs[wx.cur] || wx.locs[0] || null; }

    // ---- WMO codes → label + icon kind (the same table the widget uses) ----
    function wxLabel(code) {
      var L = { 0:'Clear sky',1:'Mainly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Rime fog',
        51:'Light drizzle',53:'Drizzle',55:'Dense drizzle',56:'Freezing drizzle',57:'Freezing drizzle',
        61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',
        71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',
        80:'Light showers',81:'Showers',82:'Violent showers',85:'Snow showers',86:'Heavy snow showers',
        95:'Thunderstorm',96:'Thunderstorm, hail',99:'Thunderstorm, hail' };
      return L[code] || 'Cloudy';
    }
    function wxKind(code) {
      if (code === 0) return 'clear';
      if (code === 1 || code === 2) return 'partly';
      if (code === 3) return 'cloud';
      if (code === 45 || code === 48) return 'fog';
      if (code >= 51 && code <= 57) return 'drizzle';
      if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
      if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
      if (code >= 95) return 'thunder';
      return 'cloud';
    }
    function wxSvg(kind, day) {
      var sun = '<circle cx="12" cy="12" r="4.2"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>';
      var moon = '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>';
      var cloud = '<path d="M6.5 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 16.5 9a3.9 3.9 0 0 1 1 7.7"/>';
      var drops = function (n) {
        var s = '';
        for (var i = 0; i < n; i++) s += '<path d="M' + (8 + i * 3.6) + ' 19l1-2.4" stroke-width="1.7"/>';
        return s;
      };
      var flakes = '<path d="M8 19.6h.01M11.6 19.6h.01M15.2 19.6h.01" stroke-width="2.4"/>';
      var bolt = '<path d="M12.6 13.5l-2.4 4.2h2.8l-1.6 3.8"/>';
      if (kind === 'clear') return '<svg viewBox="0 0 24 24">' + (day ? sun : moon) + '</svg>';
      if (kind === 'partly') return '<svg viewBox="0 0 24 24">' + (day ? '<circle cx="8.4" cy="7.4" r="2.9"/><path d="M8.4 2.6v1.4M3.6 7.4h-1.4M4.9 3.9l1 1M13.3 3.9l-1 1" stroke-width="1.6"/>' : '<path d="M18.6 8.2a5 5 0 0 1-4.4-4.4A4.6 4.6 0 1 0 18.6 8.2z"/>') + cloud + '</svg>';
      if (kind === 'cloud') return '<svg viewBox="0 0 24 24">' + cloud + '</svg>';
      if (kind === 'fog') return '<svg viewBox="0 0 24 24">' + cloud + '<path d="M5 20.2h14M7 22h10" stroke-width="1.6"/></svg>';
      if (kind === 'drizzle') return '<svg viewBox="0 0 24 24">' + cloud + drops(3) + '</svg>';
      if (kind === 'rain') return '<svg viewBox="0 0 24 24">' + cloud + '<path d="M8 18.6l1.4-3.4M12 20l1.4-3.4M16 18.6l1.4-3.4" stroke-width="1.7"/></svg>';
      if (kind === 'snow') return '<svg viewBox="0 0 24 24">' + cloud + flakes + '</svg>';
      if (kind === 'thunder') return '<svg viewBox="0 0 24 24">' + cloud + bolt + '</svg>';
      return '<svg viewBox="0 0 24 24">' + cloud + '</svg>';
    }
    // Small line icons for the details tiles.
    function wxTileIcon(kind) {
      var icons = {
        thermo: '<svg viewBox="0 0 24 24"><path d="M10 4a2 2 0 0 1 4 0v9.2a4.5 4.5 0 1 1-4 0z"/><path d="M12 8v6"/></svg>',
        drop: '<svg viewBox="0 0 24 24"><path d="M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/></svg>',
        wind: '<svg viewBox="0 0 24 24"><path d="M3 8.5h10.5a2.8 2.8 0 1 0-2.8-2.8M3 12.5h15.5a2.8 2.8 0 1 1-2.8 2.8M3 16.5h7.5"/></svg>',
        gauge: '<svg viewBox="0 0 24 24"><path d="M4.5 15.5a8 8 0 1 1 15 0"/><path d="M12 14l3.5-4.5"/><circle cx="12" cy="15.5" r="1.6"/></svg>',
        umbrella: '<svg viewBox="0 0 24 24"><path d="M12 3.5a9 9 0 0 1 9 8.5H3a9 9 0 0 1 9-8.5z"/><path d="M12 12v6.2a2.3 2.3 0 0 1-4.6 0"/></svg>',
        cloud: '<svg viewBox="0 0 24 24"><path d="M6.5 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 16.5 9a3.9 3.9 0 0 1 1 7.7z"/></svg>',
        uv: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/></svg>',
        sunrise: '<svg viewBox="0 0 24 24"><path d="M5 16a7 7 0 0 1 14 0"/><path d="M12 4v3M5.5 8l1.6 1.6M18.5 8l-1.6 1.6M3 19.5h18"/></svg>',
        sunset: '<svg viewBox="0 0 24 24"><path d="M5 16a7 7 0 0 1 14 0"/><path d="M12 8V5M5.5 8l1.6 1.6M18.5 8l-1.6 1.6M3 19.5h18"/></svg>'
      };
      return icons[kind] || '';
    }
    function wxCompass(deg) {
      var names = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
      return names[Math.round((Number(deg) || 0) / 22.5) % 16] || '';
    }
    function wxClock(iso) {
      if (!iso) return '\\u2014';
      var h = parseInt(String(iso).slice(11, 13), 10);
      var m = String(iso).slice(14, 16);
      if (isNaN(h)) return '\\u2014';
      var ampm = h >= 12 ? 'PM' : 'AM';
      var h12 = h % 12; if (h12 === 0) h12 = 12;
      return h12 + ':' + m + ' ' + ampm;
    }
    function wxClock12(hhmm) {
      var h = parseInt(String(hhmm).slice(0, 2), 10);
      var m = String(hhmm).slice(3, 5);
      var ampm = h >= 12 ? 'PM' : 'AM';
      var h12 = h % 12; if (h12 === 0) h12 = 12;
      return h12 + ':' + m + ' ' + ampm;
    }
    function degSym() { return wx.unit === 'f' ? '\\u00b0F' : '\\u00b0C'; }
    function windUnit() { return wx.unit === 'f' ? 'mph' : 'km/h'; }

    // ---- render ----
    function wxSkeleton() {
      document.getElementById('wxHero').innerHTML = '<div class="wx-skel"><i style="width:38%;height:16px"></i><i style="width:64%"></i><i style="width:46%"></i><i style="width:28%"></i></div>';
    }
    function wxError(msg) {
      document.getElementById('wxHero').className = 'wx-hero';
      document.getElementById('wxHero').innerHTML =
        '<div class="wx-msgcard" style="background:transparent;border:none;padding:6px 0;color:#fff">' + escapeHtml(msg) +
        '<div class="wx-actions2">' +
        '<button class="wx-chipbtn" id="wxRetry" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.4);color:#fff">Retry</button>' +
        '<button class="wx-chipbtn" id="wxErrPick" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.4);color:#fff">Search a city</button>' +
        '</div></div>';
      document.getElementById('wxRetry').addEventListener('click', wxLoad);
      document.getElementById('wxErrPick').addEventListener('click', function () { focusSearch(); });
    }
    function wxClear() {
      document.getElementById('wxDetails').innerHTML = '';
      document.getElementById('wxHourSection').style.display = 'none';
      document.getElementById('wxWeekSection').style.display = 'none';
    }

    function renderWeather(data) {
      var c = data && data.current;
      if (!c) { wxError('Weather is not available for this place right now.'); return; }
      var kind = wxKind(c.weather_code);
      var day = c.is_day !== 0;
      var hero = document.getElementById('wxHero');
      hero.className = 'wx-hero' + (day ? '' : ' is-night');
      var upd = 'Updated ' + new Date(String(c.time || '')).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      var hi = data.daily && data.daily.temperature_2m_max ? Math.round(data.daily.temperature_2m_max[0]) : Math.round(c.temperature_2m);
      var lo = data.daily && data.daily.temperature_2m_min ? Math.round(data.daily.temperature_2m_min[0]) : Math.round(c.temperature_2m);
      hero.innerHTML =
        '<div class="wx-hero-loc">' + escapeHtml(wxCur() ? wxCur().name : '') + '</div>' +
        '<div class="wx-hero-upd">' + escapeHtml(upd) + '</div>' +
        '<div class="wx-hero-main">' +
          '<span class="wx-hero-icon">' + wxSvg(kind, day) + '</span>' +
          '<span class="wx-hero-temp">' + Math.round(c.temperature_2m) + '<sup>' + degSym() + '</sup></span>' +
          '<span class="wx-hero-condbox"><span class="wx-hero-cond">' + escapeHtml(wxLabel(c.weather_code)) + '</span>' +
          '<span class="wx-hero-hl" style="display:block">H ' + hi + '&deg; &middot; L ' + lo + '&deg; &middot; Feels like ' + Math.round(c.apparent_temperature) + '&deg;</span></span>' +
        '</div>';

      // Details grid: eight tiles. Every value is guarded — the enriched
      // fields arrive together, but a degraded upstream answer must never
      // throw mid-render.
      var num = function (v, f) { return (typeof v === 'number' && isFinite(v)) ? f(v) : '\\u2014'; };
      var windDeg = typeof c.wind_direction_10m === 'number' ? c.wind_direction_10m : null;
      var tiles = [
        { icon: 'thermo', label: 'Feels like', val: num(c.apparent_temperature, function (v) { return Math.round(v) + '&deg;'; }), sub: 'Wind chill included' },
        { icon: 'drop', label: 'Humidity', val: num(c.relative_humidity_2m, function (v) { return Math.round(v) + '%'; }), sub: 'Relative humidity' },
        { icon: 'wind', label: 'Wind', val: num(c.wind_speed_10m, function (v) { return Math.round(v) + ' ' + windUnit(); }),
          sub: windDeg !== null ? wxCompass(windDeg) + ' <span class="wx-wind-arrow" style="display:inline-block;transform:rotate(' + Math.round(windDeg) + 'deg)">&uarr;</span>' : '' },
        { icon: 'gauge', label: 'Pressure', val: num(c.surface_pressure, function (v) { return Math.round(v) + ' hPa'; }), sub: 'Surface pressure' },
        { icon: 'umbrella', label: 'Precipitation', val: num(c.precipitation, function (v) { return v.toFixed(1) + ' mm'; }), sub: 'In the last hour' },
        { icon: 'cloud', label: 'Cloud cover', val: num(c.cloud_cover, function (v) { return Math.round(v) + '%'; }), sub: 'Of the sky' },
        { icon: 'uv', label: 'UV index', val: data.daily && data.daily.uv_index_max ? num(data.daily.uv_index_max[0], function (v) { return (Math.round(v * 10) / 10).toString(); }) : '\\u2014',
          sub: uvWord(data.daily && data.daily.uv_index_max ? data.daily.uv_index_max[0] : null) },
        { icon: 'umbrella', label: 'Rain chance', val: data.daily && data.daily.precipitation_probability_max ? num(data.daily.precipitation_probability_max[0], function (v) { return Math.round(v) + '%'; }) : '\\u2014', sub: 'Peak today' }
      ];
      var dhtml = '';
      for (var t = 0; t < tiles.length; t++) {
        dhtml += '<div class="wx-detail"><div class="wx-detail-label">' + wxTileIcon(tiles[t].icon) + escapeHtml(tiles[t].label) + '</div>' +
          '<div class="wx-detail-val">' + tiles[t].val + '</div>' +
          '<div class="wx-detail-sub">' + tiles[t].sub + '</div></div>';
      }
      document.getElementById('wxDetails').innerHTML = dhtml;

      // ---- next 24 hours ----
      try {
        var times = data.hourly && data.hourly.time ? data.hourly.time : [];
        var idx = times.indexOf(String(c.time || ''));
        if (idx < 0) { for (var q = 0; q < times.length; q++) { if (times[q] > String(c.time || '')) { idx = q; break; } } }
        if (idx >= 0) {
          var cells = '';
          var end = Math.min(times.length, idx + 24);
          for (var i = idx; i < end; i++) {
            var hhmm = String(times[i]).slice(11, 16);
            var pop = data.hourly.precipitation_probability ? data.hourly.precipitation_probability[i] : null;
            cells += '<div class="wx-hour' + (i === idx ? ' now' : '') + '"><b>' + escapeHtml(i === idx ? 'Now' : wxClock12(hhmm)) + '</b>' +
              wxSvg(wxKind(data.hourly.weather_code[i]), 1) +
              '<i>' + Math.round(data.hourly.temperature_2m[i]) + '&deg;</i>' +
              (pop !== null && pop !== undefined ? '<span>' + Math.round(pop) + '%</span>' : '<span>&nbsp;</span>') +
              '</div>';
          }
          document.getElementById('wxHourly').innerHTML = cells;
          document.getElementById('wxHourSection').style.display = '';
        }
      } catch (e) { /* strip stays hidden */ }

      // ---- seven days with range bars ----
      try {
        var dts = data.daily.time || [];
        var mins = data.daily.temperature_2m_min || [];
        var maxs = data.daily.temperature_2m_max || [];
        var weekMin = Math.min.apply(null, mins), weekMax = Math.max.apply(null, maxs);
        var span = Math.max(1, weekMax - weekMin);
        var names = ['Today', 'Tomorrow'];
        var rows = '';
        for (var d = 0; d < Math.min(7, dts.length); d++) {
          var dn = d < names.length ? names[d] : new Date(dts[d] + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
          var l = Math.max(0, (mins[d] - weekMin) / span * 100);
          var w = Math.max(8, (maxs[d] - mins[d]) / span * 100);
          var popD = data.daily.precipitation_probability_max ? data.daily.precipitation_probability_max[d] : null;
          rows += '<div class="wx-wrow"><span class="wx-wday">' + escapeHtml(dn) + '</span>' +
            wxSvg(wxKind(data.daily.weather_code[d]), 1) +
            '<span class="wx-wpop">' + (popD !== null && popD !== undefined ? Math.round(popD) + '%' : '') + '</span>' +
            '<span class="wx-wmin">' + Math.round(mins[d]) + '&deg;</span>' +
            '<span class="wx-wtrack"><span class="wx-wband" style="left:' + l.toFixed(1) + '%;width:' + w.toFixed(1) + '%"></span></span>' +
            '<span class="wx-wmax">' + Math.round(maxs[d]) + '&deg;</span></div>';
        }
        document.getElementById('wxWeek').innerHTML = rows;
        document.getElementById('wxWeekSection').style.display = '';
        var sun = '';
        if (data.daily.sunrise && data.daily.sunrise[0]) {
          sun += '<div class="wx-suncell">' + wxTileIcon('sunrise') + '<div><div class="wx-sunlabel">Sunrise</div><div class="wx-sunval">' + escapeHtml(wxClock(data.daily.sunrise[0])) + '</div></div></div>';
        }
        if (data.daily.sunset && data.daily.sunset[0]) {
          sun += '<div class="wx-suncell">' + wxTileIcon('sunset') + '<div><div class="wx-sunlabel">Sunset</div><div class="wx-sunval">' + escapeHtml(wxClock(data.daily.sunset[0])) + '</div></div></div>';
        }
        document.getElementById('wxSun').innerHTML = sun;
      } catch (e2) { /* week stays hidden */ }
    }
    function uvWord(v) {
      if (typeof v !== 'number' || !isFinite(v)) return '';
      if (v < 3) return 'Low';
      if (v < 6) return 'Moderate';
      if (v < 8) return 'High';
      if (v < 11) return 'Very high';
      return 'Extreme';
    }

    function wxLoad() {
      var loc = wxCur();
      if (!loc) { wxDetect(false); return; }
      wxLoadedSig = wxSig(); // dedupes the store echo against this very fetch
      wxClear();
      wxSkeleton();
      window.internalAPI.weatherCurrent(loc.lat, loc.lon, wx.unit).then(function (res) {
        if (res && res.ok) renderWeather(res.data);
        else wxError('Weather is not available right now \\u2014 check the connection.');
      }).catch(function () { wxError('Weather is not available right now \\u2014 check the connection.'); });
    }

    function wxDetect(openSearchAfter) {
      wxClear();
      var hero = document.getElementById('wxHero');
      hero.className = 'wx-hero';
      hero.innerHTML = '<div class="wx-msgcard" style="background:transparent;border:none;padding:6px 0;color:#fff">Detecting your location&hellip;</div>';
      window.internalAPI.weatherLocate().then(function (res) {
        if (res && res.ok && res.place) {
          var hit = wx.locs.findIndex(function (l) { return Math.abs(l.lat - res.place.lat) < 0.05 && Math.abs(l.lon - res.place.lon) < 0.05; });
          if (hit === -1) { wx.locs.push(res.place); hit = wx.locs.length - 1; }
          wx.cur = hit;
          wxSave();
          renderPlaces();
          wxLoad();
        } else {
          wxError('Could not detect your location automatically. Search for your city above.');
          if (openSearchAfter) focusSearch();
        }
      }).catch(function () {
        wxError('Could not detect your location automatically. Search for your city above.');
        if (openSearchAfter) focusSearch();
      });
    }

    // ---- saved place chips ----
    function renderPlaces() {
      var el = document.getElementById('wxPlaces');
      var html = '';
      wx.locs.forEach(function (l, i) {
        html += '<span class="wx-placechip' + (i === wx.cur ? ' active' : '') + '" data-i="' + i + '" title="' + escapeHtml(l.name) + '">' +
          '<span class="wx-pname">' + escapeHtml(l.name) + '</span>' +
          '<button class="wx-pdel" data-del="' + i + '" title="Remove">&times;</button></span>';
      });
      el.innerHTML = html;
      el.querySelectorAll('.wx-placechip').forEach(function (chip) {
        chip.addEventListener('click', function (e) {
          if (e.target.closest('.wx-pdel')) return;
          wx.cur = parseInt(chip.getAttribute('data-i'), 10) || 0;
          wxSave();
          renderPlaces();
          wxLoad();
        });
      });
      el.querySelectorAll('.wx-pdel').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var i = parseInt(btn.getAttribute('data-del'), 10);
          wx.locs.splice(i, 1);
          if (wx.cur >= wx.locs.length) wx.cur = Math.max(0, wx.locs.length - 1);
          wxSave();
          renderPlaces();
          if (!wx.locs.length) wxDetect(false);
          else wxLoad();
        });
      });
    }

    // ---- city search (dropdown under the header field, debounced) ----
    var searchTimer = null;
    function focusSearch() {
      var inp = document.getElementById('wxSearch');
      if (inp) { inp.focus(); }
    }
    function closeResults() {
      document.getElementById('wxResults').classList.remove('open');
    }
    function wxSearch(q) {
      var box = document.getElementById('wxResults');
      if (!q) { box.classList.remove('open'); return; }
      box.innerHTML = '<div class="ctx-item" style="color:var(--text-dim)">Searching&hellip;</div>';
      box.classList.add('open');
      window.internalAPI.weatherGeocode(q).then(function (res) {
        if (!box.isConnected) return;
        var list = res && res.ok && Array.isArray(res.results) ? res.results : [];
        if (!list.length) { box.innerHTML = '<div class="ctx-item" style="color:var(--text-dim)">No place found for "' + escapeHtml(q) + '"</div>'; return; }
        box.innerHTML = list.map(function (r, i) {
          var sub = [r.admin1, r.country].filter(Boolean).join(', ');
          return '<div class="ctx-item" data-ri="' + i + '"><b>' + escapeHtml(r.name) + '</b>' +
            (sub ? ' <span style="color:var(--text-dim);font-size:11px">\\u00b7 ' + escapeHtml(sub) + '</span>' : '') + '</div>';
        }).join('');
        box.querySelectorAll('[data-ri]').forEach(function (row) {
          row.addEventListener('click', function () {
            var r = list[parseInt(row.getAttribute('data-ri'), 10)];
            if (!r) return;
            var place = { name: r.name + (r.country ? ', ' + r.country : ''), lat: r.latitude, lon: r.longitude };
            var hit = wx.locs.findIndex(function (l) { return Math.abs(l.lat - place.lat) < 0.05 && Math.abs(l.lon - place.lon) < 0.05; });
            if (hit === -1) { wx.locs.push(place); hit = wx.locs.length - 1; }
            wx.cur = hit;
            wxSave();
            document.getElementById('wxSearch').value = '';
            closeResults();
            renderPlaces();
            wxLoad();
          });
        });
      }).catch(function () {
        if (box.isConnected) box.innerHTML = '<div class="ctx-item" style="color:var(--text-dim)">Search is not available right now</div>';
      });
    }

    // ---- wiring ----
    document.getElementById('wxUnitBtn').textContent = wx.unit === 'c' ? '\\u00b0C' : '\\u00b0F';
    document.getElementById('wxUnitBtn').addEventListener('click', function () {
      wx.unit = wx.unit === 'c' ? 'f' : 'c';
      wxSave();
      this.textContent = wx.unit === 'c' ? '\\u00b0C' : '\\u00b0F';
      wxLoad();
    });
    document.getElementById('wxDetectBtn').addEventListener('click', function () { wxDetect(false); });
    // Manual refresh: re-fetch right now (bypassing the ten-minute cadence)
    // with a spinning indicator for as long as the fetch is in flight, so
    // the user always has a visible way to pull the latest forecast.
    var wxRefreshing = false;
    document.getElementById('wxRefreshBtn').addEventListener('click', function () {
      if (wxRefreshing) return;
      if (!wxCur()) { wxDetect(false); return; }
      wxRefreshing = true;
      this.classList.add('wx-refreshing');
      var done = function () {
        wxRefreshing = false;
        var btn = document.getElementById('wxRefreshBtn');
        if (btn) btn.classList.remove('wx-refreshing');
      };
      var loc = wxCur();
      wxClear();
      wxSkeleton();
      window.internalAPI.weatherCurrent(loc.lat, loc.lon, wx.unit).then(function (res) {
        done();
        if (res && res.ok) renderWeather(res.data);
        else wxError('Weather is not available right now \\u2014 check the connection.');
      }).catch(function () {
        done();
        wxError('Weather is not available right now \\u2014 check the connection.');
      });
    });
    document.getElementById('wxSearch').addEventListener('input', function () {
      if (searchTimer) clearTimeout(searchTimer);
      var val = this.value.trim();
      searchTimer = setTimeout(function () { wxSearch(val); }, 380);
    });
    document.getElementById('wxSearch').addEventListener('keydown', function (e) { if (e.key === 'Escape') closeResults(); });
    document.addEventListener('mousedown', function (e) {
      if (!e.target.closest('.wx-searchbox')) closeResults();
    });
    window.addEventListener('blur', closeResults);

    // Refresh on a ten-minute cadence while the page is actually visible —
    // a backgrounded Weather tab fetches nothing, and the shared main-process
    // cache makes a burst of tabs cost one upstream request.
    setInterval(function () {
      if (document.hidden || !wxCur()) return;
      wxLoad();
    }, 10 * 60 * 1000);

    // The New Tab widget (another document) changed the shared config — a
    // place added there, a unit flip, a re-pick — lands here with the new
    // value; the page re-renders its place list and re-fetches (skipped
    // when the echo merely repeats what this page just loaded).
    document.addEventListener('dbstore', function (e) {
      if (!e.detail || e.detail.key !== 'dbWeather') return;
      wxApplyConf(e.detail.value);
      renderPlaces();
      if (wxSig() !== wxLoadedSig) wxLoad();
    });
    dbStoreGet('dbWeather', function (v) {
      if (v) wxApplyConf(v);
      else {
        // One-time upgrade: the per-page localStorage keys an older build
        // used move into the shared store, so the New Tab widget sees them.
        try {
          var legacy = {
            locs: JSON.parse(localStorage.getItem('nbWxLocs') || '[]'),
            cur: parseInt(localStorage.getItem('nbWxCur') || '0', 10) || 0,
            unit: localStorage.getItem('nbWxUnit') === 'f' ? 'f' : 'c'
          };
          if (Array.isArray(legacy.locs) && legacy.locs.length) { wxApplyConf(legacy); dbStoreSet('dbWeather', legacy); }
        } catch (e2) { /* nothing to migrate */ }
      }
      try {
        localStorage.removeItem('nbWxLocs');
        localStorage.removeItem('nbWxCur');
        localStorage.removeItem('nbWxUnit');
      } catch (e3) { /* cosmetic */ }
      // The initial fetch waits for the config on purpose: a first-run
      // detection must never race the saved place list another page holds.
      if (!wxCur()) wxDetect(true);
      else if (wxSig() !== wxLoadedSig) wxLoad();
      renderPlaces();
    });
    renderPlaces();
  `;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Weather — Daybreak</title>
<style>${BASE_STYLE}</style>
</head>
<body>
${body}
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// ---------------- time (daybreak://time, an app in the Apps hub) ----------
// The Time app: a hero clock (analog + digital), world clocks the user adds
// (real IANA time zones rendered through Intl, so daylight-saving is always
// right and nothing is hard-coded), and reminders. Reminders live in the
// MAIN process (reminders.json through the time:reminders:* IPC) so one
// fires a system notification at its time even if no Time page is open —
// the page only edits and displays them, the scheduling is main-side. The
// world-clock list is page-local (localStorage), like the New Tab tiles.
// Clocks tick once per second but ONLY while the page is visible: a
// backgrounded Time tab freezes its timer (Chromium throttles it anyway)
// and resyncs from Date.now() on return, so no drift and no hidden CPU.
function timePage() {
  const style = `
    /* ---- hero clock ----
       A glassy gradient panel, not a bare row: the clock (analog dial or
       flip board — the user picks, and the choice is shared with the New
       Tab's Time widget) sits on a soft radial wash with the date and the
       time-zone chip beside it. The analog hands are CSS-transformed SVG
       groups, so a transition glides them — the second hand lands each
       second with a springy mechanical tick instead of jumping. */
    .tm-hero {
      position:relative; display:flex; align-items:center; gap:30px; flex-wrap:wrap;
      margin:0 20px 16px; padding:22px 26px; border-radius:14px;
      border:1px solid var(--border);
      background:
        radial-gradient(120% 140% at 18% 8%, color-mix(in srgb, var(--accent) 9%, transparent), transparent 55%),
        radial-gradient(110% 130% at 88% 92%, color-mix(in srgb, var(--accent) 6%, transparent), transparent 50%),
        var(--panel);
    }
    .tm-face { flex-shrink:0; }
    .tm-face svg { width:184px; height:184px; display:block; }
    .tm-digital { min-width:0; }
    .tm-date { font-size:14px; color:var(--text); margin-top:2px; font-weight:600; }
    .tm-zone {
      display:inline-flex; align-items:center; gap:6px; margin-top:10px;
      font-size:11px; color:var(--text-dim); background:var(--hover);
      border-radius:999px; padding:4px 11px; max-width:100%;
    }
    .tm-zone svg { width:11px; height:11px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; flex-shrink:0; }
    .tm-zone span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    /* ---- style switch (Analog / Flip) ----
       A compact segmented pill in the hero's top-right corner. The choice
       persists in localStorage and both the app and the home widget react
       to it — here immediately, there through the storage event. */
    .tm-styleseg {
      position:absolute; top:14px; right:14px; display:flex; padding:2px; gap:2px;
      background:var(--bg); border:1px solid var(--border); border-radius:999px;
    }
    .tm-segbtn {
      border:none; background:transparent; color:var(--text-dim); cursor:pointer;
      font-size:11.5px; font-weight:600; padding:4px 13px; border-radius:999px;
      display:inline-flex; align-items:center; gap:5px;
      transition:background-color .12s ease, color .12s ease;
    }
    .tm-segbtn svg { width:11px; height:11px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
    .tm-segbtn.active { background:var(--accent); color:#fff; }
    .tm-segbtn:not(.active):hover { color:var(--text); background:var(--hover); }
    /* ---- the flip clock (app scale) ----
       Six cards — HH:MM:SS — split-flap style: each card's top half swings
       down when its digit changes, over a card that reads as a physical
       tile (gradient face, hairline seam, soft drop shadow). Seconds flip
       every second; hour and minute flip when they change. */
    .tm-flipwrap { display:flex; flex-direction:column; gap:10px; min-width:0; }
    .tm-flipclock { display:flex; align-items:center; gap:7px; }
    .fk { display:flex; align-items:center; gap:5px; flex-shrink:0; }
    .fk-card {
      position:relative; width:56px; height:80px; border-radius:9px; perspective:340px;
      background:linear-gradient(180deg, color-mix(in srgb, var(--text) 9%, var(--panel)), color-mix(in srgb, var(--text) 3%, var(--panel)));
      border:1px solid var(--border); box-shadow:0 2px 6px rgba(0,0,0,.14);
      font-size:44px;
    }
    .fk-half { position:absolute; left:0; right:0; height:50%; overflow:hidden; }
    .fk-half span {
      position:absolute; left:0; right:0; height:200%; display:flex; align-items:center; justify-content:center;
      font-weight:650; color:var(--text); font-variant-numeric:tabular-nums; letter-spacing:-.02em;
      font-family:system-ui, -apple-system, 'Segoe UI', sans-serif;
    }
    .fk-top { top:0; border-radius:8px 8px 0 0; } .fk-top span { top:0; }
    .fk-bot { bottom:0; border-radius:0 0 8px 8px; } .fk-bot span { bottom:0; }
    .fk-top::after { content:''; position:absolute; left:0; right:0; bottom:0; height:1px; background:rgba(0,0,0,.30); }
    body.dark .fk-top::after { background:rgba(0,0,0,.5); }
    .fk-ftop, .fk-fbot { backface-visibility:hidden; }
    .fk-ftop { z-index:2; transform-origin:50% 100%; }
    .fk-fbot { z-index:2; transform-origin:50% 0%; }
    .fk-colon { font-size:40px; font-weight:650; color:var(--text-dim); padding-bottom:4px; font-variant-numeric:tabular-nums; }
    .fk-card, .fk-half span { line-height:1; }
    .tm-flipmeta { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .tm-ampmchip {
      font-size:10.5px; font-weight:700; letter-spacing:.08em; color:var(--accent);
      border:1px solid color-mix(in srgb, var(--accent) 45%, transparent); border-radius:999px;
      padding:2.5px 9px; white-space:nowrap;
    }
    .tm-flipdate { font-size:13px; color:var(--text); font-weight:600; }
    /* ---- world clocks ---- */
    .tm-addrow { display:flex; gap:8px; padding:0 20px 14px; flex-wrap:wrap; }
    .tm-addrow select, .tm-form select, .tm-form input[type="datetime-local"] {
      height:32px; padding:0 10px; border:1px solid var(--border); border-radius:8px;
      background:var(--bg); color:var(--text); font-size:12.5px; outline:none;
    }
    .tm-addrow select:focus, .tm-form input:focus, .tm-form select:focus { border-color:var(--accent); }
    .tm-wrow { display:flex; align-items:center; gap:16px; padding:12px 20px; border-top:1px solid var(--border); transition:background-color .12s ease; }
    .tm-wrow:hover { background:var(--hover); }
    .tm-wdial { flex-shrink:0; width:34px; height:34px; }
    .tm-wdial svg { width:34px; height:34px; display:block; }
    .tm-wcity { flex:1; min-width:0; }
    .tm-wcity .tm-wname { font-size:13.5px; font-weight:600; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .tm-wcity .tm-wsub { font-size:10.5px; color:var(--text-dim); margin-top:2px; }
    .tm-wtime { font-size:20px; font-weight:600; color:var(--text); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .tm-wtime .tm-wsec { font-size:11.5px; color:var(--text-dim); font-weight:500; }
    .tm-wdiff { font-size:10.5px; color:var(--text-dim); white-space:nowrap; min-width:72px; text-align:right; }
    /* ---- reminders ---- */
    .tm-form { display:flex; gap:8px; padding:0 20px 14px; flex-wrap:wrap; align-items:center; }
    .tm-form input[type="text"] { flex:1; min-width:180px; }
    .tm-list .p-row { align-items:center; }
    .tm-rttl { flex:1; min-width:0; }
    .tm-rttl .tm-rname { font-size:13px; color:var(--text); font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .tm-rttl .tm-rwhen { font-size:11px; color:var(--text-dim); margin-top:2px; }
    .tm-rttl .tm-rwhen .tm-rrel { color:var(--accent); font-weight:600; }
    .tm-rrow.past { opacity:.55; }
    .tm-rbadge {
      flex-shrink:0; font-size:10px; font-weight:700; letter-spacing:.04em; text-transform:uppercase;
      color:var(--text-dim); border:1px solid var(--border); border-radius:999px; padding:2px 8px; white-space:nowrap;
    }
    .tm-rbadge.due { color:var(--accent); border-color:var(--accent); }
    @media (max-width: 700px) {
      .tm-face svg { width:126px; height:126px; }
      .tm-hero { gap:20px; padding:18px; }
      .fk-card { width:40px; height:58px; font-size:31px; }
      .fk-card .fk-half span { font-size:31px; }
      .fk-colon { font-size:28px; }
    }
  `;

  const body = `
    <style>${style}</style>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Time</h2></div>
      <div class="p-lede">A clock for the desk and reminders that fire real system notifications &mdash; even when no Time page is open. Everything stays on this device.</div>
      <div class="tm-hero" id="tmHero">
        <div class="tm-styleseg" role="group" aria-label="Clock style">
          <button class="tm-segbtn active" id="tmSegAnalog" title="Use the analog dial">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>
            Analog
          </button>
          <button class="tm-segbtn" id="tmSegFlip" title="Use the flip clock">
            <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M11 7.5h.01M7 16.5h.01M11 16.5h.01"/></svg>
            Flip
          </button>
        </div>
        <div class="tm-face" id="tmFace" aria-hidden="true"></div>
        <div class="tm-flipwrap" id="tmFlipWrap" style="display:none" aria-hidden="true">
          <div class="tm-flipclock" id="tmFlipClock"></div>
          <div class="tm-flipmeta">
            <span class="tm-ampmchip" id="tmFlipAmpm">&mdash;</span>
            <span class="tm-flipdate" id="tmFlipDate">&mdash;</span>
          </div>
        </div>
        <div class="tm-digital">
          <div class="tm-date" id="tmDate">&mdash;</div>
          <div class="tm-zone"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg><span id="tmZone"></span></div>
        </div>
      </div>
    </section>

    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>World clocks</h2></div>
      <div class="p-lede">Keep clocks for the cities you care about. Times are rendered with the real time-zone database &mdash; daylight saving just works.</div>
      <div class="tm-addrow">
        <select id="tmZonePick" aria-label="Pick a time zone"></select>
        <button class="action" id="tmZoneAdd">Add clock</button>
      </div>
      <div id="tmWorldList"></div>
    </section>

    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Reminders</h2></div>
      <div class="p-lede">A reminder pops a system notification at its time &mdash; Daybreak does not need to be in the foreground. Repeats fire again on schedule.</div>
      <div class="tm-form">
        <input type="text" id="tmRTitle" placeholder="Remind me to&hellip;" aria-label="Reminder title">
        <input type="datetime-local" id="tmRWhen" aria-label="Reminder time">
        <select id="tmRRepeat" aria-label="Repeat">
          <option value="none">Once</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        <button class="action" id="tmRSave">Add</button>
        <button class="secondary" id="tmRCancel" style="display:none">Cancel edit</button>
      </div>
      <div class="tm-list" id="tmRList"><div class="empty">No reminders yet &mdash; add one above.</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching reminders</div>
  `;

  const script = `
    var editingId = null;
    var localZone;
    try { localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { localZone = 'UTC'; }

    function zoneCity(z) { return String(z).split('/').pop().replace(/_/g, ' '); }
    function zoneRegion(z) { var p = String(z).split('/'); return p.length > 1 ? p[0].replace(/_/g, ' ') : ''; }
    // The world-clock list lives in the MAIN process's shared store —
    // daybreak:// pages are separate origins, so this page's localStorage
    // could never share it with the New Tab's Time widget (each kept its
    // own copy — the sync bug). The store push re-renders both views no
    // matter which side added or removed a city.
    var zones = [];
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbWorldZones') {
        zones = Array.isArray(e.detail.value) ? e.detail.value.filter(function (z) { return typeof z === 'string' && z; }) : [];
        renderWorld();
      }
    });
    dbStoreGet('dbWorldZones', function (v) {
      zones = Array.isArray(v) ? v.filter(function (z) { return typeof z === 'string' && z; }) : [];
      if (!v) {
        // One-time upgrade from this page's own localStorage key.
        try {
          var legacy = JSON.parse(localStorage.getItem('tmWorldZones') || '[]');
          if (Array.isArray(legacy) && legacy.length) {
            zones = legacy.filter(function (z) { return typeof z === 'string' && z; });
            dbStoreSet('dbWorldZones', zones);
          }
        } catch (e2) { /* nothing to migrate */ }
      }
      try { localStorage.removeItem('tmWorldZones'); } catch (e3) { /* cosmetic */ }
      renderWorld();
    });
    function loadZones() { return zones; }
    function saveZones(list) {
      zones = Array.isArray(list) ? list : [];
      dbStoreSet('dbWorldZones', zones);
    }

    // ---- hero clock (analog SVG built once, hands rotated per tick) ----
    // The face is a real instrument: a layered bezel (outer ring, inner
    // shadow ring, raised face plate), a glass glint arc, sixty minute
    // ticks with heavier hour ticks over them, numerals at the quarters,
    // and hands built as GROUPS — a thin bright facet rides each hand's
    // rotation, which is what reads as machined metal instead of a painted
    // stick. Hands rotate as CSS transforms (transform-box: view-box) so
    // transitions glide them — the second hand lands each second with a
    // springy mechanical tick.
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var hourHand, minHand, secHand;
    // The clock style, cached: the tick reads it EVERY second, so the hot
    // path must never touch storage — the value comes from the main
    // process's shared store once and is then maintained by the push (the
    // same channel the New Tab's Time widget listens on, which is what
    // makes the switch apply to both views instantly).
    var clockStyleCache = 'analog';
    // One rotation helper for every dial on the page (hero + world-clock
    // minis). Small deltas transition (the smooth sweep); a jump bigger than
    // 30° means the clock resynced (hidden page returned, hand crossed the
    // 360°→0° seam) and must snap instead of sweeping through every missed
    // degree.
    function turnHand(el, deg) {
      var prev = el._deg === undefined ? 0 : el._deg;
      el._deg = deg;
      if (Math.abs(deg - prev) > 30) {
        el.style.transition = 'none';
        el.style.transform = 'rotate(' + deg + 'deg)';
        void el.getBoundingClientRect(); // flush the snap before transitions re-arm
        el.style.transition = '';
        return;
      }
      el.style.transform = 'rotate(' + deg + 'deg)';
    }
    (function buildFace() {
      var NS = SVG_NS;
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      function el(name, attrs, parent) {
        var n = document.createElementNS(NS, name);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        (parent || svg).appendChild(n);
        return n;
      }
      // Hand shadow: a soft drop under the hands group is what gives the
      // dial its depth — hands used to sit flat ON the face plate, which is
      // part of the "the round clock doesn't look good" report.
      var defs = el('defs');
      var flt = document.createElementNS(NS, 'filter');
      flt.setAttribute('id', 'dbHandShadow');
      flt.setAttribute('x', '-40%'); flt.setAttribute('y', '-40%');
      flt.setAttribute('width', '180%'); flt.setAttribute('height', '180%');
      var sh = document.createElementNS(NS, 'feDropShadow');
      sh.setAttribute('dx', '0'); sh.setAttribute('dy', '1.1');
      sh.setAttribute('stdDeviation', '0.8'); sh.setAttribute('flood-opacity', '0.33');
      flt.appendChild(sh);
      defs.appendChild(flt);
      // Layered bezel for instrument depth: outer ring, a subtle inner
      // shadow, the raised face plate, and a hairline highlight ring just
      // inside the bezel that catches the light on the top edge.
      el('circle', { cx: 50, cy: 50, r: 48, fill: 'var(--hover)', stroke: 'var(--border)', 'stroke-width': 1.5 });
      el('circle', { cx: 50, cy: 50, r: 44.6, fill: 'none', stroke: 'color-mix(in srgb, var(--text) 12%, transparent)', 'stroke-width': 0.9 });
      el('circle', { cx: 50, cy: 50, r: 43, fill: 'var(--panel)' });
      el('circle', { cx: 50, cy: 50, r: 42.2, fill: 'none', stroke: 'rgba(255,255,255,.10)', 'stroke-width': 0.7 });
      // Glass glint across the top-left.
      el('path', { d: 'M15.5 31 A 41 41 0 0 1 50 9', fill: 'none', stroke: 'rgba(255,255,255,.5)', 'stroke-width': 2.8, 'stroke-linecap': 'round', opacity: 0.4 });
      var i, a, r1;
      for (i = 0; i < 60; i++) { // sixty minute ticks, whisper-light
        if (i % 5 === 0) continue; // hour ticks draw over them below
        a = i * 6 * Math.PI / 180;
        el('line', { x1: 50 + 39.5 * Math.sin(a), y1: 50 - 39.5 * Math.cos(a), x2: 50 + 41.8 * Math.sin(a), y2: 50 - 41.8 * Math.cos(a), stroke: 'var(--text-dim)', 'stroke-width': 0.65, opacity: 0.45, 'stroke-linecap': 'round' });
      }
      for (i = 0; i < 12; i++) { // twelve hour ticks — quarters heaviest
        var major = i % 3 === 0;
        a = i * 30 * Math.PI / 180;
        r1 = major ? 33.5 : 37.8;
        el('line', { x1: 50 + r1 * Math.sin(a), y1: 50 - r1 * Math.cos(a), x2: 50 + 41.8 * Math.sin(a), y2: 50 - 41.8 * Math.cos(a), stroke: major ? 'var(--text)' : 'var(--text-dim)', 'stroke-width': major ? 2.7 : 1.7, 'stroke-linecap': 'round' });
      }
      // Numerals at the quarters (12 / 3 / 6 / 9) — the elegant shorthand
      // real dress watches use instead of crowding all twelve.
      [12, 3, 6, 9].forEach(function (n, idx) {
        var ang = idx * 90 * Math.PI / 180;
        var tx = el('text', { x: 50 + 27.5 * Math.sin(ang), y: 50 - 27.5 * Math.cos(ang), 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 10, 'font-weight': 700, fill: 'var(--text)', opacity: 0.95 });
        tx.textContent = n;
      });
      // Faceted hands: a group so the facet line shares the rotation. The
      // shadow filter rides the same group, so hands read as raised metal.
      function gHand(len, tail, wMain, wFacet) {
        var g = document.createElementNS(NS, 'g');
        g.style.transformBox = 'view-box';
        g.style.transformOrigin = '50px 50px';
        g.setAttribute('filter', 'url(#dbHandShadow)');
        el('line', { x1: 50, y1: 50 + tail, x2: 50, y2: 50 - len, stroke: 'var(--text)', 'stroke-width': wMain, 'stroke-linecap': 'round' }, g);
        el('line', { x1: 50 - wMain / 5, y1: 50 + tail * 0.4, x2: 50 - wMain / 5, y2: 50 - len + 2.5, stroke: 'var(--panel)', 'stroke-width': wFacet, 'stroke-linecap': 'round', opacity: 0.5 }, g);
        svg.appendChild(g);
        return g;
      }
      hourHand = gHand(24, 4.5, 5.6, 1.9);
      hourHand.style.transition = 'transform 1s linear';
      minHand = gHand(36, 5.5, 3.7, 1.4);
      minHand.style.transition = 'transform 1s linear';
      // Second hand: hairline accent with a ringed counterweight tail. The
      // landing easing is a tame mechanical tick now — the old spring
      // overshot so far the hand visibly bounced past each second mark,
      // which reads as broken rather than springy at this dial size.
      var gsec = document.createElementNS(NS, 'g');
      gsec.style.transformBox = 'view-box';
      gsec.style.transformOrigin = '50px 50px';
      gsec.setAttribute('filter', 'url(#dbHandShadow)');
      el('line', { x1: 50, y1: 50 + 11, x2: 50, y2: 50 - 38.5, stroke: 'var(--accent)', 'stroke-width': 1.5, 'stroke-linecap': 'round' }, gsec);
      el('circle', { cx: 50, cy: 50 + 11, r: 2.7, fill: 'var(--panel)', stroke: 'var(--accent)', 'stroke-width': 1.5 }, gsec);
      gsec.style.transition = 'transform .55s cubic-bezier(.35, 1.25, .55, 1)';
      svg.appendChild(gsec);
      secHand = gsec;
      el('circle', { cx: 50, cy: 50, r: 3.2, fill: 'var(--accent)' });
      el('circle', { cx: 50, cy: 50, r: 3.2, fill: 'none', stroke: 'var(--text)', 'stroke-width': 0.8, opacity: 0.35 });
      el('circle', { cx: 50, cy: 50, r: 1.2, fill: 'var(--panel)' });
      document.getElementById('tmFace').appendChild(svg);
    })();

    // ---- the flip clock (app scale) ----
    // Six split-flap cards — HH:MM:SS — each a physical-looking tile whose
    // top half swings down when the digit changes. Same mechanics as the
    // home widget's flip clock, sized up.
    var flipCards = null; // [hh, hh, mm, mm, ss, ss]
    (function buildFlipClock() {
      var host = document.getElementById('tmFlipClock');
      var wrap = document.createElement('div');
      wrap.className = 'fk';
      function card() {
        var c = document.createElement('div');
        c.className = 'fk-card';
        c.innerHTML = '<div class="fk-half fk-top"><span></span></div>' +
          '<div class="fk-half fk-bot"><span></span></div>' +
          '<div class="fk-half fk-top fk-ftop"><span></span></div>' +
          '<div class="fk-half fk-bot fk-fbot"><span></span></div>';
        c._cur = null;
        wrap.appendChild(c);
        return c;
      }
      var c1 = card(), c2 = card();
      var col1 = document.createElement('div');
      col1.className = 'fk-colon'; col1.textContent = ':';
      wrap.appendChild(col1);
      var c3 = card(), c4 = card();
      var col2 = document.createElement('div');
      col2.className = 'fk-colon'; col2.textContent = ':';
      wrap.appendChild(col2);
      var c5 = card(), c6 = card();
      flipCards = [c1, c2, c3, c4, c5, c6];
      host.appendChild(wrap);
    })();
    // parkHalves writes ONE consistent resting state: both static halves and
    // both flaps read v, the falling flap rests at 0deg over the top half,
    // the rising flap rests folded at 90deg. Every path that leaves the card
    // at rest (first paint, settle, freeze repair) goes through here.
    function parkHalves(card, v) {
      card.children[0].firstChild.textContent = v;
      card.children[1].firstChild.textContent = v;
      card.children[2].firstChild.textContent = v;
      card.children[3].firstChild.textContent = v;
      card.children[2].style.transition = 'none';
      card.children[2].style.transform = 'rotateX(0deg)';
      card.children[3].style.transition = 'none';
      card.children[3].style.transform = 'rotateX(90deg)';
    }
    function setFlipCard(card, v) {
      var staticTop = card.children[0], staticBot = card.children[1];
      var flipTop = card.children[2], flipBot = card.children[3];
      // Teardown FIRST: a flip still in flight (a fast-follow change, or a
      // page that was hidden/frozen mid-flip) has its listener removed and
      // its settle body run SYNCHRONOUSLY, parking all four halves at the
      // previous target. The resting state is now always consistent before
      // anything below arms a new animation.
      if (card._settleFn) {
        flipBot.removeEventListener('transitionend', card._settleFn);
        var stale = card._settleFn;
        card._settleFn = null;
        stale();
      }
      if (card._t2) { clearTimeout(card._t2); card._t2 = null; }
      // The freeze repair: a page paused (Memory Saver, a hidden tab, a
      // throttled renderer) mid-flip resumes with _cur ALREADY equal to the
      // new value while the card still paints top=old / bottom=new. Without
      // this the early return below used to keep that mismatched card on
      // screen until the digit changed again — up to an hour for the hour
      // and minute cards, and it is the exact "first half is four, second
      // half is five" report. _settled says whether the resting halves
      // really show _cur; any mismatch is repainted in place.
      if (card._cur === v) {
        if (!card._settled) parkHalves(card, v);
        return;
      }
      var old = card._cur;
      card._cur = v;
      card._settled = false;
      if (old === null) { // first paint: no animation
        card._settled = true;
        parkHalves(card, v);
        return;
      }
      staticTop.firstChild.textContent = old;
      staticBot.firstChild.textContent = v;
      flipTop.firstChild.textContent = old;
      flipBot.firstChild.textContent = v;
      flipTop.style.transition = 'none';
      flipTop.style.transform = 'rotateX(0deg)';
      flipBot.style.transition = 'none';
      flipBot.style.transform = 'rotateX(90deg)';
      void card.offsetWidth; // flush before the flip transition arms
      // The old choreography (0.24s fold + 0.24s pause + 0.24s rise, settled
      // at 560 ms) kept the card reading top=old / bottom=new for over HALF
      // of every second — with seconds flipping every second, the clock
      // looked permanently half-changed. The flap now folds .13s and rises
      // .13s right behind it: the mismatched frame lasts ~0.26s, one crisp
      // flick, and the card rests matched for the rest of the second.
      flipTop.style.transition = 'transform .13s cubic-bezier(.42,.05,.68,.5)';
      flipBot.style.transition = 'transform .13s cubic-bezier(.2,.6,.35,1) .13s';
      flipTop.style.transform = 'rotateX(-90deg)';
      flipBot.style.transform = 'rotateX(0deg)';
      // Completion: the rising flap's transitionend is the natural end; the
      // timer is the safety net for throttled pages that swallow the event.
      // EITHER path locks the card in sync — both resting halves read v and
      // the flaps park at rest, so the halves can never drift apart.
      var settled = false;
      var settle = function () {
        if (settled) return;
        settled = true;
        flipBot.removeEventListener('transitionend', settle);
        card._settleFn = null;
        card._t2 = null;
        card._settled = true;
        parkHalves(card, v);
      };
      card._settleFn = settle;
      flipBot.addEventListener('transitionend', settle);
      card._t2 = setTimeout(settle, 340);
    }
    function applyHeroStyle(style) {
      var isFlip = style === 'flip';
      document.getElementById('tmFace').style.display = isFlip ? 'none' : '';
      document.getElementById('tmFlipWrap').style.display = isFlip ? '' : 'none';
      document.getElementById('tmSegAnalog').classList.toggle('active', !isFlip);
      document.getElementById('tmSegFlip').classList.toggle('active', isFlip);
    }
    document.getElementById('tmSegAnalog').addEventListener('click', function () {
      clockStyleCache = 'analog';
      dbStoreSet('dbClockStyle', 'analog'); // the echo re-applies it everywhere
      applyHeroStyle('analog');
      tick();
    });
    document.getElementById('tmSegFlip').addEventListener('click', function () {
      clockStyleCache = 'flip';
      dbStoreSet('dbClockStyle', 'flip');
      applyHeroStyle('flip');
      tick();
    });
    // The home widget (another document) flipped the style — the main
    // process pushes the new value here without a reload.
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbClockStyle') {
        clockStyleCache = e.detail.value === 'flip' ? 'flip' : 'analog';
        applyHeroStyle(clockStyleCache);
        tick();
      }
    });
    dbStoreGet('dbClockStyle', function (v) {
      if (v) clockStyleCache = v === 'flip' ? 'flip' : 'analog';
      else {
        // One-time upgrade from this page's own localStorage key.
        try { var lv = localStorage.getItem('tmClockStyle'); if (lv === 'flip' || lv === 'analog') { clockStyleCache = lv; dbStoreSet('dbClockStyle', lv); } } catch (e) { /* cosmetic */ }
      }
      try { localStorage.removeItem('tmClockStyle'); } catch (e2) { /* cosmetic */ }
      applyHeroStyle(clockStyleCache);
    });

    function fmtZoneTime(d, tz, withSec) {
      try {
        return d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: withSec ? '2-digit' : undefined, hour12: true });
      } catch (e) { return '--:--'; }
    }
    function zoneOffsetMinutes(d, tz) {
      try {
        var dtf = cachedZoneFormatter(tz, 'offset');
        var parts = {};
        dtf.formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
        var asUTC = Date.UTC(+parts.year, parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
        return Math.round((asUTC - d.getTime()) / 60000);
      } catch (e) { return 0; }
    }
    // Numeric H/M/S in a zone, for the mini dials. The Intl.DateTimeFormat
    // objects are cached per zone ( constructing one per second per row was
    // the only real cost this page's tick had).
    function zoneHMSc(d, tz) {
      try {
        var parts = {};
        cachedZoneFormatter(tz, 'hms').formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
        return { h: (+parts.hour) % 24, m: +parts.minute, s: +parts.second };
      } catch (e) { return { h: 0, m: 0, s: 0 }; }
    }
    function cachedZoneFormatter(tz, kind) {
      var key = kind + '|' + tz;
      var f = cachedZoneFormatter._c[key];
      if (f) return f;
      f = kind === 'offset'
        ? new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
      cachedZoneFormatter._c[key] = f;
      return f;
    }
    cachedZoneFormatter._c = {};
    // A 34px dial: ring, four quarter ticks, and the same three smooth hands
    // as the hero (hour/minute glide linearly, the second hand springs).
    function buildMiniDial() {
      var NS = SVG_NS;
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      var ring = document.createElementNS(NS, 'circle');
      ring.setAttribute('cx', '50'); ring.setAttribute('cy', '50'); ring.setAttribute('r', '46');
      ring.setAttribute('fill', 'var(--hover)'); ring.setAttribute('stroke', 'var(--border)'); ring.setAttribute('stroke-width', '2.5');
      svg.appendChild(ring);
      [0, 90, 180, 270].forEach(function (deg) {
        var a = deg * Math.PI / 180;
        var t = document.createElementNS(NS, 'line');
        t.setAttribute('x1', 50 + 37 * Math.sin(a)); t.setAttribute('y1', 50 - 37 * Math.cos(a));
        t.setAttribute('x2', 50 + 44 * Math.sin(a)); t.setAttribute('y2', 50 - 44 * Math.cos(a));
        t.setAttribute('stroke', 'var(--text-dim)'); t.setAttribute('stroke-width', '5'); t.setAttribute('stroke-linecap', 'round');
        svg.appendChild(t);
      });
      function hand(len, tail, w, col) {
        var l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', '50'); l.setAttribute('y1', 50 + tail);
        l.setAttribute('x2', '50'); l.setAttribute('y2', 50 - len);
        l.setAttribute('stroke', col); l.setAttribute('stroke-width', w); l.setAttribute('stroke-linecap', 'round');
        l.style.transformBox = 'view-box'; l.style.transformOrigin = '50px 50px';
        svg.appendChild(l);
        return l;
      }
      var hh = hand(24, 0, 9, 'var(--text)');
      hh.style.transition = 'transform 1s linear';
      var mm = hand(36, 0, 6, 'var(--text)');
      mm.style.transition = 'transform 1s linear';
      var ss = hand(42, 0, 3.5, 'var(--accent)');
      // The same tame mechanical landing as the hero dials — no overshoot.
      ss.style.transition = 'transform .55s cubic-bezier(.35, 1.25, .55, 1)';
      var hub = document.createElementNS(NS, 'circle');
      hub.setAttribute('cx', '50'); hub.setAttribute('cy', '50'); hub.setAttribute('r', '6');
      hub.setAttribute('fill', 'var(--accent)');
      svg.appendChild(hub);
      svg._hh = hh; svg._mm = mm; svg._ss = ss;
      return svg;
    }

    function tick() {
      if (document.hidden) return; // background tab: no work, no wake-ups
      var now = new Date();
      var hrs24 = now.getHours();
      var ampm = hrs24 < 12 ? 'AM' : 'PM';
      var hr12 = hrs24 % 12 === 0 ? 12 : hrs24 % 12;
      var m = now.getMinutes(), s = now.getSeconds();
      if (clockStyleCache === 'analog') {
        var h = hrs24 % 12;
        turnHand(hourHand, (h + m / 60) * 30);
        turnHand(minHand, (m + s / 60) * 6);
        turnHand(secHand, s * 6);
      } else if (flipCards) {
        var hh = String(hr12).padStart(2, '0'), mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
        setFlipCard(flipCards[0], hh[0]);
        setFlipCard(flipCards[1], hh[1]);
        setFlipCard(flipCards[2], mm[0]);
        setFlipCard(flipCards[3], mm[1]);
        setFlipCard(flipCards[4], ss[0]);
        setFlipCard(flipCards[5], ss[1]);
        document.getElementById('tmFlipAmpm').textContent = ampm;
        document.getElementById('tmFlipDate').textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      }
      document.getElementById('tmDate').textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      document.getElementById('tmZone').textContent = 'Your time zone: ' + localZone;
      renderWorldTimes(now);
    }
    // One cadence for everything visible: the hero, the world clocks and
    // the reminder's relative labels all read off the same tick. A hidden
    // tab owns NO timer at all — the interval is cancelled on hide and
    // rebuilt on show, so the page never wakes to no-op.
    var tickTimer = null;
    function tickStart() {
      if (tickTimer) return;
      tick();
      tickTimer = setInterval(tick, 1000);
    }
    function tickStop() {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) tickStop(); else tickStart();
    });
    applyHeroStyle(clockStyleCache);
    tickStart();

    // ---- world clocks ----
    var COMMON_ZONES = [
      'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo',
      'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Africa/Cairo', 'Africa/Lagos',
      'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Singapore',
      'Australia/Sydney', 'Pacific/Auckland'
    ];
    function populateZonePick() {
      var all = [];
      try { if (typeof Intl.supportedValuesOf === 'function') all = Intl.supportedValuesOf('timeZone'); } catch (e) { /* older engine */ }
      if (!all.length) all = COMMON_ZONES;
      var seen = {}; var opts = [];
      COMMON_ZONES.forEach(function (z) { if (!seen[z]) { seen[z] = 1; opts.push(z); } });
      all.forEach(function (z) { if (!seen[z] && z !== localZone) { seen[z] = 1; opts.push(z); } });
      var sel = document.getElementById('tmZonePick');
      sel.innerHTML = opts.map(function (z) { return '<option value="' + escapeHtml(z) + '">' + escapeHtml(z) + '</option>'; }).join('');
    }
    function renderWorld() {
      var list = loadZones();
      var el = document.getElementById('tmWorldList');
      if (!list.length) { el.innerHTML = '<div class="empty">No world clocks yet &mdash; add a city above.</div>'; return; }
      el.innerHTML = list.map(function (z) {
        return '<div class="tm-wrow" data-zone="' + escapeHtml(z) + '">' +
          '<div class="tm-wdial" data-wdial></div>' +
          '<div class="tm-wcity"><div class="tm-wname">' + escapeHtml(zoneCity(z)) + '</div>' +
          '<div class="tm-wsub">' + escapeHtml([zoneRegion(z), z].filter(Boolean).join(' \u00b7 ')) + '</div></div>' +
          '<div class="tm-wtime" data-wtime>' + '</div>' +
          '<div class="tm-wdiff" data-wdiff></div>' +
          '<button class="icon-btn" data-zdel="' + escapeHtml(z) + '">Remove</button>' +
          '</div>';
      }).join('');
      el.querySelectorAll('button[data-zdel]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          saveZones(loadZones().filter(function (z) { return z !== btn.getAttribute('data-zdel'); }));
          renderWorld(); tick();
        });
      });
      tick();
    }
    function renderWorldTimes(now) {
      var list = document.querySelectorAll('#tmWorldList .tm-wrow');
      list.forEach(function (row) {
        var z = row.getAttribute('data-zone');
        var t = row.querySelector('[data-wtime]');
        var dEl = row.querySelector('[data-wdiff]');
        // The mini dial: built once per row (the builder marks it), hands
        // rotated per tick from the zone's real H/M/S — the same smooth
        // sweep the hero uses, at 34px.
        var dialCell = row.querySelector('[data-wdial]');
        if (dialCell && !dialCell._built) {
          dialCell._built = true;
          var dsvg = buildMiniDial();
          dialCell.appendChild(dsvg);
          dialCell._hh = dsvg._hh; dialCell._mm = dsvg._mm; dialCell._ss = dsvg._ss;
        }
        if (dialCell && dialCell._hh) {
          var hms = zoneHMSc(now, z);
          turnHand(dialCell._hh, ((hms.h % 12) + hms.m / 60) * 30);
          turnHand(dialCell._mm, (hms.m + hms.s / 60) * 6);
          turnHand(dialCell._ss, hms.s * 6);
        }
        if (t) t.innerHTML = escapeHtml(fmtZoneTime(now, z, false)) + '<span class="tm-wsec"> ' + escapeHtml(now.toLocaleTimeString('en-US', { timeZone: z, second: '2-digit', minute: '2-digit', hour: '2-digit', hour12: false }).slice(-2)) + '</span>';
        if (dEl) {
          var off = zoneOffsetMinutes(now, z) - zoneOffsetMinutes(now, localZone);
          var daysAhead = 0;
          try {
            var d1 = now.toLocaleDateString('en-US', { timeZone: z });
            var d2 = now.toLocaleDateString('en-US', { timeZone: localZone });
            if (d1 !== d2) daysAhead = new Date(now.toLocaleString('en-US', { timeZone: z })) > new Date(now.toLocaleString('en-US', { timeZone: localZone })) ? 1 : -1;
          } catch (e) { /* cosmetic */ }
          var sign = off >= 0 ? '+' : '\u2212';
          var ah = Math.floor(Math.abs(off) / 60), am = Math.abs(off) % 60;
          dEl.textContent = sign + ah + (am ? ':' + String(am).padStart(2, '0') : 'h') + (daysAhead === 1 ? ' · next day' : daysAhead === -1 ? ' · prev day' : '');
        }
      });
    }
    document.getElementById('tmZoneAdd').addEventListener('click', function () {
      var z = document.getElementById('tmZonePick').value;
      var list = loadZones();
      if (!z || list.indexOf(z) !== -1) return;
      list.push(z); saveZones(list); renderWorld();
    });

    // ---- reminders (main-process store; notifications fire from main) ----
    function fmtWhen(ts) {
      var d = new Date(ts);
      return d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    function relWhen(ts) {
      var diff = ts - Date.now();
      if (diff <= 0) return 'now';
      var mins = Math.round(diff / 60000);
      if (mins < 60) return 'in ' + mins + ' min';
      var hrs = Math.floor(mins / 60);
      if (hrs < 24) return 'in ' + hrs + 'h ' + (mins % 60 ? (mins % 60) + 'm' : '');
      var days = Math.round(hrs / 24);
      return 'in ' + days + ' day' + (days === 1 ? '' : 's');
    }
    var reminders = [];
    function renderReminders() {
      var el = document.getElementById('tmRList');
      if (!reminders.length) { el.innerHTML = '<div class="empty">No reminders yet &mdash; add one above.</div>'; panelFilter(); return; }
      var now = Date.now();
      var sorted = reminders.slice().sort(function (a, b) { return nextDue(a) - nextDue(b); });
      el.innerHTML = sorted.map(function (r) {
        var due = nextDue(r);
        var past = r.repeat === 'none' && r.fired;
        var rep = r.repeat === 'none' ? '' : r.repeat.charAt(0).toUpperCase() + r.repeat.slice(1);
        return '<div class="p-row tm-rrow' + (past ? ' past' : '') + '" data-filter data-id="' + escapeHtml(r.id) + '">' +
          '<div class="tm-rttl">' +
          '<div class="tm-rname">' + escapeHtml(r.title || 'Reminder') + '</div>' +
          '<div class="tm-rwhen">' + (past ? 'Rang at ' : '') + escapeHtml(fmtWhen(due)) +
          (past ? '' : ' \u2014 <span class="tm-rrel">' + escapeHtml(relWhen(due)) + '</span>') + '</div></div>' +
          (rep ? '<span class="tm-rbadge">' + rep + '</span>' : (past ? '<span class="tm-rbadge">Rang</span>' : '<span class="tm-rbadge due">Soon</span>')) +
          '<button class="icon-btn" data-redit="' + escapeHtml(r.id) + '">Edit</button>' +
          '<button class="icon-btn" data-rdel="' + escapeHtml(r.id) + '">Remove</button>' +
          '</div>';
      }).join('');
      el.querySelectorAll('button[data-rdel]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          window.internalAPI.reminderDelete(btn.getAttribute('data-rdel')).then(function (list) { reminders = list; renderReminders(); if (editingId) stopEdit(); });
        });
      });
      el.querySelectorAll('button[data-redit]').forEach(function (btn) {
        btn.addEventListener('click', function () { startEdit(btn.getAttribute('data-redit')); });
      });
      panelFilter();
    }
    // The page sorts by the SAME rule main.js fires by: the next occurrence
    // of the repeat schedule (or the one-shot time), never a stale first
    // occurrence.
    function nextDue(r) {
      if (r.repeat === 'none') return r.at;
      var t = r.at;
      var guard = 0;
      while (t <= Math.max(Date.now(), r.lastFiredAt || 0) && guard++ < 5000) {
        var d = new Date(t);
        if (r.repeat === 'daily') d.setDate(d.getDate() + 1);
        else if (r.repeat === 'weekly') d.setDate(d.getDate() + 7);
        else if (r.repeat === 'monthly') d.setMonth(d.getMonth() + 1);
        else break;
        t = d.getTime();
      }
      return t;
    }
    function startEdit(id) {
      var r = reminders.find(function (x) { return x.id === id; });
      if (!r) return;
      editingId = id;
      document.getElementById('tmRTitle').value = r.title || '';
      var d = new Date(nextDue(r));
      var pad = function (n) { return String(n).padStart(2, '0'); };
      document.getElementById('tmRWhen').value = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      document.getElementById('tmRRepeat').value = r.repeat || 'none';
      document.getElementById('tmRSave').textContent = 'Save';
      document.getElementById('tmRCancel').style.display = '';
      document.getElementById('tmRTitle').focus();
    }
    function stopEdit() {
      editingId = null;
      document.getElementById('tmRSave').textContent = 'Add';
      document.getElementById('tmRCancel').style.display = 'none';
      document.getElementById('tmRTitle').value = '';
      document.getElementById('tmRWhen').value = '';
      document.getElementById('tmRRepeat').value = 'none';
    }
    document.getElementById('tmRCancel').addEventListener('click', stopEdit);
    document.getElementById('tmRSave').addEventListener('click', function () {
      var title = document.getElementById('tmRTitle').value.trim();
      var whenVal = document.getElementById('tmRWhen').value;
      if (!title) { showToast('Give the reminder a title first'); return; }
      var at = whenVal ? new Date(whenVal).getTime() : 0;
      if (!at || isNaN(at)) { showToast('Pick a date and time for the reminder'); return; }
      var repeat = document.getElementById('tmRRepeat').value || 'none';
      if (editingId) {
        window.internalAPI.reminderUpdate(editingId, { title: title, at: at, repeat: repeat, fired: false, lastFiredAt: 0 })
          .then(function (list) { reminders = list; renderReminders(); stopEdit(); showToast('Reminder updated'); });
      } else {
        window.internalAPI.reminderAdd({ title: title, at: at, repeat: repeat })
          .then(function (list) { reminders = list; renderReminders(); document.getElementById('tmRTitle').value = ''; document.getElementById('tmRWhen').value = ''; showToast('Reminder set \u2014 a notification will pop at its time'); });
      }
    });
    window.internalAPI.reminderList().then(function (list) { reminders = list || []; renderReminders(); });
    onStoreSync('reminders', function () {
      window.internalAPI.reminderList().then(function (list) { reminders = list || []; renderReminders(); });
    });

    populateZonePick();
    renderWorld();
  `;

  return panelShell({ title: 'Time', active: 'apps', search: 'Search reminders', body: body, script: script });
}

// ---------------- tasks (daybreak://tasks, the Apps hub's planner) ----------------
//
// A local to-do list with the same care the Calendar and Reminders pages
// get: quick add (with an optional due date), inline edit, complete /
// reopen, filters for All / Today / Upcoming / Done, an open-vs-done
// progress line, and Clear completed. The store is the shared localStorage
// list the New Tab's Tasks widget renders too — a task added or checked on
// the home screen appears here instantly through the storage event, and
// the other way around. Everything stays on this device.
function tasksPage() {
  const style = `
    .tk-toolbar { display:flex; gap:8px; padding:0 20px 14px; flex-wrap:wrap; align-items:center; }
    .tk-toolbar input[type="text"] { flex:1; min-width:200px; }
    .tk-toolbar input[type="date"] {
      height:32px; padding:0 10px; border:1px solid var(--border); border-radius:8px;
      background:var(--bg); color:var(--text); font-size:12.5px; outline:none;
    }
    .tk-toolbar input[type="date"]:focus { border-color:var(--accent); }
    .tk-meta { display:flex; align-items:center; gap:10px; padding:0 20px 12px; flex-wrap:wrap; }
    .tk-count { font-size:12px; color:var(--text-dim); }
    .tk-count b { color:var(--text); font-weight:600; }
    .tk-filters { display:flex; padding:2px; gap:2px; background:var(--hover); border-radius:999px; }
    .tk-fbtn {
      border:none; background:transparent; color:var(--text-dim); cursor:pointer;
      font-size:11.5px; font-weight:600; padding:4px 12px; border-radius:999px;
      transition:background-color .12s ease, color .12s ease;
    }
    .tk-fbtn.active { background:var(--accent); color:#fff; }
    .tk-fbtn:not(.active):hover { color:var(--text); }
    .tk-progress { flex:1; min-width:80px; max-width:220px; height:4px; border-radius:2px; background:var(--border); overflow:hidden; }
    .tk-progress i { display:block; height:100%; background:var(--accent); border-radius:2px; transition:width .25s ease; }
    .tk-list .p-row { align-items:center; }
    .tk-row { transition:background-color .12s ease; }
    .tk-row:hover { background:var(--hover); }
    .tk-ttl { flex:1; min-width:0; }
    .tk-name { font-size:13px; color:var(--text); font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .tk-row.done .tk-name { text-decoration:line-through; color:var(--text-dim); }
    .tk-when { font-size:11px; color:var(--text-dim); margin-top:2px; }
    .tk-when.over { color:var(--danger); font-weight:600; }
    .tk-check {
      width:17px; height:17px; border-radius:6px; border:1.5px solid var(--text-dim); flex-shrink:0;
      cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;
      background:transparent; transition:background-color .12s ease, border-color .12s ease;
    }
    .tk-row.done .tk-check { background:var(--accent); border-color:var(--accent); }
    .tk-check svg { width:10px; height:10px; fill:none; stroke:#fff; stroke-width:2.6; stroke-linecap:round; stroke-linejoin:round; opacity:0; }
    .tk-row.done .tk-check svg { opacity:1; }
  `;
  const body = `
    <style>${style}</style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Tasks</h2>
        <div class="p-actions">
          <button class="secondary danger-text" id="tkClearDone">Clear completed</button>
        </div>
      </div>
      <div class="p-lede">A local to-do list. Open tasks show on the New Tab's Tasks widget too &mdash; add or check one in either place and the other keeps up. Everything stays on this device.</div>
      <div class="tk-toolbar">
        <input type="text" id="tkTitle" placeholder="Add a task&hellip;" aria-label="Task title">
        <input type="date" id="tkDue" aria-label="Due date (optional)">
        <button class="action" id="tkAdd">Add</button>
        <button class="secondary" id="tkCancel" style="display:none">Cancel edit</button>
      </div>
      <div class="tk-meta">
        <span class="tk-count" id="tkCount"></span>
        <span class="tk-progress" id="tkProgWrap" style="display:none"><i id="tkProg"></i></span>
        <span class="tk-filters" id="tkFilters">
          <button class="tk-fbtn active" data-f="all">All</button>
          <button class="tk-fbtn" data-f="today">Today</button>
          <button class="tk-fbtn" data-f="upcoming">Upcoming</button>
          <button class="tk-fbtn" data-f="done">Done</button>
        </span>
      </div>
      <div class="tk-list" id="tkList"><div class="empty">Loading&hellip;</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching tasks</div>
  `;

  const script = `
    var tasks = [];
    var filter = 'all';
    var editingId = null;

    // Writes go to the MAIN process's shared store: daybreak:// pages are
    // separate origins, so this page's localStorage could never carry the
    // list to the New Tab's Tasks widget (each page silently kept its own
    // copy — the sync bug). Every save is echoed back to every open
    // internal page with the new value attached, so both views render from
    // one authoritative list.
    function persist() {
      dbStoreSet('dbTasks', tasks);
      render();
    }
    function tid() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
    function midnight(d) {
      if (typeof d === 'number') d = new Date(d);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }
    function fmtDue(ts) {
      var d = new Date(ts);
      var mid = midnight(new Date());
      if (ts < mid) return { label: 'Overdue \\u00b7 ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), over: true };
      if (ts < mid + 86400000) return { label: 'Due today', over: false };
      if (ts < mid + 2 * 86400000) return { label: 'Due tomorrow', over: false };
      return { label: 'Due ' + d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), over: false };
    }
    // Sort: open first (soonest due, newest created last), done below
    // (most recently finished first).
    function sortList(list) {
      return list.slice().sort(function (a, b) {
        if (!a.done !== !b.done) return a.done ? 1 : -1;
        if (a.done) return (b.doneAt || 0) - (a.doneAt || 0);
        var da = a.due || Infinity, db = b.due || Infinity;
        if (da !== db) return da - db;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    }
    function inFilter(t) {
      if (filter === 'all') return true;
      if (filter === 'done') return !!t.done;
      if (t.done) return false;
      if (filter === 'today') return !!t.due && t.due < midnight(new Date()) + 86400000;
      if (filter === 'upcoming') return !!t.due && t.due >= midnight(new Date()) + 86400000;
      return true;
    }
    function render() {
      var el = document.getElementById('tkList');
      var open = tasks.filter(function (t) { return !t.done; }).length;
      var done = tasks.length - open;
      var donePct = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
      document.getElementById('tkCount').innerHTML = '<b>' + open + '</b> open \\u00b7 ' + done + ' done';
      document.getElementById('tkProgWrap').style.display = tasks.length ? '' : 'none';
      document.getElementById('tkProg').style.width = donePct + '%';
      var list = sortList(tasks.filter(inFilter));
      if (!list.length) {
        el.innerHTML = '<div class="empty">' +
          (filter === 'done' ? 'No completed tasks yet.' : filter === 'today' ? 'Nothing due today.' : filter === 'upcoming' ? 'Nothing scheduled ahead.' : 'No tasks yet \\u2014 add one above.') +
          '</div>';
        panelFilter();
        return;
      }
      el.innerHTML = list.map(function (t) {
        var due = t.due ? fmtDue(t.due) : null;
        return '<div class="p-row tk-row' + (t.done ? ' done' : '') + '" data-filter data-id="' + escapeHtml(t.id) + '">' +
          '<button class="tk-check" data-chk="' + escapeHtml(t.id) + '" title="' + (t.done ? 'Reopen' : 'Mark done') + '">' +
            '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>' +
          '<div class="tk-ttl">' +
            '<div class="tk-name">' + escapeHtml(t.title || 'Untitled task') + '</div>' +
            (due ? '<div class="tk-when' + (due.over && !t.done ? ' over' : '') + '">' + escapeHtml(due.label) + '</div>' : '') +
          '</div>' +
          '<button class="icon-btn" data-edit="' + escapeHtml(t.id) + '">Edit</button>' +
          '<button class="icon-btn" data-del="' + escapeHtml(t.id) + '">Remove</button>' +
        '</div>';
      }).join('');
      el.querySelectorAll('button[data-chk]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var t = tasks.find(function (x) { return x.id === btn.getAttribute('data-chk'); });
          if (!t) return;
          t.done = !t.done;
          if (t.done) t.doneAt = Date.now(); else delete t.doneAt;
          persist();
        });
      });
      el.querySelectorAll('button[data-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          tasks = tasks.filter(function (x) { return x.id !== btn.getAttribute('data-del'); });
          if (editingId === btn.getAttribute('data-del')) stopEdit();
          persist();
        });
      });
      el.querySelectorAll('button[data-edit]').forEach(function (btn) {
        btn.addEventListener('click', function () { startEdit(btn.getAttribute('data-edit')); });
      });
      panelFilter();
    }
    function stopEdit() {
      editingId = null;
      document.getElementById('tkAdd').textContent = 'Add';
      document.getElementById('tkCancel').style.display = 'none';
      document.getElementById('tkTitle').value = '';
      document.getElementById('tkDue').value = '';
    }
    function startEdit(id) {
      var t = tasks.find(function (x) { return x.id === id; });
      if (!t) return;
      editingId = id;
      document.getElementById('tkTitle').value = t.title || '';
      var pad = function (n) { return String(n).padStart(2, '0'); };
      if (t.due) {
        var d = new Date(t.due);
        document.getElementById('tkDue').value = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      } else {
        document.getElementById('tkDue').value = '';
      }
      document.getElementById('tkAdd').textContent = 'Save';
      document.getElementById('tkCancel').style.display = '';
      document.getElementById('tkTitle').focus();
    }
    function addOrUpdate() {
      var title = document.getElementById('tkTitle').value.trim();
      if (!title) { showToast('Give the task a title first'); return; }
      var dueVal = document.getElementById('tkDue').value;
      // A due date without a time is read as local midnight of that day.
      var due = dueVal ? new Date(dueVal + 'T00:00:00').getTime() : 0;
      if (isNaN(due)) due = 0;
      if (editingId) {
        var t = tasks.find(function (x) { return x.id === editingId; });
        if (t) { t.title = title.slice(0, 300); t.due = due; }
        stopEdit();
        persist();
        showToast('Task updated');
      } else {
        tasks.unshift({ id: tid(), title: title.slice(0, 300), done: false, createdAt: Date.now(), due: due });
        document.getElementById('tkTitle').value = '';
        document.getElementById('tkDue').value = '';
        persist();
      }
    }
    document.getElementById('tkAdd').addEventListener('click', addOrUpdate);
    document.getElementById('tkCancel').addEventListener('click', stopEdit);
    document.getElementById('tkTitle').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addOrUpdate(); }
    });
    document.getElementById('tkClearDone').addEventListener('click', function () {
      var n = tasks.filter(function (t) { return t.done; }).length;
      if (!n) { showToast('No completed tasks to clear'); return; }
      tasks = tasks.filter(function (t) { return !t.done; });
      persist();
      showToast('Cleared ' + n + ' completed task' + (n === 1 ? '' : 's'));
    });
    document.querySelectorAll('.tk-fbtn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        filter = btn.getAttribute('data-f');
        document.querySelectorAll('.tk-fbtn').forEach(function (b) { b.classList.toggle('active', b === btn); });
        render();
      });
    });
    // The New Tab widget (another document) changed the shared list — the
    // main process pushes the new value here the moment it happens, and
    // this page re-renders in place.
    document.addEventListener('dbstore', function (e) {
      if (e.detail && e.detail.key === 'dbTasks') {
        tasks = Array.isArray(e.detail.value) ? e.detail.value : [];
        render();
      }
    });
    dbStoreGet('dbTasks', function (v) {
      tasks = Array.isArray(v) ? v : [];
      // One-time upgrade: tasks saved under THIS page's own localStorage by
      // an older build move into the shared store (deduped by id — the New
      // Tab widget runs the same migration on its side) and the legacy key
      // drops.
      if (!tasks.length) {
        try {
          var legacy = JSON.parse(localStorage.getItem('dbTasks') || '[]');
          if (Array.isArray(legacy) && legacy.length) {
            var seen = {};
            tasks.forEach(function (t) { if (t && t.id) seen[t.id] = 1; });
            legacy.forEach(function (t) { if (t && t.id && !seen[t.id]) { tasks.push(t); seen[t.id] = 1; } });
            dbStoreSet('dbTasks', tasks);
          }
        } catch (e2) { /* nothing to migrate */ }
      }
      try { localStorage.removeItem('dbTasks'); } catch (e3) { /* cosmetic */ }
      render();
    });
    render();
  `;

  return panelShell({ title: 'Tasks', active: 'apps', search: 'Search tasks', body: body, script: script });
}

// ---------------- app lock cover (daybreak://lock, 1.6.0) ----------------

// The full-window screen the main process stacks ON TOP of everything while
// the browser is locked. Deliberately NOT the shared panel shell: it must
// stand alone, carry no links, no search and no data, and it owns exactly
// one interaction: type the lock password, press Enter (or Unlock). The
// verdict comes from main.js's constant-time scrypt check; a wrong answer
// shakes the card and counts the attempts, a right one is answered by the
// cover fading out and being torn off.
//
// The backdrop is resolved by main.js at serve time (see lockBackdrop there)
// and passed in here, so the page is BORN in its theme — no IPC round trip,
// no wrong-color first frame. 'auto' (the default) mirrors the home page's
// background choice — White stays White, Aurora stays Aurora, Black stays
// Black, a custom picture is mirrored too — and an explicit pick in
// Settings → Lock pins the lock screen to its own backdrop. Everything is
// driven by CSS variables per mode; the interactive accent follows the
// theme (the old fixed gold trim read as "yellow widgets" on every
// backdrop and is gone).
function lockPage(opts) {
  const o = (opts && typeof opts === 'object') ? opts : {};
  const mode = ['white', 'aurora', 'black', 'custom'].includes(o.mode) ? o.mode : 'white';
  const custom = (mode === 'custom' && typeof o.custom === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(o.custom) && o.custom.length <= 3145728) ? o.custom : '';
  const safeMode = custom ? 'custom' : (mode === 'custom' ? 'white' : mode);
  const customCss = custom ? 'background-image:url("' + custom + '")' : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Daybreak is locked</title>
<style>
  html, body { height: 100%; margin: 0; }
  body {
    color: var(--lk-ink);
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    display: flex; align-items: center; justify-content: center;
    -webkit-user-select: none; user-select: none;
    overflow: hidden;
    transition: opacity .28s ease;
  }
  /* ---- the four backdrops, resolved server-side (no flash of the wrong
     theme): White is the plain light surface, Aurora mirrors the home
     page's dawn gradient, Black the dark base, Custom the user's picture
     under a legibility scrim. Each sets its own ink, card and accent. ---- */
  body.lk-white {
    --lk-bg: radial-gradient(1100px 640px at 18% -12%, #ffffff 0%, #f2f4f8 58%) #f2f4f8;
    --lk-ink: #1f2430; --lk-sub: rgba(31, 36, 48, .55);
    --lk-card: #ffffff; --lk-card-border: rgba(31, 36, 48, .10);
    --lk-shadow: 0 18px 60px rgba(30, 41, 82, .12);
    --lk-input: #f3f4f8; --lk-input-border: rgba(31, 36, 48, .16);
    --lk-accent: #1a73e8; --lk-on-accent: #ffffff;
    --lk-err: #d93025;
  }
  body.lk-aurora {
    --lk-bg:
      radial-gradient(900px 520px at 12% -8%, rgba(232, 179, 75, .20), transparent 60%),
      radial-gradient(1100px 640px at 88% 12%, rgba(96, 165, 250, .16), transparent 62%),
      radial-gradient(900px 600px at 50% 108%, rgba(45, 212, 191, .12), transparent 58%),
      #f4f6fb;
    --lk-ink: #1f2430; --lk-sub: rgba(31, 36, 48, .55);
    --lk-card: rgba(255, 255, 255, .68); --lk-card-border: rgba(31, 36, 48, .10);
    --lk-shadow: 0 18px 60px rgba(30, 41, 82, .14);
    --lk-input: rgba(255, 255, 255, .75); --lk-input-border: rgba(31, 36, 48, .16);
    --lk-accent: #1a73e8; --lk-on-accent: #ffffff;
    --lk-err: #d93025;
  }
  body.lk-black {
    --lk-bg: radial-gradient(1200px 700px at 20% -10%, #1a1e2c 0%, #0b0c10 55%) #0b0c10;
    --lk-ink: #e8eaf2; --lk-sub: rgba(232, 234, 242, .55);
    --lk-card: rgba(255, 255, 255, .05); --lk-card-border: rgba(255, 255, 255, .09);
    --lk-shadow: 0 18px 60px rgba(0, 0, 0, .45);
    --lk-input: rgba(0, 0, 0, .35); --lk-input-border: rgba(255, 255, 255, .14);
    --lk-accent: #8ab4f8; --lk-on-accent: #10131a;
    --lk-err: #ff8d8d;
  }
  body.lk-custom {
    --lk-bg: linear-gradient(rgba(8, 10, 14, .34), rgba(8, 10, 14, .52));
    --lk-ink: #ffffff; --lk-sub: rgba(255, 255, 255, .66);
    --lk-card: rgba(10, 12, 16, .44); --lk-card-border: rgba(255, 255, 255, .16);
    --lk-shadow: 0 18px 60px rgba(0, 0, 0, .5);
    --lk-input: rgba(8, 10, 14, .45); --lk-input-border: rgba(255, 255, 255, .22);
    --lk-accent: #8ab4f8; --lk-on-accent: #10131a;
    --lk-err: #ffb3b3;
  }
  body.lk-white, body.lk-aurora, body.lk-black {
    background: var(--lk-bg);
  }
  body.lk-custom {
    background-color: #0b0c10;
    background-image: var(--lk-bg), ${customCss ? 'url("' + custom + '")' : 'none'};
    background-size: cover; background-position: center; background-repeat: no-repeat;
  }
  .lk-card {
    width: min(360px, 86vw); text-align: center;
    background: var(--lk-card);
    border: 1px solid var(--lk-card-border);
    border-radius: 18px; padding: 34px 30px 28px;
    box-shadow: var(--lk-shadow);
    -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
    /* entrance: the card rises into place once — a one-shot animation,
       never a loop, so a locked machine idles at zero CPU */
    animation: lk-in .5s cubic-bezier(.22, .7, .3, 1) both;
  }
  body.lk-custom .lk-card { -webkit-backdrop-filter: blur(22px); backdrop-filter: blur(22px); }
  @keyframes lk-in {
    from { opacity: 0; transform: translateY(14px) scale(.965); }
    to { opacity: 1; transform: none; }
  }
  .lk-card.shake { animation: lk-shake .38s cubic-bezier(.36,.07,.19,.97); }
  @keyframes lk-shake {
    10%, 90% { transform: translateX(-1px); }
    20%, 80% { transform: translateX(2px); }
    30%, 50%, 70% { transform: translateX(-4px); }
    40%, 60% { transform: translateX(4px); }
  }
  .lk-mark {
    width: 42px; height: 42px; margin: 0 auto 16px; border-radius: 50%;
    border: 3px solid var(--lk-accent); border-bottom-color: transparent;
    transform: rotate(-45deg);
    animation: lk-mark .8s cubic-bezier(.22, .7, .3, 1) .06s both;
  }
  @keyframes lk-mark {
    from { opacity: 0; transform: rotate(-235deg) scale(.8); }
    to { opacity: 1; transform: rotate(-45deg) scale(1); }
  }
  .lk-title { font-size: 17px; font-weight: 600; letter-spacing: .01em; margin: 0 0 6px; animation: lk-fade .45s ease .1s both; }
  .lk-sub { font-size: 12.5px; color: var(--lk-sub); margin: 0 0 22px; animation: lk-fade .45s ease .14s both; }
  .lk-input {
    width: 100%; box-sizing: border-box; padding: 11px 14px;
    border: 1px solid var(--lk-input-border); border-radius: 10px;
    background: var(--lk-input); color: var(--lk-ink); font-size: 14px;
    outline: none; text-align: center; letter-spacing: .12em;
    animation: lk-fade .45s ease .18s both;
    transition: border-color .18s ease, background-color .18s ease;
  }
  .lk-input:focus { border-color: var(--lk-accent); }
  .lk-btn {
    width: 100%; margin-top: 12px; padding: 10px; border: none; border-radius: 10px;
    background: var(--lk-accent); color: var(--lk-on-accent); font-size: 13.5px; font-weight: 600;
    cursor: pointer;
    animation: lk-fade .45s ease .22s both;
    transition: filter .15s ease, transform .15s ease;
  }
  .lk-btn:hover { filter: brightness(1.06); }
  .lk-btn:active { transform: scale(.985); }
  .lk-err { min-height: 18px; margin-top: 14px; font-size: 12px; color: var(--lk-err); animation: lk-fade .45s ease .26s both; }
  .lk-err.ok { color: var(--lk-sub); }
  @keyframes lk-fade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  /* the exit: main.js sends lock:bye after a correct unlock, the card
     lifts away and the cover fades — the session underneath reappears as
     one motion instead of a hard cut (the view itself is torn off just
     after, see unlockBrowser) */
  body.lk-bye { opacity: 0; }
  body.lk-bye .lk-card { transform: translateY(-10px) scale(.98); opacity: 0; transition: transform .26s ease, opacity .26s ease; }
  @media (prefers-reduced-motion: reduce) {
    .lk-card, .lk-mark, .lk-title, .lk-sub, .lk-input, .lk-btn, .lk-err { animation: none !important; }
    body, .lk-card, .lk-input, .lk-btn { transition: none !important; }
  }
</style>
</head>
<body class="lk-${safeMode}">
  <div class="lk-card" id="lkCard">
    <div class="lk-mark" aria-hidden="true"></div>
    <div class="lk-title">Daybreak is locked</div>
    <div class="lk-sub" id="lkSub">Enter your lock password to continue</div>
    <input class="lk-input" id="lkPw" type="password" autocomplete="off" spellcheck="false" aria-label="Lock password">
    <button class="lk-btn" id="lkGo">Unlock</button>
    <div class="lk-err" id="lkErr"></div>
  </div>
<script>
(function () {
  var input = document.getElementById('lkPw');
  var card = document.getElementById('lkCard');
  var err = document.getElementById('lkErr');
  var sub = document.getElementById('lkSub');
  var attempts = 0;
  function api() { return window.internalAPI || null; }
  function attempt() {
    var pw = input.value;
    if (!pw) { input.focus(); return; }
    if (!api() || typeof api().lockUnlock !== 'function') return;
    api().lockUnlock(pw).then(function (res) {
      if (res && res.ok) {
        err.textContent = '';
        sub.textContent = 'Unlocking\u2026';
        input.value = '';
        return; // main.js plays the fade and tears the cover off — nothing else to do here
      }
      attempts++;
      err.textContent = (res && res.error) || 'Wrong password.';
      sub.textContent = attempts > 1 ? attempts + ' failed attempts this lock' : 'Enter your lock password to continue';
      card.classList.remove('shake');
      void card.offsetWidth; // restart the animation
      card.classList.add('shake');
      input.value = '';
      input.focus();
    }).catch(function () {
      err.textContent = 'The unlock attempt failed \u2014 try again.';
      input.focus();
    });
  }
  document.getElementById('lkGo').addEventListener('click', attempt);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); attempt(); } });
  // The unlock cue: main.js broadcasts lock:bye to every cover at once, and
  // each plays the same exit animation before its view is removed.
  if (api() && typeof api().onLockBye === 'function') {
    api().onLockBye(function () { document.body.classList.add('lk-bye'); });
  }
  // A cover that is somehow showing while the browser is NOT locked (a race
  // at unlock) states the truth instead of asking for a password.
  if (api() && typeof api().lockState === 'function') {
    api().lockState().then(function (s) {
      if (s && s.locked === false) {
        err.className = 'lk-err ok';
        err.textContent = 'This browser is not locked.';
        document.getElementById('lkGo').style.display = 'none';
        input.style.display = 'none';
      }
    }).catch(function () { /* cosmetic */ });
  }
  setTimeout(function () { input.focus(); }, 60);
})();
</script>
</body>
</html>`;
}

// ---------------- currency (daybreak://currency, 1.6.0) ----------------

// The Currency app: a converter over the ONE USD rates table main.js keeps
// (open.er-api.com primary, frankfurter.app fallback, the last good table
// persisted for offline use). The page holds no network logic of its own —
// one internalAPI call returns the shared table (cached 30 minutes in the
// main process, so app and New Tab widget cost nothing extra), and every
// conversion is derived locally from that table. The chosen pair, amount
// and favorites persist through the shared page store ('currencyPrefs'),
// which is the same store the New Tab's Currency widget reads — change the
// pair in one and the other follows on its next render.
const CURRENCY_NAMES = {
  USD: 'US Dollar', EUR: 'Euro', GBP: 'British Pound', JPY: 'Japanese Yen', CNY: 'Chinese Yuan',
  AUD: 'Australian Dollar', CAD: 'Canadian Dollar', CHF: 'Swiss Franc', HKD: 'Hong Kong Dollar',
  SGD: 'Singapore Dollar', INR: 'Indian Rupee', KRW: 'South Korean Won', RUB: 'Russian Ruble',
  TRY: 'Turkish Lira', BRL: 'Brazilian Real', MXN: 'Mexican Peso', ZAR: 'South African Rand',
  SEK: 'Swedish Krona', NOK: 'Norwegian Krone', DKK: 'Danish Krone', PLN: 'Polish Zloty',
  CZK: 'Czech Koruna', HUF: 'Hungarian Forint', RON: 'Romanian Leu', THB: 'Thai Baht',
  IDR: 'Indonesian Rupiah', MYR: 'Malaysian Ringgit', PHP: 'Philippine Peso', VND: 'Vietnamese Dong',
  NZD: 'New Zealand Dollar', AED: 'UAE Dirham', SAR: 'Saudi Riyal', QAR: 'Qatari Riyal',
  EGP: 'Egyptian Pound', NGN: 'Nigerian Naira', KES: 'Kenyan Shilling', PKR: 'Pakistani Rupee',
  BDT: 'Bangladeshi Taka', LKR: 'Sri Lankan Rupee', ARS: 'Argentine Peso', CLP: 'Chilean Peso',
  COP: 'Colombian Peso', PEN: 'Peruvian Sol', ILS: 'Israeli Shekel', UAH: 'Ukrainian Hryvnia',
  ISK: 'Icelandic Krona', BGN: 'Bulgarian Lev', HRK: 'Croatian Kuna', TWD: 'Taiwan Dollar',
  MAD: 'Moroccan Dirham', DZD: 'Algerian Dinar', TND: 'Tunisian Dinar', JOD: 'Jordanian Dinar',
  KWD: 'Kuwaiti Dinar', BHD: 'Bahraini Dinar', OMR: 'Omani Rial', IQD: 'Iraqi Dinar',
  AMD: 'Armenian Dram', GEL: 'Georgian Lari', AZN: 'Azerbaijani Manat', KZT: 'Kazakhstani Tenge',
  UZS: 'Uzbek Som', BYN: 'Belarusian Ruble', MDL: 'Moldovan Leu', RSD: 'Serbian Dinar',
  MKD: 'Macedonian Denar', ALL: 'Albanian Lek', BAM: 'Bosnia Mark', MUR: 'Mauritian Rupee',
  GHS: 'Ghanaian Cedi', TZS: 'Tanzanian Shilling', UGX: 'Ugandan Shilling', ETB: 'Ethiopian Birr',
  UYU: 'Uruguayan Peso', PYG: 'Paraguayan Guarani', BOB: 'Bolivian Boliviano', VES: 'Venezuelan Bolivar',
  DOP: 'Dominican Peso', CRC: 'Costa Rican Colon', GTQ: 'Guatemalan Quetzal', PAB: 'Panamanian Balboa',
  JMD: 'Jamaican Dollar', TTD: 'Trinidad Dollar', BND: 'Brunei Dollar', FJD: 'Fiji Dollar',
  MNT: 'Mongolian Tugrik', MMK: 'Myanmar Kyat', KHR: 'Cambodian Riel', LAK: 'Lao Kip',
  NPR: 'Nepalese Rupee', AFN: 'Afghan Afghani', SYP: 'Syrian Pound', YER: 'Yemeni Rial',
  LBP: 'Lebanese Pound', SDG: 'Sudanese Pound', LYD: 'Libyan Dinar', ZMW: 'Zambian Kwacha',
  BWP: 'Botswana Pula', NAD: 'Namibian Dollar', MZN: 'Mozambican Metical', AOA: 'Angolan Kwanza',
  XCD: 'East Caribbean Dollar', PGK: 'PNG Kina', SBD: 'Solomon Dollar', SCR: 'Seychellois Rupee'
};
function currencyName(code) {
  return CURRENCY_NAMES[code] || code;
}
function currencyPage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Currency</h2><span style="flex:1"></span><button class="secondary" id="curRefresh">Refresh rates</button></div>
      <div class="p-lede" id="curStamp">Loading rates&hellip;</div>
      <div class="cur-conv">
        <div class="cur-row">
          <input type="text" id="curAmount" inputmode="decimal" value="1" aria-label="Amount" spellcheck="false">
          <select id="curFrom" aria-label="From currency"></select>
          <button class="cur-swap" id="curSwap" title="Swap the two currencies" aria-label="Swap currencies">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13"/><polyline points="3.5 13.5 7 17 10.5 13.5"/><path d="M17 20V7"/><polyline points="13.5 10.5 17 7 20.5 10.5"/></svg>
          </button>
          <select id="curTo" aria-label="To currency"></select>
        </div>
        <div class="cur-result" id="curResult">&mdash;</div>
        <div class="cur-inverse" id="curInverse">&mdash;</div>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Exchange rates</h2></div>
      <div class="p-lede">Live price of one <span id="curBaseName">from</span> in every currency the source publishes. Click a row to make it the target currency.</div>
      <div class="cur-table" id="curTable"></div>
      <div class="empty pn-hide" id="pnNoResults">No matching currency</div>
    </section>
    <style>
      .cur-conv { padding: 4px 20px 18px; }
      .cur-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
      .cur-row input, .cur-row select {
        padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg); color: var(--text); font-size: 13.5px; outline: none;
      }
      .cur-row input { width: 150px; }
      .cur-row select { flex: 1; min-width: 150px; }
      .cur-swap {
        width: 38px; height: 38px; flex-shrink: 0; border-radius: 50%;
        border: 1px solid var(--border); background: var(--bg); color: var(--text-dim);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        transition: border-color .1s ease, color .1s ease;
      }
      .cur-swap:hover { border-color: var(--accent); color: var(--accent); }
      .cur-swap svg { width: 17px; height: 17px; }
      .cur-result { font-size: 21px; font-weight: 650; margin-top: 16px; letter-spacing: -.01em; color: var(--text); }
      .cur-inverse { font-size: 12px; color: var(--text-dim); margin-top: 4px; }
      .cur-table { padding: 2px 20px 18px; max-height: 460px; overflow-y: auto; }
      .cur-tr {
        display: flex; align-items: center; gap: 10px;
        padding: 8px 10px; border-radius: 8px; cursor: pointer;
        border-bottom: 1px solid var(--border);
        transition: background-color .1s ease;
      }
      .cur-tr:last-child { border-bottom: none; }
      .cur-tr:hover { background: var(--hover); }
      .cur-code { font-weight: 650; font-size: 12.5px; width: 52px; color: var(--text); }
      .cur-name { flex: 1; min-width: 0; font-size: 12.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cur-rate { font-size: 12.5px; color: var(--text); font-variant-numeric: tabular-nums; }
      .cur-stale { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; }
      .cur-stale.live { background: color-mix(in srgb, var(--ok, #22a06b) 16%, transparent); color: var(--ok, #22a06b); }
      .cur-stale.old { background: color-mix(in srgb, #e8b34b 18%, transparent); color: #b98a2c; }
      body.dark .cur-stale.old { color: #e8b34b; }
      .cur-off { padding: 26px 20px; color: var(--text-dim); font-size: 13px; }
    </style>
  `;
  const script = `
    (function () {
      // The currency-name table ships pre-rendered from main.js's pages
      // module (one JSON blob — the page never needs a Node-side call).
      var CURRENCY_NAMES = ${JSON.stringify(CURRENCY_NAMES)};
      function currencyName(code) { return CURRENCY_NAMES[code] || code; }
      var rates = null;      // the shared USD table: code → units per 1 USD
      var ratesAt = 0;       // when the table was fetched
      var ratesStale = false;
      var ratesSource = '';
      var prefs = { from: 'USD', to: 'EUR', amount: '1' };
      function fmt(n) {
        if (!Number.isFinite(n)) return '\u2014';
        if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
        if (Math.abs(n) >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
        return n.toLocaleString('en-US', { maximumFractionDigits: 6 });
      }
      function convert(v) {
        if (!rates) return null;
        var f = rates[prefs.from], t = rates[prefs.to];
        if (!Number.isFinite(f) || !Number.isFinite(t)) return null;
        return v * t / f;
      }
      function renderStamp() {
        var el = document.getElementById('curStamp');
        if (!rates) { el.textContent = 'Rates are unavailable right now \u2014 the last table will appear the next time the browser is online.'; return; }
        var when = new Date(ratesAt);
        var stamp = when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        var tag = ratesStale
          ? '<span class="cur-stale old">offline \u2014 rates from ' + stamp + '</span>'
          : '<span class="cur-stale live">updated ' + stamp + '</span>';
        el.innerHTML = 'USD-based table via ' + escapeHtml(ratesSource || 'the rate feed') + ' \u00b7 ' + tag;
      }
      function renderConverter() {
        var amt = parseFloat(String(document.getElementById('curAmount').value).replace(/[^0-9.eE+\\-]/g, ''));
        if (!Number.isFinite(amt)) { document.getElementById('curResult').textContent = '\u2014'; document.getElementById('curInverse').textContent = '\u2014'; return; }
        var out = convert(amt);
        document.getElementById('curResult').textContent = rates
          ? fmt(amt) + ' ' + prefs.from + ' = ' + fmt(out) + ' ' + prefs.to
          : '\u2014';
        var one = convert(1);
        document.getElementById('curInverse').textContent = (rates && Number.isFinite(one))
          ? '1 ' + prefs.to + ' = ' + fmt(1 / one) + ' ' + prefs.from
          : '\u2014';
      }
      function renderTable() {
        var tb = document.getElementById('curTable');
        if (!rates) {
          tb.innerHTML = '<div class="cur-off">No rates yet \u2014 connect to the internet and press Refresh rates.</div>';
          return;
        }
        document.getElementById('curBaseName').textContent = prefs.from;
        var codes = Object.keys(rates).sort(function (a, b) { return (currencyName(a) || a).localeCompare(currencyName(b) || b); });
        var html = '';
        for (var i = 0; i < codes.length; i++) {
          var code = codes[i];
          var r = rates[code] / (rates[prefs.from] || 1);
          if (!Number.isFinite(r)) continue;
          html += '<div class="cur-tr" data-filter data-code="' + escapeHtml(code) + '">' +
            '<span class="cur-code">' + escapeHtml(code) + '</span>' +
            '<span class="cur-name">' + escapeHtml(currencyName(code)) + '</span>' +
            '<span class="cur-rate">' + fmt(r) + '</span></div>';
        }
        tb.innerHTML = html;
        tb.querySelectorAll('.cur-tr').forEach(function (row) {
          row.addEventListener('click', function () {
            prefs.to = row.getAttribute('data-code') || prefs.to;
            savePrefs();
            fillSelects();
            renderConverter();
          });
        });
        var box = document.getElementById('pnSearch');
        if (box && typeof panelFilter === 'function') panelFilter();
      }
      function fillSelects() {
        var from = document.getElementById('curFrom'), to = document.getElementById('curTo');
        var codes = rates ? Object.keys(rates).sort(function (a, b) { return (currencyName(a) || a).localeCompare(currencyName(b) || b); }) : [prefs.from, prefs.to];
        var opts = function (sel) {
          var html = '';
          for (var i = 0; i < codes.length; i++) html += '<option value="' + escapeHtml(codes[i]) + '">' + escapeHtml(codes[i] + ' \u00b7 ' + currencyName(codes[i])) + '</option>';
          sel.innerHTML = html;
        };
        opts(from); opts(to);
        from.value = codes.indexOf(prefs.from) !== -1 ? prefs.from : codes[0];
        to.value = codes.indexOf(prefs.to) !== -1 ? prefs.to : (codes[1] || codes[0]);
        prefs.from = from.value; prefs.to = to.value;
      }
      function savePrefs() {
        prefs.amount = document.getElementById('curAmount').value;
        try { if (window.internalAPI && window.internalAPI.sharedStoreSet) window.internalAPI.sharedStoreSet('currencyPrefs', prefs); } catch (e) { /* session-only then */ }
      }
      function load() {
        var p = window.internalAPI && window.internalAPI.currencyRates ? window.internalAPI.currencyRates(false) : Promise.resolve({ ok: false });
        p.then(function (res) {
          if (res && res.ok) {
            rates = res.rates; ratesAt = res.at || Date.now(); ratesStale = !!res.stale; ratesSource = res.source || '';
          } else {
            rates = null;
          }
          fillSelects(); renderStamp(); renderConverter(); renderTable();
        }).catch(function () {
          rates = null; renderStamp(); renderTable();
        });
      }
      document.getElementById('curRefresh').addEventListener('click', function () {
        var btn = this;
        btn.disabled = true;
        var p = window.internalAPI && window.internalAPI.currencyRates ? window.internalAPI.currencyRates(true) : Promise.resolve({ ok: false });
        p.then(function (res) {
          btn.disabled = false;
          if (res && res.ok) { rates = res.rates; ratesAt = res.at || Date.now(); ratesStale = !!res.stale; ratesSource = res.source || ''; showToast('Rates refreshed'); }
          else { rates = null; showToast('Could not refresh rates \u2014 check the connection'); }
          fillSelects(); renderStamp(); renderConverter(); renderTable();
        }).catch(function () { btn.disabled = false; showToast('Could not refresh rates'); });
      });
      document.getElementById('curFrom').addEventListener('change', function () { prefs.from = this.value; savePrefs(); renderTable(); renderConverter(); });
      document.getElementById('curTo').addEventListener('change', function () { prefs.to = this.value; savePrefs(); renderConverter(); });
      document.getElementById('curAmount').addEventListener('input', renderConverter);
      document.getElementById('curAmount').addEventListener('change', savePrefs);
      document.getElementById('curSwap').addEventListener('click', function () {
        var t = prefs.from; prefs.from = prefs.to; prefs.to = t;
        savePrefs(); fillSelects(); renderTable(); renderConverter();
      });
      // The New Tab widget (another document) changed the pair — follow it.
      document.addEventListener('dbstore', function (e) {
        if (e.detail && e.detail.key === 'currencyPrefs' && e.detail.value && typeof e.detail.value === 'object') {
          prefs = Object.assign(prefs, e.detail.value);
          var amt = document.getElementById('curAmount');
          if (typeof prefs.amount === 'string' && prefs.amount) amt.value = prefs.amount;
          fillSelects(); renderTable(); renderConverter();
        }
      });
      if (window.internalAPI && window.internalAPI.sharedStoreGet) {
        window.internalAPI.sharedStoreGet('currencyPrefs').then(function (v) {
          if (v && typeof v === 'object') {
            prefs = Object.assign(prefs, v);
            if (typeof prefs.amount === 'string' && prefs.amount) document.getElementById('curAmount').value = prefs.amount;
            fillSelects(); renderTable(); renderConverter();
          }
        }).catch(function () { /* defaults hold */ });
      }
      load();
    })();
  `;
  return panelShell({ title: 'Currency', active: 'apps', search: 'Search currency', body: body, script: script });
}

// ---------------- saved pages (daybreak://saved, 1.6.0) ----------------

// The manager for the pages kept on disk through the site-info popup's
// "Save page for offline use" action (each is one self-contained MHTML
// file, so the list is title + source URL + date + size and nothing else).
// Open loads the saved copy as a tab of this window; Remove deletes the
// file and the row (behind a confirm, like every destructive action here).
// The list refreshes itself through the store auto-sync ('savedpages'),
// so a page saved from another window appears without a reload.
function savedPagesPage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Saved pages</h2><span style="flex:1"></span><span id="svCount" style="font-size:12px;color:var(--text-dim)"></span></div>
      <div class="p-lede">Full copies of web pages &mdash; text, images and layout included &mdash; that open exactly as saved, even with no internet. Save a page from its site-info popup (the button in front of the address bar). Update re-fetches the page from its live source and replaces the saved copy; Open reads the copy you already have.</div>
      <div id="svList"></div>
    </section>
    <style>
      .sv-row {
        display: flex; align-items: center; gap: 12px;
        padding: 11px 20px; border-bottom: 1px solid var(--border);
      }
      .sv-row:last-child { border-bottom: none; }
      .sv-main { flex: 1; min-width: 0; }
      .sv-title { font-size: 13px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sv-url { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
      .sv-meta { font-size: 11px; color: var(--text-dim); flex-shrink: 0; }
      .sv-acts { display: flex; gap: 6px; flex-shrink: 0; }
      .sv-acts button { font-size: 11.5px; padding: 5px 11px; }
      .sv-acts button:disabled { opacity: .55; cursor: default; }
      .sv-empty { padding: 30px 20px; color: var(--text-dim); font-size: 13px; text-align: center; }
    </style>
  `;
  const script = `
    (function () {
      var items = [];
      function hostOf(u) {
        try { return new URL(u).hostname.replace(/^www\\./, '') || u; } catch (e) { return u; }
      }
      function kb(n) {
        n = Number(n) || 0;
        if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
        return Math.max(1, Math.round(n / 1024)) + ' KB';
      }
      var updating = {}; // id -> true while that row's Update runs
      function render() {
        var list = document.getElementById('svList');
        document.getElementById('svCount').textContent = items.length
          ? items.length + (items.length === 1 ? ' page' : ' pages') + ' on this device'
          : '';
        if (!items.length) {
          list.innerHTML = '<div class="sv-empty">No saved pages yet. Open a web page, click the button in front of the address bar, and choose \\u201cSave page for offline use\\u201d.</div>';
          return;
        }
        var html = '';
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          var when = new Date(it.createdAt);
          var stamp = when.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
          var busy = updating[it.id];
          var canUpdate = /^https?:\\/\\//i.test(it.url || '');
          html += '<div class="sv-row" data-filter data-svid="' + escapeHtml(it.id) + '">' +
            '<div class="sv-main"><div class="sv-title">' + escapeHtml(it.title || 'Saved page') + '</div>' +
            '<div class="sv-url">' + escapeHtml(hostOf(it.url)) + '</div></div>' +
            '<span class="sv-meta">' + escapeHtml(stamp) + ' \\u00b7 ' + escapeHtml(kb(it.size)) + '</span>' +
            '<div class="sv-acts">' +
            (canUpdate ? '<button class="secondary" data-update="' + escapeHtml(it.id) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Updating\\u2026' : 'Update') + '</button>' : '') +
            '<button class="secondary" data-open="' + escapeHtml(it.id) + '">Open</button>' +
            '<button class="secondary" data-remove="' + escapeHtml(it.id) + '">Remove</button></div></div>';
        }
        list.innerHTML = html;
        list.querySelectorAll('[data-update]').forEach(function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-update');
            updating[id] = true;
            render();
            window.internalAPI.updateSavedPage(id).then(function (res) {
              updating[id] = false;
              if (!res || !res.ok) showToast((res && res.error) || 'Could not update the saved page.');
              load();
            }).catch(function () {
              updating[id] = false;
              showToast('Could not update the saved page.');
              load();
            });
          });
        });
        list.querySelectorAll('[data-open]').forEach(function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-open');
            window.internalAPI.openSavedPage(id).then(function (res) {
              if (!res || !res.ok) showToast((res && res.error) || 'Could not open the saved page.');
            }).catch(function () { showToast('Could not open the saved page.'); });
          });
        });
        list.querySelectorAll('[data-remove]').forEach(function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-remove');
            var row = items.find(function (x) { return x.id === id; });
            if (!confirm('Remove \\u201c' + ((row && row.title) || 'this saved page') + '\\u201d? The saved copy is deleted from disk.')) return;
            window.internalAPI.removeSavedPage(id).then(function () { load(); }).catch(function () { showToast('Could not remove the saved page.'); });
          });
        });
        var box = document.getElementById('pnSearch');
        if (box && typeof panelFilter === 'function') panelFilter();
      }
      function load() {
        window.internalAPI.getSavedPages().then(function (res) {
          items = (res && Array.isArray(res.items)) ? res.items : [];
          render();
        }).catch(function () { items = []; render(); });
      }
      onStoreSync('savedpages', load);
      load();
    })();
  `;
  return panelShell({ title: 'Saved pages', active: 'apps', search: 'Search saved pages', body: body, script: script });
}

// ---------------- translate (daybreak://translate, 1.6.0) ----------------

// The full language set, keyed by the codes the translation engine speaks
// (Google's list — MyMemory resolves a large overlap). Pre-rendered into
// the page's script as one JSON blob exactly like CURRENCY_NAMES above:
// the page never needs a Node-side call to fill its language pickers, and
// detected codes from the engine map back to readable names here.
const LANGUAGES = {
  af: 'Afrikaans', sq: 'Albanian', am: 'Amharic', ar: 'Arabic', hy: 'Armenian',
  as: 'Assamese', ay: 'Aymara', az: 'Azerbaijani', bm: 'Bambara', eu: 'Basque',
  be: 'Belarusian', bn: 'Bengali', bho: 'Bhojpuri', bs: 'Bosnian', bg: 'Bulgarian',
  ca: 'Catalan', ceb: 'Cebuano', ny: 'Chichewa', 'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)', co: 'Corsican', hr: 'Croatian', cs: 'Czech',
  da: 'Danish', dv: 'Dhivehi', doi: 'Dogri', nl: 'Dutch', en: 'English',
  eo: 'Esperanto', et: 'Estonian', ee: 'Ewe', fil: 'Filipino', fi: 'Finnish',
  fr: 'French', fy: 'Frisian', gl: 'Galician', ka: 'Georgian', de: 'German',
  el: 'Greek', gn: 'Guarani', gu: 'Gujarati', ht: 'Haitian Creole', ha: 'Hausa',
  haw: 'Hawaiian', he: 'Hebrew', hi: 'Hindi', hmn: 'Hmong', hu: 'Hungarian',
  is: 'Icelandic', ig: 'Igbo', ilo: 'Ilocano', id: 'Indonesian', ga: 'Irish',
  it: 'Italian', ja: 'Japanese', jv: 'Javanese', kn: 'Kannada', kk: 'Kazakh',
  km: 'Khmer', rw: 'Kinyarwanda', gom: 'Konkani', ko: 'Korean', kri: 'Krio',
  ku: 'Kurdish (Kurmanji)', ckb: 'Kurdish (Sorani)', ky: 'Kyrgyz', lo: 'Lao',
  la: 'Latin', lv: 'Latvian', ln: 'Lingala', lt: 'Lithuanian', lg: 'Luganda',
  lb: 'Luxembourgish', mk: 'Macedonian', mai: 'Maithili', mg: 'Malagasy',
  ms: 'Malay', ml: 'Malayalam', mt: 'Maltese', mi: 'Maori', mr: 'Marathi',
  'mni-Mtei': 'Meiteilon (Manipuri)', lus: 'Mizo', mn: 'Mongolian',
  my: 'Myanmar (Burmese)', ne: 'Nepali', no: 'Norwegian', or: 'Odia (Oriya)',
  om: 'Oromo', ps: 'Pashto', fa: 'Persian', pl: 'Polish', pt: 'Portuguese',
  pa: 'Punjabi', ro: 'Romanian', ru: 'Russian', sm: 'Samoan', sa: 'Sanskrit',
  gd: 'Scots Gaelic', nso: 'Sepedi', sr: 'Serbian', st: 'Sesotho', sn: 'Shona',
  sd: 'Sindhi', si: 'Sinhala', sk: 'Slovak', sl: 'Slovenian', so: 'Somali',
  es: 'Spanish', su: 'Sundanese', sw: 'Swahili', sv: 'Swedish', tg: 'Tajik',
  ta: 'Tamil', tt: 'Tatar', te: 'Telugu', th: 'Thai', ti: 'Tigrinya',
  ts: 'Tsonga', tr: 'Turkish', tk: 'Turkmen', ak: 'Twi', uk: 'Ukrainian',
  ur: 'Urdu', ug: 'Uyghur', uz: 'Uzbek', vi: 'Vietnamese', cy: 'Welsh',
  xh: 'Xhosa', yi: 'Yiddish', yo: 'Yoruba', zu: 'Zulu'
};

// The Translate app. A two-pane translator over the main process's engine
// (see the translate section in main.js): the page itself never touches
// the network, it calls one IPC and renders the answer — the same shape
// the Currency app uses for its rates. Everything the app promises is
// kept honestly:
//   • online, the engine asks Google's free endpoint with a MyMemory
//     fallback and the answer lands in the right pane with its provider;
//   • offline, anything translated before answers from the persisted
//     history and is stamped "from history — offline", while a never-seen
//     text reports an honest offline state instead of pretending;
//   • the Settings card holds the automatic target language — the one the
//     right-click "Translate" flow uses — plus type-to-translate and the
//     history switch;
//   • the History card doubles as the offline cache's window: reuse a row
//     with one click, delete one, clear all.
// A right-click "Translate <selection>" lands here with the text in the
// query string (?text=…), which is picked up on boot and translated at
// once — the flow is: select, right-click, read.
function translatePage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Translate</h2></div>
      <div class="p-lede">Translate text between 100+ languages. It works online with the provider you pick &mdash; and offline, anything you translated before still translates from the app&rsquo;s own history.</div>
      <div class="tr-wrap">
        <div class="tr-bar">
          <select id="trFrom" aria-label="Translate from"></select>
          <button class="tr-swap" id="trSwap" title="Swap the two languages" aria-label="Swap languages">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13"/><polyline points="3.5 13.5 7 17 10.5 13.5"/><path d="M17 20V7"/><polyline points="13.5 10.5 17 7 20.5 10.5"/></svg>
          </button>
          <select id="trTo" aria-label="Translate into"></select>
        </div>
        <div class="tr-panes">
          <div class="tr-pane">
            <textarea id="trSource" placeholder="Type or paste text to translate" spellcheck="false" maxlength="5000"></textarea>
            <div class="tr-meta">
              <span class="tr-detect" id="trDetect">&nbsp;</span>
              <span class="tr-flex"></span>
              <button class="tr-mini" id="trClear">Clear</button>
              <span class="tr-count" id="trCount">0 / 5,000</span>
            </div>
          </div>
          <div class="tr-pane tr-outpane">
            <div class="tr-result" id="trResult"></div>
            <div class="tr-meta">
              <span class="tr-detect" id="trStatus">&nbsp;</span>
              <span class="tr-flex"></span>
              <button class="tr-mini" id="trCopy" disabled>Copy</button>
            </div>
          </div>
        </div>
        <div class="tr-foot">
          <span class="tr-hint">Ctrl+Enter translates &middot; with type-to-translate on, new text runs by itself</span>
          <button class="secondary" id="trGo">Translate</button>
        </div>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Settings</h2></div>
      <div class="tr-settings">
        <div class="tr-setrow">
          <div class="tr-setmain">
            <div class="tr-settitle">Translate into</div>
            <div class="tr-setsub">The language every new translation targets &mdash; here, and when you right-click a selection on any page.</div>
          </div>
          <select id="trDefaultTo" aria-label="Default target language"></select>
        </div>
        <div class="tr-setrow">
          <div class="tr-setmain">
            <div class="tr-settitle">Translate as you type</div>
            <div class="tr-setsub">New text translates itself after a short pause. Turn off to translate only with the button or Ctrl+Enter.</div>
          </div>
          <label class="switch"><input type="checkbox" id="trAutoT" aria-label="Translate as you type"><span class="track"></span></label>
        </div>
        <div class="tr-setrow">
          <div class="tr-setmain">
            <div class="tr-settitle">Keep a translation history</div>
            <div class="tr-setsub">Remembered translations power the offline tier and the History card below. With it off, the app only works online.</div>
          </div>
          <label class="switch"><input type="checkbox" id="trHist" aria-label="Keep a translation history"><span class="track"></span></label>
        </div>
        <div class="tr-setrow">
          <div class="tr-setmain">
            <div class="tr-settitle">Translation provider</div>
            <div class="tr-setsub">Who does the translating. Auto asks the built-in chain in order &mdash; Google, then MyMemory. A specific provider is asked alone: nothing is rerouted behind your back, and if it fails the offline history still answers with what it remembers.</div>
          </div>
          <select id="trProvider" aria-label="Translation provider"></select>
        </div>
        <div class="tr-provpanel pn-hide" id="trLibrePanel">
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">Endpoint</div>
            <input type="text" id="trLibreUrl" spellcheck="false" placeholder="https://libretranslate.com/translate">
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">API key</div>
            <input type="text" id="trLibreKey" spellcheck="false" placeholder="Needed by some public instances">
          </div>
          <div class="tr-fieldhint">A LibreTranslate server speaks the same shape everywhere &mdash; point the endpoint at your own instance for a fully self-hosted setup.</div>
        </div>
        <div class="tr-provpanel pn-hide" id="trDeeplPanel">
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">API key</div>
            <input type="text" id="trDeeplKey" spellcheck="false" placeholder="DeepL authentication key">
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">Account</div>
            <select id="trDeeplTier" aria-label="DeepL account type">
              <option value="free">DeepL API Free</option>
              <option value="pro">DeepL API Pro</option>
            </select>
          </div>
          <div class="tr-fieldhint">Free keys end in &ldquo;:fx&rdquo; and are detected automatically &mdash; the account pick only matters for Pro keys.</div>
        </div>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Your providers</h2>
        <div class="p-actions"><button class="secondary" id="trProvToggle">Add a provider</button></div>
      </div>
      <div class="p-lede">Translate with any translate-shaped REST endpoint &mdash; a self-hosted engine, a company service, anything that takes a text and answers with one. Fill the URL with <code>{text}</code>, <code>{from}</code> and <code>{to}</code> placeholders, and (when the answer is JSON) the path of the translated string. Test it before saving; a saved provider shows up in the picker above.</div>
      <div id="trCustomList"><div class="empty">No custom providers yet &mdash; the four built-ins cover most needs.</div></div>
      <div id="trProvForm" class="tr-provform pn-hide">
        <div class="tr-provgrid">
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">Name</div>
            <input type="text" id="trProvName" spellcheck="false" placeholder="My engine">
          </div>
          <div class="tr-fieldrow tr-fieldwide">
            <div class="tr-fieldlab">Endpoint URL</div>
            <input type="text" id="trProvUrl" spellcheck="false" placeholder="https://translate.example.com/api?text={text}&amp;to={to}">
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">Method</div>
            <select id="trProvMethod" aria-label="HTTP method">
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </select>
          </div>
          <div class="tr-fieldrow tr-fieldwide pn-hide" id="trProvBodyRow">
            <div class="tr-fieldlab">JSON body</div>
            <textarea id="trProvBody" rows="3" spellcheck="false" placeholder="{ &quot;q&quot;: &quot;{text}&quot;, &quot;source&quot;: &quot;{from}&quot;, &quot;target&quot;: &quot;{to}&quot; }"></textarea>
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">JSON path</div>
            <input type="text" id="trProvPath" spellcheck="false" placeholder="data.translations[0].text">
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">API key</div>
            <input type="text" id="trProvKey" spellcheck="false" placeholder="Optional">
          </div>
          <div class="tr-fieldrow">
            <div class="tr-fieldlab">Key in</div>
            <select id="trProvKeyIn" aria-label="Where the API key goes">
              <option value="none">No key</option>
              <option value="header">Header</option>
              <option value="query">Query parameter</option>
            </select>
          </div>
          <div class="tr-fieldrow pn-hide" id="trProvKeyHeaderRow">
            <div class="tr-fieldlab">Header name</div>
            <input type="text" id="trProvKeyHeader" spellcheck="false" placeholder="X-API-Key">
          </div>
          <div class="tr-fieldrow pn-hide" id="trProvKeyParamRow">
            <div class="tr-fieldlab">Parameter name</div>
            <input type="text" id="trProvKeyParam" spellcheck="false" placeholder="key">
          </div>
        </div>
        <div class="tr-provfoot">
          <span class="tr-provtest" id="trProvTestOut"></span>
          <span class="tr-flex"></span>
          <button class="secondary" id="trProvTest">Test</button>
          <button class="action" id="trProvSave">Save provider</button>
        </div>
      </div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>History</h2>
        <div class="p-actions"><button class="secondary danger-text" id="trClearHist">Clear all</button></div>
      </div>
      <div class="p-lede">Everything you translated, newest first. Click a row to load it back into the panes &mdash; offline, this list is exactly what still translates.</div>
      <div id="trHistList"><div class="empty">Loading&hellip;</div></div>
      <div class="empty pn-hide" id="pnNoResults">No matching translations</div>
    </section>
    <style>
      .tr-wrap { padding: 2px 20px 18px; }
      .tr-bar { display: flex; gap: 10px; align-items: center; }
      .tr-bar select {
        flex: 1; min-width: 140px; padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg); color: var(--text); font-size: 13px; outline: none;
      }
      .tr-swap {
        width: 36px; height: 36px; flex-shrink: 0; border-radius: 50%;
        border: 1px solid var(--border); background: var(--bg); color: var(--text-dim);
        cursor: pointer; display: flex; align-items: center; justify-content: center;
        transition: border-color .1s ease, color .1s ease;
      }
      .tr-swap:hover { border-color: var(--accent); color: var(--accent); }
      .tr-swap svg { width: 16px; height: 16px; }
      .tr-panes { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
      @media (max-width: 860px) { .tr-panes { grid-template-columns: 1fr; } }
      .tr-pane {
        display: flex; flex-direction: column; min-width: 0;
        border: 1px solid var(--border); border-radius: 10px; background: var(--bg);
      }
      .tr-outpane { background: color-mix(in srgb, var(--accent) 4%, var(--bg)); }
      #trSource {
        flex: 1; min-height: 190px; resize: vertical; border: none; outline: none;
        padding: 14px 14px 6px; background: transparent; color: var(--text);
        font: 15px/1.55 inherit; font-family: inherit;
      }
      .tr-result {
        flex: 1; min-height: 190px; padding: 14px; overflow-y: auto;
        font-size: 15px; line-height: 1.55; color: var(--text); white-space: pre-wrap;
        word-break: break-word;
      }
      .tr-result.busy { opacity: .55; }
      .tr-result .tr-idle { color: var(--text-dim); font-size: 13px; }
      .tr-meta { display: flex; align-items: center; gap: 10px; padding: 6px 12px 8px; }
      .tr-flex { flex: 1; }
      .tr-detect { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tr-count { font-size: 11px; color: var(--text-dim); font-variant-numeric: tabular-nums; flex-shrink: 0; }
      .tr-count.near { color: var(--danger, #c5221f); }
      .tr-mini {
        border: none; background: none; color: var(--text-dim); font-size: 11.5px;
        cursor: pointer; padding: 3px 6px; border-radius: 6px; flex-shrink: 0;
        transition: color .1s ease, background-color .1s ease;
      }
      .tr-mini:hover:not(:disabled) { color: var(--text); background: var(--hover); }
      .tr-mini:disabled { opacity: .45; cursor: default; }
      .tr-foot { display: flex; align-items: center; gap: 12px; margin-top: 12px; }
      .tr-hint { flex: 1; font-size: 11.5px; color: var(--text-dim); }
      .tr-chip {
        display: inline-block; padding: 2px 9px; border-radius: 999px;
        font-size: 11px; font-weight: 600; margin-left: 8px;
      }
      .tr-chip.live { background: color-mix(in srgb, var(--ok, #22a06b) 16%, transparent); color: var(--ok, #22a06b); }
      .tr-chip.old { background: color-mix(in srgb, #e8b34b 18%, transparent); color: #b98a2c; }
      body.dark .tr-chip.old { color: #e8b34b; }
      .tr-settings { padding: 2px 20px 14px; }
      .tr-setrow { display: flex; align-items: center; gap: 16px; padding: 13px 0; border-bottom: 1px solid var(--border); }
      .tr-setrow:last-child { border-bottom: none; }
      .tr-setmain { flex: 1; min-width: 0; }
      .tr-settitle { font-size: 13.5px; color: var(--text); font-weight: 500; }
      .tr-setsub { font-size: 11.5px; color: var(--text-dim); margin-top: 3px; line-height: 1.45; }
      .tr-setrow select {
        flex-shrink: 0; width: 190px; padding: 8px 11px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg); color: var(--text); font-size: 12.5px; outline: none;
      }
      /* ---- provider settings (1.6.0) ----
         The provider pick + its two built-in detail panels (LibreTranslate's
         endpoint/key, DeepL's key/tier), and the "Your providers" card with
         its add form. Form rows share one two-column grid; the panels and
         the form open/close with a plain display flip (nothing to animate
         that would cost a repaint loop). */
      .tr-provpanel { padding: 4px 0 14px; border-bottom: 1px solid var(--border); }
      .tr-fieldrow { display: flex; align-items: center; gap: 10px; padding: 5px 0; }
      .tr-fieldlab { flex-shrink: 0; width: 108px; font-size: 11.5px; color: var(--text-dim); }
      .tr-fieldrow input, .tr-fieldrow select, .tr-provgrid textarea {
        flex: 1; min-width: 0; padding: 8px 11px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg); color: var(--text); font-size: 12.5px; outline: none;
        font-family: inherit;
      }
      .tr-fieldrow input:focus, .tr-fieldrow select:focus, .tr-provgrid textarea:focus { border-color: var(--accent); }
      .tr-fieldhint { font-size: 11px; color: var(--text-dim); line-height: 1.5; padding: 6px 0 0 118px; }
      .tr-provform { margin-top: 12px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 10px; background: color-mix(in srgb, var(--accent) 3%, var(--bg)); }
      .tr-provgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 18px; }
      @media (max-width: 860px) { .tr-provgrid { grid-template-columns: 1fr; } }
      .tr-provfoot { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
      .tr-flex { flex: 1; }
      .tr-provtest { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tr-provtest.ok { color: var(--ok, #22a06b); }
      .tr-provtest.err { color: var(--danger, #c5221f); }
      .tr-custom-row { cursor: default; }
      .tr-custom-row .p-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tr-provform code, .p-lede code {
        font-size: 11.5px; background: var(--hover); border: 1px solid var(--border);
        border-radius: 5px; padding: 1px 5px; color: var(--text);
      }
      /* Pill toggle switch (checkbox is real and focusable, only visuals are custom) */
      .switch { position: relative; display: inline-block; width: 38px; height: 20px; flex-shrink: 0; }
      .switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
      .switch .track {
        position: absolute; inset: 0; border-radius: 10px; background: var(--border);
        transition: background .14s ease; pointer-events: none;
      }
      .switch .track::after {
        content: ""; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px;
        border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25);
        transition: transform .14s ease;
      }
      .switch input:checked + .track { background: var(--accent); }
      .switch input:checked + .track::after { transform: translateX(18px); }
      .switch input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
      .tr-hist-row { cursor: pointer; }
      .tr-hist-text { min-width: 0; }
      .tr-hist-text .p-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
      .tr-hist-text .p-sub { white-space: normal; }
    </style>
  `;
  const script = `
    (function () {
      var LANGUAGES = ${JSON.stringify(LANGUAGES)};
      function langName(code) { return LANGUAGES[code] || code || ''; }
      var MAX = 5000;
      var prefs = { to: 'en', from: 'auto', autoTranslate: true, saveHistory: true, provider: 'auto', providers: [], libreUrl: '', libreKey: '', deeplKey: '', deeplTier: 'free' };
      var lastResult = '';        // the pane's current content (for Copy)
      var lastDetected = '';      // the engine's last detected language
      var seq = 0;                // response token: a slower older answer never overwrites a newer one
      var debounceTimer = null;

      function fillSelect(sel, withAuto) {
        var opts = withAuto ? ['<option value="auto">Detect language</option>'] : [];
        var codes = Object.keys(LANGUAGES);
        for (var i = 0; i < codes.length; i++) {
          opts.push('<option value="' + escapeHtml(codes[i]) + '">' + escapeHtml(langName(codes[i])) + '</option>');
        }
        sel.innerHTML = opts.join('');
      }
      function q(id) { return document.getElementById(id); }

      function setBusy(busy) {
        q('trResult').classList.toggle('busy', !!busy);
        q('trGo').disabled = !!busy;
      }
      function setCount() {
        var n = q('trSource').value.length;
        var el = q('trCount');
        el.textContent = n.toLocaleString('en-US') + ' / 5,000';
        el.classList.toggle('near', n >= MAX - 200);
      }
      function renderResult(out) {
        var el = q('trResult');
        if (!out) { el.innerHTML = '<div class="tr-idle">The translation appears here.</div>'; q('trCopy').disabled = true; q('trStatus').textContent = '\\u00a0'; return; }
        lastResult = out.result || '';
        // The translated text is page-controlled content from the engine —
        // rendered through textContent, never parsed as markup.
        el.textContent = lastResult;
        q('trCopy').disabled = !lastResult;
        var st = q('trStatus');
        var who = out.provider === 'history' ? 'Translated from history'
          : 'Translated with ' + (out.providerName || out.provider || 'the engine');
        st.textContent = who + (out.stale ? ' \\u2014 offline' : '');
        if (out.detected) {
          q('trDetect').textContent = langName(out.detected) + (prefs.from === 'auto' ? ' \\u2014 detected' : '');
        } else {
          q('trDetect').textContent = langName(q('trFrom').value === 'auto' ? '' : q('trFrom').value) || '\\u00a0';
        }
      }
      function renderOffline() {
        q('trResult').innerHTML = '<div class="tr-idle">You are offline \\u2014 and this text was never translated before, so there is nothing saved to show.<br><br>Connect to the internet to translate it; anything you translate while online stays available offline from then on.</div>';
        q('trStatus').textContent = 'Offline';
        q('trCopy').disabled = true;
        setBusy(false);
      }

      function translateNow() {
        var text = q('trSource').value.trim();
        if (!text) { renderResult(null); q('trDetect').textContent = '\\u00a0'; return; }
        var from = q('trFrom').value || 'auto';
        var to = q('trTo').value || prefs.to || 'en';
        var mine = ++seq;
        setBusy(true);
        window.internalAPI.translateText(text, from, to).then(function (res) {
          if (mine !== seq) return; // a newer request answered first — drop this one
          setBusy(false);
          if (res && res.ok) {
            lastDetected = res.detected || '';
            renderResult(res);
          } else if (res && res.reason === 'offline') {
            renderOffline();
          } else {
            q('trResult').innerHTML = '<div class="tr-idle">The translation could not be completed. Try again in a moment.</div>';
            q('trStatus').textContent = 'Error';
            q('trCopy').disabled = true;
          }
        }).catch(function () {
          if (mine !== seq) return;
          setBusy(false);
          q('trResult').innerHTML = '<div class="tr-idle">The translation could not be completed. Try again in a moment.</div>';
          q('trStatus').textContent = 'Error';
          q('trCopy').disabled = true;
        });
      }
      function queueTranslate() {
        if (!prefs.autoTranslate) return;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(translateNow, 700);
      }

      // ---- history ----
      function fmtTime(ts) {
        var d = new Date(ts);
        var today = new Date();
        var sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
        return sameDay
          ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
          : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      }
      function renderHistory(list) {
        var el = q('trHistList');
        if (!list.length) {
          el.innerHTML = '<div class="empty">Translations you make will appear here \\u2014 and become available offline</div>';
        } else {
          // Built from textContent-escaped strings only: translated text is
          // arbitrary content, so it must never be parsed as markup.
          el.innerHTML = list.map(function (it) {
            var pair = langName(it.detected || it.from) + ' \\u2192 ' + langName(it.to);
            return '<div class="p-row tr-hist-row" data-filter data-id="' + escapeHtml(it.id) + '">' +
              '<div class="p-main tr-hist-text" style="min-width:0">' +
              '<div class="p-title">' + escapeHtml(it.text) + '</div>' +
              '<div class="p-sub">' + escapeHtml(it.result) + '</div>' +
              '<div class="p-sub">' + escapeHtml(pair) + ' \\u00b7 ' + escapeHtml(fmtTime(it.at)) + '</div></div>' +
              '<button class="icon-btn" data-use="' + escapeHtml(it.id) + '">Use</button>' +
              '<button class="icon-btn" data-del="' + escapeHtml(it.id) + '">Remove</button>' +
              '</div>';
          }).join('');
          el.querySelectorAll('.tr-hist-row').forEach(function (row) {
            row.addEventListener('click', function () { useRow(row.getAttribute('data-id')); });
          });
          el.querySelectorAll('button[data-use]').forEach(function (btn) {
            btn.addEventListener('click', function (e) { e.stopPropagation(); useRow(btn.getAttribute('data-use')); });
          });
          el.querySelectorAll('button[data-del]').forEach(function (btn) {
            btn.addEventListener('click', function (e) {
              e.stopPropagation();
              window.internalAPI.translateHistoryRemove(btn.getAttribute('data-del')).then(renderHistory);
            });
          });
        }
        panelFilter();
      }
      function useRow(id) {
        var row = hist.find(function (it) { return it.id === id; });
        if (!row) return;
        q('trSource').value = row.text;
        q('trFrom').value = row.from === 'auto' ? 'auto' : (row.detected || row.from);
        q('trTo').value = row.to;
        setCount();
        translateNow();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      var hist = [];
      function loadHistory() {
        window.internalAPI.translateHistory().then(function (list) { hist = list || []; renderHistory(hist); });
      }

      // ---- settings card ----
      function renderPrefs() {
        if (!LANGUAGES[prefs.to]) prefs.to = 'en';
        q('trTo').value = prefs.to;
        q('trFrom').value = prefs.from && (prefs.from === 'auto' || LANGUAGES[prefs.from]) ? prefs.from : 'auto';
        q('trDefaultTo').value = prefs.to;
        q('trAutoT').checked = prefs.autoTranslate !== false;
        q('trHist').checked = prefs.saveHistory !== false;
        renderProvider();
      }

      // ---- providers (1.6.0) ----
      // The provider pick rides prefs.provider; the custom definitions ride
      // prefs.providers. The select is rebuilt whenever the custom list
      // changes so a freshly saved provider is immediately pickable.
      var customProviders = [];
      function providerLabel(id) {
        if (id === 'auto') return 'Auto \\u2014 Google, then MyMemory';
        if (id === 'google') return 'Google';
        if (id === 'mymemory') return 'MyMemory';
        if (id === 'libretranslate') return 'LibreTranslate';
        if (id === 'deepl') return 'DeepL';
        var def = customProviders.find(function (p) { return p.id === id; });
        return def ? def.name + ' (custom)' : 'Auto \\u2014 Google, then MyMemory';
      }
      function renderProviderSelect() {
        var sel = q('trProvider');
        var ids = ['auto', 'google', 'mymemory', 'libretranslate', 'deepl'].concat(customProviders.map(function (p) { return p.id; }));
        sel.innerHTML = ids.map(function (id) {
          return '<option value="' + escapeHtml(id) + '">' + escapeHtml(providerLabel(id)) + '</option>';
        }).join('');
        sel.value = ids.indexOf(prefs.provider) !== -1 ? prefs.provider : 'auto';
      }
      function renderProvider() {
        renderProviderSelect();
        q('trLibrePanel').classList.toggle('pn-hide', prefs.provider !== 'libretranslate');
        q('trDeeplPanel').classList.toggle('pn-hide', prefs.provider !== 'deepl');
        q('trLibreUrl').value = prefs.libreUrl || '';
        q('trLibreKey').value = prefs.libreKey || '';
        q('trDeeplKey').value = prefs.deeplKey || '';
        q('trDeeplTier').value = prefs.deeplTier === 'pro' ? 'pro' : 'free';
        renderCustomList();
      }
      function renderCustomList() {
        var el = q('trCustomList');
        if (!customProviders.length) {
          el.innerHTML = '<div class="empty">No custom providers yet \\u2014 the four built-ins cover most needs.</div>';
          return;
        }
        // Provider names/URLs come from the user's own form: escaped, never
        // parsed as markup.
        el.innerHTML = customProviders.map(function (p) {
          var detail = (p.method || 'GET') + ' \\u00b7 ' + String(p.url || '').replace(/\{text\}/g, '{text}\\u2026');
          if (p.hasKey) detail += ' \\u00b7 with API key';
          return '<div class="p-row tr-custom-row" data-filter data-pid="' + escapeHtml(p.id) + '">' +
            '<div class="p-main" style="min-width:0">' +
            '<div class="p-title">' + escapeHtml(p.name) + '</div>' +
            '<div class="p-sub">' + escapeHtml(detail) + '</div></div>' +
            '<button class="icon-btn danger-text" data-delprov="' + escapeHtml(p.id) + '">Remove</button>' +
            '</div>';
        }).join('');
        el.querySelectorAll('button[data-delprov]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var id = btn.getAttribute('data-delprov');
            var next = customProviders.filter(function (p) { return p.id !== id; });
            window.internalAPI.translateSetPrefs({ providers: next, provider: prefs.provider === id ? 'auto' : prefs.provider }).then(function (res) {
              if (res && res.ok) {
                prefs = Object.assign({}, prefs, res.prefs);
                customProviders = res.prefs.providers || [];
                renderProvider();
                showToast('Provider removed');
              }
            });
          });
        });
        panelFilter();
      }
      function formProviderRaw() {
        return {
          name: q('trProvName').value.trim(),
          url: q('trProvUrl').value.trim(),
          method: q('trProvMethod').value,
          body: q('trProvBody').value.trim(),
          jsonPath: q('trProvPath').value.trim(),
          apiKey: q('trProvKey').value.trim(),
          keyIn: q('trProvKey').value.trim() ? q('trProvKeyIn').value : 'none',
          keyHeader: q('trProvKeyHeader').value.trim() || 'X-API-Key',
          keyParam: q('trProvKeyParam').value.trim() || 'key'
        };
      }
      function resetProvTest() {
        var out = q('trProvTestOut');
        out.textContent = '';
        out.classList.remove('ok', 'err');
      }

      // ---- boot ----
      fillSelect(q('trFrom'), true);
      fillSelect(q('trTo'), false);
      fillSelect(q('trDefaultTo'), false);
      window.internalAPI.translatePrefs().then(function (p) {
        prefs = p || prefs;
        customProviders = Array.isArray(prefs.providers) ? prefs.providers : [];
        renderPrefs();
        // The right-click flow lands here with ?text=… — fill the panes and
        // translate at once, against the Settings card's target language.
        var preset = '';
        try { preset = (new URLSearchParams(window.location.search)).get('text') || ''; } catch (e) { /* no query */ }
        if (preset) {
          q('trSource').value = preset.slice(0, MAX);
          setCount();
          translateNow();
        }
        loadHistory();
      });

      // ---- wiring ----
      q('trSource').addEventListener('input', function () { setCount(); queueTranslate(); });
      q('trSource').addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); translateNow(); }
      });
      q('trGo').addEventListener('click', function () { if (debounceTimer) clearTimeout(debounceTimer); translateNow(); });
      q('trClear').addEventListener('click', function () {
        q('trSource').value = ''; setCount(); seq++; setBusy(false); renderResult(null); q('trDetect').textContent = '\\u00a0'; q('trSource').focus();
      });
      q('trFrom').addEventListener('change', function () {
        if (debounceTimer) clearTimeout(debounceTimer);
        if (q('trSource').value.trim()) translateNow();
        else renderResult(null);
      });
      q('trTo').addEventListener('change', function () {
        window.internalAPI.translateSetPrefs({ to: q('trTo').value });
        q('trDefaultTo').value = q('trTo').value;
        if (debounceTimer) clearTimeout(debounceTimer);
        if (q('trSource').value.trim()) translateNow();
      });
      q('trDefaultTo').addEventListener('change', function () {
        q('trTo').value = q('trDefaultTo').value;
        window.internalAPI.translateSetPrefs({ to: q('trDefaultTo').value });
        if (q('trSource').value.trim()) translateNow();
      });
      q('trSwap').addEventListener('click', function () {
        var f = q('trFrom').value, t = q('trTo').value;
        q('trFrom').value = t;
        q('trTo').value = (f === 'auto') ? (lastDetected && LANGUAGES[lastDetected] ? lastDetected : 'en') : f;
        window.internalAPI.translateSetPrefs({ to: q('trTo').value });
        q('trDefaultTo').value = q('trTo').value;
        if (q('trSource').value.trim()) translateNow();
      });
      q('trAutoT').addEventListener('change', function () {
        prefs.autoTranslate = q('trAutoT').checked;
        window.internalAPI.translateSetPrefs({ autoTranslate: prefs.autoTranslate });
        if (prefs.autoTranslate) queueTranslate();
      });
      q('trHist').addEventListener('change', function () {
        prefs.saveHistory = q('trHist').checked;
        window.internalAPI.translateSetPrefs({ saveHistory: prefs.saveHistory });
        showToast(prefs.saveHistory ? 'Translations will be kept for offline use' : 'Translations are no longer kept');
      });

      // ---- provider wiring (1.6.0) ----
      q('trProvider').addEventListener('change', function () {
        var id = q('trProvider').value;
        window.internalAPI.translateSetPrefs({ provider: id }).then(function (res) {
          if (res && res.ok) {
            prefs = Object.assign({}, prefs, res.prefs);
            renderProvider();
            if (q('trSource').value.trim()) translateNow();
          } else {
            showToast('That provider could not be selected');
            renderProviderSelect();
          }
        });
      });
      ['trLibreUrl', 'trLibreKey'].forEach(function (id) {
        q(id).addEventListener('change', function () {
          var patch = {};
          patch[id === 'trLibreUrl' ? 'libreUrl' : 'libreKey'] = q(id).value.trim();
          window.internalAPI.translateSetPrefs(patch);
        });
      });
      q('trDeeplKey').addEventListener('change', function () {
        window.internalAPI.translateSetPrefs({ deeplKey: q('trDeeplKey').value.trim() });
      });
      q('trDeeplTier').addEventListener('change', function () {
        window.internalAPI.translateSetPrefs({ deeplTier: q('trDeeplTier').value });
      });

      // The "Your providers" form: visibility follows the toggle; body /
      // key-field visibility follows the method + key-in picks.
      q('trProvToggle').addEventListener('click', function () {
        var form = q('trProvForm');
        var show = form.classList.contains('pn-hide');
        form.classList.toggle('pn-hide', !show);
        q('trProvToggle').textContent = show ? 'Close the form' : 'Add a provider';
        if (show) { resetProvTest(); q('trProvName').focus(); }
      });
      q('trProvMethod').addEventListener('change', function () {
        q('trProvBodyRow').classList.toggle('pn-hide', q('trProvMethod').value !== 'POST');
      });
      q('trProvKeyIn').addEventListener('change', function () {
        var mode = q('trProvKeyIn').value;
        q('trProvKeyHeaderRow').classList.toggle('pn-hide', mode !== 'header');
        q('trProvKeyParamRow').classList.toggle('pn-hide', mode !== 'query');
      });
      q('trProvTest').addEventListener('click', function () {
        var out = q('trProvTestOut');
        out.classList.remove('ok', 'err');
        out.textContent = 'Testing\\u2026';
        window.internalAPI.translateProvidersTest(formProviderRaw()).then(function (res) {
          out.classList.remove('ok', 'err');
          if (res && res.ok) {
            out.classList.add('ok');
            out.textContent = 'Works \\u2014 \\u201c' + String(res.result || '').slice(0, 60) + (String(res.result || '').length > 60 ? '\\u2026' : '') + '\\u201d (' + (res.ms || 0) + ' ms, into ' + langName(res.to) + ')';
          } else {
            out.classList.add('err');
            out.textContent = (res && res.error) || 'The test failed';
          }
        }).catch(function () {
          out.classList.add('err');
          out.textContent = 'The test failed';
        });
      });
      q('trProvSave').addEventListener('click', function () {
        var raw = formProviderRaw();
        if (customProviders.length >= 8) { showToast('Eight custom providers is the limit'); return; }
        window.internalAPI.translateSetPrefs({ providers: customProviders.concat([raw]) }).then(function (res) {
          if (res && res.ok) {
            prefs = Object.assign({}, prefs, res.prefs);
            customProviders = res.prefs.providers || [];
            renderProvider();
            q('trProvForm').classList.add('pn-hide');
            q('trProvToggle').textContent = 'Add a provider';
            ['trProvName', 'trProvUrl', 'trProvBody', 'trProvPath', 'trProvKey'].forEach(function (id) { q(id).value = ''; });
            q('trProvMethod').value = 'GET';
            q('trProvKeyIn').value = 'none';
            q('trProvBodyRow').classList.add('pn-hide');
            q('trProvKeyHeaderRow').classList.add('pn-hide');
            q('trProvKeyParamRow').classList.add('pn-hide');
            resetProvTest();
            showToast('Provider saved \\u2014 pick it in the Settings card');
          } else {
            showToast('The provider is incomplete \\u2014 a name, an http(s) URL with {text} and (for POST) a body are required');
          }
        });
      });
      q('trClearHist').addEventListener('click', function () {
        if (hist.length && !window.confirm('Clear the whole translation history? Offline translations of these texts stop working.')) return;
        window.internalAPI.translateHistoryClear().then(function (list) { hist = list || []; renderHistory(hist); showToast('History cleared'); });
      });
      q('trCopy').addEventListener('click', function () {
        if (!lastResult) return;
        var done = function () { showToast('Translation copied'); };
        var fail = function () { showToast('The translation could not be copied'); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lastResult).then(done, function () { legacyCopy(); });
        } else { legacyCopy(); }
        function legacyCopy() {
          try {
            var ta = document.createElement('textarea');
            ta.value = lastResult;
            ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) done(); else fail();
          } catch (err) { fail(); }
        }
      });

      // A translation recorded elsewhere (the right-click flow) pushes a
      // 'translate' store broadcast — refresh the History card in place.
      onStoreSync('translate', loadHistory);
    })();
  `;
  return panelShell({ title: 'Translate', active: 'apps', search: 'Search translations', body: body, script: script });
}

// Small self-contained tools bundled into Daybreak, reachable from the new
// tab page and the Apps hub. Add an entry here (and its route in main.js's
// protocol.handle) for anything added later — nothing else needs to change.
const APPS = [
  {
    id: 'tasks',
    name: 'Tasks',
    mark: '\u2713',
    description: 'A local to-do list with due dates, filters and a progress line. Open tasks also show on the New Tab\u2019s Tasks widget. Everything stays on this device.',
    url: 'daybreak://tasks'
  },
  {
    id: 'notes',
    name: 'Notes',
    mark: 'N',
    description: 'A full writing app: rich text like a word processor, Markdown shortcuts, and real math formulas. Autosaved on this device.',
    url: 'daybreak://notes'
  },
  {
    id: 'calendar',
    name: 'Calendar',
    mark: '31',
    description: 'A local planner in the Proton Calendar shape: month, week and day views, colored calendars, drag-to-move events. Everything stays on this device.',
    url: 'daybreak://calendar'
  },
  {
    id: 'weather',
    name: 'Weather',
    mark: '\u00b0',
    description: 'Current conditions, the next 24 hours and a seven-day outlook for your saved places, in \u00b0C or \u00b0F. Shares the New Tab widget\u2019s places and unit.',
    url: 'daybreak://weather'
  },
  {
    id: 'time',
    name: 'Time',
    mark: 'T',
    description: 'A desk clock with world clocks for the cities you follow, plus reminders that fire real system notifications. Everything stays on this device.',
    url: 'daybreak://time'
  },
  {
    id: 'authenticator',
    name: 'Authenticator',
    mark: '2F',
    description: 'Local two-factor authentication codes. Everything stays on this device.',
    url: 'daybreak://2FA'
  },
  {
    id: 'clipboard',
    name: 'Clipboard history',
    mark: 'CB',
    description: 'Everything you copy on this computer, kept one click away. The last 1,000 copies, searchable.',
    url: 'daybreak://clipboard'
  },
  {
    id: 'currency',
    name: 'Currency',
    mark: '\u20ac',
    description: 'A live converter for 160+ currencies with a searchable rate table. The New Tab\u2019s Currency widget shares its pair and rates.',
    url: 'daybreak://currency'
  },
  {
    id: 'translate',
    name: 'Translate',
    mark: 'A\u6587',
    description: 'Translate text between 100+ languages \u2014 online, and offline for anything you translated before. Right-click a selection on any page to translate it in one click.',
    url: 'daybreak://translate'
  },
  {
    id: 'saved',
    name: 'Saved pages',
    mark: '\u2913',
    description: 'Full offline copies of web pages, saved from each page\u2019s site-info popup. They open exactly as saved, with no internet.',
    url: 'daybreak://saved'
  },
  {
    id: 'screenshot',
    name: 'Screenshot',
    mark: '\u25fa',
    description: 'Capture the page in front of you, any open page from the picker (even one in the background), the whole Daybreak window or the whole screen behind it \u2014 crop and mark it up, and keep every shot in a searchable history.',
    url: 'daybreak://screenshot'
  }
];

function appCardHtml(app) {
  return `
    <a class="app-card" data-filter href="${app.url}">
      <div class="app-card-mark">${escapeHtml(app.mark || app.name[0])}</div>
      <div class="app-card-name">${escapeHtml(app.name)}</div>
      <div class="app-card-desc">${escapeHtml(app.description)}</div>
    </a>
  `;
}

// ---------------- screenshots (daybreak://screenshot, 1.6.0) ----------------
//
// The Screenshot app, three parts on one page:
//   1. CAPTURE — five ways over the main process's capture engine: the
//      visible area of the page in front of you, the WHOLE scrollable page
//      (debugger captureBeyondViewport), the whole Daybreak window (chrome +
//      page composited), ANY OPEN PAGE from the picker (main wakes frozen
//      pages and grabs their frame through the compositor — the tab never
//      needs to be in front), or the whole SCREEN the window sits on, with
//      the optional "hide Daybreak while capturing" drop so the shot shows
//      what is BEHIND the browser. A capture opens the editor in a new tab,
//      so the page being shot stays exactly where it was.
//   2. EDITOR — crop with 8 draggable handles, a pen with colors and sizes,
//      a translucent highlighter, a stroke eraser, undo/redo across the
//      whole edit, 90-degree rotation. Everything rasterizes to one PNG on
//      Save; Copy puts the flat result straight on the clipboard.
//   3. HISTORY — every saved shot, newest first, kept in the Screenshots
//      folder and indexed in screenshots.json, so shots from yesterday are
//      still here tomorrow. Blocks (grid) or Rows (list) display, a search
//      box, and rename/delete/open/copy/reveal per shot.
//
// The editor draws strokes in IMAGE coordinates, so crop and rotate remap
// them with the picture and every output is exactly what the canvas shows.
function screenshotPage() {
  const css = `
    html, body { height: 100%; }
    body { margin: 0; background: #f0f2f5; color: #202124;
      font: 13.5px/1.45 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased; }
    body.dark { background: #131417; color: #e8eaed; }
    #spRoot { min-height: 100vh; display: flex; flex-direction: column; }
    /* The header breathes on two rows: the title row (with the hide-while-
       capturing option parked at its right), then the capture actions row.
       The first cut packed title + five capture buttons + the checkbox into
       ONE 33px row — on any normal window width it either truncated the
       labels or wrapped mid-button, which read as crowded. */
    #spHead {
      position: sticky; top: 0; z-index: 6; display: flex; flex-direction: column;
      gap: 11px; padding: 13px 22px 15px; background: #ffffff; border-bottom: 1px solid #dadce0;
    }
    body.dark #spHead { background: #1b1c1f; border-bottom-color: #303134; }
    #spHeadTop { display: flex; align-items: center; gap: 14px; }
    #spTitle { font-size: 17px; font-weight: 650; letter-spacing: .1px; display: flex; align-items: center; gap: 10px; }
    #spTitle svg { width: 21px; height: 21px; stroke: #0b57d0; fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    body.dark #spTitle svg { stroke: #8ab4f8; }
    .sp-spring { flex: 1 1 auto; }
    .sp-cap {
      display: inline-flex; align-items: center; gap: 8px; height: 37px; padding: 0 17px;
      border: none; border-radius: 19px; background: #0b57d0; color: #fff; font: inherit;
      font-size: 13px; font-weight: 550; cursor: pointer; transition: filter .12s ease, transform .08s ease;
    }
    .sp-cap:hover { filter: brightness(1.08); } .sp-cap:active { transform: scale(.985); }
    .sp-cap.alt { background: transparent; color: #0b57d0; box-shadow: inset 0 0 0 1.5px rgba(11, 87, 208, .5); }
    body.dark .sp-cap.alt { color: #8ab4f8; box-shadow: inset 0 0 0 1.5px rgba(138, 180, 248, .5); }
    .sp-cap svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .sp-cap:disabled { opacity: .55; cursor: default; }
    #spHeadActions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .sp-hideopt {
      display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px;
      margin-left: auto; font-size: 12.5px; color: #5f6368; cursor: pointer; user-select: none; flex-shrink: 0;
      background: rgba(60, 64, 67, .07); border-radius: 17px;
    }
    body.dark .sp-hideopt { color: #9aa0a6; background: rgba(232, 234, 237, .09); }
    .sp-hideopt input { accent-color: #0b57d0; margin: 0; width: 15px; height: 15px; }
    /* A capture holds the body still instead of leaving buttons clickable
       mid-flight: the shot may hide and re-show the window, and a second
       click during that would only queue confusion. */
    body.sp-busy #spBody { opacity: .6; pointer-events: none; transition: opacity .15s ease; }
    /* ---- the page picker ---- */
    .sp-pick-head { display: flex; align-items: baseline; gap: 12px; padding: 16px 20px 6px; flex-wrap: wrap; }
    .sp-pick-head h2 { margin: 0; font-size: 15.5px; font-weight: 650; }
    #pickSub { font-size: 12px; color: #5f6368; }
    body.dark #pickSub { color: #9aa0a6; }
    .sp-pickrow { display: flex; align-items: center; gap: 14px; padding: 12px 20px; border-top: 1px solid #eef0f3; }
    body.dark .sp-pickrow { border-top-color: #26282b; }
    .sp-pickrow.cur { background: rgba(11, 87, 208, .05); }
    body.dark .sp-pickrow.cur { background: rgba(138, 180, 248, .08); }
    .sp-pick-main { min-width: 0; flex: 1 1 auto; }
    .sp-pick-title { font-size: 13px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sp-pick-host { font-size: 11.5px; color: #5f6368; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
    body.dark .sp-pick-host { color: #9aa0a6; }
    .sp-frozen {
      font-size: 10px; border: 1px solid #dadce0; border-radius: 999px; padding: 0 7px;
      color: #5f6368; vertical-align: 1px; font-weight: 450;
    }
    body.dark .sp-frozen { border-color: #3c4043; color: #9aa0a6; }
    .sp-pick-acts { display: flex; gap: 6px; flex-shrink: 0; }
    #spBody { flex: 1 1 auto; width: 100%; max-width: 1240px; margin: 0 auto; padding: 20px 22px 48px; box-sizing: border-box; }
    .sp-card { background: #ffffff; border: 1px solid #e0e3e7; border-radius: 16px; overflow: hidden; }
    body.dark .sp-card { background: #1b1c1f; border-color: #303134; }
    .sp-card + .sp-card { margin-top: 18px; }
    .sp-gal-head { display: flex; align-items: center; gap: 14px; padding: 16px 20px 12px; flex-wrap: wrap; }
    .sp-gal-head h2 { margin: 0; font-size: 15.5px; font-weight: 650; }
    #galCount { font-size: 12px; color: #5f6368; }
    body.dark #galCount { color: #9aa0a6; }
    .sp-spring2 { flex: 1 1 auto; }
    #galSearch {
      height: 33px; width: 220px; border: 1px solid #dadce0; border-radius: 10px; padding: 0 12px;
      background: #fff; color: inherit; font: inherit; font-size: 12.5px; outline: none;
    }
    body.dark #galSearch { background: #202124; border-color: #3c4043; }
    #galSearch:focus { border-color: #0b57d0; }
    body.dark #galSearch:focus { border-color: #8ab4f8; }
    .sp-viewtoggle { display: inline-flex; border: 1px solid #dadce0; border-radius: 9px; overflow: hidden; }
    body.dark .sp-viewtoggle { border-color: #3c4043; }
    .sp-viewtoggle button {
      height: 29px; padding: 0 12px; border: none; background: transparent; color: #5f6368;
      font: inherit; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    body.dark .sp-viewtoggle button { color: #9aa0a6; }
    .sp-viewtoggle button svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .sp-viewtoggle button.on { background: rgba(11, 87, 208, .11); color: #0b57d0; }
    body.dark .sp-viewtoggle button.on { background: rgba(138, 180, 248, .16); color: #8ab4f8; }
    #galList.blocks { display: grid; grid-template-columns: repeat(auto-fill, minmax(244px, 1fr)); gap: 16px; padding: 8px 20px 22px; }
    #galList.rows { display: flex; flex-direction: column; padding: 8px 20px 22px; }
    .sp-shot { background: #fff; border: 1px solid #e0e3e7; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; min-width: 0; }
    body.dark .sp-shot { background: #202124; border-color: #303134; }
    #galList.rows .sp-shot { flex-direction: row; align-items: center; padding: 11px 14px 11px 11px; gap: 14px; border-radius: 12px; }
    .sp-shot-img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; background: #e8eaed; cursor: pointer; }
    body.dark .sp-shot-img { background: #26282b; }
    #galList.rows .sp-shot-img { width: 124px; height: 70px; aspect-ratio: auto; border-radius: 8px; flex-shrink: 0; }
    .sp-shot-main { padding: 10px 13px 13px; min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; }
    #galList.rows .sp-shot-main { padding: 0; }
    .sp-shot-title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sp-shot-title input {
      width: 100%; font: inherit; font-size: 13px; font-weight: 600; color: inherit;
      border: 1px solid #0b57d0; border-radius: 6px; padding: 1px 6px; outline: none; background: #fff;
    }
    body.dark .sp-shot-title input { background: #202124; }
    .sp-shot-meta { font-size: 11.5px; color: #5f6368; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    body.dark .sp-shot-meta { color: #9aa0a6; }
    .sp-shot-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 5px; }
    #galList.rows .sp-shot-acts { margin: 0; }
    .sp-mini {
      height: 25px; padding: 0 9px; border: none; border-radius: 13px; background: rgba(60, 64, 67, .09);
      color: inherit; font: inherit; font-size: 11.5px; font-weight: 550; cursor: pointer; white-space: nowrap;
    }
    body.dark .sp-mini { background: rgba(232, 234, 237, .1); }
    .sp-mini:hover { background: rgba(60, 64, 67, .15); }
    body.dark .sp-mini:hover { background: rgba(232, 234, 237, .16); }
    .sp-mini.danger { color: #c5221f; }
    body.dark .sp-mini.danger { color: #f28b82; }
    .sp-empty { padding: 36px 22px; text-align: center; color: #5f6368; font-size: 13px; }
    body.dark .sp-empty { color: #9aa0a6; }
    /* ---- editor ---- */
    #edSec .sp-ed-head { display: flex; align-items: center; gap: 8px; row-gap: 8px; padding: 13px 16px; flex-wrap: wrap; border-bottom: 1px solid #e8eaed; }
    body.dark #edSec .sp-ed-head { border-bottom-color: #303134; }
    #edTitle {
      height: 31px; min-width: 160px; max-width: 300px; flex: 0 1 auto; border: 1px solid #dadce0; border-radius: 9px;
      padding: 0 10px; font: inherit; font-size: 13px; font-weight: 600; color: inherit; background: #fff; outline: none;
    }
    body.dark #edTitle { background: #202124; border-color: #3c4043; }
    #edTitle:focus { border-color: #0b57d0; }
    body.dark #edTitle:focus { border-color: #8ab4f8; }
    .sp-ed-sep { width: 1px; height: 20px; background: #dadce0; margin: 0 2px; }
    body.dark .sp-ed-sep { background: #3c4043; }
    .sp-tool {
      height: 30px; min-width: 30px; padding: 0 7px; border: none; border-radius: 9px; background: transparent;
      color: #444746; font: inherit; font-size: 12px; font-weight: 550; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap;
    }
    body.dark .sp-tool { color: #9aa0a6; }
    .sp-tool:hover { background: rgba(60, 64, 67, .09); }
    body.dark .sp-tool:hover { background: rgba(232, 234, 237, .09); }
    .sp-tool.on { background: rgba(11, 87, 208, .12); color: #0b57d0; }
    body.dark .sp-tool.on { background: rgba(138, 180, 248, .18); color: #8ab4f8; }
    .sp-tool svg { width: 15.5px; height: 15.5px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .sp-tool:disabled { opacity: .38; cursor: default; }
    .sp-tool:disabled:hover { background: transparent; }
    .sp-swatch { width: 19px; height: 19px; border-radius: 50%; border: 2px solid rgba(0, 0, 0, .14); cursor: pointer; padding: 0; flex-shrink: 0; }
    .sp-swatch.on { box-shadow: 0 0 0 2px #ffffff inset, 0 0 0 4px #0b57d0; }
    body.dark .sp-swatch.on { box-shadow: 0 0 0 2px #1b1c1f inset, 0 0 0 4px #8ab4f8; }
    .sp-sizer { width: 24px; height: 24px; border: none; border-radius: 12px; background: transparent; cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center; color: #444746; }
    body.dark .sp-sizer { color: #9aa0a6; }
    .sp-sizer i { display: block; border-radius: 50%; background: currentColor; }
    .sp-sizer.on { background: rgba(11, 87, 208, .12); color: #0b57d0; }
    body.dark .sp-sizer.on { background: rgba(138, 180, 248, .18); color: #8ab4f8; }
    .sp-tool.primary { background: #0b57d0; color: #fff; }
    .sp-tool.primary:hover { filter: brightness(1.08); background: #0b57d0; }
    .sp-tool.ghost { box-shadow: inset 0 0 0 1.5px rgba(11, 87, 208, .5); color: #0b57d0; background: transparent; }
    body.dark .sp-tool.ghost { color: #8ab4f8; box-shadow: inset 0 0 0 1.5px rgba(138, 180, 248, .5); }
    .sp-tool.danger { color: #c5221f; }
    body.dark .sp-tool.danger { color: #f28b82; }
    #edView {
      position: relative; margin: 0 auto; padding: 20px; box-sizing: border-box; width: 100%;
      display: flex; align-items: flex-start; justify-content: center; overflow: auto; max-height: 68vh;
    }
    #edStack { position: relative; flex-shrink: 0; line-height: 0; box-shadow: 0 1px 8px rgba(0, 0, 0, .2); border-radius: 3px; }
    #edBase { display: block; border-radius: 3px; }
    #edDraw { position: absolute; inset: 0; touch-action: none; }
    #edDraw.pen { cursor: crosshair; }
    #edDraw.erase { cursor: cell; }
    #cropBox { position: absolute; border: 1.5px solid #ffffff; outline: 1.5px solid rgba(0, 0, 0, .65); box-shadow: 0 0 0 9999px rgba(0, 0, 0, .42); display: none; z-index: 4; }
    #cropBox.show { display: block; }
    #cropBox .h { position: absolute; width: 13px; height: 13px; background: #fff; border: 1.5px solid #0b57d0; border-radius: 2px; box-sizing: border-box; }
    #cropBox .h.nw { left: -7px; top: -7px; cursor: nwse-resize; }
    #cropBox .h.n { left: calc(50% - 7px); top: -7px; cursor: ns-resize; }
    #cropBox .h.ne { right: -7px; top: -7px; cursor: nesw-resize; }
    #cropBox .h.e { right: -7px; top: calc(50% - 7px); cursor: ew-resize; }
    #cropBox .h.se { right: -7px; bottom: -7px; cursor: nwse-resize; }
    #cropBox .h.s { left: calc(50% - 7px); bottom: -7px; cursor: ns-resize; }
    #cropBox .h.sw { left: -7px; bottom: -7px; cursor: nesw-resize; }
    #cropBox .h.w { left: -7px; top: calc(50% - 7px); cursor: ew-resize; }
    #edHint { padding: 10px 16px 14px; font-size: 11.5px; color: #5f6368; }
    body.dark #edHint { color: #9aa0a6; }
    #spToast {
      position: fixed; left: 50%; bottom: 30px; transform: translateX(-50%) translateY(8px);
      background: #202124; color: #fff; padding: 10px 18px; border-radius: 19px; font-size: 12.5px;
      opacity: 0; pointer-events: none; transition: opacity .18s ease, transform .18s ease; z-index: 20; max-width: 80vw;
    }
    body.dark #spToast { background: #e8eaed; color: #202124; }
    #spToast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  `;
  const script = `
    var API = window.internalAPI;
    var pendingId = '';
    try { pendingId = new URLSearchParams(location.search).get('edit') || ''; } catch (e) { pendingId = ''; }
    var meta = null;
    var defaultTitle = 'Screenshot';

    // ---- toast ----
    // Null-safe on purpose: the toast surface is one element the whole page
    // funnels status through. The first cut of this page rendered the CSS
    // for #spToast but never the element itself, so the FIRST toast call —
    // exactly what every capture button does — threw
    // "Cannot set properties of null", the click handler died between
    // disabling the buttons and starting the capture, and the whole app
    // froze in place: buttons dimmed forever, no editor, no gallery refresh.
    // The guard keeps a missing surface a cosmetic loss, never a wedge.
    var toastTimer = null;
    function toast(msg) {
      var el = document.getElementById('spToast');
      if (!el) return;
      el.textContent = msg;
      el.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }

    // ---- escape + format helpers ----
    function esc(s) {
      var d = document.createElement('div');
      d.textContent = String(s == null ? '' : s);
      return d.innerHTML;
    }
    function fmtWhen(ts) {
      var d = new Date(ts);
      var today = new Date();
      var sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
      return sameDay
        ? 'Today ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    function fmtSize(b) {
      if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
      if (b >= 1024) return Math.round(b / 1024) + ' KB';
      return b + ' B';
    }

    // ---- the editor canvas stack ----
    var srcCanvas = document.createElement('canvas');  // the master pixels
    var strokes = [];                                   // { t, c, w, pts: [[x,y],...] } in IMAGE coords
    var hist = [];
    var redoStk = [];
    var tool = 'pointer';
    var color = '#d93025';
    var size = 4;
    var dispScale = 1;
    var view = document.getElementById('edView');
    var stack = document.getElementById('edStack');
    var baseCv = document.getElementById('edBase');
    var drawCv = document.getElementById('edDraw');

    function fitCanvas() {
      if (!srcCanvas.width) return;
      var maxW = Math.max(200, (view.clientWidth || 800) - 36);
      var maxH = Math.max(220, Math.floor(window.innerHeight * 0.62));
      dispScale = Math.min(1, maxW / srcCanvas.width, maxH / srcCanvas.height);
      var w = Math.max(1, Math.round(srcCanvas.width * dispScale));
      var h = Math.max(1, Math.round(srcCanvas.height * dispScale));
      stack.style.width = w + 'px';
      stack.style.height = h + 'px';
      baseCv.style.width = w + 'px'; baseCv.style.height = h + 'px';
      drawCv.style.width = w + 'px'; drawCv.style.height = h + 'px';
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      baseCv.width = Math.round(w * dpr); baseCv.height = Math.round(h * dpr);
      drawCv.width = Math.round(w * dpr); drawCv.height = Math.round(h * dpr);
      redraw();
    }
    function redraw() {
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var bctx = baseCv.getContext('2d');
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, baseCv.width, baseCv.height);
      bctx.drawImage(srcCanvas, 0, 0, baseCv.width, baseCv.height);
      // pxScale is CSS pixels per IMAGE pixel here: the stroke widths are
      // stored in image coordinates and the draw context works in CSS
      // pixels under its dpr transform (the dpr itself is applied once by
      // setTransform — feeding baseCv.width/srcCanvas.width doubled it, so
      // every stroke came out dpr-times too thick on scaled displays).
      paintStrokes(drawCv.getContext('2d'), dispScale, dpr);
    }
    function paintStrokes(ctx, pxScale, dpr) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, drawCv.width / dpr, drawCv.height / dpr);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (var i = 0; i < strokes.length; i++) {
        var s = strokes[i];
        if (!s.pts || s.pts.length < 2) continue;
        ctx.save();
        ctx.strokeStyle = s.c;
        ctx.globalAlpha = s.t === 'hl' ? 0.32 : 1;
        ctx.globalCompositeOperation = s.t === 'hl' ? 'multiply' : 'source-over';
        ctx.lineWidth = Math.max(0.6, s.w * pxScale);
        ctx.beginPath();
        ctx.moveTo(s.pts[0][0] * dispScale, s.pts[0][1] * dispScale);
        for (var q = 1; q < s.pts.length; q++) ctx.lineTo(s.pts[q][0] * dispScale, s.pts[q][1] * dispScale);
        ctx.stroke();
        ctx.restore();
      }
    }
    window.addEventListener('resize', function () { if (srcCanvas.width) fitCanvas(); });

    // ---- tools ----
    function syncTools() {
      var ids = { ptr: 'pointer', pen: 'pen', hl: 'hl', er: 'eraser' };
      for (var k in ids) {
        var el = document.getElementById('t' + k);
        if (el) el.classList.toggle('on', tool === ids[k]);
      }
      drawCv.className = tool === 'pen' || tool === 'hl' ? 'pen' : (tool === 'eraser' ? 'erase' : '');
      var sw = document.querySelectorAll('.sp-swatch');
      for (var i = 0; i < sw.length; i++) sw[i].classList.toggle('on', sw[i].getAttribute('data-c') === color);
      var sz = document.querySelectorAll('.sp-sizer');
      for (var j = 0; j < sz.length; j++) sz[j].classList.toggle('on', Number(sz[j].getAttribute('data-s')) === size);
      document.getElementById('tUndo').disabled = !hist.length;
      document.getElementById('tRedo').disabled = !redoStk.length;
    }
    function pushHist(entry) {
      hist.push(entry);
      if (hist.length > 250) hist.shift();
      redoStk = [];
      syncTools();
    }
    function applyEntry(e, undo) {
      if (e.type === 'add') {
        if (undo) { var i = strokes.indexOf(e.stroke); if (i !== -1) strokes.splice(i, 1); }
        else strokes.push(e.stroke);
      } else if (e.type === 'erase') {
        if (undo) strokes.push(e.stroke);
        else { var j = strokes.indexOf(e.stroke); if (j !== -1) strokes.splice(j, 1); }
      } else if (e.type === 'clear') {
        if (undo) strokes = e.strokes.slice();
        else strokes = [];
      }
    }
    function undo() { var e = hist.pop(); if (!e) return; applyEntry(e, true); redoStk.push(e); redraw(); syncTools(); }
    function redo() { var e = redoStk.pop(); if (!e) return; applyEntry(e, false); hist.push(e); redraw(); syncTools(); }
    function clearInk() {
      if (!strokes.length) return;
      var entry = { type: 'clear', strokes: strokes.slice() };
      strokes = [];
      hist.push(entry); redoStk = [];
      redraw(); syncTools();
    }

    // ---- drawing (image coordinates, crop/rotate-proof) ----
    var drawing = null;
    function imgPoint(e) {
      var r = drawCv.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) / dispScale,
        y: (e.clientY - r.top) / dispScale
      };
    }
    drawCv.addEventListener('pointerdown', function (e) {
      if (cropMode || tool === 'pointer') return;
      e.preventDefault();
      var p = imgPoint(e);
      if (tool === 'eraser') { drawing = { erase: true }; eraseAt(p); return; }
      drawing = { stroke: { t: tool === 'hl' ? 'hl' : 'pen', c: color, w: tool === 'hl' ? Math.max(10, size * 3.5) : size, pts: [[p.x, p.y]] } };
      strokes.push(drawing.stroke);
      try { drawCv.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
      redraw();
    });
    drawCv.addEventListener('pointermove', function (e) {
      if (!drawing) return;
      var p = imgPoint(e);
      if (drawing.erase) { eraseAt(p); return; }
      var pts = drawing.stroke.pts;
      var last = pts[pts.length - 1];
      if (Math.abs(last[0] - p.x) + Math.abs(last[1] - p.y) < 1) return;
      pts.push([p.x, p.y]);
      redraw();
    });
    window.addEventListener('pointerup', function () {
      if (!drawing) return;
      if (drawing.erase) { drawing = null; return; }
      var s = drawing.stroke;
      drawing = null;
      if (s.pts.length < 2) s.pts.push([s.pts[0][0] + 0.6, s.pts[0][1] + 0.6]);
      pushHist({ type: 'add', stroke: s });
    });
    function eraseAt(p) {
      var r = 12 / dispScale;
      for (var i = strokes.length - 1; i >= 0; i--) {
        var s = strokes[i];
        for (var q = 0; q < s.pts.length; q++) {
          var dx = s.pts[q][0] - p.x, dy = s.pts[q][1] - p.y;
          if (dx * dx + dy * dy <= r * r) {
            strokes.splice(i, 1);
            pushHist({ type: 'erase', stroke: s });
            redraw();
            return;
          }
        }
      }
    }

    // ---- crop ----
    var cropMode = false;
    var cropBox = document.getElementById('cropBox');
    var crop = null; // display-px rect {x, y, w, h}
    function enterCrop() {
      cropMode = true;
      tool = 'pointer';
      syncTools();
      var pad = 12;
      crop = { x: pad, y: pad, w: Math.max(40, baseCv.clientWidth - pad * 2), h: Math.max(40, baseCv.clientHeight - pad * 2) };
      placeCrop();
      cropBox.classList.add('show');
      document.getElementById('tCrop').hidden = true;
      document.getElementById('tCropApply').hidden = false;
      document.getElementById('tCropCancel').hidden = false;
    }
    function exitCrop() {
      cropMode = false;
      cropBox.classList.remove('show');
      document.getElementById('tCrop').hidden = false;
      document.getElementById('tCropApply').hidden = true;
      document.getElementById('tCropCancel').hidden = true;
    }
    function placeCrop() {
      cropBox.style.left = crop.x + 'px';
      cropBox.style.top = crop.y + 'px';
      cropBox.style.width = crop.w + 'px';
      cropBox.style.height = crop.h + 'px';
    }
    function cropImageRect() {
      return {
        x: Math.max(0, Math.round(crop.x / dispScale)),
        y: Math.max(0, Math.round(crop.y / dispScale)),
        w: Math.round(crop.w / dispScale),
        h: Math.round(crop.h / dispScale)
      };
    }
    function applyCrop() {
      if (!crop) return;
      var c = cropImageRect();
      c.w = Math.min(c.w, srcCanvas.width - c.x);
      c.h = Math.min(c.h, srcCanvas.height - c.y);
      if (c.w < 8 || c.h < 8) { toast('Drag the crop box over part of the picture first.'); return; }
      var out = document.createElement('canvas');
      out.width = c.w; out.height = c.h;
      out.getContext('2d').drawImage(srcCanvas, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
      srcCanvas = out;
      // strokes ride the crop: keep what is inside, translate the rest out
      strokes = strokes.map(function (s) {
        var pts = s.pts.map(function (p) { return [p[0] - c.x, p[1] - c.y]; })
          .filter(function (p) { return p[0] >= 0 && p[1] >= 0 && p[0] <= c.w && p[1] <= c.h; });
        return pts.length >= 2 ? { t: s.t, c: s.c, w: s.w, pts: pts } : null;
      }).filter(Boolean);
      hist = []; redoStk = [];
      exitCrop();
      fitCanvas();
      syncTools();
    }
    (function cropDrag() {
      var drag = null;
      cropBox.addEventListener('pointerdown', function (e) {
        if (!cropMode) return;
        e.preventDefault();
        var handle = e.target.classList.contains('h') ? ([].slice.call(e.target.classList).filter(function (c) { return c !== 'h'; })[0] || '') : '';
        if (!handle && e.target !== cropBox) return;
        var r = drawCv.getBoundingClientRect();
        drag = { handle: handle, sx: e.clientX, sy: e.clientY, ox: crop.x, oy: crop.y, ow: crop.w, oh: crop.h, maxW: baseCv.clientWidth, maxH: baseCv.clientHeight };
        try { cropBox.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      });
      cropBox.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        var x = drag.ox, y = drag.oy, w = drag.ow, h = drag.oh;
        var hnd = drag.handle;
        if (hnd === '') {
          // the box body: move the whole rect, edges stay put
          x = drag.ox + dx; y = drag.oy + dy;
        } else {
          // a handle: pull only the edges it owns
          if (hnd === 'nw' || hnd === 'sw' || hnd === 'w') { x = drag.ox + dx; w = drag.ow - dx; }
          if (hnd === 'ne' || hnd === 'se' || hnd === 'e') { w = drag.ow + dx; }
          if (hnd === 'nw' || hnd === 'ne' || hnd === 'n') { y = drag.oy + dy; h = drag.oh - dy; }
          if (hnd === 'sw' || hnd === 'se' || hnd === 's') { h = drag.oh + dy; }
        }
        w = Math.max(24, Math.min(w, drag.maxW - x)); h = Math.max(24, Math.min(h, drag.maxH - y));
        x = Math.max(0, Math.min(x, drag.maxW - 24)); y = Math.max(0, Math.min(y, drag.maxH - 24));
        crop = { x: x, y: y, w: w, h: h };
        placeCrop();
      });
      window.addEventListener('pointerup', function () { drag = null; });
    })();

    // ---- rotate ----
    function rotate90() {
      if (!srcCanvas.width) return;
      var oldW = srcCanvas.width, oldH = srcCanvas.height;
      var out = document.createElement('canvas');
      out.width = oldH; out.height = oldW;
      var ctx = out.getContext('2d');
      ctx.translate(out.width / 2, out.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(srcCanvas, -oldW / 2, -oldH / 2);
      srcCanvas = out;
      strokes = strokes.map(function (s) {
        return { t: s.t, c: s.c, w: s.w, pts: s.pts.map(function (p) { return [oldH - p[1], p[0]]; }) };
      });
      hist = []; redoStk = [];
      exitCrop();
      fitCanvas();
      syncTools();
    }

    // ---- flatten + output ----
    function flatten() {
      var out = document.createElement('canvas');
      out.width = srcCanvas.width; out.height = srcCanvas.height;
      var ctx = out.getContext('2d');
      ctx.drawImage(srcCanvas, 0, 0);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (var i = 0; i < strokes.length; i++) {
        var s = strokes[i];
        if (!s.pts || s.pts.length < 2) continue;
        ctx.save();
        ctx.strokeStyle = s.c;
        ctx.globalAlpha = s.t === 'hl' ? 0.32 : 1;
        ctx.globalCompositeOperation = s.t === 'hl' ? 'multiply' : 'source-over';
        ctx.lineWidth = Math.max(0.6, s.w);
        ctx.beginPath();
        ctx.moveTo(s.pts[0][0], s.pts[0][1]);
        for (var q = 1; q < s.pts.length; q++) ctx.lineTo(s.pts[q][0], s.pts[q][1]);
        ctx.stroke();
        ctx.restore();
      }
      return out;
    }
    function canvasToBuffer(canvas) {
      return new Promise(function (res, rej) {
        canvas.toBlob(function (b) {
          if (!b) { rej(new Error('encode failed')); return; }
          b.arrayBuffer().then(res, rej);
        }, 'image/png');
      });
    }
    function hasEditorContent() { return !!srcCanvas.width; }
    async function saveShot() {
      if (!hasEditorContent()) return;
      var buf = await canvasToBuffer(flatten());
      var title = document.getElementById('edTitle').value.trim() || defaultTitle;
      var r = await API.shotSave({ id: pendingId, png: buf, title: title, meta: meta });
      if (r && r.ok) {
        toast('Saved \\u2014 kept in the history below');
        pendingId = '';
        clearEditor();
        loadGallery();
      } else toast((r && r.error) || 'The screenshot could not be saved.');
    }
    async function copyShot() {
      if (!hasEditorContent()) return;
      var buf = await canvasToBuffer(flatten());
      var r = await API.shotCopy(buf);
      toast(r && r.ok ? 'Copied \\u2014 paste it anywhere' : ((r && r.error) || 'Copy failed.'));
    }
    function clearEditor() {
      srcCanvas = document.createElement('canvas');
      strokes = []; hist = []; redoStk = [];
      meta = null;
      exitCrop();
      document.getElementById('edSec').hidden = true;
      fitCanvas();
    }
    async function discardShot() {
      if (pendingId && API.shotDiscard) await API.shotDiscard(pendingId);
      pendingId = '';
      clearEditor();
      toast('Capture discarded');
    }

    // ---- capture buttons ----
    async function capture(mode, opts) {
      if (!API || !API.shotCapture) { toast('The capture bridge is missing \\u2014 reload this page.'); return; }
      var o = opts || {};
      // Busy state: every capture button dims for the duration, so a capture
      // that takes a few hundred milliseconds (a background page wake, a
      // hidden-window shot) reads as work in progress instead of a dead
      // button. EVERYTHING after the buttons dim — including the
      // "Capturing…" toast — lives inside the try, so the finally always
      // re-enables them no matter where the flow stops. (The first cut
      // toasted OUTSIDE the try; when the toast surface was missing that
      // one line killed the handler after the disable loop — pressed the
      // button and the whole app froze with every capture dimmed.)
      var busy = document.querySelectorAll('.sp-cap');
      for (var i = 0; i < busy.length; i++) busy[i].disabled = true;
      document.body.classList.add('sp-busy');
      try {
        toast('Capturing\\u2026');
        var r = await API.shotCapture(mode, { tabId: o.tabId || '', hideWindow: hideWhileCapture() });
        if (r && r.ok) { toast('Captured \\u2014 opening the editor'); closePicker(); }
        else toast((r && r.error) || 'The capture failed.');
      } catch (err) {
        toast('The capture failed \\u2014 ' + ((err && err.message) || 'unknown error'));
      } finally {
        for (var j = 0; j < busy.length; j++) busy[j].disabled = false;
        document.body.classList.remove('sp-busy');
      }
    }
    function hideWhileCapture() {
      var el = document.getElementById('capHide');
      return !!(el && el.checked);
    }

    // ---- the page picker: capture ANY open page in this window, even one
    // sitting in the background. Main wakes frozen pages and grabs their
    // frame through the compositor, so the tab does not need to be in front.
    async function renderPicker() {
      var box = document.getElementById('pickList');
      if (!API || !API.shotTabs) { box.innerHTML = '<div class="sp-empty">The page list is unavailable.</div>'; return; }
      var r = await API.shotTabs();
      if (!r || !r.ok) { box.innerHTML = '<div class="sp-empty">' + esc((r && r.error) || 'The page list is unavailable.') + '</div>'; return; }
      var pickItems = r.items || [];
      if (!pickItems.length) { box.innerHTML = '<div class="sp-empty">No open pages to capture yet.</div>'; return; }
      box.innerHTML = pickItems.map(function (t) {
        return '<div class="sp-pickrow' + (t.active ? ' cur' : '') + '">' +
          '<div class="sp-pick-main">' +
          '<div class="sp-pick-title">' + esc(t.title) + (t.frozen ? ' <span class="sp-frozen">suspended</span>' : '') + (t.active ? ' <span class="sp-frozen">this page</span>' : '') + '</div>' +
          '<div class="sp-pick-host">' + esc(t.host || t.url || 'about:blank') + '</div>' +
          '</div>' +
          '<div class="sp-pick-acts">' +
          '<button class="sp-mini" data-pick-vis="' + esc(t.id) + '" title="Capture the visible area of this page">Visible</button>' +
          '<button class="sp-mini" data-pick-full="' + esc(t.id) + '" title="Capture the whole scrollable page">Full page</button>' +
          '</div></div>';
      }).join('');
    }
    function openPicker() {
      document.getElementById('pickSec').hidden = false;
      document.getElementById('pickList').innerHTML = '<div class="sp-empty">Loading the open pages\\u2026</div>';
      renderPicker();
      document.getElementById('pickSec').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function closePicker() {
      var sec = document.getElementById('pickSec');
      if (sec) sec.hidden = true;
    }

    // ---- pending capture boot ----
    function bufToImage(buf) {
      return new Promise(function (res, rej) {
        var blob = new Blob([buf], { type: 'image/png' });
        var url = URL.createObjectURL(blob);
        var im = new Image();
        im.onload = function () { URL.revokeObjectURL(url); res(im); };
        im.onerror = rej;
        im.src = url;
      });
    }
    async function bootEditor() {
      if (!pendingId || !API || !API.shotPending) return;
      var r = await API.shotPending(pendingId);
      if (!r || !r.ok) return;
      meta = r.meta || {};
      var srcTitle = String(meta.title || '').trim();
      var host = String(meta.host || '').trim();
      defaultTitle = (srcTitle || host || 'Screenshot') + ' \\u2014 ' + fmtWhen(Date.now());
      document.getElementById('edTitle').value = defaultTitle;
      try {
        if (r.kind === 'window') {
          var pageImg = await bufToImage(r.page);
          var chromeImg = await bufToImage(r.chrome);
          var w = Math.max(r.width || pageImg.naturalWidth, pageImg.naturalWidth);
          var h = Math.max(r.height || pageImg.naturalHeight, pageImg.naturalHeight);
          srcCanvas.width = w; srcCanvas.height = h;
          var ctx = srcCanvas.getContext('2d');
          ctx.drawImage(pageImg, 0, 0, w, h);
          ctx.drawImage(chromeImg, 0, 0);
        } else {
          var img = await bufToImage(r.png);
          srcCanvas.width = img.naturalWidth; srcCanvas.height = img.naturalHeight;
          srcCanvas.getContext('2d').drawImage(img, 0, 0);
        }
        document.getElementById('edSec').hidden = false;
        fitCanvas();
        syncTools();
        document.getElementById('edSec').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        toast('That capture could not be opened for editing.');
      }
    }

    // ---- the history gallery ----
    var items = [];
    var viewMode = 'blocks';
    var query = '';
    async function loadGallery() {
      if (!API || !API.shotList) return;
      var r = await API.shotList();
      if (r && r.ok) { items = r.items || []; renderGallery(); }
    }
    function shotImgUrl(name) {
      return 'daybreak://shotimg?name=' + encodeURIComponent(name) + '&v=' + (imgTick++);
    }
    var imgTick = 1;
    function renderGallery() {
      var list = document.getElementById('galList');
      var count = document.getElementById('galCount');
      count.textContent = items.length ? (items.length + (items.length === 1 ? ' shot' : ' shots')) : '';
      var q = query.toLowerCase();
      var shown = items.filter(function (it) {
        if (!q) return true;
        return String(it.title || '').toLowerCase().indexOf(q) !== -1 || String(it.host || '').toLowerCase().indexOf(q) !== -1;
      });
      list.className = viewMode;
      if (!shown.length) {
        list.innerHTML = '<div class="sp-empty">' + (items.length ? 'No screenshots match \\u201c' + esc(query) + '\\u201d.' : 'Screenshots you take will live here \\u2014 tomorrow too.') + '</div>';
        return;
      }
      list.innerHTML = shown.map(function (it) {
        var kindName = it.kind === 'full' ? 'Full page' : (it.kind === 'window' ? 'Window' : (it.kind === 'screen' ? 'Screen' : 'Visible area'));
        var metaLine = fmtWhen(it.createdAt) + ' \\u00b7 ' + (it.width || '?') + '\\u00d7' + (it.height || '?') + ' \\u00b7 ' + fmtSize(it.size || 0) + ' \\u00b7 ' + kindName + (it.host ? ' \\u00b7 ' + esc(it.host) : '');
        return '<div class="sp-shot" data-id="' + esc(it.id) + '">' +
          '<img class="sp-shot-img" loading="lazy" src="' + shotImgUrl(it.name) + '" alt="' + esc(it.title) + '" data-open="' + esc(it.id) + '">' +
          '<div class="sp-shot-main">' +
          '<div class="sp-shot-title" data-rename="' + esc(it.id) + '" title="Click to rename">' + esc(it.title) + '</div>' +
          '<div class="sp-shot-meta">' + metaLine + '</div>' +
          '<div class="sp-shot-acts">' +
          '<button class="sp-mini" data-act="open" data-id="' + esc(it.id) + '">Open</button>' +
          '<button class="sp-mini" data-act="copy" data-id="' + esc(it.id) + '">Copy</button>' +
          '<button class="sp-mini" data-act="reveal" data-id="' + esc(it.id) + '">Folder</button>' +
          '<button class="sp-mini danger" data-act="del" data-id="' + esc(it.id) + '">Delete</button>' +
          '</div></div></div>';
      }).join('');
    }
    document.getElementById('galSearch').addEventListener('input', function () { query = this.value.trim(); renderGallery(); });
    function setViewMode(mode) {
      viewMode = mode;
      document.getElementById('vmBlocks').classList.toggle('on', mode === 'blocks');
      document.getElementById('vmRows').classList.toggle('on', mode === 'rows');
      renderGallery();
      if (API && API.setSettings) API.setSettings({ screenshotView: mode }).catch(function () {});
    }
    document.getElementById('vmBlocks').addEventListener('click', function () { setViewMode('blocks'); });
    document.getElementById('vmRows').addEventListener('click', function () { setViewMode('rows'); });

    // gallery interactions: open, copy, reveal, delete (two-click confirm), rename
    var armTimer = null;
    document.getElementById('galList').addEventListener('click', async function (e) {
      var open = e.target.getAttribute('data-open');
      if (open) {
        var r = await API.shotOpen(open);
        if (!(r && r.ok)) toast((r && r.error) || 'Could not open that screenshot.');
        return;
      }
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      var id = btn.getAttribute('data-id');
      var it = items.find(function (x) { return x.id === id; });
      if (!it) return;
      if (act === 'open') { API.shotOpen(id); }
      else if (act === 'reveal') { API.shotReveal(id); }
      else if (act === 'copy') {
        try {
          var resp = await fetch('daybreak://shotimg?name=' + encodeURIComponent(it.name));
          if (!resp.ok) throw new Error('http ' + resp.status);
          var buf = await resp.arrayBuffer();
          var r2 = await API.shotCopy(buf);
          toast(r2 && r2.ok ? 'Copied \\u2014 paste it anywhere' : 'Copy failed.');
        } catch (err) { toast('Copy failed.'); }
      } else if (act === 'del') {
        if (btn.getAttribute('data-armed') !== '1') {
          btn.setAttribute('data-armed', '1');
          btn.textContent = 'Really delete?';
          if (armTimer) clearTimeout(armTimer);
          armTimer = setTimeout(function () { btn.removeAttribute('data-armed'); btn.textContent = 'Delete'; }, 3000);
          return;
        }
        var r3 = await API.shotDelete(id);
        if (r3 && r3.ok) { toast('Screenshot deleted'); loadGallery(); }
        else toast((r3 && r3.error) || 'Delete failed.');
      }
    });
    document.getElementById('galList').addEventListener('click', function (e) {
      var t = e.target.closest('[data-rename]');
      if (!t || e.target.tagName === 'INPUT') return;
      var id = t.getAttribute('data-rename');
      var it = items.find(function (x) { return x.id === id; });
      if (!it) return;
      var inp = document.createElement('input');
      inp.value = it.title;
      t.textContent = '';
      t.appendChild(inp);
      inp.focus();
      inp.select();
      var done = async function (commit) {
        var v = inp.value.trim();
        if (commit && v && v !== it.title) {
          var r = await API.shotRename(id, v);
          if (r && r.ok) { it.title = r.title; } else toast((r && r.error) || 'Rename failed.');
        }
        t.textContent = it.title;
      };
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); done(true); }
        else if (ev.key === 'Escape') { done(false); }
      });
      inp.addEventListener('blur', function () { done(true); });
    });

    // live auto-sync: shots saved/renamed/deleted anywhere refresh this page
    if (API && API.onStoreChanged) API.onStoreChanged(function (kind) { if (kind === 'screenshots') loadGallery(); });

    // ---- wire the buttons ----
    document.getElementById('capVisible').addEventListener('click', function () { capture('visible'); });
    document.getElementById('capFull').addEventListener('click', function () { capture('full'); });
    document.getElementById('capWindow').addEventListener('click', function () { capture('window'); });
    document.getElementById('capScreen').addEventListener('click', function () { capture('screen'); });
    document.getElementById('capPick').addEventListener('click', openPicker);
    document.getElementById('pickRefresh').addEventListener('click', renderPicker);
    document.getElementById('pickClose').addEventListener('click', closePicker);
    document.getElementById('pickList').addEventListener('click', function (e) {
      var vis = e.target.getAttribute('data-pick-vis');
      var full = e.target.getAttribute('data-pick-full');
      var id = vis || full;
      if (!id) return;
      capture(vis ? 'visible' : 'full', { tabId: id });
    });
    // The hide option persists across visits; a hand-edited settings file
    // that lost the key reads as ON (it is what makes the screen shot of
    // "what is behind Daybreak" work).
    var hideEl = document.getElementById('capHide');
    hideEl.addEventListener('change', function () {
      if (API && API.setSettings) API.setSettings({ screenshotHideWhileCapture: hideEl.checked }).catch(function () {});
    });
    document.getElementById('tPtr').addEventListener('click', function () { tool = 'pointer'; syncTools(); });
    document.getElementById('tPen').addEventListener('click', function () { tool = 'pen'; syncTools(); });
    document.getElementById('tHl').addEventListener('click', function () { tool = 'hl'; syncTools(); });
    document.getElementById('tEr').addEventListener('click', function () { tool = 'eraser'; syncTools(); });
    document.getElementById('tUndo').addEventListener('click', undo);
    document.getElementById('tRedo').addEventListener('click', redo);
    document.getElementById('tClear').addEventListener('click', clearInk);
    document.getElementById('tCrop').addEventListener('click', enterCrop);
    document.getElementById('tCropApply').addEventListener('click', applyCrop);
    document.getElementById('tCropCancel').addEventListener('click', exitCrop);
    document.getElementById('tRot').addEventListener('click', rotate90);
    document.getElementById('tCopy').addEventListener('click', copyShot);
    document.getElementById('tSave').addEventListener('click', saveShot);
    document.getElementById('tDiscard').addEventListener('click', discardShot);
    var swatches = document.querySelectorAll('.sp-swatch');
    for (var sw = 0; sw < swatches.length; sw++) {
      swatches[sw].addEventListener('click', function () {
        color = this.getAttribute('data-c');
        if (tool === 'pointer') tool = 'pen';
        syncTools();
      });
    }
    var sizers = document.querySelectorAll('.sp-sizer');
    for (var sz2 = 0; sz2 < sizers.length; sz2++) {
      sizers[sz2].addEventListener('click', function () {
        size = Number(this.getAttribute('data-s'));
        if (tool === 'pointer') tool = 'pen';
        syncTools();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (!srcCanvas.width) return;
      var ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if (ctrl && (e.shiftKey && e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) { e.preventDefault(); redo(); }
    });

    // ---- boot ----
    (async function () {
      var s = null;
      try { s = await API.getSettings(); } catch (e) { s = null; }
      // The history loads on boot — the saved shots must be ON the page when
      // it opens, not only after the next save broadcasts a store change.
      // (The first cut only rendered the empty state here: shots from
      // yesterday were invisible until something new was saved.)
      await loadGallery();
      if (s && (s.screenshotView === 'rows' || s.screenshotView === 'blocks')) setViewMode(s.screenshotView);
      // The hide-while-capturing option: ON unless something turned it off.
      var hideEl0 = document.getElementById('capHide');
      hideEl0.checked = !(s && s.screenshotHideWhileCapture === false);
      await bootEditor();
    })();
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Screenshot</title>
<style>${css}</style>
</head>
<body>
<div id="spRoot">
  <header id="spHead">
    <div id="spHeadTop">
      <div id="spTitle"><svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.8a1 1 0 0 1 .83-.45h4.74a1 1 0 0 1 .83.45L16.4 6h1.6A2.5 2.5 0 0 1 20.5 8.5v8A2.5 2.5 0 0 1 18 19h-11.5A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.4"/></svg>Screenshot</div>
      <div class="sp-spring"></div>
      <label class="sp-hideopt" id="hideWrap" title="Drop the Daybreak window out of the way for the capture, then bring it straight back"><input type="checkbox" id="capHide" checked> Hide Daybreak while capturing</label>
    </div>
    <div id="spHeadActions">
      <button class="sp-cap alt" id="capVisible"><svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="11" rx="2"/><circle cx="12" cy="12.5" r="3"/></svg>Capture visible area</button>
      <button class="sp-cap alt" id="capFull"><svg viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4.5"/></svg>Capture full page</button>
      <button class="sp-cap alt" id="capPick"><svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="10" height="8" rx="1.6"/><rect x="10.5" y="11.5" width="10" height="8" rx="1.6"/></svg>Capture a page&hellip;</button>
      <button class="sp-cap alt" id="capScreen"><svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="12" rx="2"/><path d="M8 20h8M12 17v3"/></svg>Capture screen</button>
      <button class="sp-cap" id="capWindow"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9.5h18"/><circle cx="6" cy="7.2" r=".9" fill="currentColor" stroke="none"/><circle cx="9" cy="7.2" r=".9" fill="currentColor" stroke="none"/></svg>Capture Daybreak window</button>
    </div>
  </header>
  <div id="spBody">
    <section id="pickSec" class="sp-card" hidden>
      <div class="sp-pick-head">
        <h2>Capture a page</h2>
        <span id="pickSub">Pick any open page in this window &mdash; it does not have to be in front. Suspended pages are woken for the shot, never reloaded.</span>
        <div class="sp-spring2"></div>
        <button class="sp-mini" id="pickRefresh">Refresh</button>
        <button class="sp-mini" id="pickClose">Close</button>
      </div>
      <div id="pickList"><div class="sp-empty">Loading the open pages&hellip;</div></div>
    </section>
    <section id="edSec" class="sp-card" hidden>
      <div class="sp-ed-head">
        <input id="edTitle" type="text" value="Screenshot" aria-label="Screenshot name" spellcheck="false">
        <span class="sp-ed-sep"></span>
        <button class="sp-tool" id="tPtr" title="Select / scroll"><svg viewBox="0 0 24 24"><path d="M6.5 4.5l11 7.5-5 1.2 2.4 5.6-2.6 1.1-2.4-5.7-4 3.3z"/></svg></button>
        <button class="sp-tool on" id="tPen" title="Pen"><svg viewBox="0 0 24 24"><path d="M4.5 19.5l4-1L19 8a2.1 2.1 0 0 0-3-3L5.5 15.5l-1 4z"/><path d="M13.5 6.5l3 3"/></svg>Pen</button>
        <button class="sp-tool" id="tHl" title="Highlighter"><svg viewBox="0 0 24 24"><path d="M5 15.5l6-9.5 4.5 2.8-6 9.5"/><path d="M3.5 19.5h7"/><path d="M11 6l4.5 2.8"/></svg>Highlighter</button>
        <button class="sp-tool" id="tEr" title="Eraser"><svg viewBox="0 0 24 24"><path d="M8.5 19h10.5"/><path d="M4.5 15 12 7.5l4.5 4.5-7.5 7.5H6z"/><path d="M12 7.5 16.5 12"/></svg>Eraser</button>
        <span class="sp-ed-sep"></span>
        <button class="sp-swatch on" data-c="#d93025" style="background:#d93025" title="Red"></button>
        <button class="sp-swatch" data-c="#e8710a" style="background:#e8710a" title="Orange"></button>
        <button class="sp-swatch" data-c="#f9ab00" style="background:#f9ab00" title="Yellow"></button>
        <button class="sp-swatch" data-c="#188038" style="background:#188038" title="Green"></button>
        <button class="sp-swatch" data-c="#1a73e8" style="background:#1a73e8" title="Blue"></button>
        <button class="sp-swatch" data-c="#9334e6" style="background:#9334e6" title="Purple"></button>
        <button class="sp-swatch" data-c="#202124" style="background:#202124" title="Black"></button>
        <button class="sp-swatch" data-c="#ffffff" style="background:#ffffff" title="White"></button>
        <span class="sp-ed-sep"></span>
        <button class="sp-sizer" data-s="2" title="Thin"><i style="width:4px;height:4px"></i></button>
        <button class="sp-sizer on" data-s="4" title="Medium"><i style="width:7px;height:7px"></i></button>
        <button class="sp-sizer" data-s="9" title="Thick"><i style="width:11px;height:11px"></i></button>
        <span class="sp-ed-sep"></span>
        <button class="sp-tool" id="tUndo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24"><path d="M4 9h9.5a5 5 0 1 1 0 10H8"/><polyline points="7.5 4.5 4 9 7.5 13.5"/></svg></button>
        <button class="sp-tool" id="tRedo" title="Redo (Ctrl+Shift+Z)"><svg viewBox="0 0 24 24"><path d="M20 9h-9.5a5 5 0 1 0 0 10H16"/><polyline points="16.5 4.5 20 9 16.5 13.5"/></svg></button>
        <button class="sp-tool" id="tClear" title="Remove all ink"><svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9.5 7V5h5v2"/><path d="M6.5 7l1 12h9l1-12"/></svg></button>
        <span class="sp-ed-sep"></span>
        <button class="sp-tool" id="tCrop" title="Crop"><svg viewBox="0 0 24 24"><path d="M7 3v14a2 2 0 0 0 2 2h12"/><path d="M3 7h14a2 2 0 0 1 2 2v12"/></svg>Crop</button>
        <button class="sp-tool primary" id="tCropApply" hidden>Apply crop</button>
        <button class="sp-tool ghost" id="tCropCancel" hidden>Cancel</button>
        <button class="sp-tool" id="tRot" title="Rotate 90&deg;"><svg viewBox="0 0 24 24"><path d="M5 10a8 8 0 1 1 2.3 6.5"/><polyline points="5 4.5 5 10 10.5 10"/></svg></button>
        <span class="sp-ed-sep"></span>
        <button class="sp-tool ghost" id="tCopy" title="Copy to clipboard"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M5 15.5V6a2 2 0 0 1 2-2h9.5"/></svg>Copy</button>
        <button class="sp-tool primary" id="tSave" title="Keep in the history"><svg viewBox="0 0 24 24"><path d="M5 4.5h11l3.5 3.5v11a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M8 4.5V9h7V4.5"/><rect x="7.5" y="13" width="9" height="5.5"/></svg>Save</button>
        <button class="sp-tool danger" id="tDiscard">Discard</button>
      </div>
      <div id="edView"><div id="edStack"><canvas id="edBase"></canvas><canvas id="edDraw"></canvas><div id="cropBox"><span class="h nw"></span><span class="h n"></span><span class="h ne"></span><span class="h e"></span><span class="h se"></span><span class="h s"></span><span class="h sw"></span><span class="h w"></span></div></div></div>
      <div id="edHint">Crop to cut exactly what you want &mdash; drag the box or its handles, then Apply crop. Pen, highlighter and eraser draw on the picture; Ctrl+Z undoes.</div>
    </section>
    <section id="galSec" class="sp-card">
      <div class="sp-gal-head">
        <h2>History</h2>
        <span id="galCount"></span>
        <div class="sp-spring2"></div>
        <input id="galSearch" type="text" placeholder="Search screenshots" aria-label="Search screenshots">
        <div class="sp-viewtoggle">
          <button id="vmBlocks" class="on" title="Blocks view"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.4"/><rect x="13" y="4" width="7" height="7" rx="1.4"/><rect x="4" y="13" width="7" height="7" rx="1.4"/><rect x="13" y="13" width="7" height="7" rx="1.4"/></svg>Blocks</button>
          <button id="vmRows" title="Rows view"><svg viewBox="0 0 24 24"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>Rows</button>
        </div>
      </div>
      <div id="galList" class="blocks"><div class="sp-empty">Loading&hellip;</div></div>
    </section>
  </div>
</div>
<div id="spToast" role="status" aria-live="polite"></div>
<script type="module">
${script}
</script>
</body>
</html>`;
}

function appsPage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Apps</h2></div>
      <div class="p-lede">Small self-contained tools built into Daybreak. More will show up here over time.</div>
      <div style="padding:2px 20px 18px"><div class="apps-grid">${APPS.map(appCardHtml).join('')}</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching apps</div>
  `;
  return panelShell({ title: 'Apps', active: 'apps', search: 'Search apps', body: body, script: '' });
}

// ---------------- clipboard history (daybreak://clipboard) ----------------

// The Apps hub's Clipboard history tool. The system clipboard is global, so
// everything copied anywhere on the computer (while Daybreak is running)
// lands in the main process's store; this page lists the recorded copies
// newest first. Clicking a row — or its Copy button — puts that copy back on
// the clipboard, so an earlier copy is one click away again. Rows are
// searchable (the shared sidebar filter), removable one by one, and the
// whole list is clearable behind a confirmation. The page refreshes itself
// through the store auto-sync, so a copy made in another window appears at
// once. Copies made from the Passwords page are never recorded (suppressed
// in the main process), and the clipboard's current content is left alone
// by Clear — only the recorded history is wiped.
function clipboardPage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Clipboard history</h2>
        <div class="p-actions">
          <button class="secondary" id="importBtn">Import</button>
          <button class="secondary" id="exportBtn">Export</button>
          <button class="secondary danger-text" id="clearBtn">Clear all</button>
        </div>
      </div>
      <div class="p-lede">Daybreak keeps the last 1,000 things you copy anywhere on this computer, from any app, for the whole time Daybreak is running. Click a row to copy it again. Copies made from the Passwords page are never recorded. Export writes the history to a readable JSON file (a copy of it &mdash; the history itself stays), and Import merges a previously exported file back in, skipping copies already present.</div>
      <div id="list"><div class="empty">Loading&#8230;</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching copies</div>
  `;
  const script = `
    var all = [];
    function fmtTime(ts) {
      var d = new Date(ts);
      var today = new Date();
      var sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
      return sameDay
        ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    function copyRow(id) {
      window.internalAPI.copyClipboardItem(id).then(function (res) {
        if (res && res.ok) showToast('Copied \u2014 paste it anywhere');
        else showToast('That copy is gone');
      });
    }
    function render(list) {
      var el = document.getElementById('list');
      if (!list.length) {
        el.innerHTML = '<div class="empty">Copies you make anywhere will appear here</div>';
      } else {
        // Built with textContent-escaped strings only: the copied text is
        // arbitrary content from any application, so it must never be
        // parsed as markup.
        el.innerHTML = list.map(function (it) {
          var preview = String(it.text || '').replace(/\\r?\\n+/g, ' ');
          return '<div class="p-row clip-row" data-filter data-id="' + escapeHtml(it.id) + '">' +
            '<div class="p-main" style="min-width:0">' +
            '<div class="p-title clip-text">' + escapeHtml(preview) + '</div>' +
            '<div class="p-sub">' + escapeHtml(fmtTime(it.timestamp)) + ' \u00b7 ' + String(it.text || '').length + ' characters</div></div>' +
            '<button class="icon-btn" data-copy="' + escapeHtml(it.id) + '">Copy</button>' +
            '<button class="icon-btn" data-del="' + escapeHtml(it.id) + '">Remove</button>' +
            '</div>';
        }).join('');
        el.querySelectorAll('.clip-row').forEach(function (row) {
          row.addEventListener('click', function () { copyRow(row.getAttribute('data-id')); });
        });
        el.querySelectorAll('button[data-copy]').forEach(function (btn) {
          btn.addEventListener('click', function (e) { e.stopPropagation(); copyRow(btn.getAttribute('data-copy')); });
        });
        el.querySelectorAll('button[data-del]').forEach(function (btn) {
          btn.addEventListener('click', function (e) {
            e.stopPropagation();
            window.internalAPI.removeClipboardItem(btn.getAttribute('data-del')).then(function (list) { all = list; render(all); });
          });
        });
      }
      panelFilter();
    }
    window.internalAPI.getClipboard().then(function (list) { all = list; render(all); });
    document.getElementById('clearBtn').addEventListener('click', function () {
      if (all.length && !window.confirm('Clear the whole clipboard history? The clipboard itself keeps its current content.')) return;
      window.internalAPI.clearClipboard().then(function () { all = []; render(all); });
    });
    // ---- export / import ----
    // Export saves the history as a readable JSON file (a COPY of it — the
    // history stays). Because copied text can be sensitive (it can include
    // anything copied anywhere on the computer), the page warns and asks
    // before every export, the same courtesy the Passwords export shows.
    // Import merges a file back in; the main process does the dedupe and
    // reports what it added and skipped, and the page re-reads the list.
    document.getElementById('exportBtn').addEventListener('click', function () {
      if (all.length && !window.confirm('Export the clipboard history as a readable JSON file? The file will contain every recorded copy as plain text \u2014 anyone with the file can read them.')) return;
      window.internalAPI.exportClipboard().then(function (res) {
        if (!res) return;
        if (res.ok) showToast('Exported ' + res.count + (res.count === 1 ? ' copy' : ' copies'));
        else if (!res.canceled) showToast(res.error || 'The export could not be written');
      });
    });
    document.getElementById('importBtn').addEventListener('click', function () {
      window.internalAPI.importClipboard().then(function (res) {
        if (!res) return;
        if (res.ok) {
          showToast('Imported ' + res.imported + (res.imported === 1 ? ' copy' : ' copies') +
            (res.skipped ? ' \u00b7 ' + res.skipped + ' already present' : ''));
          window.internalAPI.getClipboard().then(function (list) { all = list; render(all); });
        } else if (!res.canceled) {
          showToast(res.error || 'That file could not be imported');
        }
      });
    });
    onStoreSync('clipboard', function () {
      window.internalAPI.getClipboard().then(function (list) { all = list; render(all); });
    });
  `;
  return panelShell({ title: 'Clipboard', active: '', search: 'Search copies', body: body, script: script });
}

// Live process metrics straight from Electron (app.getAppMetrics), matched
// to real tab titles where a process is one of our own tab renderers. Built
// with DOM APIs / textContent rather than innerHTML on purpose: tab titles
// and URLs are page-controlled strings, so they must never be parsed as
// markup.
//
// This page STANDS ALONE on purpose. The Settings internal page has its own
// left menu with a Performance section (the Memory Saver toggle) — for a
// while this page rendered on the exact same shell, so opening it from the
// toolbar menu looked identical to sitting in Settings: same sidebar
// position, same column, just different rows. It now carries its own
// full-width layout — a header band, the Memory Saver control, the live
// tier picture (protected / throttled / frozen / discarded + free RAM),
// the process table and the archived-tabs list — so the two entry points
// can never be mistaken for each other.
function performancePage() {
  const body = `
    <style>
      /* ---- standalone performance page ---- */
      .perf-root { min-height: 100vh; background: #f1f3f4; --card: #ffffff; }
      body.dark .perf-root { background: #202124; --card: #292a2d; }
      .perf-band {
        background: var(--card); border-bottom: 1px solid var(--border);
        padding: 26px 32px 22px;
      }
      .perf-band-inner { max-width: 1080px; margin: 0 auto; display: flex; align-items: center; gap: 14px; }
      .perf-mark {
        width: 30px; height: 30px; border-radius: 50%; flex-shrink: 0;
        border: 3px solid var(--accent); border-bottom-color: transparent;
        transform: rotate(-45deg);
      }
      .perf-band h1 { font-size: 20px; font-weight: 600; letter-spacing: -.01em; margin: 0; }
      .perf-band .perf-sub { font-size: 12.5px; color: var(--text-dim); margin-top: 4px; line-height: 1.5; }
      .perf-main { max-width: 1080px; margin: 0 auto; padding: 22px 32px 64px; }
      .perf-card { background: var(--card); border-radius: 12px; padding: 4px 0 2px; margin-bottom: 20px; }
      .perf-card h2 { font-size: 15px; font-weight: 600; margin: 0; padding: 16px 20px 6px; }
      .perf-row {
        display: flex; align-items: center; gap: 16px;
        padding: 12px 20px; border-top: 1px solid var(--border);
      }
      .perf-row .s-main { flex: 1; min-width: 0; }
      .perf-row .s-title { font-size: 13.5px; color: var(--text); }
      .perf-row .s-desc { font-size: 12px; color: var(--text-dim); margin-top: 2px; line-height: 1.5; }
      /* Pill toggle switch, same anatomy as the Settings page's switches —
         the control is shared, only the page around it differs. */
      .switch { position: relative; display: inline-block; width: 38px; height: 20px; flex-shrink: 0; }
      .switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
      .switch .track {
        position: absolute; inset: 0; border-radius: 10px; background: var(--border);
        transition: background .14s ease; pointer-events: none;
      }
      .switch .track::after {
        content: ""; position: absolute; left: 2px; top: 2px; width: 16px; height: 16px;
        border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25);
        transition: transform .14s ease;
      }
      .switch input:checked + .track { background: var(--accent); }
      .switch input:checked + .track::after { transform: translateX(18px); }
      .switch input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
      /* Live tier picture: four quiet stat tiles + one memory bar, fed by
         the same two-second poll as the process table. */
      .perf-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; padding: 14px 20px 4px; }
      @media (max-width: 640px) { .perf-stats { grid-template-columns: repeat(2, 1fr); } }
      .perf-stat { background: var(--hover); border-radius: 10px; padding: 10px 14px 9px; }
      .perf-stat b { display: block; font-size: 21px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; line-height: 1.15; }
      .perf-stat span { display: block; font-size: 11px; color: var(--text-dim); margin-top: 2px; letter-spacing: .2px; }
      .perf-stat .perf-rambar { height: 4px; border-radius: 2px; background: var(--border); margin-top: 8px; overflow: hidden; }
      .perf-stat .perf-rambar i { display: block; height: 100%; background: var(--accent); border-radius: 2px; transition: width .4s ease; }
      #perfSummary { font-size: 12px; color: var(--text-dim); padding: 0 20px 10px; }
      #perfRows { padding-bottom: 8px; }
      #perfRows:empty::after {
        content: "Reading process data…"; display: block;
        color: var(--text-dim); font-size: 13px; text-align: center; padding: 24px 20px;
      }
      .perf-proc {
        display: flex; align-items: center; gap: 14px;
        padding: 10px 20px; border-top: 1px solid var(--border);
        transition: background-color .1s ease;
      }
      .perf-proc:hover { background: var(--hover); }
      .perf-proc-main { flex: 1; min-width: 0; }
      .perf-proc-title { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .perf-proc-sub { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
      .perf-proc-nums {
        flex-shrink: 0; text-align: right; font-variant-numeric: tabular-nums;
        font-family: ui-monospace, Consolas, Menlo, monospace; font-size: 11.5px;
        color: var(--text-dim); white-space: nowrap;
      }
      .perf-proc-nums b { color: var(--text); font-weight: 600; }
      .perf-foot { font-size: 12px; color: var(--text-dim); padding: 2px 20px 16px; line-height: 1.6; }
      .perf-foot a { color: var(--accent); text-decoration: none; }
      .perf-foot a:hover { text-decoration: underline; }
      /* Archived tabs: the deep-parking list. Rows mirror the process rows,
         the actions sit quiet on the right and light up on hover. */
      .perf-headrow { display: flex; align-items: center; justify-content: space-between; padding: 6px 20px 0; }
      .perf-headrow .perf-clear {
        font-size: 12px; color: var(--text-dim); background: none; border: none;
        cursor: pointer; padding: 4px 8px; border-radius: 6px;
      }
      .perf-headrow .perf-clear:hover { color: var(--danger); background: var(--hover); }
      .perf-arch { display: flex; align-items: center; gap: 12px; padding: 10px 20px; border-top: 1px solid var(--border); }
      .perf-arch:hover { background: var(--hover); }
      .perf-arch img { width: 18px; height: 18px; border-radius: 4px; flex-shrink: 0; object-fit: cover; }
      .perf-arch-main { flex: 1; min-width: 0; }
      .perf-arch-title { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .perf-arch-sub { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
      .perf-arch-actions { flex-shrink: 0; display: flex; gap: 6px; align-items: center; }
      .perf-arch-actions .arch-restore {
        font-size: 12px; color: var(--accent); background: none; border: 1px solid var(--border);
        padding: 4px 10px; border-radius: 7px; cursor: pointer;
      }
      .perf-arch-actions .arch-restore:hover { background: var(--hover); }
      .perf-arch-actions .arch-drop {
        font-size: 12px; color: var(--text-dim); background: none; border: none;
        cursor: pointer; padding: 4px 6px; border-radius: 6px;
      }
      .perf-arch-actions .arch-drop:hover { color: var(--danger); background: var(--hover); }
      .perf-arch-time { flex-shrink: 0; font-size: 11.5px; color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
      @media (max-width: 760px) {
        .perf-band, .perf-main { padding-left: 18px; padding-right: 18px; }
      }
    </style>
    <div class="perf-root">
      <div class="perf-band">
        <div class="perf-band-inner">
          <span class="perf-mark" aria-hidden="true"></span>
          <div>
            <h1>Performance</h1>
            <div class="perf-sub">Live resource use for every Daybreak process, measured by Electron itself. Updates every two seconds.</div>
          </div>
        </div>
      </div>
      <div class="perf-main">
        <div class="perf-card">
          <h2>Memory Saver</h2>
          <div class="perf-row">
            <div class="s-main">
              <div class="s-title">Memory Saver</div>
              <div class="s-desc">A three-tier lifecycle for background tabs: throttle after 30&nbsp;seconds hidden, freeze after the delay below, and discard the renderer only when the system runs short of memory. Active, pinned, playing, live-connection and typed-into tabs are never touched.</div>
            </div>
            <label class="switch"><input type="checkbox" id="memorySaverEnabled" aria-label="Memory Saver"><span class="track"></span></label>
          </div>
          <div class="perf-foot">The freeze delay, the discard thresholds and the never-discard list live in <a href="daybreak://settings#performance">Settings &rarr; Performance</a>.</div>
        </div>
        <div class="perf-card">
          <h2>Tab lifecycle</h2>
          <div class="perf-stats">
            <div class="perf-stat"><b id="statProtected">–</b><span>protected (active, pinned, playing, typed into)</span></div>
            <div class="perf-stat"><b id="statThrottled">–</b><span>throttled (30s+ hidden)</span></div>
            <div class="perf-stat"><b id="statFrozen">–</b><span>frozen (JS paused, state in RAM)</span></div>
            <div class="perf-stat"><b id="statDiscarded">–</b><span>discarded (reloads on revisit)</span></div>
          </div>
          <div class="perf-row">
            <div class="s-main">
              <div class="s-title" id="memLine">System memory</div>
              <div class="s-desc">The RAM-pressure tier discards tabs when free memory drops under the threshold set in Settings — protected tabs and the never-discard list excepted.</div>
              <div class="perf-rambar" style="height:4px;border-radius:2px;background:var(--border);margin-top:8px;overflow:hidden"><i id="memBar" style="display:block;height:100%;background:var(--accent);border-radius:2px;width:0;transition:width .4s ease"></i></div>
            </div>
          </div>
        </div>
        <div class="perf-card">
          <h2>Processes</h2>
          <div id="perfSummary"></div>
          <div id="perfRows"></div>
        </div>
        <div class="perf-card" id="archCard">
          <h2>Archived tabs</h2>
          <div class="perf-headrow"><span class="s-desc" style="font-size:12px;color:var(--text-dim)">Deep-parked tabs: closed for real — only their address, title and last snapshot are kept. Right-click any tab &rarr; Archive tab to park one.</span><button class="perf-clear" id="archClear">Clear all</button></div>
          <div id="archRows"></div>
        </div>
      </div>
    </div>
  `;
  const script = `
    var API = window.internalAPI;
    function labelFor(m) {
      if (m.tab) return { title: m.tab.title || m.tab.url, sub: m.tab.url };
      var names = { Browser: "Main process", GPU: "GPU process", Utility: "Utility process", Tab: "Renderer (Daybreak UI or internal page)" };
      return { title: names[m.type] || m.type, sub: "" };
    }
    function fmtMB(v) { return v >= 1024 ? (v / 1024).toFixed(1) + " GB" : v + " MB"; }
    function timeAgo(ts) {
      var s = Math.max(1, Math.round((Date.now() - ts) / 1000));
      if (s < 60) return s + "s ago";
      var m = Math.round(s / 60);
      if (m < 60) return m + " min ago";
      var h = Math.round(m / 60);
      if (h < 24) return h + " h ago";
      return Math.round(h / 24) + " d ago";
    }
    function refresh() {
      API.getMetrics().then(function (res) {
        // The payload grew a lifecycle summary and a system-memory reading
        // alongside the process list; accept the bare array too so an older
        // main.js behind updated pages still renders.
        var list = res && Array.isArray(res.metrics) ? res.metrics : (Array.isArray(res) ? res : []);
        list.sort(function (a, b) { return b.memoryMB - a.memoryMB; });
        var total = list.reduce(function (s, m) { return s + m.memoryMB; }, 0);
        var cpuTotal = list.reduce(function (s, m) { return s + m.cpuPercent; }, 0);
        var summary = document.getElementById("perfSummary");
        if (summary) summary.textContent =
          list.length + " processes  \\u00b7  " + total + " MB total  \\u00b7  " + cpuTotal.toFixed(1) + "% CPU";
        // Live tier counts — the numbers behind the four tiles.
        var life = res && res.lifecycle ? res.lifecycle : null;
        if (life) {
          document.getElementById("statProtected").textContent = life.protected;
          document.getElementById("statThrottled").textContent = life.throttled;
          document.getElementById("statFrozen").textContent = life.frozen;
          document.getElementById("statDiscarded").textContent = life.discarded;
        }
        var mem = res && res.memory ? res.memory : null;
        if (mem && mem.totalMB > 0) {
          document.getElementById("memLine").textContent = fmtMB(mem.freeMB) + " free of " + fmtMB(mem.totalMB);
          document.getElementById("memBar").style.width = Math.max(2, Math.min(100, Math.round((mem.freeMB / mem.totalMB) * 100))) + "%";
        }
        // Built with DOM APIs / textContent rather than innerHTML on
        // purpose: tab titles and URLs are page-controlled strings, so
        // they must never be parsed as markup.
        var el = document.getElementById("perfRows");
        if (!el) return;
        el.textContent = "";
        list.forEach(function (m) {
          var lbl = labelFor(m);
          var row = document.createElement("div");
          row.className = "perf-proc";
          var main = document.createElement("div");
          main.className = "perf-proc-main";
          var t = document.createElement("div");
          t.className = "perf-proc-title";
          t.textContent = lbl.title;
          main.appendChild(t);
          if (lbl.sub) {
            var u = document.createElement("div");
            u.className = "perf-proc-sub";
            u.textContent = lbl.sub;
            main.appendChild(u);
          }
          var nums = document.createElement("div");
          nums.className = "perf-proc-nums";
          var memb = document.createElement("b");
          memb.textContent = m.memoryMB + " MB";
          nums.appendChild(memb);
          nums.appendChild(document.createTextNode("  \\u00b7  " + m.cpuPercent.toFixed(1) + "% CPU  \\u00b7  PID " + m.pid));
          row.appendChild(main);
          row.appendChild(nums);
          el.appendChild(row);
        });
      });
    }
    // ---- archived tabs (deep parking) ----
    function renderArchived(rows) {
      var el = document.getElementById("archRows");
      if (!el) return;
      el.textContent = "";
      (rows || []).forEach(function (r) {
        var row = document.createElement("div");
        row.className = "perf-arch";
        if (r.favicon && /^https?:/i.test(r.favicon)) {
          var img = document.createElement("img");
          img.src = r.favicon;
          img.alt = "";
          img.onerror = function () { img.remove(); };
          row.appendChild(img);
        }
        var main = document.createElement("div");
        main.className = "perf-arch-main";
        var t = document.createElement("div");
        t.className = "perf-arch-title";
        t.textContent = r.title || r.url || "Untitled";
        main.appendChild(t);
        var u = document.createElement("div");
        u.className = "perf-arch-sub";
        u.textContent = r.url || "";
        main.appendChild(u);
        row.appendChild(main);
        var when = document.createElement("div");
        when.className = "perf-arch-time";
        when.textContent = r.archivedAt ? timeAgo(r.archivedAt) : "";
        row.appendChild(when);
        var acts = document.createElement("div");
        acts.className = "perf-arch-actions";
        var restore = document.createElement("button");
        restore.className = "arch-restore";
        restore.textContent = "Restore";
        restore.addEventListener("click", function () {
          API.restoreArchivedTab(r.id).then(function (out) {
            if (!out || !out.ok) showToast("Could not restore this tab");
          }).catch(function () { showToast("Could not restore this tab"); });
        });
        acts.appendChild(restore);
        var drop = document.createElement("button");
        drop.className = "arch-drop";
        drop.textContent = "\\u00d7";
        drop.title = "Remove from the archive";
        drop.setAttribute("aria-label", "Remove from the archive");
        drop.addEventListener("click", function () {
          API.removeArchivedTab(r.id).catch(function () {});
        });
        acts.appendChild(drop);
        row.appendChild(acts);
        el.appendChild(row);
      });
    }
    function loadArchived() {
      API.getArchivedTabs().then(renderArchived).catch(function () {});
    }
    var archClear = document.getElementById("archClear");
    if (archClear) archClear.addEventListener("click", function () {
      API.getArchivedTabs().then(function (rows) {
        if (!rows || !rows.length) return;
        if (!window.confirm("Clear all " + rows.length + " archived tabs? Their addresses and snapshots are lost.")) return;
        API.clearArchivedTabs().catch(function () {});
      }).catch(function () {});
    });
    onStoreSync("archived", loadArchived);
    loadArchived();
    // The Memory Saver toggle here writes the very same settings key the
    // Settings page's Performance section writes — the two controls are two
    // views of one setting, so a change on either side is pushed live to
    // the other through the settings broadcast.
    var saver = document.getElementById("memorySaverEnabled");
    if (API.getSettings) {
      API.getSettings().then(function (s) {
        if (saver) saver.checked = !!(s && s.memorySaverEnabled === true);
      }).catch(function () {});
    }
    if (saver) saver.addEventListener("change", function () {
      API.setSettings({ memorySaverEnabled: saver.checked }).catch(function () {
        showToast("Could not save the setting");
      });
    });
    // A hidden Performance tab owns NO timer at all — the 2 s poll walks
    // every renderer's CPU deltas in the main process, so the interval is
    // cancelled on hide and rebuilt on show (the same contract the clocks
    // keep), not merely short-circuited: the page never wakes to no-op.
    var metricsTimer = null;
    function metricsStart() {
      if (metricsTimer) return;
      refresh();
      metricsTimer = setInterval(refresh, 2000);
    }
    function metricsStop() {
      if (metricsTimer) { clearInterval(metricsTimer); metricsTimer = null; }
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) metricsStop(); else metricsStart();
    });
    metricsStart();
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Performance — Daybreak</title>
<style>${BASE_STYLE}</style>
</head>
<body>
${body}
<div id="toast"></div>
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// ---------------- PDF viewer (daybreak://pdf, 1.6.0) ----------------
//
// Daybreak's own PDF reader. The built-in Chromium viewer is bypassed by
// the main-process takeover (see main.js's pdfHeadersReceived): an inline
// main-frame PDF swaps the tab onto daybreak://pdf?src=…, which renders the
// document through Daybreak's PDF engine — ONE generated file,
// daybreak://vendor/pdf-engine.js, that carries Mozilla's PDF.js (API module
// + parsing/render worker) plus every CMap table and standard font file
// inside it as base64 payloads (see VENDOR_DIST in main.js). The page hands
// PDF.js the embedded tables from memory through its BinaryDataFactory hook,
// so there are no per-file vendor URLs any more — the whole engine is one
// script load.
//
// The document's URL rides the query string; the bytes arrive over
// pdf:fetchSource (net.fetch for the web, the filesystem for file://). The
// address bar and the tab strip still name the DOCUMENT — main.js rewrites
// tab.url back from the ?src= parameter on did-navigate.
//
// Reader surface, deliberately focused: a slim toolbar (thumbnails,
// filename, page navigator, zoom presets, rotate, theme, download), an
// optional thumbnail rail, a continuous page list that renders lazily
// around the viewport, and a light/dark chrome around the (unchanged) paper
// — white by default, switchable in the toolbar and in Settings →
// Appearance ("PDF viewer theme"). Downloads go through the SAME will-download
// path as every other file, so the download engine's queue, Turbo and
// verification all apply untouched.
function pdfViewerPage() {
  const css = `
    html, body { height: 100%; }
    body { margin: 0; overflow: hidden; background: #eef0f3; color: #202124;
      font: 13px/1.4 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased; }
    body.dark { background: #17181a; color: #e8eaed; }
    #pvRoot { height: 100vh; display: flex; flex-direction: column; }
    /* ---- toolbar ---- */
    #pvToolbar {
      height: 44px; flex-shrink: 0; display: flex; align-items: center; gap: 6px;
      padding: 0 8px; background: #ffffff; border-bottom: 1px solid #dadce0;
      transition: background-color .15s ease, border-color .15s ease;
    }
    body.dark #pvToolbar { background: #202124; border-bottom-color: #3c4043; }
    .pv-btn {
      width: 32px; height: 32px; border: none; border-radius: 8px; flex-shrink: 0;
      background: transparent; color: #444746; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
      transition: background-color .12s ease, color .12s ease;
    }
    .pv-btn:hover { background: rgba(60, 64, 67, .09); color: #202124; }
    body.dark .pv-btn { color: #9aa0a6; }
    body.dark .pv-btn:hover { background: rgba(232, 234, 237, .1); color: #e8eaed; }
    .pv-btn svg { width: 17px; height: 17px; display: block; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .pv-btn.on { background: rgba(11, 87, 208, .12); color: #0b57d0; }
    body.dark .pv-btn.on { background: rgba(138, 180, 248, .18); color: #8ab4f8; }
    .pv-sep { width: 1px; height: 22px; background: #dadce0; margin: 0 4px; flex-shrink: 0; }
    body.dark .pv-sep { background: #3c4043; }
    #pvTitle {
      flex: 0 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 8px;
      margin: 0 6px; overflow: hidden;
    }
    #pvName { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #pvHost { font-size: 11px; color: #5f6368; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 999; }
    body.dark #pvHost { color: #9aa0a6; }
    .pv-spring { flex: 1 1 auto; }
    /* page navigator */
    #pvPageBox { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
    #pvPageNum {
      width: 44px; height: 28px; text-align: center; border: 1px solid transparent; border-radius: 7px;
      background: transparent; color: inherit; font: inherit; outline: none;
      transition: border-color .12s ease, background-color .12s ease;
    }
    #pvPageNum:hover, #pvPageNum:focus { background: rgba(60, 64, 67, .07); }
    body.dark #pvPageNum:hover, body.dark #pvPageNum:focus { background: rgba(232, 234, 237, .08); }
    #pvPageNum:focus { border-color: #0b57d0; }
    body.dark #pvPageNum:focus { border-color: #8ab4f8; }
    #pvPageCount { font-size: 12.5px; color: #5f6368; white-space: nowrap; margin-left: 2px; }
    body.dark #pvPageCount { color: #9aa0a6; }
    /* zoom */
    #pvZoom {
      height: 30px; max-width: 128px; border: 1px solid transparent; border-radius: 7px;
      background: transparent; color: inherit; font: inherit; outline: none; cursor: pointer;
      padding: 0 4px 0 8px; flex-shrink: 0;
      transition: background-color .12s ease, border-color .12s ease;
    }
    #pvZoom:hover { background: rgba(60, 64, 67, .07); }
    body.dark #pvZoom:hover { background: rgba(232, 234, 237, .08); }
    #pvZoom:focus { border-color: #0b57d0; }
    body.dark #pvZoom:focus { border-color: #8ab4f8; }
    #pvZoomPct { font-size: 12.5px; color: #5f6368; min-width: 44px; text-align: center; flex-shrink: 0; }
    body.dark #pvZoomPct { color: #9aa0a6; }
    /* ---- body: rail + pages ---- */
    #pvMain { flex: 1 1 auto; min-height: 0; display: flex; }
    #pvThumbs {
      width: 176px; flex-shrink: 0; overflow-y: auto; padding: 10px 8px 16px;
      background: #f1f3f4; border-right: 1px solid #dadce0;
      transition: background-color .15s ease, border-color .15s ease, width .15s ease;
    }
    body.dark #pvThumbs { background: #1e1f22; border-right-color: #3c4043; }
    #pvThumbs.hide { width: 0; padding-left: 0; padding-right: 0; border-right-width: 0; overflow: hidden; }
    .pv-thumb { width: 132px; margin: 0 auto 10px; cursor: pointer; }
    .pv-thumb-cv {
      display: block; width: 100%; border-radius: 4px; background: #ffffff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, .22);
    }
    .pv-thumb-label { font-size: 10.5px; color: #5f6368; text-align: center; margin-top: 4px; }
    .pv-thumb.cur .pv-thumb-cv { outline: 2px solid #0b57d0; outline-offset: 1px; }
    body.dark .pv-thumb.cur .pv-thumb-cv { outline-color: #8ab4f8; }
    body.dark .pv-thumb-cv { background: #ffffff; }
    #pvScroll { flex: 1 1 auto; min-width: 0; overflow-y: auto; overscroll-behavior: contain; }
    #pvPages { padding: 14px 0 22px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .pv-page {
      position: relative; flex-shrink: 0; background: #ffffff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, .18), 0 0 1px rgba(0, 0, 0, .2);
      border-radius: 2px;
    }
    .pv-page canvas { display: block; }
    /* The annotation canvas: pointer drawing must not fight the scroller,
       so touch-action is none while the pen is up — a drag DRAWS instead of
       scrolling the page away mid-stroke. user-select keeps a drag from
       starting a selection flash over the paper. */
    .pv-page canvas.pv-ann { position: absolute; inset: 0; z-index: 2; touch-action: none; -webkit-user-select: none; user-select: none; }
    .pv-page canvas.pv-ann.draw { cursor: crosshair; }
    .pv-page canvas.pv-ann.erase { cursor: cell; }
    /* ---- text layer (selection + copy) ----
       Mirrors PDF.js's own text_layer_builder.css for the bundled engine
       (pdfjsVersion 6.5.438), flattened to plain rules. The layer sizes
       itself through --total-scale-factor (set on .pv-page by the renderer)
       and its own measured --min-font-size; spans carry --font-height,
       --scale-x and --rotate inline. z-index 1: above the page raster,
       below the ink canvas (z-index 2), so the pen wins the pointer while
       it is up and the text gets it again the moment the pointer tool is
       selected. */
    .pv-page { --scale-round-x: 1px; --scale-round-y: 1px; }
    .pv-textlayer {
      color-scheme: only light; position: absolute; inset: 0; overflow: clip;
      opacity: 1; line-height: 1; letter-spacing: normal; word-spacing: normal;
      text-align: initial; text-size-adjust: none; forced-color-adjust: none;
      transform-origin: 0 0; caret-color: auto; z-index: 1;
      --min-font-size: 1;
      --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
      --min-font-size-inv: calc(1 / var(--min-font-size));
    }
    .pv-textlayer[data-main-rotation="90"] { transform: rotate(90deg) translateY(-100%); }
    .pv-textlayer[data-main-rotation="180"] { transform: rotate(180deg) translate(-100%, -100%); }
    .pv-textlayer[data-main-rotation="270"] { transform: rotate(270deg) translateX(-100%); }
    .pv-textlayer :is(span, br) {
      color: transparent; position: absolute; white-space: pre; cursor: text;
      transform-origin: 0% 0%; user-select: text; -webkit-user-select: text;
    }
    .pv-textlayer > :not(.markedContent),
    .pv-textlayer .markedContent span:not(.markedContent) {
      z-index: 1;
      --font-height: 0; /* set by the engine per span */
      font-size: calc(var(--text-scale-factor) * var(--font-height));
      --scale-x: 1;
      --rotate: 0deg;
      transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
    }
    .pv-textlayer .markedContent { display: contents; }
    .pv-textlayer span[role="img"] { user-select: none; -webkit-user-select: none; cursor: default; }
    .pv-textlayer ::selection { background: rgba(11, 87, 208, 0.30); color: transparent; }
    .pv-textlayer br::selection { background: transparent; }
    .pv-textlayer .endOfContent {
      display: block; position: absolute; inset: 100% 0 0; z-index: 0;
      cursor: default; user-select: none; -webkit-user-select: none;
    }
    .pv-textlayer.selecting .endOfContent { top: 0; }
    /* ---- annotation bar (the pen set) ---- */
    #pvAnnBar { display: none; align-items: center; gap: 4px; height: 42px; flex-shrink: 0; padding: 0 8px; background: #f8f9fa; border-bottom: 1px solid #dadce0; }
    #pvAnnBar.open { display: flex; }
    body.dark #pvAnnBar { background: #1b1c1f; border-bottom-color: #3c4043; }
    .pv-swatch { width: 20px; height: 20px; border-radius: 50%; border: 2px solid rgba(0, 0, 0, .15); cursor: pointer; padding: 0; flex-shrink: 0; transition: transform .1s ease; }
    .pv-swatch.on { transform: scale(1.22); }
    body.dark .pv-swatch { border-color: rgba(255, 255, 255, .25); }
    .pv-sizebtn { width: 28px; height: 28px; border: none; border-radius: 14px; background: transparent; cursor: pointer; padding: 0; display: inline-flex; align-items: center; justify-content: center; color: #444746; flex-shrink: 0; }
    body.dark .pv-sizebtn { color: #9aa0a6; }
    .pv-sizebtn i { display: block; border-radius: 50%; background: currentColor; }
    .pv-sizebtn.on { background: rgba(11, 87, 208, .12); color: #0b57d0; }
    body.dark .pv-sizebtn.on { background: rgba(138, 180, 248, .18); color: #8ab4f8; }
    #annHint { font-size: 11.5px; color: #5f6368; margin: 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    body.dark #annHint { color: #9aa0a6; }
    .pv-loading {
      position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    }
    .pv-loading::after {
      content: ""; width: 22px; height: 22px; border-radius: 50%;
      border: 2.5px solid #c6cace; border-top-color: #0b57d0;
      animation: pvSpin .8s linear infinite;
    }
    body.dark .pv-loading::after { border-color: #3c4043; border-top-color: #8ab4f8; }
    @keyframes pvSpin { to { transform: rotate(360deg); } }
    /* ---- cover states ---- */
    .pv-cover {
      position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 14px; padding: 24px;
      background: #eef0f3; text-align: center; transition: background-color .15s ease;
    }
    body.dark .pv-cover { background: #17181a; }
    .pv-cover[hidden] { display: none; }
    .pv-cover svg { width: 46px; height: 46px; fill: none; stroke: #9aa0a6; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
    .pv-cover-title { font-size: 15.5px; font-weight: 600; color: inherit; }
    .pv-cover-sub { font-size: 12.5px; color: #5f6368; max-width: 460px; line-height: 1.55; word-break: break-all; }
    body.dark .pv-cover-sub { color: #9aa0a6; }
    .pv-cover-btn {
      height: 34px; padding: 0 20px; border: none; border-radius: 17px; cursor: pointer;
      background: #0b57d0; color: #fff; font-size: 13px; font-weight: 500;
      transition: filter .12s ease;
    }
    .pv-cover-btn:hover { filter: brightness(1.08); }
    .pv-cover-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
    .pv-cover-btn.ghost {
      background: transparent; color: #0b57d0;
      box-shadow: inset 0 0 0 1.5px rgba(11, 87, 208, .55);
    }
    .pv-cover-btn.ghost:hover { filter: none; background: rgba(11, 87, 208, .09); }
    body.dark .pv-cover-btn.ghost { color: #8ab4f8; box-shadow: inset 0 0 0 1.5px rgba(138, 180, 248, .55); }
    body.dark .pv-cover-btn.ghost:hover { background: rgba(138, 180, 248, .12); }
    #pvLoadPct { font-size: 12.5px; color: #5f6368; }
    body.dark #pvLoadPct { color: #9aa0a6; }
    #pvSpinner { width: 26px; height: 26px; border-radius: 50%; border: 2.5px solid #c6cace; border-top-color: #0b57d0; animation: pvSpin .8s linear infinite; }
    body.dark #pvSpinner { border-color: #3c4043; border-top-color: #8ab4f8; }
    @media (max-width: 640px) { #pvHost, #pvPageCount { display: none; } }
  `;
  const I = {
    rail: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><line x1="9.5" y1="4.5" x2="9.5" y2="19.5"/></svg>',
    up: '<svg viewBox="0 0 24 24"><polyline points="14.5 6.5 9 12 14.5 17.5"/></svg>',
    down: '<svg viewBox="0 0 24 24"><polyline points="9.5 6.5 15 12 9.5 17.5"/></svg>',
    zin: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><line x1="15.5" y1="15.5" x2="20" y2="20"/><line x1="10.5" y1="7.8" x2="10.5" y2="13.2"/><line x1="7.8" y1="10.5" x2="13.2" y2="10.5"/></svg>',
    zout: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><line x1="15.5" y1="15.5" x2="20" y2="20"/><line x1="7.8" y1="10.5" x2="13.2" y2="10.5"/></svg>',
    rot: '<svg viewBox="0 0 24 24"><path d="M4.5 9.5a8 8 0 1 1 2 5.5"/><polyline points="4.5 4.5 4.5 9.5 9.5 9.5"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5"/><line x1="12" y1="2.8" x2="12" y2="5.2"/><line x1="12" y1="18.8" x2="12" y2="21.2"/><line x1="2.8" y1="12" x2="5.2" y2="12"/><line x1="18.8" y1="12" x2="21.2" y2="12"/><line x1="5.4" y1="5.4" x2="7.1" y2="7.1"/><line x1="16.9" y1="16.9" x2="18.6" y2="18.6"/><line x1="5.4" y1="18.6" x2="7.1" y2="16.9"/><line x1="16.9" y1="7.1" x2="18.6" y2="5.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 13.5A8.2 8.2 0 0 1 10.5 4a8.2 8.2 0 1 0 9.5 9.5z"/></svg>',
    dl: '<svg viewBox="0 0 24 24"><path d="M12 4v10"/><polyline points="7.5 10.5 12 15 16.5 10.5"/><path d="M4.5 16.5v2A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-2"/></svg>',
    warn: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="12" y1="7.5" x2="12" y2="13"/><circle cx="12" cy="16.4" r="0.9" fill="currentColor" stroke="none"/></svg>',
    pen: '<svg viewBox="0 0 24 24"><path d="M4.5 19.5l4-1L19 8a2.1 2.1 0 0 0-3-3L5.5 15.5l-1 4z"/><path d="M13.5 6.5l3 3"/></svg>',
    hl: '<svg viewBox="0 0 24 24"><path d="M5 15.5l6-9.5 4.5 2.8-6 9.5"/><path d="M3.5 19.5h7"/><path d="M11 6l4.5 2.8"/></svg>',
    eraser: '<svg viewBox="0 0 24 24"><path d="M8.5 19h10.5"/><path d="M4.5 15 12 7.5l4.5 4.5-7.5 7.5H6z"/></svg>',
    pointer: '<svg viewBox="0 0 24 24"><path d="M6.5 4.5l11 7.5-5 1.2 2.4 5.6-2.6 1.1-2.4-5.7-4 3.3z"/></svg>',
    undo: '<svg viewBox="0 0 24 24"><path d="M4 9h9.5a5 5 0 1 1 0 10H8"/><polyline points="7.5 4.5 4 9 7.5 13.5"/></svg>',
    redo: '<svg viewBox="0 0 24 24"><path d="M20 9h-9.5a5 5 0 1 0 0 10H16"/><polyline points="16.5 4.5 20 9 16.5 13.5"/></svg>',
    clear: '<svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9.5 7V5h5v2"/><path d="M6.5 7l1 12h9l1-12"/></svg>'
  };
  const script = `
    var API = window.internalAPI;
    var src = '';
    try { src = new URLSearchParams(location.search).get('src') || ''; } catch (e) { src = ''; }
    var pdfjsLib = null;
    var pdfDoc = null;
    var wraps = [];
    var bases = [];        // per-page unrotated { w, h } at scale 1 (PDF units → CSS px)
    var scaleMode = 'auto';
    var rotation = 0;
    var ACTUAL = 96 / 72;  // "Actual size": 96 CSS dpi over PDF's 72
    var renderCount = 0;
    var relayoutReQueued = false;
    var relayoutRetries = 0;
    var curPage = 1;
    var scrollBox = document.getElementById('pvScroll');
    var pagesBox = document.getElementById('pvPages');

    // ---- document name + tab title ----
    function baseName(u) {
      var s = String(u || '').split('?')[0].split('#')[0];
      var i = s.lastIndexOf('/');
      var name = (i !== -1 ? s.slice(i + 1) : s) || 'Document';
      try { name = decodeURIComponent(name); } catch (e) { /* keep raw */ }
      return name || 'Document';
    }
    var docName = baseName(src);
    try { document.title = /\\.(pdf|PDF)$/.test(docName) ? docName : docName + ' (PDF)'; } catch (e) { /* cosmetic */ }
    document.getElementById('pvName').textContent = docName;
    var hostEl = document.getElementById('pvHost');
    try { hostEl.textContent = src ? new URL(src).hostname : ''; } catch (e) { hostEl.textContent = /^file:/i.test(src) ? 'Local file' : ''; }
    if (!hostEl.textContent) hostEl.style.display = 'none';

    // ---- theme (Settings → Appearance "PDF viewer theme") ----
    function applyTheme(dark) {
      document.body.classList.toggle('dark', !!dark);
      document.getElementById('pvTheme').classList.toggle('on', !!dark);
      document.getElementById('pvThemeSun').style.display = dark ? 'none' : 'block';
      document.getElementById('pvThemeMoon').style.display = dark ? 'block' : 'none';
      document.getElementById('pvTheme').title = dark ? 'Switch to light' : 'Switch to dark';
    }
    function syncTheme() {
      if (!API || !API.getSettings) return;
      API.getSettings().then(function (s) { applyTheme(s && s.pdfViewerTheme === 'dark'); }).catch(function () {});
    }
    document.getElementById('pvTheme').addEventListener('click', function () {
      var next = document.body.classList.contains('dark') ? 'light' : 'dark';
      applyTheme(next === 'dark');
      if (API && API.setSettings) API.setSettings({ pdfViewerTheme: next }).then(syncTheme).catch(function () {});
    });
    syncTheme();
    if (API && API.onStoreChanged) API.onStoreChanged(function (kind) { if (kind === 'settings') syncTheme(); });

    // ---- cover states ----
    var coverLoad = document.getElementById('pvLoad');
    var coverErr = document.getElementById('pvError');
    // Watchdog bookkeeping: a reader that never settles (a module Worker
    // dying mid-handshake is the classic case) used to spin "Loading — 100%"
    // forever. docSettled flips on ANY terminal state and showError stops
    // the watchdog — every error cover is a settled state by definition.
    var docSettled = false;
    var watchdogTimer = null;
    function stopWatchdog() {
      docSettled = true;
      if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
    }
    function showCover(which) {
      coverLoad.hidden = which !== 'load';
      coverErr.hidden = which !== 'error';
    }
    function showError(msg) {
      stopWatchdog();
      document.getElementById('pvErrorSub').textContent = msg || 'The document could not be opened.';
      showCover('error');
    }

    // ---- geometry ----
    // The REAL width a page may span: the scroll box's client area (its own
    // vertical scrollbar is already excluded from clientWidth) minus the page
    // list's horizontal padding, measured live. The old fixed "clientWidth -
    // 28" subtracted a blind constant nothing had padded for — the page list
    // has NO horizontal padding — so every document showed an empty strip
    // down each side that belonged to nobody. Now the paper fills the window
    // in Automatic and Page fit alike, and the one guarded re-layout below
    // settles the exact fill once the pages' own scrollbar is real.
    function availWidth() {
      var pad = 0;
      try {
        var cs = getComputedStyle(pagesBox);
        pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      } catch (e) { pad = 0; }
      return Math.max(120, scrollBox.clientWidth - pad - 2);
    }
    function fitWidth() { return availWidth(); }
    function fitPage() { return { w: availWidth(), h: Math.max(160, scrollBox.clientHeight - 30) }; }
    function scaleOf(base) {
      if (scaleMode === 'auto') return fitWidth() / base.w;
      if (scaleMode === 'fit') { var box = fitPage(); return Math.min(box.w / base.w, box.h / base.h); }
      return scaleMode * ACTUAL;
    }
    function rotatedSize(base, scale) {
      var w = base.w * scale, h = base.h * scale;
      return (rotation % 180 !== 0) ? { w: h, h: w } : { w: w, h: h };
    }
    // A page's base size, with a guaranteed answer for EVERY page number:
    // the layout loops walk all pages, so a hole in the bases array must
    // never surface as an undefined object to read .w from — the crash
    // behind "The document could not be prepared: Cannot read properties
    // of undefined (reading 'w')".
    function baseAt(pageNo) {
      return bases[pageNo - 1] || bases[0] || { w: 612, h: 792 };
    }

    // ---- render queue (small concurrency cap, newest scale wins) ----
    var inFlight = 0;
    var renderQueue = [];
    function pumpQueue() {
      while (inFlight < 3 && renderQueue.length) {
        var job = renderQueue.shift();
        if (!wraps[job.i - 1] || wraps[job.i - 1]._k >= job.k) { continue; }
        inFlight++;
        renderPageNow(job.i, job.k).catch(function () { /* page-level failure is non-fatal */ })
          .then(function () { inFlight--; pumpQueue(); });
      }
    }
    // Page numbers are 1-based (they match data-page / PDF.js), wraps and
    // bases are 0-indexed — the mapping happens exactly here and nowhere else.
    function requestRender(pageNo) {
      var k = renderCount;
      var w = wraps[pageNo - 1];
      if (!w || w._k === k) return;
      var dup = false;
      for (var q = 0; q < renderQueue.length; q++) {
        if (renderQueue[q].i === pageNo) { renderQueue[q].k = k; dup = true; break; }
      }
      if (!dup) renderQueue.push({ i: pageNo, k: k });
      pumpQueue();
    }
    async function renderPageNow(pageNo, k) {
      var wrap = wraps[pageNo - 1];
      if (!wrap || wrap._k === k) return;
      var page = await pdfDoc.getPage(pageNo);
      if (wrap._k === k) return; // already rendered while awaiting the page object
      if (wrap._rendering) { try { wrap._rendering.cancel(); } catch (e) { /* already finished */ } wrap._rendering = null; }
      var base = baseAt(pageNo);
      // A page past the eager seeds renders against its own measured size:
      // the placeholder fill only approximates, the page object already has
      // the truth, and the measured base self-heals into the array so every
      // later layout pass uses the real dimensions.
      if (!bases[pageNo - 1]) {
        var bv = page.getViewport({ scale: 1 });
        base = { w: bv.width, h: bv.height };
        bases[pageNo - 1] = base;
      }
      var scale = scaleOf(base);
      // The user's rotation ADDS to the page's own /Rotate: getViewport's
      // rotation parameter REPLACES the built-in value, so passing the user
      // rotation alone silently un-rotated pages carrying a built-in /Rotate.
      var totalRot = ((page.rotate || 0) + rotation) % 360;
      var viewport = page.getViewport({ scale: scale, rotation: totalRot });
      // Device-resolution rendering. The canvas backing store is dpr TIMES
      // the CSS size, and page.render must be told so through its transform
      // parameter — without it PDF.js rasterized the CSS-size raster into the
      // top-left corner of the oversized backing: on any fractional display
      // scale (125% / 133% / 150% Windows scaling, a zoomed window) the page
      // then showed ~a quarter of empty margin at the right and lower edges
      // and the compositor resampled the whole raster, reading as blur. With
      // the transform, one raster pixel maps to one device pixel: sharp text
      // edge to edge, no margins, at every scale factor.
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width * dpr));
      canvas.height = Math.max(1, Math.ceil(viewport.height * dpr));
      canvas.style.width = viewport.width + 'px';
      canvas.style.height = viewport.height + 'px';
      // The text layer's own sizing math (setLayerDimensions inside PDF.js)
      // multiplies the page's scale-1 dimensions by this variable — the same
      // effective scale the canvas raster below was drawn at (viewport.scale
      // already carries the page's /UserUnit).
      wrap.style.setProperty('--total-scale-factor', String(viewport.scale));
      var ctx = canvas.getContext('2d');
      wrap._k = k;
      wrap._rendering = page.render({
        canvasContext: ctx,
        viewport: viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
      });
      await wrap._rendering.promise;
      if (wrap._k !== k) return; // a newer zoom landed mid-render
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
      wrap._annCv = null; // the annotation layer rebuilds with the new viewport below
      if (wrap._tl) { try { wrap._tl.cancel(); } catch (e) { /* already dead */ } }
      wrap._tl = null; wrap._tlDiv = null; // the text layer rebuilds with it
      wrap.appendChild(canvas);
      wrap.style.width = viewport.width + 'px';
      wrap.style.height = viewport.height + 'px';
      ensureAnnLayer(wrap, viewport);
      redrawAnn(wrap);
      buildTextLayer(wrap, page, viewport, k);
      // Settle pass, 'auto' ONLY and bounded. The old guard ran for 'auto'
      // AND 'fit' with no retry limit: in page fit the page is legitimately
      // NARROWER than the container (that is what fit means — the height
      // governs), so the width mismatch was always > 2px and the reader
      // re-laid out every 60 ms forever. Every symptom the pen set had —
      // the page flashing, the drawing cursor flickering back to the
      // arrow, strokes vanishing mid-line — came from that loop tearing
      // each page's canvases down and rebuilding them under the pointer.
      // In 'auto' a mismatch can only come from the scrollbar appearing or
      // a base self-healing mid-render; two retries settle those, and the
      // counter resets on every user-driven relayout (zoom, rotate, rail).
      if (scaleMode === 'auto' && !relayoutReQueued && relayoutRetries < 2 && !annActive) {
        var want = availWidth();
        if (Math.abs(Math.floor(viewport.width) - want) > 2) {
          relayoutReQueued = true;
          relayoutRetries++;
          setTimeout(function () { relayoutReQueued = false; relayout(true); }, 120);
        }
      }
    }

    // ---- annotations (the pen set) ----
    // Strokes live in PDF USER SPACE (the points PDF.js's convertToPdfPoint
    // produces), so they ride any zoom or rotation exactly like the printed
    // ink does, and they persist per document through pdf:annLoad / pdf:annSave
    // into pdf-annotations.json in the profile. Tools: pen, highlighter
    // (translucent, multiply blend), stroke eraser, undo/redo across the
    // whole document, clear page.
    var annStore = {};
    var annHistory = [];
    var annRedo = [];
    var annTool = 'pointer';
    var annColor = '#d93025';
    var annSize = 4;
    var annOn = false;
    var annSaveTimer = null;
    function annScheduleSave() {
      if (annSaveTimer) clearTimeout(annSaveTimer);
      annSaveTimer = setTimeout(function () {
        annSaveTimer = null;
        if (API && API.pdfAnnSave && src) API.pdfAnnSave(src, annStore).catch(function () {});
      }, 700);
    }
    if (API && API.pdfAnnLoad && src) {
      API.pdfAnnLoad(src).then(function (r) {
        if (r && r.ok && r.pages && typeof r.pages === 'object') {
          annStore = r.pages;
          redrawAllAnn();
        }
      }).catch(function () {});
    }
    function ensureAnnLayer(wrap, vp) {
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      var cv = wrap._annCv;
      if (!cv) {
        cv = document.createElement('canvas');
        cv.className = 'pv-ann';
        wrap.appendChild(cv);
        wrap._annCv = cv;
      }
      cv.width = Math.max(1, Math.floor(vp.width * dpr));
      cv.height = Math.max(1, Math.floor(vp.height * dpr));
      cv.style.width = Math.floor(vp.width) + 'px';
      cv.style.height = Math.floor(vp.height) + 'px';
      cv.classList.toggle('draw', annTool === 'pen' || annTool === 'hl');
      cv.classList.toggle('erase', annTool === 'eraser');
      cv.style.pointerEvents = annOn && annTool !== 'pointer' ? 'auto' : 'none';
      wrap._vp = vp;
      return cv;
    }
    function redrawAnn(wrap) {
      var cv = wrap && wrap._annCv;
      if (!cv) return;
      var vp = wrap._vp;
      if (!vp) return;
      var ctx = cv.getContext('2d');
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
      var pageNo = String(Number(wrap.getAttribute('data-page')));
      var list = annStore[pageNo];
      if (!list || !list.length) return;
      // Two passes: highlighter ink first, pen ink on top. A translucent
      // highlighter swipe crossing a pen line must sit UNDER it — a single
      // pass painted whichever stroke came first, so a highlighter drawn
      // after a pen stroke smeared over the crisp line.
      for (var pass = 0; pass < 2; pass++) {
        for (var s = 0; s < list.length; s++) {
          var st = list[s];
          if (!st || !st.pts || st.pts.length < 2) continue;
          var isHl = st.t === 'hl';
          if ((pass === 0) !== isHl) continue;
          ctx.save();
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.strokeStyle = st.c;
          ctx.globalAlpha = isHl ? 0.32 : 1;
          ctx.globalCompositeOperation = isHl ? 'multiply' : 'source-over';
          ctx.lineWidth = Math.max(0.5, st.w * vp.scale);
          ctx.beginPath();
          var p0 = vp.convertToViewportPoint(st.pts[0][0], st.pts[0][1]);
          ctx.moveTo(p0[0], p0[1]);
          for (var q = 1; q < st.pts.length; q++) {
            var pq = vp.convertToViewportPoint(st.pts[q][0], st.pts[q][1]);
            ctx.lineTo(pq[0], pq[1]);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    function redrawAllAnn() {
      for (var i = 0; i < wraps.length; i++) redrawAnn(wraps[i]);
    }

    // ---- text layer (selection + copy) ----
    // The canvas raster is pixels — the page's real text lived only inside
    // the document, so there was nothing to select or copy. PDF.js's
    // TextLayer rebuilds that text as transparent, exactly-positioned spans
    // laid OVER the raster (between the page pixels and the ink canvas),
    // which is what makes selection and copy behave like they do on the
    // platform plugin. Sizing is driven by --total-scale-factor on the page
    // wrap (set by the renderer for the same viewport the canvas was drawn
    // at); the layer element is measured by PDF.js itself, so the spans land
    // on their glyphs at every zoom and rotation. While a pen tool is up the
    // layer hands the pointer back to the ink canvas (routeTextLayer); with
    // the pointer tool it takes the events again — that routing is what lets
    // the same page both select and annotate.
    function routeTextLayer(wrap) {
      var div = wrap && wrap._tlDiv;
      if (div) div.style.pointerEvents = (annOn && annTool !== 'pointer') ? 'none' : 'auto';
    }
    function buildTextLayer(wrap, page, viewport, k) {
      if (!pdfjsLib || !pdfjsLib.TextLayer) return;
      if (wrap._tl) { try { wrap._tl.cancel(); } catch (e) { /* stale build */ } wrap._tl = null; }
      if (wrap._tlDiv) { try { wrap.removeChild(wrap._tlDiv); } catch (e) { /* already gone */ } wrap._tlDiv = null; }
      var div = document.createElement('div');
      div.className = 'pv-textlayer textLayer';
      wrap.appendChild(div);
      wrap._tlDiv = div;
      routeTextLayer(wrap);
      (async function () {
        try {
          var tc = await page.getTextContent();
          if (wrap._k !== k || wrap._tlDiv !== div) return; // a newer render owns this page
          var tl = new pdfjsLib.TextLayer({ textContentSource: tc, container: div, viewport: viewport });
          wrap._tl = tl;
          await tl.render();
        } catch (e) { /* a cancelled or unsupported text layer is cosmetic — never break the page */ }
      })();
    }
    function annApply(e, undo) {
      var key = String(e.page);
      var list = annStore[key] || (annStore[key] = []);
      if (e.type === 'add') {
        if (undo) { var i = list.indexOf(e.stroke); if (i !== -1) list.splice(i, 1); }
        else list.push(e.stroke);
      } else if (e.type === 'erase') {
        if (undo) list.push(e.stroke);
        else { var j = list.indexOf(e.stroke); if (j !== -1) list.splice(j, 1); }
      } else if (e.type === 'clear') {
        if (undo) { for (var s2 = 0; s2 < e.strokes.length; s2++) list.push(e.strokes[s2]); }
        else annStore[key] = [];
      }
    }
    function annPush(e) {
      annHistory.push(e);
      if (annHistory.length > 250) annHistory.shift();
      annRedo = [];
    }
    function annUndo() {
      var e = annHistory.pop();
      if (!e) return;
      annApply(e, true);
      annRedo.push(e);
      redrawAllAnn();
      annScheduleSave();
    }
    function annRedoFn() {
      var e = annRedo.pop();
      if (!e) return;
      annApply(e, false);
      annHistory.push(e);
      redrawAllAnn();
      annScheduleSave();
    }
    function annClearPage() {
      var key = String(curPage);
      var list = annStore[key];
      if (!list || !list.length) return;
      annPush({ type: 'clear', page: curPage, strokes: list.slice() });
      annStore[key] = [];
      redrawAllAnn();
      annScheduleSave();
    }
    function annPtIn(e, wrap) {
      var r = wrap.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function annEraseAt(wrap, x, y) {
      var vp = wrap._vp;
      var key = String(Number(wrap.getAttribute('data-page')));
      var list = annStore[key];
      if (!list || !list.length) return;
      for (var s = 0; s < list.length; s++) {
        var st = list[s];
        if (!st || !st.pts) continue;
        var pad = 10 + (st.w * vp.scale) * 0.5;
        for (var p = 0; p < st.pts.length; p++) {
          var v = vp.convertToViewportPoint(st.pts[p][0], st.pts[p][1]);
          var dx = v[0] - x, dy = v[1] - y;
          if (dx * dx + dy * dy <= pad * pad) {
            list.splice(s, 1);
            annPush({ type: 'erase', page: Number(key), stroke: st });
            redrawAnn(wrap);
            annScheduleSave();
            return;
          }
        }
      }
    }
    var annActive = null;
    pagesBox.addEventListener('pointerdown', function (e) {
      if (!annOn || annTool === 'pointer') return;
      var wrap = e.target.closest('.pv-page');
      if (!wrap) return;
      // A page the render queue has not reached yet has no ink layer to
      // draw on — asking for its render here turns "the pen does nothing"
      // into "the page appears and takes ink", instead of a silent miss.
      if (!wrap._vp) {
        requestRender(Number(wrap.getAttribute('data-page')));
        return;
      }
      if (e.target !== wrap._annCv) return;
      e.preventDefault();
      var pt = annPtIn(e, wrap);
      try { wrap._annCv.setPointerCapture(e.pointerId); } catch (err) { /* fine without */ }
      if (annTool === 'eraser') {
        annActive = { wrap: wrap, erase: true };
        annEraseAt(wrap, pt.x, pt.y);
        return;
      }
      // convertToPdfPoint answers an ARRAY [x, y] (PDF.js's PageViewport
      // API), not an object — the first cut read .x/.y off it, every stroke
      // went into the store as [undefined, undefined] (NaN once drawn), and
      // the pen painted nothing at all: the "no mark appears" bug. Index the
      // array, and drop non-finite points instead of storing poison.
      var pdf = wrap._vp.convertToPdfPoint(pt.x, pt.y);
      if (!pdf || !isFinite(pdf[0]) || !isFinite(pdf[1])) return;
      var stroke = { t: annTool === 'hl' ? 'hl' : 'pen', c: annColor, w: annTool === 'hl' ? Math.max(10, annSize * 3.5) : annSize, pts: [[pdf[0], pdf[1]]] };
      var key = String(Number(wrap.getAttribute('data-page')));
      (annStore[key] || (annStore[key] = [])).push(stroke);
      annActive = { wrap: wrap, stroke: stroke };
      redrawAnn(wrap);
    });
    window.addEventListener('pointermove', function (e) {
      if (!annActive) return;
      var wrap = annActive.wrap;
      if (!wrap || !wrap._vp) { annActive = null; return; }
      var pt = annPtIn(e, wrap);
      if (annActive.erase) { annEraseAt(wrap, pt.x, pt.y); return; }
      var pdf = wrap._vp.convertToPdfPoint(pt.x, pt.y); // an ARRAY — see pointerdown
      if (!pdf || !isFinite(pdf[0]) || !isFinite(pdf[1])) return;
      var pts = annActive.stroke.pts;
      var last = pts[pts.length - 1];
      if (Math.abs(last[0] - pdf[0]) + Math.abs(last[1] - pdf[1]) < 0.3) return;
      pts.push([pdf[0], pdf[1]]);
      redrawAnn(wrap);
    });
    window.addEventListener('pointerup', function () {
      if (!annActive) return;
      var wrap = annActive.wrap;
      var stroke = annActive.stroke;
      annActive = null;
      if (!stroke) return; // an eraser drag: every removal already recorded
      if (stroke.pts.length < 2) {
        var l = stroke.pts[0];
        stroke.pts.push([l[0] + 0.4, l[1] + 0.4]); // a click still draws a dot
      }
      annPush({ type: 'add', page: Number(wrap.getAttribute('data-page')), stroke: stroke });
      annScheduleSave();
    });
    function annSyncBar() {
      document.getElementById('annPt').classList.toggle('on', annTool === 'pointer');
      document.getElementById('annPen').classList.toggle('on', annTool === 'pen');
      document.getElementById('annHl').classList.toggle('on', annTool === 'hl');
      document.getElementById('annEr').classList.toggle('on', annTool === 'eraser');
      var sw = document.querySelectorAll('#pvAnnBar .pv-swatch');
      for (var i = 0; i < sw.length; i++) sw[i].classList.toggle('on', sw[i].getAttribute('data-c') === annColor);
      var sz = document.querySelectorAll('#pvAnnBar .pv-sizebtn');
      for (var j = 0; j < sz.length; j++) sz[j].classList.toggle('on', Number(sz[j].getAttribute('data-s')) === annSize);
    }
    function annRefreshLayers() {
      for (var i = 0; i < wraps.length; i++) {
        var cv = wraps[i]._annCv;
        if (cv) {
          cv.classList.toggle('draw', annTool === 'pen' || annTool === 'hl');
          cv.classList.toggle('erase', annTool === 'eraser');
          cv.style.pointerEvents = annOn && annTool !== 'pointer' ? 'auto' : 'none';
        }
        routeTextLayer(wraps[i]);
      }
    }
    document.getElementById('pvAnn').addEventListener('click', function () {
      annOn = !annOn;
      this.classList.toggle('on', annOn);
      document.getElementById('pvAnnBar').classList.toggle('open', annOn);
      if (annOn && annTool === 'pointer') annTool = 'pen';
      if (!annOn) { annTool = 'pointer'; annActive = null; }
      annSyncBar();
      annRefreshLayers();
    });
    document.getElementById('annPt').addEventListener('click', function () { annTool = 'pointer'; annSyncBar(); annRefreshLayers(); });
    document.getElementById('annPen').addEventListener('click', function () { annTool = 'pen'; annSyncBar(); annRefreshLayers(); });
    document.getElementById('annHl').addEventListener('click', function () { annTool = 'hl'; annSyncBar(); annRefreshLayers(); });
    document.getElementById('annEr').addEventListener('click', function () { annTool = 'eraser'; annSyncBar(); annRefreshLayers(); });
    var annSwatches = document.querySelectorAll('#pvAnnBar .pv-swatch');
    for (var asn = 0; asn < annSwatches.length; asn++) {
      annSwatches[asn].addEventListener('click', function () {
        annColor = this.getAttribute('data-c');
        if (annTool === 'pointer') annTool = 'pen';
        annSyncBar();
        annRefreshLayers();
      });
    }
    var annSizes = document.querySelectorAll('#pvAnnBar .pv-sizebtn');
    for (var asz = 0; asz < annSizes.length; asz++) {
      annSizes[asz].addEventListener('click', function () {
        annSize = Number(this.getAttribute('data-s'));
        if (annTool === 'pointer') annTool = 'pen';
        annSyncBar();
        annRefreshLayers();
      });
    }
    document.getElementById('annUndo').addEventListener('click', annUndo);
    document.getElementById('annRedo').addEventListener('click', annRedoFn);
    document.getElementById('annClear').addEventListener('click', annClearPage);
    document.addEventListener('keydown', function (e) {
      if (!annOn) return;
      var ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); annUndo(); }
      else if (ctrl && ((e.shiftKey && e.key.toLowerCase() === 'z') || e.key.toLowerCase() === 'y')) { e.preventDefault(); annRedoFn(); }
    });

    // ---- lazy visibility ----
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var pageNo = Number(en.target.getAttribute('data-page'));
        requestRender(pageNo);
        for (var n = pageNo - 1; n <= pageNo + 1; n++) {
          if (n >= 1 && n <= wraps.length && !wraps[n - 1]._k) requestRender(n);
        }
      });
    }, { root: scrollBox, rootMargin: '900px 0px' });
    var thumbIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        renderThumb(Number(en.target.getAttribute('data-page')));
      });
    }, { root: document.getElementById('pvThumbs'), rootMargin: '600px 0px' });

    async function renderThumb(i) {
      var cell = document.querySelector('.pv-thumb[data-page="' + i + '"]');
      if (!cell || cell._done) return;
      cell._done = true;
      var page = await pdfDoc.getPage(i);
      var base = baseAt(i);
      if (!bases[i - 1]) {
        var bv = page.getViewport({ scale: 1 });
        base = { w: bv.width, h: bv.height };
        bases[i - 1] = base;
      }
      var scale = 132 / base.w;
      var viewport = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.className = 'pv-thumb-cv';
      // Same device-resolution rule as the main pages: rasterize through the
      // dpr transform so a thumbnail is sharp on scaled displays too.
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.ceil(viewport.width * dpr));
      canvas.height = Math.max(1, Math.ceil(viewport.height * dpr));
      canvas.style.height = viewport.height + 'px';
      await page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
      }).promise;
      cell.insertBefore(canvas, cell.firstChild);
    }

    // ---- page navigator + current-page tracking ----
    function goToPage(n) {
      n = Math.max(1, Math.min(wraps.length, Math.floor(n) || 1));
      var w = wraps[n - 1];
      if (w) scrollBox.scrollTop = w.offsetTop - 14;
      setPageInput(n);
    }
    function setPageInput(n) {
      var inp = document.getElementById('pvPageNum');
      if (document.activeElement !== inp) inp.value = String(n);
    }
    document.getElementById('pvPrev').addEventListener('click', function () { goToPage(curPage - 1); });
    document.getElementById('pvNext').addEventListener('click', function () { goToPage(curPage + 1); });
    document.getElementById('pvPageNum').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); goToPage(Number(this.value)); this.blur(); }
    });
    var trackTimer = null;
    scrollBox.addEventListener('scroll', function () {
      if (trackTimer) return;
      trackTimer = setTimeout(function () {
        trackTimer = null;
        var mid = scrollBox.scrollTop + scrollBox.clientHeight / 2;
        var found = curPage;
        for (var i = 0; i < wraps.length; i++) {
          if (wraps[i].offsetTop <= mid) found = i + 1; else break;
        }
        if (found !== curPage) {
          curPage = found;
          setPageInput(found);
          var cells = document.querySelectorAll('.pv-thumb');
          cells.forEach(function (c) { c.classList.toggle('cur', Number(c.getAttribute('data-page')) === found); });
          var cur = document.querySelector('.pv-thumb.cur');
          if (cur) cur.scrollIntoView({ block: 'nearest' });
        }
      }, 120);
    }, { passive: true });

    // ---- zoom ----
    // fromSettle: the bounded settle pass re-runs layout by itself — those
    // re-runs must NOT reset the retry budget, or the budget could never
    // stop anything. Every user-driven call (zoom, rotate, rail, resize)
    // arrives with no argument and resets the counter.
    function relayout(fromSettle) {
      if (!fromSettle) relayoutRetries = 0;
      lastSettleW = scrollBox.clientWidth;
      renderCount++;
      for (var i = 0; i < wraps.length; i++) {
        var base = baseAt(i + 1);
        var size = rotatedSize(base, scaleOf(base));
        var wrap = wraps[i];
        wrap.style.width = size.w + 'px';
        wrap.style.height = size.h + 'px';
        wrap._k = 0;
        wrap._annCv = null;
        if (wrap._tl) { try { wrap._tl.cancel(); } catch (e) { /* already dead */ } }
        wrap._tl = null; wrap._tlDiv = null;
        while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
        var ph = document.createElement('div');
        ph.className = 'pv-loading';
        wrap.appendChild(ph);
      }
      syncZoomLabel();
      requestRender(curPage);
      for (var j = Math.max(1, curPage - 1); j <= Math.min(wraps.length, curPage + 2); j++) requestRender(j);
    }
    function syncZoomLabel() {
      var pct = document.getElementById('pvZoomPct');
      if (scaleMode === 'auto' || scaleMode === 'fit') { pct.textContent = ''; }
      else { pct.textContent = Math.round(scaleMode * 100) + '%'; }
    }
    document.getElementById('pvZin').addEventListener('click', function () { stepZoom(1); });
    document.getElementById('pvZout').addEventListener('click', function () { stepZoom(-1); });
    function stepZoom(dir) {
      var steps = [0.25, 0.34, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
      var cur = (scaleMode === 'auto' || scaleMode === 'fit')
        ? (bases[0] ? scaleOf(bases[0]) / ACTUAL : 1)
        : scaleMode;
      var idx = 0;
      for (var i = 0; i < steps.length; i++) { if (steps[i] <= cur + 0.001) idx = i; }
      idx = Math.max(0, Math.min(steps.length - 1, idx + dir));
      scaleMode = steps[idx];
      document.getElementById('pvZoom').value = String(steps[idx]);
      relayout();
    }
    document.getElementById('pvZoom').addEventListener('change', function () {
      var v = this.value;
      scaleMode = (v === 'auto' || v === 'fit') ? v : Number(v);
      relayout();
    });
    document.getElementById('pvRot').addEventListener('click', function () {
      rotation = (rotation + 90) % 360;
      relayout();
    });
    var rzTimer = null;
    // The container can change WITHOUT the window resizing: the thumbnail
    // rail's animated width, the annotation bar opening, a split-screen drag,
    // the scrollbar the pages create. A ResizeObserver on the scroll box
    // re-settles on every one of those; a width gate plus a rate limiter keep
    // the observer itself from becoming the flap (a relayout that toggles the
    // scrollbar re-triggers the observer, so it is capped at three relayouts
    // per two seconds and refuses no-change events outright).
    var lastSettleW = -1;
    var roTimes = [];
    function scheduleSettle() {
      if (scaleMode !== 'auto' && scaleMode !== 'fit') return;
      if (annActive) return; // a stroke is mid-draw — never tear its ink layer out from under it
      var w = scrollBox.clientWidth;
      if (w === lastSettleW) return;
      var now = Date.now();
      roTimes = roTimes.filter(function (t) { return now - t < 2000; });
      if (roTimes.length >= 3) return;
      roTimes.push(now);
      if (rzTimer) clearTimeout(rzTimer);
      rzTimer = setTimeout(function () { rzTimer = null; relayout(); }, 160);
    }
    if (typeof ResizeObserver === 'function') {
      try { new ResizeObserver(scheduleSettle).observe(scrollBox); } catch (e) { /* older runtimes */ }
    }
    window.addEventListener('resize', scheduleSettle);

    // ---- thumbnails rail ----
    document.getElementById('pvRail').addEventListener('click', function () {
      var rail = document.getElementById('pvThumbs');
      rail.classList.toggle('hide');
      this.classList.toggle('on', !rail.classList.contains('hide'));
      if (scaleMode === 'auto' || scaleMode === 'fit') setTimeout(relayout, 170);
    });
    document.getElementById('pvThumbs').addEventListener('click', function (e) {
      var cell = e.target.closest('.pv-thumb');
      if (cell) goToPage(Number(cell.getAttribute('data-page')));
    });

    // ---- download: the SAME will-download path as any other file ----
    document.getElementById('pvDl').addEventListener('click', function () {
      if (API && API.pdfDownload && src) API.pdfDownload(src);
    });
    // The error cover's "Save a copy": the same pipeline as the toolbar
    // Download (the tab's downloadURL → the will-download queue). Frame-
    // hosted pages have no bridge and hide the button the same way the
    // toolbar one hides itself.
    var pvErrSave = document.getElementById('pvErrSave');
    if (pvErrSave) {
      if (API && API.pdfDownload && src) {
        pvErrSave.hidden = false;
        pvErrSave.addEventListener('click', function () { API.pdfDownload(src); });
      }
    }
    // Frame-hosted pages have no bridge (preloads never run in sub-frames):
    // the Download button hands the document to the tab's downloadURL, which
    // only exists through the bridge, and the theme pref lives in settings
    // storage the same way — hide both instead of leaving dead buttons.
    if (!API || !API.pdfDownload) document.getElementById('pvDl').style.display = 'none';
    if (!API || !API.setSettings) document.getElementById('pvTheme').style.display = 'none';

    // The document's bytes, two transports. A top-level reader tab has the
    // preload bridge (internalAPI) and uses it. A reader page hosted inside
    // a swapped <iframe> has none — so it falls back to the scheme's own
    // byte route (daybreak://pdfsrc), which carries the session's cookie jar
    // on the protocol-handler side. Both return { ok, bytes } or throw an
    // honest message for the error cover.
    async function fetchDoc() {
      if (API && API.pdfFetchSource) return API.pdfFetchSource(src);
      var r = await fetch('daybreak://pdfsrc?src=' + encodeURIComponent(src));
      if (!r.ok) {
        var msg = '';
        try { msg = (JSON.parse(await r.text()) || {}).error || ''; } catch (e) { msg = ''; }
        throw new Error(msg || 'HTTP ' + r.status);
      }
      return { ok: true, bytes: await r.arrayBuffer() };
    }
    async function start() {
      if (!src) { showError('No document was given to this viewer.'); return; }
      showCover('load');
      var res;
      try {
        res = await fetchDoc();
      } catch (e) { showError((e && e.message) || 'The document could not be downloaded.'); return; }
      if (!res || !res.ok) { showError((res && res.error) || 'The document could not be downloaded.'); return; }
      var task;
      try {
        // CMaps + standard fonts come straight from the engine bundle in
        // memory (DaybreakBinaryDataFactory) instead of per-file vendor
        // fetches: the worker asks over pdf.js's FetchBinaryData channel
        // and gets raw bytes from the base64 payloads — same tables, no URLs.
        task = pdfjsLib.getDocument({
          data: res.bytes,
          useWorkerFetch: false,
          cMapPacked: true,
          BinaryDataFactory: ENGINE.BinaryDataFactory
        });
      } catch (e) { showError('This file is not a valid PDF document.'); return; }
      var lastProgressAt = Date.now();
      task.onProgress = function (p) {
        if (p && p.total) {
          lastProgressAt = Date.now();
          document.getElementById('pvLoadPct').textContent = 'Loading — ' + Math.round((p.loaded / p.total) * 100) + '%';
        }
      };
      // The watchdog. A module Worker that dies mid-handshake leaves the
      // document promise pending FOREVER — the exact mechanism behind the
      // eternal "Loading — 100%" cover. 45 seconds without a settled promise
      // AND without a fresh progress event turns the cover into an honest
      // error instead: Reload re-runs the whole boot (the engine ladder then
      // picks its next transport), Save a copy pushes the document through
      // the tab's normal download pipeline.
      watchdogTimer = setInterval(function () {
        if (docSettled) { stopWatchdog(); return; }
        if (Date.now() - lastProgressAt < 45000) return;
        stopWatchdog();
        try { task.destroy(); } catch (e) { /* already gone */ }
        showError('The document engine did not respond in time. Use Reload to try again' + (API && API.pdfDownload ? ', or Save a copy to keep the file.' : '.'));
      }, 1000);
      try {
        pdfDoc = await task.promise;
      } catch (e) {
        showError('This file is not a valid PDF document, or it is password-protected.');
        return;
      }
      stopWatchdog();
      document.getElementById('pvPageCount').textContent = 'of ' + pdfDoc.numPages;
      // Build the page list. Base sizes arrive from each page's viewport —
      // the first three eagerly (they shape the layout), the rest as their
      // wrappers near the viewport.
      pagesBox.textContent = '';
      wraps = [];
      bases = [];
      for (var i = 1; i <= pdfDoc.numPages; i++) {
        var wrap = document.createElement('div');
        wrap.className = 'pv-page';
        wrap.setAttribute('data-page', i);
        var base0 = bases[0];
        if (base0) { wrap.style.width = Math.floor(base0.w) + 'px'; wrap.style.height = Math.floor(base0.h) + 'px'; }
        var ph = document.createElement('div');
        ph.className = 'pv-loading';
        wrap.appendChild(ph);
        pagesBox.appendChild(wrap);
        wraps.push(wrap);
        var th = document.createElement('div');
        th.className = 'pv-thumb';
        th.setAttribute('data-page', i);
        var lbl = document.createElement('div');
        lbl.className = 'pv-thumb-label';
        lbl.textContent = i;
        th.appendChild(lbl);
        document.getElementById('pvThumbs').appendChild(th);
      }
      // Base sizes for pages 1-3 arrive eagerly (they shape the first
      // layout). The placeholder fill below MUST run to pdfDoc.numPages —
      // the layout loops (relayout, thumbnails, page renders) walk EVERY
      // page, and a base hole at page 4+ made relayout read .w off an
      // undefined entry: "The document could not be prepared: Cannot read
      // properties of undefined (reading 'w')" on every document longer
      // than three pages, local and remote alike.
      var seeds = [1, 2, 3];
      for (var s = 0; s < seeds.length; s++) {
        if (seeds[s] > pdfDoc.numPages) continue;
        try {
          var page = await pdfDoc.getPage(seeds[s]);
          var vp = page.getViewport({ scale: 1 });
          bases[seeds[s] - 1] = { w: vp.width, h: vp.height };
        } catch (e) { bases[seeds[s] - 1] = { w: 612, h: 792 }; }
      }
      var fill = bases[0] || { w: 612, h: 792 };
      for (var i2 = 0; i2 < pdfDoc.numPages; i2++) {
        if (!bases[i2]) bases[i2] = { w: fill.w, h: fill.h };
      }
      relayout();
      wraps.forEach(function (w) { io.observe(w); });
      document.querySelectorAll('.pv-thumb').forEach(function (c) { thumbIo.observe(c); });
      showCover('none');
    }
    showCover('load');
    var ENGINE = window.DaybreakPdfEngine;
    // ---- boot ladder ----
    // Rung 1: the API module through its SAME-ORIGIN route
    // (daybreak://vendor/pdf-engine.js?part=lib — main.js serves the bundle's
    // own payload for it). An origin-clean module import avoids the blob:
    // quirks sandboxed custom-scheme pages show on some platforms — the most
    // platform-fragile step of the whole reader.
    // Rung 2: the worker — same-origin module URL first (only when the
    // same-origin import actually worked, which proves the route serves),
    // the bundle's in-memory blob second, pdf.js's own fake-worker path
    // behind that.
    // Rung 3: the watchdog in start() — if the document promise never
    // settles (a worker that died mid-handshake), the cover turns into an
    // honest error instead of an eternal "Loading — 100%".
    var sameOriginEngine = false;
    function loadLib() {
      if (!ENGINE) return Promise.reject(new Error('engine bundle missing'));
      try {
        return import('daybreak://vendor/pdf-engine.js?part=lib').then(function (lib) {
          sameOriginEngine = true;
          return lib;
        }, function () { return ENGINE.load(); });
      } catch (e) { return ENGINE.load(); }
    }
    function attachWorker(lib) {
      var w = null;
      if (sameOriginEngine) {
        try { w = new Worker('daybreak://vendor/pdf-engine.js?part=worker', { type: 'module' }); }
        catch (e1) { w = null; }
      }
      if (!w) { try { w = ENGINE.createWorker(); } catch (e2) { w = null; } }
      if (w) {
        lib.GlobalWorkerOptions.workerPort = w;
      } else {
        try { lib.GlobalWorkerOptions.workerSrc = ENGINE.workerUrl(); } catch (e3) { /* fake worker */ }
      }
    }
    loadLib().then(function (lib) {
      pdfjsLib = lib;
      attachWorker(lib);
      return start();
    }).catch(function (e) {
      showError(pdfjsLib
        ? 'The document could not be prepared: ' + ((e && e.message) || 'unknown error')
        : 'The PDF engine failed to load.');
    });
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>PDF viewer</title>
<style>${css}</style>
</head>
<body>
<div id="pvRoot">
  <!-- the ONE-file engine: API module + worker + cmaps + fonts, see main.js VENDOR_DIST -->
  <script src="daybreak://vendor/pdf-engine.js"></script>
  <div id="pvToolbar">
    <button class="pv-btn" id="pvRail" title="Thumbnails" aria-label="Toggle the thumbnail rail">${I.rail}</button>
    <div id="pvTitle">
      <span id="pvName"></span>
      <span id="pvHost"></span>
    </div>
    <div class="pv-spring"></div>
    <div id="pvPageBox">
      <button class="pv-btn" id="pvPrev" title="Previous page" aria-label="Previous page">${I.up}</button>
      <input id="pvPageNum" type="text" inputmode="numeric" value="1" aria-label="Page number">
      <span id="pvPageCount">of —</span>
      <button class="pv-btn" id="pvNext" title="Next page" aria-label="Next page">${I.down}</button>
    </div>
    <div class="pv-sep"></div>
    <button class="pv-btn" id="pvZout" title="Zoom out" aria-label="Zoom out">${I.zout}</button>
    <select id="pvZoom" aria-label="Zoom">
      <option value="auto" selected>Automatic</option>
      <option value="fit">Page fit</option>
      <option value="1">Actual size</option>
      <option value="0.5">50%</option>
      <option value="0.75">75%</option>
      <option value="1.25">125%</option>
      <option value="1.5">150%</option>
      <option value="2">200%</option>
      <option value="3">300%</option>
      <option value="4">400%</option>
    </select>
    <button class="pv-btn" id="pvZin" title="Zoom in" aria-label="Zoom in">${I.zin}</button>
    <span id="pvZoomPct"></span>
    <div class="pv-sep"></div>
    <button class="pv-btn" id="pvRot" title="Rotate clockwise" aria-label="Rotate clockwise">${I.rot}</button>
    <button class="pv-btn" id="pvAnn" title="Annotate — pen, highlighter, eraser" aria-label="Annotate">${I.pen}</button>
    <button class="pv-btn" id="pvTheme" title="Switch to dark" aria-label="Switch viewer theme">
      <span id="pvThemeSun" style="display:block">${I.sun}</span>
      <span id="pvThemeMoon" style="display:none">${I.moon}</span>
    </button>
    <button class="pv-btn" id="pvDl" title="Download" aria-label="Download">${I.dl}</button>
  </div>
  <div id="pvAnnBar">
    <button class="pv-btn" id="annPt" title="Select / scroll">${I.pointer}</button>
    <button class="pv-btn" id="annPen" title="Pen">${I.pen}</button>
    <button class="pv-btn" id="annHl" title="Highlighter">${I.hl}</button>
    <button class="pv-btn" id="annEr" title="Eraser">${I.eraser}</button>
    <div class="pv-sep"></div>
    <button class="pv-swatch on" data-c="#d93025" style="background:#d93025" title="Red"></button>
    <button class="pv-swatch" data-c="#e8710a" style="background:#e8710a" title="Orange"></button>
    <button class="pv-swatch" data-c="#f9ab00" style="background:#f9ab00" title="Yellow"></button>
    <button class="pv-swatch" data-c="#188038" style="background:#188038" title="Green"></button>
    <button class="pv-swatch" data-c="#1a73e8" style="background:#1a73e8" title="Blue"></button>
    <button class="pv-swatch" data-c="#9334e6" style="background:#9334e6" title="Purple"></button>
    <button class="pv-swatch" data-c="#202124" style="background:#202124" title="Black"></button>
    <button class="pv-swatch" data-c="#ffffff" style="background:#ffffff" title="White"></button>
    <div class="pv-sep"></div>
    <button class="pv-sizebtn" data-s="2" title="Thin"><i style="width:4px;height:4px"></i></button>
    <button class="pv-sizebtn on" data-s="4" title="Medium"><i style="width:7px;height:7px"></i></button>
    <button class="pv-sizebtn" data-s="9" title="Thick"><i style="width:11px;height:11px"></i></button>
    <div class="pv-sep"></div>
    <button class="pv-btn" id="annUndo" title="Undo (Ctrl+Z)">${I.undo}</button>
    <button class="pv-btn" id="annRedo" title="Redo (Ctrl+Shift+Z)">${I.redo}</button>
    <button class="pv-btn" id="annClear" title="Clear this page">${I.clear}</button>
    <div class="pv-spring"></div>
    <span id="annHint">The ink rides zoom and rotation with the page. Ctrl+Z undoes.</span>
  </div>
  <div id="pvMain" style="position:relative">
    <aside id="pvThumbs" class="hide" aria-label="Page thumbnails"></aside>
    <div id="pvScroll"><div id="pvPages"></div></div>
    <div class="pv-cover" id="pvLoad">
      <div id="pvSpinner"></div>
      <div id="pvLoadPct">Loading&hellip;</div>
    </div>
    <div class="pv-cover" id="pvError" hidden>
      ${I.warn}
      <div class="pv-cover-title">The document could not be opened</div>
      <div class="pv-cover-sub" id="pvErrorSub"></div>
      <div class="pv-cover-actions">
        <button class="pv-cover-btn" onclick="location.reload()">Reload</button>
        <button class="pv-cover-btn ghost" id="pvErrSave" hidden>Save a copy</button>
      </div>
    </div>
  </div>
</div>
<script type="module">
${script}
</script>
</body>
</html>`;
}

// ---------------- view-source (daybreak://view-source, 1.6.0) ----------------
//
// The page-source view, rebuilt to the real mainstream view-source look and
// feel: a FULL-WINDOW monospace source dump (no panel chrome, no sidebar —
// the old one rendered inside the shared panel shell, which left it a narrow
// card next to a nav rail), a line-number gutter down the whole document,
// Chromium's exact syntax-highlight colors (tag purple, attribute name
// brown, attribute value blue, comments green, doctype gray), links on
// href/src attribute values that open in a new tab, and the same line-wrap
// checkbox bar. The DOM mirrors the mainstream structure 1:1 —
// .line-gutter-backdrop, the .line-wrap-control form, .source-container and
// a table of .line-number/.line-content rows — including its stylesheet
// values, so the result reads exactly like the real thing in both themes.
//
// The highlighting itself is a small HTML tokenizer that mirrors the
// mainstream view-source parser's token classes: DOCTYPE → .html-doctype,
// comments → .html-comment, tags → .html-tag with .html-attribute-name /
// .html-attribute-value nested spans, href/src values → real anchors, and
// plain text unstyled. A tag spanning several lines re-opens its highlight
// on every continuation row, exactly like the native parser.

// Escape for interpolation into the generated HTML.
function vsEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tokenize one HTML source string into a flat segment list:
//   { text, cls }  — cls '' means unstyled, else one of the html-* classes.
// Segments carry the EXACT raw source characters (view-source never
// re-serializes — it shows what was sent), in document order.
function viewSourceSegments(html) {
  const segs = [];
  const push = (text, cls) => { if (text) segs.push({ text, cls: cls || '' }); };
  const n = html.length;
  let i = 0;
  const isNameStart = (c) => /[a-zA-Z]/.test(c);

  // Emit one tag token (the text between '<' and its '>'), with attribute
  // sub-highlighting. Everything plain inside the tag is purple (.html-tag);
  // attribute names are brown, values blue, href/src values become anchors.
  const emitTag = (start, end) => {
    const raw = html.slice(start, end);
    push('<', 'html-tag');
    let p = start + 1;
    const closing = html[p] === '/';
    if (closing) { push('/', 'html-tag'); p++; }
    let m = /^[a-zA-Z][^\s/>]*/.exec(html.slice(p, end));
    if (!m) { // malformed — the whole thing stays one purple span
      push(html.slice(p, end), 'html-tag');
      return;
    }
    push(m[0], 'html-tag');
    p += m[0].length;
    const tagLower = m[0].toLowerCase();
    while (p < end) {
      // whitespace and stray '/' between attributes stay purple
      const ws = /^[\s/]+/.exec(html.slice(p, end));
      if (ws) { push(ws[0], 'html-tag'); p += ws[0].length; continue; }
      if (p >= end) break;
      // attribute name
      let am = /^[^\s=/>]+/.exec(html.slice(p, end));
      if (!am) { push(html[p], 'html-tag'); p++; continue; }
      const name = am[0];
      push(name, 'html-attribute-name');
      p += name.length;
      let eq = /^[\s]*=[\s]*/.exec(html.slice(p, end));
      if (!eq) continue; // valueless attribute
      push(eq[0], 'html-tag');
      p += eq[0].length;
      if (p >= end || html[p] === '>') continue;
      let vStart = p;
      let vEnd = -1;
      let quote = '';
      if (html[p] === '"' || html[p] === "'") {
        quote = html[p];
        vStart = p;
        p++;
        while (p < end) {
          if (html[p] === quote) { vEnd = p + 1; break; }
          p++;
        }
        if (vEnd === -1) vEnd = end;
      } else {
        const vm = /^[^\s>]*/.exec(html.slice(p, end));
        vEnd = p + vm[0].length;
      }
      const vRaw = html.slice(vStart, vEnd);
      const nameLower = name.toLowerCase();
      const isLink = (nameLower === 'href' || nameLower === 'src');
      if (isLink) {
        // The anchor shows the raw range (quotes included, like the real
        // view source); its target is the value with quotes stripped, and
        // a javascript: target is disarmed exactly the same way.
        let href = quote ? vRaw.slice(1, -1) : vRaw;
        if (/^\s*javascript:/i.test(href)) href = 'about:blank';
        segs.push({
          text: vRaw,
          anchor: true,
          href,
          linkClass: (tagLower === 'a' && nameLower === 'href') ? 'html-external-link' : 'html-resource-link'
        });
      } else {
        push(vRaw, 'html-attribute-value');
      }
      p = vEnd;
    }
    void closing;
  };

  while (i < n) {
    const c = html[i];
    if (c !== '<') {
      const lt = html.indexOf('<', i);
      const stop = lt === -1 ? n : lt;
      push(html.slice(i, stop), '');
      i = stop;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const close = html.indexOf('-->', i + 4);
      const end = close === -1 ? n : close + 3;
      push(html.slice(i, end), 'html-comment');
      i = end;
      continue;
    }
    if (/^<!doctype/i.test(html.slice(i, i + 9))) {
      const close = html.indexOf('>', i);
      const end = close === -1 ? n : close + 1;
      push(html.slice(i, end), 'html-doctype');
      i = end;
      continue;
    }
    if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      // A bogus comment ("<!…>") or a processing instruction ("<?…>") —
      // both end at the first '>'.
      const close = html.indexOf('>', i);
      const end = close === -1 ? n : close + 1;
      push(html.slice(i, end), html.startsWith('<?', i) ? 'html-processing-instruction' : 'html-comment');
      i = end;
      continue;
    }
    if (isNameStart(html[i + 1]) || (html[i + 1] === '/' && isNameStart(html[i + 2]))) {
      // Find the tag's real '>' — quotes guard it: a '>' inside a quoted
      // attribute value does not close the tag.
      let p = i + 1;
      let end = -1;
      let quote = '';
      while (p < n) {
        const ch = html[p];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          end = p;
          break;
        }
        p++;
      }
      if (end === -1) {
        push(html.slice(i), 'html-tag');
        i = n;
        break;
      }
      emitTag(i, end + 1);
      i = end + 1;
      continue;
    }
    // A lone '<' that starts nothing ("a < b") — plain text.
    push('<', '');
    i++;
  }
  return segs;
}

// Split the flat segment list into per-line rows, preserving exact source
// line breaks. A row is a list of { text, cls } again — or the empty array
// for a blank line.
function viewSourceRows(segs) {
  const rows = [[]];
  for (const seg of segs) {
    const parts = String(seg.text).split(/\r\n|\r|\n/);
    for (let j = 0; j < parts.length; j++) {
      if (j > 0) rows.push([]);
      if (parts[j] !== '') {
        rows[rows.length - 1].push({ text: parts[j], cls: seg.cls || '', anchor: seg.anchor, href: seg.href, linkClass: seg.linkClass });
      }
    }
  }
  return rows;
}

function viewSourcePage(url, html) {
  const has = typeof html === 'string' && html.length > 0;
  let rows = [];
  if (has) rows = viewSourceRows(viewSourceSegments(html));
  // One row per source line — the full mainstream structure: value-carrying
  // .line-number cells + .line-content cells, links on href/src values.
  const rowsHtml = rows.map((row, idx) => {
    let content = '';
    if (!row.length) content = '<br>';
    else {
      content = row.map((seg) => {
        const t = vsEscape(seg.text);
        if (seg.anchor) {
          return '<a class="html-attribute-value ' + seg.linkClass + '" target="_blank" rel="noreferrer noopener" href="' + vsEscape(seg.href) + '">' + t + '</a>';
        }
        return seg.cls ? '<span class="' + seg.cls + '">' + t + '</span>' : t;
      }).join('');
    }
    return '<tr><td class="line-number" value="' + (idx + 1) + '"></td><td class="line-content">' + content + '</td></tr>';
  }).join('');

  // Not-captured cases get the mainstream end-of-file styling (red, bold).
  // main.js hands '' over both when a page refused script execution and when
  // the source was above the in-memory cap (VIEW_SOURCE_MAX_CHARS), so one
  // combined message covers both.
  const notice = has ? '' :
    '<tr><td class="line-number" value="1"></td><td class="line-content"><span class="html-end-of-file">' +
    'The source of this page is not available &mdash; the page may have refused access, or its source is too large to capture.' +
    '</span></td></tr>';

  // Chromium's view-source stylesheet, verbatim values — including the
  // light-dark() pairs. color-scheme comes from the app theme (body.dark
  // below), so the page follows Daybreak's light/dark like every other
  // internal page instead of the OS.
  const css = `
    body { margin: 0; background: light-dark(#ffffff, #202124); color: light-dark(#000000, #e8eaed); color-scheme: light; }
    body.dark { color-scheme: dark; }
    .source-container { display: contents; }
    table {
      width: max-content; min-width: 100vw; border-spacing: 0;
      white-space: pre; margin: 0; font-size: initial; font-family: monospace; tab-size: 4;
    }
    .line-wrap { width: 100%; white-space: pre-wrap; word-break: normal; overflow-wrap: anywhere; }
    .line-wrap-control {
      width: 100%; font-size: initial; font-family: monospace; user-select: none;
      background-color: light-dark(rgb(240, 240, 240), rgb(60, 60, 60));
      border-bottom: 1px solid rgb(187, 187, 187);
      display: flex; justify-content: flex-start; align-items: center;
      padding: 6px 10px; position: sticky; top: 0; z-index: 2;
    }
    td { padding: 0; vertical-align: baseline; }
    .line-gutter-backdrop, .line-number {
      box-sizing: border-box; padding: 0 4px; width: 31px;
      background-color: light-dark(rgb(240, 240, 240), rgb(60, 60, 60));
      border-right: 1px solid rgb(187, 187, 187); user-select: none;
    }
    .line-gutter-backdrop { position: absolute; z-index: -1; left: 0; top: 0; height: 100%; }
    .line-number {
      text-align: right; color: light-dark(rgb(148, 132, 132), rgb(128, 128, 128));
      word-break: normal; white-space: nowrap; font-size: 9px; font-family: Helvetica; user-select: none;
    }
    .line-number::before { content: attr(value); }
    .line-content { padding: 0 5px; min-width: 0; }
    .html-tag { color: light-dark(rgb(136, 18, 128), rgb(93, 176, 215)); }
    .html-attribute-name { color: light-dark(rgb(153, 69, 0), rgb(155, 187, 220)); }
    .html-attribute-value { color: light-dark(rgb(26, 26, 166), rgb(242, 151, 102)); }
    .html-external-link, .html-resource-link { color: light-dark(#0000ee, rgb(159, 180, 214)); }
    .html-external-link { text-decoration: none; }
    .html-external-link:hover { text-decoration: underline; }
    .html-comment { color: rgb(35, 110, 37); }
    .html-processing-instruction { color: light-dark(rgb(0, 96, 96), rgb(100, 200, 200)); }
    .html-doctype { color: rgb(192, 192, 192); }
    .html-end-of-file { color: rgb(255, 0, 0); font-weight: bold; }
  `;
  const script = `
    // Line wrap: the same checkbox the real view source has. The choice
    // persists in this page's own localStorage.
    var table = document.getElementById('vsTable');
    var box = document.getElementById('vsWrap');
    try {
      if (localStorage.getItem('vsLineWrap') === '1') { table.classList.add('line-wrap'); box.checked = true; }
    } catch (e) { /* storage unavailable — default off */ }
    box.addEventListener('change', function () {
      table.classList.toggle('line-wrap', box.checked);
      try { localStorage.setItem('vsLineWrap', box.checked ? '1' : '0'); } catch (e) { /* cosmetic */ }
    });
    // Theme from the app (normal windows follow the global setting, private
    // windows go dark unless toggled) — same rule as every internal page.
    (function () {
      if (!window.internalAPI || !window.internalAPI.getSettings) return;
      function apply(s) {
        var envP = window.internalAPI.getEnv ? window.internalAPI.getEnv().catch(function () { return null; }) : Promise.resolve(null);
        envP.then(function (env) {
          var dark = (env && env.priv) ? !env.privLight : !!(s && s.theme === 'dark');
          document.body.classList.toggle('dark', dark);
        }).catch(function () {});
      }
      window.internalAPI.getSettings().then(apply).catch(function () {});
      if (window.internalAPI.onStoreChanged) window.internalAPI.onStoreChanged(function (kind) {
        if (kind === 'settings') window.internalAPI.getSettings().then(apply).catch(function () {});
      });
    })();
  `;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>view-source:${vsEscape(url || '')}</title>
<style>${css}</style>
</head>
<body>
<div class="line-gutter-backdrop"></div>
<form><label class="line-wrap-control"><input type="checkbox" id="vsWrap" aria-label="Line wrap"> Line wrap</label></form>
<div class="source-container">
  <table id="vsTable">
    <tbody>
${rowsHtml}${notice}
    </tbody>
  </table>
</div>
<script>${SCRIPT_COMMON}
${script}</script>
</body>
</html>`;
}

// Chromium network error code → stable name, shown as the code line on the
// page ("net::ERR_NAME_NOT_RESOLVED"). Electron's errorDescription string
// varies between versions and situations; the numeric code is the reliable
// part, so the page content is driven by the code and the name is looked up
// here purely for display. Unknown codes degrade to a generic page that
// still shows the raw number.
const NET_ERROR_NAMES = {
  '-2': 'ERR_FAILED',
  '-6': 'ERR_FILE_NOT_FOUND',
  '-7': 'ERR_CONNECTION_TIMED_OUT',
  '-20': 'ERR_BLOCKED_BY_CLIENT',
  '-21': 'ERR_BLOCKED_BY_ADMINISTRATOR',
  '-100': 'ERR_CONNECTION_CLOSED',
  '-101': 'ERR_CONNECTION_RESET',
  '-102': 'ERR_CONNECTION_REFUSED',
  '-103': 'ERR_CONNECTION_ABORTED',
  '-104': 'ERR_EMPTY_RESPONSE',
  '-105': 'ERR_NAME_NOT_RESOLVED',
  '-106': 'ERR_INTERNET_DISCONNECTED',
  '-109': 'ERR_ADDRESS_UNREACHABLE',
  '-110': 'ERR_ACCESS_DENIED',
  '-118': 'ERR_CONNECTION_TIMED_OUT',
  '-130': 'ERR_PROXY_CONNECTION_FAILED',
  '-200': 'ERR_CERT_COMMON_NAME_INVALID',
  '-201': 'ERR_CERT_DATE_INVALID',
  '-202': 'ERR_CERT_AUTHORITY_INVALID',
  '-203': 'ERR_CERT_CONTAINS_ERRORS',
  '-204': 'ERR_CERT_NO_RESPONSES',
  '-205': 'ERR_CERT_UNABLE_TO_CHECK_REVOCATION',
  '-206': 'ERR_CERT_REVOKED',
  '-207': 'ERR_CERT_INVALID',
  '-208': 'ERR_CERT_WEAK_SIGNATURE_ALGORITHM',
  '-209': 'ERR_CERT_WEAK_KEY',
  '-210': 'ERR_CERT_NAME_CONSTRAINT_VIOLATION',
  '-211': 'ERR_CERT_VALIDITY_TOO_LONG',
  '-216': 'ERR_BAD_SSL_CLIENT_AUTH_CERT',
  '-310': 'ERR_TOO_MANY_REDIRECTS',
  '-325': 'ERR_SSL_PROTOCOL_ERROR',
  '-501': 'ERR_INSECURE_RESPONSE'
};
// Codes that mean "the certificate failed verification". These get the
// "Your connection is not private" treatment with a Details/proceed section.
// ERR_SSL_PROTOCOL_ERROR (-325) is NOT here: there is no certificate to
// make an exception for, so that page offers no bypass at all.
const CERT_ERROR_CODES = new Set([
  '-200', '-201', '-202', '-203', '-204', '-205', '-206', '-207', '-208',
  '-209', '-210', '-211', '-216', '-501'
]);

function errorIcon(kind) {
  const svg = (inner) =>
    '<svg style="width:64px;height:64px;color:var(--text-dim);opacity:.75" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  if (kind === 'cert') {
    return svg('<rect x="12" y="28" width="40" height="26" rx="6"/><path d="M22 28v-9a10 10 0 0 1 19.6-3"/><line x1="32" y1="37" x2="32" y2="44"/><circle cx="32" cy="48.6" r="1" fill="currentColor" stroke="none"/>');
  }
  if (kind === 'offline') {
    return svg('<path d="M20 44h25a10 10 0 0 0 3.4-19.4A14 14 0 0 0 21.5 21 11 11 0 0 0 20 44z"/><line x1="12" y1="54" x2="52" y2="10"/>');
  }
  if (kind === 'blocked') {
    return svg('<path d="M32 7l19 6.5V28c0 12.5-8 22-19 27-11-5-19-14.5-19-27V13.5z"/><line x1="25" y1="26" x2="39" y2="40"/><line x1="39" y1="26" x2="25" y2="40"/>');
  }
  if (kind === 'crash') {
    return svg('<circle cx="32" cy="32" r="23"/><circle cx="25" cy="27" r="1.6" fill="currentColor" stroke="none"/><circle cx="39" cy="27" r="1.6" fill="currentColor" stroke="none"/><path d="M24.5 41a10 10 0 0 1 15 0"/>');
  }
  return svg('<rect x="8" y="12" width="48" height="40" rx="6"/><line x1="8" y1="22" x2="56" y2="22"/><line x1="25" y1="32" x2="39" y2="46"/>');
}

// The full failure page. Everything page-controlled (the URL,
// the host) goes through escapeHtml; the headings/descriptions are static
// strings chosen by error code here in the main process, so no page data is
// ever interpolated unescaped.
function errorPage(params) {
  const url = String((params && params.url) || '');
  const type = String((params && params.type) || 'net');
  const reason = String((params && params.reason) || '');
  // The last URL that actually COMMITTED before the failure (main.js tracks
  // this per tab). "Go back" replaces onto it directly — see the script
  // comment below for why plain history.back() is the wrong tool here.
  const back = String((params && params.back) || '');
  const rawCode = params && params.code != null && !isNaN(Number(params.code)) ? String(Number(params.code)) : '';

  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./, '') || url; } catch (e) { /* keep raw url */ }

  const isCrash = type === 'crash';
  const isCert = CERT_ERROR_CODES.has(rawCode);
  const isTlsProto = rawCode === '-325';

  const H = '<strong style="color:var(--text)">' + escapeHtml(host) + '</strong>';
  const hostText = escapeHtml(host);

  let kind = 'net';
  let heading;
  let desc;
  if (isCrash) {
    kind = 'crash';
    heading = 'Aw, Snap!';
    desc = 'Something went wrong while displaying this page. ' +
      (reason === 'oom' ? 'The page ran out of memory.'
        : reason === 'killed' ? 'The page was terminated by the system.'
        : 'The page\'s renderer process crashed unexpectedly.');
  } else if (isCert) {
    kind = 'cert';
    heading = 'Your connection is not private';
    desc = 'Attackers might be trying to steal your information from ' + H + ' (for example, passwords, messages, or credit cards). You should not proceed, especially if this warning looks unusual.';
  } else if (isTlsProto) {
    kind = 'cert';
    heading = "This site can't provide a secure connection";
    desc = H + ' uses an unsupported protocol or an invalid TLS configuration, so a secure channel could not be established.';
  } else {
    switch (rawCode) {
      case '-105': heading = "This site can't be reached"; desc = H + '\'s server IP address could not be found. Check that the address is spelled correctly, or try searching for it.'; break;
      case '-7': case '-118': heading = "This site can't be reached"; desc = H + ' took too long to respond.'; break;
      case '-102': heading = "This site can't be reached"; desc = H + ' refused to connect.'; break;
      case '-100': heading = "This site can't be reached"; desc = H + ' unexpectedly closed the connection.'; break;
      case '-101': heading = "This site can't be reached"; desc = 'The connection was reset while loading ' + H + '.'; break;
      case '-103': heading = "This site can't be reached"; desc = 'The connection to ' + H + ' was aborted.'; break;
      case '-104': heading = "This page didn't send any data"; desc = H + ' accepted the connection but sent an empty response.'; break;
      case '-310': heading = "This page isn't working"; desc = H + ' redirected you too many times.'; break;
      case '-109': heading = "This site can't be reached"; desc = 'The server address of ' + H + ' is unreachable.'; break;
      case '-110': case '-6': heading = "This site can't be reached"; desc = 'The file or directory could not be found, or access to it was denied.'; break;
      case '-130': heading = 'There is a problem with your proxy'; desc = 'Daybreak could not connect to the configured proxy server. Check your proxy settings, then try reloading.'; break;
      case '-106': kind = 'offline'; heading = 'No internet connection'; desc = 'Daybreak cannot reach any network right now. Check your network cables, modem and router, or reconnect to Wi-Fi.'; break;
      case '-20': kind = 'blocked'; heading = 'This page has been blocked'; desc = H + ' is on Daybreak\'s ad and tracker block list, so the request never left the browser. If this is wrong, the ad blocker can be turned off in Settings.'; break;
      case '-21': kind = 'blocked'; heading = 'This page has been blocked'; desc = 'Access to ' + H + ' was denied by your administrator.'; break;
      default: heading = "This site can't be reached"; desc = H + ' could not be loaded. The error code below may help identify the problem.';
    }
  }

  let codeLabel = '';
  if (isCrash) codeLabel = reason ? 'reason: ' + escapeHtml(reason) : '';
  else if (rawCode && NET_ERROR_NAMES[rawCode]) codeLabel = 'net::' + NET_ERROR_NAMES[rawCode];
  else if (rawCode) codeLabel = 'net::ERR_UNKNOWN (' + rawCode + ')';

  // Per-kind "what you can try" — concrete actions, not filler. The offline
  // page additionally watches the browser's own online event and flips the
  // primary button into a pulsing "Reload now" the moment the network is
  // back, so recovery is one click instead of a manual retry hunt.
  const TRY = {
    net: [
      'Check your internet connection and router',
      'Check the address for typos — ' + hostText,
      'Reload in a moment; the failure is often temporary'
    ],
    offline: [
      'Check that Wi-Fi or ethernet is connected',
      'If you use a VPN or proxy, check that it is running',
      'The page loads by itself once the network is back'
    ],
    cert: [
      'Do not enter passwords or payment details on this page',
      'Proceed only if you understand why the certificate failed'
    ],
    blocked: [
      'Review the block lists in Settings → Ad blocker',
      'If the site is blocked by policy, contact the administrator'
    ],
    crash: [
      'Reload the page — a fresh renderer usually fixes it',
      'If it keeps crashing, close other tabs and try again'
    ]
  };
  const tryHtml = (TRY[kind] || TRY.net).map(function (t) {
    return '<li class="er-try-item"><span class="er-try-dot"></span>' + t + '</li>';
  }).join('');

  const secondaryBtn = 'display:inline-flex;align-items:center;height:34px;padding:0 18px;border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--text);font-size:13px;font-weight:500;cursor:pointer';

  // "Go back" only renders when there is a real page to go back TO (it is
  // hidden on a first-load failure too). Certificate pages always keep
  // "Back to safety" — with no committed page behind the failure it falls
  // back to the New Tab page.
  const backTarget = back || (isCert ? 'daybreak://newtab' : '');
  const backBtnHtml = backTarget
    ? '<button id="backBtn" style="' + secondaryBtn + '" data-back="' + escapeHtml(backTarget) + '">' + (isCert ? 'Back to safety' : 'Go back') + '</button>'
    : '';

  const advHtml = isCert
    ? '<button id="advBtn" style="' + secondaryBtn + '">Details</button>' +
      '<div id="advBox" hidden style="margin-top:26px;max-width:640px;text-align:left;border:1px solid var(--danger);border-radius:10px;padding:16px 18px;background:var(--panel)">' +
        '<div style="font-size:13px;font-weight:600;margin-bottom:8px">This server could not prove it is ' + hostText + '.</div>' +
        '<div style="font-size:12px;color:var(--text-dim);line-height:1.7">Its security certificate is not trusted. Proceeding exposes information you send to ' + hostText + ' to whoever controls the connection instead of the real site. The exception is kept in memory only and expires when Daybreak closes.</div>' +
        '<button id="proceedBtn" class="action danger" style="margin-top:14px">Proceed to ' + hostText + ' (unsafe)</button>' +
      '</div>'
    : '';

  const body = `
    <div class="er-wrap">
      <div class="er-col">
        <div class="er-badge er-badge-${kind}">${errorIcon(kind)}</div>
        <h1 class="er-heading">${heading}</h1>
        <p class="er-desc">${desc}</p>
        <ul class="er-try">${tryHtml}</ul>
        ${codeLabel ? '<div class="er-code"><span class="er-chip">' + codeLabel + '</span></div>' : ''}
        ${url ? '<div class="er-code"><span class="er-chip er-chip-url" title="' + escapeHtml(url) + '">' + escapeHtml(url) + '</span></div>' : ''}
        <div style="display:flex;gap:10px;margin-top:28px;flex-wrap:wrap;align-items:center">
          <button id="retryBtn" class="er-primary" data-url="${escapeHtml(url)}">Reload</button>
          ${backBtnHtml}
          ${advHtml}
        </div>
        ${kind === 'offline' ? '<div class="er-netwatch" id="erNetWatch">Watching for the network&hellip;</div>' : ''}
      </div>
    </div>
  `;

  const style = `
    /* Chrome-shaped error page, upgraded: ONE centered, left-aligned content
       column on a quiet background, a tinted icon badge per failure kind,
       a "what you can try" list, and code chips with a real surface. */
    .er-wrap { min-height:100vh; display:flex; align-items:flex-start; justify-content:center; }
    .er-col { max-width:620px; padding:0 24px; margin-top:11vh; }
    .er-badge { width:92px; height:92px; border-radius:26px; display:flex; align-items:center; justify-content:center; margin-left:-8px; }
    .er-badge svg { width:48px; height:48px; display:block; }
    .er-badge-net, .er-badge-crash { background:color-mix(in srgb, var(--accent) 12%, transparent); color:var(--accent); }
    .er-badge-offline { background:color-mix(in srgb, #f0b429 14%, transparent); color:#c98a10; }
    body.dark .er-badge-offline { color:#f0b429; }
    .er-badge-cert { background:color-mix(in srgb, var(--danger) 12%, transparent); color:var(--danger); }
    .er-badge-blocked { background:color-mix(in srgb, var(--text) 8%, transparent); color:var(--text-dim); }
    .er-badge svg { opacity:.95; }
    .er-heading { font-size:24px; font-weight:500; letter-spacing:0; margin:22px 0 12px; color:var(--text); }
    .er-desc { max-width:620px; font-size:14px; color:var(--text-dim); line-height:1.75; margin:0; }
    .er-try { list-style:none; margin:20px 0 0; padding:14px 18px; border:1px solid var(--border); border-radius:12px; background:var(--panel); max-width:620px; }
    .er-try-item { display:flex; align-items:baseline; gap:10px; font-size:12.5px; color:var(--text-dim); line-height:1.5; padding:3px 0; }
    .er-try-dot { flex-shrink:0; width:6px; height:6px; border-radius:50%; background:var(--accent); opacity:.75; transform:translateY(-2px); }
    .er-code { margin-top:14px; display:flex; }
    .er-chip { font-size:11.5px; color:var(--text-dim); font-family:ui-monospace,Consolas,Menlo,monospace; background:var(--hover);
               border:1px solid var(--border); border-radius:7px; padding:4px 10px; word-break:break-all; line-height:1.6; max-width:620px; }
    button.er-primary { display:inline-flex; align-items:center; height:34px; padding:0 20px; border:none; border-radius:999px;
                        background:var(--accent); color:#fff; font-size:13px; font-weight:500; cursor:pointer; }
    button.er-primary:hover { filter:brightness(.94); }
    button.er-secondary, #backBtn, #advBtn { display:inline-flex; align-items:center; height:34px; padding:0 18px;
                        border:1px solid var(--border); border-radius:999px; background:transparent;
                        color:var(--text); font-size:13px; font-weight:500; cursor:pointer; }
    button.er-secondary:hover, #backBtn:hover, #advBtn:hover { background:var(--hover); }
    .er-netwatch { margin-top:18px; font-size:11.5px; color:var(--text-dim); display:flex; align-items:center; gap:8px; }
    .er-netwatch::before { content:''; width:8px; height:8px; border-radius:50%; background:var(--text-dim); opacity:.6;
               animation:er-watch 1.6s ease-in-out infinite; }
    .er-netwatch.back { color:var(--accent); }
    .er-netwatch.back::before { background:var(--accent); opacity:1; animation:none; }
    @keyframes er-watch { 0%,100% { opacity:.25; } 50% { opacity:.85; } }
    #retryBtn.er-ready { animation:er-pulse 1.4s ease-in-out infinite; }
    @keyframes er-pulse { 0%,100% { box-shadow:0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent); }
                          50% { box-shadow:0 0 0 8px color-mix(in srgb, var(--accent) 0%, transparent); } }
  `;

  const script = `
    var retryBtn = document.getElementById('retryBtn');
    var failedUrl = retryBtn ? retryBtn.getAttribute('data-url') : '';
    var backBtn = document.getElementById('backBtn');
    // Why not history.back()? Chromium keeps FAILED navigations in the
    // back/forward list, and every failure also stacked another identical
    // daybreak://error entry on top — so history.back() re-ran the dead
    // navigation (which failed again and redrew the same error page) or
    // landed on the identical error page behind it. Either way the button
    // looked dead. The main process instead passes the last URL that truly
    // committed in data-back; replacing onto it skips every dead entry in
    // one deterministic hop.
    function goBack() {
      if (backBtn) location.replace(backBtn.getAttribute('data-back'));
    }
    function retry() { window.internalAPI.errorRetry(failedUrl); }
    retryBtn.addEventListener('click', retry);
    if (backBtn) backBtn.addEventListener('click', goBack);
    // Offline pages watch for the network coming back: the moment the
    // browser fires its online event, the primary button becomes a pulsing
    // "Reload now" and the watcher line confirms it — no more staring at a
    // dead page wondering whether the reconnect already happened.
    var netWatch = document.getElementById('erNetWatch');
    function netBack() {
      if (!retryBtn || retryBtn.classList.contains('er-ready')) return;
      retryBtn.classList.add('er-ready');
      retryBtn.textContent = 'Reload now';
      if (netWatch) { netWatch.textContent = 'The network is back \\u2014 ready to reload.'; netWatch.classList.add('back'); }
    }
    if (netWatch) {
      window.addEventListener('online', netBack);
      if (navigator.onLine) netBack();
    }
    var advBtn = document.getElementById('advBtn');
    if (advBtn) advBtn.addEventListener('click', function () {
      var box = document.getElementById('advBox');
      box.hidden = !box.hidden;
    });
    var proceedBtn = document.getElementById('proceedBtn');
    if (proceedBtn) proceedBtn.addEventListener('click', function () {
      window.internalAPI.errorAcceptCert(failedUrl);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); retry(); }
      else if (e.key === 'Escape' && backBtn) { e.preventDefault(); goBack(); }
    });
    if (retryBtn) retryBtn.focus();
  `;
  // Deliberately NOT panelShell: an error page is a full-window interlude,
  // exactly like Chrome's. The shared sidebar (Settings / Bookmarks / …)
  // would make a dead page look like a working one and gives the user
  // nothing to act on — this shell is just the theme + the retry script.
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Error — Daybreak</title>
<style>${BASE_STYLE}${style}</style>
</head>
<body>
${body}
<script>${SCRIPT_COMMON}
${THEME_INIT}
${script}</script>
</body>
</html>`;
}

// ---------------- split-screen divider (daybreak://split-divider) ----------
// The thin draggable strip between two split-screen panes. It is its own
// tiny WebContentsView, not part of the overlay: the overlay can only cover
// the toolbar strip (it cannot pass clicks through), while this strip is
// deliberately the ONLY thing allowed to cover content — the 4px line the
// user grabs to resize. Hovering it raises a small pill with the Chrome
// split actions: Swap sides, reset to 50/50, exit. During a drag the main
// process stretches this view over the whole content area (transparent, so
// the panes stay visible): pointer capture then keeps every pointermove
// arriving, and each one is forwarded with its content x so the panes
// resize at event rate. The strip line and the pill follow the cursor
// directly (left = clientX) while the drag layer is expanded.
function splitDividerPage(theme) {
  const dark = theme === 'dark';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Split</title>
<style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }
  body { user-select: none; -webkit-user-select: none; cursor: col-resize; }
  body.light { --line:#c4c8cd; --pill:#ffffff; --pillb:#d5d9de; --txt:#3c4043; --hov:rgba(60,64,67,.12); }
  body.dark  { --line:#4a4d52; --pill:#2b2c2f; --pillb:#3f4247; --txt:#e8eaed; --hov:rgba(232,234,237,.16); }
  body.dragging { cursor: col-resize; }
  #strip {
    position: absolute; top: 0; bottom: 0; left: 50%; width: 4px; transform: translateX(-2px);
    background: var(--line); border-radius: 2px; cursor: col-resize;
    transition: background-color .12s ease, box-shadow .12s ease, width .12s ease;
  }
  body.dragging #strip, body.expanded #strip { width: 6px; transform: translateX(-3px); }
  body.dragging #strip, body.expanded #strip { background: var(--accent, #6f9ee8); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent, #6f9ee8) 35%, transparent); }
  #pill {
    position: absolute; top: 50%; left: 50%;
    display: flex; flex-direction: column; gap: 5px; padding: 5px;
    background: var(--pill); border: 1px solid var(--pillb); border-radius: 999px;
    box-shadow: 0 4px 16px rgba(0,0,0,.28);
    opacity: 0; pointer-events: none;
    transform: translate(-50%, -50%) scale(.9);
    transition: opacity .16s ease, transform .16s ease;
  }
  body:hover #pill, body.dragging #pill, body.expanded #pill {
    opacity: 1; pointer-events: auto;
    transform: translate(-50%, -50%) scale(1);
  }
  .pbtn {
    width: 26px; height: 26px; border: none; border-radius: 50%; background: transparent;
    color: var(--txt); cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0;
  }
  .pbtn:hover { background: var(--hov); }
  .pbtn svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; display: block; }
</style>
</head>
<body class="${dark ? 'dark' : 'light'}">
  <div id="strip"></div>
  <div id="pill">
    <button class="pbtn" id="btnSwap" title="Swap sides">
      <svg viewBox="0 0 24 24"><path d="M16 3.5 20.5 8 16 12.5"/><path d="M20.5 8H7.5"/><path d="M8 20.5 3.5 16 8 11.5"/><path d="M3.5 16h13"/></svg>
    </button>
    <button class="pbtn" id="btnReset" title="Reset to 50 / 50">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>
    </button>
    <button class="pbtn" id="btnExit" title="Exit split screen">
      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
    </button>
  </div>
  <script>
    var body = document.body;
    var strip = document.getElementById('strip');
    var pill = document.getElementById('pill');
    var dragging = false;
    // The strip and the pill sit at left:50% while the view is its normal
    // 16px self (so the line is the center of the grab area). When main
    // expands this view over the whole content area for a drag, the page
    // positions both at the cursor's content x — the line tracks the cursor
    // exactly, the way Chrome's splitter does.
    function followCursor(x) {
      strip.style.left = x + 'px';
      pill.style.left = x + 'px';
    }
    function resetToCenter() {
      strip.style.left = '50%';
      pill.style.left = '50%';
    }
    function startDrag(e) {
      if (e.button !== 0 || dragging) return;
      e.preventDefault();
      dragging = true;
      body.classList.add('dragging');
      try { strip.setPointerCapture(e.pointerId); } catch (err) { /* older engine */ }
      window.api.splitDragStart();
    }
    function onMove(e) {
      if (!dragging) return;
      // Only meaningful once main has expanded the view (body.expanded):
      // before that the view is the 16px strip and clientX says nothing
      // about the window. The IPC carries the exact content x; main.js
      // turns it into the pane ratio and coalesces the relayout per frame.
      if (body.classList.contains('expanded')) {
        followCursor(e.clientX);
        window.api.splitDragMove(e.clientX);
      }
    }
    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      body.classList.remove('dragging');
      body.classList.remove('expanded');
      resetToCenter();
      try { strip.releasePointerCapture(e.pointerId); } catch (err) { /* was not captured */ }
      window.api.splitDragEnd();
    }
    strip.addEventListener('mousedown', startDrag);
    strip.addEventListener('pointermove', onMove);
    window.addEventListener('mouseup', endDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('blur', function () { if (dragging) endDrag({ pointerId: 0 }); });
    window.api.onSplitExpanded(function () { body.classList.add('expanded'); });
    strip.addEventListener('dblclick', function (e) { e.preventDefault(); window.api.splitReset(); });
    document.getElementById('btnSwap').addEventListener('click', function (e) { e.stopPropagation(); window.api.splitSwap(); });
    document.getElementById('btnReset').addEventListener('click', function (e) { e.stopPropagation(); window.api.splitReset(); });
    document.getElementById('btnExit').addEventListener('click', function (e) { e.stopPropagation(); window.api.splitExit(); });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  </script>
</body>
</html>`;
}

module.exports = { newTabPage, bookmarksPage, historyPage, settingsPage, downloadsPage, adblockPage, passwordsPage, clipboardPage, aboutPage, viewSourcePage, pdfViewerPage, appsPage, performancePage, notesPage, calendarPage, weatherPage, timePage, tasksPage, lockPage, currencyPage, translatePage, savedPagesPage, screenshotPage, splitDividerPage, errorPage, APPS };

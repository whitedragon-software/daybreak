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

// Developer identity shown on the About page. The author / organization
// fields in package.json are the source of truth — aboutPage() reads those
// first and only falls back to these constants when a field is missing,
// so the package metadata and the rendered credits cannot drift apart.
// The source-code entry deliberately displays as "Daybreak" (the tooltip
// and the href carry the real repository URL).
const DEVELOPER = { name: 'WhiteDragon303', url: 'https://github.com/whitedragon303' };
const ORGANIZATION = { name: 'WhiteDragon Software', url: 'https://github.com/whitedragon-software' };
const SOURCE_CODE = { name: 'Daybreak', url: 'https://github.com/whitedragon-software/daybreak' };

// Normalizes a package.json author-style field: npm allows it to be either
// a plain string ("Name") or an object ({ name, url }). `fallback` supplies
// whatever the field itself does not carry.
function credit(meta, fallback) {
  const m = (meta && typeof meta === 'object') ? meta : (meta ? { name: String(meta) } : {});
  return {
    name: m.name || fallback.name,
    url: m.url || fallback.url || ''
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

function shell(title, bodyHtml, script) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${title} — Daybreak</title>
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

function newTabPage() {
  const body = `
    <div style="display:flex;flex-direction:column;align-items:center;padding-top:11vh">
      <div style="width:40px;height:40px;border-radius:50%;border:2px solid var(--accent);
                  border-bottom-color:transparent;transform:rotate(-45deg);margin-bottom:22px"></div>
      <div id="greeting" style="font-size:26px;font-weight:600;letter-spacing:-.02em;margin-bottom:30px;color:var(--text)"></div>

      <div style="width:100%;max-width:540px;position:relative">
        <input type="search" id="q" placeholder="Search or enter address" autofocus
          style="width:100%;box-sizing:border-box;padding:14px 18px;border:1px solid var(--border);border-radius:999px;
                 font-size:14px;outline:none;color:var(--text);background:var(--panel);transition:border-color .12s ease,box-shadow .12s ease">
      </div>

      <div style="display:flex;gap:8px;margin-top:16px">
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

      <div style="width:100%;max-width:540px;margin-top:36px">
        <div id="tilesLabel" style="font-size:11px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.06em;
             margin:0 0 10px 2px;display:none">Frequently visited</div>
        <div id="tiles"></div>
        <div id="restoreRow" style="display:none;margin-top:10px">
          <button class="icon-btn" id="restoreBtn" style="border:1px solid var(--border);border-radius:999px;padding:4px 12px;font-size:11px"></button>
        </div>
      </div>
    </div>

    <div id="tileMenu" class="ctx-menu" style="display:none"></div>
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

    (function () {
      var h = new Date().getHours();
      var greeting = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
      document.getElementById('greeting').textContent = greeting;
    })();

    function hueFor(str) {
      var h = 0;
      for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
      return h;
    }
    function tile(url, title, favicon, id) {
      var host = '';
      try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { host = url; }
      var letter = (host[0] || '?').toUpperCase();
      var hue = hueFor(host);
      // Everything below is page-controlled — escape before it enters markup.
      var safeUrl = escapeHtml(url);
      var safeHost = escapeHtml(host);
      var safeTitle = escapeHtml(title || host);
      var safeLetter = escapeHtml(letter);
      var iconHtml = favicon
        ? '<img src="' + escapeHtml(favicon) + '" alt="" style="width:30px;height:30px;flex-shrink:0;border-radius:7px;object-fit:cover" onerror="this.remove()">'
        : '<div style="width:30px;height:30px;flex-shrink:0;border-radius:7px;display:flex;align-items:center;justify-content:center;' +
            'background:hsl(' + hue + ',55%,45%);color:#fff;font-size:13px;font-weight:600">' + safeLetter + '</div>';
      return '<a href="' + safeUrl + '" data-url="' + safeUrl + '" data-id="' + escapeHtml(id || '') + '" draggable="true" ' +
        'style="text-decoration:none;color:inherit;display:flex;align-items:center;gap:10px;' +
        'padding:11px 12px;border-radius:9px;border:1px solid var(--border);background:var(--panel);cursor:pointer;' +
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
      el.innerHTML = '<div id="tilesGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px">' +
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

    // One-time wiring: everything below survives the re-renders above
    // (only the grid itself is rebuilt per render).
    document.addEventListener('dragover', function (e) { if (dragEl) e.preventDefault(); });
    document.addEventListener('drop', function (e) { if (dragEl) e.preventDefault(); }); // dropping a dragged tile must never navigate the page
    document.addEventListener('mousedown', function (e) {
      if (menuEl.style.display === 'block' && !menuEl.contains(e.target)) closeTileMenu();
    });
    window.addEventListener('blur', closeTileMenu);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeTileMenu(); if (editCtx) closeTileEditor(); }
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

    // Auto-sync: the tiles are a view of the visit history (the frequency
    // model), the bookmarks tree (the boost + entry points), the tile
    // preferences and the shared favicon cache (a tile with no stored icon
    // borrows the site's learned favicon), so a change to any of the four —
    // made here, by browsing, or in any other tab or window — re-renders
    // the grid without a manual reload.
    onStoreSync('bookmarks', refreshTiles);
    onStoreSync('history', refreshTiles);
    onStoreSync('settings', refreshTiles);
    onStoreSync('favicons', refreshTiles);

    refreshTiles().catch(function () {});
  `;
  return shell('New Tab', body, script);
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
            '<span class="p-meta">' + date.toLocaleString() + '</span>' +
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
  const dev = credit(pkg.author, DEVELOPER);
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
                  <div class="s-desc">A three-tier lifecycle for background tabs. After 30&nbsp;seconds hidden, timers and animations throttle. After the freeze delay below, a tab with no media or live connection is frozen — JavaScript pauses, everything else stays in memory, and returning to the tab resumes it instantly. The renderer is only ever killed (a reload on revisit) when the system runs short of memory or too many tabs are frozen. Active tabs, pinned tabs, anything playing audio, pages using the camera or a live connection, and pages you typed into are never touched.</div>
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
                  <div class="s-desc">Choose what any site gets by default. "Ask" raises a prompt under the toolbar the moment a site needs something; answering Allow or Block there can remember that site — every remembered choice is listed below.</div>
                </div>
              </div>
              <div id="permDefaults"></div>
              <div id="permSites"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Add a site rule</div>
                  <div class="s-desc">Allow or block one permission for one site — a site rule always wins over the default above</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="permOrigin" placeholder="https://example.com" spellcheck="false" aria-label="Site" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
                    <select id="permAddKind" aria-label="Permission"></select>
                    <select id="permAddValue" aria-label="Setting"><option value="allow">Allow</option><option value="block">Block</option></select>
                    <button class="secondary" id="permAddBtn">Add</button>
                  </div>
                </div>
              </div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-title">Download folders</div>
                  <div class="s-desc">Give one site its own download folder — everything downloaded from that site lands there, while every other download keeps going to the folder chosen under Downloads &rarr; Location. The site's own folder always wins over the general one.</div>
                </div>
              </div>
              <div id="dlSiteFolders"></div>
              <div class="srow">
                <div class="s-main">
                  <div class="s-desc">Add a site folder rule — pick the site, then its folder</div>
                  <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
                    <input type="text" id="dlSiteOrigin" placeholder="https://example.com" spellcheck="false" aria-label="Site for the download folder" style="flex:1;min-width:170px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--text);font-size:12.5px;outline:none">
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
      document.getElementById('discardRamMB').value = String(clampNum(s.discardRamMB, 0, 16384, 1024));
      document.getElementById('frozenTabCap').value = String(clampNum(s.frozenTabCap, 0, 500, 12));
      document.getElementById('neverDiscardSites').value = s.neverDiscardSites || '';
      document.getElementById('savePasswords').checked = s.savePasswords !== false;
      document.getElementById('autoFillPasswords').checked = s.autoFillPasswords !== false;
      document.getElementById('homepage').value = s.homepage || 'daybreak://newtab';
      var radio = document.querySelector('input[name="searchEngine"][value="' + (s.searchEngine || 'google') + '"]');
      if (radio) radio.checked = true;
      __dbApplyDark(s);
    }).catch(function () {});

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
    // remembered site rule, then the add form. All values live in the main
    // process's permissions.json; the bridge calls validate everything
    // there, so a bad origin or an unknown kind simply returns not-ok and
    // the toast says so instead of silently keeping stale UI.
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
      var sites = rules.sites || [];
      var sHtml;
      if (!sites.length) {
        sHtml = '<div class="srow"><div class="s-main"><div class="s-desc">No site rules yet — every site follows the defaults above until a prompt is answered with Allow or Block, or a rule is added below.</div></div></div>';
      } else {
        sHtml = sites.map(function (r) {
          var kl = (rules.labels && rules.labels[r.kind]) || r.kind;
          return '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(r.origin) + '</div>' +
            '<div class="s-desc">' + escapeHtml(kl) + ' — ' + permSettingLabel(r.setting) + '</div></div>' +
            '<div class="s-ctl"><button class="icon-btn" data-porigin="' + escapeHtml(r.origin) + '" data-pkind="' + escapeHtml(r.kind) + '">Remove</button></div></div>';
        }).join('');
      }
      s.innerHTML = sHtml;
      s.querySelectorAll('button[data-porigin]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          API.removePermissionSiteRule(btn.getAttribute('data-porigin'), btn.getAttribute('data-pkind')).then(loadPermRules);
        });
      });
    }
    function loadPermRules() {
      if (!API || typeof API.getPermissionRules !== 'function') return;
      API.getPermissionRules().then(function (rules) {
        if (!rules) return;
        permLabels = rules.labels || {};
        renderPermRules(rules);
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

    // ---------- Site settings: per-site download folders ----------
    // One site, one folder: every file downloaded FROM that site lands in
    // its own directory, everything else keeps the folder chosen under
    // Downloads → Location. The rules live in settings.json in the main
    // process (settings.siteDownloadFolders); the picker runs THERE, so
    // this page only ever sees the folder path for display.
    function renderSiteFolders(res) {
      var el = document.getElementById('dlSiteFolders');
      if (!el) return;
      var rows = (res && res.folders) || [];
      if (!rows.length) {
        el.innerHTML = '<div class="srow"><div class="s-main"><div class="s-desc">No site folders yet — every download goes to the general Location until a rule is added below.</div></div></div>';
        return;
      }
      el.innerHTML = rows.map(function (r) {
        return '<div class="srow"><div class="s-main"><div class="s-title">' + escapeHtml(r.origin) + '</div>' +
          '<div class="s-desc">' + escapeHtml(r.folder) + (r.exists ? '' : ' — this folder no longer exists; downloads fall back to the general Location') + '</div></div>' +
          '<div class="s-ctl"><button class="icon-btn" data-sfchange="' + escapeHtml(r.origin) + '">Change</button>' +
          '<button class="icon-btn" data-sfremove="' + escapeHtml(r.origin) + '">Remove</button></div></div>';
      }).join('');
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
        if (activeId !== 'discardRamMB') document.getElementById('discardRamMB').value = String(clampNum(s.discardRamMB, 0, 16384, 1024));
        if (activeId !== 'frozenTabCap') document.getElementById('frozenTabCap').value = String(clampNum(s.frozenTabCap, 0, 500, 12));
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
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Downloads</h2>
        <div class="p-actions"><button class="secondary danger-text" id="clearBtn">Clear list</button></div>
      </div>
      <div id="list"><div class="empty">Loading…</div></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching downloads</div>
  `;
  const script = `
    function fmt(n) {
      if (!n || n <= 0) return '0 B';
      var units = ['B', 'KB', 'MB', 'GB']; var i = 0;
      while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
      return n.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
    }
    function row(d) {
      var pct = d.total ? Math.round((d.received / d.total) * 100) : 0;
      var size = d.total ? (fmt(d.received) + ' of ' + fmt(d.total)) : fmt(d.received);
      var status = d.state === 'completed' ? 'Completed' : d.state === 'cancelled' ? 'Cancelled' : d.state === 'interrupted' ? 'Failed' : (pct + '%');
      var actions = d.state === 'completed'
        ? '<button class="icon-btn" data-open="' + escapeHtml(d.id) + '">Open</button>' +
          '<button class="icon-btn" data-inapp="' + escapeHtml(d.id) + '">Open in Daybreak</button>' +
          '<button class="icon-btn" data-show="' + escapeHtml(d.id) + '">Show in folder</button>'
        : '';
      // filename/url come from the remote server (Content-Disposition, the
      // download URL) — page-controlled, so escaped.
      return '<div class="p-row" data-filter><div class="p-main"><div class="p-title">' + escapeHtml(d.filename) + '</div><div class="p-sub">' + escapeHtml(d.url) + '</div>' +
        (d.state === 'progressing' ? '<div style="font-size:11px;color:var(--text-dim);margin-top:2px">' + size + '</div><div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>' : '<div style="font-size:11px;color:var(--text-dim);margin-top:2px">' + fmt(d.received) + '</div>') +
        '</div><span class="p-meta">' + status + '</span>' + actions + '</div>';
    }
    function render(list) {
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
      }
      panelFilter();
    }
    var timer = null;
    function refresh() {
      window.internalAPI.getDownloads().then(function (list) {
        render(list);
        var anyActive = list.some(function (d) { return d.state === 'progressing'; });
        if (anyActive && !timer) timer = setInterval(refresh, 800);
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
            '<span class="p-meta">' + Number(r.count).toLocaleString() + ' blocked</span></div>';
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
      /* ---- Full-screen Pass-style vault ----
         The one internal page that runs without the shared shell: it
         fills the window edge to edge with its own three panes — the
         category rail, the item list and the detail card — the shape a
         dedicated password manager uses. The panes are NOT glued together
         with hairlines: each is a floating rounded card on a quiet canvas,
         rows are pills, fields in the detail pane are their own small
         cards, and every weight on the page is kept as light as it can be
         while staying readable. */
      html, body { height: 100%; }
      body { overflow: hidden; }
      .pwpro-root { height: 100vh; display: flex; flex-direction: column; }
      .pw-warn {
        margin: 10px 10px 0; padding: 9px 14px; font-size: 12px; color: var(--text); flex-shrink: 0;
        background: color-mix(in srgb, var(--danger) 12%, transparent);
        border-radius: 10px;
      }
      .pwpro {
        flex: 1; min-height: 0;
        display: grid; grid-template-columns: 224px minmax(300px, 384px) minmax(0, 1fr);
        gap: 10px; padding: 10px;
      }
      .pwpro-root { background: #f1f3f4; --card: #ffffff; }
      body.dark .pwpro-root { background: #202124; --card: #292a2d; }
      .pwpro-side, .pwpro-listpane, .pwpro-detail {
        background: var(--card); border-radius: 14px; min-height: 0; min-width: 0;
      }
      .pwpro-side {
        padding: 14px 10px 12px;
        display: flex; flex-direction: column; gap: 12px; overflow: hidden;
      }
      .pwpro-brand { display: flex; align-items: center; gap: 9px; padding: 0 9px; font-size: 13.5px; font-weight: 600; color: var(--text); flex-shrink: 0; letter-spacing: -.01em; }
      .pwpro-mark {
        width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0;
        border: 2px solid var(--accent); border-bottom-color: transparent;
        transform: rotate(-45deg);
      }
      .pwpro-new {
        width: 100%; text-align: center; flex-shrink: 0; height: 34px; border-radius: 10px;
        border: none; background: var(--accent); color: #fff; font-size: 12.5px; font-weight: 600;
        cursor: pointer; transition: filter .1s ease;
      }
      .pwpro-new:hover { filter: brightness(1.06); }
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
         browser theme. Six tints, each with a dark-mode variant; "blue" is
         the out-of-the-box look and needs no override. The attribute sits
         on <body>, so the modals outside the three panes follow too. */
      body[data-pwaccent="purple"] { --accent: #7c5bff; }
      body.dark[data-pwaccent="purple"] { --accent: #ab99ff; }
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
      .pwpro-listtitle { font-size: 15px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -.01em; }
      .pwpro-listcount { font-size: 11px; color: var(--text-dim); margin-top: 2px; }
      .pwpro-searchrow { padding: 0 12px 8px; flex-shrink: 0; }
      .pwpro-search { position: relative; }
      .pwpro-search input {
        width: 100%; padding: 8px 12px 8px 30px; border: 1px solid transparent;
        border-radius: 999px; background: var(--hover); color: var(--text);
        font-size: 12.5px; outline: none; transition: background-color .12s ease, border-color .12s ease;
      }
      .pwpro-search input:focus { background: var(--bg); border-color: var(--accent); }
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
      .pwpro-items { flex: 1; min-height: 0; overflow-y: auto; padding: 0 10px 12px; }
      .pwrow {
        display: flex; align-items: center; gap: 11px;
        padding: 8px 11px; border-radius: 10px; cursor: pointer;
        transition: background-color .1s ease;
      }
      .pwrow:hover { background: var(--hover); }
      .pwrow.sel { background: color-mix(in srgb, var(--accent) 12%, transparent); }
      .pwrow.row-dragging { opacity: 0.5; }
      .pw-avatar {
        width: 30px; height: 30px; border-radius: 50%; flex-shrink: 0;
        object-fit: cover; display: inline-block;
      }
      .pw-avatar.pw-avatar-lg { width: 42px; height: 42px; }
      span.pw-avatar {
        color: #fff; font-size: 12px; font-weight: 600;
        display: inline-flex; align-items: center; justify-content: center;
      }
      span.pw-avatar.pw-avatar-lg { font-size: 15px; }
      #iconPreview { width: 30px; height: 30px; border-radius: 50%; object-fit: cover; border: 1px solid var(--border); background: var(--hover); flex-shrink: 0; }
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
      /* Detail fields are their own small cards — label in tiny caps on
         top, the value and its actions on one quiet row below. This is the
         dedicated-manager field shape: every piece of data sits in its own
         bordered box instead of sharing one long ruled table. */
      .pw-field {
        background: var(--card); border: 1px solid var(--border); border-radius: 12px;
        padding: 11px 14px; margin: 0 0 10px;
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
        background: var(--hover); border-radius: 10px; padding: 13px; margin: 10px 0 0;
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
        padding: 16px 14px; border-radius: 12px; word-break: break-all;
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
      <div class="pwpro">
        <aside class="pwpro-side">
          <div class="pwpro-brand"><span class="pwpro-mark" aria-hidden="true"></span>Passwords</div>
          <button class="action pwpro-new" id="newItemBtn">+ New item</button>
          <nav class="pwpro-cats" id="pwCats" aria-label="Password categories"></nav>
          <div class="pwpro-theme">
            <div class="pwpro-theme-label">Theme</div>
            <div class="pwpro-swatches" id="pwSwatches"></div>
          </div>
          <div class="pwpro-side-foot">
            <button class="pwpro-footbtn" id="importBtn" type="button">Import JSON</button>
            <button class="pwpro-footbtn" id="exportBtn" type="button">Export JSON</button>
            <button class="pwpro-footbtn danger-text" id="clearBtn" type="button">Delete all data</button>
            <a class="pwpro-navlink" href="daybreak://settings">Settings</a>
          </div>
        </aside>
        <section class="pwpro-listpane">
          <div class="pwpro-listhead">
            <div class="pwpro-listtitlewrap">
              <div class="pwpro-listtitle" id="listTitle">All items</div>
              <div class="pwpro-listcount" id="listCount"></div>
            </div>
            <button class="secondary danger-text pw-hide" id="emptyTrashBtn" type="button">Empty trash</button>
          </div>
          <div class="pwpro-searchrow">
            <div class="pwpro-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>
              <input type="search" id="pwSearch" placeholder="Search passwords" autocomplete="off" aria-label="Search passwords">
            </div>
          </div>
          <div class="pwmon-chips pw-hide" id="monChips"></div>
          <div class="pwpro-items" id="pwList"><div class="empty">Loading&hellip;</div></div>
        </section>
        <section class="pwpro-detail" id="pwDetail">
          <div class="pw-empty-detail">Select an item to see its details</div>
        </section>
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
      return d ? new Date(d).toLocaleDateString() : '';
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
    function stopTotp() {
      if (totpTimer) { clearInterval(totpTimer); totpTimer = null; }
    }
    function startTotp(id) {
      stopTotp();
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
    // theme: blue out of the box, five further tints one click away. The
    // choice persists in settings.json (settings.pwAccent) and every
    // passwords page follows it live through the settings broadcast.
    var PW_ACCENTS = [
      { key: 'blue', swatch: '#1a73e8' },
      { key: 'purple', swatch: '#7c5bff' },
      { key: 'green', swatch: '#12855c' },
      { key: 'rose', swatch: '#d23b6d' },
      { key: 'orange', swatch: '#d96c0f' },
      { key: 'teal', swatch: '#0d7f95' }
    ];
    function applyPwAccent(key) {
      var wanted = PW_ACCENTS.some(function (a) { return a.key === key; }) ? key : 'blue';
      if (wanted === 'blue') delete document.body.dataset.pwaccent;
      else document.body.dataset.pwaccent = wanted;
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
  const dev = credit(pkg.author, DEVELOPER);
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

// Small self-contained tools bundled into Daybreak, reachable from the new
// tab page and the Apps hub. Add an entry here (and its route in main.js's
// protocol.handle) for anything added later — nothing else needs to change.
const APPS = [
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
    description: 'Everything you copy on this computer, kept one click away. The last 200 copies, searchable.',
    url: 'daybreak://clipboard'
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
          <button class="secondary danger-text" id="clearBtn">Clear all</button>
        </div>
      </div>
      <div class="p-lede">Daybreak keeps the last 1,000 things you copy anywhere on this computer, from any app, for the whole time Daybreak is running. Click a row to copy it again. Copies made from the Passwords page are never recorded.</div>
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
      return sameDay ? d.toLocaleTimeString() : d.toLocaleString();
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
    refresh();
    setInterval(refresh, 2000);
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

// ---------------- error page ----------------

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

  const secondaryBtn = 'padding:8px 16px;border:1px solid var(--border);border-radius:6px;background:transparent;color:var(--text);font-size:13px;cursor:pointer';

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
      '<div id="advBox" hidden style="margin-top:24px;max-width:560px;text-align:left;border:1px solid var(--danger);border-radius:10px;padding:14px 16px;background:var(--panel)">' +
        '<div style="font-size:12.5px;font-weight:600;margin-bottom:6px">This server could not prove it is ' + hostText + '.</div>' +
        '<div style="font-size:11.5px;color:var(--text-dim);line-height:1.6">Its security certificate is not trusted. Proceeding exposes information you send to ' + hostText + ' to whoever controls the connection instead of the real site. The exception is kept in memory only and expires when Daybreak closes.</div>' +
        '<button id="proceedBtn" class="action danger" style="margin-top:12px">Proceed to ' + hostText + ' (unsafe)</button>' +
      '</div>'
    : '';

  const body = `
    <section class="p-card" style="padding:0">
      <div style="display:flex;flex-direction:column;align-items:center;text-align:center;padding:40px 24px 44px">
        ${errorIcon(kind)}
        <h1 style="font-size:22px;font-weight:600;letter-spacing:-.01em;margin:22px 0 12px">${heading}</h1>
        <p style="max-width:560px;font-size:13.5px;color:var(--text-dim);line-height:1.7;margin:0 0 10px">${desc}</p>
        ${codeLabel ? '<div style="font-size:11px;color:var(--text-dim);font-family:ui-monospace,Consolas,Menlo,monospace">' + codeLabel + '</div>' : ''}
        ${url ? '<div style="font-size:11px;color:var(--text-dim);font-family:ui-monospace,Consolas,Menlo,monospace;word-break:break-all;max-width:560px;margin-top:6px">' + escapeHtml(url) + '</div>' : ''}
        <div style="display:flex;gap:10px;margin-top:28px;flex-wrap:wrap;justify-content:center">
          <button id="retryBtn" class="action" data-url="${escapeHtml(url)}">Reload</button>
          ${backBtnHtml}
          ${advHtml}
        </div>
      </div>
    </section>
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
  `;
  // The error pages use the shared sidebar structure too (without the
  // search box — there is nothing on an error page to filter), so a failed
  // load always leaves the sidebar one click away.
  return panelShell({ title: 'Error', active: '', body: body, script: script });
}

module.exports = { newTabPage, bookmarksPage, historyPage, settingsPage, downloadsPage, adblockPage, passwordsPage, clipboardPage, aboutPage, viewSourcePage, appsPage, performancePage, errorPage, APPS };

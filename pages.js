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
  .empty { color: var(--text-dim); font-size: 13px; padding: 24px 0; text-align: center; }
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
`;

// Applied first in every internal page so the overlay's theme choice carries
// over into daybreak:// pages too (real websites aren't touched — that's
// standard browser behavior, not something a page shell should force).
// Guarded: a failed theme lookup must never kill the page's own script —
// everything below it in the same <script> block would never run.
const THEME_INIT = `
  if (window.internalAPI && window.internalAPI.getSettings) {
    window.internalAPI.getSettings().then(function (s) {
      document.body.classList.toggle('dark', s && s.theme === 'dark');
    }).catch(function () {});
  }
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
  .pn-col { max-width: 672px; margin: 0 auto; padding: 0 24px; }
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
    // The grid is a managed view of the bookmarks list: the newest 9
    // bookmarks become tiles, minus the ones the user hid, in the order the
    // user dragged them (tileOrder in settings.json). Interactions mirror
    // the bookmarks bar chips: left click opens the site in this tab,
    // middle click / Ctrl+click open a background tab, right click opens a
    // tile menu, and dragging reorders the grid. Hiding never deletes the
    // bookmark itself — "Show hidden tiles" brings everything back. Hiding
    // is non-destructive by design, exactly like the bookmarks bar chips.
    var tileData = { bookmarks: [], settings: {} };
    var dragEl = null;

    function tileList() {
      var s = tileData.settings || {};
      var hidden = {};
      (s.hiddenTiles || []).forEach(function (u) { hidden[u] = true; });
      // Tiles mirror the TOP LEVEL of the bookmarks — the same bookmarks the
      // bar shows as chips; anything filed into a folder shows on the bar's
      // folder menus instead of here.
      var picked = tileData.bookmarks.filter(function (b) { return !b.folderId && !hidden[b.url]; }).slice(-9).reverse();
      var pos = {};
      (s.tileOrder || []).forEach(function (u, i) { if (pos[u] === undefined) pos[u] = i; });
      picked.sort(function (a, b) {
        var ia = pos[a.url] === undefined ? 9999 : pos[a.url];
        var ib = pos[b.url] === undefined ? 9999 : pos[b.url];
        return ia - ib; // Array.sort is stable: equal ranks keep newest-first
      });
      return picked;
    }

    function refreshTiles() {
      return Promise.all([window.internalAPI.getBookmarks(), window.internalAPI.getSettings()]).then(function (res) {
        tileData.bookmarks = Array.isArray(res[0]) ? res[0] : [];
        tileData.settings = res[1] || {};
        renderTiles();
      });
    }

    function renderTiles() {
      var el = document.getElementById('tiles');
      var label = document.getElementById('tilesLabel');
      var restoreRow = document.getElementById('restoreRow');
      var picked = tileList();
      var hiddenCount = ((tileData.settings || {}).hiddenTiles || []).length;
      restoreRow.style.display = tileData.bookmarks.length && hiddenCount ? 'block' : 'none';
      if (hiddenCount) document.getElementById('restoreBtn').textContent = 'Show ' + hiddenCount + ' hidden tile' + (hiddenCount === 1 ? '' : 's');
      var topCount = tileData.bookmarks.filter(function (b) { return !b.folderId; }).length;
      if (!topCount) { label.style.display = 'none'; el.innerHTML = ''; return; }
      label.style.display = 'block';
      if (!picked.length) {
        el.innerHTML = '<div style="font-size:12px;color:var(--text-dim);padding:4px 2px">All bookmark tiles are hidden. Use "Show hidden tiles" below to bring them back.</div>';
        return;
      }
      el.innerHTML = '<div id="tilesGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px">' +
        picked.map(function (b) { return tile(b.url, b.title, b.favicon, b.id); }).join('') + '</div>';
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
      menuEl.innerHTML =
        '<div class="ctx-item" data-act="open">Open</div>' +
        '<div class="ctx-item" data-act="background">Open in background tab</div>' +
        '<div class="ctx-item" data-act="edit">Edit tile...</div>' +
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

    refreshTiles().catch(function () {});
  `;
  return shell('New Tab', body, script);
}

function bookmarksPage() {
  const body = `
    <style>
      /* Page-scoped: the manager rows are draggable, with a grip glyph as
         the drag affordance at the left edge of every row. */
      .bm-page-row { cursor: grab; }
      .bm-page-row.row-dragging { opacity: 0.5; }
      .drag-dots {
        color: var(--text-dim); font-size: 12px; flex-shrink: 0;
        cursor: grab; letter-spacing: -2px; padding-right: 2px;
        user-select: none;
      }
      .p-head .p-meta { margin-left: -6px; }
      .folder-glyph { width: 16px; height: 12px; flex-shrink: 0; }
      .scope-row { display: flex; align-items: center; gap: 10px; padding: 0 20px 10px; font-size: 12px; color: var(--text-dim); }
      .scope-row select { flex-shrink: 0; }
      .folder-tag {
        display: inline-block; font-size: 10.5px; color: var(--accent);
        background: color-mix(in srgb, var(--accent) 12%, transparent);
        border-radius: 999px; padding: 1px 8px; margin-right: 6px; vertical-align: 1px;
      }
    </style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Bookmarks</h2>
        <span class="p-meta" id="bmCount"></span>
        <div class="p-actions">
          <button class="secondary" id="newFolderBtn">New folder</button>
          <button class="secondary" id="openAllBtn">Open all in tabs</button>
          <button class="secondary" id="sortBtn">Sort A&#8202;&#8594;&#8202;Z</button>
          <button class="secondary" id="exportBtn">Export JSON</button>
          <button class="secondary" id="importBtn">Import JSON</button>
        </div>
      </div>
      <div class="scope-row">
        <span>Show</span>
        <select id="scopeSel" aria-label="Folder scope"></select>
      </div>
      <div id="list"><div class="empty">Loading&#8230;</div></div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Folders</h2><span class="p-meta" id="folderCount"></span></div>
      <div id="folders"><div class="empty">Loading&#8230;</div></div>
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
  `;
  const script = `
    var all = [];
    var folders = [];
    var scope = 'all';            // 'all' = every bookmark, '' = top level, otherwise a folder id
    var listEl = document.getElementById('list');
    var foldersEl = document.getElementById('folders');
    var dragEl = null;
    var pendingMoveId = null;     // bookmark awaiting the "New folder…" flow

    // Rows are only draggable in a single-folder / top-level scope while the
    // sidebar search box is empty: a drag over a filtered or mixed view
    // would send a partial order and push rows to the wrong place.
    function searchActive() {
      var box = document.getElementById('pnSearch');
      return !!(box && box.value && box.value.trim());
    }
    function dragAllowed() {
      return scope !== 'all' && !searchActive();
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
        render();
      });
    }

    function renderScopeSelect() {
      var sel = document.getElementById('scopeSel');
      var html = '<option value="all">All bookmarks</option><option value="">Top level</option>';
      folders.forEach(function (f) {
        html += '<option value="' + escapeHtml(f.id) + '">' + escapeHtml(f.name) + '</option>';
      });
      sel.innerHTML = html;
      sel.value = scope;
      // The scope's folder can vanish (a Delete in another render) — fall
      // back to the overview rather than an empty selection.
      if (sel.value !== scope && !(scope === 'all' || scope === '')) { scope = 'all'; sel.value = 'all'; }
      sel.onchange = function () { scope = sel.value; render(); };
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
        '<button class="icon-btn" data-move="' + escapeHtml(b.id) + '">Move</button>' +
        '<button class="icon-btn" data-remove="' + escapeHtml(b.id) + '">Remove</button></div>';
    }

    var FOLDER_SVG = '<svg class="folder-glyph" viewBox="0 0 20 15" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round">' +
      '<path d="M1.5 2.5c0-.6.4-1 1-1h5l2 2.5h8c.6 0 1 .4 1 1v8.5c0 .6-.4 1-1 1h-15c-.6 0-1-.4-1-1z"/></svg>';

    function finishRowDrag() {
      if (!dragEl) return;
      dragEl.classList.remove('row-dragging');
      dragEl = null;
      var ids = [];
      listEl.querySelectorAll('.p-row[data-bm-id]').forEach(function (r) { ids.push(r.getAttribute('data-bm-id')); });
      // Scoped: every dragged row joins the current scope's folder (no-op
      // while staying inside one scope, and how a future cross-scope drag
      // would move rows), then takes the dropped order.
      window.internalAPI.reorderBookmarks({ ids: ids, folderId: scope === '' ? null : scope });
      // The reorder channel is fire-and-forget; re-fetching now is safe —
      // IPC messages from this page are processed in order, so the list
      // read back already reflects the new order.
      load();
    }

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
      // Drag-to-reorder: hold a row, move it between the others, drop. The
      // drop sends the scoped payload (see finishRowDrag).
      row.addEventListener('dragstart', function (e) {
        if (!dragAllowed()) { e.preventDefault(); return; }
        dragEl = row;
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
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        var r = row.getBoundingClientRect();
        var before = e.clientY < r.top + r.height / 2;
        if (before) listEl.insertBefore(dragEl, row);
        else if (row.nextSibling !== dragEl) listEl.insertBefore(dragEl, row.nextSibling);
      });
    }

    function render() {
      renderScopeSelect();
      var count = document.getElementById('bmCount');
      var shown = scoped();
      if (count) count.textContent = shown.length ? shown.length + ' bookmark' + (shown.length === 1 ? '' : 's') : '';

      if (!shown.length) {
        var emptyText = scope === 'all'
          ? 'No bookmarks yet'
          : (scope === '' ? 'No top-level bookmarks — every bookmark lives in a folder' : 'This folder is empty');
        listEl.innerHTML = '<div class="empty">' + emptyText + '</div>';
      } else {
        // Stored order IS the manual order now (the bar, the tiles and this
        // page all render the same array) — no reversing on top of it.
        listEl.innerHTML = shown.map(rowHtml).join('');
        listEl.querySelectorAll('.p-row[data-bm-id]').forEach(wireRow);
      }

      var fCount = document.getElementById('folderCount');
      if (fCount) fCount.textContent = folders.length ? folders.length + ' folder' + (folders.length === 1 ? '' : 's') : '';
      if (!folders.length) {
        foldersEl.innerHTML = '<div class="empty">No folders yet — use "New folder" above, then move bookmarks into it with the Move button on a row</div>';
      } else {
        foldersEl.innerHTML = folders.map(function (f) {
          var n = all.filter(function (b) { return b.folderId === f.id; }).length;
          return '<div class="p-row" data-filter data-folder-row="' + escapeHtml(f.id) + '">' + FOLDER_SVG +
            '<div class="p-main"><div class="p-title">' + escapeHtml(f.name) + '</div>' +
            '<div class="p-sub">' + n + ' bookmark' + (n === 1 ? '' : 's') + '</div></div>' +
            '<button class="icon-btn" data-frename="' + escapeHtml(f.id) + '">Rename</button>' +
            '<button class="icon-btn" data-fdelete="' + escapeHtml(f.id) + '">Delete</button></div>';
        }).join('');
        foldersEl.querySelectorAll('button[data-frename]').forEach(function (btn) {
          btn.addEventListener('click', function () { openFolderDialog(btn.getAttribute('data-frename')); });
        });
        foldersEl.querySelectorAll('button[data-fdelete]').forEach(function (btn) {
          btn.addEventListener('click', function () {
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

    window.internalAPI.getBookmarks().then(function (list) { all = list || []; return window.internalAPI.listFolders(); }).then(function (fl) { folders = fl || []; render(); }).catch(function () { render(); });
    document.getElementById('newFolderBtn').addEventListener('click', function () { openFolderDialog(null); });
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
// navigation (search box on top, one link per section) next to a single
// scrolling column of section cards. Sections: Appearance, Search engine,
// On startup, Downloads, Privacy and security, Performance, About Daybreak.
// Every other internal page (except the New Tab page and the 2FA app)
// shares the same visual language through panelShell() — sidebar with a
// search box and page links on the left, section cards on the right — but
// only Settings' sidebar links jump between its own sections.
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
      .st-col { max-width: 672px; margin: 0 auto; padding: 0 24px; }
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
                  <div class="s-desc">Frees background tabs left unused for a while; they reload automatically when revisited. Active, pinned and playing tabs are never freed.</div>
                </div>
                <div class="s-ctl">
                  <label class="switch"><input type="checkbox" id="memorySaverEnabled" aria-label="Memory Saver"><span class="track"></span></label>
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

    // ---------- load current values ----------
    API.getSettings().then(function (s) {
      s = s || {};
      document.getElementById('theme').value = s.theme === 'dark' ? 'dark' : 'light';
      document.getElementById('showBookmarksBar').checked = !!s.showBookmarksBar;
      document.getElementById('adBlockEnabled').checked = s.adBlockEnabled !== false;
      document.getElementById('memorySaverEnabled').checked = s.memorySaverEnabled === true;
      document.getElementById('savePasswords').checked = s.savePasswords !== false;
      document.getElementById('autoFillPasswords').checked = s.autoFillPasswords !== false;
      document.getElementById('homepage').value = s.homepage || 'daybreak://newtab';
      var radio = document.querySelector('input[name="searchEngine"][value="' + (s.searchEngine || 'google') + '"]');
      if (radio) radio.checked = true;
      document.body.classList.toggle('dark', s.theme === 'dark');
    }).catch(function () {});

    // ---------- save on change (no Save button) ----------
    function save(patch, after) {
      API.setSettings(patch).then(function (s) {
        document.body.classList.toggle('dark', s.theme === 'dark');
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
    document.getElementById('clearDownloads').addEventListener('click', function () {
      if (!window.confirm('Clear the download list? Files already on disk are not touched.')) return;
      API.clearDownloads().then(function () { showToast('Download list cleared'); });
    });
    document.getElementById('clearHistory').addEventListener('click', function () {
      if (!window.confirm('Delete all browsing history? This cannot be undone.')) return;
      API.clearHistory().then(function () { showToast('Browsing history deleted'); });
    });

    // ---------- sidebar: click-to-jump + highlight while scrolling ----------
    var navItems = document.querySelectorAll('.st-nav-item[data-goto]');
    var spySuppressed = false, suppressTimer = null;
    function setActive(id) {
      navItems.forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-goto') === id);
      });
    }
    navItems.forEach(function (b) {
      b.addEventListener('click', function () {
        var sec = document.getElementById('sec-' + b.getAttribute('data-goto'));
        if (!sec || sec.style.display === 'none') return;
        setActive(b.getAttribute('data-goto'));
        // Suppress the scroll-spy while the smooth scroll is in flight:
        // the last sections can never reach the top of the viewport (the
        // document ends first), so the spy would immediately mark the
        // section above the one that was clicked.
        spySuppressed = true;
        clearTimeout(suppressTimer);
        suppressTimer = setTimeout(function () { spySuppressed = false; }, 1000);
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    window.addEventListener('scrollend', function () { spySuppressed = false; });
    var sections = document.querySelectorAll('section[data-section]');
    function spy() {
      if (spySuppressed) return;
      // At the very bottom of the document the last section (About) can
      // never cross the top threshold — highlight it directly.
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) {
        var last = sections[sections.length - 1];
        if (last) setActive(last.getAttribute('data-section'));
        return;
      }
      var y = window.scrollY + 140, current = null;
      sections.forEach(function (sec) {
        if (sec.style.display !== 'none' && sec.offsetTop <= y) current = sec.getAttribute('data-section');
      });
      if (current) setActive(current);
    }
    window.addEventListener('scroll', spy, { passive: true });
    spy();

    // ---------- settings search: hide non-matching rows, collapse empty sections ----------
    var searchBox = document.getElementById('stSearch');
    function applyFilter() {
      var q = searchBox.value.trim().toLowerCase();
      var any = false;
      sections.forEach(function (sec) {
        var rows = sec.querySelectorAll('.srow, .se-option');
        var shown = 0;
        rows.forEach(function (row) {
          var hit = !q || row.textContent.toLowerCase().indexOf(q) >= 0;
          row.style.display = hit ? '' : 'none';
          if (hit) shown++;
        });
        var visible = !q || shown > 0;
        sec.style.display = visible ? '' : 'none';
        if (visible) any = true;
      });
      document.getElementById('noResults').style.display = (q && !any) ? '' : 'none';
      spy();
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
        ? '<button class="icon-btn" data-open="' + escapeHtml(d.id) + '">Open</button><button class="icon-btn" data-show="' + escapeHtml(d.id) + '">Show in folder</button>'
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
  `;
  return panelShell({ title: 'Downloads', active: 'downloads', search: 'Search downloads', body: body, script: script });
}

// Saved logins (daybreak://passwords). Renders the main-process store's
// metadata only — the payload from pw:list never contains passwords, and a
// revealed password is written into its row with textContent, never markup.
// Never-save hosts get their own card so "Never" on the save bar is always
// reversible from here.
function passwordsPage() {
  const body = `
    <style>
      /* Page-scoped: saved-login rows are draggable to set the manual order
         (the same order the page shows and the right-click fill menu uses).
         Rows here hold no links, so no extra relay guards are needed. */
      .pw-page-row { cursor: grab; }
      .pw-page-row.row-dragging { opacity: 0.5; }
      .drag-dots {
        color: var(--text-dim); font-size: 12px; flex-shrink: 0;
        cursor: grab; letter-spacing: -2px; padding-right: 2px;
        user-select: none;
      }
    </style>
    <section class="p-card" data-filtergroup>
      <div class="p-head">
        <h2>Passwords</h2>
        <div class="p-actions">
          <button class="secondary" id="addBtn">Add password</button>
          <button class="secondary" id="exportBtn">Export JSON</button>
          <button class="secondary" id="importBtn">Import JSON</button>
          <button class="secondary danger-text" id="clearBtn">Delete all</button>
        </div>
      </div>
      <div class="p-lede pn-hide" id="warnBox">Password saving is unavailable because this system offers no encrypted credential storage. Existing entries still show, but new ones cannot be saved.</div>
      <div id="list"><div class="empty">Loading…</div></div>
    </section>
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Never save</h2></div>
      <div class="p-lede">Sites you told Daybreak to stop asking about. "Allow again" starts offering to save on them once more.</div>
      <div id="blockedList"></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching rows</div>

    <div id="pwBackdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.35);display:none;align-items:center;justify-content:center;z-index:50">
      <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:18px;width:360px;max-width:90vw;box-shadow:0 10px 34px rgba(0,0,0,.22)">
        <div id="pwEditorTitle" style="font-size:13.5px;font-weight:600;margin-bottom:12px">Add password</div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Site</div>
        <input type="text" id="editOrigin" placeholder="https://example.com" spellcheck="false" style="width:100%;margin-bottom:10px">
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Username</div>
        <input type="text" id="editUser" spellcheck="false" style="width:100%;margin-bottom:10px">
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px">Password</div>
        <input type="text" id="editPass" spellcheck="false" style="width:100%;margin-bottom:14px">
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="secondary" id="editCancel">Cancel</button>
          <button class="action" id="editSave">Save</button>
        </div>
      </div>
    </div>
  `;
  const script = `
    var data = { available: true, items: [], neverSave: [] };
    var revealed = {};
    var editingId = null;

    function load() {
      return window.internalAPI.getPasswords().then(function (d) {
        data = d || data;
        render();
      });
    }

    function render() {
      var warn = document.getElementById('warnBox');
      if (warn) warn.classList.toggle('pn-hide', !!data.available);

      var el = document.getElementById('list');
      var api = window.internalAPI;
      if (!data.items.length) {
        el.innerHTML = '<div class="empty">No saved passwords yet. Sign in on a website and Daybreak will offer to save it, or use "Add password" above.</div>';
      } else {
        el.innerHTML = data.items.map(function (it) {
          var shown = revealed[it.id] !== undefined;
          // Everything below is page-controlled (hosts and usernames come
          // from websites) — escaped before it enters markup. The revealed
          // password line starts empty and is filled with textContent after.
          return '<div class="p-row pw-page-row" data-filter data-pw-id="' + escapeHtml(it.id) + '" draggable="true">' +
            '<span class="drag-dots" title="Drag to reorder">&#8942;&#8942;</span>' +
            '<div class="p-main">' +
            '<div class="p-title">' + escapeHtml(it.host || it.origin) + '</div>' +
            '<div class="p-sub">' + escapeHtml(it.username || 'No username') + ' \\u00b7 saved ' + escapeHtml(new Date(it.createdAt).toLocaleDateString()) + '</div>' +
            '<div class="p-sub" data-pw="' + escapeHtml(it.id) + '">' + (shown ? '' : '\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022') + '</div>' +
            '</div>' +
            '<button class="icon-btn" data-act="reveal" data-id="' + escapeHtml(it.id) + '">' + (shown ? 'Hide' : 'Show') + '</button>' +
            '<button class="icon-btn" data-act="copy" data-id="' + escapeHtml(it.id) + '">Copy</button>' +
            '<button class="icon-btn" data-act="edit" data-id="' + escapeHtml(it.id) + '">Edit</button>' +
            '<button class="icon-btn" data-act="delete" data-id="' + escapeHtml(it.id) + '">Delete</button>' +
            '</div>';
        }).join('');
        // Filling by matching attributes (not by building a selector out of
        // the id) — an id from a hand-edited store can never turn into
        // selector markup this way. The reveal result is checked for being a
        // real, usable string: a non-string (or the "[object Object]"
        // fingerprint of an older build's corruption) renders as nothing
        // instead of showing the artifact.
        el.querySelectorAll('[data-pw]').forEach(function (span) {
          var id = span.getAttribute('data-pw');
          if (revealed[id]) api.revealPassword(id).then(function (pw) {
            span.textContent = (typeof pw === 'string' && pw !== '[object Object]') ? pw : '';
          });
        });
        el.querySelectorAll('button[data-act]').forEach(function (btn) {
          btn.addEventListener('click', function () { rowAction(btn.getAttribute('data-act'), btn.getAttribute('data-id')); });
        });
        // Drag-to-reorder: the drop sends the full new id order; entries are
        // stored in that order, which is also the fill menu's offer order.
        var dragEl = null;
        el.querySelectorAll('.pw-page-row').forEach(function (row) {
          row.addEventListener('dragstart', function (e) {
            dragEl = row;
            row.classList.add('row-dragging');
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* reorder works without it */ }
            }
          });
          row.addEventListener('dragend', function () {
            if (!dragEl) return;
            dragEl.classList.remove('row-dragging');
            dragEl = null;
            var ids = [];
            el.querySelectorAll('.pw-page-row').forEach(function (r) { ids.push(r.getAttribute('data-pw-id')); });
            api.reorderPasswords(ids).then(load);
          });
          row.addEventListener('dragover', function (e) {
            if (!dragEl || dragEl === row) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            var r = row.getBoundingClientRect();
            var before = e.clientY < r.top + r.height / 2;
            if (before) el.insertBefore(dragEl, row);
            else if (row.nextSibling !== dragEl) el.insertBefore(dragEl, row.nextSibling);
          });
        });
      }

      var blockedEl = document.getElementById('blockedList');
      if (!data.neverSave.length) {
        blockedEl.innerHTML = '<div class="empty">Nothing is on the never-save list</div>';
      } else {
        blockedEl.innerHTML = data.neverSave.map(function (h) {
          return '<div class="p-row" data-filter><div class="p-main"><div class="p-title">' + escapeHtml(h) + '</div></div>' +
            '<button class="icon-btn" data-host="' + escapeHtml(h) + '">Allow again</button></div>';
        }).join('');
        blockedEl.querySelectorAll('button[data-host]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            window.internalAPI.unblockSite(btn.getAttribute('data-host')).then(function () {
              showToast('Saving will be offered again on this site');
              load();
            });
          });
        });
      }
      panelFilter();
    }

    function rowAction(act, id) {
      var api = window.internalAPI;
      var item = data.items.find(function (x) { return x.id === id; });
      if (act === 'reveal') {
        if (revealed[id] !== undefined) { delete revealed[id]; render(); return; }
        revealed[id] = true;
        render();
      } else if (act === 'copy') {
        api.copyPassword(id).then(function () { showToast('Password copied to the clipboard'); });
      } else if (act === 'edit') {
        if (item) openEditor(item);
      } else if (act === 'delete') {
        if (!item) return;
        if (!window.confirm('Delete the saved password for ' + (item.host || item.origin) + '?')) return;
        api.deletePassword(id).then(function () {
          showToast('Password deleted');
          delete revealed[id];
          load();
        });
      }
    }

    // ---- add / edit dialog (same conventions as the tile editor) ----
    var backdrop = document.getElementById('pwBackdrop');
    function closeEditor() { backdrop.style.display = 'none'; editingId = null; }
    function openEditor(item) {
      editingId = item ? item.id : null;
      document.getElementById('pwEditorTitle').textContent = item ? 'Edit password' : 'Add password';
      document.getElementById('editOrigin').value = item ? (item.origin || item.host || '') : '';
      document.getElementById('editOrigin').disabled = !!item;
      document.getElementById('editUser').value = item ? (item.username || '') : '';
      document.getElementById('editPass').value = '';
      document.getElementById('editPass').placeholder = item ? 'Type the new password to replace the stored one' : '';
      backdrop.style.display = 'flex';
      (item ? document.getElementById('editUser') : document.getElementById('editOrigin')).focus();
    }
    function saveEditor() {
      var origin = document.getElementById('editOrigin').value.trim();
      var username = document.getElementById('editUser').value;
      var password = document.getElementById('editPass').value;
      var wasEdit = !!editingId;
      var call;
      if (wasEdit) {
        if (!password) { showToast('Type the password first'); return; }
        call = window.internalAPI.updatePassword(editingId, { username: username, password: password });
      } else {
        if (!origin) { showToast('The site is required'); return; }
        if (!password) { showToast('The password is required'); return; }
        call = window.internalAPI.addPassword({ origin: origin, username: username, password: password });
      }
      call.then(function (res) {
        if (res && res.ok === false) { showToast(res.error || 'Could not save the password'); return; }
        closeEditor();
        showToast(wasEdit ? 'Password updated' : 'Password saved');
        load();
      });
    }

    document.getElementById('addBtn').addEventListener('click', function () { openEditor(null); });
    document.getElementById('exportBtn').addEventListener('click', function () {
      if (!data.items.length) { showToast('No saved passwords to export'); return; }
      // The one export that leaves the app with readable secrets — always
      // behind this explicit warning, and the file carries the same note.
      if (!window.confirm('Export ' + data.items.length + ' password' + (data.items.length === 1 ? '' : 's') + '?\\n\\nThe file is written UNENCRYPTED — anyone who can read it can read your passwords. Keep it somewhere safe and delete it after importing.')) return;
      window.internalAPI.exportData('passwords').then(function (res) {
        if (res && res.ok) showToast('Exported ' + res.count + ' password' + (res.count === 1 ? '' : 's') + ' to ' + basename(res.path));
        else if (res && !res.canceled) showToast(res.error || 'Export failed');
      });
    });
    document.getElementById('importBtn').addEventListener('click', function () {
      window.internalAPI.importData('passwords').then(function (res) {
        if (res && res.ok) {
          showToast('Imported ' + res.imported + ' password' + (res.imported === 1 ? '' : 's') + (res.skipped ? ' (' + res.skipped + ' skipped)' : ''));
          load();
        } else if (res && !res.canceled) showToast(res.error || 'Import failed');
      });
    });
    document.getElementById('clearBtn').addEventListener('click', function () {
      if (!data.items.length) return;
      if (!window.confirm('Delete every saved password? This cannot be undone.')) return;
      revealed = {};
      window.internalAPI.clearPasswords().then(function () {
        showToast('All saved passwords deleted');
        load();
      });
    });
    document.getElementById('editCancel').addEventListener('click', closeEditor);
    document.getElementById('editSave').addEventListener('click', saveEditor);
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closeEditor(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && backdrop.style.display === 'flex') { e.preventDefault(); closeEditor(); }
    });
    ['editOrigin', 'editUser', 'editPass'].forEach(function (fid) {
      document.getElementById(fid).addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveEditor(); }
      });
    });

    // No bridge at all (page viewed outside Daybreak) throws synchronously —
    // the shells must still render instead of hanging on "Loading…".
    try {
      load().catch(function () { render(); });
    } catch (e) {
      render();
    }
  `;
  return panelShell({ title: 'Passwords', active: 'passwords', search: 'Search passwords', body: body, script: script });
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

// Live process metrics straight from Electron (app.getAppMetrics), matched
// to real tab titles where a process is one of our own tab renderers. Built
// with DOM APIs / textContent rather than innerHTML on purpose: tab titles
// and URLs are page-controlled strings, so they must never be parsed as
// markup.
function performancePage() {
  const body = `
    <section class="p-card" data-filtergroup>
      <div class="p-head"><h2>Performance</h2></div>
      <div class="p-lede">Live resource use for every Daybreak process, measured by Electron itself. Updates every two seconds.</div>
      <div id="summary" class="p-lede" style="padding-top:0"></div>
      <div id="rows"></div>
    </section>
    <div class="empty pn-hide" id="pnNoResults">No matching processes</div>
  `;
  const script = `
    function labelFor(m) {
      if (m.tab) return { title: m.tab.title || m.tab.url, sub: m.tab.url };
      var names = { Browser: "Main process", GPU: "GPU process", Utility: "Utility process", Tab: "Renderer (Daybreak UI or internal page)" };
      return { title: names[m.type] || m.type, sub: "" };
    }
    function refresh() {
      window.internalAPI.getMetrics().then(function (list) {
        list.sort(function (a, b) { return b.memoryMB - a.memoryMB; });
        var total = list.reduce(function (s, m) { return s + m.memoryMB; }, 0);
        var cpuTotal = list.reduce(function (s, m) { return s + m.cpuPercent; }, 0);
        document.getElementById("summary").textContent =
          list.length + " processes  \u00b7  " + total + " MB total  \u00b7  " + cpuTotal.toFixed(1) + "% CPU";
        // Built with DOM APIs / textContent rather than innerHTML on
        // purpose: tab titles and URLs are page-controlled strings, so
        // they must never be parsed as markup.
        var el = document.getElementById("rows");
        el.textContent = "";
        list.forEach(function (m) {
          var lbl = labelFor(m);
          var row = document.createElement("div");
          row.className = "p-row";
          row.setAttribute("data-filter", "");
          var main = document.createElement("div");
          main.className = "p-main";
          var t = document.createElement("div");
          t.className = "p-title";
          t.textContent = lbl.title;
          main.appendChild(t);
          if (lbl.sub) {
            var u = document.createElement("div");
            u.className = "p-sub";
            u.textContent = lbl.sub;
            main.appendChild(u);
          }
          var meta = document.createElement("span");
          meta.className = "p-meta";
          meta.style.whiteSpace = "nowrap";
          meta.textContent = m.memoryMB + " MB  \u00b7  " + m.cpuPercent.toFixed(1) + "% CPU  \u00b7  PID " + m.pid;
          row.appendChild(main);
          row.appendChild(meta);
          el.appendChild(row);
        });
        panelFilter();
      });
    }
    refresh();
    setInterval(refresh, 2000);
  `;
  return panelShell({ title: 'Performance', active: 'performance', search: 'Search processes', body: body, script: script });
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

module.exports = { newTabPage, bookmarksPage, historyPage, settingsPage, downloadsPage, passwordsPage, aboutPage, viewSourcePage, appsPage, performancePage, errorPage, APPS };

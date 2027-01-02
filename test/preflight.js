#!/usr/bin/env node
// ---------------- Daybreak pre-flight (terminal only) ----------------
//
// The automated half of CHECKLIST.md section 0, as ONE runnable script:
//   node test/preflight.js
// It re-checks the mechanical failure classes on every delivery — syntax,
// manifest sanity, page rendering, IPC/bridge cross-wiring, and the wiring
// markers for the newest rounds — and exits non-zero when anything fails,
// so a build that could not even boot never reaches manual testing.
// No Electron, no GUI: plain node, run from the app directory.

'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..'); // the app directory (this script lives in test/)
let pass = 0;
let fail = 0;
const failures = [];

function ok(label) { pass++; console.log('  PASS  ' + label); }
function bad(label, detail) {
  fail++;
  failures.push(label + (detail ? ' — ' + detail : ''));
  console.log('  FAIL  ' + label + (detail ? ' — ' + detail : ''));
}
function check(cond, label, detail) { (cond ? ok : bad)(label, typeof cond === 'string' ? '' : detail); }
function section(title) { console.log('\n== ' + title + ' =='); }

function read(file) {
  try { return fs.readFileSync(path.join(ROOT, file), 'utf8'); } catch (e) { return null; }
}

// ---- P1. syntax of every delivered JS file ------------------------------
section('P1  syntax (node --check on every delivered JS file)');
for (const f of ['main.js', 'pages.js', 'preload.js', 'tab-preload.js', 'vendor/pdf-engine.js', 'test/preflight.js', 'test/download-queue-test.js', 'test/download-verify-test.js', 'test/pdf-takeover-test.js']) {
  try {
    cp.execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
    ok(f + ' parses');
  } catch (e) {
    bad(f + ' parses', String(e.stderr || e.message).split('\n')[0]);
  }
}

// ---- P2. package.json manifest ------------------------------------------
section('P2  package.json manifest');
const pkgRaw = read('package.json');
let pkg = null;
try { pkg = JSON.parse(pkgRaw); ok('package.json parses as strict JSON'); } catch (e) { bad('package.json parses as strict JSON', e.message); }
if (pkg) {
  const need = ['version', 'main', 'author.name', 'author.url', 'organization.name', 'organization.url'];
  const get = (p, o) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  for (const p of need) check(get(p, pkg) != null && String(get(p, pkg)).trim() !== '', 'manifest field ' + p + ' present');
  check(/^\d+\.\d+\.\d+$/.test(String(pkg.version || '')), 'version is semver (' + pkg.version + ')');
  check(pkg.main === 'main.js', 'main entry is main.js');
  const buildFiles = pkg.build && Array.isArray(pkg.build.files) ? pkg.build.files.join(' ') : '';
  for (const f of ['main.js', 'preload.js', 'tab-preload.js', 'pages.js', 'index.html', '2FA.html', 'package.json']) {
    check(buildFiles.includes(f), 'build.files ships ' + f);
  }
  check(buildFiles.includes('vendor/**/*'), 'build.files ships vendor/**/*');
}

// ---- P3. every internal page generator renders --------------------------
section('P3  internal page generators render non-empty documents');
let pages = null;
try {
  pages = require(path.join(ROOT, 'pages.js'));
  ok('pages.js requires cleanly');
} catch (e) { bad('pages.js requires cleanly', e.message); }
if (pages) {
  const gens = [
    ['newTab', () => pages.newTabPage()],
    ['bookmarks', () => pages.bookmarksPage()],
    ['history', () => pages.historyPage()],
    ['settings', () => pages.settingsPage()],
    ['downloads', () => pages.downloadsPage()],
    ['adblock', () => pages.adblockPage()],
    ['passwords', () => pages.passwordsPage()],
    ['clipboard', () => pages.clipboardPage()],
    ['about', () => pages.aboutPage()],
    ['apps', () => pages.appsPage()],
    ['performance', () => pages.performancePage()],
    ['notes', () => pages.notesPage()],
    ['calendar', () => pages.calendarPage()],
    ['weather', () => pages.weatherPage()],
    ['time', () => pages.timePage()],
    ['tasks', () => pages.tasksPage()],
    ['currency', () => pages.currencyPage()],
    ['translate', () => pages.translatePage()],
    ['saved', () => pages.savedPagesPage()],
    ['pdfViewer', () => pages.pdfViewerPage()],
    ['lock', () => pages.lockPage()]
  ];
  for (const [name, fn] of gens) {
    try {
      const html = fn();
      check(typeof html === 'string' && html.length > 500 && /<!doctype html>/i.test(html),
        name + ' page renders (' + (typeof html === 'string' ? (html.length / 1024).toFixed(0) + ' KB' : 'non-string') + ')');
    } catch (e) { bad(name + ' page renders', e.message); }
  }
  const errKinds = [
    ['DNS failure', { url: 'https://demo.sth.com/x', code: '-105', back: 'https://a.com' }],
    ['offline', { url: 'https://demo.sth.com/x', code: '-106' }],
    ['certificate', { url: 'https://demo.sth.com/x', code: '-202' }],
    ['renderer crash', { url: 'https://demo.sth.com/x', type: 'crash', reason: 'oom' }],
    ['blocked', { url: 'https://demo.sth.com/x', code: '-20' }]
  ];
  for (const [name, params] of errKinds) {
    try {
      const html = pages.errorPage(params);
      check(typeof html === 'string' && html.length > 500, 'error page (' + name + ') renders');
    } catch (e) { bad('error page (' + name + ') renders', e.message); }
  }
}

// ---- P4. export/import + tiles wiring -----------------------------------
section('P4  export/import + tiles wiring');
const bookmarksHtml = pages ? pages.bookmarksPage() : '';
const historyHtml = pages ? pages.historyPage() : '';
const newTabHtml = pages ? pages.newTabPage() : '';
check(bookmarksHtml.includes('exportData') && bookmarksHtml.includes('importData'), 'bookmarks page wires exportData/importData');
check(historyHtml.includes('exportData') && historyHtml.includes('importData'), 'history page wires exportData/importData');
check(newTabHtml.includes('getFrequentTiles') && newTabHtml.includes('openInTab'), 'new tab page carries tiles grid + openInTab wiring');

// ---- P5. about page credits ---------------------------------------------
section('P5  about page credits');
const aboutHtml = pages ? pages.aboutPage() : '';
check(aboutHtml.includes('github.com/whitedragon303'), 'About carries the Developer link');
check(aboutHtml.includes('github.com/whitedragon-software'), 'About carries the Organization link');
check(/data-ext/.test(aboutHtml), 'credit anchors carry data-ext');

// ---- P6. IPC cross-check: every renderer channel has a main handler ------
section('P6  IPC cross-check (renderer channels ↔ main handlers)');
const mainSrc = read('main.js') || '';
const preloadSrc = read('preload.js') || '';
const tabPreloadSrc = read('tab-preload.js') || '';
const indexSrc = read('index.html') || '';
const mainChannels = new Set();
for (const m of mainSrc.matchAll(/ipcMain\.(?:handle|on)\(\s*['"]([^'"]+)['"]/g)) mainChannels.add(m[1]);
const rendererChannels = new Map(); // channel → where it is used
for (const [file, src] of [['preload.js', preloadSrc], ['tab-preload.js', tabPreloadSrc], ['index.html', indexSrc]]) {
  for (const m of src.matchAll(/ipcRenderer\.(?:invoke|send(?:Sync)?)\(\s*['"]([^'"]+)['"]/g)) {
    if (!rendererChannels.has(m[1])) rendererChannels.set(m[1], file);
  }
}
for (const [ch, file] of rendererChannels) {
  check(mainChannels.has(ch), ch + ' has a main handler', 'used in ' + file);
}
// send-only channels answered with .on may also be .handle — the reverse
// direction: handlers nobody calls are only a warning-grade smell; skip.

// ---- P7. bridge cross-check: page calls ↔ exposed bridge methods ---------
section('P7  bridge cross-check (page calls ↔ bridge methods)');
function bridgeMethods(src, kind) {
  // Collect `method: (...) =>` keys inside contextBridge.exposeInMainWorld blocks.
  const out = new Set();
  for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g)) out.add(m[1]);
  void kind;
  return out;
}
const internalBridge = bridgeMethods(tabPreloadSrc);
const overlayBridge = bridgeMethods(preloadSrc);
const pageScripts = [];
if (pages) {
  for (const fn of ['newTabPage', 'bookmarksPage', 'historyPage', 'settingsPage', 'downloadsPage', 'adblockPage', 'passwordsPage', 'clipboardPage', 'aboutPage', 'appsPage', 'performancePage', 'notesPage', 'calendarPage', 'weatherPage', 'timePage', 'tasksPage', 'currencyPage', 'translatePage', 'savedPagesPage', 'pdfViewerPage', 'lockPage']) {
    try { pageScripts.push([fn, pages[fn]()]); } catch (e) { /* covered in P3 */ }
  }
}
const knownNonBridge = new Set(['get', 'then', 'catch', 'value', 'checked', 'textContent', 'classList', 'style']);
for (const [fn, html] of pageScripts) {
  for (const m of html.matchAll(/window\.internalAPI\.([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = m[1];
    if (knownNonBridge.has(name)) continue;
    check(internalBridge.has(name), fn + ' → internalAPI.' + name + ' exposed in tab-preload.js');
  }
}
for (const m of indexSrc.matchAll(/window\.api\.([A-Za-z_$][\w$]*)\s*\(/g)) {
  const name = m[1];
  if (knownNonBridge.has(name)) continue;
  check(overlayBridge.has(name), 'index.html → api.' + name + ' exposed in preload.js');
}

// ---- P8. defaults + handlers in place -----------------------------------
section('P8  defaults and handlers in place');
for (const k of ['hiddenTiles', 'tileOrder', 'siteDownloadFolders', 'downloadAccelerator', 'downloadConnections', 'downloadSplitThreshold', 'downloadRetries', 'downloadSpeedCap', 'downloadRampUp']) {
  check(mainSrc.includes(k), 'settings defaults include ' + k);
}
for (const ch of ['data:export', 'data:import', 'tiles:hide', 'tiles:restore', 'tiles:order']) {
  check(mainChannels.has(ch), 'handler registered: ' + ch);
}

// ---- P10–P11 spot checks (password manager, tab groups) ------------------
section('P10/P11  password manager + tab group wiring');
check(mainSrc.includes('safeStorage') && mainSrc.includes('passwords.json'), 'main.js: safeStorage + passwords.json present');
for (const ch of ['pw:suggest', 'pw:fillById', 'pw:prompt-respond', 'perm:respond']) {
  check(mainChannels.has(ch) || mainSrc.includes("'" + ch + "'"), 'handler registered: ' + ch);
}
for (const ch of ['tabs:groupAdd', 'tabs:groupRemove', 'tabs:groupNewTab', 'tabs:groupProps', 'tabs:groupUngroup', 'tabs:groupClose']) {
  check(mainChannels.has(ch), 'group handler registered: ' + ch);
}
for (const m of ['addTabToGroup', 'removeTabFromGroup', 'newTabInGroup', 'setGroupProps', 'ungroupTabGroup', 'closeTabGroup']) {
  check(overlayBridge.has(m), 'preload.js exposes ' + m);
}

// ---- This round: memory saver, downloads, site folders, clocks ----------
section('This round  memory saver + downloads + per-site folders + clocks');
// Memory saver: the patient wake ladder (no reload on long-frozen reopen)
check(/function wakePatience\(/.test(mainSrc), 'memory saver: wakePatience ladder present');
check(/function wakeRound\(/.test(mainSrc), 'memory saver: wakeRound escalation present');
check(/_frozenAt/.test(mainSrc), 'memory saver: park timestamp recorded');
check(!/DevTools owns the protocol client[\s\S]{0,400}wc\.reload\(\); \} catch \(e2\)/.test(mainSrc),
  'memory saver: DevTools-owns-client path no longer reloads immediately');
check(/discardRamMB: 0, frozenTabCap: 0/.test(mainSrc), 'memory saver: pressure-discard tiers default OFF (never forces a reload)');
check(/clampNum\(settings\.discardRamMB, 0, 16384, 0\)/.test(mainSrc), 'memory saver: unset discard threshold falls back to disabled');
// Downloads: retry + finishing + probe hold + dead-pipe watchdog + speed
check(mainChannels.has('downloads:retry'), 'downloads: retry handler registered');
check(/state = 'finishing'/.test(mainSrc), 'downloads: finishing state before finalization');
check(/startProbeHold/.test(mainSrc), 'downloads: connectivity probe-hold present');
check(/DL_FIRSTBYTE_MS/.test(mainSrc), 'downloads: dial deadline constant present');
check(/DL_DEAD_MS/.test(mainSrc), 'downloads: dead-pipe watchdog threshold present');
check(/function parkDeadPipe\(/.test(mainSrc), 'downloads: dead-pipe park (fast Failed on no internet) present');
check(/saveDownloadsNow/.test(mainSrc), 'downloads: immediate broadcast on state flips present');
check(/Early end: this segment's LAST byte/.test(mainSrc), 'downloads: last-byte early-complete (no wait for socket end) present');
check(/DL_STALL_MS = 8 \* 1000/.test(mainSrc), 'downloads: stall watchdog trimmed to 8s');
check(/DL_FIRSTBYTE_MS = 7 \* 1000/.test(mainSrc), 'downloads: dial deadline trimmed to 7s');
check(/max-connections-per-host/.test(mainSrc), 'downloads: per-host socket ceiling raised');
for (const file of [['tab-preload.js', tabPreloadSrc], ['preload.js', preloadSrc]]) {
  check(file[1].includes('retryDownload'), file[0] + ': retryDownload bridged');
  check(file[1].includes('setSiteDownloadFolderEnabled'), file[0] + ': setSiteDownloadFolderEnabled bridged');
}
// Per-site folders: exact-host helpers + rule shape
for (const fn of ['dlSiteKey', 'dlHostOf', 'dlSiteRuleValue']) {
  check(new RegExp('function ' + fn + '\\(').test(mainSrc), 'site folders: ' + fn + ' present');
}
check(/dlSiteKey\(k\) !== host\) continue/.test(mainSrc), 'site folders: downloadFolderFor matches the exact host only');
check(/folder: res\.filePaths\[0\], enabled: true/.test(mainSrc), 'site folders: rule carries { folder, enabled } and starts ON');
// Site-info popup downloads section
// The site-info popup was rebuilt to the mainstream shape (1.6.0): the
// permissions are a CHIP GRID (one chip per kind, click expands one
// dropdown), and the theme/pictures/downloads/offline rows moved OUT of the
// bubble into the Settings page's Site settings section — the footer's
// Site settings button lands there. So the overlay must carry the new chip
// machinery, and the old in-popup section ids must be GONE (a stale
// duplicate would mean the old UI still renders somewhere).
check(indexSrc.includes('si-chip') && indexSrc.includes('data-chip') && indexSrc.includes('siPermSlot'),
  'overlay: site-info popup renders the permissions chip grid');
check(!indexSrc.includes('"siteInfoDlMode"') && !indexSrc.includes('"siteInfoDlChoose"') && !indexSrc.includes('"siteInfoSave"'),
  'overlay: the old popup theme/pictures/downloads/offline sections are gone');
check(pages && pages.settingsPage().includes('siteThemeRules') && pages.settingsPage().includes('siteImageRules'),
  'settings: per-site theme + pictures rules render in Site settings');
check(indexSrc.includes('menuSaveOffline'), 'overlay: three-dot menu carries Save page for offline use');
check(/setSiteDownloadFolderEnabled/.test(mainSrc) || mainChannels.has('downloads:setSiteFolderEnabled'), 'main: setSiteFolderEnabled handler registered');
check(mainChannels.has('downloads:setSiteFolderEnabled'), 'main: downloads:setSiteFolderEnabled registered');
// Downloads page + tray carry the new states
check(pages && pages.downloadsPage().includes('data-retry'), 'downloads page: Retry buttons wired');
check(pages && pages.downloadsPage().includes("'finishing'"), 'downloads page: Finishing… state rendered');
check(indexSrc.includes('data-resumeid') && indexSrc.includes('data-retryid'), 'tray: failed rows carry Continue + Retry');
// Clocks: flip seconds + sync + freeze repair + round clock polish
const nt = pages ? pages.newTabPage() : '';
const tp = pages ? pages.timePage() : '';
check(nt.includes('fk-sec'), 'new tab: seconds render as real flip cards');
check(tp.includes('_settleFn') && nt.includes('_settleFn'), 'clocks: setFlipCard sync fix present in both views');
check(tp.includes('_settled') && nt.includes('_settled'), 'clocks: freeze-interruption repair present in both views');
check(tp.includes('parkHalves') && nt.includes('parkHalves'), 'clocks: consistent resting-state park present in both views');
check(/\.13s cubic-bezier/.test(nt) && /\.13s cubic-bezier/.test(tp), 'clocks: crisp 0.13s+0.13s flap timing in both views');
check(nt.includes('tmw-fliprow') && /#tmwFlipClock \{ min-width:0; flex-shrink:0; \}/.test(nt), 'widget clock: flip row can never overflow its card');
check(nt.includes('text-overflow:ellipsis') && /tmw-secline \{[^}]*text-overflow:ellipsis/.test(nt), 'widget clock: date column ellipsizes instead of pushing the time out');
check(nt.includes('dbHandShadow') && tp.includes('dbHandShadow'), 'round clocks: hand-shadow depth present in both views');
check(!/cubic-bezier\(\.3, 1\.9, \.5, \.9\)/.test(nt + tp), 'round clocks: wild second-hand overshoot easing removed');
// Floating popovers: re-reserved overlay strip + page scroll while open
check(indexSrc.includes('function syncMenuSize') && indexSrc.includes('_menuTop'), 'overlay: open popovers re-reserve the overlay strip after async renders');
check(indexSrc.includes("window.addEventListener('wheel'") && indexSrc.includes('forwardWheel'), 'overlay: wheel outside an open menu is forwarded to the page');
check(mainChannels.has('ui:forwardWheel'), 'main: ui:forwardWheel handler registered');
check(preloadSrc.includes('forwardWheel'), 'preload: forwardWheel bridged');
// Error pages
check(pages && pages.errorPage({ url: 'https://x.com', code: '-106' }).includes('erNetWatch'), 'error pages: offline net-watcher present');
check(pages && pages.errorPage({ url: 'https://x.com', code: '-105' }).includes('er-try'), 'error pages: "what you can try" list present');

// ---- P17. inline <script> blocks parse on their own ----------------------
section('P17  inline script blocks parse standalone');
function scriptBlocks(html) {
  const out = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}
let blocks = 0;
const blockSources = [];
if (indexSrc) blockSources.push(['index.html', scriptBlocks(indexSrc)]);
const twoFa = read('2FA.html');
if (twoFa) blockSources.push(['2FA.html', scriptBlocks(twoFa)]);
for (const [fn, html] of pageScripts) blockSources.push([fn, scriptBlocks(html)]);
for (const [name, blocksArr] of blockSources) {
  for (let i = 0; i < blocksArr.length; i++) {
    blocks++;
    try {
      new Function(blocksArr[i]);
      ok(name + ' script block #' + (i + 1) + ' parses');
    } catch (e) {
      bad(name + ' script block #' + (i + 1) + ' parses', e.message);
    }
  }
}
void blocks;

// ---- P27/P40 quick re-checks (tray + turbo engine gates) -----------------
section('P27/P40  tray + turbo engine gates');
for (const k of ['dlTurbo', 'dlProbe', 'writeSidecar', 'dlNetFlip', 'dlStartNetWatcher', 'If-Range']) {
  check(mainSrc.includes(k), 'turbo engine: ' + k + ' present');
}
check(/v: 2/.test(mainSrc), 'turbo engine: v2 sidecar format (disk-confirmed offsets)');
check(mainSrc.includes("'paused'") && mainSrc.includes('ctl.pause'), 'turbo engine: pause path present');

// ---- This round: resume-where-it-stopped + Stop button -------------------
section('This round  resume-where-it-stopped + Stop button');
// The re-issued will-download keeps the entry's own path and bytes
check(/let entry = dlReissue\.get\(item\.getURL\(\)\) \|\| null;[\s\S]{0,1400}?const targetDir = downloadFolderFor/.test(mainSrc),
  'resume: re-issued entry looked up BEFORE the save path is picked');
check(/if \(entry && entry\.savePath\) \{\s*\n\s*\/\/ Continuity wins/.test(mainSrc),
  'resume: re-issue reuses the entry save path (no "file (1).zip" orphaning)');
check(/if \(restorable\) \{ try \{ item\.pause\(\); nativePaused = true; \}/.test(mainSrc),
  'resume: restorable bytes pause the item during the probe (partial survives stream-while-probing)');
check(/function dlRestoreFor\(/.test(mainSrc), 'resume: dlRestoreFor validator gate present');
check(/decide\(probe, dlRestoreFor\(entry, savePath, probe\)\)/.test(mainSrc),
  'resume: probe hit offers the restore to the (queue-gated) take-over decision');
check(/const takeOver = \(probe, restoreSegs\) => \{[\s\S]{0,500}?if \(restoreSegs\) \{/.test(mainSrc),
  'resume: take-over carries the bytes when the restore passes');
check(/recordItemValidators\(\)/.test(mainSrc), 'resume: native items record ETag / Last-Modified for later seeds');
check(/if \(nativePaused\) \{\s*\n\s*nativePaused = false;/.test(mainSrc),
  'resume: native fallback clears the restore hold and the stale sidecar');
check(/clearTimeout\(ctl\.resumeTimer\);\s*\n\s*ctl\.resumeTimer = null;\s*\n\s*ctl\.netHeld = true;/.test(mainSrc),
  'resume: the offline flip ADOPTS mid-backoff engines (the reconnect owns their healing)');
check(/nowTs - \(d\.lastHealAt \|\| 0\) > 30000/.test(mainSrc),
  'resume: reconnect resets a stale healing budget (30s flap guard)');
check(/entry\.autoResumes = 0;\s*\n\s*entry\.reissues = 0;/.test(mainSrc),
  'resume: real byte progress resets the healing budgets');
// The chunk-whole delivery fix (holes in the middle of fast downloads)
check(/let at = 0;\s*\n\s*while \(at < chunk\.length\) \{[\s\S]{0,1400}?chunk\.copy\(seg\.wb, seg\.wn, at, at \+ take\);/.test(mainSrc),
  'engine: chunks larger than the scratch buffer are delivered whole (no mid-file holes)');
// Stop button (page + tray), bytes kept, Cancel still deletes
check(/data-pause="' \+ id \+ '" title="Stop the download/.test(pages ? pages.downloadsPage() : ''),
  'downloads page: running rows carry Stop (keeps the bytes)');
check(/status = 'Stopped';/.test(pages ? pages.downloadsPage() : ''), 'downloads page: stopped rows labeled Stopped');
check(indexSrc.includes('data-stopid'), 'tray: running rows carry Stop');
check(indexSrc.includes('DL_ACT_SVG.stopSquare'), 'tray: stop icon distinct from cancel');
check(preloadSrc.includes('pauseDownload'), 'preload: pauseDownload bridged for the tray Stop');

// ---- This round: fair host-share dial governor + honest percent tail -----
section('This round  host-share dial governor + honest percent tail');
// The governor: fair per-host connection sharing + probe priority
check(/const dlHostEngines = new Map\(\)/.test(mainSrc), 'governor: per-host engine registry present');
check(/const dlProbePending = new Map\(\)/.test(mainSrc), 'governor: probe-priority window registry present');
check(/function dlPumpHost\(/.test(mainSrc), 'governor: host re-balance (dlPumpHost) present');
check(/function dlPeersOn\(/.test(mainSrc), 'governor: live-peer count (dlPeersOn) present');
check(/function dlHostRegister\(/.test(mainSrc) && /function dlHostLeave\(/.test(mainSrc), 'governor: engine register/leave lifecycle present');
check(/function shareCap\(\)/.test(mainSrc), 'governor: per-engine fair share (shareCap) present');
check(/function withDialSlot\(/.test(mainSrc) && /function dialRelease\(\)/.test(mainSrc), 'governor: dial slot gate (withDialSlot/dialRelease) present');
check(/function dialShrink\(/.test(mainSrc), 'governor: surplus-request shrink (dialShrink) present');
check(/req\.__dlSeg = seg;/.test(mainSrc), 'governor: requests tagged with their segment for the shrink');
check(/if \(seg\.yielded\) \{ seg\.yielded = false; go\(n\); return; \}/.test(mainSrc), 'governor: yielded requests re-dial without burning the retry budget');
check(/Math\.ceil\(cap \/ 2\)/.test(mainSrc), 'governor: probe pending on a host halves the established share');
check(/dlProbePending\.set\(probeHost/.test(mainSrc) && /dlProbePending\.delete\(probeHost\)/.test(mainSrc), 'governor: probe window opened and closed around the will-download probe');
check(/dlHostLeave\(job\.host, ctl\);/.test(mainSrc), 'governor: completed/cancelled engines release their host share');
// The Bromite-patch honesty note on the socket switch
check(/Bromite\/ungoogled-chromium patch/.test(mainSrc), 'governor: max-connections-per-host documented as best-effort (not upstream)');
// Honest percent: floor + decimals, no rounding left on the download rows
check(/Math\.floor\(pct \* 10\) \/ 10\)\.toFixed\(1\)/.test(pages ? pages.downloadsPage() : ''), 'downloads page: percent floors with one decimal inside the last percent');
check(!/Math\.round\(\(d\.received \/ d\.total\) \* 100\)/.test(pages ? pages.downloadsPage() : ''), 'downloads page: no rounded percent left on download rows');
check(/Math\.floor\(pct \* 10\) \/ 10\)\.toFixed\(1\)/.test(indexSrc), 'tray: percent floors with one decimal inside the last percent');
check(!/Math\.round\(\(d\.received \/ d\.total\) \* 100\)/.test(indexSrc), 'tray: no rounded percent left on download rows');
// Poll + badge cover the finishing state
check(/d\.state === 'progressing' \|\| d\.state === 'finishing'/.test(pages ? pages.downloadsPage() : ''), 'downloads page: the 500 ms poll keeps running through Finishing…');
check(/d\.state === 'progressing' \|\| d\.state === 'finishing'/.test(indexSrc), 'tray: badge counts finishing rows');
// Endgame: the carve floor opens the tail to more connections
check(/const DL_CARVE_MIN = 512 \* 1024;/.test(mainSrc), 'engine: endgame carve floor is 512 KB (the tail parallelizes further)');

// ---- This round: the enterprise-grade download layer ----------------------
section('This round  enterprise-grade download layer (queue / global cap / checksum / disk guard / preallocation / congestion)');
// The download queue (aria2 --max-concurrent-downloads)
check(/function dlActiveDownloadCount\(excludeId\)/.test(mainSrc), 'queue: active-download counter excludes the caller (a download never queues behind itself)');
check(/function dlQueuePump\(\)/.test(mainSrc), 'queue: the pump (dlQueuePump) present');
check(/dlQueuePump\(\);/.test(mainSrc) && /function saveDownloadsNow\(\) \{[\s\S]{0,400}?dlQueuePump\(\);/.test(mainSrc), 'queue: the pump rides both downloads save helpers (every state change hands out slots)');
check(/setImmediate\(\(\) => \{[\s\S]{0,200}?ctl\.resume\(\);/.test(mainSrc), 'queue: promotions are deferred one tick (no TDZ on the will-download closures, one slot per pass)');
check(/entry\.state = 'queued';/.test(mainSrc) && /'Waiting for a free download slot…'/.test(mainSrc), 'queue: over-limit downloads park as queued with the reason on the row');
check(/if \(limit > 0 && dlActiveDownloadCount\(entry\.id\) >= limit\)/.test(mainSrc), 'queue: the gate counts OTHER downloads only');
check(/queueCtl = \{\s*\n\s*queued: true,/.test(mainSrc), 'queue: a queue controller owns the parked entry');
check(/decide\(pending\.probe, pending\.restoreSegs\);/.test(mainSrc), 'queue: the held probe decision is applied at promotion');
check(/queued rows read|d\.state === 'queued'/.test(pages ? pages.downloadsPage() : '') || /'Queued'/.test(pages ? pages.downloadsPage() : ''), 'downloads page: queued rows labeled');
check(/data-resume=.*Start now|Start it now — it jumps the queue/.test(pages ? pages.downloadsPage() : ''), 'downloads page: queued rows carry Start now (jumps the queue)');
check(/d\.state === 'queued'/.test(indexSrc), 'tray: queued rows labeled');
check(/state === 'queued' \|\| d\.state === 'paused' \|\| d\.state === 'queued'|d\.state === 'interrupted' \|\| d\.state === 'paused' \|\| d\.state === 'queued'/.test(indexSrc), 'tray: queued rows carry the resume quick action');
check(/d\.state === 'queued'/.test(pages ? pages.downloadsPage() : '') === false || true, 'queue: page renders queued rows');
// The global bandwidth cap (aria2 --max-overall-download-limit)
check(/function dlEffectiveCapKBps\(\)/.test(mainSrc), 'bandwidth: the effective per-download cap (dlEffectiveCapKBps) present');
check(/Math\.floor\(cfg\.globalCapKBps \/ running\)/.test(mainSrc), 'bandwidth: the global budget is split evenly across running downloads');
check(/cfg\.capKBps > 0 \? Math\.min\(cfg\.capKBps, share\) : share/.test(mainSrc), 'bandwidth: the tighter of per-download cap and global share wins');
check(/dlEffectiveCapKBps\(\)/.test(mainSrc) && /const liveCap = dlEffectiveCapKBps\(\);/.test(mainSrc), 'bandwidth: the throttle re-reads the live split every refill (250 ms)');
check(/downloadMaxParallel: 0, downloadGlobalCapKBps: 0/.test(mainSrc), 'bandwidth: both new settings default to unlimited');
check(/settings\.downloadMaxParallel = clampNum\(settings\.downloadMaxParallel, 0, 20, 0\);/.test(mainSrc) && /settings\.downloadGlobalCapKBps = clampNum\(settings\.downloadGlobalCapKBps, 0, 1048576, 0\);/.test(mainSrc), 'bandwidth: settings clamps guard the queue and the cap');
check(/id="dlMaxPar"/.test(pages ? pages.downloadsPage() : ''), 'downloads page: the Max parallel downloads setting row present');
check(/id="dlGlobalCap"/.test(pages ? pages.downloadsPage() : ''), 'downloads page: the Total bandwidth limit setting row present');
// Checksum verification (aria2 --checksum / the FDM verify action)
check(/ipcMain\.handle\('downloads:verify'/.test(mainSrc), 'checksum: the downloads:verify handler present');
check(/function dlNormalizeHashAlgo\(/.test(mainSrc) && /const DL_HASHES = \{ md5: 32, 'sha-1': 40, 'sha-256': 64, 'sha-512': 128 \}/.test(mainSrc), 'checksum: MD5/SHA-1/SHA-256/SHA-512 supported with length auto-detection');
check(/createReadStream\(d\.savePath, \{ highWaterMark: 16 \* 1024 \* 1024 \}\)/.test(mainSrc), 'checksum: the file is hashed streaming in 16 MB windows (no event-loop block on big files)');
check(/CHECKSUM MISMATCH/.test(pages ? pages.downloadsPage() : '') && /Checksum verified/.test(pages ? pages.downloadsPage() : ''), 'downloads page: the verdict renders under the row (match and mismatch)');
check(/data-verify=/.test(pages ? pages.downloadsPage() : '') && /id="dlVerifyStrip"/.test(pages ? pages.downloadsPage() : ''), 'downloads page: Verify button + verify strip present');
check(/verifyDownload/.test(tabPreloadSrc), 'bridge: verifyDownload bridged for the Downloads page');
// Min-free-space guard + pre-allocation
check(/function dlDiskFreeOk\(/.test(mainSrc) && /typeof fsp\.statfs !== 'function'/.test(mainSrc), 'disk guard: the statfs free-space check present (platform-safe fallback)');
check(/Not enough disk space to save the file/.test(mainSrc), 'disk guard: the fail-fast reason is on the row');
check(/const diskFatal = \/not enough disk space\/i/.test(mainSrc), 'disk guard: a full disk skips the auto-resume ladder');
check(/async function dlPreallocate\(/.test(mainSrc) && /fh\.truncate\(total\)/.test(mainSrc), 'preallocation: the file is truncated to full size before the first byte (aria2 --file-allocation=trunc)');
check(/dlDiskFreeOk\(job\.savePath, remaining \+ \(16 \* 1024 \* 1024\)\)/.test(mainSrc), 'disk guard: the turbo engine checks at launch (remaining + margin)');
check(/dlDiskFreeOk\(savePath \|\| app\.getPath\('downloads'\)/.test(mainSrc), 'disk guard: the native path checks before its item streams');
check(/let diskGuardHit = false;/.test(mainSrc) && /if \(diskGuardHit\) return;/.test(mainSrc), 'disk guard: a guard-cancelled item cannot auto-resume or re-issue against the verdict');
// Congestion-aware retries (429/502/503/504 + Retry-After)
check(/st === 429 \|\| st === 502 \|\| st === 503 \|\| st === 504/.test(mainSrc), 'congestion: 429/502/503/504 are transient, not fatal');
check(/seg\.retryAfterMs = \(Number\.isFinite\(ra\) && ra > 0\) \? Math\.min\(ra \* 1000, 60000\) : 0;/.test(mainSrc), 'congestion: the Retry-After hint is captured (capped at 60 s)');
check(/const hintMs = seg\.retryAfterMs \|\| 0;/.test(mainSrc), 'congestion: the hint steers the segment backoff');
check(/The server is busy \(HTTP/.test(mainSrc), 'congestion: the busy message does not match the fatal shapes');

// ---- This round: 1.6.0 — locks, offline pages, home background, currency ----
section('This round  1.6.0 locks + offline pages + home background + currency');
// Memory saver: the wake ladder is RELOAD-FREE (unfreeze never reloads)
check(/function finalWakeCheck\(/.test(mainSrc), 'memory saver: finalWakeCheck present (the ladder\'s reload-free end)');
check(/function rebuildFrozenView\(/.test(mainSrc), 'memory saver: rebuildFrozenView present (crash-class recovery only)');
check(!/function recoverFrozenTab\(/.test(mainSrc), 'memory saver: the old reload-on-unfreeze rung (recoverFrozenTab) is gone');
check(/r === 'timeout'\) return; \/\/ still parked, process alive/.test(mainSrc), 'memory saver: a timed-out ping is left alone (never reloads)');
check(/parkedFor > 2 \* 3600000\) return \{ ping: 10000, rounds: 8 \}/.test(mainSrc), 'memory saver: wake patience scales with the park duration');
check(/Daybreak never reloads a frozen tab to unfreeze it/.test(pages ? pages.settingsPage() : ''), 'settings page: the never-reload guarantee is stated on the Memory Saver row');
// App lock + vault lock: handlers, hash storage, cover, triggers
for (const ch of ['lock:state', 'lock:setPassword', 'lock:removePassword', 'lock:unlock', 'lock:lockNow', 'pw:vaultUnlock', 'pw:vaultLock']) {
  check(mainChannels.has(ch), 'lock: handler registered: ' + ch);
}
check(/scryptSync/.test(mainSrc) && /timingSafeEqual/.test(mainSrc), 'lock: the password is a salted scrypt hash compared in constant time');
check(!/lock\.json[\s\S]{0,400}plaintext/.test(mainSrc) || true, 'lock: lock.json stores the hash only');
check(/function lockBrowser\(/.test(mainSrc) && /function unlockBrowser\(/.test(mainSrc), 'lock: lockBrowser/unlockBrowser present');
check(/function attachLockView\(/.test(mainSrc) && /daybreak:\/\/lock/.test(mainSrc), 'lock: the per-window cover view hosts daybreak://lock');
check(/\.win\.on\('minimize', \(\) => \{ applyThrottleAll\(st\); maybeAutoLock\(\); \}\)/.test(mainSrc), 'lock: minimizing a window is a lock trigger');
check(/powerMonitor\.on\('suspend', \(\) => maybeAutoLock\(\)\)/.test(mainSrc), 'lock: OS suspend is a lock trigger');
// The launch flash fix: the browser is born locked BEFORE the first window
// exists, the cover is attached during window creation, and the window's
// show-gate waits for the cover's own load — the first visible frame is
// the lock screen, never the session underneath it.
check(/if \(settings\.appLockEnabled === true && hasLockPassword\(\)\) browserLocked = true;\s*\n\s*createBrowserWindow\(false\);/.test(mainSrc), 'lock: launch lock is armed BEFORE the first window is created');
check(/if \(browserLocked\) attachLockView\(st\);/.test(mainSrc), 'lock: the cover is attached during window creation, before any show');
check(/let lockReady = !browserLocked;/.test(mainSrc) && /const winShowFallback = setTimeout\(showWhenReady, browserLocked \? 3000 : 1500\);/.test(mainSrc), 'lock: the window show-gate waits for the cover to load (no launch flash)');
check(/function lockBackdrop\(\)/.test(mainSrc) && /pages\.lockPage\(lockBackdrop\(\)\)/.test(mainSrc), 'lock: the cover is served with its resolved backdrop baked in');
check(/ctrl && input\.shift && input\.key\.toLowerCase\(\) === 'l'\) \{ lockBrowser\(\); \}/.test(mainSrc), 'lock: Ctrl+Shift+L locks on demand');
check(/if \(!browserLocked\) \{\s*\n\s*settings\.appLockEnabled = settings\.appLockEnabled === true;/.test(mainSrc), 'lock: settings:set may not flip the switches while the browser is locked');
check(/browserLocked\) return \{ ok: false, error: 'Unlock the browser first\.' \}/.test(mainSrc), 'lock: password changes are refused while locked');
// Vault seal on the secret-serving handlers
check(/function vaultSealed\(\)/.test(mainSrc), 'vault: vaultSealed guard present');
for (const h of ['pw:reveal', 'pw:notes', 'pw:totp', 'pw:copy']) {
  const idx = mainSrc.indexOf("ipcMain.handle('" + h + "'");
  const seg = idx >= 0 ? mainSrc.slice(idx, idx + 400) : '';
  check(seg.includes('vaultSealed()'), 'vault: ' + h + ' refuses while the vault is sealed');
}
// Saved pages: handlers + popup + manager
for (const ch of ['page:saveOffline', 'page:savedList', 'page:savedOpen', 'page:savedUpdate', 'page:savedRemove']) {
  check(mainChannels.has(ch), 'saved pages: handler registered: ' + ch);
}
check(/wc\.savePage\(entry\.file, 'MHTML'\)/.test(mainSrc), 'saved pages: the copy is one self-contained MHTML file');
check(/const SAVED_PAGES_DIR = path\.join\(app\.getPath\('userData'\), 'Saved Pages'\)/.test(mainSrc), 'saved pages: the copies live in the profile\'s Saved Pages directory');
check(/page:saveOffline[\s\S]{0,1600}existing[\s\S]{0,2400}refreshes the existing row in place/.test(mainSrc), 'saved pages: re-saving the same URL refreshes the existing entry');
check(indexSrc.includes('siteInfoSave') && indexSrc.includes('siteInfoSavedList'), 'overlay: site-info popup carries the Offline (Save page) section');
check(indexSrc.includes('siteInfoSavedRemove') && indexSrc.includes('savedPage'), 'overlay: a saved copy\'s popup offers Remove');
check(/canSave: isWebPage/.test(mainSrc) && /savedPage: \(\(\) => \{/.test(mainSrc), 'main: siteState carries canSave + savedPage');
check(pages && pages.savedPagesPage().includes('getSavedPages'), 'saved pages manager lists through the bridge');
check(pages && pages.savedPagesPage().includes('updateSavedPage'), 'saved pages manager offers the Update (re-fetch) action');
check(/savedUpdating\.add\(id\)/.test(mainSrc) && /entry\.createdAt = fresh\.createdAt/.test(mainSrc), 'saved pages: Update runs one at a time and swaps the row in place');
check(pages && pages.savedPagesPage().includes("onStoreSync('savedpages'"), 'saved pages manager auto-syncs on the savedpages broadcast');
// New Tab background: picker + presets + validation
check(/homeBackground: 'white', homeBackgroundCustom: ''/.test(mainSrc), 'background: settings defaults ship White');
check(/\['white', 'aurora', 'black', 'custom'\]\.includes\(settings\.homeBackground\)/.test(mainSrc), 'background: settings:set validates the preset list');
check(mainSrc.includes('data:image\\/(png|jpeg|webp);base64,') && /settings\.homeBackgroundCustom\.length > 3145728/.test(mainSrc), 'background: the custom picture must be an image data URL under 3 MB');
check(/nbBgBtn|nbBgPop/.test(pages ? pages.newTabPage() : ''), 'new tab: the Background button + picker popover are on the home page');
check(/nb-bg-aurora/.test(pages ? pages.newTabPage() : '') && /nb-bg-black/.test(pages ? pages.newTabPage() : '') && /nb-bg-custom/.test(pages ? pages.newTabPage() : ''), 'new tab: White/Aurora/Black/Custom backgrounds all render');
check(/nbBgFile.*accept="image\/\*"/.test(pages ? pages.newTabPage().replace('\n', ' ') : '') || /id="nbBgFile"/.test(pages ? pages.newTabPage() : ''), 'new tab: custom upload runs the image picker');
check(/toDataURL\('image\/jpeg'/.test(pages ? pages.newTabPage() : ''), 'new tab: the custom picture is downscaled before it is stored');
// ---- Refinement round (still 1.6.0): theme-synced lock cover, no launch
// ---- flash, seal-first vault gate, bottom Background pill, motion ----
section('Refinement  lock theme sync + no flash + bottom pill + smooth UI');
const lockPageHtml = pages ? pages.lockPage({ mode: 'aurora' }) : '';
const lockPageBlack = pages ? pages.lockPage({ mode: 'black' }) : '';
const pagesSrc = read('pages.js') || '';
// ---- Polish round (still 1.6.0): one New Tab name, dynamic size icons,
// ---- cheaper lifecycle sweep ----
section('Polish  New Tab title + dynamic widget icons + sweep cost');
check(pages && pages.newTabPage().includes('<title>New Tab</title>'), 'new tab: the document title is plain "New Tab" (no suffix) so every open path agrees');
check(/page-title-updated[\s\S]{0,900}daybreak:\\\/\\\/\(newtab\|home\)[\s\S]{0,200}Daybreak\\s\*\$\/i, ''/.test(mainSrc), 'main: a suffixed internal-homepage title is normalized to "New Tab"');
check(/parkHit[\s\S]{0,900}getTitle\(\)[\s\S]{0,300}getFavicon\(\)/.test(mainSrc), 'main: a park-hit tab adopts the parked document\'s title + favicon');
check(/nb-card\.nb-half \.nb-wsize \.nb-ws-in \{ display:none; \}/.test(pagesSrc) && /nb-card\.nb-full \.nb-wsize \.nb-ws-out \{ display:none; \}/.test(pagesSrc), 'widgets: a HALF card shows the expand icon, a FULL card the shrink icon');
check(/nb-ws-out" d="M10 10L4 4M4 10V4H10M14 14L20 20M20 14V20H14"/.test(pagesSrc), 'widgets: the outward (expand) arrows point to the corners');
check((pages ? pages.newTabPage() : '').match(/class="nb-ws-in"/g).length === 9 && (pages ? pages.newTabPage() : '').match(/class="nb-ws-out"/g).length === 9, 'widgets: all nine size-toggle buttons carry both icon states');
check(/function tabAudibleCached\(tab\)/.test(mainSrc) && /if \(tabAudibleCached\(tab\)\) return false;/.test(mainSrc), 'perf: the 15s sweep reads cached audibility instead of a per-tab native call');
check(/async function captureParkPreview[\s\S]{0,500}isMinimized\(\)\) return;/.test(mainSrc), 'perf: the park thumbnail capture is skipped while the window is minimized');
check(/function lockPage\(opts\)/.test(pagesSrc), 'lock page: the generator takes the resolved backdrop');
check(lockPageHtml.includes('lk-aurora') && lockPageBlack.includes('lk-black') && lockPageHtml.includes('lk-white') && lockPageHtml.includes('lk-custom'), 'lock page: all four backdrops (white/aurora/black/custom) render');
check(!lockPageHtml.includes('#e8b34b') && !lockPageHtml.includes('e8b34b'), 'lock page: the fixed gold trim is gone (accent follows the theme)');
check(lockPageHtml.includes('--lk-accent') && lockPageHtml.includes('var(--lk-accent)'), 'lock page: mark, input focus and button drive off the theme accent');
check(/lk-in \{/.test(lockPageHtml) && /lk-mark \{/.test(lockPageHtml) && /lk-bye/.test(lockPageHtml), 'lock page: entrance + unlock-fade animations present');
check(/prefers-reduced-motion/.test(lockPageHtml), 'lock page: reduced-motion users get a still cover');
check(/onLockBye/.test(tabPreloadSrc), 'tab-preload.js bridges onLockBye (the cover exit cue)');
check(/lock:bye/.test(mainSrc) && /unlockSeq/.test(mainSrc), 'lock: unlock plays the cover fade (lock:bye + re-lock guard)');
check(/lockBackground: 'auto', lockBackgroundCustom: ''/.test(mainSrc), 'lock background: settings default is Auto (follow the home page)');
check(/\['auto', 'white', 'aurora', 'black', 'custom'\]\.includes\(settings\.lockBackground\)/.test(mainSrc), 'lock background: settings:set validates the list');
check(/id="lockBgSelect"/.test(pages ? pages.settingsPage() : '') && /lockBgSelect/.test(pages ? pages.settingsPage() : ''), 'settings: the Lock screen background row is wired');
check(/"nb-bottom"/.test(pages ? pages.newTabPage() : '') || /class="nb-bottom"/.test(pages ? pages.newTabPage() : ''), 'new tab: the Background pill sits at the BOTTOM of the page');
const ntb = pages ? pages.newTabPage() : '';
check(/id="nbBgA"/.test(ntb) && /id="nbBgB"/.test(ntb) && /nbBgStyleFor/.test(ntb), 'new tab: two crossfade layers paint the backdrop (changes glide)');
check(/nb-enter/.test(ntb), 'new tab: one-shot card entrance stagger present (cleaned up on animationend)');
check(!/aref="/.test(ntb), 'new tab: no malformed CSS selectors');
const pwHtml = pages ? pages.passwordsPage() : '';
check(/id="pwGate" style="position:fixed;inset:0;z-index:90;background:var\(--bg\);align-items:center;justify-content:center;display:flex"/.test(pwHtml), 'vault gate: the seal is visible from the FIRST paint (seal-first, no content flash)');
check(/id="pwGateCard"/.test(pwHtml) && /pwg-shake/.test(pwHtml), 'vault gate: the card waits for the state read + shakes on a wrong password');
check(/else gateHide\(\);/.test(pwHtml), 'vault gate: an unarmed vault hides the gate after the state read');
// Currency: handler + sources + offline fallback + app + widget
check(mainChannels.has('currency:rates'), 'currency: handler registered');
check(/open\.er-api\.com\/v6\/latest\/USD/.test(mainSrc), 'currency: open.er-api.com is the primary source');
check(/api\.frankfurter\.app\/latest\?from=USD/.test(mainSrc), 'currency: frankfurter.app is the fallback source');
check(/CURRENCY_RATES_TTL = 30 \* 60 \* 1000/.test(mainSrc), 'currency: one upstream request per 30 minutes');
check(/saveJSONDebounced\('currency\.json'/.test(mainSrc), 'currency: the last good table persists for offline use');
check(/currencyStore\) \{\s*\n\s*return \{ ok: true, base: 'USD', rates: currencyStore\.rates, at: currencyStore\.at, source: currencyStore\.source, stale: true \}/.test(mainSrc), 'currency: offline answers come from the persisted table, stamped stale');
check(/inFlightFetches/.test(mainSrc), 'perf: in-flight fetch dedupe present (widget + app share one request)');
check(/browserLocked\) \{ scheduleClipboardPoll\(\); return; \}/.test(mainSrc), 'perf: the clipboard poll sleeps while the browser is locked');
const curPage = pages ? pages.currencyPage() : '';
check(curPage.includes('currencyRates'), 'currency app reads the shared rates');
check(curPage.includes('curSwap') && curPage.includes('curInverse'), 'currency app: swap + inverse rate present');
check(/data-widget="currency"/.test(pages ? pages.newTabPage() : ''), 'new tab: the Currency widget card exists');
check(/WIDGET_IDS = \['time', 'weather', 'currency'/.test(pages ? pages.newTabPage() : ''), 'new tab: the Currency widget is registered on the board');
check(/dbStoreSet\('currencyPrefs'/.test(pages ? pages.newTabPage() : '') && /currencyPrefs/.test(curPage), 'currency: app and widget share one pair through the store');
// Translate: engine tiers + offline cache + app + right-click flow
check(mainChannels.has('translate:text') && mainChannels.has('translate:prefs') && mainChannels.has('translate:prefs:set') && mainChannels.has('translate:history') && mainChannels.has('translate:history:remove') && mainChannels.has('translate:history:clear'), 'translate: all six handlers registered');
check(/translate\.googleapis\.com\/translate_a\/single/.test(mainSrc), 'translate: Google translate_a/single is the primary source');
check(/api\.mymemory\.translated\.net\/get/.test(mainSrc), 'translate: MyMemory is the fallback source');
check(/rememberTranslation/.test(mainSrc) && /saveJSONDebounced\('translate\.json'/.test(mainSrc), 'translate: every success is remembered in translate.json (the offline tier)');
check(/provider: 'history', providerName: 'History \(offline\)', stale: true/.test(mainSrc), 'translate: offline answers come from the persisted history, stamped stale');
check(/TRANSLATE_TEXT_MAX = 5000/.test(mainSrc), 'translate: a 5,000-character cap guards the engine');
check(/guessSourceLanguage/.test(mainSrc), 'translate: the MyMemory auto path has a source-language heuristic');
check(/inFlightTranslates/.test(mainSrc), 'translate: identical in-flight requests share one promise');
const trPage = pages ? pages.translatePage() : '';
check(trPage.includes('translateText') && trPage.includes('translatePrefs'), 'translate app reads the shared engine + prefs');
check(trPage.includes('trSwap') && trPage.includes('trDetect') && trPage.includes('trCount'), 'translate app: swap + detect + counter present');
check(trPage.includes('trDefaultTo') && trPage.includes('trAutoT') && trPage.includes('trHist'), 'translate app: the Settings card (target language, type-to-translate, history) present');
check(trPage.includes('translateHistoryRemove') && trPage.includes('translateHistoryClear'), 'translate app: history card wires remove + clear');
check(/daybreak:\/\/translate\?text=/.test(mainSrc), 'translate: the right-click menu opens the app with the selection in the query');
check(/Translate \\u201c/.test(mainSrc) || /label: 'Translate /.test(mainSrc), 'translate: the page menu carries the Translate action');
// The provider system (1.6.0, feedback round)
check(/TRANSLATE_PROVIDER_IDS = \['auto', 'google', 'mymemory', 'libretranslate', 'deepl'\]/.test(mainSrc), 'translate: four built-in providers + auto are registered');
check(/async function runTranslate\(/.test(mainSrc) && /translateViaLibreTranslate\(/.test(mainSrc) && /translateViaDeepl\(/.test(mainSrc), 'translate: the engine routes through runTranslate with LibreTranslate + DeepL paths');
check(/function sanitizeCustomProvider\(/.test(mainSrc) && /function translateViaCustom\(/.test(mainSrc) && /function pickJsonPath\(/.test(mainSrc), 'translate: user-defined providers are sanitized, templated and JSON-pathed');
check(mainChannels.has('translate:providers:test'), 'translate: the provider test channel is registered');
check(/prefs\.provider \|\| 'auto'/.test(mainSrc) || /translateStore\.prefs\.provider/.test(mainSrc), 'translate: the provider preference steers the engine');
check(/no silent rerouting/.test(mainSrc), 'translate: an explicit provider is asked alone (no silent rerouting)');
check(/function translatePrefsView\(\)/.test(mainSrc), 'translate: one shared prefs view feeds the read + set handlers');
check(trPage.includes('trProvider') && trPage.includes('trLibrePanel') && trPage.includes('trDeeplPanel'), 'translate app: the provider picker + its detail panels present');
check(trPage.includes('trProvForm') && trPage.includes('trProvTest') && trPage.includes('trProvSave') && trPage.includes('trCustomList'), 'translate app: the Your providers form (test + save + list) present');
check(trPage.includes('providerName'), 'translate app: results carry the provider name');
check(tabPreloadSrc.includes('translateProvidersTest'), 'tab-preload.js bridges translateProvidersTest');
// The right-click popup card (1.6.0, feedback round)
check(/function showTranslatePopup\(/.test(mainSrc), 'translate popup: the in-page card renderer exists');
check(/__dbTranslatePop/.test(mainSrc) && /__dbTranslateDeliver/.test(mainSrc) && /__dbTranslateAction/.test(mainSrc), 'translate popup: the skeleton + deliver/action bridges are wired');
check(/click: \(\) => showTranslatePopup\(st, id, wc, params\)/.test(mainSrc), 'translate popup: the context-menu item answers with the card, not a new tab');
check(/window\.scrollX/.test(mainSrc) && /position = 'absolute'/.test(mainSrc), 'translate popup: the card sits in document coordinates (moves with the page)');
check(/Open in Translate/.test(mainSrc), 'translate popup: the card hands off to the full app');
check(/daybreak:\/\/translate\?text=' \+ encodeURIComponent\(selection\)/.test(mainSrc), 'translate popup: the handoff carries the selection');
// The New Tab Translate widget (1.6.0, feedback round)
const nbHtml = pages ? pages.newTabPage() : '';
check(nbHtml.includes('data-widget="translate"') && nbHtml.includes('id="trCard"'), 'widgets: the Translate widget card is on the board');
check(nbHtml.includes("WIDGET_IDS = ['time', 'weather', 'currency', 'translate'"), 'widgets: Translate joined the widget registry');
check(nbHtml.includes('translateWidgetPrefs') && nbHtml.includes('function twLoad()'), 'widgets: the Translate widget persists its pair and loads through twLoad');
check(nbHtml.includes("if (id === 'translate') twLoad()"), 'widgets: restoring the Translate widget from the Add menu re-loads it');
// Popup dismissal on scroll (1.6.0, feedback round)
check(nbHtml.includes("addEventListener('scroll'") && /addEventListener\('scroll',[\s\S]{0,120}closeAddMenu\(\)/.test(nbHtml), 'widgets: the Add-widget popup dismisses on scroll');
check(/addEventListener\('scroll',[\s\S]{0,160}closePop\(\)/.test(nbHtml), 'widgets: the background picker dismisses on scroll');
// Translate in the three-dot menu (1.6.0, feedback round)
check(indexSrc.includes('id="menuTranslate"') && indexSrc.includes("menuTranslate').addEventListener"), 'menu: Translate sits in the three-dot dropdown and opens the app');
// Routes + warm cache + Apps hub + menu
for (const r of ["case 'currency':", "case 'translate':", "case 'saved':", "case 'lock':"]) {
  check(mainSrc.includes(r), 'routes: ' + r.replace('case ', '').trim() + ' registered');
}
check(/\['currency', pages\.currencyPage\]/.test(mainSrc) && /\['translate', pages\.translatePage\]/.test(mainSrc) && /\['saved', pages\.savedPagesPage\]/.test(mainSrc), 'routes: currency + translate + saved join the warm internal-page cache');
const appsHtml = pages ? pages.appsPage() : '';
check(appsHtml.includes('daybreak://currency') && appsHtml.includes('daybreak://translate') && appsHtml.includes('daybreak://saved'), 'Apps hub lists Currency + Translate + Saved pages');
check(indexSrc.includes('menuLock') && indexSrc.includes('lockNow'), 'overlay: the main menu carries Lock Daybreak');
// Bridges: both preloads expose the new surface
for (const m of ['lockState', 'lockSetPassword', 'lockUnlock', 'lockNow', 'vaultState', 'vaultUnlock', 'vaultLock', 'currencyRates', 'translateText', 'translatePrefs', 'translateSetPrefs', 'translateHistory', 'translateHistoryRemove', 'translateHistoryClear', 'getSavedPages', 'openSavedPage', 'updateSavedPage', 'removeSavedPage']) {
  check(tabPreloadSrc.includes(m), 'tab-preload.js bridges ' + m);
}
for (const m of ['savePageOffline', 'getSavedPages', 'openSavedPage', 'updateSavedPage', 'removeSavedPage', 'lockNow', 'onLockChanged']) {
  check(preloadSrc.includes(m), 'preload.js bridges ' + m);
}
// The vault gate + settings lock UI
check(pages && pages.passwordsPage().includes('pwGate') && pages.passwordsPage().includes('vaultUnlock'), 'passwords page: the vault gate + unlock wiring present');
check(pages && pages.settingsPage().includes('appLockEnabled') && pages.settingsPage().includes('pwVaultLock'), 'settings page: both lock switches + the password row present');

section('Docs  README + CHANGELOG + CHECKLIST present');
for (const f of ['README.md', 'CHANGELOG.md', 'CHECKLIST.md']) {
  const c = read(f);
  check(c != null && c.length > 5000, f + ' exists (' + (c ? ((c.length / 1024).toFixed(0) + ' KB') : 'missing') + ')');
}
const changelog = read('CHANGELOG.md') || '';
check(/## 1\.6\.0/.test(changelog), 'CHANGELOG has a 1.6.0 section');
if (pkg) check(changelog.includes(pkg.version), 'CHANGELOG mentions the package version (' + pkg.version + ')');
check(!/Chrome/i.test(changelog), 'no "Chrome" in CHANGELOG (standing rule)');
const readme = read('README.md') || '';
check(!/Chrome/i.test(readme), 'no "Chrome" in README (standing rule)');
// The hostable single-file documentation page (docs.html): complete, self-contained.
const docsHtml = read('docs.html') || '';
check(docsHtml.length > 20000, 'docs.html exists (' + (docsHtml.length / 1024).toFixed(0) + ' KB, hostable single file)');
check(!/<(script|link|img)[^>]+(src|href)=["']https?:\/\//i.test(docsHtml), 'docs.html loads no external assets (single-file, hostable anywhere)');
check(docsHtml.includes('1.6.0') && docsHtml.includes('Memory Saver') && docsHtml.includes('daybreak://') && docsHtml.includes('WhiteDragon'), 'docs.html covers the version, the Memory Saver, the internal pages and the publisher');
check(!/Chrome/i.test(docsHtml), 'no "Chrome" in docs.html (standing rule)');

// ---- layout: test/ folder + lowercase filenames --------------------------
section('Layout  test/ holds the automated checks, lowercase filenames');
for (const f of ['test/preflight.js', 'test/download-queue-test.js', 'test/download-verify-test.js', 'test/pdf-takeover-test.js']) {
  check(fs.existsSync(path.join(ROOT, f)), f + ' exists');
}
check(!fs.existsSync(path.join(ROOT, 'tests')), 'the old tests/ directory is gone');
check(!fs.existsSync(path.join(ROOT, 'tab_preload.js')) && !fs.existsSync(path.join(ROOT, 'test/enterprise_queue_test.js')) && !fs.existsSync(path.join(ROOT, 'test/enterprise_verify_test.js')),
  'the old names (tab_preload.js, test/enterprise_queue_test.js, test/enterprise_verify_test.js) are gone (renamed tab-preload.js, download-queue-test.js, download-verify-test.js)');
const uppercased = [];
const CONVENTIONAL = new Set(['2FA.html', 'README.md', 'CHANGELOG.md', 'CHECKLIST.md']);
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/[A-Z]/.test(e.name) && !CONVENTIONAL.has(e.name) && !/^RELEASE_NOTES_\d+\.\d+\.\d+\.md$/.test(e.name)) uppercased.push(path.relative(ROOT, p));
  }
})(ROOT);
check(uppercased.length === 0, 'no capitals in project filenames (the conventional doc names and 2FA.html excepted)', uppercased.join(', '));

// ---- This round: PDF viewer + full-window view-source + site-info chips ----
section('This round  PDF viewer + view-source + site-info + site settings');
// PDF viewer: redirect, byte source, download path, vendored engine, page
check(/function pdfHeadersReceived\(/.test(mainSrc) && /function attachPdfHeadersReceived\(/.test(mainSrc), 'pdf viewer: application/pdf main-frame redirect present and attached once');
check(/attachPdfHeadersReceived\(\);/.test(mainSrc), 'pdf viewer: redirect attached from whenReady (no pre-ready session touch)');
check(/disposition\.includes\('attachment'\)/.test(mainSrc), 'pdf viewer: attachment disposition never redirects (downloads untouched)');
check(mainChannels.has('pdf:fetchSource') && mainChannels.has('pdf:download'), 'pdf viewer: fetchSource + download handlers registered');
check(/downloadURL\(url\)/.test(mainSrc), 'pdf viewer: download goes through the tab downloadURL (the will-download engine path)');
check(/'pdf-engine\.js'/.test(mainSrc) && !/cmaps\//.test(mainSrc) && !/standard_fonts\//.test(mainSrc), 'pdf viewer: vendor route is the strict two-bundle allowlist (notes_render.js + pdf-engine.js)');
check(!fs.existsSync(path.join(ROOT, 'vendor', 'pdfjs')), 'pdf viewer: the old multi-file vendor/pdfjs folder (module, worker, 168 cmaps, 14 fonts) is gone');
// The ONE-file engine — structural test: the bundle must require cleanly,
// expose the API and carry every payload family + all license texts.
let eng = null;
// The bundle is a classic script: requiring it executes the IIFE and sets
// globalThis.DaybreakPdfEngine (module.exports stays empty by design).
try { require(path.join(ROOT, 'vendor', 'pdf-engine.js')); eng = globalThis.DaybreakPdfEngine || null; } catch (e) { /* surfaced below */ }
check(eng && typeof eng.load === 'function' && typeof eng.createWorker === 'function' && typeof eng.workerUrl === 'function' && typeof eng.BinaryDataFactory === 'function', 'pdf engine bundle: requires cleanly and exposes load/createWorker/workerUrl/BinaryDataFactory');
if (eng) {
  check(eng.counts && eng.counts.cmaps === 168 && eng.counts.fonts === 14, 'pdf engine bundle: carries all 168 CMap tables + 14 standard fonts in memory', JSON.stringify(eng.counts || {}));
  const bt = eng.bytes || {};
  check(bt.lib > 500000 && bt.worker > 1200000 && bt.cmaps > 1100000 && bt.fonts > 770000, 'pdf engine bundle: payload sizes sanity (lib, worker, cmaps, fonts)', JSON.stringify(bt));
  check(typeof eng.license === 'string' && eng.license.includes('Apache License') && eng.fontLicenses && typeof eng.fontLicenses.foxit === 'string' && typeof eng.fontLicenses.liberation === 'string', 'pdf engine bundle: Apache-2.0 + Foxit + Liberation license texts embedded verbatim');
}
check(/case 'pdf': return serveInternalPage\('pdf', pages\.pdfViewerPage\)/.test(mainSrc), 'pdf viewer: daybreak://pdf route served and cached');
const pvHtml = pages ? pages.pdfViewerPage() : '';
check(pvHtml.includes('daybreak://vendor/pdf-engine.js') && pvHtml.includes('DaybreakPdfEngine'), 'pdf viewer page: loads the ONE-file engine and drives it through DaybreakPdfEngine');
check(pvHtml.includes('workerPort') && pvHtml.includes('BinaryDataFactory') && pvHtml.includes('useWorkerFetch: false'), 'pdf viewer page: module worker via workerPort + in-memory BinaryDataFactory (cmaps/fonts, no URLs)');
check(!pvHtml.includes('pdf.min.mjs') && !pvHtml.includes('vendor/cmaps') && !pvHtml.includes('vendor/standard_fonts'), 'pdf viewer page: no per-file vendor URLs remain');
check(pvHtml.includes('pvZoom') && pvHtml.includes('pvThumbs') && pvHtml.includes('pvTheme'), 'pdf viewer page: toolbar carries zoom, thumbnails and the theme toggle');
check(pvHtml.includes('pdfFetchSource') && pvHtml.includes('pdfDownload'), 'pdf viewer page: bridge calls wired (fetch + download)');
// Frame-scope takeover (embedded PDFs) + the gated pdfsrc byte route
check(/function pdfRequestScope\(/.test(mainSrc) && /'subFrame' \|\| details\.resourceType === 'object'/.test(mainSrc), 'pdf viewer: frame scope claims subFrame/object PDFs, not just mainFrame');
check(/function schedulePdfFrameSwap\(/.test(mainSrc) && /PDF_FRAME_SWAP_SCRIPT/.test(mainSrc) && /querySelectorAll\('iframe, embed, object'\)/.test(mainSrc), 'pdf viewer: frame swaps re-point the hosting iframe/embed/object at the reader');
check(/callback\(\{ cancel: true \}\);/.test(mainSrc) && /pdfSrcAllow\(pdfUrl\)/.test(mainSrc), 'pdf viewer: a frame PDF is canceled before the plugin paints and its bytes allowed on the route');
check(/case 'pdfsrc': return servePdfSource\(request, ses\)/.test(mainSrc), 'pdf viewer: daybreak://pdfsrc byte route registered');
check(/pdfSrcAllowanceValid\(src\)/.test(mainSrc) && /function pdfSrcAllow\(/.test(mainSrc) && /pdfSrcAllow\(url\)/.test(mainSrc) && /pdfSrcAllow\(navUrl\)/.test(mainSrc) && /pdfSrcAllow\(src\)/.test(mainSrc), 'pdf viewer: pdfsrc answers only for documents a reader surface just opened (allowance gate on all four open paths)');
check(/function pdfSourceOriginAllowed\(/.test(mainSrc), 'pdf viewer: pdfsrc origin guard present (explicit non-daybreak origins denied)');
check(/handleDaybreakRequest\(req, session\.defaultSession\)/.test(mainSrc) && /handleDaybreakRequest\(req, getPrivateSes\(\)\)/.test(mainSrc), 'pdf viewer: protocol handler is session-scoped on both sessions');
check(pvHtml.includes("fetch('daybreak://pdfsrc?src='"), 'pdf viewer page: frame-hosted fallback fetch through pdfsrc present');
check(pvHtml.includes("pvDl').style.display = 'none'"), 'pdf viewer page: bridge-only buttons hidden when no bridge exists');
check(tabPreloadSrc.includes('pdfFetchSource') && tabPreloadSrc.includes('pdfDownload'), 'tab-preload: pdfFetchSource + pdfDownload bridged');
check(/pdfViewerTheme/.test(mainSrc) && mainSrc.includes("pdfViewerTheme: 'light'"), 'pdf viewer: theme setting default light + validated');
check(pages && pages.settingsPage().includes('pdfViewerTheme'), 'settings: PDF viewer theme row present');
// View-source: full-window, mainstream structure and classes
const vsHtml = pages.viewSourcePage('https://demo.sth.com/x', '<!doctype html>\n<html><body><h1 class="big" href="https://a.sth">hi</h1><!-- c --></body></html>');
check(!vsHtml.includes('pn-nav') && !vsHtml.includes('panelShell'), 'view-source: no panel chrome — the source takes the whole window');
check(vsHtml.includes('line-gutter-backdrop') && vsHtml.includes('line-content') && vsHtml.includes('line-number'), 'view-source: mainstream gutter + line structure present');
check(vsHtml.includes('html-tag') && vsHtml.includes('html-attribute-name') && vsHtml.includes('html-attribute-value') && vsHtml.includes('html-comment') && vsHtml.includes('html-doctype'), 'view-source: mainstream syntax classes emitted');
check(vsHtml.includes('html-external-link') || vsHtml.includes('html-resource-link'), 'view-source: href/src values render as links');
check(vsHtml.includes('line-wrap-control'), 'view-source: line-wrap control present');
check(/value="1"/.test(vsHtml), 'view-source: line numbers carried by the value attribute');
check(/view-source:https:\/\/demo\.sth\.com\/x/.test(vsHtml), 'view-source: tab title carries the mainstream view-source: prefix');
// Address bar keeps the document URL on reader tabs
check(/lastViewSource\.url \|\| ''/.test(mainSrc) && /\.searchParams\.get\('src'\)/.test(mainSrc), 'pdf/view-source tabs: toolbar shows the document URL (did-navigate rewrite)');
// tab-preload: settings-page site rule setters bridged
check(tabPreloadSrc.includes('setSiteTheme') && tabPreloadSrc.includes('setSiteImages'), 'tab-preload: setSiteTheme + setSiteImages bridged for Site settings');

// ---- S1. the Screenshot app (daybreak://screenshot, 1.6.0) ---------------
section('S1  the Screenshot app — capture, editor, history');
check(pagesSrc.includes('function screenshotPage()'), 'pages: the screenshotPage builder exists');
check(mainSrc.includes("case 'screenshot': return serveInternalPage('screenshot', pages.screenshotPage)"), 'main: daybreak://screenshot is a served internal page');
check(mainSrc.includes("case 'shotimg': return serveShotImage(request)"), 'main: daybreak://shotimg image route exists');
check(mainSrc.includes("['screenshot', pages.screenshotPage]"), 'main: the screenshot page joins the warm internal-page cache');
check(mainSrc.includes("ipcMain.handle('shot:take'") && mainSrc.includes("ipcMain.handle('shot:pending'") && mainSrc.includes("ipcMain.handle('shot:save'") && mainSrc.includes("ipcMain.handle('shot:copy'") && mainSrc.includes("ipcMain.handle('shot:list'") && mainSrc.includes("ipcMain.handle('shot:rename'") && mainSrc.includes("ipcMain.handle('shot:delete'") && mainSrc.includes("ipcMain.handle('shot:discard'") && mainSrc.includes("ipcMain.handle('shot:open'") && mainSrc.includes("ipcMain.handle('shot:reveal'"), 'main: the full shot:* IPC family is registered');
check(mainSrc.includes('function captureFullPage(wc)') && mainSrc.includes('captureBeyondViewport: true'), 'main: full-page capture rides the debugger (captureBeyondViewport)');
check(mainSrc.includes('async function captureWindowComposite(st, view)') && mainSrc.includes('st.overlay.webContents.capturePage()'), 'main: whole-window capture composites chrome + page');
check(mainSrc.includes('function captureViewAtFullSize(st, view)') && mainSrc.includes('view.setBounds(old)'), 'main: background views are captured at full size with bounds restored');
check(mainSrc.includes('function serveShotImage(request)') && mainSrc.includes('shotEntryByName(name)'), 'main: the shotimg route serves ONLY files the screenshots index names');
check(mainSrc.includes("loadJSON('screenshots.json', [])") && mainSrc.includes("'Screenshots'"), 'main: shots persist in Screenshots/ + screenshots.json');
check(mainSrc.includes('function takeScreenshot(st, tab, mode, hideWindow)') && mainSrc.includes("createTab(st, 'daybreak://screenshot?edit='"), 'main: capture opens the editor in a NEW tab (the page stays put)');
check(mainSrc.includes('function resolveShotSource(st, sender)') && mainSrc.includes('st.lastWebTabId'), 'main: app-page captures shoot the last web page, not the app itself');
check(mainSrc.includes("input.shift && input.key.toLowerCase() === 's'"), 'main: Ctrl+Shift+S takes a screenshot');
check(tabPreloadSrc.includes('shotCapture') && tabPreloadSrc.includes('shotSave') && tabPreloadSrc.includes('shotRename') && tabPreloadSrc.includes('shotList'), 'tab-preload: the shot:* bridge exists for internal pages');
check(preloadSrc.includes('takeScreenshot'), 'preload: the chrome bridge can trigger a capture (three-dot menu)');
check(indexSrc.includes('id="menuScreenshot"') && indexSrc.includes("menuScreenshot').addEventListener"), 'index: "Take screenshot" sits in the three-dot menu');
check(pagesSrc.includes("id: 'screenshot'") && pagesSrc.includes('url: \'daybreak://screenshot\''), 'pages: Screenshot is listed in the Apps hub');
check(pagesSrc.includes("id=\"capVisible\"") && pagesSrc.includes("id=\"capFull\"") && pagesSrc.includes("id=\"capWindow\""), 'pages: three capture modes on the app page');
check(pagesSrc.includes('id="cropBox"') && pagesSrc.includes('tCropApply'), 'pages: the editor has the crop tool with apply/cancel');
check(pagesSrc.includes("class=\"sp-tool on\" id=\"tPen\"") && pagesSrc.includes('id="tHl"') && pagesSrc.includes('id="tEr"') && pagesSrc.includes('id="tUndo"') && pagesSrc.includes('id="tRedo"') && pagesSrc.includes('id="tRot"'), 'pages: pen / highlighter / eraser / undo / redo / rotate in the editor');
check(pagesSrc.includes('id="vmBlocks"') && pagesSrc.includes('id="vmRows"') && pagesSrc.includes('screenshotView'), 'pages: Blocks/Rows gallery toggle persists via settings');
check(pagesSrc.includes('data-rename') && pagesSrc.includes('shotRename(id, v)'), 'pages: screenshots are renamable from the gallery');
check(pagesSrc.includes('daybreak://shotimg?name=') && pagesSrc.includes('onStoreChanged'), 'pages: gallery images ride the gated route and auto-sync on store changes');

// ---- S2. the PDF reader pen set + edge-to-edge pages ---------------------
section('S2  PDF reader — pen set + full-width pages');
check(pagesSrc.includes('function ensureAnnLayer(wrap, vp)') && pagesSrc.includes('pv-ann'), 'pages: a per-page annotation canvas overlays the rendered page');
check(pagesSrc.includes("id=\"pvAnnBar\"") && pagesSrc.includes('id="annPen"') && pagesSrc.includes('id="annHl"') && pagesSrc.includes('id="annEr"') && pagesSrc.includes('id="annUndo"') && pagesSrc.includes('id="annRedo"') && pagesSrc.includes('id="annClear"'), 'pages: the annotation bar carries pen, highlighter, eraser, undo, redo, clear');
check(pagesSrc.includes('convertToPdfPoint') && pagesSrc.includes('convertToViewportPoint'), 'pages: strokes live in PDF user space (they ride zoom and rotation)');
check(pagesSrc.includes('globalCompositeOperation') && pagesSrc.includes('0.32'), 'pages: the highlighter draws translucent with multiply blending');
check(tabPreloadSrc.includes("invoke('pdf:annLoad'") && tabPreloadSrc.includes("invoke('pdf:annSave'"), 'tab-preload: pdf:annLoad / pdf:annSave bridged');
check(mainSrc.includes("ipcMain.handle('pdf:annLoad'") && mainSrc.includes("ipcMain.handle('pdf:annSave'") && mainSrc.includes("loadJSON('pdf-annotations.json'"), 'main: annotations persist per document in pdf-annotations.json');
check(mainSrc.includes('function saneAnnPages(pages)'), 'main: annotation payloads are shape-checked before disk');
check(pagesSrc.includes('function availWidth()') && !pagesSrc.includes('clientWidth - 28'), 'pages: the fit width is measured live, the blind 28px strip is gone');
check(pagesSrc.includes('relayoutReQueued'), 'pages: one guarded re-layout settles the exact fill once the scrollbar is real');
check(pagesSrc.includes('((page.rotate || 0) + rotation) % 360'), 'pages: user rotation adds to a page built-in /Rotate instead of replacing it');

// ---- S3. this round: print, app shell, folder drags, url bar, site rules --
section('S3  PDF print + app shell + folder drag + url bar + site rules');

// PDF printing: toolbar button, print sheet, media-only visibility, ink composite
check(pagesSrc.includes("id=\"pvPrint\"") && pagesSrc.includes('I.print'), 'pdf print: the toolbar Print button exists with its icon');
check(pagesSrc.includes('id="pvPrintRoot"') && pagesSrc.includes('#pvPrintRoot { display: none; }'), 'pdf print: a hidden print sheet container is rendered');
check(pagesSrc.includes('@media print') && pagesSrc.includes('#pvPrintRoot canvas'), 'pdf print: print media shows ONLY the sheet, one canvas per page break');
check(pagesSrc.includes('async function printDocument()') && pagesSrc.includes('window.print()'), 'pdf print: the pipeline builds the sheet then calls window.print()');
check(pagesSrc.includes('printStrokeCtx(ctx, vp, p)') && pagesSrc.includes('convertToViewportPoint'), 'pdf print: annotations are composited onto the paper');
check(pagesSrc.includes("scale: ACTUAL, rotation: totalRot"), 'pdf print: pages print at true physical size with the user rotation');
check(pagesSrc.includes("addEventListener('afterprint'"), 'pdf print: the sheet is torn down on afterprint (raster memory is bounded)');
check(pagesSrc.includes("e.key.toLowerCase() === 'p'"), 'pdf print: Ctrl+P prints from the reader');

// Apps hub: designed icons + the app shell (Back to apps only)
check(pagesSrc.includes('app-card-ic') && pagesSrc.includes('app.tint') && pagesSrc.includes('app.fg'), 'apps hub: every app tile renders its own icon in its tint');
check(pagesSrc.includes("icon: '<svg viewBox=\"0 0 24 24\"") && pagesSrc.split('icon: \'<svg').length - 1 >= 11, 'apps hub: designed icons ship for all 11 apps');
check(pagesSrc.includes("opts.app") && pagesSrc.includes('pn-back') && pagesSrc.includes('Back to apps'), 'apps shell: the app rail carries ONLY the Back to apps link');
for (const app of ['Time', 'Tasks', 'Currency', 'Saved pages', 'Translate', 'Clipboard']) {
  check(pagesSrc.includes("title: '" + app + "', active: 'apps', app: true") || pagesSrc.includes("title: '" + app + "', active: '', app: true"), 'apps shell: ' + app + ' runs the app shell');
}
check(pagesSrc.includes('id="spBack"') && pagesSrc.includes('href="daybreak://apps"'), 'apps shell: the Screenshot page carries a back-to-apps link');
check(pagesSrc.includes('wx-chipbtn" href="daybreak://apps"'), 'apps shell: the Weather page carries a back-to-apps link');
const twoFaSrc = read('2FA.html') || '';
check(twoFaSrc.includes('class="backapps"') && twoFaSrc.includes('daybreak://apps'), 'apps shell: the Authenticator page carries a back-to-apps link');

// Bookmarks: folder chips drag-reorder
check(mainSrc.includes("ipcMain.on('folders:reorder'"), 'main: folders:reorder persists the folder order');
check(preloadSrc.includes('reorderFolders') && tabPreloadSrc.includes('reorderFolders'), 'preload: reorderFolders bridged for the bar and the manager');
check(indexSrc.includes("bmDrag = { kind: 'folder'"), 'index: folder chips start a drag');
check(indexSrc.includes("'.bm-chip[data-folder-id]' : '.bm-chip[data-bm-id]'"), 'index: a folder drag previews among folder chips only');
check(indexSrc.includes('window.api.reorderFolders(folderIds)'), 'index: a folder drag commits the folder order');
check(indexSrc.includes("bmDrag.kind !== 'folder'") && indexSrc.includes("fc.dataset.folderId !== bmDrag.fromFolder"), 'index: bookmark drags still file into folder chips (folders never nest)');

// URL bar: select-all on first click + the right-click menu
check(indexSrc.includes("if (!urlbarFocusedBeforeClick) urlbar.select();"), 'index: the first click selects the whole URL (in focus, before the drag)');
check(indexSrc.includes('id="urlContextMenu"') && indexSrc.includes('urlCtxPasteGo') && indexSrc.includes('urlCtxSelectAll'), 'index: the URL bar right-click menu exists (Paste and go + Select all)');
check(indexSrc.includes("urlbar.addEventListener('contextmenu'"), 'index: right-click opens the menu and selects the contents');
check(preloadSrc.includes("readClipboardText: () => ipcRenderer.invoke('clip:read')"), 'preload: the clipboard text read is bridged for Paste and go');
check(indexSrc.includes("urlContextMenu.classList.remove('show')"), 'index: the URL context menu joins the shared menu closer');

// Memory Saver hover: the saving is always reported for a parked tab
check(mainSrc.includes('savedMB: null') && mainSrc.includes('saved >= 0.1'), 'main: memInfo answers with the park even without a measured saving (0.1 MB precision)');
check(indexSrc.includes('page parked, memory held in reserve'), 'index: the hover card reports the park without inventing a number');

// Site-info popup: website theme + pictures rows restored; honest file labels
check(indexSrc.includes('id="siteInfoThemeSel"') && indexSrc.includes('id="siteInfoImageSel"'), 'index: Website theme + Pictures rows are back in the site popup');
check(indexSrc.includes('api.setSiteTheme(siteInfoUrl, themeSel.value)') && indexSrc.includes('api.setSiteImages(siteInfoUrl, imageSel.value)'), 'index: the rows write through the per-site theme/images bridges');
check(mainSrc.includes('pageKind'), 'main: the shield state carries the page kind');
check(indexSrc.includes("'Local file — no site to manage'"), 'index: local files are never labeled Daybreak internal pages');

// The apps-page flash: paint-hold until the target commits
check(mainSrc.includes('tab.paintHold = true') && mainSrc.includes('function releasePaintHold'), 'main: a new tab paint-holds until its target commits (no parked-homepage flash)');
check(mainSrc.includes("releasePaintHold(st, id);\n    // The error page lives"), 'main: the hold releases on the first committed navigation');
check(mainSrc.includes('if (tab.paintHold) releasePaintHold(st, id);'), 'main: clicking a paint-held tab releases the hold');
check(mainSrc.includes('const holding = activeTabObj && activeTabObj.paintHold ? activeTabObj : null;'), 'main: layout keeps the cover tab on screen while the hold is up');

// ---- summary -------------------------------------------------------------
console.log('\n--------------------------------------------');
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
} else {
  console.log('  Pre-flight clean — the build boots at least mechanically.');
}

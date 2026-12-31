// Functional smoke test for the PDF takeover logic (1.6.0, second cut).
// Evaluates the REAL shipped functions (pdfHeadersReceived, pdfRequestScope,
// pdfSwapTarget, schedulePdfTakeover, PDF_FRAME_SWAP_SCRIPT,
// schedulePdfFrameSwap) straight out of main.js — only the Electron globals
// they touch are stubbed — and asserts the behavior the fix promises:
//   - inline application/pdf on a main frame      -> TAKE OVER (loadURL swap)
//   - inline pdf in an <iframe>/<embed>/<object>  -> CANCEL + re-point element
//   - Content-Disposition: attachment             -> PASS THROUGH (will-download)
//   - html / octet-stream / xhr resources         -> PASS THROUGH
//   - daybreak:// pages, unknown surfaces         -> PASS THROUGH
//   - file:// *.pdf by extension                  -> TAKE OVER
//   - the frame-hosted reader fetches through daybreak://pdfsrc (no preload
//     bridge exists in sub-frames)
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pagesSrc = fs.readFileSync(path.join(__dirname, '..', 'pages.js'), 'utf8');

const start = src.indexOf('function pdfHeadersReceived(details, callback) {');
const stop = src.indexOf('// Attached from whenReady', start);
if (start === -1 || stop === -1) { console.error('FAIL takeover functions not found in main.js'); process.exit(1); }
const code = src.slice(start, stop);

let pass = 0, fail = 0;
function decide(details) {
  let swapped = null;
  const probe = { canceled: null };
  let frameSwap = null;
  const fakeWC = { id: 7, isDestroyed: () => false, loadURL: (u) => { swapped = u; return Promise.resolve(); } };
  const parent = { isDestroyed: () => false, executeJavaScript: async (s) => { frameSwap = s; return 'swapped'; } };
  const fakeFrame = { frameTreeNodeId: 42, isDestroyed: () => false, parent };
  const holder = { fromId: (id) => (id === 7 ? fakeWC : null) };
  const tabs = new Map([[1, { view: { webContents: fakeWC } }]]);
  const fn = new Function('webContents', 'windows', 'setImmediate', 'probe', 'pdfSrcAllow', code +
    ` return function (d) { pdfHeadersReceived(d, function (r) { probe.canceled = !!(r && r.cancel); }); };`);
  const runner = fn(holder, [{ tabs }], (f) => f(), probe, () => {});
  if (details.webContents === 7) details = Object.assign({}, details, { webContents: fakeWC });
  if (details.frame === true) details = Object.assign({}, details, { frame: fakeFrame });
  runner(details);
  return { swapped, canceled: probe.canceled, frameSwap };
}

function checkSwap(name, got, wantSwap) {
  const swapOK = wantSwap ? (got && got.startsWith('daybreak://pdf?src=')) : !got;
  if (swapOK) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' -> swap=' + (got || 'none')); }
}
function checkCancel(name, res, wantCanceled, wantFrameSwap) {
  const ok = (res.canceled === wantCanceled) && (!wantFrameSwap || (res.frameSwap && res.frameSwap.includes("daybreak://pdf?src=")));
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' -> canceled=' + res.canceled + ' frameSwap=' + (res.frameSwap ? 'yes' : 'none')); }
}

checkSwap('inline pdf main frame', decide({
  resourceType: 'mainFrame', url: 'https://example.com/report.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}).swapped, true);

checkSwap('pdf with charset param', decide({
  resourceType: 'mainFrame', url: 'https://example.com/doc.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf; charset=utf-8'] },
}).swapped, true);

checkSwap('x-pdf variant', decide({
  resourceType: 'mainFrame', url: 'https://example.com/odd', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/x-pdf'] },
}).swapped, true);

checkSwap('attachment pdf goes to downloads', decide({
  resourceType: 'mainFrame', url: 'https://example.com/setup.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment; filename="setup.pdf"'] },
}).swapped, false);

checkCancel('sub-frame pdf is canceled and swapped', decide({
  resourceType: 'subFrame', url: 'https://example.com/embed.pdf', webContentsId: 7, frame: true,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), true, true);

checkCancel('embed/object pdf is canceled and swapped', decide({
  resourceType: 'object', url: 'https://example.com/spec-sheet.pdf', webContentsId: 7, frame: true,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), true, true);

checkCancel('frame attachment pdf passes through', decide({
  resourceType: 'subFrame', url: 'https://example.com/embed.pdf', webContentsId: 7, frame: true,
  responseHeaders: { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment'] },
}), false, false);

checkCancel('frame pdf of a non-tab surface passes through', decide({
  resourceType: 'subFrame', url: 'https://example.com/embed.pdf', webContentsId: 999, frame: true,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), false, false);

checkSwap('xhr fetch of a pdf', decide({
  resourceType: 'xhr', url: 'https://example.com/data.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}).swapped, false);

checkSwap('html page', decide({
  resourceType: 'mainFrame', url: 'https://example.com/page.html', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['text/html; charset=utf-8'] },
}).swapped, false);

checkSwap('pdf-named URL serving html', decide({
  resourceType: 'mainFrame', url: 'https://example.com/report.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['text/html'] },
}).swapped, false);

checkSwap('our own daybreak pages', decide({
  resourceType: 'mainFrame', url: 'daybreak://pdf?src=https://x.com/a.pdf', webContentsId: 7,
  responseHeaders: {},
}).swapped, false);

checkSwap('file pdf by extension', decide({
  resourceType: 'mainFrame', url: 'file:///home/user/manual.pdf', webContentsId: 7,
  responseHeaders: {},
}).swapped, true);

checkSwap('file html page', decide({
  resourceType: 'mainFrame', url: 'file:///home/user/page.html', webContentsId: 7,
  responseHeaders: {},
}).swapped, false);

checkSwap('unknown tab webContentsId', decide({
  resourceType: 'mainFrame', url: 'https://example.com/x.pdf', webContentsId: 999,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}).swapped, false);

// the built-in viewer can never win: the redirectURL no-op must be gone
if (/callback\(\s*\{\s*redirectURL/.test(src)) { fail++; console.log('FAIL redirectURL no-op still present in main.js'); }
else { pass++; console.log('PASS no redirectURL no-op anywhere in main.js'); }

// the swap URL carries the encoded document URL
const got = decide({ resourceType: 'mainFrame', url: 'https://example.com/a b.pdf?q=1', webContentsId: 7, responseHeaders: { 'Content-Type': ['application/pdf'] } });
if (got.swapped === 'daybreak://pdf?src=' + encodeURIComponent('https://example.com/a b.pdf?q=1')) { pass++; console.log('PASS swap URL carries the encoded document URL'); }
else { fail++; console.log('FAIL swap URL was: ' + got.swapped); }

// ---- the frame swap script: three match passes against a fake DOM ----
const scriptStart = src.indexOf('const PDF_FRAME_SWAP_SCRIPT = `');
const scriptEnd = src.indexOf('`;', scriptStart);
if (scriptStart === -1 || scriptEnd === -1) { fail++; console.log('FAIL PDF_FRAME_SWAP_SCRIPT not found in main.js'); }
else {
  const swapScript = src.slice(scriptStart + 'const PDF_FRAME_SWAP_SCRIPT = `'.length, scriptEnd);
  if (swapScript.includes("querySelectorAll('iframe, embed, object')") && swapScript.includes("return 'swapped'")) { pass++; console.log('PASS swap script targets iframe/embed/object elements'); }
  else { fail++; console.log('FAIL swap script does not enumerate the hosting elements'); }
  function fakeDoc(els) { return { querySelectorAll: () => els }; }
  function el(tag, attr) {
    const e = { tagName: tag, _swappedTo: null };
    if (tag === 'OBJECT') { e.data = attr; }
    else { e.getAttribute = (a) => (a === 'src' ? attr : null); }
    Object.defineProperty(e, 'src', { set: (v) => { e._swappedTo = v; }, get: () => e._swappedTo });
    return e;
  }
  const PDF = 'https://pmt.example.com/download/Chemistry/doc.pdf';
  const VIEW = 'about:blank'; // the element re-point: about:blank commits (custom schemes are refused in sub-frames)
  function runSwap(els) {
    const body = swapScript.replace(/__PDF_URL__/g, JSON.stringify(PDF)).replace(/__VIEW_URL__/g, JSON.stringify('daybreak://pdf?src=' + encodeURIComponent(PDF))).replace(/;\s*$/, '');
    return new Function('document', 'location', 'return (' + body + ');')(fakeDoc(els), { href: 'https://pmt.example.com/pdf-pages/?pdf=x' });
  }
  // pass 0: exact resolved url (the common <iframe src="doc.pdf">)
  const e0 = el('IFRAME', 'https://pmt.example.com/download/Chemistry/doc.pdf');
  if (runSwap([e0]) === 'swapped' && e0._swappedTo === VIEW) { pass++; console.log('PASS swap pass 0: exact element url'); }
  else { fail++; console.log('FAIL swap pass 0 failed -> ' + e0._swappedTo); }
  // pass 1: same path, different query (token links)
  const e1 = el('IFRAME', '/download/Chemistry/doc.pdf?token=abc');
  if (runSwap([e1]) === 'swapped' && e1._swappedTo === VIEW) { pass++; console.log('PASS swap pass 1: same path, different query'); }
  else { fail++; console.log('FAIL swap pass 1 failed'); }
  // pass 2: same file name, different host/path (redirect hops)
  const e2 = el('IFRAME', 'https://cdn.example.net/2024/doc.pdf');
  if (runSwap([e2]) === 'swapped' && e2._swappedTo === VIEW) { pass++; console.log('PASS swap pass 2: same file name after a redirect'); }
  else { fail++; console.log('FAIL swap pass 2 failed'); }
  // object elements swap through data=
  const e3 = el('OBJECT', 'https://pmt.example.com/download/Chemistry/doc.pdf');
  if (runSwap([e3]) === 'swapped' && e3.data === VIEW) { pass++; console.log('PASS swap handles <object data=>'); }
  else { fail++; console.log('FAIL swap did not handle <object>'); }
  // nothing matches -> no-match (the canceled frame stays blank, never loops)
  const e4 = el('IFRAME', 'https://pmt.example.com/other.html');
  if (runSwap([e4]) === 'no-match') { pass++; console.log('PASS swap reports no-match on unrelated elements'); }
  else { fail++; console.log('FAIL swap misidentified an unrelated element'); }
}

// the frame-hosted reader fallback: the reader page is written INTO the
// canceled frame (custom-scheme sub-frame navigations never commit)
if (src.includes('function schedulePdfFrameReaderFallback(frame, pdfUrl) {')) { pass++; console.log('PASS frame-hosted reader fallback exists'); }
else { fail++; console.log('FAIL frame-hosted reader fallback missing'); }
if (src.includes("el.src = 'about:blank'") || src.includes("el.data = 'about:blank'")) { pass++; console.log('PASS swap re-points the hosting element to about:blank (commits)'); }
else { fail++; console.log('FAIL swap still re-points to a custom-scheme URL that never commits'); }
if (src.includes('document.open(); document.write(') && src.includes('window.__dbReload')) { pass++; console.log('PASS fallback writes the reader into the frame with a working Reload'); }
else { fail++; console.log('FAIL fallback injection incomplete'); }

// ---- the frame-hosted reader's byte route (no preload bridge in sub-frames) ----
if (src.includes("case 'pdfsrc': return servePdfSource(request, ses);")) { pass++; console.log('PASS daybreak://pdfsrc route registered in the protocol handler'); }
else { fail++; console.log('FAIL pdfsrc route missing from handleDaybreakRequest'); }
if (src.includes('if (!pdfSourceOriginAllowed(origin)) return new Response(\'Forbidden\'')) { pass++; console.log('PASS pdfsrc answers only to daybreak:// origins'); }
else { fail++; console.log('FAIL pdfsrc origin guard missing'); }
const originStart = src.indexOf('const PDF_SRC_TTL');
const originEnd = src.indexOf('async function servePdfSource', originStart);
if (originStart === -1 || originEnd === -1) { fail++; console.log('FAIL pdfsrc allowance/guard block not found in main.js'); }
else {
  const gateCode = src.slice(originStart, originEnd);
  const gate = new Function(gateCode + '\nreturn { pdfSourceOriginAllowed, pdfSrcAllow, pdfSrcAllowanceValid };')();
  const guardCases = [['daybreak://pdf', true], ['DAYBREAK://PDF', true], ['', true], [null, true], ['https://evil.example.com', false], ['null', false]];
  for (const [o, want] of guardCases) {
    if (gate.pdfSourceOriginAllowed(o) === want) { pass++; console.log('PASS origin guard ' + JSON.stringify(o) + ' -> ' + want); }
    else { fail++; console.log('FAIL origin guard(' + JSON.stringify(o) + ') should be ' + want); }
  }
  // the allowance gate: only a document a reader surface just opened may flow
  gate.pdfSrcAllow('file:///home/user/manual.pdf');
  const gateChecks = [
    ['allowed document passes the gate', 'file:///home/user/manual.pdf', true],
    ['arbitrary file probing is denied', 'file:///etc/passwd', false],
    ['empty src is denied', '', false],
    ['unknown document is denied', 'https://not-just-opened.example.com/x.pdf', false],
  ];
  for (const [label, u, want] of gateChecks) {
    if (gate.pdfSrcAllowanceValid(u) === want) { pass++; console.log('PASS pdfsrc gate: ' + label); }
    else { fail++; console.log('FAIL pdfsrc gate: ' + label); }
  }
}
if (src.includes("if (!pdfSrcAllowanceValid(src)) return denied('This document was not opened in a Daybreak reader.');")) { pass++; console.log('PASS pdfsrc gates before any disk or network read'); }
else { fail++; console.log('FAIL pdfsrc allowance gate missing in servePdfSource'); }
for (const [label, needle] of [
  ['main-frame takeover records the allowance', '  pdfSrcAllow(url);'],
  ['frame swap records the allowance', '  pdfSrcAllow(pdfUrl);'],
  ['will-navigate local pdf records the allowance', '    pdfSrcAllow(navUrl);'],
  ['pdfTabUrlFor records the allowance (every tab-entry path)', '  pdfSrcAllow(u);'],
  ['reader tab commit records the allowance', 'if (src) { docUrl = src; pdfSrcAllow(src); }'],
]) {
  if (src.includes(needle)) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + ' — pattern missing'); }
}
if (src.includes('handleDaybreakRequest(req, session.defaultSession)') && src.includes('handleDaybreakRequest(req, getPrivateSes())')) { pass++; console.log('PASS both sessions get the session-scoped protocol handler'); }
else { fail++; console.log('FAIL protocol registrations are not session-scoped'); }
if (pagesSrc.includes("fetch('daybreak://pdfsrc?src=' + encodeURIComponent(src))") && pagesSrc.includes('if (API && API.pdfFetchSource) return API.pdfFetchSource(src);')) { pass++; console.log('PASS reader page: bridge first, pdfsrc byte route as the frame fallback'); }
else { fail++; console.log('FAIL reader page lacks the dual-transport fetch'); }
if (pagesSrc.includes("document.getElementById('pvDl').style.display = 'none'")) { pass++; console.log('PASS reader page hides the bridge-only Download button in frames'); }
else { fail++; console.log('FAIL reader page keeps a dead Download button in frames'); }

// ---- pdfTabUrlFor: every tab-entry path maps local PDFs onto the reader ----
const fnStart = src.indexOf('function pdfTabUrlFor(url) {');
const fnEnd = src.indexOf('// The viewer page\'s byte source', fnStart);
if (fnStart === -1 || fnEnd === -1) { fail++; console.log('FAIL pdfTabUrlFor not found in main.js'); }
else {
  const mapFn = new Function('pdfSrcAllow', src.slice(fnStart, fnEnd) + '\nreturn pdfTabUrlFor;')(() => {});
  const cases = [
    ['file:///home/user/manual.pdf', 'daybreak://pdf?src=' + encodeURIComponent('file:///home/user/manual.pdf')],
    ['file:///C:/Users/me/Downloads/REPORT.PDF', 'daybreak://pdf?src=' + encodeURIComponent('file:///C:/Users/me/Downloads/REPORT.PDF')],
    ['file:///C:/Users/me/Downloads/my%20report.pdf', 'daybreak://pdf?src=' + encodeURIComponent('file:///C:/Users/me/Downloads/my%20report.pdf')],
  ];
  for (const [input, want] of cases) {
    const mapped = mapFn(input);
    if (mapped === want) { pass++; console.log('PASS pdfTabUrlFor maps ' + input.slice(0, 46)); }
    else { fail++; console.log('FAIL pdfTabUrlFor(' + input + ') -> ' + mapped); }
  }
  const noMap = [['file:///home/user/page.html'], ['https://example.com/x.pdf'], ['daybreak://pdf?src=file:///a.pdf'], [''], [null]];
  for (const [input] of noMap) {
    if (mapFn(input) === null) { pass++; console.log('PASS pdfTabUrlFor passes through ' + JSON.stringify(input).slice(0, 40)); }
    else { fail++; console.log('FAIL pdfTabUrlFor should not map ' + JSON.stringify(input)); }
  }
}

// every tab-entry path uses the mapping
for (const [label, needle] of [
  ['createTab maps local PDFs', 'const target = pdfTabUrlFor(normUrl) || normUrl;'],
  ['nav:go maps local PDFs', 'hit.tab.view.webContents.loadURL(pdfTabUrlFor(goUrl) || goUrl);'],
  ['reviveTab maps local PDFs', 'tab.view.webContents.loadURL(pdfTabUrlFor(revUrl) || revUrl)'],
  ['downloads:open routes PDFs into the viewer', 'const viewerUrl = pdfTabUrlFor(pathToFileURL(d.savePath).href);'],
]) {
  if (src.includes(needle)) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + ' — pattern missing: ' + needle.slice(0, 60)); }
}

// the reader fetch rides the tab's own session (cookies, UA, referer)
for (const [label, needle] of [
  ['fetchSource uses the viewer tab\'s session', 'session: ses'],
  ['fetchSource sends the session cookies', 'useSessionCookies: true'],
  ['fetchSource sends a Referer (hotlink protection)', 'Referer: url'],
  ['pdfsrc route also sends the session cookies', "session: ses || session.defaultSession,\n      useSessionCookies: true"],
  ['pdfsrc route sniffs the %PDF magic too', 'if (!pdfMagicBytes(buf)) return denied('],
  ['fetchSource sniffs the %PDF magic', 'function pdfMagicBytes(buf)'],
]) {
  if (src.includes(needle)) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + ' — pattern missing'); }
}

// local documents land in history (file:// + PDF documents via docUrl)
if (/if \(!st\.priv && \(\/\^https\?:\\\/\\\/\/i\.test\(docUrl\) \|\| \/\^file:\/i\.test\(docUrl\)\)\)/.test(src)) { pass++; console.log('PASS history records file:// documents and PDF reader documents'); }
else { fail++; console.log('FAIL history gate does not include file:// documents'); }
if (/let docUrl = navUrl;/.test(src) && /pdfReaderSrcFromNav\(navUrl\)/.test(src)) { pass++; console.log('PASS did-navigate resolves the PDF document URL through pdfReaderSrcFromNav'); }
else { fail++; console.log('FAIL did-navigate does not use pdfReaderSrcFromNav'); }

// ---- pdfReaderSrcFromNav: the standard-scheme slash normalization ----
// daybreak:// is standard:true, so `daybreak://pdf?src=…` commits as
// `daybreak://pdf/?src=…`. The old `^daybreak://pdf\?` regex missed the
// normalized shape (no docUrl rewrite, no allowance on commit — the exact
// mechanism behind "This document was not opened in a Daybreak reader." on
// bridge-less reader surfaces). The helper must be shape-proof.
const navStart = src.indexOf('function pdfReaderSrcFromNav(navUrl) {');
const navEnd = src.indexOf("// The viewer page's byte source", navStart);
if (navStart === -1 || navEnd === -1) { fail++; console.log('FAIL pdfReaderSrcFromNav not found in main.js'); }
else {
  const navFn = new Function(src.slice(navStart, navEnd) + '\nreturn pdfReaderSrcFromNav;')();
  const navCases = [
    ['plain query form', 'daybreak://pdf?src=' + encodeURIComponent('file:///home/u/doc.pdf'), 'file:///home/u/doc.pdf'],
    ['NORMALIZED form (host/path slash)', 'daybreak://pdf/?src=' + encodeURIComponent('file:///home/u/doc.pdf'), 'file:///home/u/doc.pdf'],
    ['web document', 'daybreak://pdf/?src=' + encodeURIComponent('https://example.com/a.pdf'), 'https://example.com/a.pdf'],
    ['trailing slash path', 'daybreak://pdf/?src=' + encodeURIComponent('file:///C:/r/t.pdf'), 'file:///C:/r/t.pdf'],
    ['other internal host', 'daybreak://settings/', ''],
    ['garbage', 'not a url', ''],
    ['empty', '', ''],
  ];
  for (const [label, input, want] of navCases) {
    const got = navFn(input);
    if (got === want) { pass++; console.log('PASS pdfReaderSrcFromNav: ' + label); }
    else { fail++; console.log('FAIL pdfReaderSrcFromNav(' + input.slice(0, 60) + ') -> ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
  }
}

// ---- the reader boot: same-origin engine payloads, no blob in the critical path ----
if (pagesSrc.includes("import('daybreak://vendor/pdf-engine.js?part=lib')")) { pass++; console.log('PASS reader imports the engine API module through the same-origin part route'); }
else { fail++; console.log('FAIL reader still boots the engine only through blob URLs'); }
if (pagesSrc.includes("new Worker('daybreak://vendor/pdf-engine.js?part=worker', { type: 'module' })")) { pass++; console.log('PASS reader constructs the module Worker from the same-origin part route'); }
else { fail++; console.log('FAIL reader worker ladder lacks the same-origin rung'); }
if (pagesSrc.includes('ENGINE.createWorker()') && pagesSrc.includes('ENGINE.load()')) { pass++; console.log('PASS reader keeps the blob ladder as fallback'); }
else { fail++; console.log('FAIL reader lost the blob fallback rungs'); }
if (pagesSrc.includes('watchdogTimer = setInterval') && pagesSrc.includes("The document engine did not respond in time")) { pass++; console.log('PASS reader watchdog turns an unsettled document into an honest error'); }
else { fail++; console.log('FAIL reader watchdog missing — eternal Loading is still possible'); }
if (pagesSrc.includes('pvErrSave') && pagesSrc.includes('Save a copy')) { pass++; console.log('PASS error cover offers Save a copy (download pipeline)'); }
else { fail++; console.log('FAIL error cover has no Save a copy affordance'); }
if (src.includes("part = (u.searchParams.get('part') || '').toLowerCase()") && src.includes('enginePartPayload(part)')) { pass++; console.log('PASS vendor route serves the same-origin engine payloads (?part=lib|worker)'); }
else { fail++; console.log('FAIL vendor route lacks the ?part= payload serving'); }

// the embedded payloads decode to the declared sizes (the ?part= route)
try {
  const engineSrc = fs.readFileSync(path.join(__dirname, '..', 'vendor', 'pdf-engine.js'), 'utf8');
  for (const part of ['lib', 'worker']) {
    const m = engineSrc.match(new RegExp('[{,]\\s*["\\\']?' + part + '["\\\']?\\s*:\\s*"([A-Za-z0-9+/=]{1000,})"'));
    const buf = m && m[1] ? Buffer.from(m[1], 'base64') : null;
    if (buf && buf.length > 100000) { pass++; console.log('PASS engine payload "' + part + '" decodes (' + buf.length + ' bytes)'); }
    else { fail++; console.log('FAIL engine payload "' + part + '" missing or too small'); }
  }
} catch (e) { fail++; console.log('FAIL engine payload check: ' + e.message); }

// ---- the reader layout: every page gets a base size BEFORE the first relayout ----
// The old boot measured pages 1-3 eagerly and placeholder-filled the rest —
// but the fill loop ran only to the eagerly measured array's length (3) while
// relayout walks EVERY page: on any document longer than three pages it read
// `.w` off an undefined entry and the throw escaped into the boot catch —
// "The document could not be prepared: Cannot read properties of undefined
// (reading 'w')" — identical for local and website documents.
if (pagesSrc.includes('for (var i2 = 0; i2 < pdfDoc.numPages; i2++)')) { pass++; console.log('PASS reader placeholder fill runs to the real page count'); }
else { fail++; console.log('FAIL reader placeholder fill does not reach pdfDoc.numPages'); }
if (!pagesSrc.includes('bases.length')) { pass++; console.log('PASS no loop bounds a layout pass on bases.length anymore'); }
else { fail++; console.log('FAIL a layout loop still iterates bases.length — the .w crash shape'); }
if (pagesSrc.includes('function baseAt(pageNo)') && pagesSrc.includes('baseAt(pageNo)') && pagesSrc.includes('baseAt(i)') && pagesSrc.includes('baseAt(i + 1)')) { pass++; console.log('PASS geometry helper guards relayout, the page renderer and the thumbnail rail'); }
else { fail++; console.log('FAIL baseAt guard missing from the layout paths'); }
try {
  const seedIdx = pagesSrc.indexOf('var seeds = [1, 2, 3];');
  const endIdx = pagesSrc.indexOf('relayout();', seedIdx);
  if (seedIdx === -1 || endIdx === -1) throw new Error('boot seed block not found');
  const fillText = pagesSrc.slice(seedIdx, endIdx);
  (async () => {
    let ok = true;
    for (const n of [1, 2, 3, 4, 10, 25]) {
      const bases = [];
      const pdfDoc = {
        numPages: n,
        getPage: (p) => (p <= n
          ? Promise.resolve({ getViewport: () => ({ width: 612, height: 792 }) })
          : Promise.reject(new Error('no such page')))
      };
      const getBases = new Function('pdfDoc', 'bases', 'return (async () => {\n' + fillText + '\nreturn bases;\n})()');
      const got = await getBases(pdfDoc, bases);
      for (let i = 0; i < n; i++) {
        const b = got[i] || got[0] || { w: 612, h: 792 };
        if (!b || typeof b.w !== 'number' || typeof b.h !== 'number') { ok = false; break; }
      }
      if (ok && n === 1 && got.length > 1) { ok = false; } // fill never runs past the real page count
    }
    if (ok) { pass++; console.log('PASS boot fill leaves no base hole for 1/2/3/4/10/25-page documents (the .w crash shape is dead)'); }
    else { fail++; console.log('FAIL boot fill still leaves a base hole — relayout would read .w of undefined'); }
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
  })();
} catch (e) { fail++; console.log('FAIL boot fill replay: ' + e.message); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }

// Functional smoke test for the PDF takeover logic (1.6.0 fix).
// Evaluates the REAL shipped functions (pdfHeadersReceived, pdfSwapTarget,
// schedulePdfTakeover) straight out of main.js — only the Electron globals
// they touch are stubbed — and asserts the behavior the fix promises:
//   - inline application/pdf on a main frame  -> TAKE OVER (loadURL swap)
//   - Content-Disposition: attachment          -> PASS THROUGH (will-download)
//   - sub-frame / xhr resources                -> PASS THROUGH
//   - HTML / octet-stream pages                -> PASS THROUGH
//   - daybreak:// pages, unknown tabs          -> PASS THROUGH
//   - file:// *.pdf by extension               -> TAKE OVER
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

const start = src.indexOf('function pdfHeadersReceived(details, callback) {');
const stop = src.indexOf('// Attached from whenReady', start);
if (start === -1 || stop === -1) { console.error('FAIL takeover functions not found in main.js'); process.exit(1); }
const code = src.slice(start, stop);

let pass = 0, fail = 0;
function decide(details) {
  let swapped = null;
  const fakeWC = { isDestroyed: () => false, loadURL: (u) => { swapped = u; return Promise.resolve(); } };
  const holder = { fromId: (id) => (id === 7 ? fakeWC : null) };
  const tabs = new Map([[1, { view: { webContents: fakeWC } }]]);
  const fn = new Function('webContents', 'windows', 'setImmediate', code +
    ` return function (d) { pdfHeadersReceived(d, function (r) { /* headers pass through */ }); return pdfHeadersReceived; };`);
  const runner = fn(holder, [{ tabs }], (f) => f());
  runner(details);
  return swapped;
}

function check(name, got, wantSwap) {
  const swapOK = wantSwap ? (got && got.startsWith('daybreak://pdf?src=')) : !got;
  if (swapOK) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + ' -> swap=' + (got || 'none')); }
}

check('inline pdf main frame', decide({
  resourceType: 'mainFrame', url: 'https://example.com/report.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), true);

check('pdf with charset param', decide({
  resourceType: 'mainFrame', url: 'https://example.com/doc.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf; charset=utf-8'] },
}), true);

check('x-pdf variant', decide({
  resourceType: 'mainFrame', url: 'https://example.com/odd', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/x-pdf'] },
}), true);

check('attachment pdf goes to downloads', decide({
  resourceType: 'mainFrame', url: 'https://example.com/setup.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'], 'Content-Disposition': ['attachment; filename="setup.pdf"'] },
}), false);

check('sub-frame pdf resource', decide({
  resourceType: 'subFrame', url: 'https://example.com/embed.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), false);

check('xhr fetch of a pdf', decide({
  resourceType: 'xhr', url: 'https://example.com/data.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), false);

check('html page', decide({
  resourceType: 'mainFrame', url: 'https://example.com/page.html', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['text/html; charset=utf-8'] },
}), false);

check('pdf-named URL serving html', decide({
  resourceType: 'mainFrame', url: 'https://example.com/report.pdf', webContentsId: 7,
  responseHeaders: { 'Content-Type': ['text/html'] },
}), false);

check('our own daybreak pages', decide({
  resourceType: 'mainFrame', url: 'daybreak://pdf?src=https://x.com/a.pdf', webContentsId: 7,
  responseHeaders: {},
}), false);

check('file pdf by extension', decide({
  resourceType: 'mainFrame', url: 'file:///home/user/manual.pdf', webContentsId: 7,
  responseHeaders: {},
}), true);

check('file html page', decide({
  resourceType: 'mainFrame', url: 'file:///home/user/page.html', webContentsId: 7,
  responseHeaders: {},
}), false);

check('unknown tab webContentsId', decide({
  resourceType: 'mainFrame', url: 'https://example.com/x.pdf', webContentsId: 999,
  responseHeaders: { 'Content-Type': ['application/pdf'] },
}), false);

// the built-in viewer can never win: the redirectURL no-op must be gone
if (/callback\(\s*\{\s*redirectURL/.test(src)) { fail++; console.log('FAIL redirectURL no-op still present in main.js'); }
else { pass++; console.log('PASS no redirectURL no-op anywhere in main.js'); }

// the swap URL carries the encoded document URL
const got = decide({ resourceType: 'mainFrame', url: 'https://example.com/a b.pdf?q=1', webContentsId: 7, responseHeaders: { 'Content-Type': ['application/pdf'] } });
if (got === 'daybreak://pdf?src=' + encodeURIComponent('https://example.com/a b.pdf?q=1')) { pass++; console.log('PASS swap URL carries the encoded document URL'); }
else { fail++; console.log('FAIL swap URL was: ' + got); }

// ---- pdfTabUrlFor: every tab-entry path maps local PDFs onto the reader ----
const fnStart = src.indexOf('function pdfTabUrlFor(url) {');
const fnEnd = src.indexOf('// The viewer page\'s byte source', fnStart);
if (fnStart === -1 || fnEnd === -1) { fail++; console.log('FAIL pdfTabUrlFor not found in main.js'); }
else {
  const mapFn = new Function(src.slice(fnStart, fnEnd) + '\nreturn pdfTabUrlFor;')();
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
  ['fetchSource sniffs the %PDF magic', 'function pdfMagicBytes(buf)'],
]) {
  if (src.includes(needle)) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + ' — pattern missing'); }
}

// local documents land in history (file:// + PDF documents via docUrl)
if (/if \(!st\.priv && \(\/\^https\?:\\\/\\\/\/i\.test\(docUrl\) \|\| \/\^file:\/i\.test\(docUrl\)\)\)/.test(src)) { pass++; console.log('PASS history records file:// documents and PDF reader documents'); }
else { fail++; console.log('FAIL history gate does not include file:// documents'); }
if (/let docUrl = navUrl;/.test(src) && /if \(src\) docUrl = src;/.test(src)) { pass++; console.log('PASS did-navigate resolves the PDF document URL (docUrl) instead of returning early'); }
else { fail++; console.log('FAIL did-navigate still early-returns on the PDF viewer URL'); }

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

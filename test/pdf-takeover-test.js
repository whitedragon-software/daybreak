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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

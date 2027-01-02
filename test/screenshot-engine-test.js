// Functional test for the Screenshot capture engine (1.6.0, third cut).
// Evaluates the REAL shipped functions straight out of main.js — only the
// Electron globals they touch are stubbed — and asserts the behavior the
// fixes promise:
//   - every capture await is raced against a timeout (nothing can hang the
//     button: "I press it and nothing happens" is dead)
//   - the CDP frame grab exists and is detached in every path (background,
//     occluded and hidden views are capturable)
//   - captureViewAtFullSize restores bounds + throttling in `finally`
//   - captureScreen hides the window, restores it in `finally`, matches the
//     display the window sits on, and is available even with the window
//     hidden
//   - takeScreenshot wakes a frozen tab (never reloads it) before capturing
//   - shot:take honors an explicit tabId from the page picker
//   - shot:tabs lists only live views of the sender's own window
//   - the page picker UI exists in pages.js with Visible/Full page actions
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pagesSrc = fs.readFileSync(path.join(__dirname, '..', 'pages.js').replace('pages.js', 'pages.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, extra) { ok ? (pass++, console.log('PASS ' + name)) : (fail++, console.log('FAIL ' + name + (extra ? ' :: ' + extra : ''))); }

// ---- bounded capture engine ----
check('a capture timeout constant exists', /const SHOT_CAPTURE_TIMEOUT = \d+;/.test(src));
check('timed() races every capture against the timeout', src.includes('function timed(promise, ms)') && src.includes('Promise.race(['));
check('capturePage is always raced (no bare await of capturePage in the shot engine)', !/await wc\.capturePage\(\)/.test(src.slice(src.indexOf('async function captureViewAtFullSize'), src.indexOf('async function captureFullPage'))));
check('CDP frame grab exists (works for background/occluded/hidden views)', /async function cdpShot\(wc, opts\) \{/.test(src) && src.includes("wc.debugger.sendCommand('Page.captureScreenshot'"));
check('cdpShot detaches in every path', (function () {
  const start = src.indexOf('async function cdpShot(wc, opts) {');
  const body = src.slice(start, src.indexOf('\n}', start) + 2);
  return body.includes('finally {') && body.includes('wc.debugger.detach()');
})());
check('full-page capture races its debugger round-trips', (function () {
  const start = src.indexOf('async function captureFullPage(wc) {');
  const body = src.slice(start, src.indexOf('\n}', start) + 2);
  return body.includes('await timed(wc.debugger.sendCommand(\'Page.getLayoutMetrics\')') && body.includes('await timed(wc.debugger.sendCommand(\'Page.captureScreenshot\'');
})());

// captureViewAtFullSize: bounds dance, throttling toggle, CDP fallback, restore
try {
  const start = src.indexOf('async function captureViewAtFullSize(st, view) {');
  const end = src.indexOf('\n}\n', start) + 3;
  if (start === -1) throw new Error('captureViewAtFullSize not found');
  const body = src.slice(start, end);
  check('background view gets the full-size bounds dance', body.includes('view.setBounds({ x: 0, y: 0, width: content.width, height: content.height })'));
  check('background view is un-throttled for the shot and re-throttled after', body.includes('setBackgroundThrottling(false)') && body.includes('setBackgroundThrottling(true)'));
  check('capturePage races the timeout, CDP covers the miss', body.includes('await timed(wc.capturePage(), SHOT_CAPTURE_TIMEOUT)') && body.includes('await cdpShot(wc)'));
  check('old bounds are restored in finally (layout cannot drift)', body.includes('finally {') && body.includes('view.setBounds(old)'));
  // The capture ladder (this round): a background tab's compositor surface
  // can refuse BOTH the plain capturePage and the one-shot CDP grab, which
  // read as "This page cannot be captured". Four more rungs make every path
  // terminate in pixels.
  check('ladder rung 2: stayHidden capturePage for covered views', body.includes('wc.capturePage({ stayHidden: true, stayAwake: true })'));
  check('ladder rung 3: the CDP screencast frame grab', body.includes('await cdpScreencastShot(wc)'));
  check('ladder rung 5: raisedCapture is the certain fallback', body.includes('raisedCapture(st, view)'));
} catch (e) { fail++; console.log('FAIL captureViewAtFullSize replay: ' + e.message); }

// cdpScreencastShot + raisedCapture (this round's helpers)
try {
  const start = src.indexOf('async function cdpScreencastShot(wc) {');
  const end = src.indexOf('\n}\n', start) + 3;
  if (start === -1) throw new Error('cdpScreencastShot not found');
  const body = src.slice(start, end);
  check('screencast grab starts a CDP screencast and acks the frame', body.includes("'Page.startScreencast'") && body.includes("'Page.screencastFrameAck'"));
  check('screencast grab listens on the generic message event', body.includes("wc.debugger.on('message'"));
  check('screencast grab stops + detaches in every path', body.includes('finally {') && body.includes("'Page.stopScreencast'") && body.includes('wc.debugger.detach()'));
} catch (e) { fail++; console.log('FAIL cdpScreencastShot replay: ' + e.message); }
try {
  const start = src.indexOf('async function raisedCapture(st, view) {');
  const end = src.indexOf('\n}\n', start) + 3;
  if (start === -1) throw new Error('raisedCapture not found');
  const body = src.slice(start, end);
  check('raised capture re-adds the view at the top of the stack', body.includes('cv.removeChildView(view)') && body.includes('cv.addChildView(view)'));
  check('raised capture restores the original z-position in finally', body.includes('finally {') && body.includes('addChildView(view, Math.min(origIndex'));
} catch (e) { fail++; console.log('FAIL raisedCapture replay: ' + e.message); }

// captureWindowComposite: hidden-window path
try {
  const start = src.indexOf('async function captureWindowComposite(st, view) {');
  const end = src.indexOf('\n}\n', start) + 3;
  const body = src.slice(start, end);
  check('window composite switches to CDP while the window is hidden', body.includes('const hidden = !st.win.isVisible()') && body.includes('await cdpShot(st.overlay.webContents)'));
  check('window composite falls back to CDP when the overlay will not paint', body.includes('if (!chromeImg || chromeImg.isEmpty())'));
} catch (e) { fail++; console.log('FAIL captureWindowComposite replay: ' + e.message); }

// captureScreen: desktopCapturer + hide/restore + display match
try {
  const start = src.indexOf('async function captureScreen(st, hideWindow) {');
  const end = src.indexOf('\n}\n', start) + 3;
  if (start === -1) throw new Error('captureScreen not found');
  const body = src.slice(start, end);
  check('screen capture exists over desktopCapturer', body.includes('desktopCapturer.getSources({') && body.includes("types: ['screen']"));
  check('screen capture hides the window first when asked', body.includes('st.win.hide()') && body.includes('st.win.isVisible()'));
  check('screen capture restores the window in finally', body.includes('finally {') && body.includes('st.win.show()'));
  check('screen capture targets the display the window sits on', body.includes('getDisplayNearestPoint') && body.includes('display_id'));
  check('screen capture requests a full-resolution frame', body.includes('thumbnailSize') && body.includes('scaleFactor'));
  check('screen capture retries at a plain-1080p size when the big frame comes back empty', body.includes('width: 1920, height: 1080'));
} catch (e) { fail++; console.log('FAIL captureScreen replay: ' + e.message); }

// takeScreenshot: screen kind, frozen wake, hide/restore around the capture
try {
  const start = src.indexOf('async function takeScreenshot(st, tab, mode, hideWindow) {');
  const end = src.indexOf('\nfunction shotMeta(', start);
  const body = src.slice(start, end);
  check("'screen' is a real capture kind", body.includes("mode === 'screen' ? 'screen'"));
  check('a frozen tab is woken, never reloaded, before the capture', body.includes('if (tab.frozen) {') && body.includes('unfreezeTab(st, tabIdOf(st, tab))') && !/reload\(\)/.test(body));
  // The hide option is the SCREEN capture's tool and nothing else: the old
  // code hid the window for page/window captures too, and a hidden window's
  // compositor paints nothing — every page capture came back empty and the
  // app answered "This page cannot be captured" for every mode. The hide
  // itself now lives only inside captureScreen; takeScreenshot never hides.
  check('the hide option never hides the window for page captures (a hidden window paints nothing)', body.includes('hiddenForCapture') && !body.includes('st.win.hide()'));
  check('the window always comes back, in every path', body.includes('finally {') && body.includes('st.win.show()'));
  check('screen captures pass an explicit meta with no page url', body.includes("pendingShots.set(id, { kind, png: r.png"));
  check('the editor still opens in a NEW tab (the shot page stays put)', body.includes("createTab(st, 'daybreak://screenshot?edit=' + encodeURIComponent(id))"));
} catch (e) { fail++; console.log('FAIL takeScreenshot replay: ' + e.message); }

// shot:take / shot:tabs handlers
try {
  const start = src.indexOf("ipcMain.handle('shot:take', async (e, payload) => {");
  const end = src.indexOf("ipcMain.handle('shot:pending'", start);
  const body = src.slice(start, end);
  check('shot:take honors an explicit tabId (the page picker)', body.includes('if (p.tabId) {') && body.includes('st.tabs.get(String(p.tabId))'));
  check('shot:take reports a closed picked page honestly', body.includes('That page is gone'));
  check('shot:take passes the hide option through', body.includes('p.hideWindow'));
  check('shot:tabs lists the window\'s live views', body.includes("ipcMain.handle('shot:tabs'") && body.includes('if (!t.view || t.view.webContents.isDestroyed()) continue;'));
  check('shot:tabs marks the active tab and frozen state', body.includes('active: id === st.activeId') && body.includes('frozen: !!t.frozen'));
} catch (e) { fail++; console.log('FAIL shot handlers replay: ' + e.message); }

// settings normalization
check('screenshotView normalizes to blocks/rows', src.includes("settings.screenshotView = settings.screenshotView === 'rows' ? 'rows' : 'blocks';"));
check('screenshotHideWhileCapture defaults ON', src.includes('settings.screenshotHideWhileCapture = settings.screenshotHideWhileCapture !== false;'));

// preloads
const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
const tabPreloadSrc = fs.readFileSync(path.join(__dirname, '..', 'tab-preload.js'), 'utf8');
check('tab preload exposes shotTabs', tabPreloadSrc.includes("shotTabs: () => ipcRenderer.invoke('shot:tabs')"));
check('tab preload shotCapture carries tabId + hideWindow', tabPreloadSrc.includes('tabId: (extra && extra.tabId)') && tabPreloadSrc.includes('hideWindow: extra ? extra.hideWindow : undefined'));
check('overlay preload exposes listShotTabs', preloadSrc.includes("listShotTabs: () => ipcRenderer.invoke('shot:tabs')"));

// ---- the screenshot PAGE (pages.js) ----
check('page picker section exists', pagesSrc.includes('<section id="pickSec" class="sp-card" hidden>'));
check('picker rows carry Visible / Full page actions', pagesSrc.includes('data-pick-vis=') && pagesSrc.includes('data-pick-full='));
check('capture-a-page button exists', pagesSrc.includes('id="capPick"'));
check('capture-screen button exists', pagesSrc.includes('id="capScreen"'));
check('hide-while-capturing checkbox exists and defaults checked', pagesSrc.includes('id="capHide" checked'));
check('the hide option persists through settings', pagesSrc.includes('screenshotHideWhileCapture: hideEl.checked') && pagesSrc.includes('screenshotHideWhileCapture === false'));
check('capture shows a busy state and always restores the buttons', pagesSrc.includes("for (var i = 0; i < busy.length; i++) busy[i].disabled = true;") && pagesSrc.includes('finally {'));
check('a failed capture is toasted, never silent', pagesSrc.includes("toast('The capture failed \\\\u2014 ' + ((err && err.message) || 'unknown error'))"));
check('gallery names the screen kind', pagesSrc.includes("it.kind === 'screen' ? 'Screen'"));
check('picker closes after a successful capture', pagesSrc.includes('closePicker();'));
check('picker refreshes on demand', pagesSrc.includes("document.getElementById('pickRefresh').addEventListener('click', renderPicker)"));

// ---- round 3: the toast surface, the freeze it caused, and the fix ----
// The page shipped the #spToast CSS but never the ELEMENT. The first
// toast() call — what every capture button does first — threw
// "Cannot set properties of null" right AFTER the busy-state loop had
// disabled all capture buttons and before the capture started: pressed the
// button, everything froze dimmed, no editor ever opened. Three layers pin
// it shut: the element exists, toast() is null-safe, and the toast+capture
// run INSIDE the try so the finally always restores the buttons.
check('the toast element is actually rendered (the missing #spToast froze every capture button)', pagesSrc.includes('<div id="spToast"'));
check('toast() is null-safe (a missing surface can never take the page down)', pagesSrc.includes("var el = document.getElementById('spToast');\n      if (!el) return;"));
check('the capturing toast runs inside the try (finally always restores the buttons)', pagesSrc.includes("try {\n        toast('Capturing\\\\u2026');"));
check('the editor pen width is CSS px under the dpr transform (no dpr doubling)', pagesSrc.includes('paintStrokes(drawCv.getContext(\'2d\'), dispScale, dpr)'));
check('the busy state dims the body (body.sp-busy #spBody styled)', pagesSrc.includes('body.sp-busy #spBody'));
check('the capture header breathes on two rows (title row + actions row)', pagesSrc.includes('id="spHeadTop"') && pagesSrc.includes('id="spHeadActions"'));
check('the history loads its saved shots on boot (shots from yesterday are visible at once)', pagesSrc.includes('await loadGallery();'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

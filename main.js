const { app, BaseWindow, WebContentsView, ipcMain, protocol, session, shell, Menu, clipboard, dialog, safeStorage, screen, nativeImage, net, Notification, nativeTheme, powerMonitor, webContents, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL, fileURLToPath } = require('url');
const { randomUUID, createHmac, createHash, randomInt, scryptSync, timingSafeEqual } = require('crypto');
const pages = require('./pages.js');

// ---- main-process crash guard -------------------------------------------------
// An uncaught exception in the main process used to pop the OS-level "A
// JavaScript error occurred in the main process" dialog and kill the whole
// browser — every running download with it. A single handler bug (one API
// call that doesn't exist, e.g. DownloadItem#getReferrer, which crashed real
// installs the instant a download started) must never take the app down, so
// uncaught exceptions and rejected promises are logged — to the console and
// to daybreak-error.log next to the profile — and the process keeps running.
// Logging is capped at three entries per unique message per run, so a
// repeating fault can't spam the dialog-free console or fill the disk.
const mainErrorSeen = new Map();
function logMainError(kind, err) {
  const msg = String((err && (err.stack || err.message)) || err || 'unknown');
  try { console.error('[Daybreak] ' + kind + ':', msg); } catch (e) { /* console may not exist yet */ }
  try {
    const seen = mainErrorSeen.get(msg) || 0;
    if (seen >= 3) return;
    mainErrorSeen.set(msg, seen + 1);
    fs.appendFile(path.join(app.getPath('userData'), 'daybreak-error.log'),
      new Date().toISOString() + ' [' + kind + '] ' + msg + '\n', () => {});
  } catch (e) { /* getPath can fail ultra-early — the console already has it */ }
}
process.on('uncaughtException', (err) => logMainError('uncaughtException', err));
process.on('unhandledRejection', (err) => logMainError('unhandledRejection', err));

// A fully self-contained static page (its own theme system, its own
// localStorage-backed persistence) — unlike the other internal pages, it
// doesn't need generating per request. It's also by far the largest asset
// in the app, so it's read from disk on first visit rather than at startup:
// the cold-start path no longer pays for a page most sessions never open.
let twoFaHtml = null;
function getTwoFaHtml() {
  if (twoFaHtml === null) twoFaHtml = fs.readFileSync(path.join(__dirname, '2FA.html'), 'utf8');
  return twoFaHtml;
}

// Most of what shows up in the terminal when running via `npm start` is
// Chromium's own low-level network-stack logging (STUN lookups failing for
// ad-network hosts that are now blocked, SSL handshake noise from those
// same hosts, internal debug markers) — normally invisible in a packaged
// app because nothing is attached to stdout/stderr to display it. It's
// expected side-effect noise from blocking those hosts, not an error in
// this app, but there's no reason to leave it this verbose in a dev
// console. Must be set before the app is ready.
app.commandLine.appendSwitch('log-level', '3'); // fatal only
app.commandLine.appendSwitch('disable-logging');

// Pin Chromium's UI language to English. Without it the date/time input
// pickers (the Calendar dialog), native select popups, context menus and
// every Chromium-drawn control follow the OS locale — on a Chinese-language
// machine the Calendar's time pickers read 上午/下午 and spell-check and
// menu chrome localize too. Daybreak's own interface is English-only, so
// the engine underneath it should speak the same language. Must be set
// before the app is ready.
app.commandLine.appendSwitch('lang', 'en-US');

// Real compositor-level performance work, not app-side workarounds. Both
// are well-established, broadly-shipped Chromium flags (used by e.g.
// VS Code and Slack's Electron builds): GPU rasterization moves paint
// work off the CPU onto the GPU, and zero-copy avoids an extra memory
// copy when handing rasterized tiles to the GPU. Left off is Chromium's
// own conservative default for compatibility with unusual GPU drivers;
// on typical hardware this is a genuine rendering-throughput win, not a
// placebo flag.
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// Page-load speed, refined for the tiered tab lifecycle (see startTabLifecycle):
//   - disable-renderer-backgrounding: invisible pages' renderer processes
//     keep normal OS priority instead of being demoted. Needed so a page
//     opened in a BACKGROUND tab still parses and renders at full speed
//     while it loads; the lifecycle's own throttle tier takes over once a
//     settled background tab has been hidden for a while.
//   - disable-backgrounding-occluded-windows: a window fully covered by
//     other windows keeps rendering normally.
// Left OFF on purpose is --disable-background-timer-throttling: with it,
// NOTHING ever throttled, so a pile of idle background tabs burned CPU
// forever. Timer/animation throttling is now the lifecycle's first tier —
// applied per tab (wc.setBackgroundThrottling) with the same exceptions a
// mainstream browser makes: the active tab, anything audible, a tab still
// loading, and a page the user typed into all keep full speed.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// A larger HTTP disk cache. Chromium's adaptive default is small; a
// fixed 256 MB budget lets repeat visits serve far more of their
// sub-resources from disk instead of re-fetching them, which is the
// single biggest lever on REPEAT page-load time. One flag per browser
// profile, applied by Chromium itself.
app.commandLine.appendSwitch('disk-cache-size', '268435456');

// Best-effort attempt at lifting Chromium's per-host socket ceiling. The
// stock cap is 6 sockets per host on HTTP/1.1 — and the turbo download
// engine opens up to 16-32 parallel ranged requests against ONE host, so on
// single-connection-throttled download servers 10 of every 16 connections
// sat queued behind the socket pool while the user's bandwidth idled.
// IMPORTANT: this switch is a Bromite/ungoogled-chromium patch, NOT upstream
// Chromium — stock Electron builds silently ignore it and keep the 6-socket
// pool. It stays here because it costs nothing and works on patched builds;
// the fix that actually works everywhere is the engine's own host-share
// governor (dlHostEngines / dlPumpHost below): it keeps each download's
// queued dial depth shallow and splits the pool fairly when a second
// download targets the same host — the "the other file makes zero progress
// while this one sits at a hundred percent" report. HTTP/2 hosts multiplex
// over one connection anyway, so none of this changes anything for them.
// Must be set before the app is ready.
app.commandLine.appendSwitch('max-connections-per-host', '32');

// Renderer process pool. Every tab here is its own WebContents, and
// Chromium's default process model gives each one its OWN renderer
// process — a dozen idle tabs can easily mean a dozen renderers at
// 60–120 MB each, which is most of what "browsers eat RAM" means. A
// process limit makes Chromium share renderers across same-partition
// tabs, the same trade Chrome itself makes when it derives a cap from
// system RAM. The cap scales with the machine — big-RAM machines get
// more parallelism headroom, small machines share more aggressively,
// which is exactly where the savings matter most. The private window's
// in-memory partition never shares a process with the default session
// (Chromium isolates by partition), so privacy isolation is untouched.
const _sysTotalMB = (function () { try { return require('os').totalmem() / (1024 * 1024); } catch (e) { return 8192; } })();
const RENDERER_PROC_LIMIT = Math.max(2, Math.min(8, Math.round((_sysTotalMB / 1024) * 0.75)));
app.commandLine.appendSwitch('renderer-process-limit', String(RENDERER_PROC_LIMIT));

// Chromium's intensive wake-up throttling — the flag Chrome ships on
// desktop: a HIDDEN page's timers collapse to one wake per minute after
// five minutes hidden, on top of the budgeted throttling the lifecycle's
// first tier applies per tab. Between the two, an unprotected idle
// background tab spends essentially no CPU. Active tabs are never
// affected — this only ever touches hidden pages.
app.commandLine.appendSwitch('enable-features', 'IntensiveWakeUpThrottling');

// Chromium's own background network services, switched off wholesale.
// Daybreak ships ZERO server-side features — no Safe Browsing, no
// component updates it consumes, no translate, no autofill server — so
// the periodic component-updater wake-ups, certificate-auxiliary fetches
// and variation-header chatter are pure CPU/RAM/network cost with no
// benefit. This is the same switch Chrome itself passes in its own test
// and kiosk harnesses; page networking (the web the user browses) is not
// touched, only Chromium's background maintenance traffic.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
// Crash reporting machinery: Electron spins up a Crashpad handler process
// (resident RAM + a fault-tolerant pipe) that Daybreak has no use for —
// crashes are logged to the console like any other failure. One process
// fewer, always.
app.commandLine.appendSwitch('disable-breakpad');

// Chromium features switched off to shave idle CPU and RAM. One COMBINED
// switch — repeated appendSwitch calls with the same name overwrite each
// other (the last one silently wins), so the platform-conditional entry
// below is pushed into the same list. Unknown feature names are ignored by
// Chromium, so this list is safe to grow:
//   Translate / TranslateUI — the translate bubble and its model machinery;
//     Daybreak never offers translation, so the infrastructure is dead weight.
//   MediaRouter — Cast/presentation discovery; its background scanning keeps
//     waking the network stack for a browser with no cast UI.
//   BackForwardCache — Chromium's second, memory-resident copy of recently
//     navigated pages; Daybreak already keeps its own per-tab snapshots and
//     Memory Saver tiers, so the duplicate page trees are pure extra RAM.
//   AutofillServerCommunication — no server-assisted autofill; stops the
//     metadata upload/download chatter.
//   OptimizationGuideModelDownloading / OptimizationHintsFetching /
//     OptimizationTargeting — Chromium's on-device ML model downloads and
//     hint fetches; nothing in this browser consumes them.
const _disableFeatures = [
  'Translate', 'TranslateUI', 'MediaRouter', 'BackForwardCache',
  'AutofillServerCommunication',
  'OptimizationGuideModelDownloading', 'OptimizationHintsFetching', 'OptimizationTargeting',
  // NotificationTriggers — Chromium's service-worker-scheduled background
  // notifications; Daybreak's reminders fire from the main process, so the
  // whole trigger storage/wake machinery is dead weight.
  'NotificationTriggers'
];
// Windows-only renderer/compositor interaction flag (shipped by VS Code):
// Chromium's native occlusion tracker can misjudge covered Electron
// windows and leave them throttled or unrendered; skipping the native
// calculation keeps every window's paint pipeline moving. No effect on
// other platforms, so it is only added there.
if (process.platform === 'win32') {
  _disableFeatures.push('CalculateNativeWinOcclusion');
}
app.commandLine.appendSwitch('disable-features', _disableFeatures.join(','));

const TAB_ROW_HEIGHT = 36;
const NAV_ROW_HEIGHT = 40;
const BOOKMARKS_BAR_HEIGHT = 32;
const MIN_WIDTH = 480;
const MIN_HEIGHT = 360;
// Tiered tab lifecycle (Memory Saver). Three escalating tiers, swept every
// LIFECYCLE_SWEEP_MS, all gated by settings.memorySaverEnabled:
//   1. THROTTLE — after THROTTLE_AFTER_MS hidden, Chromium's own background
//      throttling is enabled on the tab: timers collapse to a budgeted wake
//      rate and the (unpainted) animation pipeline stops. Full speed stays
//      for the protected set below.
//   2. FREEZE — after settings.freezeDelayMin minutes hidden, a tab with
//      NO live media/websocket is frozen through the DevTools protocol
//      (Page.setWebLifecycleState 'frozen'): JavaScript pauses, the DOM,
//      typed values and the whole heap stay in RAM, and returning to the
//      tab resumes it instantly — no reload, no lost state.
//   3. DISCARD — the old Memory Saver behavior (renderer killed, tab
//      reloads on revisit) happens ONLY under real pressure: system free
//      RAM under settings.discardRamMB, or frozen-tab count above
//      settings.frozenTabCap. BOTH TIERS SHIP DISABLED (0) since 1.5.0 —
//      the user's standing request is that Memory Saver must never force
//      a tab to reload, so a tab keeps its state no matter how long it
//      sits in the background; only a value set deliberately in Settings
//      re-arms these tiers. A discarded tab's last snapshot (scroll +
//      form values, captured on visibilitychange) is restored after the
//      reload.
// Protected everywhere — never throttled, frozen or discarded: the active
// tab, pinned tabs, anything currently audible, a page using WebRTC, a page
// the user typed into (form-dirty), a tab still loading or showing DevTools,
// and every host in settings.neverDiscardSites.
const LIFECYCLE_SWEEP_MS = 15 * 1000;
const THROTTLE_AFTER_MS = 30 * 1000;
// Absolute RAM floor: even with a higher user threshold, discards never
// stop trying to relieve pressure below this point (burst-limited, see
// DISCARD_BURST_MAX — freed memory reports back asynchronously, so one
// sweep must never empty the whole window).
const DISCARD_BURST_MAX = 6;
// Cap on a tab's in-memory form/scroll snapshot (JSON bytes) — a pathological
// page (ten thousand filled fields) must not turn the snapshot itself into
// the memory problem it is meant to solve.
const PAGE_STATE_MAX_BYTES = 64 * 1024;
// Hover-card thumbnails are small JPEGs; this prefix turns the raw bytes
// into something an <img> can render directly.
const PREVIEW_DATA_URL_PREFIX = 'data:image/jpeg;base64,';
// Archived tabs ("deep parking"): user-parked tabs keep only their URL,
// title, favicon, pinned flag and snapshot in archived-tabs.json — no
// renderer, no view, no RAM.
const ARCHIVED_MAX = 100;
const HISTORY_MAX = 5000; // real ceiling on long-session memory/disk growth, not unbounded accumulation
const DOWNLOADS_MAX = 500;
// Spinner hard cap. A page can keep a hung sub-resource (a black-holed ad
// request, most commonly) alive indefinitely, which keeps the session's
// loading state true forever; without a cap the tab spinner would never
// turn off even though the page itself is usable.
const SPINNER_MAX_MS = 15 * 1000;
// Cap on how much of a page's source is kept in memory for view-source.
const VIEW_SOURCE_MAX_CHARS = 5 * 1024 * 1024;

// Private (incognito) browsing is a WINDOW-level thing here, exactly like
// Chrome: a private window runs in its own session partition, and every
// tab inside it is private by construction — there is no per-tab privacy
// flag left anywhere. A partition name WITHOUT the "persist:" prefix is
// purely in-memory: cookies, cache, localStorage and service workers
// exist only for the current app run and are never written to disk.
// Created lazily — every caller runs after the app is ready.
const PRIVATE_PARTITION = 'daybreak-private';
let privateSes = null;
function getPrivateSes() {
  if (!privateSes) privateSes = session.fromPartition(PRIVATE_PARTITION);
  return privateSes;
}

// Chrome wipes an incognito profile the moment its LAST window closes —
// the data shouldn't outlive the browsing that created it, even though
// the app itself keeps running. Same deal here: when no private window is
// left, drop everything the in-memory partition accumulated (cookies,
// storage, service workers, cache). If a new private window opens right
// after, it simply starts clean.
function maybeWipePrivateSession() {
  if (privateSes && !windows.some((st) => st.priv)) {
    privateSes.clearStorageData().catch(() => {});
    privateSes.clearCache().catch(() => {});
  }
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'daybreak', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

// User-accepted certificate exceptions (the "Proceed to … (unsafe)" button
// on a certificate error page). host → Set of certificate fingerprints the
// user explicitly accepted for that host. Kept in memory only: nothing is
// pre-accepted, nothing survives a restart, and only an exact host+
// fingerprint pair observed in a REAL prior denial (lastDeniedCert below)
// can ever be added. lastDeniedCert remembers the fingerprint of the most
// recent main-frame denial per host so the error page's accept button binds
// to something that was actually seen, not to whatever a page claims.
const allowedCerts = new Map();
const lastDeniedCert = new Map();

// Without this handler Chromium just denies (and logs) every certificate
// error uniformly; with it, denied errors still flow into did-fail-load and
// produce the "Your connection is not private" error page, while an
// explicitly accepted exception re-runs verification as successful.
// Sub-frame certificate errors are never accepted.
app.on('certificate-error', (event, _webContents, url, _error, certificate, callback, isMainFrame) => {
  let host = '';
  try { host = new URL(url).hostname; } catch (e) { /* unparseable — deny below */ }
  const fingerprint = certificate && certificate.fingerprint;
  if (isMainFrame && host && fingerprint) {
    const accepted = allowedCerts.get(host);
    if (accepted && accepted.has(fingerprint)) {
      event.preventDefault();
      callback(true);
      return;
    }
    lastDeniedCert.set(host, fingerprint);
  }
  callback(false);
});

// ---------------- windows (multi-window state) ----------------

// Every browser window — normal or private — is a fully self-contained
// state object: its own BaseWindow, its own overlay (toolbar) view, its
// own tab map and active tab. Nothing browser-related is global anymore,
// so a private window and a normal window can live side by side without
// ever sharing tabs, sessions or UI state.
const windows = []; // every live browser window state, in creation order

function createBrowserState(priv) {
  return {
    priv: !!priv,
    // Private windows start with dark chrome; the user can flip this to get
    // the light look for THIS window only (the toggle lives in the menu and
    // on the Private badge). Normal windows never use it.
    privLight: false,
    win: null,
    overlay: null,
    /** @type {Map<string, { view: import('electron').WebContentsView, title: string, url: string, loading: boolean, pinned: boolean, lastHistoryId: string|null }>} */
    tabs: new Map(),
    activeId: null,
    overlayExtra: 0,
    lastLayoutKey: '',
    dragging: false,
    dragFixedSize: null, // {width, height} captured at drag start, re-asserted on every move
    pushTimer: null,
    // Pending "Save password?" bar state (see the pw:capture handler).
    // The password itself lives ONLY here in the main process — the overlay
    // is told the host and username, nothing else.
    pwPrompt: null,
    // Site-permission prompt queue (see the site permissions section): one
    // bubble at a time, requests raised by a background tab park until that
    // tab is active. `permActive` is the record currently shown.
    permQueue: [],
    permActive: null,
    // Cross-window tab drags: when a tab from another window is dragged
    // over this one, its overlay shows an insertion line and reports the
    // exact strip index it computed from its own DOM geometry; the drop
    // resolver consumes that hint if it is still fresh. lastFocusedAt
    // breaks ties when two windows overlap under the cursor.
    lastFocusedAt: 0,
    dropHintActive: false,
    dropHintIndex: null,
    dropHintAt: 0,
    // Tab groups are per-window, per-run state: id → { id, name, color,
    // collapsed, createdAt }. Members are tracked on the tabs themselves
    // (tab.group); a group with no members is pruned immediately, so what
    // the overlay is pushed always describes real, non-empty groups.
    groups: new Map(),
    // Spare renderer pool: pre-created, about:blank-parked WebContentsViews
    // waiting to become real tabs with their renderer process already warm
    // (see the topUpSpareView / createTabView pair).
    spareViews: [],
    // Split screen: null, or { a, b, ratio } while two tabs share the
    // content area side by side (a = left pane, b = right pane, ratio =
    // the LEFT pane's share of the space between the panes). splitPicking
    // is the intermediate state right after "Split screen" is pressed:
    // pane A already owns the left half and the full-window overlay hosts
    // the "choose a tab for the right half" panel. `divider` is the thin
    // draggable WebContentsView between the panes (lazily created).
    split: null,
    splitPicking: false,
    divider: null,
    // The app-lock cover view (daybreak://lock, see the lock section):
    // created on first lock, kept for the window's lifetime, attached on
    // top of everything while locked and removed again on unlock.
    lockView: null
  };
}

function winAlive(st) {
  return !!(st.win && !st.win.isDestroyed());
}
function overlayAlive(st) {
  return !!(st.overlay && !st.overlay.webContents.isDestroyed());
}

// Which window does an IPC sender belong to? Both the overlay (toolbar)
// and every tab view of a window route back to that window's state — IPC
// handlers never guess "the one window" anymore.
function stateFromSender(sender) {
  if (!sender) return null;
  for (const st of windows) {
    if (overlayAlive(st) && st.overlay.webContents === sender) return st;
    // The split divider view (which hosts the same overlay preload) is its
    // own webContents — resolve it to the window whose split it serves.
    if (st.divider && !st.divider.webContents.isDestroyed() && st.divider.webContents === sender) return st;
    // Same for the app-lock cover: its page talks IPC too (the unlock
    // attempt), so a sender inside it resolves to the window it covers.
    if (st.lockView && !st.lockView.webContents.isDestroyed() && st.lockView.webContents === sender) return st;
    for (const [, tab] of st.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents === sender) return st;
    }
    // Parked spare views are not tabs yet, but a spare parked on an internal
    // page is ALREADY RUNNING that page — its boot-time IPC (env, settings,
    // tiles, the shared store) must resolve to the window that owns the
    // pool, or the parked page would boot on defaults and the park-hit
    // reopen path in createTab would surface that wrong boot as the tab.
    if (st.spareViews && st.spareViews.length) {
      for (const spare of st.spareViews) {
        if (spare && !spare.webContents.isDestroyed() && spare.webContents === sender) return st;
      }
    }
  }
  return null;
}

// Shorthand for IPC handlers that resolve their window from the sender.
function stateFromEvent(e) {
  return stateFromSender(e ? e.sender : null);
}

// Tab ids are UUIDs, unique across all windows — resolve the owning window
// from the id alone.
function stateFromTabId(id) {
  for (const st of windows) {
    if (st.tabs.has(id)) return st;
  }
  return null;
}

// Group ids are window-local; resolve the owning window from the id alone.
// Empty groups are pruned on principle, so a missing group means the sender
// is talking about one that no longer exists — the handlers treat that as
// a no-op rather than resurrecting it.
function stateFromGroupId(groupId) {
  for (const st of windows) {
    if (st.groups.has(groupId)) return st;
  }
  return null;
}

function findTab(id) {
  for (const st of windows) {
    const tab = st.tabs.get(id);
    if (tab) return { st, tab };
  }
  return null;
}

// ---------------- persisted data ----------------

function dataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function loadJSON(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function saveJSON(name, data) {
  try {
    // Compact output: these files are only ever read back by loadJSON, so
    // pretty-printing only made them ~30-40% larger and slower to write —
    // history alone can be 5000 entries.
    fs.writeFileSync(dataFile(name), JSON.stringify(data));
  } catch (e) {
    console.error('Failed to save', name, e);
  }
}

const saveTimers = {};
function saveJSONDebounced(name, getData) {
  if (saveTimers[name]) clearTimeout(saveTimers[name]);
  saveTimers[name] = setTimeout(() => {
    delete saveTimers[name];
    saveJSON(name, getData());
  }, 300);
}

// ---------------- store-change broadcasts (internal-page auto-sync) ----------------

// Internal pages fetch their data once when they load. Before this, any
// change made elsewhere — a bookmark from the star button, a saved password
// from the save bar, a download finishing — left every already-open manager
// page stale until a manual reload. Every persistence funnel below now also
// announces the change here: each open tab gets a tiny 'store:changed'
// message naming the data kind, and the internal pages re-fetch and
// re-render themselves in place (web pages receive the message too but have
// no listener — the bridge is only exposed to daybreak:// pages). The
// toolbar overlay keeps its own dedicated pushStateAll() sync on top of
// this; the two mechanisms never interact.
function broadcastStore(kind) {
  for (const st of windows) {
    // The toolbar overlay listens too: the downloads button's badge and the
    // ad-block shield's counter are driven by the same announcements the
    // internal pages use.
    if (overlayAlive(st)) {
      try { st.overlay.webContents.send('store:changed', kind); } catch (e) { /* never let a notice break a save */ }
    }
    for (const [, tab] of st.tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      // Only our own pages listen ('store:changed' rides the internalAPI
      // bridge, which exists solely on daybreak:// documents). Serializing
      // the message into every open website was pure overhead — it crossed
      // IPC for each navigation burst and was dropped on arrival — so the
      // broadcast now reads each view's current URL (a cheap synchronous
      // call) and spends the message only where a listener can exist.
      let url = '';
      try { url = tab.view.webContents.getURL(); } catch (e) { continue; }
      if (!url.startsWith('daybreak:')) continue;
      try { tab.view.webContents.send('store:changed', kind); } catch (e) { /* never let a notice break a save */ }
    }
    // Parked spares run internal pages too (the park-hit instant reopen) —
    // they listen for exactly the same announcements, or a page that became
    // a tab while parked would show pre-park data until something else
    // happened to refresh it.
    if (st.spareViews && st.spareViews.length) {
      for (const spare of st.spareViews) {
        if (!spare || spare.webContents.isDestroyed()) continue;
        let url = '';
        try { url = spare.webContents.getURL(); } catch (e) { continue; }
        if (!url.startsWith('daybreak:')) continue;
        try { spare.webContents.send('store:changed', kind); } catch (e) { /* never let a notice break a save */ }
      }
    }
  }
}
const broadcastTimers = {};
// History and downloads change in bursts (every navigation, every download
// progress tick), so their announcements are coalesced the same way their
// disk writes are debounced — at most one message per kind per 200ms.
function broadcastStoreDebounced(kind) {
  if (broadcastTimers[kind]) return;
  broadcastTimers[kind] = setTimeout(() => {
    delete broadcastTimers[kind];
    broadcastStore(kind);
  }, 200);
}

// ---------------- the shared page store (daybreak:// cross-page sync) ----------------
//
// daybreak:// pages are SEPARATE ORIGINS: the protocol is registered with
// standard:true, so daybreak://newtab, daybreak://tasks, daybreak://time and
// daybreak://weather each own an isolated localStorage — a key written on one
// page never appears on another, and the storage event never fires across
// them. That is exactly why the Tasks app and the New Tab's Tasks widget
// stopped seeing each other's data. Any state two internal pages share — the
// Tasks list, the clock style, the weather places, the world-clock zones —
// therefore lives HERE, in the main process: one authoritative in-memory
// object behind a debounced disk write, read and written through
// internalAPI.sharedStoreGet / sharedStoreSet. Every write is pushed back out
// to the open internal pages with the NEW VALUE attached, so a page
// re-renders from the push alone (no re-read round-trip), and the sender
// receives its own echo too — one render path for local and remote changes.
let sharedStore = loadJSON('shared-store.json', {});
if (!sharedStore || typeof sharedStore !== 'object' || Array.isArray(sharedStore)) sharedStore = {};
function sharedStoreKeyOk(key) {
  return typeof key === 'string' && key.length > 0 && key.length <= 120;
}
ipcMain.handle('sharedstore:get', (e, key) => {
  if (!sharedStoreKeyOk(key)) return null;
  return Object.prototype.hasOwnProperty.call(sharedStore, key) ? sharedStore[key] : null;
});
ipcMain.handle('sharedstore:set', (e, key, value) => {
  if (!sharedStoreKeyOk(key)) return false;
  sharedStore[key] = value;
  saveJSONDebounced('shared-store.json', () => sharedStore);
  // Fan the new value out: overlays (which host the widgets' page shells in
  // some surfaces) and every tab currently showing one of our own pages —
  // the same daybreak-only filter broadcastStore uses, so websites never
  // receive the message at all.
  for (const st of windows) {
    if (overlayAlive(st)) {
      try { st.overlay.webContents.send('dbstore:changed', { key, value }); } catch (err) { /* cosmetic */ }
    }
    for (const [, tab] of st.tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      let url = '';
      try { url = tab.view.webContents.getURL(); } catch (err) { continue; }
      if (!url.startsWith('daybreak:')) continue;
      try { tab.view.webContents.send('dbstore:changed', { key, value }); } catch (err) { /* cosmetic */ }
    }
    // The same rule the store:changed broadcast follows: parked spares are
    // live internal pages and must see the echo, or the park-hit reopen
    // would surface a Tasks/Weather widget frozen at park time.
    if (st.spareViews && st.spareViews.length) {
      for (const spare of st.spareViews) {
        if (!spare || spare.webContents.isDestroyed()) continue;
        let url = '';
        try { url = spare.webContents.getURL(); } catch (err) { continue; }
        if (!url.startsWith('daybreak:')) continue;
        try { spare.webContents.send('dbstore:changed', { key, value }); } catch (err) { /* cosmetic */ }
      }
    }
  }
  return true;
});

// Bookmarks and their folders share one file. Older versions stored a bare
// array of bookmarks — that shape still loads (no folders), while new saves
// write { folders, items }. A folder is { id, name, createdAt }; a bookmark
// inside one carries a folderId, and a bookmark without one sits at the top
// level — which is what the bookmarks bar, the New Tab tiles and the
// manager's "Top level" scope show.
const rawBookmarkFile = loadJSON('bookmarks.json', []);
let bookmarks = Array.isArray(rawBookmarkFile)
  ? rawBookmarkFile
  : (rawBookmarkFile && Array.isArray(rawBookmarkFile.items) ? rawBookmarkFile.items : []);
let bookmarkFolders = (!Array.isArray(rawBookmarkFile) && rawBookmarkFile && Array.isArray(rawBookmarkFile.folders))
  ? rawBookmarkFile.folders
  : [];
// Normalize what loaded: drop junk folder records, heal dangling folderIds
// (a folder deleted by a hand-edited file must not strand its members).
bookmarkFolders = bookmarkFolders
  .filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id)
  .map((f) => ({ id: f.id, name: String(f.name || 'Folder').trim().slice(0, 100) || 'Folder', createdAt: Number(f.createdAt) || Date.now() }));
{
  const folderIdSet = new Set(bookmarkFolders.map((f) => f.id));
  bookmarks.forEach((b) => {
    if (!b || typeof b !== 'object') return;
    if (typeof b.folderId !== 'string' || !folderIdSet.has(b.folderId)) delete b.folderId;
  });
}
// A folderId is only valid while the folder exists; everything else means
// "top level". Callers pass user/renderer data through here.
function validFolderId(folderId) {
  if (typeof folderId !== 'string' || !folderId) return null;
  return bookmarkFolders.some((f) => f.id === folderId) ? folderId : null;
}
let history = loadJSON('history.json', []);
let downloads = loadJSON('downloads.json', []);
// A download that was mid-flight when the app last quit can never pick its
// in-memory engine back up, so a leftover "progressing" row would sit there
// lying forever. Mark those interrupted at startup: the row reads Failed
// (with a Resume button when a partial file survived — the Resume handler
// in the downloads IPC section validates what is actually resumable).
for (const d of downloads) {
  if (d && d.state === 'progressing') {
    d.state = 'interrupted';
    d.speed = 0;
    d.error = d.error || 'Daybreak closed while this download was running.';
    d.resumable = !!d.savePath;
  }
  // A row left QUEUED by the last session has no queue controller anymore —
  // a queued row parked forever would be worse than an honest Failed row
  // with a working Resume button. The bytes it held (a paused item's first
  // kilobytes) survive as the partial; Resume re-requests and re-queues it.
  if (d && d.state === 'queued') {
    d.state = 'interrupted';
    d.speed = 0;
    d.error = d.error || 'Daybreak closed while this download was waiting in the queue.';
    d.resumable = !!d.savePath || /^https?:\/\//i.test(d.url || '');
  }
  // A checksum verification interrupted by the last session left its
  // "verifying" marker on the entry — the hash process is gone, so the
  // marker must clear or the row would read "Verifying…" forever. The
  // verdict of a verify that FINISHED is kept, of course.
  if (d && d.checksum && d.checksum.verifying) d.checksum.verifying = false;
}
// Memory Saver now defaults ON: an idle background tab holds a whole
// renderer process (~100 MB baseline each) hostage for as long as the tab
// exists, which is exactly the RAM cost users feel but can't see in the
// process list. Discarding frees the entire process; the tab keeps its
// title/URL/position and reloads briefly when revisited. A saved
// settings.json still overrides this default, so existing installs keep
// whatever was last chosen there.
// hiddenTiles / tileOrder hold the New Tab page's "Frequently visited"
// preferences (see the tiles IPC section below): the URLs kept out of the
// tile grid, and the drag order of the tiles. Both are keyed by bookmark
// URL, pruned when the bookmark is removed, and carried over when its URL
// is edited — see the bookmarks handlers.
let settings = Object.assign(
  // autoFillPasswords: saved logins fill themselves into a matching site's
  // login form while the fields are still empty (see autoFillForTab). Both
  // switches must be on: savePasswords gates capturing/prompting, this one
  // gates the silent fill.
  // Download acceleration defaults (the "Download settings" section on the
  // Downloads page, daybreak://downloads). downloadAccelerator is the Turbo
  // master switch; downloadConnections is how many parallel range requests
  // one download may use; downloadSplitThreshold (MB) is the minimum file
  // size below which splitting is pointless and one connection is used;
  // downloadRetries is the auto-retry budget per connection / per download;
  // downloadSpeedCap (KB/s, 0 = unlimited) throttles all of one download's
  // connections together.
  // The enterprise-grade additions (grounded in aria2 / IDM / FDM /
  // AB Download Manager practice): downloadMaxParallel is the download
  // QUEUE — how many downloads run at once, beyond that new ones wait
  // queued and start when a slot frees (aria2 --max-concurrent-downloads,
  // 0 = unlimited); downloadGlobalCapKBps is the TOTAL bandwidth cap shared
  // fairly across every running download (aria2 --max-overall-download-
  // limit, the IDM Speed Limiter, 0 = unlimited).
  // App lock (1.6.0): appLockEnabled locks the WHOLE browser behind the
  // lock password — on launch, whenever a window is minimized and on
  // demand (Ctrl+Shift+L / the main menu's Lock Daybreak). pwVaultLock
  // gates the Passwords page behind the same password (the vault asks for
  // it on every fresh load and after its own Lock button). Both switches
  // only do anything once a lock password exists — set in Settings →
  // Passwords ("Set lock password"), stored as a salted scrypt hash in
  // lock.json, never in plaintext.
  // New Tab background (1.6.0): homeBackground picks the home-page backdrop
  // — 'white' (the plain theme surface), 'aurora' (a soft fixed gradient)
  // or 'black' (a dark backdrop with light hero text). homeBackgroundCustom
  // holds the user's own uploaded image as a data URL (the page downscales
  // it before saving, so settings.json stays small); when set it wins over
  // the named presets.
  { theme: 'light', homepage: 'daybreak://newtab', searchEngine: 'google', showBookmarksBar: true, adBlockEnabled: true, memorySaverEnabled: true, freezeDelayMin: 3, discardRamMB: 0, frozenTabCap: 0, neverDiscardSites: '', savePasswords: true, autoFillPasswords: true, hiddenTiles: [], tileOrder: [], downloadFolder: '', siteDownloadFolders: {}, adBlockAllowSites: [], adBlockBlockSites: [], downloadAccelerator: true, downloadConnections: 16, downloadSplitThreshold: 1, downloadRetries: 8, downloadSpeedCap: 0, downloadRampUp: false, downloadMaxParallel: 0, downloadGlobalCapKBps: 0, appLockEnabled: false, pwVaultLock: false, homeBackground: 'white', homeBackgroundCustom: '', lockBackground: 'auto', lockBackgroundCustom: '', pdfViewerTheme: 'light' },
  loadJSON('settings.json', {})
);

// Bookmarks/settings changes are rare and user-initiated, so those save
// immediately. History and downloads can update many times in a burst (a
// busy page firing several navigations within milliseconds, or a
// downloads's progress ticking) — those are debounced so we don't do a
// synchronous disk write on every single event.
function saveBookmarks() {
  saveJSON('bookmarks.json', { folders: bookmarkFolders, items: bookmarks });
  broadcastStore('bookmarks');
}
function saveHistory() {
  saveJSONDebounced('history.json', () => history);
  broadcastStoreDebounced('history');
}
function saveDownloads() {
  // Private-window downloads stay in the in-memory list for the current
  // session but must never reach downloads.json — that's the whole point
  // of a private window.
  saveJSONDebounced('downloads.json', () => downloads.filter((d) => !d.priv));
  broadcastStoreDebounced('downloads');
  // The queue pump rides every save (every state change flows through one
  // of these two helpers): a slot freed by a completion, a failure, a
  // pause or a cancel promotes the next queued download within a tick.
  dlQueuePump();
}
// The state-flip twin of saveDownloads(): progress ticks debounce fine, but
// the moments that CHANGE what a row says — finishing, completed, failed,
// paused, held for the network — must land in every renderer at once. The
// debounced path waited out its 200 ms broadcast window on top of the
// pages' own polling, which stretched the last percent and the Failed flip
// by seconds of dead air (the "stuck at a hundred percent" tail).
function saveDownloadsNow() {
  saveJSON('downloads.json', () => downloads.filter((d) => !d.priv));
  broadcastStore('downloads');
  dlQueuePump();
}
function saveSettings() {
  saveJSON('settings.json', settings);
  broadcastStore('settings');
}

// ---------------- password manager ----------------

// Saved website logins. The file on disk carries only safeStorage-encrypted
// password blobs — safeStorage keys them to the operating system's own
// credential store (DPAPI on Windows, the keyring / Keychain elsewhere), so
// passwords.json alone is useless on another machine or another OS account
// and there is no Daybreak-held master password to lose or reuse. Decrypted
// passwords exist only in this main-process memory and are handed out
// strictly on demand (reveal / copy / fill); renderers never hold the
// store, and the toolbar's save bar only ever sees the host and the
// username — never the password.
let passwordStore = { items: [], neverSave: [] };
let passwordStoreLoaded = false;

// Folders group saved items the way a dedicated password manager's vaults
// do: one flat level of named groups, an item carries a folderId, and
// deleting a folder only unfles its members back to the top level — folder
// management can never delete an entry. Both logins and secure notes can
// live in folders. Persisted inside passwords.json next to the items.
let passwordFolders = [];

// A folderId only counts while the folder exists; everything else means
// "no folder". Callers pass renderer data through here.
function validPwFolderId(folderId) {
  if (typeof folderId !== 'string' || !folderId) return null;
  return passwordFolders.some((f) => f.id === folderId) ? folderId : null;
}

// Availability is checked once at startup with the current async API and
// cached: the OS credential store does not appear or vanish mid-run, and
// the synchronous menu/prompt code paths that consult this flag cannot
// await a promise.
let encryptionReady = false;
async function refreshEncryptionAvailable() {
  try { encryptionReady = await safeStorage.isAsyncEncryptionAvailable(); }
  catch (e) { encryptionReady = false; }
}
function encryptionAvailable() { return encryptionReady; }

// The async safeStorage API does not resolve like the deprecated sync one it
// replaced: decryptStringAsync resolves with an OBJECT — { shouldReEncrypt,
// result } — whose `result` carries the plaintext, while encryptStringAsync
// still resolves with the ciphertext Buffer. Every read and write of a
// secret funnels through the two helpers below so that shape can never leak
// into the store. Used as-is, the decrypt result was stringified by the
// store assignment into the literal "[object Object]": every password loaded
// from the encrypted file became that artifact in memory — entries showed
// dots with a "Very strong" meter, revealed nothing on Show, pasted
// "[object Object]" from Copy, auto-filled it into site login forms, and any
// later edit re-encrypted the artifact over the real password. A plain
// string resolution is also accepted, so either Electron shape decrypts
// correctly.
let secretsNeedReEncrypt = false;
async function decryptSecretText(buf) {
  const res = await safeStorage.decryptStringAsync(buf);
  if (typeof res === 'string') return res;
  if (res && typeof res === 'object' && typeof res.result === 'string') {
    // The key provider reported a rotation (or a better key became
    // available): the store is rewritten with the current key once this
    // load finishes, so the encrypted file follows the OS credential
    // store instead of waiting for the next unrelated change.
    if (res.shouldReEncrypt) secretsNeedReEncrypt = true;
    return res.result;
  }
  return null;
}
async function encryptSecretText(plain) {
  const buf = await safeStorage.encryptStringAsync(plain);
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('safeStorage returned no ciphertext');
  return buf.toString('base64');
}
// A stored password is only offered to reveal / copy / fill when it is a
// real, non-empty string that is not the "[object Object]" artifact older
// builds could persist — the last line of defense behind the decrypt
// helper above.
function usablePassword(pw) {
  return typeof pw === 'string' && pw.length > 0 && pw !== '[object Object]';
}

// The username typed into a site's form. A stored username that is itself
// a URL is capture corruption from an older build (a hidden redirect/
// came-from field picked up as the login field) — typing it into a login
// form is exactly the "autofill puts the website address in" bug, so it is
// never handed to any fill path. The load-time repair drops same-site URL
// usernames from the store outright; this guard also covers anything that
// still slips through (a cross-site URL, a hand-edited file).
function fillUsernameFor(entry) {
  const u = entry && typeof entry.username === 'string' ? entry.username : '';
  return /^https?:\/\//i.test(u) ? '' : u;
}

function hostnameOf(originOrUrl) {
  try { return new URL(originOrUrl).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
}

// ---------------- favicon cache ----------------

// A small host → favicon-URL map, kept so surfaces that show site icons
// without a tab open on the site (the Passwords page rows, for entries
// without an uploaded picture) can show the site's real favicon instead of
// a colored initial. Fed from every tab's page-favicon-updated events and
// persisted — http(s) URLs only, capped at 500 hosts — so the icons survive
// a restart. data: URLs are kept in memory for the current run but never
// written, so the file stays small.
let faviconCache = new Map();
function rememberFavicon(host, url) {
  if (!host || !url || typeof url !== 'string') return;
  if (!/^(https?:\/\/|data:image\/)/i.test(url)) return;
  if (faviconCache.get(host) === url) return;
  faviconCache.set(host, url);
  if (faviconCache.size > 500) {
    const oldest = faviconCache.keys().next().value;
    faviconCache.delete(oldest);
  }
  saveJSONDebounced('favicon-cache.json', () => [...faviconCache].filter(([, u]) => /^https?:\/\//i.test(u)));
  // Announce the new icon so every surface that mirrors site favicons
  // refreshes with it — the Passwords page rows (entries that had no icon
  // until this site was visited) and the New Tab tiles re-render through
  // their onStoreSync handlers, keeping all three favicon sources (tab
  // events, bookmarks, this cache) in step. Debounced: a favicon storm on
  // a busy page must not spam every open page with re-renders.
  broadcastStoreDebounced('favicons');
}
{
  const rawFavicons = loadJSON('favicon-cache.json', []);
  if (Array.isArray(rawFavicons)) {
    for (const pair of rawFavicons) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string' && /^https?:\/\//i.test(pair[1])) {
        faviconCache.set(pair[0], pair[1]);
        if (faviconCache.size >= 500) break;
      }
    }
  }
}

// A saved login can carry a small custom picture the user picked on the
// Passwords page; the login-field dropdown and the save-password bar show
// it in place of the generic avatar. Only image data URLs survive a load:
// anything else (a hand-edited file, an import, an older shape) is dropped
// rather than ever being handed to a renderer.
function validIconField(v) {
  if (typeof v !== 'string') return null;
  if (v.length > 300000 || v.length < 20) return null;
  if (!/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) return null;
  return v;
}

async function loadPasswordStore() {
  passwordStoreLoaded = true;
  const raw = loadJSON('passwords.json', null);
  const items = [];
  if (raw && Array.isArray(raw.items)) {
    for (const it of raw.items) {
      if (!it || typeof it !== 'object') continue;
      // Every secret the row carries (password, note text, 2FA seed) is
      // decrypted independently with the OS key store. A row whose
      // ciphertext cannot be opened here (written by another OS account,
      // a hand-mangled file) is dropped wholesale — a half-decrypted row
      // would be worse than no row.
      let password = '';
      if (it.pass) {
        try {
          password = await decryptSecretText(Buffer.from(String(it.pass), 'base64'));
        } catch (err) { continue; }
        // Unusable or artifact passwords drop the row wholesale — showing a
        // login whose password cannot be read would be worse than not
        // showing it.
        if (!usablePassword(password)) continue;
      }
      let notes = '';
      if (it.notes) {
        try { notes = await decryptSecretText(Buffer.from(String(it.notes), 'base64')); }
        catch (err) { continue; }
        if (typeof notes !== 'string' || notes === '[object Object]') notes = '';
      }
      let totp = '';
      if (it.totp) {
        try { totp = await decryptSecretText(Buffer.from(String(it.totp), 'base64')); }
        catch (err) { continue; }
        if (typeof totp !== 'string') totp = '';
      }
      const item = {
        id: typeof it.id === 'string' && it.id ? it.id : randomUUID(),
        kind: it.kind === 'note' ? 'note' : 'login',
        // A free-form label (the only title a note has; optional for
        // logins, which fall back to their site).
        name: typeof it.name === 'string' ? it.name.slice(0, 256) : '',
        origin: typeof it.origin === 'string' ? it.origin : '',
        username: typeof it.username === 'string' ? it.username.slice(0, 256) : '',
        password: password.slice(0, 1024),
        notes: notes.slice(0, 10000),
        totp: normalizeTotpSecret(totp),
        favorite: !!it.favorite,
        // Folder membership (null = no folder). Dangling ids are healed
        // after the whole list is built, so a folder deleted by a
        // hand-edited file cannot strand its members.
        folderId: validPwFolderId(typeof it.folderId === 'string' ? it.folderId : null),
        // Soft deletion: a timestamp when the row sits in the trash, 0
        // while it is live. Trash rows are invisible to autofill, the
        // fill menus and capture until restored.
        trashedAt: Number(it.trashedAt) || 0,
        icon: validIconField(it.icon),
        // The site's favicon rides alongside (captured when the login was
        // saved, or cached from a later visit) — an http(s) URL or a small
        // image data URL, anything else is dropped. Like the icon, it is
        // not secret and rides unencrypted.
        favicon: (typeof it.favicon === 'string' && it.favicon.length < 20000 && /^(https?:\/\/|data:image\/)/i.test(it.favicon)) ? it.favicon : null,
        createdAt: Number(it.createdAt) || Date.now(),
        updatedAt: Number(it.updatedAt) || Date.now()
      };
      // Repair logins an older capture could save wrong: a username that is
      // a URL of the login's OWN site is a hidden redirect/came-from field
      // that was picked up as the login field (the capture heuristic never
      // used to look at what it grabbed). Keeping it meant every autofill
      // typed the site's address into the username box while the real
      // password went into the password field — exactly the "it fills the
      // website URL" report. The junk username is dropped once here; the
      // password and everything else stay untouched, and the field can be
      // filled in again on the Passwords page.
      if (item.kind === 'login' && item.username && /^https?:\/\//i.test(item.username)
        && hostnameOf(item.username) === hostnameOf(item.origin)) {
        item.username = '';
      }
      // A row with no content at all is dead weight — drop it instead of
      // rendering an untouchable ghost.
      if (!item.password && !item.username && !item.notes && !item.totp && !item.origin && !item.name) continue;
      items.push(item);
    }
  }
  // Folders load with the same hygiene as the items: junk records dropped,
  // names clamped, then any folderId an item still carries that does not
  // point at a loaded folder is cleared.
  passwordFolders = (raw && Array.isArray(raw.folders) ? raw.folders : [])
    .filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id)
    .map((f) => ({ id: f.id, name: String(f.name || 'Folder').trim().slice(0, 100) || 'Folder', createdAt: Number(f.createdAt) || Date.now() }));
  {
    const ids = new Set(passwordFolders.map((f) => f.id));
    items.forEach((it) => { if (it.folderId && !ids.has(it.folderId)) it.folderId = null; });
  }
  passwordStore = {
    items,
    neverSave: Array.isArray(raw && raw.neverSave)
      ? raw.neverSave.filter((h) => typeof h === 'string' && h).map((h) => hostnameOf(h)).filter(Boolean)
      : []
  };
  // A decrypt reported key rotation: rewrite the whole store with the
  // current key now, fire-and-forget — the file must never wait for the
  // next unrelated change to follow the OS credential store's rotation.
  // (passwordStoreLoaded is already true, so this save never re-enters the
  // load; a failure simply leaves the next regular save to retry.)
  if (secretsNeedReEncrypt && items.length) {
    secretsNeedReEncrypt = false;
    savePasswordStore().catch(() => { /* best effort */ });
  }
}

// A login row actually eligible for capture / fill / suggest: notes and
// trashed rows never participate in any of those.
function isLiveLogin(it) {
  return it && it.kind !== 'note' && !it.trashedAt;
}

async function savePasswordStore() {
  if (!passwordStoreLoaded) await loadPasswordStore();
  const doc = {
    app: 'daybreak',
    kind: 'passwords',
    version: 2,
    savedAt: new Date().toISOString(),
    neverSave: passwordStore.neverSave,
    folders: passwordFolders,
    items: await Promise.all(passwordStore.items.map(async (it) => {
      const row = {
        id: it.id,
        kind: it.kind === 'note' ? 'note' : 'login',
        origin: it.origin || '',
        username: it.username || '',
        pass: it.password ? await encryptSecretText(it.password) : '',
        createdAt: it.createdAt,
        updatedAt: it.updatedAt
      };
      // The name, favorite flag, folder membership and trash timestamp are
      // not secret — they ride unencrypted, omitted entirely when unset so
      // the file stays lean. The note text and the 2FA seed ARE secret:
      // they are encrypted exactly like the password.
      if (it.name) row.name = it.name;
      if (it.notes) row.notes = await encryptSecretText(it.notes);
      if (it.totp) row.totp = await encryptSecretText(it.totp);
      if (it.favorite) row.favorite = true;
      if (it.folderId) row.folderId = it.folderId;
      if (it.trashedAt) row.trashedAt = it.trashedAt;
      // The icon is not secret — it rides unencrypted like the username.
      // The site's favicon is stored the same way, for the same reason.
      if (it.icon) row.icon = it.icon;
      if (it.favicon) row.favicon = it.favicon;
      return row;
    }))
  };
  saveJSON('passwords.json', doc);
  // Every save/update/delete/clear/icon/trash change funnels through here,
  // so this is the single announcement point for the Passwords page's
  // auto-sync.
  broadcastStore('passwords');
}

// Create-or-update one login, matched by host + username — a site that
// rotates between http/https or ports still updates the same row. When the
// caller saw the site's favicon (the submitting tab usually has one), it
// rides along so the Passwords page can show the site's icon instead of a
// colored initial. Only live logins participate in the match.
async function upsertPassword(payload) {
  const password = payload && typeof payload.password === 'string' ? payload.password : '';
  const origin = payload && typeof payload.origin === 'string' ? payload.origin : '';
  const username = payload && typeof payload.username === 'string' ? payload.username.slice(0, 256) : '';
  if (!password) return null;
  const host = hostnameOf(origin);
  if (!host) return null;
  const favicon = payload && typeof payload.favicon === 'string' && payload.favicon.length < 20000 && /^(https?:\/\/|data:image\/)/i.test(payload.favicon)
    ? payload.favicon
    : null;
  const existing = passwordStore.items.find((it) => isLiveLogin(it) && hostnameOf(it.origin) === host && it.username === username);
  if (existing) {
    existing.password = password;
    if (favicon) existing.favicon = favicon;
    existing.updatedAt = Date.now();
    await savePasswordStore();
    return existing;
  }
  const item = { id: randomUUID(), kind: 'login', name: '', origin, username, password, notes: '', totp: '', favorite: false, trashedAt: 0, createdAt: Date.now(), updatedAt: Date.now() };
  if (favicon) item.favicon = favicon;
  passwordStore.items.push(item);
  await savePasswordStore();
  return item;
}

// ---------------- password strength / health / 2FA / generator ----------------

// A compact LOCAL strength estimate, scored 0-4. It weighs length and
// character-class variety and penalizes the well-known patterns (common
// passwords, runs, sequences, all-digit short codes). No network lookups,
// no giant dictionary — enough for a per-entry meter and the monitor's
// weak list.
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '123456', '1234567', '12345678',
  '123456789', '1234567890', 'qwerty', 'qwerty123', 'abc123', 'iloveyou',
  'admin', 'admin123', 'welcome', 'welcome1', 'monkey', 'letmein',
  'dragon', 'sunshine', 'princess', 'football', 'baseball', 'shadow',
  'michael', 'ninja', 'mustang', 'superman', 'trustno1', 'hello123',
  '111111', '000000', '123123', '123321', '654321', '1q2w3e4r', 'zaq12wsx'
]);

function passwordStrength(pw) {
  const s = String(pw || '');
  if (!s) return 0;
  const low = s.toLowerCase();
  if (COMMON_PASSWORDS.has(low)) return 0;
  let classes = 0;
  if (/[a-z]/.test(s)) classes++;
  if (/[A-Z]/.test(s)) classes++;
  if (/[0-9]/.test(s)) classes++;
  if (/[^A-Za-z0-9]/.test(s)) classes++;
  const poolSize = { 1: 26, 2: 52, 3: 62, 4: 90 }[classes] || 26;
  let entropy = s.length * Math.log2(poolSize);
  if (/^(.)\1+$/.test(s)) entropy = Math.min(entropy, 6); // a single repeated character
  if (/(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(s)) entropy -= 14;
  if (/(.)\1{2,}/.test(s)) entropy -= 10; // a run of 3+ identical characters
  if (/^\d+$/.test(s) && s.length < 12) entropy = Math.min(entropy, 18);
  if (entropy < 28) return 0;
  if (entropy < 40) return 1;
  if (entropy < 56) return 2;
  if (entropy < 76) return 3;
  return 4;
}

// The monitor's findings over the live logins: weak entries, passwords
// reused across entries, and passwords untouched for too long. Notes and
// trash never appear here. Computed fresh on every list fetch — the store
// is small, the math is trivial, and cached flags would go stale.
const PASSWORD_STALE_MS = 180 * 24 * 60 * 60 * 1000; // half a year

function passwordHealth() {
  const live = passwordStore.items.filter((it) => isLiveLogin(it));
  const weakIds = live.filter((it) => passwordStrength(it.password) <= 1).map((it) => it.id);
  const byPassword = new Map();
  live.forEach((it) => {
    if (!it.password) return;
    if (!byPassword.has(it.password)) byPassword.set(it.password, []);
    byPassword.get(it.password).push(it.id);
  });
  const reusedIds = [];
  for (const group of byPassword.values()) {
    if (group.length > 1) reusedIds.push(...group);
  }
  const oldIds = live
    .filter((it) => it.password && it.updatedAt && (Date.now() - it.updatedAt) > PASSWORD_STALE_MS)
    .map((it) => it.id);
  return { weakIds, reusedIds, oldIds };
}

// ---- TOTP (RFC 6238, SHA-1, 6 digits, 30s period — the de-facto default
// every major 2FA setup uses). The base32 seed is stored encrypted and the
// code is computed HERE, in the main process: the plaintext seed never
// crosses IPC, and the page just polls for the current code.

// Accepts a raw base32 seed (spaces, dashes and = padding tolerated) or a
// full otpauth:// URI, and returns the clean uppercase base32 string, or
// '' when nothing usable is in there.
function normalizeTotpSecret(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (/^otpauth:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const secret = (u.searchParams.get('secret') || '').trim();
      if (secret) s = secret;
    } catch (err) { /* fall through to raw cleanup */ }
  }
  s = s.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  return /^[A-Z2-7]{6,}$/.test(s) ? s.slice(0, 200) : '';
}

function base32Decode(s) {
  const clean = String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!/^[A-Z2-7]{4,}$/.test(clean)) return null;
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i++) {
    value = (value << 5) | alpha.indexOf(clean[i]);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

const TOTP_PERIOD = 30;
function totpNow(secret) {
  const key = base32Decode(secret);
  if (!key || !key.length) return null;
  const counter = Math.floor(Date.now() / 1000 / TOTP_PERIOD);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac('sha1', key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0xf;
  const code = (((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3]) % 1000000;
  return {
    code: String(code).padStart(6, '0'),
    remaining: TOTP_PERIOD - (Math.floor(Date.now() / 1000) % TOTP_PERIOD),
    period: TOTP_PERIOD
  };
}

// ---- password generator. crypto-grade randomness (randomInt, never
// Math.random), with one character guaranteed from every enabled class so
// a generated password can never accidentally miss one.
const GEN_CLASSES = [
  'abcdefghijklmnopqrstuvwxyz',
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  '0123456789',
  '!@#$%^&*()-_=+[]{};:,.?/'
];

function generatePassword(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  let length = Math.round(Number(o.length));
  if (!isFinite(length)) length = 20;
  length = Math.max(8, Math.min(64, length));
  const flags = [o.upper !== false, o.digits !== false, o.symbols !== false];
  let alphabet = GEN_CLASSES[0];
  const required = [GEN_CLASSES[0][randomInt(GEN_CLASSES[0].length)]];
  flags.forEach((on, i) => {
    if (on) {
      alphabet += GEN_CLASSES[i + 1];
      required.push(GEN_CLASSES[i + 1][randomInt(GEN_CLASSES[i + 1].length)]);
    }
  });
  const chars = required.slice(0, length);
  while (chars.length < length) chars.push(alphabet[randomInt(alphabet.length)]);
  // Fisher-Yates with crypto randomness, so the guaranteed characters sit
  // at unpredictable positions.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const t = chars[i]; chars[i] = chars[j]; chars[j] = t;
  }
  return chars.join('');
}

// ---------------- app lock + vault lock (1.6.0) ----------------
//
// One lock password guards two surfaces, both user-armed:
//   • the APP LOCK (settings.appLockEnabled) — the whole browser locks on
//     launch, whenever a window is minimized, when the OS suspends, and on
//     demand (Ctrl+Shift+L or the main menu's "Lock Daybreak"). While
//     locked, every window carries a full-size cover view on top of all
//     content (daybreak://lock); no tab, no toolbar, no shortcut reaches
//     anything underneath it. Unlocking verifies the password once per
//     lock, not per window.
//   • the VAULT LOCK (settings.pwVaultLock) — the Passwords page
//     (daybreak://passwords) starts locked on every fresh load and shows
//     its own gate until the same password is entered; reveal/copy/TOTP
//     calls into the main process are refused while it is locked, so the
//     gate is enforced on BOTH sides of the IPC.
// The password itself never touches disk in plaintext: lock.json holds a
// random 16-byte salt and a 64-byte scrypt hash (N=16384, the Node
// default). A missing or empty hash means "no password set yet" — every
// lock path re-checks that, so the switches can never lock a browser that
// has no way back in.

const LOCK_SCRYPT_KEYLEN = 64;
let lockStore = loadJSON('lock.json', { salt: '', hash: '' });
if (!lockStore || typeof lockStore !== 'object') lockStore = { salt: '', hash: '' };
if (typeof lockStore.salt !== 'string') lockStore.salt = '';
if (typeof lockStore.hash !== 'string') lockStore.hash = '';

function hasLockPassword() {
  return lockStore.salt.length > 0 && lockStore.hash.length === LOCK_SCRYPT_KEYLEN * 2;
}
function lockHashFor(pw, salt) {
  return scryptSync(String(pw), salt, LOCK_SCRYPT_KEYLEN).toString('hex');
}
// Constant-time comparison of the computed hash against the stored one.
function verifyLockPassword(pw) {
  if (!hasLockPassword()) return false;
  try {
    const a = Buffer.from(lockHashFor(pw, lockStore.salt), 'hex');
    const b = Buffer.from(lockStore.hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch (e) { return false; }
}
function setLockPassword(pw) {
  const s = String(pw == null ? '' : pw);
  if (!s || s.length > 256) return false;
  const salt = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''); // 64 hex chars of salt
  lockStore = { salt, hash: lockHashFor(s, salt) };
  saveJSON('lock.json', lockStore);
  return true;
}
function removeLockPassword() {
  lockStore = { salt: '', hash: '' };
  saveJSON('lock.json', lockStore);
}

let browserLocked = false;   // the whole browser is behind the lock cover
let vaultUnlocked = false;   // the Passwords page's session gate is open

// The lock screen's backdrop (1.6.0): 'auto' — the shipped default —
// mirrors the home page's background, so the cover reads as part of the
// same session (White home → White cover, Aurora → Aurora, Black → Black,
// a custom picture is mirrored too). An explicit pick in Settings → Lock
// pins the cover to its own backdrop instead. Resolved ONCE per serve in
// the main process and passed into the page generator, so the cover is
// BORN in its theme — no IPC round trip, no wrong-color first frame on a
// screen that is supposed to give nothing away.
function lockBackdrop() {
  const validCustom = (c) => typeof c === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(c) && c.length <= 3145728;
  const pick = (mode, custom) => ({ mode, custom: custom || '' });
  let lb = typeof settings.lockBackground === 'string' ? settings.lockBackground : 'auto';
  if (lb === 'white' || lb === 'aurora' || lb === 'black') return pick(lb, '');
  if (lb === 'custom' && validCustom(settings.lockBackgroundCustom)) return pick('custom', settings.lockBackgroundCustom);
  // 'auto' (or a custom pick whose picture failed validation) follows the
  // home page; a home-custom without a usable picture falls back to White.
  let hb = typeof settings.homeBackground === 'string' ? settings.homeBackground : 'white';
  if (hb === 'custom' && validCustom(settings.homeBackgroundCustom)) return pick('custom', settings.homeBackgroundCustom);
  if (hb !== 'aurora' && hb !== 'black') hb = 'white';
  return pick(hb, '');
}

// The per-window lock cover: a WebContentsView hosting daybreak://lock,
// stacked ON TOP of the overlay and every tab view (last child added wins
// the z-order). It is created once per window and kept for the window's
// lifetime — the page is a few KB from the internal-page cache, so
// re-locking costs a reload of a cached document, not a renderer start.
function attachLockView(st) {
  if (!winAlive(st)) return;
  if (!st.lockView || st.lockView.webContents.isDestroyed()) {
    st.lockView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'tab-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        v8CacheOptions: 'bypassHeatCheckAndEagerCompile'
      }
    });
    // The view's base color matches the resolved backdrop, so even the
    // first frame before the page paints is already in the cover's theme.
    const m = lockBackdrop().mode;
    try { st.lockView.setBackgroundColor(m === 'black' || m === 'custom' ? '#0b0c10' : '#f4f6f8'); } catch (e) { /* cosmetic */ }
  }
  try { st.lockView.webContents.loadURL('daybreak://lock'); } catch (e) { /* cosmetic */ }
  try { st.win.contentView.addChildView(st.lockView); } catch (e) { /* already attached */ }
  const [width, height] = st.win.getContentSize();
  st.lockView.setBounds({ x: 0, y: 0, width, height });
  try { st.lockView.webContents.focus(); } catch (e) { /* cosmetic */ }
}
function detachLockView(st) {
  if (!st.lockView || !winAlive(st)) return;
  try { st.win.contentView.removeChildView(st.lockView); } catch (e) { /* not attached */ }
}

// Monotonic token so the unlock fade-out can never tear off a cover that a
// re-lock attached while the fade was still running.
let unlockSeq = 0;
function lockBrowser() {
  if (browserLocked || !hasLockPassword()) return;
  browserLocked = true;
  unlockSeq++; // any fade-out in flight from a just-past unlock is stale now
  vaultUnlocked = false; // the vault gates itself again with everything else
  for (const st of windows) {
    if (!winAlive(st)) continue;
    attachLockView(st);
    if (overlayAlive(st)) { try { st.overlay.webContents.send('lock:changed', true); } catch (err) { /* cosmetic */ } }
  }
}
function unlockBrowser() {
  if (!browserLocked) return;
  browserLocked = false;
  const seq = unlockSeq;
  // The exit is a motion, not a cut: every cover is told to play its
  // fade-out first, and the views come off one beat later. Unlocking once
  // still unlocks every window at once.
  for (const st of windows) {
    if (!winAlive(st)) continue;
    if (st.lockView && !st.lockView.webContents.isDestroyed()) {
      try { st.lockView.webContents.send('lock:bye'); } catch (err) { /* cosmetic */ }
    }
  }
  setTimeout(() => {
    if (seq !== unlockSeq) return; // a re-lock happened mid-fade — hands off
    for (const st of windows) {
      if (!winAlive(st)) continue;
      detachLockView(st);
      if (overlayAlive(st)) { try { st.overlay.webContents.send('lock:changed', false); } catch (err) { /* cosmetic */ } }
      try { st.win.focus(); } catch (err) { /* cosmetic */ }
    }
  }, 240);
}

// The auto-lock triggers. Minimize is the everyday one (lock the browser
// the moment the window leaves the screen); suspend covers "closed the
// laptop lid"; launch is wired in app.whenReady after the first window
// shows. The manual paths (Ctrl+Shift+L, the menu item, the overlay
// button) call lockBrowser directly — allowed whenever a password exists,
// even while the automatic triggers are switched off, the way a phone's
// power button works with or without auto-lock.
function maybeAutoLock() {
  if (settings.appLockEnabled === true && hasLockPassword()) lockBrowser();
}
ipcMain.handle('lock:state', () => ({
  locked: browserLocked,
  hasPassword: hasLockPassword(),
  appLockEnabled: settings.appLockEnabled === true,
  pwVaultLock: settings.pwVaultLock === true,
  vaultUnlocked
}));
ipcMain.handle('lock:setPassword', (_e, current, next) => {
  if (browserLocked) return { ok: false, error: 'Unlock the browser first.' };
  const s = String(next == null ? '' : next);
  if (!s || s.length < 1 || s.length > 256) return { ok: false, error: 'Enter a password (1–256 characters).' };
  if (hasLockPassword() && !verifyLockPassword(current)) return { ok: false, error: 'The current password is wrong.' };
  if (!setLockPassword(s)) return { ok: false, error: 'The password could not be saved.' };
  return { ok: true };
});
ipcMain.handle('lock:removePassword', (_e, current) => {
  if (browserLocked) return { ok: false, error: 'Unlock the browser first.' };
  if (!hasLockPassword()) return { ok: true };
  if (!verifyLockPassword(current)) return { ok: false, error: 'The current password is wrong.' };
  removeLockPassword();
  // The locks exist only to enforce this password — with it gone, both
  // switches go dark too, and any active vault session is closed.
  settings.appLockEnabled = false;
  settings.pwVaultLock = false;
  vaultUnlocked = false;
  saveSettings();
  return { ok: true };
});
ipcMain.handle('lock:unlock', (_e, pw) => {
  if (!browserLocked) return { ok: true };
  if (!verifyLockPassword(pw)) return { ok: false, error: 'Wrong password.' };
  unlockBrowser();
  return { ok: true };
});
ipcMain.handle('lock:lockNow', () => {
  if (!hasLockPassword()) return { ok: false, error: 'Set a lock password first (Settings → Passwords).' };
  lockBrowser();
  return { ok: true };
});
ipcMain.handle('pw:vaultUnlock', (_e, pw) => {
  if (!settings.pwVaultLock || !hasLockPassword()) { vaultUnlocked = true; return { ok: true }; }
  if (!verifyLockPassword(pw)) return { ok: false, error: 'Wrong password.' };
  vaultUnlocked = true;
  return { ok: true };
});
ipcMain.handle('pw:vaultLock', () => {
  vaultUnlocked = false;
  return { ok: true };
});

// ---------------- layout ----------------

// Extra height temporarily reserved so the overlay can paint a floating
// menu/find-bar without it being clipped at the toolbar's normal bottom
// edge. WebContentsView has no setIgnoreMouseEvents/click-through support,
// so the overlay can only ever safely cover the toolbar strip — not the
// full window — which means this is the mechanism for floating UI instead
// of making the overlay full-window. Per window.
//
// layout() is driven by exactly five inputs (window size, toolbar height,
// overlayExtra, active tab). Window resize fires in a continuous stream
// while an edge is dragged, and each event redid a full setBounds pass over
// every tab; skipping no-op passes removes that churn.

function chromeHeight() {
  return TAB_ROW_HEIGHT + NAV_ROW_HEIGHT + (settings.showBookmarksBar ? BOOKMARKS_BAR_HEIGHT : 0);
}

function layout(st) {
  if (!winAlive(st) || !overlayAlive(st)) return;
  const [width, height] = st.win.getContentSize();
  const splitKey = st.split
    ? (st.split.a || '') + ',' + (st.split.b || '') + ',' + Math.round(st.split.ratio * 1000) + (st.splitPicking ? ',p' : '')
    : 'none';
  const key = width + '|' + height + '|' + chromeHeight() + '|' + st.overlayExtra + '|' + st.activeId + '|' + splitKey;
  if (key === st.lastLayoutKey) return;
  st.lastLayoutKey = key;

  const tabTop = chromeHeight();

  // The app-lock cover always paints over the WHOLE window while locked —
  // kept at full bounds on every layout pass (before the early return: a
  // window resized while locked must not shrink the cover).
  if (browserLocked && st.lockView && !st.lockView.webContents.isDestroyed()) {
    st.lockView.setBounds({ x: 0, y: 0, width, height });
  }

  // While the split picker is open the overlay covers the WHOLE window: its
  // right half hosts the "choose a tab" panel and the rest is a click-to-
  // cancel backdrop. (A WebContentsView cannot pass clicks through, so the
  // left pane is intentionally inert while the picker is up.) Every other
  // moment the overlay stays on the toolbar strip, as above.
  st.overlay.setBounds({ x: 0, y: 0, width, height: st.splitPicking ? height : Math.min(height, tabTop + st.overlayExtra) });

  // Real split: two live panes plus a thin draggable divider view between
  // them. Both panes get real bounds on every layout, everything else 0x0.
  if (st.split && st.split.b && st.tabs.get(st.split.a) && st.tabs.get(st.split.b)) {
    const gap = SPLIT_DIVIDER_W;
    const usable = Math.max(0, width - gap);
    const leftW = Math.round(usable * st.split.ratio);
    const paneH = Math.max(0, height - tabTop);
    const a = st.tabs.get(st.split.a);
    const b = st.tabs.get(st.split.b);
    if (a.view) a.view.setBounds({ x: 0, y: tabTop, width: leftW, height: paneH });
    if (b.view) b.view.setBounds({ x: leftW + gap, y: tabTop, width: Math.max(0, width - leftW - gap), height: paneH });
    for (const [id, tab] of st.tabs) {
      if (!tab.view || id === st.split.a || id === st.split.b) continue;
      tab.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
    if (st.divider && !st.divider.webContents.isDestroyed()) {
      if (st.splitDragging) {
        // Drag layer: the strip's view is stretched over the whole content
        // area so its page keeps receiving pointer events along the entire
        // drag path (the page is transparent, so the panes stay visible and
        // the strip line itself is positioned by the page at the cursor).
        st.divider.setBounds({ x: 0, y: tabTop, width, height: paneH });
      } else {
        st.divider.setBounds({ x: leftW, y: tabTop, width: gap, height: paneH });
      }
    }
    return;
  }

  // Picker mode: the chosen tab already holds the left half, the right half
  // is empty under the overlay's picker panel.
  if (st.split && st.splitPicking && st.split.a && st.tabs.get(st.split.a) && st.tabs.get(st.split.a).view) {
    const a = st.tabs.get(st.split.a);
    a.view.setBounds({ x: 0, y: tabTop, width: Math.round(width / 2), height: Math.max(0, height - tabTop) });
    for (const [id, tab] of st.tabs) {
      if (!tab.view || id === st.split.a) continue;
      tab.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
    if (st.divider && !st.divider.webContents.isDestroyed()) st.divider.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    return;
  }

  // Normal single-tab layout. A paint-held tab (a fresh tab still loading
  // its real target over a reused warm spare) stays out of the way: its
  // view keeps 0x0 and the tab that was in front when it was created keeps
  // the content area, so the user never sees the spare's parked homepage
  // flash past before the target paints.
  const activeTabObj = st.tabs.get(st.activeId) || null;
  const holding = activeTabObj && activeTabObj.paintHold ? activeTabObj : null;
  for (const [id, tab] of st.tabs) {
    if (!tab.view) continue; // discarded by Memory Saver — nothing to lay out until revived
    if (holding) {
      // While the hold is up: the held tab and every bystander go 0x0, the
      // cover tab (the one that was active when the held tab was created)
      // fills the content area. A cover that was closed meanwhile cannot
      // keep anything on screen — everything just stays blank for the
      // last frames of the hold (bounded by the safety timer).
      const coverId = holding._paintHoldCover;
      const onScreen = tab.id === coverId && st.tabs.has(coverId) && st.tabs.get(coverId).view;
      tab.view.setBounds(onScreen ? { x: 0, y: tabTop, width, height: Math.max(0, height - tabTop) } : { x: 0, y: 0, width: 0, height: 0 });
    } else if (id === st.activeId) {
      tab.view.setBounds({ x: 0, y: tabTop, width, height: Math.max(0, height - tabTop) });
    } else {
      tab.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }
  }
  if (st.divider && !st.divider.webContents.isDestroyed()) st.divider.setBounds({ x: 0, y: 0, width: 0, height: 0 });
}

// ---------------- split screen ----------------
// Two tabs share the window's content area side by side, Chrome-split-style:
// right-click a tab → "Split screen" puts it in the LEFT half and opens a
// picker for the right half; picking a tab snaps both panes live with a
// draggable divider between them. The divider is its own tiny WebContentsView
// (a 4px line plus a hover pill with Swap / 50-50 / Exit), so dragging it
// never blocks page interaction anywhere else. Both panes are real tabs —
// back/forward, find and the address bar all act on the FOCUSED pane
// (st.activeId is the focused pane), and either pane's × closes just that
// side. Everything Chrome's split view does on desktop is covered: resize by
// dragging, swap sides, reset to 50/50, close one side, exit to a single tab.
// The divider is a 16px-wide sliver whose VISIBLE line is only the 4px
// center — the transparent margins are the grab area, so catching a
// 4-pixel line with a mouse cursor is no longer a precision sport (Chrome's
// splitter behaves the same way). While a drag is live the view further
// expands over the whole content area (its page is fully transparent) so
// pointer events keep arriving regardless of cursor speed — see
// startSplitDrag.
const SPLIT_DIVIDER_W = 16;
const SPLIT_MIN_RATIO = 0.15;
const SPLIT_MAX_RATIO = 0.85;

function splitHas(st, id) {
  return !!(st.split && (id === st.split.a || id === st.split.b));
}

function hideSplitDivider(st) {
  if (st.divider && !st.divider.webContents.isDestroyed()) {
    st.divider.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  }
}

function ensureSplitDivider(st) {
  if (st.divider && !st.divider.webContents.isDestroyed()) return;
  st.divider = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      v8CacheOptions: 'bypassHeatCheckAndEagerCompile'
    }
  });
  st.divider.setBackgroundColor('#00000000');
  const dark = settings.theme === 'dark' || (settings.theme !== 'light' && nativeTheme.shouldUseDarkColors);
  st.divider.webContents.loadURL('daybreak://split-divider?theme=' + (dark ? 'dark' : 'light')).catch(() => { /* cosmetic */ });
  const cv = st.win.contentView;
  cv.addChildView(st.divider);
  // Re-raise the overlay so its floating menus (which can extend past the
  // toolbar via overlayExtra) always paint above the divider strip.
  try { cv.removeChildView(st.overlay); cv.addChildView(st.overlay); } catch (e) { /* cosmetic */ }
}

// enterSplit starts a split. With a partner id both panes go live at once;
// with only a left tab the window enters the PICKING state — the left tab
// owns the left half immediately (exactly the flow the tab menu promises)
// and the overlay's picker panel lists the other tabs for the right half.
function enterSplit(st, aId, bId) {
  if (!winAlive(st)) return;
  const a = st.tabs.get(aId);
  if (!a) return;
  const b = bId ? st.tabs.get(bId) : null;
  if (bId && !b) return;
  if (b && bId === aId) return;
  st.split = { a: aId, b: b ? bId : null, ratio: 0.5 };
  st.splitPicking = !b;
  if (b) {
    // The second pane SLIDES IN instead of popping: the ratio starts wide
    // (the left pane nearly full) and eases to 50/50 right after the first
    // layout has both panes positioned. 260ms — long enough to read as a
    // motion, short enough to never feel like a wait.
    st.split.ratio = 0.94;
    ensureSplitDivider(st);
    // A collapsed group would hide one of the panes; both open up.
    for (const t of [a, b]) {
      if (t.group) {
        const g = st.groups.get(t.group);
        if (g && g.collapsed) g.collapsed = false;
      }
    }
    // A pane picked from Memory Saver's parked set must come back the
    // moment it becomes half of the window: a discarded tab needs its view
    // rebuilt, a frozen one needs its heap resumed — both before layout.
    if (!a.view) reviveTab(st, aId);
    if (a.frozen) unfreezeTab(st, aId);
    if (!b.view) reviveTab(st, bId);
    if (b.frozen) unfreezeTab(st, bId);
  }
  a.lastActiveAt = Date.now();
  a.everVisible = true;
  if (b) { b.lastActiveAt = Date.now(); b.everVisible = true; }
  st.activeId = aId; // the left pane starts focused
  layout(st);
  if (b) animateSplitRatio(st, 0.5, 260); // the second pane glides in
  applyTabThrottle(st, aId, a);
  if (b) applyTabThrottle(st, bId, b);
  syncPwPrompt(st); // the save bar belongs to the focused pane
  showNextPermissionPrompt(st);
  pushState(st);
}

function exitSplit(st, activateId) {
  stopSplitDrag();
  st.splitDragging = false;
  cancelSplitAnimation();
  st.split = null;
  st.splitPicking = false;
  hideSplitDivider(st);
  if (activateId && st.tabs.get(activateId)) setActiveTab(st, activateId);
  else if (winAlive(st)) { layout(st); applyThrottleAll(st); pushState(st); }
}

function swapSplitSides(st) {
  if (!st.split || !st.split.b) return;
  const { a, b, ratio } = st.split;
  // The ratio describes the LEFT pane's share; flipping the panes mirrors
  // it so the user sees the same widths, just exchanged. The glide makes
  // it read as one motion instead of a hard cut: contents swap at the
  // current widths (so nothing teleports mid-swap) and the divider then
  // eases across to the mirrored share, ending with both sides exchanged.
  st.split = { a: b, b: a, ratio };
  layout(st);
  pushState(st);
  animateSplitRatio(st, Math.round((1 - ratio) * 1000) / 1000, 280);
}

// Divider drag, rebuilt for smoothness. The strip view reports press and
// every pointer MOVE (split:dragStart / split:dragMove): on press the main
// process stretches the divider view over the whole content area — its page
// is transparent, so the panes stay visible — and pointer capture on the
// page keeps the move events flowing no matter how fast the cursor sweeps.
// clientX in that expanded layer IS the content coordinate, so the ratio
// updates at event rate (per frame, no quantization) instead of a 24 ms
// polling grid — that polling grid was the "chunky" in the old drag. A
// cursor poll stays as the safety net for what pointer events cannot see:
// the toolbar strip above the drag layer and a cursor released outside the
// window. Idle cost is still zero: the poll runs ONLY during a drag.
let splitDragTimer = null;
function startSplitDrag(st) {
  if (!winAlive(st) || !st.split || !st.split.b) return;
  cancelSplitAnimation();
  stopSplitDrag();
  st.splitDragging = true;
  st.lastLayoutKey = null; // force a pass: the drag layer must expand NOW
  layout(st);
  // Tell the strip page the layer is up: from now it positions its line at
  // the cursor and forwards pointer moves. Sent AFTER layout so the first
  // move the page reports already lands in the expanded coordinate space.
  try { if (st.divider && !st.divider.webContents.isDestroyed()) st.divider.webContents.send('split:expanded'); } catch (e) { /* cosmetic */ }
  const sample = () => {
    if (!winAlive(st) || !st.split || !st.split.b) { stopSplitDrag(); return; }
    try {
      if (!st.win.isFocused()) { stopSplitDrag(); return; }
      const p = screen.getCursorScreenPoint();
      const cb = st.win.getContentBounds();
      let ratio = (p.x - cb.x) / Math.max(1, cb.width);
      ratio = Math.min(SPLIT_MAX_RATIO, Math.max(SPLIT_MIN_RATIO, ratio));
      const rounded = Math.round(ratio * 1000) / 1000;
      if (rounded !== st.split.ratio) {
        st.split.ratio = rounded;
        layout(st);
      }
    } catch (e) { stopSplitDrag(); }
  };
  splitDragTimer = setInterval(sample, 24);
  sample();
}

function stopSplitDrag() {
  if (splitDragTimer) { clearInterval(splitDragTimer); splitDragTimer = null; }
  if (splitMoveTimer) { clearTimeout(splitMoveTimer); splitMoveTimer = null; splitMoveSt = null; }
  // Collapse the drag layer back to the strip on whichever window was
  // dragging (dragEnd IPC carries no state reference, so sweep the list —
  // at most a handful of entries, and only the dragger's flag is set).
  for (const wst of windows) {
    if (wst.splitDragging) {
      wst.splitDragging = false;
      wst.lastLayoutKey = null;
      layout(wst);
    }
  }
}

// Split EASING. Every programmatic ratio change glides instead of snapping:
// entering a split slides the second pane in, swap mirrors across, and the
// double-click 50-50 reset settles. One 16ms timer drives whichever glide
// is live (at most one per process — a new glide cancels the previous) and
// it lives only for the glide's duration.
let splitAnimTimer = null;
function cancelSplitAnimation() {
  if (splitAnimTimer) { clearInterval(splitAnimTimer); splitAnimTimer = null; }
}
function animateSplitRatio(st, target, dur) {
  if (!winAlive(st) || !st.split || !st.split.b) return;
  cancelSplitAnimation();
  if (st.splitDragging) return; // a live drag owns the ratio; never fight it
  const from = st.split.ratio;
  const t0 = Date.now();
  const DUR = Math.max(1, dur || 220);
  splitAnimTimer = setInterval(() => {
    if (!winAlive(st) || !st.split || !st.split.b || st.splitDragging) { cancelSplitAnimation(); return; }
    const k = Math.min(1, (Date.now() - t0) / DUR);
    const eased = 1 - Math.pow(1 - k, 3); // ease-out cubic: fast start, soft settle
    st.split.ratio = Math.round((from + (target - from) * eased) * 1000) / 1000;
    layout(st);
    if (k >= 1) cancelSplitAnimation();
  }, 16);
}

// ---------------- state push ----------------

function serializeState(st) {
  // One Set per push instead of a bookmarks.some() scan per tab per push —
  // with many tabs and bookmarks the old form was O(tabs × bookmarks).
  const bookmarkUrls = new Set(bookmarks.map((b) => b.url));
  return {
    // Window-level privacy: the overlay uses this to go dark-chrome and
    // show the Private badge (index.html body.private). privLight is the
    // user's per-window override that brings the light look back.
    priv: st.priv,
    privLight: !!st.privLight,
    activeId: st.activeId,
    settings,
    bookmarks,
    bookmarkFolders,
    // Tab groups of THIS window (members reference them by id below). The
    // objects are plain data — name, color, collapsed — so they serialize
    // straight over the IPC push.
    groups: [...st.groups.values()],
    // Split screen: plain data the strip renders (both panes get a marker,
    // the focused pane stays the highlighted one) and the picker panel reads
    // while splitPicking is up.
    split: st.split ? {
      a: st.split.a,
      b: st.split.b || null,
      ratio: Math.round(st.split.ratio * 1000) / 1000,
      picking: !!st.splitPicking,
      focus: st.activeId
    } : null,
    tabs: [...st.tabs.entries()].map(([id, tab]) => {
      const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;

      // canGoBack/canGoForward/isCurrentlyAudible/isAudioMuted are each a
      // real call into the tab's native WebContents binding, not a free
      // property read. With many tabs open, re-querying all four for
      // every tab on every single push — most of which only one tab
      // actually changed anything in — is real, avoidable work. Each of
      // these only changes in response to an event this file already
      // handles (navigation, media start/stop, mute toggle), so those
      // handlers set tab.statsDirty and this only recomputes then;
      // otherwise it reuses the last computed values.
      if (wc && tab.statsDirty !== false) {
        tab._statsCache = {
          canGoBack: wc.navigationHistory.canGoBack(),
          canGoForward: wc.navigationHistory.canGoForward(),
          audible: safeCall(() => wc.isCurrentlyAudible(), false),
          muted: safeCall(() => wc.isAudioMuted(), false)
        };
        tab.statsDirty = false;
      }
      const stats = tab._statsCache || { canGoBack: false, canGoForward: false, audible: false, muted: false };

      return {
        id,
        title: tab.title || tab.url || 'New Tab',
        url: tab.url,
        loading: tab.loading,
        pinned: !!tab.pinned,
        // Pinned tabs never carry a group (enforced in togglePinTab and the
        // reorder sweep) — the null here keeps the renderer's rendering and
        // the main state consistent even if a stale value ever survived.
        group: tab.pinned ? null : (tab.group || null),
        discarded: !tab.view,
        // Frozen (Memory Saver tier 2): JS paused, DOM kept in RAM. The
        // overlay uses this to label the context menu ("Resume tab") and
        // to dim the chip so parked tabs are recognizable at a glance.
        frozen: !!tab.frozen,
        canGoBack: wc ? stats.canGoBack : false,
        canGoForward: wc ? stats.canGoForward : false,
        bookmarked: bookmarkUrls.has(tab.url),
        audible: wc ? stats.audible : false,
        muted: wc ? stats.muted : false,
        favicon: tab.favicon || null
      };
    })
  };
}

function safeCall(fn, fallback) {
  try { return fn(); } catch (e) { return fallback; }
}

// Each window's overlay is pushed to independently: a spinner stopping in
// window A has no reason to re-serialize window B.
function pushState(st) {
  if (!overlayAlive(st)) return;
  if (st.pushTimer) return; // an update is already scheduled — this burst will be covered by it
  st.pushTimer = setTimeout(() => {
    st.pushTimer = null;
    if (!overlayAlive(st)) return;
    st.overlay.webContents.send('tabs:update', serializeState(st));
  }, 16);
}

function pushStateAll() {
  windows.forEach((st) => pushState(st));
}

function pushWinState(st) {
  if (!overlayAlive(st) || !winAlive(st)) return;
  // The payload carries the window's real content height: the overlay's
  // own viewport is only the toolbar strip, so floating menus can't
  // measure the space below them from inside — they cap themselves
  // against this height instead (index.html capMenuHeight).
  st.overlay.webContents.send('win:state', { maximized: st.win.isMaximized(), height: st.win.getContentSize()[1] });
}

// ---------------- url helpers ----------------

function normalizeUrl(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) return settings.homepage;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(trimmed)) return 'http://' + trimmed;
  return 'https://' + trimmed;
}

function looksLikeUrl(str) {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(str)) return true;
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(str)) return true;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/i.test(str) && !/\s/.test(str)) return true;
  return false;
}

const SEARCH_ENGINES = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q='
};

function resolveInput(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) return settings.homepage;
  if (looksLikeUrl(trimmed)) return normalizeUrl(trimmed);
  const base = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
  return base + encodeURIComponent(trimmed);
}

// ---------------- context menu (page content) ----------------

function buildPageContextMenu(st, wc, params, id) {
  const template = [];
  const editable = params.isEditable;
  const selection = (params.selectionText || '').trim();
  const hasSelection = !!selection;
  const hasLink = !!params.linkURL;
  const isImage = params.mediaType === 'image';

  if (editable) {
    template.push(
      { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
      { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
      { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { label: 'Select all', role: 'selectAll' }
    );

    // Password manager fill entries: right-clicking any field on a site
    // with saved logins offers them. Gated on the "Offer to save passwords"
    // setting and on the OS credential store actually being available.
    if (settings.savePasswords !== false && encryptionAvailable()) {
      const pageUrl = safeCall(() => wc.getURL(), '') || '';
      const pageHost = /^https?:/i.test(pageUrl) ? hostnameOf(pageUrl) : '';
      const matches = pageHost ? passwordStore.items.filter((it) => isLiveLogin(it) && hostnameOf(it.origin) === pageHost).slice(0, 3) : [];
      template.push({ type: 'separator' });
      if (matches.length) {
        matches.forEach((m) => template.push({
          label: 'Fill password' + (m.username ? ' \u2014 ' + m.username : ''),
          click: () => fillPasswordInTab(st, id, m)
        }));
      } else {
        template.push({ label: 'No saved password for this site', enabled: false });
      }
    }
  } else if (hasSelection) {
    const short = selection.length > 40 ? selection.slice(0, 40) + '\u2026' : selection;
    template.push(
      { label: 'Copy', role: 'copy' },
      { label: 'Search for \u201c' + short + '\u201d', click: () => createTab(st, resolveInput(selection)) }
    );
  }

  // Translate selection (1.6.0): any selected text on any page — in prose
  // or inside an editable field — gets one menu item. Since the 1.6.0
  // feedback round it answers IN PLACE: a small floating card appears right
  // at the selection (it scrolls with the page, because it is positioned in
  // document coordinates), shows the translation through the app's own
  // engine — provider preference, offline tier and all — and carries a
  // button that hands the selection to the full Translate app when the
  // user wants the complete view. The page itself is never navigated for
  // the translation; opening the app is always the user's click.
  if (hasSelection) {
    const tShort = selection.length > 40 ? selection.slice(0, 40) + '\u2026' : selection;
    template.push({
      label: 'Translate \u201c' + tShort + '\u201d',
      click: () => showTranslatePopup(st, id, wc, params)
    });
  }

  if (hasLink) {
    if (template.length) template.push({ type: 'separator' });
    template.push(
      { label: 'Open link in new tab', click: () => createTab(st, params.linkURL) },
      { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) }
    );
  }

  if (isImage) {
    if (template.length) template.push({ type: 'separator' });
    template.push(
      { label: 'Open image in new tab', click: () => createTab(st, params.srcURL) },
      { label: 'Save image as\u2026', click: () => wc.downloadURL(params.srcURL) },
      { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) }
    );
  }

  if (!editable && !hasSelection && !hasLink && !isImage) {
    // While an error page is up, Back is only enabled when there is a real
    // committed page behind the failure — goBackInTab decides where it goes.
    const tab = st.tabs.get(id);
    const backEnabled = tab && tab.pendingError ? !!tab.pendingError.backTo : wc.navigationHistory.canGoBack();
    template.push(
      { label: 'Back', enabled: backEnabled, click: () => goBackInTab(st, id) },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Reload', click: () => reloadTab(st.tabs.get(id)) },
      { type: 'separator' },
      { label: 'Save page as\u2026', click: () => wc.downloadURL(wc.getURL()) },
      { label: 'Print\u2026', click: () => wc.print() }
    );
  }

  template.push(
    { type: 'separator' },
    {
      label: safeCall(() => wc.isAudioMuted(), false) ? 'Unmute tab' : 'Mute tab',
      click: () => {
        wc.setAudioMuted(!safeCall(() => wc.isAudioMuted(), false));
        const t = st.tabs.get(id);
        if (t) t.statsDirty = true;
        pushState(st);
      }
    },
    { label: 'View page source', click: () => viewPageSource(wc, st) },
    {
      label: 'Inspect',
      click: () => {
        wc.inspectElement(params.x, params.y);
        if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' });
      }
    }
  );

  return Menu.buildFromTemplate(template);
}

// ---------------- the right-click translate popup ----------------
//
// "Translate" on a selection answers where the user is: a small card
// floats right at the selection, inside the PAGE ITSELF (DOM injected via
// executeJavaScript — no extra BrowserWindow, nothing to fight focus with),
// positioned in DOCUMENT coordinates so scrolling the page carries the
// card along with the text it translated, exactly as requested.
//
// The card lives entirely in the page: the main process injects a
// self-contained skeleton (all styling through element.style properties —
// a page's CSP never sees an inline stylesheet to block), runs the same
// engine the Translate app uses (provider preference + offline history
// tier included), and delivers the answer back into the card through a
// one-function bridge. Buttons: Copy (in-page), Open in Translate (hands
// the selection to the full app), and the usual outside-click / Escape /
// × dismissal. Navigating the page destroys the card with it — nothing
// lingers anywhere.
//
// The injection returns a promise that settles on 'open' (show the full
// app) or 'close'; a rejected promise (navigation mid-flight, crashed
// renderer) is just a card that never appeared — swallowed.
function translateDefaultTarget() {
  return normalizeLangCode(translateStore.prefs.to) || 'en';
}

function showTranslatePopup(st, id, wc, params) {
  if (!wc || wc.isDestroyed()) return;
  const selection = String((params && params.selectionText) || '').trim().slice(0, TRANSLATE_TEXT_MAX);
  if (!selection) return;
  const fallbackX = Math.max(0, Math.round(params.x || 0));
  const fallbackY = Math.max(0, Math.round(params.y || 0));

  const skeleton = `(function () {
    try {
      var OLD = document.getElementById('__dbTranslatePop');
      if (OLD && OLD.parentNode) OLD.parentNode.removeChild(OLD);
      var dark = false;
      try { dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
      var C = dark
        ? { bg: '#20242e', ink: '#e9edf5', dim: '#9aa5bd', line: 'rgba(255,255,255,.14)', soft: 'rgba(255,255,255,.06)', accent: '#8ab4f8', shadow: '0 14px 44px rgba(0,0,0,.55)' }
        : { bg: '#ffffff', ink: '#1b2233', dim: '#5d6679', line: 'rgba(15,23,42,.14)', soft: 'rgba(15,23,42,.05)', accent: '#1a73e8', shadow: '0 14px 44px rgba(15,23,42,.24)' };

      // Anchor: the selection's own box when the main frame holds it, the
      // right-click point otherwise (a selection inside a sub-frame still
      // gets a card, anchored to the cursor + the page's scroll offsets so
      // it lands in document coordinates like everything else).
      var sx = window.scrollX || 0, sy = window.scrollY || 0;
      var anchor = { x: ${fallbackX} + sx, y: ${fallbackY} + sy, bottom: ${fallbackY} + sy, width: 0 };
      try {
        var sel = window.getSelection();
        if (sel && sel.rangeCount && String(sel.toString()).trim()) {
          var r = sel.getRangeAt(0).getBoundingClientRect();
          if (r && (r.width || r.height)) {
            anchor = { x: r.left + window.scrollX, y: r.top + window.scrollY, bottom: r.bottom + window.scrollY, width: r.width };
          }
        }
      } catch (e) {}
      var vw = Math.max(320, (window.innerWidth || 1024));
      var W = Math.min(340, vw - 24);
      var left = Math.round(Math.min(Math.max(sx + 8, anchor.x), sx + vw - W - 8));
      var top = Math.round(anchor.bottom + 10);
      if (top > sy + (window.innerHeight || 800) - 120) top = Math.round(Math.max(sy + 8, anchor.y - 10 - 190));

      var pop = document.createElement('div');
      pop.id = '__dbTranslatePop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Translation');
      var s = pop.style;
      s.position = 'absolute'; s.zIndex = '2147483647'; s.left = left + 'px'; s.top = top + 'px';
      s.width = W + 'px'; s.maxWidth = '92vw'; s.boxSizing = 'border-box';
      s.background = C.bg; s.color = C.ink; s.border = '1px solid ' + C.line;
      s.borderRadius = '12px'; s.boxShadow = C.shadow;
      s.font = '13px/1.5 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
      s.padding = '10px 12px 11px'; s.opacity = '0'; s.transform = 'translateY(5px) scale(.97)';
      s.transition = 'opacity .16s ease, transform .16s ease';
      s.pointerEvents = 'auto';

      var head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:7px;margin:0 0 7px';
      var mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      mark.setAttribute('viewBox', '0 0 24 24'); mark.setAttribute('width', '15'); mark.setAttribute('height', '15');
      mark.style.flexShrink = '0';
      mark.innerHTML = '<path d="M4 5h7M7.5 5c0 4.2-1.6 7.4-4.5 9.5" fill="none" stroke="' + C.dim + '" stroke-width="1.7" stroke-linecap="round"/><path d="M5.5 9.5c1.2 2.2 3.2 3.9 5.5 5" fill="none" stroke="' + C.dim + '" stroke-width="1.7" stroke-linecap="round"/><path d="M12.5 20l4-10 4 10M13.8 16.5h5.4" fill="none" stroke="' + C.accent + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>';
      var title = document.createElement('div');
      title.textContent = 'Translate';
      title.style.cssText = 'font-size:12px;font-weight:600;letter-spacing:.02em;flex:1 1 auto;min-width:0';
      var x = document.createElement('button');
      x.setAttribute('aria-label', 'Close');
      x.textContent = '\\u00d7';
      x.style.cssText = 'border:none;background:' + C.soft + ';color:' + C.dim + ';font-size:14px;line-height:1;width:22px;height:22px;border-radius:6px;cursor:pointer;flex-shrink:0;padding:0';
      head.appendChild(mark); head.appendChild(title); head.appendChild(x);
      pop.appendChild(head);

      var body = document.createElement('div');
      body.id = '__dbTranslateBody';
      body.style.cssText = 'max-height:220px;overflow-y:auto;overscroll-behavior:contain;font-size:13.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;color:' + C.ink;
      body.textContent = 'Translating\\u2026';
      body.style.color = C.dim;
      pop.appendChild(body);

      var meta = document.createElement('div');
      meta.id = '__dbTranslateMeta';
      meta.style.cssText = 'margin-top:6px;font-size:11px;color:' + C.dim + ';min-height:15px';
      pop.appendChild(meta);

      var foot = document.createElement('div');
      foot.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:9px';
      var copy = document.createElement('button');
      copy.textContent = 'Copy';
      copy.disabled = true;
      copy.style.cssText = 'border:1px solid ' + C.line + ';background:transparent;color:' + C.dim + ';font-size:12px;padding:5px 11px;border-radius:8px;cursor:pointer';
      var spacer = document.createElement('div');
      spacer.style.cssText = 'flex:1';
      var openBtn = document.createElement('button');
      openBtn.textContent = 'Open in Translate';
      openBtn.style.cssText = 'border:none;background:' + C.accent + ';color:#fff;font-size:12px;font-weight:600;padding:6px 12px;border-radius:8px;cursor:pointer';
      foot.appendChild(copy); foot.appendChild(spacer); foot.appendChild(openBtn);
      pop.appendChild(foot);

      document.body.appendChild(pop);
      requestAnimationFrame(function () {
        pop.style.opacity = '1';
        pop.style.transform = 'none';
      });

      var done = false, state = { text: '', result: '' };
      var settle = function (action) {
        if (done) return;
        done = true;
        document.removeEventListener('mousedown', outside, true);
        document.removeEventListener('keydown', esc, true);
        window.removeEventListener('resize', close);
        try { pop.style.opacity = '0'; pop.style.transform = 'translateY(4px)'; } catch (e) {}
        setTimeout(function () { try { if (pop.parentNode) pop.parentNode.removeChild(pop); } catch (e) {} }, 160);
        setTimeout(function () { resolve({ action: action }); }, 30);
      };
      var resolve;
      var outside = function (e) { if (!pop.contains(e.target)) settle('close'); };
      var esc = function (e) { if (e.key === 'Escape') settle('close'); };
      var close = function () { settle('close'); };
      x.addEventListener('click', function () { settle('close'); });
      openBtn.addEventListener('click', function () { settle('open'); });
      copy.addEventListener('click', function () {
        var text = state.result || '';
        if (!text) return;
        var ok = function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy'; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(ok, function () { legacy(); });
        } else { legacy(); }
        function legacy() {
          try {
            var ta = document.createElement('textarea');
            ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.select();
            if (document.execCommand('copy')) ok();
            document.body.removeChild(ta);
          } catch (err) {}
        }
      });
      document.addEventListener('mousedown', outside, true);
      document.addEventListener('keydown', esc, true);
      window.addEventListener('resize', close);

      window.__dbTranslateDeliver = function (payload) {
        try {
          if (!document.getElementById('__dbTranslatePop')) return false;
          state.text = payload && payload.text || '';
          state.result = payload && payload.result || '';
          body.textContent = state.result || (payload && payload.error) || 'No translation';
          body.style.color = payload && payload.ok ? C.ink : C.dim;
          meta.textContent = (payload && payload.meta) || '';
          copy.disabled = !(payload && payload.ok && state.result);
          return true;
        } catch (e) { return false; }
      };
      // The card returns "shown" at once (so the main process can start the
      // translation while it is still on screen) and the user's decision —
      // 'open' the full app or 'close' — rides this promise, which the main
      // process watches only AFTER the answer has been delivered.
      window.__dbTranslateAction = new Promise(function (res) { resolve = res; });
      return { shown: true };
    } catch (e) {
      try { var BAD = document.getElementById('__dbTranslatePop'); if (BAD && BAD.parentNode) BAD.parentNode.removeChild(BAD); } catch (err) {}
      return { shown: false };
    }
  })()`;

  (async () => {
    let shown = false;
    try {
      const r = await wc.executeJavaScript(skeleton, false);
      shown = !!(r && r.shown);
    } catch (e) {
      shown = false; // injection lost a navigation race / renderer gone
    }
    if (!shown) {
      // The card never appeared: answer the menu click with the full app
      // instead of nothing.
      createTab(st, 'daybreak://translate?text=' + encodeURIComponent(selection));
      return;
    }
    // Translate through the shared engine while the card is showing.
    let out;
    try {
      out = await runTranslate(selection, translateStore.prefs.from || 'auto', translateDefaultTarget());
    } catch (e) {
      out = { ok: false, reason: 'offline' };
    }
    if (wc.isDestroyed()) return;
    const meta = out.ok
      ? [
          out.detected ? langNameOf(out.detected) : '',
          '\u2192', langNameOf(out.to),
          '\u00b7', out.providerName || '',
          out.stale ? '\u00b7 offline' : ''
        ].filter(Boolean).join(' ')
      : 'Offline \u2014 and this text was never translated before';
    const payload = {
      ok: !!out.ok,
      text: selection,
      result: out.ok ? out.result : '',
      error: out.ok ? '' : 'Offline \u2014 and this text was never translated before, so there is nothing saved to show. Anything you translate while online stays available offline from then on.',
      meta
    };
    try {
      await wc.executeJavaScript('window.__dbTranslateDeliver(' + JSON.stringify(payload) + ') === true', false);
    } catch (e) { /* the card is gone (closed / navigated) — nothing to fill */ }
    // Then — and only then — watch for what the user does with the card.
    wc.executeJavaScript('window.__dbTranslateAction', false).then((r) => {
      if (r && r.action === 'open') {
        createTab(st, 'daybreak://translate?text=' + encodeURIComponent(selection));
      }
    }).catch(() => { /* the page went away; the card died with it */ });
  })();
}

// Language names for the popup's meta line — a compact copy of the page's
// LANGUAGES table for the codes the engine actually answers with. A code
// outside the table falls back to the code itself, never to a blank.
const TRANSLATE_POPUP_LANGS = {
  af: 'Afrikaans', am: 'Amharic', ar: 'Arabic', az: 'Azerbaijani', be: 'Belarusian',
  bg: 'Bulgarian', bn: 'Bengali', bs: 'Bosnian', ca: 'Catalan', cs: 'Czech', cy: 'Welsh',
  da: 'Danish', de: 'German', el: 'Greek', en: 'English', es: 'Spanish', et: 'Estonian',
  eu: 'Basque', fa: 'Persian', fi: 'Finnish', fil: 'Filipino', fr: 'French', gl: 'Galician',
  gu: 'Gujarati', he: 'Hebrew', hi: 'Hindi', hr: 'Croatian', hu: 'Hungarian', hy: 'Armenian',
  id: 'Indonesian', is: 'Icelandic', it: 'Italian', ja: 'Japanese', ka: 'Georgian',
  kk: 'Kazakh', km: 'Khmer', kn: 'Kannada', ko: 'Korean', lo: 'Lao', lt: 'Lithuanian',
  lv: 'Latvian', mk: 'Macedonian', ml: 'Malayalam', mn: 'Mongolian', mr: 'Marathi',
  ms: 'Malay', my: 'Myanmar (Burmese)', ne: 'Nepali', nl: 'Dutch', no: 'Norwegian',
  pa: 'Punjabi', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian',
  si: 'Sinhala', sk: 'Slovak', sl: 'Slovenian', so: 'Somali', sq: 'Albanian',
  sr: 'Serbian', sv: 'Swedish', sw: 'Swahili', ta: 'Tamil', te: 'Telugu', th: 'Thai',
  tr: 'Turkish', uk: 'Ukrainian', ur: 'Urdu', uz: 'Uzbek', vi: 'Vietnamese',
  'zh-CN': 'Chinese (Simplified)', 'zh-TW': 'Chinese (Traditional)'
};
function langNameOf(code) {
  return TRANSLATE_POPUP_LANGS[code] || code || '';
}

let lastViewSource = { url: '', html: '' };

// View-source opens as a tab in the SAME window the source came from — a
// private window's page source must not leak into a normal window.
async function viewPageSource(wc, st) {
  try {
    const html = await wc.executeJavaScript('document.documentElement.outerHTML');
    lastViewSource = { url: wc.getURL(), html: html && html.length <= VIEW_SOURCE_MAX_CHARS ? html : '' };
    createTab(st, 'daybreak://view-source');
  } catch (e) { /* page refused script execution (e.g. a PDF); nothing to show */ }
}

// ---------------- ad blocker ----------------

// A compact, curated list of common ad/tracker hostnames. Matched by exact
// host or subdomain suffix, not a substring — so 'ads.example.com' matches
// the 'example.com' rule only if 'example.com' is actually in this list
// (it isn't here), avoiding accidental over-blocking of unrelated sites.
const AD_BLOCK_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'google-analytics.com', 'googletagmanager.com', 'googletagservices.com',
  'adservice.google.com', 'adnxs.com', 'advertising.com', 'adsrvr.org',
  'taboola.com', 'outbrain.com', 'criteo.com', 'criteo.net', 'pubmatic.com',
  'rubiconproject.com', 'openx.net', 'moatads.com', 'scorecardresearch.com',
  'quantserve.com', 'amazon-adsystem.com', 'facebook.net', 'connect.facebook.net',
  'analytics.twitter.com', 'ads.linkedin.com', 'bat.bing.com', 'hotjar.com',
  'mixpanel.com', 'segment.com', 'segment.io', 'branch.io', 'appsflyer.com',
  'adform.net', 'adroll.com', 'yieldmo.com', 'sharethrough.com', 'media.net',
  'smartadserver.com', 'casalemedia.com', 'contextweb.com', 'bidswitch.net',
  // added after reviewing real ad-exchange/sync traffic from a live session
  'lijit.com', '360yield.com', 'fwmrm.net', 'e-planning.net', 'indexww.com',
  'eskimi.com', 'gumgum.com', 'everesttech.net', 'programmaticx.ai',
  'richaudience.com', 'cootlogix.com', '33across.com', 'connectad.io',
  'vidazoo.com', 'loopme.me', 'minutemedia-prebid.com', 'technoratimedia.com',
  'adkernel.com', 'sparteo.com', 'admatic.de', 'yellowblue.io', 'bricks-co.com',
  'pixad.com.tr', 'rbstsystems.live', 'omnitagjs.com', 'dv.tech',
  'servenobid.com', 'nextmillmedia.com', 'ingage.tech', 'ssp.disqus.com',
  'adsafeprotected.com', 'doubleverify.com', 'serving-sys.com',
  'flashtalking.com', '3lift.com', 'sonobi.com', 'spotxchange.com', 'springserve.com'
];

const AD_BLOCK_HOST_SET = new Set(AD_BLOCK_HOSTS);

// Set + suffix recursion instead of a some()/endsWith() sweep over the
// whole list per request: this runs on every network request of every tab,
// making it the app's hottest loop. O(labels in the hostname) hash lookups
// replaces O(hosts) string comparisons, with identical match semantics
// (exact host, or any subdomain of a listed host).
function hostMatchesBlockList(hostname) {
  if (!hostname) return false;
  if (AD_BLOCK_HOST_SET.has(hostname)) return true;
  const dot = hostname.indexOf('.');
  if (dot === -1) return false;
  return hostMatchesBlockList(hostname.slice(dot + 1));
}

// ---------------- per-site ad-block control + live statistics ----------------
//
// The blocker used to be all-or-nothing: one list, applied to every request
// of every tab. It is now a small policy engine, because the toolbar's
// shield button and the daybreak://adblock page need to answer two
// different questions per site:
//
//   adBlockAllowSites — sites where the user chose to allow ads. While a
//     tab sits on one of these, NOTHING is blocked for it: no request is
//     canceled and no cosmetic CSS is injected. This is the "don't block on
//     this site" switch in the shield popover.
//   adBlockBlockSites — extra hosts the user blocked by hand, on top of the
//     built-in list above. Suffix-matched exactly like the built-in list
//     (blocking example.com also covers cdn.example.com).
//
// Both lists live in settings.json next to the existing adBlockEnabled
// switch. Decisions read prebuilt Sets (refreshAdBlockSets) — the request
// hook stays allocation-free on the allow path.
//
// Every blocked request is counted: a lifetime total plus a per-top-site
// breakdown (adblock-stats.json, pruned to the heaviest sites on save),
// which feeds the shield button's badge, its popover and the Ad blocker
// page's statistics table. The tab a request belongs to is resolved from
// the request's webContentsId via adTabSite — a map of "which site is this
// tab currently on" kept fresh by the did-navigate handlers, with a
// referrer fallback for requests that arrive before the tab's first
// navigation event.
const AD_STATS_BY_SITE_MAX = 100; // per-site counters kept on disk

function adSiteKey(host) {
  return String(host || '').replace(/^www\./i, '').toLowerCase();
}

// webContents id → normalized top-level site host. Written by the tab
// listeners on every main-frame navigation (including in-page/SPA hops,
// which change the site just as much), dropped again for non-web URLs so
// an error page or an internal page never inherits the previous site's
// policy, and deleted when the webContents itself dies.
const adTabSite = new Map();
function trackTabAdSite(wc, url) {
  if (!wc || wc.isDestroyed()) return;
  try {
    const u = new URL(url);
    if (/^https?:$/i.test(u.protocol)) adTabSite.set(wc.id, adSiteKey(u.hostname));
    else adTabSite.delete(wc.id);
  } catch (e) { /* keep whatever the tab had */ }
}

let adBlockStats = (() => {
  const raw = loadJSON('adblock-stats.json', null);
  if (raw && typeof raw === 'object' && Number.isFinite(raw.total)) {
    return { total: Math.floor(raw.total), bySite: (raw.bySite && typeof raw.bySite === 'object') ? raw.bySite : {} };
  }
  return { total: 0, bySite: {} };
})();

// A burst of blocked requests must not mean a burst of disk writes: the
// counters are persisted on a short delay (the in-memory numbers are
// already live for the UI), and the per-site table is pruned to its
// heaviest entries at the same time so it can never grow without bound.
let adStatsSaveTimer = null;
function saveAdBlockStats() {
  if (!adStatsSaveTimer) {
    adStatsSaveTimer = setTimeout(() => {
      adStatsSaveTimer = null;
      const entries = Object.entries(adBlockStats.bySite)
        .sort((a, b) => b[1] - a[1])
        .slice(0, AD_STATS_BY_SITE_MAX);
      adBlockStats.bySite = Object.fromEntries(entries);
      saveJSON('adblock-stats.json', adBlockStats);
    }, 2000);
  }
  broadcastStoreDebounced('adblock');
}

let adAllowSiteSet = new Set();
let adBlockSiteSet = new Set();
function refreshAdBlockSets() {
  adAllowSiteSet = new Set((Array.isArray(settings.adBlockAllowSites) ? settings.adBlockAllowSites : []).map(adSiteKey).filter(Boolean));
  adBlockSiteSet = new Set((Array.isArray(settings.adBlockBlockSites) ? settings.adBlockBlockSites : []).map(adSiteKey).filter(Boolean));
}

// Suffix match against one of the prebuilt Sets — same semantics as
// hostMatchesBlockList (exact host or any subdomain), generalized.
function hostMatchesSet(hostname, set) {
  if (!hostname) return false;
  let h = String(hostname).toLowerCase();
  while (h) {
    if (set.has(h)) return true;
    const dot = h.indexOf('.');
    if (dot === -1) return false;
    h = h.slice(dot + 1);
  }
  return false;
}

function adBlockBeforeRequest(details, callback) {
  // The combined filter below also runs while ONLY the per-site no-picture
  // mode is active — in that state ads must pass through untouched, so the
  // blocker checks its own switch before doing any work.
  if (settings.adBlockEnabled === false) { callback({ cancel: false }); return; }
  // Only http(s) requests can ever match the lists — skip the URL parse
  // entirely for daybreak://, data:, blob:, devtools:, etc.
  if (!details.url.startsWith('http')) { callback({ cancel: false }); return; }
  let hostname = '';
  try { hostname = new URL(details.url).hostname; } catch (e) { /* ignore */ }
  if (!hostname) { callback({ cancel: false }); return; }
  // The site the request belongs to: the tab's current top-level site when
  // the network layer names its webContents, else the referrer's host.
  let topSite = '';
  if (typeof details.webContentsId === 'number') topSite = adTabSite.get(details.webContentsId) || '';
  if (!topSite && details.referrer) {
    try { topSite = adSiteKey(new URL(details.referrer).hostname); } catch (e) { /* opaque referrer */ }
  }
  // The user allowed ads on the site being viewed — nothing is blocked for
  // it, exactly like the mainstream browsers' "disable on this site".
  if (topSite && adAllowSiteSet.has(topSite)) { callback({ cancel: false }); return; }
  const blocked = hostMatchesBlockList(hostname) || hostMatchesSet(hostname, adBlockSiteSet);
  if (blocked) {
    adBlockStats.total++;
    const key = topSite || '(other)';
    adBlockStats.bySite[key] = (adBlockStats.bySite[key] || 0) + 1;
    saveAdBlockStats();
  }
  callback({ cancel: blocked });
}

// Attached only while SOMETHING is filtering (the ad blocker is on, or at
// least one site carries the no-picture mode). With no listener registered,
// Electron never marshals per-request details over to the main process at
// all — so "everything off" costs nothing, instead of paying the IPC toll
// on every request of every tab just to answer { cancel: false }.
// onBeforeRequest(null) is the documented way to detach; re-attaching
// later works. Both sessions are wired: a private window must be filtered
// just as hard as a normal one.
//
// The one webRequest listener per session holds BOTH filters — the ad
// blocker and the per-site no-picture mode — as one combined handler,
// because attaching a second onBeforeRequest would silently replace the
// first. The picture check runs first (it is the cheapest and can cancel
// outright), then the request falls through to the ad-block logic, which
// no-ops when its own master switch is off.
function networkBeforeRequest(details, callback) {
  if (imageBlockHostSet.size && details.resourceType === 'image') {
    // The site the request belongs to: the tab's current top-level site
    // when the network layer names its webContents, else the referrer's
    // host — the same resolution the ad blocker uses.
    let topSite = '';
    if (typeof details.webContentsId === 'number') topSite = adTabSite.get(details.webContentsId) || '';
    if (!topSite && details.referrer) {
      try { topSite = adSiteKey(new URL(details.referrer).hostname); } catch (e) { /* opaque referrer */ }
    }
    if (topSite && hostMatchesSet(topSite, imageBlockHostSet)) { callback({ cancel: true }); return; }
  }
  adBlockBeforeRequest(details, callback);
}

function setAdBlockerActive() {
  const active = settings.adBlockEnabled !== false || imageBlockHostSet.size > 0;
  session.defaultSession.webRequest.onBeforeRequest(active ? networkBeforeRequest : null);
  getPrivateSes().webRequest.onBeforeRequest(active ? networkBeforeRequest : null);
}

// ---------------- the PDF viewer takeover (1.6.0) ----------------
//
// PDFs never reach Chromium's built-in viewer plugin — the one this feature
// replaces — because the viewer tab IS the destination: when a MAIN-FRAME
// response turns out to be an inline PDF (Content-Type application/pdf, no
// attachment disposition — exactly the input Chromium's plugin claims), the
// tab is swapped onto daybreak://pdf?src=…, which loads Daybreak's own
// reader. The reader then pulls the bytes back through pdf:fetchSource (net
// .fetch for the web, the filesystem for file://).
//
// Why a swap and not a redirect: Electron's webRequest listeners CANNOT
// redirect. The onHeadersReceived callback only understands cancel /
// responseHeaders / statusCode — a { redirectURL } key is a browser-extension
// feature Electron never implemented, and the first cut of this hook passed
// exactly that key: a silent no-op. The request sailed through untouched and
// the built-in plugin rendered every PDF, which is how "the default one" kept
// winning. The fix keeps the headers untouched (the response still streams)
// and, the moment its headers arrive, navigates the SAME tab onto the
// reader. loadURL aborts the in-flight PDF document load at the network
// level — PDFium never gets far enough to paint a single frame, so the
// built-in viewer never appears; from the user's side the tab simply opens
// in Daybreak's reader.
//
// What deliberately stays OUT of the takeover — the download engine's red
// line: a response with Content-Disposition: attachment, or anything the
// page asks to download (save link as, downloadURL) NEVER becomes a
// main-frame document load; it keeps firing will-download and lands in the
// download queue untouched.
//
// Sub-frame PDFs ARE taken over too (1.6.0, second cut): sites that embed a
// document — the "pdf-pages" wrapper style page with an <iframe src="doc.pdf">,
// a spec sheet in an <embed> — never produce a main-frame PDF navigation at
// all, so a main-frame-only scope handed every one of those straight to the
// platform plugin and read exactly like "the default one still wins". Now the
// frame's PDF request is canceled before the plugin paints anything and the
// hosting element (iframe / embed / object) is re-pointed at the reader URL,
// so Daybreak's reader renders inside the frame, in the place the plugin
// would have sat. Frame-hosted reader pages have no preload bridge (preloads
// never run in sub-frames), so they pull the bytes through the
// daybreak://pdfsrc byte route below instead of pdf:fetchSource.
//
// The web check is content-type only (no .pdf-extension sniffing): a real
// PDF stream served as application/pdf is exactly what Chromium's plugin
// would have claimed, while a .pdf-suffixed URL serving HTML or octet-stream
// keeps doing what it did before — rendering as a page or downloading.
// file:// documents are the one exception: they carry no meaningful response
// headers, so there the extension is the same signal Chromium's own mime
// sniffer uses for local files (and the will-navigate hook in
// attachTabListeners catches those before the load even starts).
function pdfHeadersReceived(details, callback) {
  const scope = pdfRequestScope(details);
  if (scope === 'frame') {
    // The platform plugin never gets this document: the frame's request is
    // canceled and the hosting element is re-pointed at the reader (below).
    // A non-tab surface (devtools, the overlay) is nobody's reader — its
    // PDF frames pass through untouched, exactly as before.
    const wc = pdfSwapTarget(details.webContents || details.webContentsId);
    if (!wc) { callback({}); return; }
    callback({ cancel: true });
    schedulePdfFrameSwap(wc, details);
    return;
  }
  callback({}); // headers always pass through untouched — the takeover is the swap below
  if (scope !== 'main') return;
  const wc = pdfSwapTarget(details.webContentsId);
  if (wc) schedulePdfTakeover(wc, details.url);
}

// Is this response an inline PDF document the reader should claim? Returns
// 'main' (a tab-level document), 'frame' (an <iframe>/<embed>/<object> load)
// or null. The checks mirror exactly what the platform plugin would claim: an
// application/pdf body with no attachment disposition — content-type only for
// the web (a .pdf-suffixed URL serving HTML keeps rendering as a page), and
// the extension for file:// documents, which carry no meaningful response
// headers (the same signal Chromium's own mime sniffer uses there).
function pdfRequestScope(details) {
  const u = details.url || '';
  if (!/^https?:\/\//i.test(u) && !/^file:/i.test(u)) return null;
  const isFile = /^file:/i.test(u);
  let mime = '';
  let disposition = '';
  const headers = details.responseHeaders || {};
  for (const key of Object.keys(headers)) {
    const k = key.toLowerCase();
    if (k === 'content-type' && headers[key].length) mime = String(headers[key][0]).toLowerCase();
    else if (k === 'content-disposition' && headers[key].length) disposition = String(headers[key][0]).toLowerCase();
  }
  mime = mime.split(';')[0].trim();
  if (isFile) {
    let p = '';
    try { p = decodeURIComponent(new URL(u).pathname); } catch (err) { p = u.split('?')[0]; }
    if (!/\.pdf$/i.test(p)) return null;
  } else {
    if (mime !== 'application/pdf' && mime !== 'application/x-pdf') return null;
    // An attachment never becomes a reader: it is a download, whatever its
    // type (will-download → the download queue — the red line).
    if (disposition.includes('attachment')) return null;
  }
  if (details.resourceType === 'mainFrame') return 'main';
  if (details.resourceType === 'subFrame' || details.resourceType === 'object') return 'frame';
  return null;
}

// Is this webContents a surface the takeover may steer? Only real tab views
// (and the parked spare views tabs are built from) load web documents; the
// toolbar overlay, the app-lock cover and the split divider never do, and
// the guard keeps a stray PDF response from ever navigating one of them.
// Accepts a webContents id (the main-frame path reads it off the request
// details) or a webContents instance (frame requests carry it directly).
function pdfSwapTarget(idOrWc) {
  let wc = null;
  if (typeof idOrWc === 'number') {
    try { wc = webContents.fromId(idOrWc); } catch (err) { return null; }
  } else {
    wc = idOrWc || null;
  }
  if (!wc || wc.isDestroyed()) return null;
  for (const st of windows) {
    for (const [, tab] of st.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents === wc) return wc;
    }
    if (st.spareViews) {
      for (const spare of st.spareViews) {
        if (spare && spare.webContents && !spare.webContents.isDestroyed() && spare.webContents === wc) return wc;
      }
    }
  }
  return null;
}

// One takeover per navigation: a redirect chain can deliver several
// application/pdf responses for the same main-frame request (every hop
// fires onHeadersReceived), and the final hop is the one that matters — the
// per-webContents key + timestamp window collapses the duplicates and the
// LAST swap wins, which is the final URL (pdf:fetchSource follows redirects
// anyway, so even an intermediate URL fetches the same document).
function schedulePdfTakeover(wc, url) {
  if (!wc || wc.isDestroyed()) return;
  if (wc._pdfTakeoverUrl === url && Date.now() - (wc._pdfTakeoverAt || 0) < 2000) return;
  wc._pdfTakeoverUrl = url;
  wc._pdfTakeoverAt = Date.now();
  // The reader page may pull the document through the daybreak://pdfsrc
  // byte route (its fallback when the preload bridge is unavailable) —
  // record the allowance at the moment the surface is steered there.
  pdfSrcAllow(url);
  // Deferred on purpose: the webRequest callback must finish before the tab
  // navigates, and loadURL while inside the network callback would race the
  // response it is still delivering. The rejection swallow is loadcontrol —
  // a superseded navigation (ERR_ABORTED) is exactly the success case here.
  setImmediate(() => {
    if (!wc || wc.isDestroyed()) return;
    wc.loadURL('daybreak://pdf?src=' + encodeURIComponent(url)).catch(() => { /* superseded */ });
  });
}
// Runs in the frame that HOSTS the PDF element — an <iframe>'s parent
// document, or the top document itself for an <embed>/<object> (those report
// the frame they live in, which has no parent). Three match passes, broadest
// last: the exact resolved URL, then the URL path, then just the file name —
// a redirect between the element's src attribute and the final PDF response
// (token links, CDN hops) breaks the first two but not the name. The winning
// element is re-pointed at about:blank — Chromium REFUSES sub-frame
// navigations to non-web-safe schemes from web documents (the daybreak://pdf
// re-point this used to do never committed; the frame stayed document-less,
// contentDocument null, no child frame in the tree) — and about:blank DOES
// commit, giving the frame a real document that inherits the host's origin.
// The reader is then written into that document by
// schedulePdfFrameReaderFallback below.
const PDF_FRAME_SWAP_SCRIPT = `(function () {
  var pdfUrl = __PDF_URL__;
  var viewUrl = __VIEW_URL__;
  var target = '';
  try { target = new URL(pdfUrl).pathname; } catch (e) { target = pdfUrl.split('?')[0]; }
  var fname = '';
  try { fname = decodeURIComponent((target.split('/').pop() || '').toLowerCase()); } catch (e) { fname = (target.split('/').pop() || '').toLowerCase(); }
  var els = document.querySelectorAll('iframe, embed, object');
  for (var pass = 0; pass < 3; pass++) {
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var attr = el.tagName === 'OBJECT' ? (el.data || '') : (el.getAttribute('src') || '');
      if (!attr) continue;
      var full = '';
      try { full = new URL(attr, location.href).href; } catch (e) { full = attr; }
      var path = '';
      try { path = new URL(full).pathname; } catch (e) { path = full.split('?')[0]; }
      var hit = (pass === 0 && full === pdfUrl)
        || (pass === 1 && path === target)
        || (pass === 2 && fname && (path.split('/').pop() || '').toLowerCase() === fname);
      if (hit) {
        if (el.tagName === 'OBJECT') { el.data = 'about:blank'; } else { el.src = 'about:blank'; }
        return 'swapped';
      }
    }
  }
  return 'no-match';
})();`;

// One swap per frame+URL: a redirect chain can deliver several application/pdf
// responses for the same frame request (every hop fires onHeadersReceived),
// and re-running the element search would only re-navigate the frame it
// already swapped. Entries age out of the small dedup map lazily.
const pdfFrameSwapAt = new Map();
function schedulePdfFrameSwap(wc, details) {
  if (!wc || wc.isDestroyed()) return;
  const frame = details.frame;
  const pdfUrl = details.url || '';
  let frameKey = '';
  try { frameKey = String(frame && frame.frameTreeNodeId); } catch (err) { frameKey = pdfUrl; }
  const key = wc.id + ':' + frameKey + ':' + pdfUrl;
  const now = Date.now();
  if (pdfFrameSwapAt.size > 64) {
    for (const [k, t] of pdfFrameSwapAt) { if (now - t > 10000) pdfFrameSwapAt.delete(k); }
  }
  if (now - (pdfFrameSwapAt.get(key) || 0) < 2000) return;
  pdfFrameSwapAt.set(key, now);
  // The frame-hosted reader always pulls its bytes through pdfsrc (no
  // bridge in sub-frames) — the swapped document is allowed from now on.
  pdfSrcAllow(pdfUrl);
  setImmediate(() => {
    try {
      if (!frame || (typeof frame.isDestroyed === 'function' && frame.isDestroyed())) return;
      const host = frame.parent || frame;
      if (!host || (typeof host.isDestroyed === 'function' && host.isDestroyed())) return;
      const script = PDF_FRAME_SWAP_SCRIPT
        .replace(/__PDF_URL__/g, JSON.stringify(pdfUrl))
        .replace(/__VIEW_URL__/g, JSON.stringify('daybreak://pdf?src=' + encodeURIComponent(pdfUrl)));
      // The element usually exists already (its request is what we just
      // intercepted), but a site may create it by script a beat later —
      // retry on a widening ladder before giving the frame up to the
      // canceled (blank) document state.
      const waits = [0, 300, 800, 1500];
      (async () => {
        for (let i = 0; i < waits.length; i++) {
          if (i) await new Promise((r) => setTimeout(r, waits[i]));
          if (typeof host.isDestroyed === 'function' && host.isDestroyed()) return;
          const res = await host.executeJavaScript(script, true).catch(() => 'exec-failed');
          if (res === 'swapped') {
            // The element now points at the reader URL — but Chromium refuses
            // SUB-FRAME navigations to non-web-safe schemes from web
            // documents (measured: the re-pointed <iframe src="daybreak://pdf…">
            // never commits, no child frame ever registers). When the reader
            // page did not actually land after a beat, the canceled frame is
            // still there — inject the SAME reader page into it instead.
            schedulePdfFrameReaderFallback(frame, pdfUrl);
            return;
          }
        }
      })();
    } catch (err) { /* never propagate into the network callback */ }
  });
}

// The frame-hosted reader fallback: write pdfViewerPage() straight into the
// canceled frame's document (about:blank inherits the HOST's origin, so the
// written page runs with it — no bridge, no internalAPI, exactly the
// transport picture the pdfsrc byte route was built for: an Origin-less
// fetch to a custom scheme, gated by the document allowance this swap
// already recorded). The src rides INSIDE the written page (about:blank has
// no query string to read), and the error cover's Reload re-runs the write
// itself — document.open() wipes the document but not window-level
// functions, so __dbReload survives every rewrite.
function schedulePdfFrameReaderFallback(frame, pdfUrl) {
  setTimeout(() => {
    try {
      if (!frame || (typeof frame.isDestroyed === 'function' && frame.isDestroyed())) return;
      // The reader page committed after all (a daybreak:// host, say) —
      // its page lives there and the fallback must not double-write it.
      if (/^daybreak:\/\/pdf/i.test(String(frame.url || ''))) return;
      const html = pages.pdfViewerPage()
        .replace(
          "try { src = new URLSearchParams(location.search).get('src') || ''; } catch (e) { src = ''; }",
          'var src = ' + JSON.stringify(pdfUrl) + ';'
        )
        .replace(
          'onclick="location.reload()"',
          'onclick="window.__dbReload ? window.__dbReload() : location.reload()"'
        );
      const bootstrap =
        'window.__dbWriteReader = function () { document.open(); document.write(' + JSON.stringify(html) + '); document.close(); };\n' +
        'window.__dbReload = function () { try { window.__dbWriteReader(); } catch (e) {} };\n' +
        'window.__dbWriteReader();';
      frame.executeJavaScript(bootstrap, true).catch(() => { /* the frame may be gone */ });
    } catch (err) { /* never propagate */ }
  }, 900);
}

// Attached from whenReady (below): the session API itself is only usable
// once the app is ready, and both sessions — normal and private — must
// take over PDFs identically.
let pdfHeadersAttached = false;
function attachPdfHeadersReceived() {
  if (pdfHeadersAttached) return;
  pdfHeadersAttached = true;
  session.defaultSession.webRequest.onHeadersReceived(pdfHeadersReceived);
  getPrivateSes().webRequest.onHeadersReceived(pdfHeadersReceived);
}

// Local PDF documents ride the reader wherever a tab gets its URL from:
// tab creation (the downloads page's open actions, bookmark and history
// rows, window.open), the address bar (nav:go), and Memory Saver's revive
// load. Main-process loadURL calls never fire will-navigate, and the
// webRequest listeners do not reliably see file:// traffic — so WITHOUT
// this mapping a local PDF loaded from any of those paths opened in the
// platform plugin, which is pixel-identical to the default browser's own
// viewer and read exactly like "it opened in the default browser, not
// Daybreak". The mapping turns the document path into the same
// daybreak://pdf?src=… URL the network takeover uses; the tab then behaves
// like any other reader tab (document URL in the strip, document name in
// history).
function pdfTabUrlFor(url) {
  const u = String(url || '');
  if (!/^file:/i.test(u)) return null;
  let p = '';
  try { p = decodeURIComponent(new URL(u).pathname); } catch (err) { p = u.split('?')[0]; }
  if (!/\.pdf$/i.test(p)) return null;
  // The reader page may pull its bytes through the pdfsrc byte route — the
  // fallback transport whenever the preload bridge is unavailable (a
  // frame-hosted reader, most visibly). That route only serves documents a
  // reader surface JUST opened, so the mapping records the allowance here:
  // every tab-entry path — the address bar, downloads "Open", bookmarks and
  // history rows, Memory Saver's revive — funnels through this one function,
  // which makes this the one choke point where the document must be allowed.
  pdfSrcAllow(u);
  return 'daybreak://pdf?src=' + encodeURIComponent(u);
}

// The document URL behind a committed reader navigation. The daybreak://
// scheme is registered `standard: true`, so Electron normalizes every load
// into host/path form BEFORE the navigation commits: a tab pointed at
// `daybreak://pdf?src=…` reports `daybreak://pdf/?src=…` in did-navigate —
// with a path slash the plain-string regexes never expected. That one shape
// mismatch silently broke three things at once: the tab strip kept the
// plumbing URL instead of the document's address, history never received
// the document entry, and — the one that bit hardest — the reader's pdfsrc
// byte-route allowance was never recorded on the commit, so any reader
// surface without the preload bridge was denied its OWN document with
// "This document was not opened in a Daybreak reader." Parsing through
// URL() is shape-proof: host 'pdf', query read the same with or without
// the slash.
function pdfReaderSrcFromNav(navUrl) {
  try {
    const u = new URL(String(navUrl || ''));
    if (u.hostname !== 'pdf') return '';
    return u.searchParams.get('src') || '';
  } catch (err) { return ''; }
}

// The viewer page's byte source. Answers with an ArrayBuffer so the page
// hands it straight to PDF.js. file:// reads the disk directly after
// resolving the file URL. http(s) is fetched through THE SESSION THE
// VIEWER TAB LIVES IN — its cookie jar rides along (useSessionCookies),
// with the tab's own User-Agent and the document URL as Referer. The old
// sessionless fetch is exactly why "The document could not be downloaded."
// appeared on ordinary sites: any PDF URL behind a sign-in, a bot check or
// hotlink protection answered 401/403 or a login page to an anonymous,
// Electron-branded request that carried no cookies at all. Now the request
// looks and authenticates like the tab's own navigation. The body is also
// sniffed for the %PDF magic before it reaches PDF.js, so a site that
// answers with an HTML sign-in page produces an honest message instead of
// a parse failure.
ipcMain.handle('pdf:fetchSource', async (e, payload) => {
  const url = String((payload && payload.url) || '');
  if (/^file:/i.test(url)) {
    try {
      const p = fileURLToPath(url);
      if (!p) return { ok: false, error: 'Bad file URL' };
      const buf = await fs.promises.readFile(p);
      return { ok: true, url, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    } catch (err) {
      return { ok: false, error: err && err.code === 'ENOENT' ? 'The file no longer exists on disk.' : 'The file could not be read.' };
    }
  }
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Unsupported URL' };
  try {
    const ses = (e && e.sender && e.sender.session) || session.defaultSession;
    const ua = (e && e.sender && typeof e.sender.getUserAgent === 'function') ? e.sender.getUserAgent() : undefined;
    const res = await net.fetch(url, {
      session: ses,
      useSessionCookies: true,
      redirect: 'follow',
      headers: Object.assign({
        // The document URL as its own Referer satisfies same-site hotlink
        // checks; Accept mirrors what a navigation sends so content
        // negotiation answers with the PDF, not a viewer shell page.
        Referer: url,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }, ua ? { 'User-Agent': ua } : {})
    });
    if (!res.ok && res.status !== 0) {
      if (res.status === 401 || res.status === 403) return { ok: false, error: 'The site refused the download (HTTP ' + res.status + ') — a sign-in may be required.' };
      return { ok: false, error: 'HTTP ' + res.status };
    }
    const buf = await res.arrayBuffer();
    if (!pdfMagicBytes(buf)) return { ok: false, error: 'The site answered with a web page instead of the document — it may require a sign-in.' };
    return { ok: true, url, bytes: buf };
  } catch (err) {
    return { ok: false, error: 'The document could not be downloaded.' };
  }
});

// Is this an actual PDF byte stream? The header magic may sit a little way
// into the stream (some servers prepend junk), so scan the first kilobyte.
function pdfMagicBytes(buf) {
  try {
    const head = new Uint8Array(buf instanceof ArrayBuffer ? buf.slice(0, 1024) : buf.buffer.slice(buf.byteOffset, buf.byteOffset + Math.min(1024, buf.byteLength)));
    for (let i = 0; i + 3 < head.length; i++) {
      if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46) return true; // "%PDF"
      // Refuse non-document bodies fast: an HTML answer never starts with
      // anything PDFish, and a full 1 KB scan of HTML is wasted time.
      if (i === 0 && (head[0] === 0x3c)) return false; // "<" — an HTML page
    }
  } catch (err) { /* inspect failed — let PDF.js report it */ }
  return false;
}

// The viewer's Download button: hands the DOCUMENT's URL to the tab's own
// downloadURL — which is the will-download path, so the file goes through
// the exact same queue / Turbo / verification machinery as any other
// download. Nothing here bypasses or re-routes the engine.
ipcMain.handle('pdf:download', (e, payload) => {
  const url = String((payload && payload.url) || '');
  if (!/^https?:\/\//i.test(url) && !/^file:/i.test(url)) return { ok: false };
  const st = stateFromSender(e.sender);
  const tab = st && st.activeId ? st.tabs.get(st.activeId) : null;
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false };
  try { tab.view.webContents.downloadURL(url); } catch (err) { return { ok: false }; }
  return { ok: true };
});

// The reader's annotation store (the pen set, 1.6.0): strokes persist per
// document in pdf-annotations.json, keyed by the document's own URL. The
// page sends its whole (small) per-document map on a debounced cadence; the
// handler shape-checks the payload before it is allowed anywhere near disk.
let pdfAnnotations = loadJSON('pdf-annotations.json', {});
if (!pdfAnnotations || typeof pdfAnnotations !== 'object' || Array.isArray(pdfAnnotations)) pdfAnnotations = {};
function saneAnnPages(pages) {
  if (!pages || typeof pages !== 'object' || Array.isArray(pages)) return null;
  const out = {};
  let count = 0;
  for (const k of Object.keys(pages)) {
    if (!/^\d{1,4}$/.test(k) || !Array.isArray(pages[k])) return null;
    const strokes = [];
    for (const s of pages[k]) {
      if (!s || typeof s !== 'object' || (s.t !== 'pen' && s.t !== 'hl')) return null;
      if (typeof s.c !== 'string' || s.c.length > 24 || !Array.isArray(s.pts) || s.pts.length < 2 || s.pts.length > 5000) return null;
      const pts = [];
      for (const p of s.pts) {
        if (!Array.isArray(p) || p.length !== 2 || !isFinite(p[0]) || !isFinite(p[1])) return null;
        pts.push([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
        count++;
      }
      strokes.push({ t: s.t, c: s.c, w: isFinite(s.w) ? Math.max(0.5, Math.min(60, Number(s.w))) : 4, pts });
      if (count > 20000) return null;
    }
    out[k] = strokes;
  }
  return out;
}
ipcMain.handle('pdf:annLoad', (e, payload) => {
  const key = String((payload && payload.key) || '').slice(0, 2000);
  if (!key) return { ok: true, pages: null };
  return { ok: true, pages: pdfAnnotations[key] || null };
});
ipcMain.handle('pdf:annSave', (e, payload) => {
  const key = String((payload && payload.key) || '').slice(0, 2000);
  if (!key) return { ok: false };
  const pages = saneAnnPages(payload && payload.pages);
  if (!pages) return { ok: false };
  // Keys with no strokes left (every page undone/cleared) drop out entirely.
  const has = Object.keys(pages).some((k) => pages[k].length);
  if (has) pdfAnnotations[key] = pages;
  else delete pdfAnnotations[key];
  saveJSONDebounced('pdf-annotations.json', () => pdfAnnotations);
  return { ok: true };
});

// The reader's byte route (daybreak://pdfsrc?src=…). Frame-hosted reader
// pages have NO preload bridge — Electron runs preload scripts in main
// frames only — so a reader page living inside a swapped <iframe> cannot
// call pdf:fetchSource. This protocol route is its byte source instead:
// same transports as the IPC handler (the filesystem for file://, net.fetch
// with the SESSION's cookie jar and navigation-shaped headers for the web —
// the handler below is registered once per session and closure-captures it),
// and the same honest error messages for the error cover.
//
// The gate: Electron's fetch strips the Origin header for requests to a
// custom scheme entirely (a web page's fetch and the reader page's fetch
// BOTH arrive with no Origin and no Sec-Fetch headers, so origin checking
// alone cannot tell them apart — measured, not assumed). What CAN tell them
// apart is what the route is ALLOWED to serve: only documents a Daybreak
// reader surface just opened (a take-over, a frame swap, a reader tab commit
// — every path records the document below). A site cannot open a reader
// surface for an arbitrary file:// (that requires an actual application/pdf
// response at that URL in this session), so probing /etc/passwd through this
// route always lands on the deny below, while the document the reader was
// just given keeps loading — including the reader's own Reload button, whose
// re-fetch lands inside the TTL.
const PDF_SRC_TTL = 10 * 60 * 1000;
const pdfSrcAllowances = new Map();
function pdfSrcAllow(url) {
  const u = String(url || '');
  if (!u) return;
  if (pdfSrcAllowances.size > 48) {
    const now = Date.now();
    for (const [k, t] of pdfSrcAllowances) { if (now - t > PDF_SRC_TTL) pdfSrcAllowances.delete(k); }
  }
  pdfSrcAllowances.set(u, Date.now());
}
function pdfSrcAllowanceValid(url) {
  const t = pdfSrcAllowances.get(String(url || ''));
  return typeof t === 'number' && (Date.now() - t) < PDF_SRC_TTL;
}
// Defense in depth on top of the allowance gate: an explicit Origin header
// must name one of our own pages. (An ABSENT Origin is the normal shape for
// a fetch to a custom scheme — allowed through to the gate above.)
function pdfSourceOriginAllowed(origin) {
  const o = String(origin || '');
  return o === '' || /^daybreak:\/\//i.test(o);
}
async function servePdfSource(request, ses) {
  let origin = '';
  try {
    const h = request.headers || {};
    for (const k of Object.keys(h)) {
      if (k.toLowerCase() === 'origin') { origin = String(h[k] || ''); break; }
    }
  } catch (err) { origin = ''; }
  if (!pdfSourceOriginAllowed(origin)) return new Response('Forbidden', { status: 403 });
  const cors = { 'access-control-allow-origin': origin };
  const denied = (msg) => new Response(JSON.stringify({ error: msg }), {
    status: 502, headers: Object.assign({ 'content-type': 'application/json' }, cors)
  });
  let src = '';
  try { src = new URL(request.url).searchParams.get('src') || ''; } catch (err) { src = ''; }
  // The allowance gate decides BEFORE anything is read from disk or network:
  // only a document a reader surface just opened may flow through here.
  if (!pdfSrcAllowanceValid(src)) return denied('This document was not opened in a Daybreak reader.');
  if (/^file:/i.test(src)) {
    try {
      const p = fileURLToPath(src);
      if (!p) return denied('Bad file URL');
      const buf = await fs.promises.readFile(p);
      return new Response(buf, { headers: Object.assign({ 'content-type': 'application/pdf' }, cors) });
    } catch (err) {
      return denied(err && err.code === 'ENOENT' ? 'The file no longer exists on disk.' : 'The file could not be read.');
    }
  }
  if (!/^https?:\/\//i.test(src)) return denied('Unsupported URL');
  try {
    const res = await net.fetch(src, {
      session: ses || session.defaultSession,
      useSessionCookies: true,
      redirect: 'follow',
      headers: {
        // The document URL as its own Referer satisfies same-site hotlink
        // checks; Accept mirrors what a navigation sends so content
        // negotiation answers with the PDF, not a viewer shell page.
        Referer: src,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok && res.status !== 0) {
      if (res.status === 401 || res.status === 403) return denied('The site refused the download (HTTP ' + res.status + ') — a sign-in may be required.');
      return denied('HTTP ' + res.status);
    }
    const buf = await res.arrayBuffer();
    if (!pdfMagicBytes(buf)) return denied('The site answered with a web page instead of the document — it may require a sign-in.');
    return new Response(buf, { headers: Object.assign({ 'content-type': 'application/pdf' }, cors) });
  } catch (err) {
    return denied('The document could not be downloaded.');
  }
}

// ---------------- per-site no-picture mode ----------------

// One origin (www stripped, the same key shape as the permission rules and
// the site themes) can have its PICTURES turned off: image requests made by
// a page on that site are canceled at the network layer — the site's text
// and layout stay, the photos, thumbnails and banner graphics never load.
// The choice lives in site-images.json; the request hook above only pays
// attention while at least one site has the mode on.
let siteImageBlocks = (() => {
  const raw = loadJSON('site-images.json', null);
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (v === true && permOriginKey(k)) out[permOriginKey(k)] = true;
    }
  }
  return out;
})();

// Fast decision set: the hosts (www stripped, lowercase) of every origin
// with the mode on, suffix-matched per request — exactly how the ad-block
// lists match. Rebuilt whenever the map changes.
let imageBlockHostSet = new Set();
function rebuildImageBlockHostSet() {
  const hosts = new Set();
  for (const key of Object.keys(siteImageBlocks)) {
    try { hosts.add(new URL(key).hostname.toLowerCase()); } catch (err) { /* never matches */ }
  }
  imageBlockHostSet = hosts;
}
rebuildImageBlockHostSet();

function saveSiteImageBlocks() {
  saveJSON('site-images.json', siteImageBlocks);
  rebuildImageBlockHostSet();
  // The filter may need to attach (first site goes picture-less) or detach
  // (the last one returns to default) — re-evaluate both conditions.
  setAdBlockerActive();
  // The Settings page's Site settings section and the URL-bar popup ride
  // the settings broadcast, like every other store.
  broadcastStore('settings');
}

// The renderer-side half of the no-picture mode, injected into pages on
// image-blocked sites through the tab's DevTools protocol client (the same
// client the per-site website theme uses — see applyTabPolicies). The
// request hook above cancels uncached image FETCHES, but it can never see
// the loads Chromium serves from its own in-memory cache on a reload or a
// back/forward restore — those images appeared to ignore the mode, which
// is exactly the "no picture mode does not work" report. This script is
// registered with Page.addScriptToEvaluateOnNewDocument, so it runs at
// document start on EVERY document of the site (memory-cache loads
// included) and installs a style that hides every image element before
// first paint, plus an attribute walk that strips inline background-image
// styling the same way (backgrounds are images too, and a cached one would
// otherwise still paint). The style is live CSS, so images added later by
// the page are hidden as they appear; a static id guard keeps a re-run
// (every navigation) from stacking duplicate observers.
const IMG_BLOCK_SCRIPT = `
(function () {
  var CSS = 'img, picture, source, input[type="image"], video[poster] { visibility: hidden !important; }';
  function apply(doc) {
    if (!doc) return;
    if (doc.getElementById('__daybreakNoImages')) return;
    var st = doc.createElement('style');
    st.id = '__daybreakNoImages';
    st.textContent = CSS;
    (doc.head || doc.documentElement || doc).appendChild(st);
    var strip = function (el) {
      if (!el || !el.style) return;
      if (el.style.backgroundImage && el.style.backgroundImage !== 'none') el.style.backgroundImage = 'none';
    };
    try {
      var all = doc.querySelectorAll('[style]');
      for (var i = 0; i < all.length; i++) strip(all[i]);
      new MutationObserver(function (muts) {
        for (var m = 0; m < muts.length; m++) {
          var mu = muts[m];
          if (mu.type === 'attributes') strip(mu.target);
          else if (mu.addedNodes) {
            for (var n = 0; n < mu.addedNodes.length; n++) {
              var node = mu.addedNodes[n];
              if (node.nodeType !== 1) continue;
              strip(node);
              if (node.querySelectorAll) {
                var inner = node.querySelectorAll('[style]');
                for (var k = 0; k < inner.length; k++) strip(inner[k]);
              }
            }
          }
        }
      }).observe(doc.documentElement, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true });
    } catch (err) { /* never break the page over the mode */ }
  }
  apply(document);
  document.addEventListener('DOMContentLoaded', function () { apply(document); });
})();
`;

ipcMain.handle('site:setImages', (_e, payload) => {
  const originKey = payload ? permOriginKey(payload.origin) : '';
  if (!originKey) return { ok: false };
  const mode = payload.mode;
  if (mode === 'block') siteImageBlocks[originKey] = true;
  else if (mode === 'default') delete siteImageBlocks[originKey];
  else return { ok: false };
  saveSiteImageBlocks();
  // Apply live to every open tab currently sitting on that origin, in
  // every window — the change must be visible without waiting for the
  // next navigation. applyTabPolicies registers the renderer-side script
  // (runImmediately covers the already-loaded document as well), and the
  // network hook picks the new host set up from the rebuilt Set on its
  // very next request.
  for (const st of windows) {
    for (const [, tab] of st.tabs) {
      let u = '';
      try { u = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents.getURL() : (tab.url || ''); } catch (err) { u = tab.url || ''; }
      if (permOriginKey(u) === originKey) applyTabPolicies(tab);
    }
  }
  return { ok: true, imageMode: mode };
});

// A hostname blocklist only ever catches ads served from a separately
// blockable domain — it cannot do anything about ad containers rendered
// from the page's own first-party markup (a common pattern for native/
// in-feed ads). This is a conservative, well-known set of ad-specific
// selectors — narrow enough that it shouldn't hide unrelated content —
// injected as CSS rather than removed from the DOM, so it can't break a
// page's own script logic that expects the element to still exist.
const AD_COSMETIC_CSS = `
  .adsbygoogle, ins.adsbygoogle,
  div[id^="google_ads_iframe"], iframe[id^="google_ads_iframe"],
  div[id^="div-gpt-ad"], div[id*="dfp-ad"],
  [id^="taboola-"], [class*="taboola"],
  [id^="outbrain"], .OUTBRAIN,
  [class*="ad-slot"], [class*="ad-container"], [class*="ad-banner"],
  [class^="sponsored-content"], [data-ad-slot], [data-ad-unit]
  { display: none !important; }
`;

// ---------------- tabs ----------------

// The webPreferences every tab view runs with — one source of truth for
// both the fresh-view path and the spare-pool path, so a recycled spare is
// configured exactly like a brand new view.
function tabViewWebPreferences(st) {
  return {
    preload: path.join(__dirname, 'tab-preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    // Private-window tabs get the in-memory partition; normal tabs stay
    // on the default (persistent) session. undefined = default session.
    partition: st.priv ? PRIVATE_PARTITION : undefined,
    // Page-load speed, renderer side:
    //   - v8CacheOptions 'bypassHeatCheckAndEagerCompile' makes V8
    //     compile-and-cache page script eagerly instead of relying on
    //     the usual heuristics, so a site's JavaScript is cached code on
    //     its second and every later visit instead of being re-parsed
    //     from scratch — a direct, repeat-visit load-time win.
    //   - backgroundThrottling starts ALLOWED: Chromium's own background
    //     throttling is the tab lifecycle's first tier. The policy in
    //     setTabThrottled lifts it (false) for every tab that deserves
    //     full speed — the active tab, anything loading, anything audible
    //     and any page the user typed into — so background opens still
    //     finish loading before the user clicks to them, while a settled
    //     hidden tab stops burning CPU on timers and animations.
    backgroundThrottling: true,
    v8CacheOptions: 'bypassHeatCheckAndEagerCompile'
  };
}

// ---------------- spare renderer pool (instant new tabs) ----------------
//
// A new tab used to pay Chromium's cold renderer-process start on every
// open — a few hundred milliseconds before the requested page could even
// begin to parse, very visible on internal pages whose HTML is otherwise
// served from memory. One spare WebContentsView per window is kept
// pre-created: its renderer process is already alive, so createTab hands
// the user's URL to a view that EXISTS instead of first spawning one.
// topUpSpareView refills the pool a beat after each pop, so the tab after
// this one is covered too.
//
// And the park goes further than "renderer is warm": when the homepage is
// an internal page (the default daybreak://newtab is), the spare is parked
// ON it, so the page boots, parses from the memory cache, paints and
// hydrates while it waits. createTab then detects that the view already
// shows the exact URL the new tab wants and simply claims it — the new tab
// opens with the dashboard already on screen, no navigation at all (the
// park-hit path in createTab). createTabView itself no longer stops or
// clears the view it returns: stopping would abort a parked page's
// in-flight subresources, and only the caller knows whether it will
// navigate (and needs the cleanup) or claim the park as-is.
function createTabView(st) {
  let view = null;
  while (st.spareViews && st.spareViews.length) {
    const spare = st.spareViews.pop();
    if (spare && !spare.webContents.isDestroyed()) { view = spare; break; }
  }
  if (!view) {
    view = new WebContentsView({ webPreferences: tabViewWebPreferences(st) });
  }
  // Paint-holding: a fresh view shows the theme's page background from its
  // first frame instead of Chromium's white default. The white flash before
  // a page's own background paints is the cheapest possible "this browser
  // feels slow" signal — removing it makes even a short load read as
  // instant, and it is one call per view, not per navigation.
  try { view.setBackgroundColor(pageBackgroundColor()); } catch (e) { /* cosmetic */ }
  return view;
}

// The URL a spare renderer parks on. The internal homepage (daybreak://…
// by default) makes the spare a pre-built, pre-painted copy of exactly
// what a new tab opens; any other homepage parks neutral on about:blank —
// an external site must never be fetched for a hidden view nobody asked
// for.
function spareParkUrl() {
  try {
    const home = normalizeUrl(settings.homepage || 'daybreak://newtab');
    if (home.startsWith('daybreak://')) return home;
  } catch (e) { /* unparseable homepage — park neutral */ }
  return 'about:blank';
}

// Do two URLs name the same daybreak:// page? A parked page commits with a
// trailing slash (daybreak://newtab → daybreak://newtab/), which would
// never string-equal the homepage the tab was asked to open — compare
// protocol + host + path + query with trailing slashes folded away.
function internalUrlMatches(a, b) {
  try {
    const pa = new URL(a), pb = new URL(b);
    return pa.protocol === pb.protocol &&
      pa.hostname.toLowerCase() === pb.hostname.toLowerCase() &&
      pa.pathname.replace(/\/+$/, '') === pb.pathname.replace(/\/+$/, '') &&
      pa.search === pb.search;
  } catch (e) { return a === b; }
}

// The background a tab view paints while its next page parses: the theme's
// page background, not white. (Also used for the spare pool above.)
function pageBackgroundColor() {
  const dark = settings.theme === 'dark' || (settings.theme !== 'light' && nativeTheme.shouldUseDarkColors);
  return dark ? '#202124' : '#ffffff';
}

// Keeps exactly one warm spare per window. Runs asynchronously (a beat
// after the previous view was taken) so it never competes with the load the
// user is actually waiting for.
//
// RAM guard: a spare is a whole Chromium renderer (40–80 MB resident). On a
// machine that is already close to memory pressure, "instant next tab" is
// the wrong trade — the Memory Saver pressure tier destroys spares first
// anyway, but that is after the RAM was spent. When the system reports low
// free memory the pool simply does not refill, and new tabs fall back to
// the normal cold start until RAM frees up.
function topUpSpareView(st) {
  if (!winAlive(st)) return;
  if (!st.spareViews) st.spareViews = [];
  if (st.spareViews.length) return;
  const freeMB = systemFreeMB();
  if (freeMB !== null && freeMB < 1024) return; // starved machine: no spare
  const view = new WebContentsView({ webPreferences: tabViewWebPreferences(st) });
  view.setBackgroundColor(pageBackgroundColor());
  st.spareViews.push(view);
  // Park the spare on the internal homepage when there is one: the
  // navigation is what forces Chromium to allocate the renderer process —
  // an un-navigated view would stay a husk — and a daybreak:// park ALSO
  // pre-boots the page the next new tab will show, so that open needs no
  // navigation at all (createTab's park-hit path). A non-internal homepage
  // parks neutral on about:blank (spareParkUrl never fetches a web site
  // for a hidden view). The parked page's boot IPC resolves through
  // stateFromSender's spare check and broadcastStore keeps it synced, so
  // the page it shows is current, not a stale draft.
  view.webContents.loadURL(spareParkUrl()).catch(() => { /* a spare may die mid-load */ });
}

// Wires up everything a tab's WebContentsView needs. Used both when a tab
// is first created and when Memory Saver's discard/revive cycle gives a
// tab a brand new view later — the two need to end up identically wired,
// so this is the one place that logic lives.
function attachTabListeners(st, id, tab) {
  const wc = tab.view.webContents;
  // Split-screen focus follows the page: clicking anywhere INSIDE a pane's
  // webContents (the page itself, not the strip) focuses that pane — the
  // same rule Chrome's split view uses. The strip's click path already
  // routes through setActiveTab; this covers the "I clicked into the page
  // and now the address bar should follow it" case.
  wc.on('focus', () => {
    if (!winAlive(st) || !st.split || !st.split.b) return;
    if (st.activeId === id) return;
    if (id !== st.split.a && id !== st.split.b) return;
    setActiveTab(st, id);
  });
  // The per-site ad-block policy is keyed by webContents id — a destroyed
  // tab must not leave its id behind in the map (ids are reused by
  // Chromium, so a stale entry could apply one site's policy to another
  // tab's requests).
  wc.once('destroyed', () => { adTabSite.delete(wc.id); });

  // Local PDF documents (1.6.0): a file:// main-frame navigation that ends
  // in .pdf — a link click on a page, a drag-and-drop onto the window —
  // opens the same reader the network takeover uses. will-navigate fires
  // BEFORE the load starts and is cancellable, so the built-in plugin never
  // engages for local files at all (Electron's webRequest listeners do not
  // reliably see file:// traffic, which is why this hook exists alongside
  // the onHeadersReceived swap). It never fires for loadURL from the main
  // process — which is also why the http(s) takeover's own loadURL cannot
  // recurse into here.
  wc.on('will-navigate', (e, navUrl) => {
    if (!navUrl || !/^file:/i.test(navUrl)) return;
    let p = '';
    try { p = decodeURIComponent(new URL(navUrl).pathname); } catch (err) { p = String(navUrl).split('?')[0]; }
    if (!/\.pdf$/i.test(p)) return;
    e.preventDefault();
    // The reader tab's bytes may ride the pdfsrc fallback — allow the
    // document from the moment the navigation is intercepted.
    pdfSrcAllow(navUrl);
    if (!wc.isDestroyed()) wc.loadURL('daybreak://pdf?src=' + encodeURIComponent(navUrl)).catch(() => { /* superseded */ });
  });

  // The tab spinner tracks MAIN-FRAME document loads only. Chromium fires
  // loading events for sub-frame load cycles too, so iframe-heavy pages
  // (exactly what you get with the ad blocker off) must not be able to
  // start it. did-start-navigation carries isInPlace/isMainFrame, so the
  // spinner only starts for real top-level loads; same-document
  // navigations (pushState, hash links) never spin.
  wc.on('did-start-navigation', (_e, url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace) return;
    // Loading the error page must not spin the tab — it's instant plumbing,
    // not content the user is waiting for.
    if (url && /^daybreak:\/\/error/i.test(url)) return;
    // Navigating to the URL the tab already shows is a reload. The common
    // non-user kind is page-driven ad auto-refresh (meta refresh or
    // location.reload from ad scripts), which pumped the spinner forever
    // on ad-heavy pages with the blocker off — the page visibly redraws
    // anyway, so same-URL reloads stay silent. The very first load of a
    // tab still spins (hasLoadedOnce guards that).
    if (url && tab.hasLoadedOnce && url === tab.url) return;
    if (tab.loadingTimer) clearTimeout(tab.loadingTimer);
    tab.loadingTimer = setTimeout(() => {
      tab.loadingTimer = null;
      tab.loading = true;
      // A loading tab is never throttled — background opens finish loading
      // at full speed (the lifecycle tier takes over once settled).
      applyTabThrottle(st, id, tab);
      // Hard cap (see SPINNER_MAX_MS): a hung sub-resource keeps the
      // session's loading state true indefinitely, so the spinner is
      // force-cleared instead of being left on.
      if (tab.loadingCapTimer) clearTimeout(tab.loadingCapTimer);
      tab.loadingCapTimer = setTimeout(() => {
        tab.loadingCapTimer = null;
        if (tab.loading) { tab.loading = false; pushState(st); }
      }, SPINNER_MAX_MS);
      pushState(st);
    }, 150);
  });
  wc.on('did-stop-loading', () => {
    // A sub-frame cycle ending fires this too; ignore it while any load
    // (including the main frame's) is still in flight. Whether Electron
    // delivers this once per cycle or once per webContents, this check
    // makes both behave identically: clear only when truly done.
    if (safeCall(() => wc.isLoading(), false)) return;
    tab.hasLoadedOnce = true;
    if (tab.loadingCapTimer) { clearTimeout(tab.loadingCapTimer); tab.loadingCapTimer = null; }
    if (tab.loadingTimer) {
      clearTimeout(tab.loadingTimer);
      tab.loadingTimer = null;
      // The load finished before the spinner was ever due to appear —
      // nothing was shown, so there's nothing to push to hide again.
      if (!tab.loading) return;
    }
    tab.loading = false;
    // Load finished — the loading exception in the throttle policy ends
    // here; a hidden tab now starts its 30s countdown to tier 1.
    applyTabThrottle(st, id, tab);
    pushState(st);
  });

  wc.on('did-navigate', (_e, navUrl) => {
    // The paint-hold's whole purpose was the first committed navigation of
    // the target — the moment it lands, the tab can take the screen.
    releasePaintHold(st, id);
    // The error page lives at daybreak://error?…, but the ADDRESS BAR and
    // the tab strip must keep showing the URL that failed (Chrome does the
    // same). Navigation events that carry the error page's own URL are
    // translated back to the failed one, and pendingError is re-derived
    // from the query so the page also behaves correctly when the user
    // returns to it via Back/Forward after a successful retry. Any real
    // navigation to a non-error URL clears the pending error.
    if (/^daybreak:\/\/error/i.test(navUrl)) {
      const err = parseErrorUrl(navUrl);
      if (err) tab.pendingError = err;
      tab.url = (tab.pendingError && tab.pendingError.url) || tab.url;
      tab.statsDirty = true;
      pushState(st);
      return;
    }
    tab.pendingError = null;
    // The two reader tabs keep the DOCUMENT'S address in the toolbar and the
    // tab strip, not their own plumbing URL — exactly what Chrome does:
    //   - view-source shows "view-source:" + the source page's URL;
    //   - the PDF viewer shows the PDF's own URL (the ?src= parameter),
    //     so bookmarking, history, the URL bar and the site-info bubble all
    //     talk about the document the user actually opened. Reload still
    //     works either way: the reader page itself reloads (and re-fetches
    //     its bytes), and a loadURL of the original document re-lands on the
    //     reader through the application/pdf takeover (pdfHeadersReceived).
    if (/^daybreak:\/\/view-source\/?$/i.test(navUrl)) {
      tab.url = 'view-source:' + (lastViewSource.url || '');
      tab.statsDirty = true;
      pushState(st);
      return;
    }
    // The reader tab keeps the DOCUMENT'S address for every part of this
    // handler: the toolbar, the tab strip, history, the prompts — the ?src=
    // parameter IS the document the user opened, so it (not the plumbing
    // URL) is what the rest of the handler talks about. This is also what
    // makes PDF documents land in history at all: the early return the old
    // code used skipped the recording entirely, so a PDF (web or local)
    // never appeared in the history page.
    let docUrl = navUrl;
    if (/^daybreak:\/\/pdf/i.test(navUrl)) {
      const src = pdfReaderSrcFromNav(navUrl);
      if (src) { docUrl = src; pdfSrcAllow(src); }
    }
    tab.url = docUrl;
    // A real committed navigation is a legitimate "Go back" target for any
    // LATER error page (the error-page branch above returns early, so error
    // pages themselves never become lastGoodUrl).
    tab.lastGoodUrl = docUrl;
    trackTabAdSite(wc, docUrl);
    tab.favicon = null;
    tab.statsDirty = true; // canGoBack/canGoForward change on every navigation
    // A new document invalidates every lifecycle fact about the old one:
    // the typed-into protection and the live-connection counters described
    // a page that is gone now. The scroll+form snapshot is the exception —
    // when a restore is PENDING (this navigation IS the revive/restore
    // load), clearing it here would throw the snapshot away one moment
    // before the replay runs. nav:go clears a pending restore explicitly
    // when the user steers a reviving tab somewhere else.
    tab.formDirty = false;
    tab._liveFlags = null;
    // A clean committed navigation proves the renderer is healthy again —
    // the one-shot silent crash-revive is allowed to arm for the NEXT
    // crash instead of staying spent forever.
    tab._crashReloaded = false;
    if (!tab.needsRestore) tab.pageState = null;
    // The per-site website theme rides every main-frame navigation: the
    // recorded mode for this origin is (re)asserted on the tab's own
    // protocol client before the first paint of the new document.
    applyTabPolicies(tab);
    // Private-window tabs never touch history: no entry is recorded, and
    // lastHistoryId stays null so a later title update can't backfill one.
    // Local documents ARE history in a normal window: a file:// page (an
    // HTML file, a saved copy, a local PDF opened in the reader — recorded
    // through docUrl, the document path the reader tab carries) is exactly
    // as much "a place the user visited" as a web page, and mainstream
    // browsers record file URLs too. The old https-only gate is why opening
    // local files left nothing in the history page.
    if (!st.priv && (/^https?:\/\//i.test(docUrl) || /^file:/i.test(docUrl))) {
      const entry = { id: randomUUID(), url: docUrl, title: '', timestamp: Date.now() };
      history.push(entry);
      if (history.length > HISTORY_MAX) history = history.slice(history.length - HISTORY_MAX);
      tab.lastHistoryId = entry.id;
      saveHistory();
    } else {
      tab.lastHistoryId = null;
    }
    // A pending save-password bar belongs to the site the login was
    // submitted on — navigating to a DIFFERENT site retires it, while the
    // same-site hop of a normal login POST keeps the bar up so it can
    // still be answered.
    if (st.pwPrompt && st.pwPrompt.tabId === id && hostnameOf(docUrl) !== st.pwPrompt.host) {
      st.pwPrompt = null;
      syncPwPrompt(st);
    }
    // Same contract for permission prompts: leaving the origin the request
    // was raised on denies them (same-origin hops keep waiting).
    retirePermissionPrompts(st, id, docUrl);
    pushState(st);
  });

  wc.on('did-navigate-in-page', (_e, navUrl, isMainFrame) => {
    if (!isMainFrame) return; // ads/widgets/trackers embedded as iframes fire this too — ignore those
    tab.url = navUrl;
    // An in-page navigation (SPA route change) is as committed as a full
    // one — it's an equally valid Go-back target for a later crash page.
    tab.lastGoodUrl = navUrl;
    tab.statsDirty = true;
    // SPA route hops stay within the origin, so pending prompts survive
    // this (retirePermissionPrompts keeps same-origin ones) — but a
    // formless SPA that swaps its whole document through the history API
    // still counts as "the page moved on" if the origin really changed.
    retirePermissionPrompts(st, id, navUrl);
    pushState(st);
  });

  wc.on('page-title-updated', (_e, title) => {
    // While an error page is up, the tab keeps the title the error handler
    // chose (the failed host / crash label) — the error page's own <title>
    // must not overwrite it. Chrome behaves the same.
    if (tab.pendingError) return;
    // The internal homepage carries ONE strip name everywhere: "New Tab".
    // The page's document title used to be "New Tab — Daybreak", so a cold
    // tab (title arrives via this event) showed the suffixed name while a
    // park-hit tab (which adopts the parked document) showed the plain one —
    // two names for the same page depending on HOW the tab was opened. The
    // page itself ships a plain title now; this normalizes anything a
    // cached/older document still suffixed.
    if (/^daybreak:\/\/(newtab|home)\/?$/i.test(tab.url || '')) {
      title = String(title || '').replace(/\s*[—–-]\s*Daybreak\s*$/i, '').trim() || 'New Tab';
    }
    tab.title = title;
    if (tab.lastHistoryId) {
      const entry = history.find((h) => h.id === tab.lastHistoryId);
      if (entry) { entry.title = title; saveHistory(); }
    }
    // A bookmarked page that renamed itself (a site rebrand, a retitled
    // article) updates its own bookmark — see syncBookmarkForTab — so the
    // bar, the manager page and the tiles show the site's CURRENT identity
    // instead of the one from the day it was bookmarked.
    syncBookmarkForTab(tab);
    pushState(st);
  });

  // Drives the tab-strip mute/speaker indicator. Media also changes the
  // throttle tier: an audible tab is untouchable, a just-muted one isn't.
  wc.on('media-started-playing', () => { tab.statsDirty = true; applyTabThrottle(st, id, tab); pushState(st); });
  wc.on('media-paused', () => { tab.statsDirty = true; applyTabThrottle(st, id, tab); pushState(st); });
  // The authoritative audible signal (covers muted-by-page elements too):
  // re-run the throttle policy whenever it flips.
  wc.on('audio-state-changed', () => { tab.statsDirty = true; applyTabThrottle(st, id, tab); });
  wc.on('page-favicon-updated', (_e, favicons) => {
    tab.favicon = (favicons && favicons[0]) || null;
    // Feed the favicon cache (the Passwords page rows read it) and let a
    // bookmarked page keep its stored icon current, same rule as the title.
    if (tab.favicon && /^https?:\/\//i.test(tab.url)) {
      rememberFavicon(hostnameOf(tab.url), tab.favicon);
      syncBookmarkForTab(tab);
    }
    pushState(st);
  });

  wc.on('before-input-event', (_e, input) => handleShortcut(st, input, id));
  wc.on('context-menu', (_e, params) => {
    // The Notes app draws its own in-page right-click menu (Google-Docs
    // style, with formatting, paragraph, insert and markdown actions) —
    // the native menu would fight it, so it stays out of the way there.
    const pageUrl = safeCall(() => wc.getURL(), '');
    if (/^daybreak:\/\/notes\/?$/i.test(pageUrl)) return;
    buildPageContextMenu(st, wc, params, id).popup({ window: st.win });
  });
  wc.on('found-in-page', (_e, result) => {
    if (overlayAlive(st)) st.overlay.webContents.send('find:result', { tabId: id, matches: result.matches, activeMatch: result.activeMatchOrdinal });
  });

  // The per-site policies (website theme, no-picture mode) ride the tab's
  // own DevTools protocol client (see applyTabPolicies) — and only ONE
  // protocol client can sit on a webContents at a time. When the user
  // opens DevTools, the policies' client detaches to make room (they
  // silently lapse while DevTools is open) and re-assert themselves the
  // moment DevTools closes.
  wc.on('devtools-opened', () => {
    try { if (wc.debugger.isAttached()) wc.debugger.detach(); } catch (e) { /* already gone */ }
    // If the detached client was the freeze tier's, the FROZEN state itself
    // persists in the renderer — unfreezeTab re-attaches when it resumes.
    tab._lifeDebug = false;
  });
  wc.on('devtools-closed', () => { applyTabPolicies(tab); });

  // This — not the request-blocklist above — is what actually stops popup
  // ads. window.open() is a completely separate code path from the
  // sub-resource requests webRequest sees: without a handler here,
  // Electron's default behavior lets a page spawn a real, uncontrolled
  // native window for any window.open() call, which the request blocker
  // can only ever partially clean out from the inside (hence ad images
  // disappearing while the popup itself still opened). A known ad host is
  // denied outright; anything else is opened as a normal Daybreak tab in
  // the SAME window the opener lives in, which also covers legitimate
  // cases like an OAuth login popup without leaving an ungoverned window
  // outside the tab system — and keeps a private window's popups private
  // (and a normal window's popups normal) with zero per-tab logic.
  wc.setWindowOpenHandler(({ url }) => {
    if (!settings.adBlockEnabled) { createTab(st, url); return { action: 'deny' }; }
    let hostname = '';
    try { hostname = new URL(url).hostname; } catch (e) { /* ignore */ }
    if (hostMatchesBlockList(hostname)) return { action: 'deny' };
    createTab(st, url);
    return { action: 'deny' };
  });

  // Navigation failures. Two very different things arrive here:
  //   - sub-frame/sub-resource failures (exactly what the ad blocker
  //     produces constantly, plus every site's own failed requests).
  //     Listening at all is what silences Electron's noisy default
  //     "Failed to load URL ..." warning for them; they stay invisible to
  //     the user, like in any real browser.
  //   - main-frame failures (timeout, dead DNS, refused connection, bad
  //     certificate, blocked host, ...) — those now render a Chrome-style
  //     error page IN the tab instead of a silent blank page (previously
  //     the failure existed only in the terminal).
  wc.on('did-fail-load', (_e, errorCode, errorDesc, failedUrl, isMainFrame) => {
    if (!isMainFrame) return;
    // ERR_ABORTED (-3) is not a user-facing failure: it fires for every
    // intentional interruption — navigating away mid-load, a download
    // starting, loadURL replacing a slow load. Error-paging it would flash
    // garbage over perfectly healthy navigation.
    if (errorCode === -3) return;
    const target = failedUrl || tab.url || '';
    // Never error-page our own internal pages: if daybreak:// itself ever
    // failed, loading another daybreak:// page on top could loop forever.
    if (/^daybreak:/i.test(target)) return;
    // backTo = the last page that actually committed before this failure.
    // Chromium keeps the FAILED navigation in the back/forward list, so the
    // error page must never trust history.back() to reach it — see
    // goBackInTab below for the full story.
    showTabError(st, id, tab, { url: target, code: errorCode, type: 'net', backTo: tab.lastGoodUrl || null });
  });

  // A crashed renderer (Chrome's "Aw, Snap!") gets the same treatment: the
  // WebContents survives, so loading the error page into it relaunches the
  // renderer and gives the user a working Reload button.
  wc.on('render-process-gone', (_e, details) => {
    if (!details || details.reason === 'clean-exit') return;
    // A frozen tab whose renderer was killed by the system (the OOM killer
    // beat the discard tier to it) must not come back marked frozen — the
    // next view starts fresh.
    tab.frozen = false;
    tab._lifeDebug = false;
    // A tab that was JUST parked or is mid freeze-recovery relaunches
    // silently: it had a live frame moments ago, so "Aw, Snap!" would be
    // pure noise — reload the real URL from cache, replay the snapshot,
    // exactly the road a discarded tab takes. Only a SECOND crash in a
    // row falls through to the error page, so a genuinely poisoned page
    // is still surfaced.
    const recent = Date.now() - (tab._lifeResumeAt || 0) < 15000;
    if ((recent || st.activeId === id) && !tab._crashReloaded && tab.view && !tab.view.webContents.isDestroyed()) {
      tab._crashReloaded = true;
      if (tab.pageState) tab.needsRestore = true;
      try {
        tab.view.webContents.reload();
        tab.view.webContents.once('did-finish-load', () => restorePageState(st, id));
      } catch (e) { /* gone for good — nothing left to load into */ }
      pushState(st);
      return;
    }
    // A crash page's Go back is only meaningful if the user came from a
    // DIFFERENT page — going "back" to the page that just crashed would be
    // indistinguishable from Reload, so that case gets no button.
    const backTo = tab.lastGoodUrl && tab.lastGoodUrl !== tab.url ? tab.lastGoodUrl : null;
    showTabError(st, id, tab, { url: tab.url || '', code: null, type: 'crash', reason: (details && details.reason) || '', backTo });
  });

  wc.on('dom-ready', () => { onTabDomReady(st, id, tab); });
}

// The work every tab's dom-ready must do — the live-connection tracker,
// cosmetic ad hiding, auto-fill. Lived inline in the dom-ready listener
// until the park-hit reopen path needed to replay it: a spare parked on an
// internal page fires its dom-ready while still OUTSIDE st.tabs, so no
// listener received it — when that view becomes a tab, this runs once
// directly, exactly as the event would have.
function onTabDomReady(st, id, tab) {
  const tabWc = tab.view && tab.view.webContents;
  if (!tabWc || tabWc.isDestroyed()) return;
  // The lifecycle's live-connection tracker rides every document: wraps
  // WebSocket/EventSource/RTCPeerConnection/getUserMedia so the freeze
  // tier can tell a chat page from a static one.
  tabWc.executeJavaScript(LIFE_TRACKER_SCRIPT, true).catch(() => {});
  // Cosmetic hiding follows the same per-site policy as the network
  // blocklist: a site the user allowed ads on keeps its own markup.
  if (settings.adBlockEnabled) {
    let topSite = '';
    try { topSite = adSiteKey(new URL(tab.url).hostname); } catch (e) { /* non-web URL */ }
    if (!topSite || !adAllowSiteSet.has(topSite)) tabWc.insertCSS(AD_COSMETIC_CSS).catch(() => {});
  }
  // Auto-fill runs from the same moment: the page is parsed, login forms
  // baked into the HTML exist already, and the retries inside
  // autoFillForTab cover the script-built ones.
  autoFillForTab(st, id, 0);
}

// ---------------- error pages ----------------

// Renders a Chrome-style error page INTO the failed tab: keeps the failed
// URL as the tab's visible URL (address bar + tab strip, like Chrome — the
// page itself lives at daybreak://error?…), remembers enough state for
// Reload to retry the real URL, and pushes state so the overlay catches up.
function showTabError(st, id, tab, info) {
  if (!tab.view || tab.view.webContents.isDestroyed()) return;
  tab.pendingError = info;
  if (info.url) tab.url = info.url;
  if (info.type === 'crash') {
    tab.title = 'Aw, Snap!';
  } else {
    let host = info.url || '';
    try { host = new URL(info.url).hostname.replace(/^www\./, '') || info.url; } catch (e) { /* keep raw */ }
    tab.title = host || 'Error';
  }
  tab.favicon = null;
  tab.statsDirty = true;
  const q = new URLSearchParams();
  q.set('url', info.url || '');
  if (info.code != null && !isNaN(Number(info.code))) q.set('code', String(info.code));
  q.set('type', info.type || 'net');
  if (info.reason) q.set('reason', String(info.reason));
  // The Go-back target rides along in the query; the page renders its back
  // button from it (and Back-to-safety pages fall back to New Tab when it's
  // empty). Never offer going "back" to the URL that just failed.
  if (info.backTo && info.backTo !== info.url) q.set('back', info.backTo);
  // loadURL's promise rejects with ERR_ABORTED when the load is replaced
  // (e.g. the user navigating away immediately) — never let that surface.
  tab.view.webContents.loadURL('daybreak://error?' + q.toString()).catch(() => {});
  pushState(st);
}

// Back/Forward can land on the error page's own history entry after a
// successful retry — rebuild pendingError from the error URL's query so the
// page behaves exactly like a fresh error (Retry works, the address bar
// shows the failed URL).
function parseErrorUrl(errorUrl) {
  try {
    const u = new URL(errorUrl);
    if (u.hostname.toLowerCase() !== 'error') return null;
    const target = u.searchParams.get('url');
    if (!target) return null;
    const code = u.searchParams.get('code');
    return {
      url: target,
      code: code === null || code === '' || isNaN(Number(code)) ? null : Number(code),
      type: u.searchParams.get('type') || 'net',
      reason: u.searchParams.get('reason') || '',
      // Survives Back/Forward revisits too, so the toolbar's Back keeps
      // behaving like the error page's own Go back button.
      backTo: u.searchParams.get('back') || ''
    };
  } catch (e) {
    return null;
  }
}

// Back on a tab that is showing an error page must not use the native
// history traversal: Chromium keeps FAILED navigations in the back/forward
// list, and every failure also stacked another daybreak://error entry on
// top. A native goBack() therefore re-ran the dead navigation (which failed
// again and redrew the same error page) or landed on the identical error
// page behind it — the user experiences either as a dead Back button.
// While an error page is up, Back goes to the last URL that actually
// COMMITTED (pendingError.backTo); with nothing committed behind the
// failure, Back does nothing (and the UI that offers it shows disabled).
// Shared by the toolbar button, Alt+Left and the page context menu so all
// three entry points behave identically.
function goBackInTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  if (tab.pendingError) {
    if (tab.pendingError.backTo) tab.view.webContents.loadURL(tab.pendingError.backTo).catch(() => {});
    return;
  }
  const wc = tab.view.webContents;
  if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
}

// Reload on a tab that is showing an error page must retry the URL that
// failed — reloading daybreak://error would just redraw the same page.
// Used by Ctrl+R, the toolbar's nav:reload IPC and the page context menu
// alike, so all three entry points behave identically.
function reloadTab(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  if (tab.pendingError && tab.pendingError.url) {
    wc.loadURL(tab.pendingError.url).catch(() => {});
    return;
  }
  wc.reload();
}

// Drops a tab's paint-hold: the target document is ready (or the safety
// timer fired), so the tab's view joins layout normally and the tab that
// kept the screen warm steps out. The layout key must be bumped manually —
// the window, size and active id have not changed, so the memoized layout()
// would otherwise skip the pass that swaps the two views.
function releasePaintHold(st, id) {
  const tab = st && st.tabs ? st.tabs.get(id) : null;
  if (!tab || !tab.paintHold) return;
  tab.paintHold = false;
  tab._paintHoldCover = null;
  if (tab._paintHoldTimer) { clearTimeout(tab._paintHoldTimer); tab._paintHoldTimer = null; }
  st.lastLayoutKey = null;
  layout(st);
}

function createTab(st, url, opts) {
  if (!winAlive(st)) return null;
  const id = randomUUID();
  const view = createTabView(st);
  // The pool is one view smaller now (this tab took the spare, or the pool
  // was empty and a cold view was built) — schedule the refill so the NEXT
  // new tab opens from a warm renderer again. The delay keeps the spare's
  // process spawn off the critical path of the load happening right now.
  setTimeout(() => topUpSpareView(st), 250);

  const initialUrl = url || settings.homepage;
  const tab = {
    view,
    title: 'New Tab',
    url: initialUrl,
    loading: false,
    pinned: !!(opts && opts.pinned),
    // Tab group membership is opt-in (right-click → Add to group); new tabs
    // always start ungrouped, even when their opener is grouped.
    group: null,
    lastHistoryId: null,
    // Last URL that actually COMMITTED in this tab (error pages and failed
    // navigations never set it). Error pages use it as their "Go back"
    // target — see goBackInTab / showTabError.
    lastGoodUrl: null,
    lastActiveAt: Date.now(),
    // Tiered lifecycle state (see the tiered tab lifecycle section):
    formDirty: false,       // the user typed into this page — untouchable until the next navigation
    frozen: false,          // tier 2: JS paused, DOM/heap kept in RAM
    pageState: null,        // last scroll+form snapshot (captured on visibilitychange / pre-discard)
    needsRestore: false,    // the view was rebuilt — play the snapshot back after the reload
    everVisible: false,     // the tab has actually been on screen at least once
    _throttled: false,      // tier 1 currently applied
    _liveFlags: null,       // ws/rtc counters from the page (null = not measured yet)
    _lifeDebug: false       // this tab's protocol client is held by the freeze tier
  };
  st.tabs.set(id, tab);

  // Insert at the bottom of the z-order: the overlay (added once, in
  // createBrowserWindow) must always stay visually on top so its menus can
  // paint over the tab area instead of being covered by it.
  st.win.contentView.addChildView(view, 0);

  attachTabListeners(st, id, tab);
  const normUrl = normalizeUrl(initialUrl);
  // A local PDF document opens in Daybreak's own reader (see pdfTabUrlFor):
  // createTab is where every "open in a new tab" path lands — the downloads
  // page's open actions, bookmark and history rows, window.open, duplicate
  // tab — so this one mapping covers them all.
  const target = pdfTabUrlFor(normUrl) || normUrl;
  // Park-hit instant open: a spare parked on the internal homepage already
  // committed the EXACT page this tab wants — parsed from the memory cache,
  // painted, hydrated, and kept current by the store broadcasts (its boot
  // IPC resolved to this window through stateFromSender's spare check).
  // Re-navigating would re-pay a parse the renderer already holds, so the
  // parked document simply BECOMES the tab. Anything off about the match —
  // still loading, a crashed renderer, a different URL — falls through to
  // the normal navigate path below.
  const parkHit = target.startsWith('daybreak://') &&
    !view.webContents.isLoading() &&
    !view.webContents.isCrashed() &&
    internalUrlMatches(view.webContents.getURL(), target);
  if (parkHit) {
    // Replay the dom-ready work: the parked page's own dom-ready fired
    // before this view had listeners (it was not a tab yet), so the
    // tracker / cosmetic CSS / auto-fill never ran — run them now.
    onTabDomReady(st, id, tab);
    // The parked document committed (and renamed itself) BEFORE this view
    // had listeners, so its page-title-updated / page-favicon-updated
    // events are long gone. Adopt the title and favicon the document
    // already carries — without this, a park-hit tab kept the placeholder
    // "New Tab" while a cold tab showed the page's real name: the "the
    // title is sometimes New Tab and sometimes New Tab - Daybreak" report.
    const parkedTitle = safeCall(() => view.webContents.getTitle(), '');
    if (parkedTitle) tab.title = parkedTitle;
    const parkedFavicon = safeCall(() => view.webContents.getFavicon()[0], null);
    if (parkedFavicon) tab.favicon = parkedFavicon;
    pushState(st);
  } else {
    // The park page is not what this tab wants (or the view is cold):
    // abort any half-finished park load and wipe its history entry, so the
    // user's first Back never lands on a hidden park page. On a cold view
    // both calls are safe no-ops.
    try { view.webContents.stop(); } catch (e) { /* nothing loading */ }
    try { view.webContents.navigationHistory.clear(); } catch (e) { /* fresh enough */ }
    // Paint-hold: a warm spare sits parked on the internal homepage — its
    // document is already parsed and painted, and the moment it becomes the
    // visible tab it shows THAT page for the few frames the real target
    // needs to load. Opening the Apps page (or any other internal page) from
    // the homepage therefore flashed the homepage first and the target a
    // beat later. While `paintHold` is up the view stays out of layout and
    // the tab that was in front stays on screen; the hold releases on the
    // target's first committed navigation (plus a safety timer), and the
    // swap then lands on the target itself.
    tab.paintHold = true;
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    tab._paintHoldCover = st.activeId; // the tab that keeps the screen warm meanwhile
    view.webContents.loadURL(target)
      .then(() => restorePageState(st, id))
      .catch(() => { /* error page or aborted load — nothing to restore into */ });
    // Safety net: whatever happens (an aborted load, an error page the
    // listeners never see commit, a wedged renderer) the hold can never
    // outlive a few seconds — a tab stuck invisible would read as a dead
    // click, which is strictly worse than the old brief flash.
    tab._paintHoldTimer = setTimeout(() => releasePaintHold(st, id), 4000);
  }

  if (opts && opts.background) {
    // Background open (middle-click / Ctrl+click on a bookmark chip): the
    // tab joins the strip, but the page the user was reading stays exactly
    // where it is. Its view must be parked at zero bounds explicitly —
    // layout() no-ops here because the layout key (which includes
    // activeId) hasn't changed, and an unset view could otherwise paint
    // over the active tab.
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    pushState(st);
  } else {
    setActiveTab(st, id);
  }
  return id;
}

// ---------------- tiered tab lifecycle (Memory Saver) ----------------
//
// Three escalating tiers, all gated by settings.memorySaverEnabled:
//   1. THROTTLE  (after 30s hidden) — Chromium's own background throttling
//      is (re)allowed on the tab: timers collapse to a budgeted wake rate
//      and the never-painted animation pipeline stops. This tier replaces
//      the old all-or-nothing --disable-background-timer-throttling switch,
//      which left idle background tabs burning CPU forever.
//   2. FREEZE    (after settings.freezeDelayMin minutes hidden, no live
//      media/websocket) — the page's JavaScript is paused through the
//      DevTools protocol (Page.setWebLifecycleState 'frozen'); the DOM,
//      the typed values and the whole heap stay in RAM, so returning to
//      the tab resumes it instantly — no reload, nothing lost. Since
//      1.6.0 this is a HARD rule: the wake ladder never falls through to
//      a reload, however long the tab sat frozen (see the freeze-
//      reliability net below).
//   3. DISCARD   (only under pressure) — the old Memory Saver behavior:
//      the renderer is killed and the tab reloads on revisit. Fires only
//      when system free RAM drops under settings.discardRamMB or when the
//      frozen-tab count exceeds settings.frozenTabCap — never just because
//      a tab sat in the background. Both thresholds SHIP AT 0 (both tiers
//      disabled) since 1.5.0: Memory Saver must never force a reload, so
//      by default nothing is ever discarded and a long-parked tab comes
//      back exactly where the user left it.
// Protected in EVERY tier (never throttled, frozen or discarded): the
// active tab, pinned tabs, anything currently audible, a page using
// WebRTC, a page the user typed into (form-dirty), a tab still loading,
// a tab showing DevTools, and every host in settings.neverDiscardSites.
//
// Scroll + form snapshots are captured on VISIBILITYCHANGE — the moment
// Chromium itself recommends for persisting page state — not on
// beforeunload, which pages can block or skip and which never runs when a
// renderer is killed outright. The snapshot is what a discarded tab gets
// back (scroll position + field values) after its forced reload.

// Injected into the page's MAIN world: counts connections that make a tab
// "too alive to freeze". WebSockets / EventSources / RTCPeerConnections
// and getUserMedia/getDisplayMedia calls are wrapped so a chat client or
// a call page reports itself. Runs at dom-ready (and on demand before the
// freeze decision, for pages that wired their sockets during parse).
const LIFE_TRACKER_SCRIPT = `(function () {
  try {
    var live = window.__dbLive = window.__dbLive || { ws: 0, rtc: 0 };
    if (window.__dbLiveWired) return;
    window.__dbLiveWired = true;
    function wrap(Ctor, key) {
      if (typeof Ctor !== 'function') return Ctor;
      var Native = function () {
        try { live[key]++; } catch (e) {}
        return Reflect.construct(Ctor, arguments, Native);
      };
      Object.setPrototypeOf(Native, Ctor);
      Native.prototype = Ctor.prototype;
      return Native;
    }
    try { window.WebSocket = wrap(window.WebSocket, 'ws'); } catch (e) {}
    try { window.EventSource = wrap(window.EventSource, 'ws'); } catch (e) {}
    try { window.RTCPeerConnection = wrap(window.RTCPeerConnection, 'rtc'); } catch (e) {}
    try {
      var md = navigator.mediaDevices;
      if (md) {
        if (typeof md.getUserMedia === 'function') {
          var og = md.getUserMedia.bind(md);
          md.getUserMedia = function () { try { live.rtc++; } catch (e) {} return og.apply(null, arguments); };
        }
        if (typeof md.getDisplayMedia === 'function') {
          var od = md.getDisplayMedia.bind(md);
          md.getDisplayMedia = function () { try { live.rtc++; } catch (e) {} return od.apply(null, arguments); };
        }
      }
    } catch (e) {}
  } catch (e) {}
})();`;

// The state collector: scroll positions (the document plus every real
// overflow container) and non-password field values, matched by index into
// the same querySelectorAll order the restore script walks. Returns a JSON
// string so main.js can size-check it before keeping it.
const LIFE_SNAPSHOT_SCRIPT = `(function () {
  try {
    function scrollers() {
      var out = [];
      var de = document.scrollingElement || document.documentElement;
      if (de && (de.scrollTop > 0 || de.scrollLeft > 0)) out.push({ t: de.scrollTop, l: de.scrollLeft, win: true });
      var all = document.querySelectorAll('*');
      var n = Math.min(all.length, 4000);
      for (var i = 0; i < n && out.length < 12; i++) {
        var el = all[i];
        if (el === de) continue;
        if (el.scrollHeight - el.clientHeight < 60 && el.scrollWidth - el.clientWidth < 60) continue;
        var oy = '', ox = '';
        try { var cs = getComputedStyle(el); oy = cs.overflowY; ox = cs.overflowX; } catch (e) {}
        if (!/^(auto|scroll)$/.test(oy) && !/^(auto|scroll)$/.test(ox)) continue;
        if (el.scrollTop > 0 || el.scrollLeft > 0) out.push({ t: el.scrollTop, l: el.scrollLeft });
      }
      return out;
    }
    function fields() {
      var out = [];
      var els = document.querySelectorAll('input, textarea, select');
      var n = Math.min(els.length, 400);
      for (var i = 0; i < n; i++) {
        var el = els[i];
        var t = el.type;
        if (t === 'password' || t === 'file' || t === 'hidden') continue;
        var v;
        if (el.tagName === 'SELECT') { if (el.selectedIndex <= 0) continue; v = { si: el.selectedIndex }; }
        else if (t === 'checkbox' || t === 'radio') { if (!el.checked) continue; v = { c: true }; }
        else { v = el.value; if (!v) continue; }
        out.push({ i: i, v: v });
      }
      return out;
    }
    return JSON.stringify({ y: window.scrollY, x: window.scrollX, f: fields(), s: scrollers() });
  } catch (e) { return 'null'; }
})();`;

// The restore half of the collector. __PAYLOAD__ is replaced with the
// snapshot JSON (JSON is a JavaScript expression, so embedding it directly
// is safe). Password fields are skipped on BOTH sides — a snapshot never
// stores or re-types a credential.
const LIFE_RESTORE_SCRIPT_PREFIX = `(function (snap) {
  try {
    if (!snap) return;
    window.scrollTo(snap.x || 0, snap.y || 0);
    var els = document.querySelectorAll('input, textarea, select');
    (snap.f || []).forEach(function (rec) {
      var el = els[rec.i];
      if (!el) return;
      var t = el.type;
      if (t === 'password' || t === 'file' || t === 'hidden') return;
      try {
        if (el.tagName === 'SELECT') { el.selectedIndex = rec.v.si; }
        else if (t === 'checkbox' || t === 'radio') { el.checked = rec.v.c; }
        else { el.value = rec.v; }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    });
    setTimeout(function () {
      try {
        var marks = (snap.s || []).filter(function (m) { return m.win; });
        if (marks.length) {
          var de = document.scrollingElement || document.documentElement;
          if (de) { de.scrollTop = marks[0].t; de.scrollLeft = marks[0].l; }
        }
        var rest = (snap.s || []).filter(function (m) { return !m.win; });
        if (rest.length) {
          var found = [];
          var all = document.querySelectorAll('*');
          for (var i = 0; i < all.length && found.length < rest.length; i++) {
            var el = all[i];
            if (el.scrollHeight - el.clientHeight < 60 && el.scrollWidth - el.clientWidth < 60) continue;
            var oy = '', ox = '';
            try { var cs = getComputedStyle(el); oy = cs.overflowY; ox = cs.overflowX; } catch (e) {}
            if (!/^(auto|scroll)$/.test(oy) && !/^(auto|scroll)$/.test(ox)) continue;
            found.push(el);
          }
          rest.forEach(function (m, k) { var el = found[k]; if (el) { el.scrollTop = m.t; el.scrollLeft = m.l; } });
        }
      } catch (e) {}
    }, 150);
  } catch (e) {}
})(__PAYLOAD__);`;

function storePageState(tab, jsonStr) {
  if (typeof jsonStr !== 'string' || jsonStr === 'null') { tab.pageState = null; return; }
  if (jsonStr.length > PAGE_STATE_MAX_BYTES) return; // pathological page — skip, reload stays plain
  try { tab.pageState = JSON.parse(jsonStr); } catch (e) { tab.pageState = null; }
}

function hiddenFor(tab) { return Date.now() - (tab.lastActiveAt || 0); }

function freezeDelayMs() {
  const m = Number(settings.freezeDelayMin);
  return (m >= 1 && m <= 60 ? m : 3) * 60 * 1000;
}

function tabAudible(tab) {
  if (!tab.view || tab.view.webContents.isDestroyed()) return false;
  return safeCall(() => tab.view.webContents.isCurrentlyAudible(), false);
}

// Cached audibility for the hot paths. _statsCache is recomputed inside
// pushState the moment any media event sets statsDirty, so between events
// the boolean is trustworthy — and every audibility flip runs the throttle
// decision right away (media-started-playing / media-paused /
// audio-state-changed all call applyTabThrottle). The lifecycle sweep used
// to call the LIVE isCurrentlyAudible binding for EVERY tab on EVERY pass:
// a synchronous cross-process IPC per tab per 15s, pure overhead while the
// answer has not changed. The live call remains the fallback whenever the
// cache is missing or stale (statsDirty set, cache not yet refreshed).
function tabAudibleCached(tab) {
  if (tab._statsCache && tab.statsDirty === false && typeof tab._statsCache.audible === 'boolean') {
    return tab._statsCache.audible;
  }
  return tabAudible(tab);
}

// A page the user typed into is untouchable until the next real
// navigation clears the flag (tab-preload.js sends page:form-dirty on the
// first input/change event it sees).
function tabFormDirty(tab) { return tab.formDirty === true; }

function tabLive(tab) {
  return !!(tab._liveFlags && (tab._liveFlags.ws > 0 || tab._liveFlags.rtc > 0));
}

function tabWhitelisted(tab) {
  const list = String(settings.neverDiscardSites || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return false;
  let host = '';
  try { host = new URL(tab.url || '').hostname.toLowerCase(); } catch (e) { return false; }
  return list.some((pat) => host === pat || host.endsWith('.' + pat));
}

// Tier 1 policy: does this tab deserve to be background-throttled right
// now? Anything protected stays at full speed; a minimized window's active
// tab throttles too (nothing visible can consume it) unless it is playing
// audio. The result is cached on the tab so the 15s sweep only touches the
// WebContents binding when the answer actually changes.
function wantsThrottle(st, id, tab) {
  if (settings.memorySaverEnabled !== true) return false;
  if (!winAlive(st)) return false;
  if (!tab.view || tab.view.webContents.isDestroyed()) return false;
  if (tab.loading) return false;
  if (tabAudibleCached(tab)) return false;
  if (tabFormDirty(tab)) return false;
  // Pinned tabs outrank even the active-tab rule: a pinned tab is protected
  // in every tier, including when its window sits minimized.
  if (tab.pinned) return false;
  // A split pane is visible RIGHT NOW — throttling it would stutter the
  // half of the window the user is looking at.
  if (splitHas(st, id)) return false;
  if (id === st.activeId) return st.win.isMinimized();
  if (tabWhitelisted(tab)) return false;
  return hiddenFor(tab) >= THROTTLE_AFTER_MS;
}

function setTabThrottled(st, id, tab, want) {
  want = !!want;
  if (tab._throttled === want) return;
  tab._throttled = want;
  if (!tab.view || tab.view.webContents.isDestroyed()) return;
  try { tab.view.webContents.setBackgroundThrottling(want); } catch (e) { /* destroyed mid-call */ }
}

function applyTabThrottle(st, id, tab) {
  setTabThrottled(st, id, tab, wantsThrottle(st, id, tab));
}

function applyThrottleAll(st) {
  for (const [id, tab] of st.tabs) applyTabThrottle(st, id, tab);
}

// Tier 2. One DevTools protocol client per WebContents — the same rule the
// per-site theme/no-picture policies live under (applyTabPolicies). While a
// tab is frozen its policies lapse (a frozen page never repaints), and they
// re-assert themselves on unfreeze. A frozen tab survives being moved
// between windows and being discarded (the view is destroyed either way).
function freezeTab(st, id, tab) {
  if (settings.memorySaverEnabled !== true || tab.frozen) return false;
  if (!tab.view || tab.view.webContents.isDestroyed()) return false;
  if (id === st.activeId || splitHas(st, id)) return false; // never park a tab on screen (re-check after any async capture)
  const wc = tab.view.webContents;
  if (safeCall(() => wc.isDevToolsOpened(), false)) return false;
  // Baseline for the hover card's "saving ~N MB" row: the working set the
  // renderer holds the instant before it is parked.
  tab._memAtParkMB = tabWorkingSetMB(wc);
  const dbg = wc.debugger;
  try {
    if (dbg.isAttached()) dbg.detach(); // theme/no-picture client yields for the freeze
    dbg.attach('1.3');
  } catch (e) { return false; }
  tab._lifeDebug = true;
  tab.frozen = true;
  // When the park happened — the wake-up ladder scales its patience with
  // this: a tab frozen for hours may take seconds to answer after resume
  // (re-rasterization, JIT warm-up), and the ladder must WAIT for it rather
  // than giving up early and reloading a page the user expects to be
  // exactly where they left it.
  tab._frozenAt = Date.now();
  dbg.sendCommand('Page.enable').catch(() => {});
  dbg.sendCommand('Page.setWebLifecycleState', { state: 'frozen' }).catch(() => {
    // The attach raced a teardown or the renderer refused — leave the tab
    // running rather than stuck.
    tab.frozen = false;
    tab._lifeDebug = false;
    try { dbg.detach(); } catch (e) { /* already gone */ }
  });
  return true;
}

function unfreezeTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab || !tab.frozen) return;
  tab.frozen = false;
  // When this resume happened — the recovery net and the crash handler
  // only ever cover a tab that was parked VERY recently, so a genuine
  // crash days later still gets the ordinary error page.
  tab._lifeResumeAt = Date.now();
  const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
  if (!wc) { tab._lifeDebug = false; return; }
  if (tab._lifeDebug) {
    const dbg = wc.debugger;
    const resume = () => {
      dbg.sendCommand('Page.setWebLifecycleState', { state: 'active' })
        .catch(() => { try { wc.reload(); } catch (e) { /* gone */ } })
        .then(() => {
          try { dbg.detach(); } catch (e) { /* already gone */ }
          // The resume lands while the view is still 0x0/hidden (unfreeze
          // runs before layout()); force the compositor to drop whatever
          // it cached during the freeze so the first shown frame is real.
          try { wc.invalidate(); } catch (e) { /* gone */ }
          // Policies re-attach AFTER the freeze client is really gone —
          // sent earlier they would ride the freeze session and vanish
          // with its detach.
          applyTabPolicies(tab);
          armFrozenRecovery(st, id);
        });
    };
    try {
      if (!dbg.isAttached()) dbg.attach('1.3');
      resume();
    } catch (e) {
      // DevTools owns the protocol client, so the 'active' command cannot
      // be sent right now. The OLD behavior reloaded immediately from here
      // — a forced reload on every reopen of a DevTools-adjacent frozen
      // tab, exactly the "parked for a while, came back, and it reloaded"
      // report. A frozen page usually still answers once it warms up, so
      // the wake-up ladder below owns this instead: it re-tries the resume
      // patiently and only the genuinely dead page falls through to the
      // reload-with-snapshot rung.
      applyTabPolicies(tab);
      armFrozenRecovery(st, id);
    }
    tab._lifeDebug = false;
  } else {
    // No freeze client was attached (DevTools snatched it mid-freeze) —
    // the frozen STATE may still sit in the renderer, so the recovery net
    // below is what gets the page back if the state lingers.
    applyTabPolicies(tab);
    armFrozenRecovery(st, id);
  }
}

// ---- freeze-reliability net ---------------------------------------------
//
// CDP 'frozen' is normally symmetric ('active' resumes it), but a renderer
// frozen while its view sat at zero size can WEDGE: JavaScript stays parked
// and the compositor never paints again, no matter how often the tab is
// clicked — the exact "blank forever" report. No protocol call can tell a
// wedged renderer from a healthy one, so after every resume we ASK the
// page. The ladder is deliberately PATIENT — and since 1.6.0 it is
// RELOAD-FREE BY DESIGN (the standing rule: unfreezing a frozen tab must
// never reload it; the page the user was reading is still there, scroll
// position, form state and all, and MUST come back exactly as it was):
//   armFrozenRecovery — ping ~1s after the resume. Answered → healthy, done.
//   wakeRound         — one round = re-assert 'active' (a resume sent while
//                       the page was still hidden can be eaten) + invalidate
//                       + wait + ping again. Rounds escalate BEFORE anything
//                       else: four for a recently parked tab, and up to
//                       eight with wide ping windows for one that sat frozen
//                       for hours (its first seconds after resume are spent
//                       re-rasterizing a big heap, so the window widens with
//                       the park duration). The active tab — the one the
//                       user is LOOKING at — gets extra rounds on top. The
//                       1.5.0 ladder gave up after ~2-3 short rounds and
//                       fell through to a reload; a slow-waking long-frozen
//                       page routinely outlived that budget and got reloaded
//                       on every revisit — the exact behavior 1.6.0 removes.
//   finalWakeCheck    — still silent after EVERY round: no reload. One last
//                       'active' nudge + invalidate goes out; then the page
//                       is left strictly alone unless the ping comes back
//                       REJECTED (executeJavaScript refused — the renderer
//                       process itself is gone or broken, the crash class).
//                       Only that verdict rebuilds the renderer from cache
//                       with the scroll+form snapshot replayed — the same
//                       road a crashed renderer already takes automatically.
//                       A page that merely times out (still parked, process
//                       alive) is never touched again: the user may reload
//                       it by hand, but Daybreak will not.

// One more 'active' over the protocol + a compositor invalidate. Attaches
// only if no client sits on the webContents; if one does (the per-site
// policy client), it rides that session and LEAVES it attached.
function reassertActive(wc, tab) {
  if (!wc || wc.isDestroyed()) return;
  const dbg = wc.debugger;
  let owned = false;
  try {
    owned = !dbg.isAttached();
    if (owned) dbg.attach('1.3');
    dbg.sendCommand('Page.enable').catch(() => {});
    dbg.sendCommand('Page.setWebLifecycleState', { state: 'active' })
      .catch(() => {})
      .then(() => {
        try { wc.invalidate(); } catch (e) { /* gone */ }
        if (owned) { try { dbg.detach(); } catch (e) { /* already gone */ } }
      });
  } catch (e) { /* client busy — the next wake round owns it */ }
}

// Ask a tab whether its JavaScript actually runs. Resolves true (answered),
// false (renderer refused — the process is gone or broken) or 'timeout' (no
// answer — the frozen state is still parked in there, the process alive).
function pingPage(wc, ms) {
  return Promise.race([
    wc.executeJavaScript('1', true).then(() => true, () => false),
    new Promise((res) => setTimeout(() => res('timeout'), ms))
  ]);
}

// How long and how many times the ladder waits for a resume, scaled by how
// long the tab has been parked. A page frozen minutes ago answers within a
// couple of rounds; one frozen since yesterday spends its first seconds
// after resume re-rasterizing, so both the ping window and the round count
// widen with the park duration. Generous by design: every round costs a
// no-op protocol call and a timer — nothing compared to losing the page's
// live DOM to a reload.
function wakePatience(tab) {
  const parkedFor = Date.now() - (tab._frozenAt || Date.now());
  if (parkedFor > 2 * 3600000) return { ping: 10000, rounds: 8 }; // parked 2h+
  if (parkedFor > 30 * 60000) return { ping: 8000, rounds: 7 };   // parked 30+ min
  if (parkedFor > 5 * 60000) return { ping: 5000, rounds: 6 };    // parked 5+ min
  return { ping: 2500, rounds: 4 };
}

// One rung of the ladder: ping → (silent) → reassert 'active' → wait →
// ping again → (still silent) → recurse with one fewer round. roundsLeft
// hitting zero hands the tab to finalWakeCheck — which never reloads.
function wakeRound(st, id, roundsLeft, pingMs) {
  const t = st.tabs.get(id);
  if (!t || t.frozen || !t.view || t.view.webContents.isDestroyed()) return;
  if (t.loading) { setTimeout(() => wakeRound(st, id, roundsLeft, pingMs), 800); return; }
  pingPage(t.view.webContents, pingMs).then((r) => {
    if (r === true) return; // awake — instant resume worked
    const t2 = st.tabs.get(id);
    if (!t2 || !t2.view || t2.view.webContents.isDestroyed() || t2.loading || t2.frozen) return;
    reassertActive(t2.view.webContents, t2);
    setTimeout(() => {
      const t3 = st.tabs.get(id);
      if (!t3 || !t3.view || t3.view.webContents.isDestroyed() || t3.loading || t3.frozen) return;
      pingPage(t3.view.webContents, pingMs).then((r2) => {
        if (r2 === true) return; // the nudge did it
        if (roundsLeft > 1) { wakeRound(st, id, roundsLeft - 1, pingMs); return; }
        const t4 = st.tabs.get(id);
        if (t4 && t4.view && !t4.view.webContents.isDestroyed() && !t4.loading && !t4.frozen) {
          finalWakeCheck(st, id, t4);
        }
      });
    }, 400);
  });
}

function armFrozenRecovery(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;
  if (tab._recoveryTimer) clearTimeout(tab._recoveryTimer);
  tab._recoveryTimer = setTimeout(() => {
    tab._recoveryTimer = null;
    const t = st.tabs.get(id);
    if (!t || t.frozen || !t.view || t.view.webContents.isDestroyed()) return;
    // A page that is still loading will answer when it settles — retry
    // once it is done rather than judging it mid-flight.
    if (t.loading) { armFrozenRecovery(st, id); return; }
    const { ping, rounds } = wakePatience(t);
    // The tab on screen gets two extra rounds: a stuck-looking page the
    // user is actively reading is the worst outcome of the whole ladder,
    // so it buys the most patience before the final check.
    const totalRounds = id === st.activeId ? rounds + 2 : rounds;
    wakeRound(st, id, totalRounds, ping);
  }, 1000);
}

// The end of the ladder — and, since 1.6.0, NOT a reload. One last 'active'
// nudge + compositor invalidate, then a single wide ping to sort the two
// failure classes apart:
//   REJECTED (false) — the renderer process refused the evaluation: it is
//                      gone or broken, the crash class. rebuildFrozenView
//                      gives it the same treatment a crashed renderer
//                      already gets: a fresh view that loads from cache
//                      with the scroll+form snapshot replayed.
//   TIMEOUT          — the process is alive, JavaScript just never unparked.
//                      Nothing destructive may run: the page is left exactly
//                      as it is (the user can reload it by hand). Daybreak
//                      never reloads a frozen tab to unfreeze it.
function finalWakeCheck(st, id, tab) {
  const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
  if (!wc) return;
  reassertActive(wc, tab);
  setTimeout(() => {
    const t2 = st.tabs.get(id);
    if (!t2 || !t2.view || t2.view.webContents.isDestroyed() || t2.loading || t2.frozen) return;
    pingPage(t2.view.webContents, 10000).then((r) => {
      if (r === true) return; // the final nudge woke it — done, nothing reloaded
      if (r === 'timeout') return; // still parked, process alive — leave it alone, NEVER reload
      // Rejected: the renderer process itself is gone or broken. This is
      // the crash class, not an unfreeze — rebuild it from cache with the
      // snapshot replayed (identical to the render-process-gone path).
      const t3 = st.tabs.get(id);
      if (t3 && t3.view && !t3.view.webContents.isDestroyed() && !t3.loading && !t3.frozen) {
        rebuildFrozenView(st, id);
      }
    });
  }, 1200);
}

// Crash-class recovery only: the renderer process is PROVEN dead (the ping
// above was rejected, not timed out) — the same treatment a crashed renderer
// already gets from render-process-gone. The view is torn down, a fresh one
// loads from cache, and the scroll+form snapshot replays, so the page comes
// back exactly where the user left it.
function rebuildFrozenView(st, id) {
  const t = st.tabs.get(id);
  if (!t || !t.view || !winAlive(st)) return;
  t.frozen = false;
  t._lifeDebug = false;
  t._throttled = false;
  try { if (t.view.webContents.debugger.isAttached()) t.view.webContents.debugger.detach(); } catch (e) { /* already gone */ }
  forceFreshRenderer(st, id);
}

// Nuclear option for a page whose renderer is wedged so hard that even a
// reload command cannot get through: destroy the view (the renderer dies
// with it, unconditionally) and build a fresh one that loads from cache.
// The scroll+form snapshot replays, so from the user's side this is the
// same "brief reload" a discarded tab gets — just automatic.
function forceFreshRenderer(st, id) {
  const t = st.tabs.get(id);
  if (!t || !t.view || !winAlive(st)) return;
  const wc = t.view.webContents;
  if (t.loadingTimer) { clearTimeout(t.loadingTimer); t.loadingTimer = null; }
  if (t.loadingCapTimer) { clearTimeout(t.loadingCapTimer); t.loadingCapTimer = null; }
  if (st.pwPrompt && st.pwPrompt.tabId === id) { st.pwPrompt = null; syncPwPrompt(st); }
  retirePermissionPrompts(st, id, null);
  t._memGoneMB = tabWorkingSetMB(wc) || t._memGoneMB; // the process dies below — record what it freed
  st.win.contentView.removeChildView(t.view);
  if (!wc.isDestroyed()) wc.close();
  t.view = null;
  t.loading = false;
  t.frozen = false;
  t._lifeDebug = false;
  t._throttled = false;
  t.needsRestore = !!t.pageState;
  t._crashReloaded = true; // a crash DURING the fresh load must fall to the error page, not loop
  reviveTab(st, id);
  if (id === st.activeId) layout(st);
  pushState(st);
}

// Any main-process path that is about to drive a tab (navigate, zoom,
// find, reload, back/forward) resumes it first — a frozen page cannot run
// the command you are about to send it.
function ensureTabRunning(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;
  if (tab.frozen) unfreezeTab(st, id);
  setTabThrottled(st, id, tab, false);
}

// Ask the page for its live-connection counters. null means "not wired
// yet" (the tracker script only exists after dom-ready); the freeze tier
// measures before it freezes so a chat page that opened its socket during
// parse is never paused mid-conversation.
function pollLiveFlags(tab) {
  const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
  if (!wc) return Promise.resolve(null);
  return wc.executeJavaScript('window.__dbLive ? JSON.stringify({ ws: window.__dbLive.ws, rtc: window.__dbLive.rtc }) : null', true)
    .then((s) => {
      if (typeof s === 'string') {
        try { tab._liveFlags = JSON.parse(s); } catch (e) { tab._liveFlags = null; }
      } else {
        tab._liveFlags = null;
      }
      return tab._liveFlags;
    })
    .catch(() => { tab._liveFlags = null; return null; });
}

// Tier 3: frees a background tab's actual browsing process/view while
// keeping its title, URL, and position in the tab strip — Chrome calls
// this tab discarding. Before the renderer dies, a last-chance snapshot is
// taken (the visibilitychange capture usually already exists; a tab that
// was BORN hidden — middle-click opens, startup restore — never fired it).
// A frozen page cannot run the collector, but a frozen page was hidden,
// and hidden pages already snapshotted.
async function discardTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.pinned || id === st.activeId) return;
  if (tabAudible(tab)) return;

  const wc = tab.view.webContents;
  if (!wc.isDestroyed()) {
    if (tab.frozen) unfreezeTab(st, id);
    // A discarded tab must still show its page under the hover card's
    // saving figure — grab the thumbnail while the renderer can paint
    // (bounded; a wedged page just keeps whatever older thumbnail exists).
    try { await Promise.race([captureParkPreview(st, tab), new Promise((res) => setTimeout(() => res(null), 1100))]); } catch (e) { /* keep old */ }
    // ALWAYS capture fresh, not only when no snapshot exists: a born-hidden
    // tab's early visibilitychange can leave an EMPTY snapshot behind, and
    // the live page is strictly the better source. A frozen page cannot run
    // the collector — it keeps the snapshot it made when it went hidden.
    if (!tab.frozen && !tab.loading && !safeCall(() => wc.isDevToolsOpened(), false)) {
      try {
        const snap = await Promise.race([
          wc.executeJavaScript(LIFE_SNAPSHOT_SCRIPT, true),
          new Promise((res) => setTimeout(() => res(null), 1200))
        ]);
        storePageState(tab, snap);
      } catch (e) { /* renderer gone or wedged — reload without restore */ }
    }
    // The snapshot round-trip is async — the user may have clicked the tab
    // while it ran. Re-check every precondition before killing anything.
    if (id === st.activeId) { applyTabThrottle(st, id, tab); return; }
    if (!tab.view || tab.view.webContents.isDestroyed() || tabAudible(tab)) return;
  }

  if (tab.loadingTimer) { clearTimeout(tab.loadingTimer); tab.loadingTimer = null; }
  if (tab.loadingCapTimer) { clearTimeout(tab.loadingCapTimer); tab.loadingCapTimer = null; }
  // The renderer's whole working set is about to come back to the system —
  // measure BEFORE the kill so the hover card can report the saving.
  tab._memGoneMB = tabWorkingSetMB(wc) || tab._memGoneMB;
  if (winAlive(st)) st.win.contentView.removeChildView(tab.view);
  if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  tab.view = null;
  tab.loading = false;
  tab.frozen = false;
  tab._lifeDebug = false;
  tab._throttled = false;
  tab.needsRestore = !!tab.pageState;
  if (st.pwPrompt && st.pwPrompt.tabId === id) { st.pwPrompt = null; syncPwPrompt(st); }
  retirePermissionPrompts(st, id, null);
  pushState(st);
}

// Gives a discarded tab a fresh view and reloads it. Called automatically
// the moment the tab becomes active again — from the user's side this is
// meant to be invisible other than a brief reload. The snapshot captured
// when the tab went hidden (or was discarded) is restored once the fresh
// page finishes loading.
function reviveTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab || tab.view || !winAlive(st)) return;
  // The view must be recreated in the tab's OWN window with the tab's own
  // session — a revived private tab rejoining the default session would
  // silently lose the in-memory login state and, worse, start persisting
  // cookies for a window meant to leave no trace.
  tab.view = createTabView(st);
  tab.statsDirty = true;
  st.win.contentView.addChildView(tab.view, 0);
  attachTabListeners(st, id, tab);
  // A spare popped here may be parked on the internal homepage (possibly
  // mid-boot) — the revived tab's fresh document starts from a clean
  // history with nothing in flight, exactly like createTab's navigate path.
  try { tab.view.webContents.stop(); } catch (e) { /* nothing loading */ }
  try { tab.view.webContents.navigationHistory.clear(); } catch (e) { /* fresh enough */ }
  const revUrl = normalizeUrl(tab.url);
  // A discarded PDF-reader tab comes back as the reader: tab.url names the
  // DOCUMENT (the did-navigate rewrite), so the revive load re-lands on the
  // reader through the same mapping createTab uses — never back into the
  // platform plugin.
  tab.view.webContents.loadURL(pdfTabUrlFor(revUrl) || revUrl)
    .then(() => restorePageState(st, id))
    .catch(() => { /* error page or aborted load — nothing to restore into */ });
}

// Plays a tab's last snapshot (scroll + form values) back into its fresh
// document. Used by the discard/revive cycle and by archived-tab restores.
function restorePageState(st, id) {
  const tab = st.tabs.get(id);
  if (!tab || !tab.pageState || !tab.view) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  try {
    wc.executeJavaScript(LIFE_RESTORE_SCRIPT_PREFIX.replace('__PAYLOAD__', JSON.stringify(tab.pageState)), true)
      .catch(() => { /* never break the revive path */ });
  } catch (e) { /* never break the revive path */ }
  tab.needsRestore = false;
  tab.pageState = null; // served its purpose; a later hide takes a fresh one
}

// Grab a hover-card thumbnail of a tab's CURRENT frame. The view must still
// have real bounds when this runs — see the call site in setActiveTab. The
// thumbnail is cached per tab, keyed by URL, so a navigation invalidates it
// and a discarded tab keeps the last frame it ever showed. Every failure
// path is silent: a missing thumbnail costs a placeholder, nothing more.
async function snapshotTabPreview(tab) {
  if (!tab || !tab.view) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed() || tab.loading) return;
  const url = tab.url;
  try {
    const img = await wc.capturePage();
    if (!img || img.isEmpty()) return;
    const jpeg = img.resize({ width: 360, quality: 'good' }).toJPEG(52);
    if (!jpeg || !jpeg.length) return;
    tab._preview = { url, data: PREVIEW_DATA_URL_PREFIX + jpeg.toString('base64') };
  } catch (e) { /* renderer gone or wedged — placeholder it is */ }
}

// Park-time thumbnail. A tab the Memory Saver is about to park is a
// BACKGROUND tab, so its view sits at 0x0 and the plain capture path (which
// only works on a full-size, on-screen view) can never have grabbed a frame
// for it — hovering such a tab showed the placeholder instead of its page.
// The fix: for the brief capture the parked tab's view is temporarily given
// the window's own content size. It stays at the BOTTOM of the view stack,
// fully covered by the active tab's view, so nothing flashes; after the
// capture its old bounds go back exactly as they were. The result lands in
// the same per-tab cache the hover card already reads, so a frozen AND a
// discarded tab both show the page they were parked on — with the saving
// figure beneath it (see tabs:memInfo). Failures stay silent and always
// restore the bounds.
async function captureParkPreview(st, tab) {
  if (!tab || !tab.view || !winAlive(st)) return;
  // A minimized window has nothing on screen worth grabbing: the capture
  // would grow the view's bounds and force the compositor to rasterize a
  // frame nobody sees (the window is not even being presented). The park
  // still happens — only the thumbnail is skipped, and the next park while
  // the window is visible fills it in.
  if (st.win.isMinimized()) return;
  const view = tab.view;
  const wc = view.webContents;
  if (!wc || wc.isDestroyed() || tab.loading) return;
  if (tab._preview && tab._preview.url === tab.url) return; // fresh enough already
  let old = null;
  try {
    const content = st.win.getContentBounds();
    if (!content || content.width < 2 || content.height < 2) return;
    old = view.getBounds();
    if (old.width < content.width || old.height < content.height) {
      view.setBounds({ x: 0, y: 0, width: content.width, height: content.height });
    } else {
      old = null; // already full-size; nothing to restore
    }
    try { wc.invalidate(); } catch (e) { /* best effort */ }
    const img = await wc.capturePage();
    if (img && !img.isEmpty()) {
      const jpeg = img.resize({ width: 360, quality: 'good' }).toJPEG(52);
      if (jpeg && jpeg.length) {
        tab._preview = { url: tab.url, data: PREVIEW_DATA_URL_PREFIX + jpeg.toString('base64') };
      }
    }
  } catch (e) { /* placeholder it is */ }
  if (old && view.webContents && !view.webContents.isDestroyed()) {
    try { view.setBounds(old); } catch (e) { /* the sweep may have laid it out already */ }
  }
}

function setActiveTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;
  // Split-screen focus switch: clicking one of the two pane tabs FOCUSES
  // that pane and the split stays up. Focus = st.activeId, so the address
  // bar, find bar, keyboard shortcuts and password prompts all follow the
  // pane that is in front. No relayout is needed — both panes keep their
  // bounds; only the strip's highlight moves.
  if (st.split && st.split.b && (id === st.split.a || id === st.split.b)) {
    if (st.activeId === id) return;
    const prevPane = st.tabs.get(st.activeId);
    if (prevPane && prevPane !== tab) prevPane.lastActiveAt = Date.now();
    tab.lastActiveAt = Date.now();
    tab.everVisible = true;
    st.activeId = id;
    applyTabThrottle(st, id, tab);
    syncPwPrompt(st);
    showNextPermissionPrompt(st);
    pushState(st);
    return;
  }
  // Clicking any OTHER tab while split is up leaves split mode and shows
  // that tab full size — the standard exit in Chrome's split view.
  if (st.split) exitSplit(st, id);
  // The tab that LOSES focus starts its hidden-idle clock NOW — without
  // this, a tab the user just left would count as "hidden" for the whole
  // time it was on screen and hit the throttle/freeze tiers instantly.
  const prev = st.tabs.get(st.activeId);
  if (prev && prev !== tab && id !== st.activeId) {
    prev.lastActiveAt = Date.now();
    // Last full-size, on-screen moment of the outgoing tab: grab a preview
    // thumbnail for the tab strip's hover card. This is the ONLY moment a
    // background tab can be captured from — once the switch lands, layout()
    // gives its view 0x0 bounds (and capturePage of a zero-sized view
    // returns an empty image). Fire-and-forget: a lost race (Chromium hands
    // back nothing after the resize) just leaves the older thumbnail in
    // place, which is exactly what the hover card should show anyway.
    snapshotTabPreview(prev);
  }
  if (!tab.view) reviveTab(st, id);
  // A frozen tab resumes the moment it becomes visible again — the DOM and
  // heap were kept in RAM exactly so this return is instant.
  if (tab.frozen) unfreezeTab(st, id);
  // A collapsed group never hides the ACTIVE tab — the strip would lose the
  // very tab the user is looking at. Paths like closeTab's "activate the
  // neighbor" fallback can land on a tab inside a collapsed block, so the
  // group opens automatically the moment one of its members gets focus.
  if (tab.group) {
    const group = st.groups.get(tab.group);
    if (group && group.collapsed) group.collapsed = false;
  }
  tab.lastActiveAt = Date.now();
  tab.everVisible = true;
  st.activeId = id;
  // Clicking a still paint-held tab brings it back on screen the honest way:
  // the hold (which exists only to keep a reused spare's parked page out of
  // sight during the first frames of a NEW tab's load) ends, and the user
  // sees that tab — never the tab the hold was keeping warm.
  if (tab.paintHold) releasePaintHold(st, id);
  // The Screenshot app's "capture the page you were looking at" needs the
  // last WEB page this window had in front of it (shooting the app itself is
  // useless) — record it here, the one moment a tab is verifiably on screen.
  if (tab.url && !/^daybreak:/i.test(tab.url)) st.lastWebTabId = id;
  layout(st);
  // A tab that JUST unfroze gets one forced repaint now that its view has
  // real bounds again — the resume commands ran while the view was still
  // 0x0, and the compositor may hold frames cached from that zero-size
  // window (the classic "frozen tab comes back blank" frame).
  if (tab._lifeResumeAt && Date.now() - tab._lifeResumeAt < 5000) {
    try { tab.view.webContents.invalidate(); } catch (e) { /* gone */ }
  }
  applyTabThrottle(st, id, tab);
  syncPwPrompt(st); // the save bar belongs to the active tab — hide/show it on switches
  showNextPermissionPrompt(st); // so does the permission bubble (background requests stay parked)
  pushState(st);
}

// The sweep: every LIFECYCLE_SWEEP_MS, walk every window's tabs through the
// tier ladder. Private tabs take part just as safely — the in-memory
// partition outlives any single view. With Memory Saver OFF nothing is ever
// throttled, frozen or discarded (and any frozen tab left over from a
// settings flip resumes immediately).
function startTabLifecycle() {
  setInterval(() => {
    const saverOn = settings.memorySaverEnabled === true;
    for (const st of windows) {
      for (const [id, tab] of st.tabs) {
        if (!saverOn) {
          if (tab.frozen) unfreezeTab(st, id);
          setTabThrottled(st, id, tab, false);
          continue;
        }
        lifecycleSweepTab(st, id, tab);
      }
    }
    if (saverOn) discardUnderPressure();
  }, LIFECYCLE_SWEEP_MS);
}

function lifecycleSweepTab(st, id, tab) {
  if (!winAlive(st)) return;
  applyTabThrottle(st, id, tab);
  // Split panes are on screen right now: treat them exactly like the active
  // tab for the lifecycle ladder, or Memory Saver would park a VISIBLE half
  // of the window.
  if (id === st.activeId || splitHas(st, id)) { if (tab.frozen) unfreezeTab(st, id); return; }
  if (!tab.view || tab.view.webContents.isDestroyed()) return; // already discarded
  if (tab.frozen) return;
  if (tab.pinned || tab.loading || tabAudibleCached(tab) || tabFormDirty(tab) || tabWhitelisted(tab)) return;
  if (hiddenFor(tab) < freezeDelayMs()) return;
  if (safeCall(() => tab.view.webContents.isDevToolsOpened(), false)) return;
  // The live-connection flags are measured before freezing — a page whose
  // sockets were opened during parse only reports itself after the tracker
  // script ran. null = never measured (wire it now, decide next sweep);
  // undefined = a poll is already in flight.
  if (tab._liveFlags === null) {
    tab._liveFlags = undefined;
    pollLiveFlags(tab).then((flags) => {
      if (flags === null && tab.view && !tab.view.webContents.isDestroyed()) {
        tab.view.webContents.executeJavaScript(LIFE_TRACKER_SCRIPT, true).catch(() => {});
      }
    });
    return;
  }
  if (tab._liveFlags === undefined) return;
  if (tabLive(tab)) return; // websocket / webrtc: too alive to freeze
  // Grab the hover-card thumbnail BEFORE the freeze (the frozen page can no
  // longer paint) so a parked tab shows its page under the saving figure.
  // Bounded by captureParkPreview itself; the active-tab guard inside
  // freezeTab covers the tab the user clicks while the capture runs.
  captureParkPreview(st, tab)
    .catch(() => {})
    .then(() => {
      if (!winAlive(st)) return;
      const cur = st.tabs.get(id);
      if (cur !== tab || cur.frozen || cur.view !== tab.view) return;
      if (hiddenFor(cur) < freezeDelayMs()) return; // revived and active again meanwhile
      freezeTab(st, id, cur);
    });
}

// System free RAM in MB, or null when the platform does not report it —
// the RAM-pressure tier simply never fires in that case.
function systemFreeMB() {
  const mem = safeCall(() => process.getSystemMemoryInfo(), null);
  if (!mem || typeof mem.free !== 'number' || !(mem.free > 0)) return null;
  return mem.free / 1024;
}

// Discard ONLY under real pressure: free RAM under settings.discardRamMB
// (0 disables the RAM tier), or more frozen tabs than settings.frozenTabCap
// (0 disables the cap). Frozen tabs go first — they are inert, so dropping
// them loses nothing but a reload. Every tab the pressure tiers could
// touch is still subject to the full protection list, and the burst cap
// keeps one sweep from emptying the window while memory frees asynchronously.
function discardUnderPressure() {
  const ramMB = Number(settings.discardRamMB) || 0;
  const cap = Math.max(0, Number(settings.frozenTabCap) || 0);
  let frozenCount = 0;
  for (const st of windows) {
    for (const [, tab] of st.tabs) { if (tab.frozen) frozenCount++; }
  }
  let capLeft = cap > 0 ? Math.max(0, frozenCount - cap) : 0;
  let pressure = false;
  if (ramMB > 0) {
    const freeMB = systemFreeMB();
    pressure = freeMB !== null && freeMB < ramMB;
  }
  if (!pressure && capLeft <= 0) return;

  // The spare renderer pool is the cheapest RAM in the app to give back:
  // each is a full Chromium renderer, parked on the internal homepage when
  // there is one (more RAM than about:blank, which makes them an even
  // better first victim). Under real pressure they go first, then the
  // parked tabs above.
  for (const st of windows) {
    if (st.spareViews && st.spareViews.length) {
      for (const v of st.spareViews) {
        if (!v.webContents.isDestroyed()) {
          try { st.win.contentView.removeChildView(v); } catch (e) { /* never attached */ }
          v.webContents.close();
        }
      }
      st.spareViews.length = 0;
    }
  }

  const victims = [];
  for (const st of windows) {
    for (const [id, tab] of st.tabs) {
      // Split panes are on screen: discarding one would blank half the
      // window, so they sit in the same protected class as the active tab.
      if (!tab.view || id === st.activeId || splitHas(st, id) || tab.pinned) continue;
      if (tab.loading || tabAudible(tab) || tabFormDirty(tab) || tabWhitelisted(tab)) continue;
      if (safeCall(() => tab.view.webContents.isDevToolsOpened(), false)) continue;
      victims.push({ st, id, frozen: !!tab.frozen, at: tab.lastActiveAt || 0 });
    }
  }
  if (!victims.length) return;
  victims.sort((a, b) => ((b.frozen ? 1 : 0) - (a.frozen ? 1 : 0)) || (a.at - b.at));

  let burst = 0;
  for (const v of victims) {
    if (burst >= DISCARD_BURST_MAX) break;
    if (!pressure && capLeft <= 0) break;
    discardTab(v.st, v.id);
    burst++;
    if (v.frozen && capLeft > 0) capLeft--;
    if (pressure) {
      const now = systemFreeMB();
      if (now !== null && now >= ramMB) pressure = false;
    }
  }
}

// Live tier counts for the Performance page.
function lifecycleCounts() {
  let tabs = 0, throttled = 0, frozen = 0, discarded = 0, protectedTabs = 0;
  for (const st of windows) {
    for (const [id, tab] of st.tabs) {
      tabs++;
      if (tab._throttled) throttled++;
      if (tab.frozen) frozen++;
      if (!tab.view) { discarded++; continue; }
      if (id === st.activeId || tab.pinned || tab.loading || tabAudible(tab) || tabFormDirty(tab) || tabWhitelisted(tab)) protectedTabs++;
    }
  }
  return { tabs, throttled, frozen, discarded, protected: protectedTabs };
}

const closedTabs = []; // most recently closed last; capped so it can't grow forever

function reopenClosedTab(st) {
  // The reopen list only ever contains normal-window tabs (closeTab skips
  // private ones), so Ctrl+Shift+T inside a private window is a no-op —
  // it must not resurrect anything into a private window.
  if (st.priv) return;
  const last = closedTabs.pop();
  if (last) createTab(st, last.url, { pinned: last.pinned });
}

function closeTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;

  // Closing one half of a split tears the split down first: the surviving
  // pane returns to a normal full-width view (and keeps the strip's focus),
  // while the closed side just goes through the normal close path below.
  if (st.split && (id === st.split.a || id === st.split.b)) {
    const otherId = id === st.split.a ? st.split.b : st.split.a;
    const other = otherId ? st.tabs.get(otherId) : null;
    stopSplitDrag();
    st.split = null;
    st.splitPicking = false;
    hideSplitDivider(st);
    if (other && st.activeId === id) {
      // Point the strip at the survivor BEFORE the close so the "activate
      // the neighbor" fallback below never steals focus from it.
      st.activeId = otherId;
      other.lastActiveAt = Date.now();
      // The survivor was protected as a split pane (st.split is null now) —
      // re-assert its throttle tier under the plain active-tab rule.
      applyTabThrottle(st, otherId, other);
    }
  }

  // Private-window tabs never enter the reopen list — Ctrl+Shift+T must
  // not resurrect a private browsing session after it was closed.
  // The home page is skipped in BOTH spellings (with and without the
  // trailing slash the protocol layer normalizes onto the committed URL) —
  // an exact compare used to leak homepage tabs into the reopen list.
  if (!st.priv && tab.url && !/^daybreak:\/\/newtab\/?$/.test(tab.url)) {
    closedTabs.push({ url: tab.url, pinned: !!tab.pinned });
    if (closedTabs.length > 25) closedTabs.shift();
  }
  if (tab.loadingTimer) clearTimeout(tab.loadingTimer);
  if (tab.loadingCapTimer) clearTimeout(tab.loadingCapTimer);
  if (tab.view) {
    if (winAlive(st)) st.win.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  }
  st.tabs.delete(id);
  if (tab.group) pruneGroupIfEmpty(st, tab.group);
  if (st.pwPrompt && st.pwPrompt.tabId === id) { st.pwPrompt = null; syncPwPrompt(st); }
  // The tab is gone — every permission request it still waited on is denied.
  retirePermissionPrompts(st, id, null);

  if (st.activeId === id) {
    const remaining = [...st.tabs.keys()];
    if (remaining.length > 0) setActiveTab(st, remaining[remaining.length - 1]);
    else if (winAlive(st)) createTab(st, settings.homepage);
  } else {
    layout(st);
    pushState(st);
  }
}

function closeOtherTabs(st, keepId) {
  [...st.tabs.keys()].forEach((id) => { if (id !== keepId) closeTab(st, id); });
}

function duplicateTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;
  createTab(st, tab.url, { pinned: tab.pinned });
}

// Tab tear-off and tab hand-off share one mechanic: the tab's LIVE
// WebContentsView moves between windows — removeChildView + addChildView —
// so the page itself never reloads. Its renderer process keeps running, so
// the scroll position, the typed input, the session (logins included) and
// the whole back/forward history travel with the tab; the old behavior
// rebuilt the tab from its URL in the new window, which reloaded the page
// and threw the history away. Only the bookkeeping changes hands: the tab
// record is re-registered under the destination window's state, its event
// listeners are re-wired to that window (they close over the window state
// they serve), group membership is dropped (groups are per-window), and the
// save-password bar / permission bubbles it left behind in the source are
// retired. A discarded tab (Memory Saver) has no view to move — its record
// simply moves, and the destination revives it on activation, as everywhere
// else.

// Rebuild the destination's tab map with the tab inserted at the requested
// strip position. Pinned and unpinned tabs keep their separate bands (the
// strip renders pinned tabs first), so the index is clamped into the
// dragged tab's own band no matter what a stale hover hint said.
function insertTabAt(dst, id, tab, index) {
  const ids = [...dst.tabs.keys()];
  const pinnedCount = ids.filter((k) => dst.tabs.get(k).pinned).length;
  if (tab.pinned) index = Math.max(0, Math.min(index, pinnedCount));
  else index = Math.max(pinnedCount, Math.min(index, ids.length));
  const next = new Map();
  ids.forEach((k, i) => {
    if (i === index) next.set(id, tab);
    next.set(k, dst.tabs.get(k));
  });
  if (index >= ids.length) next.set(id, tab);
  dst.tabs.clear();
  next.forEach((v, k) => dst.tabs.set(k, v));
}

function moveTabToWindow(src, id, dst, index) {
  const tab = src.tabs.get(id);
  if (!tab || src === dst || !winAlive(src) || !winAlive(dst)) return;
  // Dragging a split pane out of the window tears the split down (the
  // surviving pane returns to full width) — same rule as closing the pane.
  if (src.split && (id === src.split.a || id === src.split.b)) {
    const otherId = id === src.split.a ? src.split.b : src.split.a;
    stopSplitDrag();
    src.split = null;
    src.splitPicking = false;
    hideSplitDivider(src);
    if (otherId && src.tabs.get(otherId)) setActiveTab(src, otherId);
  }
  // Privacy never changes with a drag: the drop resolver only ever pairs
  // same-privacy windows, so the tab's session partition matches the
  // destination window's — a private tab can never leak into a normal
  // window or vice versa.
  if (tab.group) { const g = tab.group; tab.group = null; pruneGroupIfEmpty(src, g); }
  if (src.pwPrompt && src.pwPrompt.tabId === id) { src.pwPrompt = null; syncPwPrompt(src); }
  // Every permission request the tab still waited on in the source window
  // is denied — the page left that window behind.
  retirePermissionPrompts(src, id, null);

  src.tabs.delete(id);
  insertTabAt(dst, id, tab, index);

  if (tab.view && !tab.view.webContents.isDestroyed()) {
    if (winAlive(src)) src.win.contentView.removeChildView(tab.view);
    dst.win.contentView.addChildView(tab.view, 0);
    // The old listeners close over the SOURCE window's state — drop them
    // all and re-wire against the destination. setWindowOpenHandler is a
    // setter, so attachTabListeners' re-run replaces it wholesale. The page
    // is not touched: no loadURL, no reload.
    tab.view.webContents.removeAllListeners();
    attachTabListeners(dst, id, tab);
    tab.statsDirty = true;
    // The per-site website theme is bound to the tab's own protocol client;
    // re-assert it after the move (fire-and-forget).
    applyTabPolicies(tab);
  }

  // The moved tab becomes the active one in its new window, the way the
  // desktop browsers activate a tab dropped into a window.
  setActiveTab(dst, id);

  // Source window tail, same as a close: activate a neighbor, or close the
  // window the move emptied (a tear-off that took the last tab away).
  if (winAlive(src)) {
    if (src.tabs.size === 0) {
      src.win.close();
    } else if (src.activeId === id) {
      const remaining = [...src.tabs.keys()];
      setActiveTab(src, remaining[remaining.length - 1]);
    } else {
      layout(src);
      pushState(src);
    }
  }
  pushState(dst);
}

// Tear a tab off into its own new window at the given screen point. The
// window is created WITHOUT a seed tab — the dragged tab's live view moves
// in as the first tab (no reload), inheriting the source window's privacy
// mode, exactly like before, minus the reload.
function detachTabToNewWindow(st, id, atPoint) {
  const tab = st.tabs.get(id);
  if (!tab || !winAlive(st)) return null;
  let point = atPoint || null;
  if (!point) {
    try { point = screen.getCursorScreenPoint(); } catch (e) { point = null; }
  }
  const st2 = createBrowserWindow(st.priv, null, point, { skipFirstTab: true });
  moveTabToWindow(st, id, st2, 0);
  return st2;
}

function togglePinTab(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return;
  tab.pinned = !tab.pinned;
  // Pinned tabs never live in a group: pinning one pulls it out (the block
  // moves to the pinned area, so it would strand its group anyway).
  if (tab.pinned && tab.group) removeTabFromGroup(st, id);
  // Pinned tabs are protected in every lifecycle tier — a tab frozen
  // before it was pinned resumes the moment it earns that protection.
  if (tab.pinned && tab.frozen) unfreezeTab(st, id);
  applyTabThrottle(st, id, tab);
  pushState(st);
}

function reorderTabs(st, orderedIds, movedId) {
  // The UI always groups pinned tabs before unpinned ones, so enforce that
  // here regardless of what order the renderer's drag gesture produced —
  // this is the source of truth, not a mirror of it.
  const pinnedIds = orderedIds.filter((id) => st.tabs.has(id) && st.tabs.get(id).pinned);
  const unpinnedIds = orderedIds.filter((id) => st.tabs.has(id) && !st.tabs.get(id).pinned);
  const finalOrder = [...pinnedIds, ...unpinnedIds];
  const missing = [...st.tabs.keys()].filter((id) => !finalOrder.includes(id));

  const newMap = new Map();
  [...finalOrder, ...missing].forEach((id) => { if (st.tabs.has(id)) newMap.set(id, st.tabs.get(id)); });
  st.tabs.clear();
  newMap.forEach((v, k) => st.tabs.set(k, v));

  // Group bookkeeping after a strip reorder, using the same rules the
  // desktop browsers use — but applied ONLY to the tab the user actually
  // dragged (the renderer passes it; a group-header drag passes no id and
  // moves the whole block, whose members always keep their group). Bystander
  // tabs never change membership from someone else's drag, which is the
  // rule this function used to get wrong: inferring joins/evictions from
  // adjacency alone made an ungrouped tab sitting BETWEEN the two halves of
  // a torn group read as "dropped inside the group" and silently join it.
  //   - the moved tab dropped BETWEEN two tabs of the same group joins it;
  //   - the moved grouped tab with no group neighbor on either side has
  //     been dragged out of its block and leaves the group (a group left
  //     with no members is pruned);
  //   - a grouped tab kept adjacent to its own block on either side stays;
  //   - groups never straddle the pinned boundary — pinned tabs carry no
  //     group at all (pinning one clears it, see togglePinTab).
  // Membership decisions read the PRE-DROP snapshot, so the order of the
  // checks below cannot matter.
  const stripOrder = [...st.tabs.keys()];
  const snapshot = new Map();
  stripOrder.forEach((id) => {
    const t = st.tabs.get(id);
    snapshot.set(id, t && !t.pinned ? t.group : null);
  });
  // How many members each group had BEFORE the drop — a group with exactly
  // one member is a legitimate singleton (the header shows it with a count
  // of 1), so its lone member is never evicted from a group it still
  // touches, and its membership travels with it wherever it lands.
  const snapMembers = new Map();
  stripOrder.forEach((id) => {
    const g = snapshot.get(id);
    if (g) snapMembers.set(g, (snapMembers.get(g) || 0) + 1);
  });

  const moved = movedId && st.tabs.has(movedId) ? st.tabs.get(movedId) : null;
  let groupChanged = false;

  stripOrder.forEach((id, i) => {
    const tab = st.tabs.get(id);
    if (!tab) return;
    if (tab.pinned) {
      // Pinned tabs carry no group — clear any stale membership so a pinned
      // tab can never render with a group underline.
      if (tab.group) {
        const old = tab.group;
        tab.group = null;
        pruneGroupIfEmpty(st, old);
        groupChanged = true;
      }
      return;
    }
    // Bystander tabs keep exactly what they had before the drop.
    if (!moved || id !== movedId) return;
    const prevGroup = i > 0 ? snapshot.get(stripOrder[i - 1]) : null;
    const nextGroup = i < stripOrder.length - 1 ? snapshot.get(stripOrder[i + 1]) : null;
    const current = snapshot.get(id);
    if (prevGroup && prevGroup === nextGroup) {
      // Dropped strictly between two members of one group — join it
      // (leaving whatever group the tab came from).
      if (current !== prevGroup) {
        const old = tab.group;
        tab.group = prevGroup;
        pruneGroupIfEmpty(st, old);
        groupChanged = true;
      }
      return;
    }
    if (current && prevGroup !== current && nextGroup !== current) {
      // Dragged away from its own block and dropped next to nothing it
      // belonged to. A singleton group travels with its member instead —
      // dragging the only tab of a group around is how that group moves.
      if ((snapMembers.get(current) || 0) > 1) {
        tab.group = null;
        pruneGroupIfEmpty(st, current);
        groupChanged = true;
      }
    }
  });
  if (groupChanged) pushState(st);
}

// ---------------- tab groups ----------------

// One palette shared by main (validation) and the overlay (swatches). A
// group's color must be one of these — everything else in the UI (underline,
// header chip, menu dots) renders straight from the hex value.
const GROUP_COLORS = ['#5f6368', '#1a73e8', '#d93025', '#f9ab00', '#188038', '#ea4aaa', '#9334e6', '#12b5cb'];
const GROUP_NAME_MAX = 30;

function groupMembersInOrder(st, groupId) {
  const ids = [];
  for (const [id, tab] of st.tabs) {
    if (tab.group === groupId) ids.push(id);
  }
  return ids;
}

// A group with no members must never reach a state push — every place a
// membership changes or a tab goes away funnels through here.
function pruneGroupIfEmpty(st, groupId) {
  if (!groupId || !st.groups.has(groupId)) return;
  if (!groupMembersInOrder(st, groupId).length) st.groups.delete(groupId);
}

// Groups live as contiguous blocks in the strip: joining a group moves the
// tab right after its last member so the header chip always sits directly
// ahead of the block. A group's first member keeps its own position — the
// header will find it wherever it is.
function placeTabWithGroup(st, tabId, groupId) {
  if (!st.groups.has(groupId)) return;
  const members = groupMembersInOrder(st, groupId).filter((id) => id !== tabId);
  if (!members.length) return;
  const lastMember = members[members.length - 1];
  const order = [...st.tabs.keys()];
  order.splice(order.indexOf(tabId), 1);
  order.splice(order.indexOf(lastMember) + 1, 0, tabId);
  const newMap = new Map();
  order.forEach((id) => { const t = st.tabs.get(id); if (t) newMap.set(id, t); });
  st.tabs.clear();
  newMap.forEach((v, k) => st.tabs.set(k, v));
}

// Add a tab to a group (groupId=null creates one). Returns the group, or
// null when the tab is gone — pinned tabs never join a group.
function addTabToGroup(st, tabId, groupId) {
  const tab = st.tabs.get(tabId);
  if (!tab) return null;
  if (tab.pinned) return st.groups.get(tab.group) || null;
  let group = groupId ? st.groups.get(groupId) : null;
  if (!group) {
    const id = randomUUID();
    group = {
      id,
      // Chrome's groups start unnamed — the strip shows the bare color dot
      // until the user names the group from its editor.
      name: '',
      color: GROUP_COLORS[st.groups.size % GROUP_COLORS.length],
      collapsed: false,
      createdAt: Date.now()
    };
    st.groups.set(id, group);
    groupId = id;
  }
  const oldGroup = tab.group;
  tab.group = groupId;
  if (oldGroup && oldGroup !== groupId) pruneGroupIfEmpty(st, oldGroup);
  placeTabWithGroup(st, tabId, groupId);
  // A tab that joins a collapsed group would land in a hidden block; the
  // group un-collapses so what just happened is visible.
  if (group.collapsed) group.collapsed = false;
  return group;
}

function removeTabFromGroup(st, tabId) {
  const tab = st.tabs.get(tabId);
  if (!tab || !tab.group) return;
  const old = tab.group;
  tab.group = null;
  pruneGroupIfEmpty(st, old);
}

function setTabGroupProps(st, groupId, patch) {
  const group = st.groups.get(groupId);
  if (!group || !patch || typeof patch !== 'object') return group;
  if (typeof patch.name === 'string') {
    const name = patch.name.trim().slice(0, GROUP_NAME_MAX);
    if (name) group.name = name; // an emptied name keeps the current one
  }
  if (typeof patch.color === 'string' && GROUP_COLORS.includes(patch.color)) group.color = patch.color;
  if (typeof patch.collapsed === 'boolean') {
    group.collapsed = patch.collapsed;
    // A collapsed group never hides the ACTIVE tab: collapsing one that
    // holds focus first moves focus to the nearest tab outside it, and if
    // the whole strip is this one group the collapse is refused instead of
    // hiding everything.
    if (group.collapsed && st.activeId) {
      const activeTab = st.tabs.get(st.activeId);
      if (activeTab && activeTab.group === groupId) {
        const candidates = [...st.tabs.keys()].filter((id) => {
          if (id === st.activeId) return false;
          const t = st.tabs.get(id);
          return t && t.group !== groupId && !t.pinned;
        });
        if (!candidates.length) {
          const anyOther = [...st.tabs.keys()].filter((id) => {
            if (id === st.activeId) return false;
            const t = st.tabs.get(id);
            return t && t.group !== groupId;
          });
          if (anyOther.length) candidates.push(...anyOther);
        }
        if (candidates.length) setActiveTab(st, candidates[0]);
        else group.collapsed = false;
      }
    }
  }
  return group;
}

function ungroupAll(st, groupId) {
  for (const [, tab] of st.tabs) {
    if (tab.group === groupId) tab.group = null;
  }
  st.groups.delete(groupId);
}

// Closes every member tab (closeTab handles the active-tab fallback and the
// empty-window case), then drops the group itself.
function closeTabGroup(st, groupId) {
  for (const id of groupMembersInOrder(st, groupId)) closeTab(st, id);
  st.groups.delete(groupId);
}

// ---------------- keyboard shortcuts ----------------

function handleShortcut(st, input, sourceTabId) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;

  if (ctrl && input.shift && input.key.toLowerCase() === 't') { reopenClosedTab(st); }
  // Ctrl+Shift+N opens a whole private WINDOW from anywhere — normal or
  // private window alike (Chrome does the same). No per-tab inheritance:
  // which tabs are private is decided by which window they belong to.
  else if (ctrl && input.shift && input.key.toLowerCase() === 'n') { createBrowserWindow(true); }
  else if (ctrl && input.key.toLowerCase() === 't') { createTab(st, settings.homepage); }
  else if (ctrl && input.key.toLowerCase() === 'w') { closeTab(st, sourceTabId || st.activeId); }
  else if (ctrl && input.key.toLowerCase() === 'r') { reloadTab(st.tabs.get(st.activeId)); }
  else if (ctrl && input.key.toLowerCase() === 'l') { if (overlayAlive(st)) st.overlay.webContents.send('focus-urlbar'); }
  else if (ctrl && input.key.toLowerCase() === 'f') { if (overlayAlive(st)) st.overlay.webContents.send('find:open'); }
  else if (ctrl && input.key.toLowerCase() === 'u') { const t = st.tabs.get(st.activeId); if (t && t.view) viewPageSource(t.view.webContents, st); }
  else if (ctrl && input.key.toLowerCase() === 'd') { const t = st.tabs.get(st.activeId); if (t && overlayAlive(st)) st.overlay.webContents.send('bookmark:toggle-request'); }
  else if (ctrl && (input.key === '=' || input.key === '+')) { const t = st.tabs.get(st.activeId); if (t && t.view) t.view.webContents.setZoomLevel(t.view.webContents.getZoomLevel() + 0.5); }
  else if (ctrl && input.key === '-') { const t = st.tabs.get(st.activeId); if (t && t.view) t.view.webContents.setZoomLevel(t.view.webContents.getZoomLevel() - 0.5); }
  else if (ctrl && input.key === '0') { const t = st.tabs.get(st.activeId); if (t && t.view) t.view.webContents.setZoomLevel(0); }
  else if (ctrl && input.shift && input.key.toLowerCase() === 'd') { if (st.activeId) duplicateTab(st, st.activeId); }
  // Ctrl+Shift+L locks the whole browser behind the lock password (the
  // cover view + every tab underneath it). Without a password set this is
  // a no-op — the browser can never be locked without a way back in.
  else if (ctrl && input.shift && input.key.toLowerCase() === 'l') { lockBrowser(); }
  else if (ctrl && input.shift && input.key.toLowerCase() === 'm') {
    const t = st.tabs.get(st.activeId);
    if (t && t.view) { t.view.webContents.setAudioMuted(!safeCall(() => t.view.webContents.isAudioMuted(), false)); t.statsDirty = true; pushState(st); }
  }
  // Ctrl+Shift+S captures the page in front of you into the Screenshot app
  // (the editor opens in a new tab; the page itself stays where it was).
  else if (ctrl && input.shift && input.key.toLowerCase() === 's') { const t = st.tabs.get(st.activeId); if (t && t.view) takeScreenshot(st, t, 'visible'); }
  else if (input.alt && input.key === 'ArrowLeft') { goBackInTab(st, st.activeId); }
  else if (input.alt && input.key === 'ArrowRight') { const t = st.tabs.get(st.activeId); if (t && t.view && t.view.webContents.navigationHistory.canGoForward()) t.view.webContents.navigationHistory.goForward(); }
  else return;
}

// ---------------- window ----------------

// Creates one complete browser window: BaseWindow + overlay view + first
// tab, all wired to a single per-window state object. priv=true builds a
// private (incognito) window: every tab it will ever contain uses the
// in-memory session partition, it never records history or closed-tab
// entries, and its chrome is dark (index.html body.private).
// firstUrl (optional) seeds the window's first tab instead of the homepage —
// the tab tear-off gesture uses it. atPoint (optional) { x, y } positions the
// new window near that screen point, clamped into the nearest display's work
// area so it can never be born off-screen.
function createBrowserWindow(priv, firstUrl, atPoint, opts) {
  const st = createBrowserState(priv);
  windows.push(st);

  const winOpts = {
    width: 1200,
    height: 800,
    frame: false,
    transparent: false,
    resizable: true,
    // A private window starts dark, like Chrome's incognito — no white
    // flash before the dark toolbar paints.
    backgroundColor: priv ? '#202124' : '#ffffff',
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    // The window is born hidden and shown only after the toolbar overlay
    // has finished loading (see the did-finish-load hook below). This is
    // the drag-out flash fix: a torn-off tab's window used to appear while
    // index.html was still loading, so the tab bar, URL bar and bookmarks
    // bar flashed in as the toolbar painted over the bare background —
    // most visible on a tear-off, where the window appears at the cursor
    // mid-gesture. Showing only once the overlay is ready means the very
    // first frame already carries the complete chrome; the fallback timer
    // below guarantees a slow or failed load can never leave a window
    // invisible forever.
    show: false
  };
  if (atPoint) {
    try {
      const area = screen.getDisplayNearestPoint(atPoint).workArea;
      winOpts.x = Math.max(area.x, Math.min(atPoint.x - 300, area.x + area.width - 1200));
      winOpts.y = Math.max(area.y, Math.min(atPoint.y + 8, area.y + area.height - 800));
    } catch (e) { /* no display info — default centering applies */ }
  }
  st.win = new BaseWindow(winOpts);
  // The window title (taskbar / alt-tab) carries the privacy mode the way
  // Chrome's does; it's static per window now, not per active tab.
  st.win.setTitle(priv ? 'Daybreak (Private)' : 'Daybreak');
  // Freshness stamp for cross-window tab drops: when several windows
  // overlap under the drop point, the most recently focused one is the one
  // the user is looking at.
  st.win.on('focus', () => { st.lastFocusedAt = Date.now(); });
  st.win.on('closed', () => {
    const i = windows.indexOf(st);
    if (i !== -1) windows.splice(i, 1);
    // Electron does not destroy the webContents behind a closed BaseWindow's
    // child views on its own — every one of them (the toolbar overlay and
    // each surviving tab view) must be closed explicitly, or its whole
    // renderer process lingers forever as an invisible orphan (found by the
    // live harness while verifying the tab hand-back: a tear-off that
    // emptied and closed its window left the toolbar renderer running).
    if (st.overlay && !st.overlay.webContents.isDestroyed()) {
      try { st.overlay.webContents.close(); } catch (err) { /* already gone */ }
    }
    // The split-screen divider view is its own webContents too — close it or
    // it lingers as an invisible orphan exactly like the overlay would.
    if (st.divider && !st.divider.webContents.isDestroyed()) {
      try { st.divider.webContents.close(); } catch (err) { /* already gone */ }
    }
    st.divider = null;
    // The app-lock cover is likewise its own webContents — close it or it
    // lingers as an invisible orphan after the window is gone.
    if (st.lockView && !st.lockView.webContents.isDestroyed()) {
      try { st.lockView.webContents.close(); } catch (err) { /* already gone */ }
    }
    st.lockView = null;
    // The spare renderer pool dies with its window — a parked spare nobody
    // owns would linger as an invisible orphan otherwise.
    (st.spareViews || []).forEach((v) => {
      try { if (v && !v.webContents.isDestroyed()) v.webContents.close(); } catch (err) { /* already gone */ }
    });
    st.spareViews = [];
    for (const [, tab] of st.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed()) {
        try { tab.view.webContents.close(); } catch (err) { /* already gone */ }
      }
    }
    st.tabs.clear();
    // Every permission request this window still waited on is denied — the
    // callbacks must never dangle past the window that hosted them.
    (st.permQueue || []).forEach((p) => { try { p.callback(false); } catch (err) { /* ignore */ } });
    st.permQueue = [];
    if (st.permActive) { try { st.permActive.callback(false); } catch (err) { /* ignore */ } st.permActive = null; }
    // If this was the last private window, its in-memory data dies now —
    // see maybeWipePrivateSession.
    maybeWipePrivateSession();
  });

  // First tab starts loading here, in parallel with the overlay's own load,
  // instead of waiting for the overlay's did-finish-load — the two loads
  // overlap, so the new tab page is typically already rendered by the time
  // the toolbar paints. createTab's layout()/pushState() calls no-op safely
  // while the overlay isn't alive yet. A tab TEAR-OFF skips the seed tab:
  // the window is born empty and the dragged tab's live view moves in
  // immediately after (see moveTabToWindow), so it never reloads.
  if (!(opts && opts.skipFirstTab)) {
    createTab(st, firstUrl || settings.homepage);
    // The first tab's createTab already scheduled a refill; a fresh window
    // also wants its spare warm without waiting for a second tab, so the
    // first Ctrl+T after launch opens instantly too. createTab's own timer
    // no-ops when the pool is already full.
    setTimeout(() => topUpSpareView(st), 400);
  }

  st.overlay = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The overlay's own script is the biggest single script in the app —
      // caching it eagerly keeps toolbar reloads (theme flips come through a
      // reload-free push, but a crash-recovered window rebuilds here) off the
      // parse path too.
      v8CacheOptions: 'bypassHeatCheckAndEagerCompile'
    }
  });
  st.win.contentView.addChildView(st.overlay);
  // Transparent by default: only the toolbar/bookmarks-bar/dropdown elements
  // draw their own opaque backgrounds (see index.html). Anything else in the
  // overlay's bounds — including the extra space reserved while a menu is
  // open — stays see-through so it doesn't blank out the tab view beneath it.
  st.overlay.setBackgroundColor('#00000000');
  st.overlay.webContents.loadFile(path.join(__dirname, 'index.html'));
  st.overlay.webContents.on('before-input-event', (_e, input) => handleShortcut(st, input, null));
  st.overlay.webContents.on('context-menu', (_e, params) => {
    // The tab-strip's own right-click menu is custom HTML and already calls
    // preventDefault() in the renderer, so this never fires for tabs — only
    // for genuinely editable/selectable overlay elements like the address bar.
    if (params.isEditable) {
      Menu.buildFromTemplate([
        { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Select all', role: 'selectAll' }
      ]).popup({ window: st.win });
    } else if ((params.selectionText || '').trim()) {
      Menu.buildFromTemplate([{ label: 'Copy', role: 'copy' }]).popup({ window: st.win });
    }
  });

  // App lock (1.6.0): a browser born locked gets its cover as part of the
  // window itself — attached here, before the window is ever visible, and
  // stacked last so it sits on top of the overlay and every tab. The
  // show-gate below then waits for THIS view's load as well, so the
  // window's first visible frame is the lock screen, never the session
  // underneath it (the flash the cover-at-250 ms wiring used to leak).
  if (browserLocked) attachLockView(st);

  // On Windows in particular, minimizing can fire a 'resize' event reporting
  // a bogus near-zero content size; applying that to the tab/overlay bounds
  // leaves everything zero-sized, which is why restoring showed a blank,
  // unclickable window. Skip layout while actually minimized, and force a
  // fresh layout pass when the window comes back. pushWinState also rides
  // along on every real resize: floating menus re-cap themselves against
  // the reported height, so a menu opened in a flat window scrolls instead
  // of clipping.
  st.win.on('resize', () => {
    if (st.win.isMinimized() || st.dragging) return;
    layout(st);
    pushWinState(st);
  });
  st.win.on('restore', () => { layout(st); pushWinState(st); applyThrottleAll(st); });
  st.win.on('maximize', () => pushWinState(st));
  st.win.on('unmaximize', () => pushWinState(st));
  // Minimizing a window hides every tab in it — the throttle tier takes
  // over from here (the active tab too; nothing visible can consume it),
  // and restoring hands full speed straight back to the visible tab.
  // With the app lock armed this is also a lock trigger: the browser is
  // covered before the window can be restored by anyone else.
  st.win.on('minimize', () => { applyThrottleAll(st); maybeAutoLock(); });

  // Drag-out flash fix, second half: the window's first visible moment is
  // the frame AFTER the toolbar finished loading — tab strip, URL bar and
  // bookmarks bar all painted in one shot, nothing flashes in. A tear-off
  // hands its live tab view over before this fires (createBrowserWindow's
  // caller moves it in synchronously), so the page content is also already
  // in place when the window appears. ready-to-show is the paint signal;
  // did-finish-load is the fallback for renderers where it never fires,
  // and the timeout below is the last-resort guard for a window whose
  // overlay failed to load at all.
  //
  // The lock cover (1.6.0) rides the same gate: while the browser is
  // locked, the window does not show until the cover's OWN load finished
  // too — the first visible frame is the lock screen, so the session
  // underneath is never on screen, not even for one frame.
  let winShown = false;
  let lockReady = !browserLocked; // unlocked windows don't wait on a cover
  const showWhenReady = () => {
    if (winShown || !lockReady) return;
    winShown = true;
    clearTimeout(winShowFallback);
    if (st.win.isDestroyed()) return;
    // Bounds first, then show: ready-to-show can fire before the overlay's
    // did-finish-load hook (which does the deferred layout), and the very
    // first visible frame must already carry the tab in position.
    try { layout(st); } catch (err) { /* never block the show */ }
    try { st.win.show(); } catch (err) { /* window closed mid-load */ }
  };
  if (browserLocked && st.lockView && !st.lockView.webContents.isDestroyed()) {
    const lv = st.lockView.webContents;
    const coverReady = () => { lockReady = true; showWhenReady(); };
    if (lv.isLoading()) {
      lv.once('did-finish-load', coverReady);
      lv.once('did-fail-load', coverReady); // a failed cover still shows — the fallback window, never a stuck invisible one
    } else {
      coverReady();
    }
  }
  const winShowFallback = setTimeout(showWhenReady, browserLocked ? 3000 : 1500);
  st.overlay.webContents.once('ready-to-show', showWhenReady);
  st.overlay.webContents.once('did-finish-load', () => {
    showWhenReady();
    // The first tab is usually already loading (started above, in parallel
    // with the overlay). This is a safety net, plus the deferred work —
    // bounds and initial state push — that createTab skipped while the
    // overlay wasn't alive yet.
    if (!st.activeId) createTab(st, settings.homepage);
    layout(st);
    pushWinState(st);
    pushState(st);
  });

  // Handed back to callers that need the new window's state right away —
  // the tab tear-off hands its live tab over the moment this returns.
  return st;
}

// Downloads are tracked per session: entries from the private window stay
// in the in-memory list (the downloads page still shows them for this
// session) but are filtered out of everything written to disk.

// Downloads land in the user's chosen folder (Settings → Downloads →
// Location; empty string = the system's own Downloads folder, which is
// also Electron's default). With a custom folder set, the target path is
// assigned HERE so the file lands there without any save dialog — the way
// the mainstream browsers download silently into their configured
// directory. The name is de-duplicated the same way those browsers do it:
// report.pdf that already exists becomes report (1).pdf, report (2).pdf…
// A folder that vanished since it was chosen (unplugged drive, cleaned-up
// profile) silently falls back to the system default instead of failing
// every download.
function uniqueDownloadPath(dir, filename) {
  const safeName = String(filename || 'download').replace(/[\\/:*?"<>|]/g, '_');
  const ext = path.extname(safeName);
  const base = path.basename(safeName, ext);
  let candidate = path.join(dir, safeName);
  for (let i = 1; i < 1000; i++) {
    if (!fs.existsSync(candidate)) return candidate;
    candidate = path.join(dir, `${base} (${i})${ext}`);
  }
  return candidate;
}

// Per-site download folder rules — the matching is EXACT-HOST:
//   * a rule is stored under one host (e.g. "demo.sth.com");
//   * it fires ONLY when the download's host equals that host — never for
//     the parent domain (sth.com), never for another subdomain
//     (other.demo.sth.com), never for a look-alike (demo.sth.com.evil.io);
//   * the host is what matters, so every page on that host (any path)
//     counts as the same site — a rule cannot be scoped to a path.
// Each rule carries an enabled flag and is OFF by default: choosing a
// folder turns the rule on, the toggle turns it off without losing the
// folder. Stored values may be the new { folder, enabled } shape or a
// legacy plain path string (migrated on read); stored keys may be the old
// scheme origin ("https://example.com") — normalized to the bare host.

// One host, normalized: lowercase, scheme and path stripped when a URL was
// pasted, one leading "www." removed. Returns '' for anything that is not
// a plausible host, so a junk rule can never match.
function dlSiteKey(key) {
  let host = String(key || '').trim().toLowerCase();
  if (!host) return '';
  if (/^https?:\/\//i.test(host)) {
    try { host = new URL(host).hostname; } catch (e) { return ''; }
  } else {
    host = host.split(/[/?#]/)[0]; // tolerate pasted paths — host only
  }
  host = host.replace(/^www\./i, '').replace(/:\d+$/, '');
  return /^[a-z0-9.-]+$/.test(host) ? host : '';
}
// The exact host a download URL belongs to ('' for non-http(s) URLs).
function dlHostOf(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.hostname.toLowerCase().replace(/^www\./i, '');
  } catch (err) { return ''; }
}
// Read one stored rule (any legacy or current shape) into
// { folder, enabled } or null.
function dlSiteRuleValue(v) {
  if (typeof v === 'string' && v) return { folder: v, enabled: true }; // legacy: a path meant ON
  if (v && typeof v === 'object' && typeof v.folder === 'string' && v.folder) {
    return { folder: v.folder, enabled: v.enabled !== false };
  }
  return null;
}

// The folder ONE download goes to, in priority order:
//   1. the site's own folder — an ENABLED exact-host rule for the URL the
//      download came from (see above; the site's folder wins over the
//      global one);
//   2. the global custom folder (Settings → Downloads → Location);
//   3. nothing — Electron writes into the system's Downloads folder.
// A folder that no longer exists on disk is skipped the same way a vanished
// global folder is, so one stale rule can never strand its site's files.
function downloadFolderFor(url) {
  const host = dlHostOf(url);
  if (host) {
    const rules = (settings.siteDownloadFolders && typeof settings.siteDownloadFolders === 'object')
      ? settings.siteDownloadFolders : {};
    for (const [k, v] of Object.entries(rules)) {
      if (dlSiteKey(k) !== host) continue; // exact host ONLY — no suffix, no subdomain
      const rule = dlSiteRuleValue(v);
      if (!rule || rule.enabled === false || !rule.folder) continue;
      try { if (fs.existsSync(rule.folder)) return rule.folder; } catch (err) { /* stat failed — fall through */ }
    }
  }
  if (settings.downloadFolder) {
    try {
      if (fs.existsSync(settings.downloadFolder)) return settings.downloadFolder;
    } catch (err) { /* fall through to the system default */ }
  }
  return '';
}

// ---------------- Turbo downloads: the segmented multi-connection engine ----------------
//
// Electron's built-in download path is a single connection: one TCP stream
// per file, capped by that stream's window no matter how fat the pipe is.
// The engine below takes over eligible HTTP(S) downloads and fetches them
// as N parallel ranged requests (the aria2/IDM shape of an accelerated
// download), with the stability work layered on top:
//
//   * a fast ranged PROBE decides everything: only when the server supports
//     byte ranges AND a plain GET with the tab's own session cookies already
//     returned file bytes does the engine take over. POST-only endpoints,
//     auth quirks, forced-compression servers and HTML error pages never
//     reach the engine — they fall back to Electron's native path untouched;
//   * every connection carries its own retry budget with backoff and a
//     15-second stall watchdog (a hung socket is dropped and re-requested
//     from its own offset instead of blocking the file forever), and sends
//     If-Range so a file that changed mid-download is detected instead of
//     being spliced together from two different versions;
//   * an interrupted download keeps its partial bytes plus a sidecar file
//     (<savePath>.daybreak-dl.json) describing every segment; resume
//     (automatic, with a budget, and via the Resume button) continues from
//     exactly there — including across an app restart;
//   * completion is verified against the server's Content-Length before an
//     entry is allowed to read "Completed", so a truncated file can never
//     masquerade as a finished one.
//
// Connection count, split threshold, retry budget and speed cap are read
// live from settings (the Downloads page's Download settings section), so
// a change applies to the next download without a restart. Small files
// (below the split threshold), non-http(s) URLs and anything the probe
// doesn't fully trust keep using the native path, which gets its own
// auto-resume instrumentation below — the two paths write the same entry
// fields, so the UI is identical for both.
//
// Phase 1 of the download improvement plan adds on top, without touching
// the correctness machinery (resume, If-Range, the completion gate):
//   * stream-while-probing — Electron's item keeps streaming while the
//     probe decides, so the probe deadline stops being a start-up latency
//     floor (§5.1);
//   * a true Pause — flushes the chains, writes the sidecar, closes the
//     file, stops the sockets; Resume continues from the exact offsets
//     (Pause keeps bytes, Cancel deletes them) (§5.2);
//   * network-aware healing — a connectivity watcher holds live engines
//     offline without burning retry budget and resumes them the moment the
//     network is back (§5.3);
//   * per-download diagnostics — probe duration, time to first byte, live/
//     peak/average sockets, per-segment throughput, retry/stall/split
//     counts, surfaced on the downloads page and logged (§5.4);
//   * connection ramp-up — an experimental, default-off pacing that opens
//     half the budget and climbs only while aggregate throughput climbs
//     (§5.5).
//
// The enterprise-grade layer (this build, grounded in the open-source
// download managers — aria2, Free Download Manager, IDM, AB Download
// Manager) adds on top of all of it, without touching a single line of the
// correctness machinery above:
//   * a download QUEUE — downloadMaxParallel caps how many downloads run
//     at once; the rest park as "queued" and the pump promotes them FIFO
//     as slots free (aria2 --max-concurrent-downloads, the IDM/FDM/ABDM
//     queues). A queued download's probe decision is held and applied at
//     promotion, so it starts instantly with no second round trip;
//   * a TOTAL bandwidth cap — downloadGlobalCapKBps limits all running
//     downloads combined, split fairly between them and rebalanced every
//     250 ms as downloads start and finish (aria2 --max-overall-download-
//     limit, the IDM Speed Limiter);
//   * checksum verification — paste a published MD5 / SHA-1 / SHA-256 /
//     SHA-512 digest on any completed download and the engine streams the
//     file through it and records the verdict (aria2 --checksum, the FDM
//     verify action);
//   * a min-free-space guard — a download onto a disk that cannot hold it
//     fails at START with the reason instead of dying mid-stream (aria2's
//     free-space check);
//   * file pre-allocation — the file occupies its full size from the first
//     byte: no fragmentation from N parallel writers, a full disk surfaces
//     immediately (aria2 --file-allocation=trunc);
//   * congestion-aware retries — 429/502/503/504 are transient, retried
//     from the segment's own offset with the server's Retry-After hint
//     honored (capped), while real refusals (401/403/404…) stay fatal.

const fsp = fs.promises;
const DL_FLUSH_BYTES = 256 * 1024;   // buffered bytes before one positional write
const DL_STALL_MS = 8 * 1000;        // connection silent this long → drop and re-request
                                     // (10 s → 8 s: a zombie socket is re-dialed sooner after a
                                     // reconnect, trimming the resume gap)
const DL_FIRSTBYTE_MS = 7 * 1000;    // no response headers this long after dialing → drop and re-request
                                     // (10 s → 7 s: every dead dial used to burn ten seconds inside
                                     // the retry loop before the row showed anything)
const DL_TICK_MS = 500;              // progress / speed accounting cadence
const DL_DEAD_MS = 12 * 1000;        // engine-wide zero progress this long → probe the pipe and park as
                                     // Failed if it is really dead (the "stuck progressing with no
                                     // word of failure" report — see the watchdog in tick()).
                                     // Must stay ABOVE DL_FIRSTBYTE_MS so a slow first dial is never
                                     // mistaken for a dead network.
const DL_CARVE_MIN = 512 * 1024; // dynamic splitting: a piece must keep ≥ this many bytes when carved in half
                                 // (was 2 MB: the endgame tail — the last piece — could not split below that, so one
                                 // throttled connection crawled the final megabytes alone while the row already
                                 // READ as 100% (the percent rounds up). 512 KB keeps the floor at exactly
                                 // 2 × DL_FLUSH_BYTES, so the tail always starts beyond anything the old
                                 // stream still has buffered, and the last megabytes now attack on up to the
                                 // full connection budget instead of one socket.)
// Live controllers keyed by download entry id: the turbo engine's
// cancel/resume, the native controller's auto-resume bookkeeping, and the
// paused native item while the probe is deciding.
const dlControllers = new Map();
// Re-issued native downloads ("Retry" on an entry whose engine is long
// gone — e.g. after an app restart): url → entry, so the fresh
// will-download item is attached to the SAME history entry instead of
// adding a confusing near-duplicate row.
const dlReissue = new Map();

function dlCfg() {
  const clamp = (raw, lo, hi, fb) => {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fb;
  };
  return {
    accel: settings.downloadAccelerator !== false,
    connections: clamp(settings.downloadConnections, 1, 32, 16),
    splitMB: clamp(settings.downloadSplitThreshold, 1, 512, 1),
    retries: clamp(settings.downloadRetries, 1, 30, 8),
    capKBps: clamp(settings.downloadSpeedCap, 0, 1048576, 0),
    // Enterprise-grade (the aria2/IDM pair): how many downloads may run at
    // once (0 = unlimited; beyond the cap new downloads wait queued) and
    // the TOTAL bandwidth cap shared across every running download
    // (KB/s, 0 = unlimited). Both are read live everywhere, so a settings
    // change applies from the next download/queue event without a restart.
    maxParallel: clamp(settings.downloadMaxParallel, 0, 20, 0),
    globalCapKBps: clamp(settings.downloadGlobalCapKBps, 0, 1048576, 0),
    // Connection ramp-up (plan §5.5, experiment): default OFF — see the
    // settings normalization above.
    ramp: settings.downloadRampUp === true
  };
}

// ---- Enterprise-grade download management (grounded in aria2 / IDM / FDM /
// AB Download Manager practice) -------------------------------------------
//
// Three small helpers below power the three enterprise features:
//
//   * dlActiveDownloadCount() — how many downloads are RUNNING right now
//     (progressing or finishing, either engine). The queue's slot counter
//     and the global bandwidth cap's divisor both read this.
//   * dlQueuePump() — the queue pump. While downloadMaxParallel is set and
//     the active count is below it, parked "queued" entries are promoted in
//     their download's start order (the list is append-ordered, so this is
//     FIFO). The pump is called from the two downloads save helpers — the
//     choke point every state change flows through — so a slot freed by a
//     completion, a failure, a pause or a cancel promotes the next waiter
//     within the same tick, and the pump's own promotions (which save too)
//     are guarded against re-entering.
//   * dlEffectiveCapKBps() — the per-download throttle a turbo engine
//     should honor this instant: the user's own per-download cap, OR a fair
//     slice of the global cap when that is tighter (global ÷ running
//     downloads; an empty slot's share flows back to the rest). The engines
//     re-read this in their token refill every 250 ms, so the split
//     rebalances itself as downloads start and finish — no relaunch needed.
//
function dlActiveDownloadCount(excludeId) {
  let n = 0;
  for (const d of downloads) {
    if (d && d.id !== excludeId && (d.state === 'progressing' || d.state === 'finishing')) n++;
  }
  return n;
}

let dlPumpBusy = false;
function dlQueuePump() {
  if (dlPumpBusy) return;
  const limit = dlCfg().maxParallel;
  if (!(limit > 0)) return;
  dlPumpBusy = true;
  try {
    if (dlActiveDownloadCount() >= limit) return; // every slot taken — nothing to promote
    for (const d of downloads) {
      if (d.state !== 'queued') continue;
      const ctl = dlControllers.get(d.id);
      if (!ctl || !ctl.queued) {
        // A queued row whose controller is gone (a stale entry from a
        // restart that slipped past the startup normalization) must not
        // block the queue forever — park it honestly instead.
        d.state = 'interrupted';
        d.speed = 0;
        d.error = d.error || 'This download lost its queue slot.';
        d.resumable = !!d.savePath || /^https?:\/\//i.test(d.url || '');
        saveDownloadsNow();
        continue;
      }
      // ONE promotion per pump pass, deferred to the next tick: the
      // promotion itself flips states through its own save (which pumps
      // again), so the slot count is re-checked between promotions and
      // several slots freeing together hand out one slot each in order.
      // The deferral also guarantees the promotion runs AFTER the
      // will-download closure that built the queue controller has fully
      // initialized (its takeOver/settleNative/decide constants included).
      setImmediate(() => {
        try { if (d.state === 'queued') ctl.resume(); } catch (err) { /* the next pump tries again */ }
      });
      return;
    }
  } finally {
    dlPumpBusy = false;
  }
}

function dlEffectiveCapKBps() {
  const cfg = dlCfg();
  if (!(cfg.globalCapKBps > 0)) return cfg.capKBps;
  const running = Math.max(1, dlActiveDownloadCount());
  // The global budget split evenly; sub-KB/s precision is noise, so keep
  // integers (a 1 KB/s floor keeps the token bucket honest at absurd
  // download counts without ever EXCEEDING the global cap by a
  // meaningful amount).
  const share = Math.max(1, Math.floor(cfg.globalCapKBps / running));
  return cfg.capKBps > 0 ? Math.min(cfg.capKBps, share) : share;
}

// The min-free-space guard (aria2 refuses to start a download onto a disk
// that cannot hold it; so do the desktop download managers). Returns true
// whenever the answer cannot be TRUSTED — a platform without fs.statfs, a
// statfs failure, a path on another mount — so the guard can never block a
// download it does not understand. `needBytes` is compared against the
// space available to an unprivileged user (bavail), which is the number
// that matters for a browser writing into the user's own folders.
async function dlDiskFreeOk(dir, needBytes) {
  try {
    if (typeof fsp.statfs !== 'function') return true; // platform without statfs — never guess
    const st = await fsp.statfs(path.dirname(dir));
    const free = Number(st.bsize) * Number(st.bavail);
    if (!Number.isFinite(free)) return true;
    return free >= needBytes;
  } catch (err) {
    return true; // cannot know — the write path's own ENOSPC still reports honestly
  }
}

// File pre-allocation, the aria2 --file-allocation=trunc behavior: the file
// occupies its full size BEFORE the first byte is written. ftruncate extends
// with a hole (near-instant on every real filesystem), which (a) kills the
// fragmentation that N parallel positional writers would otherwise cause,
// (b) surfaces a full disk at START rather than mid-file, and (c) makes the
// file size in the file manager honest from the first second (the desktop
// download managers all do this). The received counters — not the file
// size — stay the truth of what is valid, so the hole is never mistaken for
// progress anywhere in the engine.
async function dlPreallocate(fh, total) {
  try { if (total > 0) await fh.truncate(total); } catch (err) { /* the writes still work */ }
}

// ---- The host-share dial governor (fair per-host connection sharing) ----
//
// Chromium's stock HTTP/1.1 socket pool allows 6 sockets per host and the
// switch above cannot raise it on stock builds. The engine's whole budget
// (up to 32 segments) therefore queues INSIDE that pool, and the pool serves
// its queue FIFO: a SECOND download targeting the same host — its probe, its
// first segments, even its native fallback — waits behind the first
// download's entire queued pile and sits at 0% until the first one fully
// drains (the "while one is stuck at a hundred percent, the other makes zero
// progress" report). The governor fixes the fairness without touching a
// single byte of the correctness machinery:
//
//   * every engine dials its ranged requests through a small per-engine slot
//     gate (withDialSlot / dialRelease) whose capacity is the download's
//     FAIR SHARE of the host: connections ÷ live engines on that host. One
//     download alone: the full budget, identical behavior to before. Two
//     downloads: half each, so the newcomer's probe and segments dial within
//     moments instead of minutes;
//   * when a new engine (or a probe) appears on a host, dlPumpHost SHRINKS
//     the established engines: their NEWEST requests are aborted first —
//     those are the ones sitting in the pool queue, not the sockets actually
//     streaming — so the established download keeps its live sockets while
//     its queue depth collapses and the newcomer gets its turn. An aborted
//     request re-dials through the gate as a `yielded` retry: no retry
//     budget burned, no backoff, no bytes lost;
//   * while a probe is pending on a host (every new download starts with
//     one), each engine there HALVES its share — the shrink drops the
//     engine's queued requests first, then its newest live ones, and every
//     dropped socket lands in the pool free for the probe, which is now
//     first in the pool's FIFO and dials within a round trip instead of
//     waiting for a whole segment range to finish. The window lasts only
//     the probe's round trip; the aborted sockets re-dial from their own
//     offsets, so not a byte is lost.
//
const dlHostEngines = new Map(); // host → Set of live turbo controllers
const dlProbePending = new Map(); // host → expiry timestamp of the pending probe window

// Live engines on one host, counting only those that can actually hold or
// want sockets right now (progressing/finishing; parked, failed and paused
// engines hold nothing and must not shrink anyone). Reuses the exact-host
// helper dlHostOf above (the site-folder one) — no second copy of it.
function dlPeersOn(host) {
  const set = dlHostEngines.get(host);
  if (!set) return 0;
  let n = 0;
  for (const c of set) {
    if (!c || c.cancelled || c.finishing) { set.delete(c); continue; }
    const st = c.entry ? c.entry.state : '';
    if (st === 'progressing' || st === 'finishing') n++;
  }
  return n;
}

// Re-balance every engine on a host: shrink the ones above their fair share
// (dropping their queued requests first, then live ones if needed) and let
// the ones below their share dial. Called whenever a request settles, an
// engine parks/finishes, or the probe window opens/closes.
function dlPumpHost(host) {
  if (!host) return;
  const set = dlHostEngines.get(host);
  if (!set) return;
  for (const c of set) {
    if (!c || c.cancelled || c.finishing) { set.delete(c); continue; }
    try {
      if (typeof c.shareCap === 'function' && typeof c.dialShrink === 'function') c.dialShrink(c.shareCap());
      if (typeof c.pumpDials === 'function') c.pumpDials();
    } catch (err) { /* the governor is best-effort — never take a download down */ }
  }
}

function dlHostRegister(host, ctl) {
  if (!host) return;
  let set = dlHostEngines.get(host);
  if (!set) { set = new Set(); dlHostEngines.set(host, set); }
  set.add(ctl);
  dlPumpHost(host); // the newcomer takes its share immediately
}

function dlHostLeave(host, ctl) {
  const set = dlHostEngines.get(host);
  if (set) { set.delete(ctl); if (!set.size) dlHostEngines.delete(host); }
  dlPumpHost(host); // the departed engine's share returns to the rest
}


// The ranged probe: a GET asking for the first two bytes of the file. A
// 206 answer with a parseable Content-Range proves both things the engine
// needs — byte ranges work, and a plain GET with the session's cookies
// returns the file itself. 200 means "no ranges here" (small or unsplit
// server); 4xx/5xx means the URL cannot be replayed as a GET at all. This
// promise NEVER rejects: every failure mode resolves as a probe miss,
// which simply means "let Electron have it".
function dlProbe(ses, url, referrer) {
  return new Promise((resolve) => {
    if (!/^https?:\/\//i.test(url)) {
      // blob:/data:/file:// downloads (canvas exports, saved media, local
      // files) have no ranged GET — the native path owns them.
      resolve({ ok: false, reason: 'not-http' });
      return;
    }
    let settled = false;
    let req = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { if (req) req.abort(); } catch (err) { /* already gone */ }
      resolve(result);
    };
    try {
      req = net.request({ url, method: 'GET', session: ses, useSessionCookies: true, redirect: 'follow' });
    } catch (err) {
      resolve({ ok: false, reason: 'probe-request' });
      return;
    }
    if (referrer) { try { req.setHeader('Referer', referrer); } catch (err) { /* cosmetic */ } }
    try {
      req.setHeader('Range', 'bytes=0-1');
      // The engine writes the raw response bytes to disk, so it must ask
      // for the identity encoding — if a server forces gzip/br anyway the
      // probe reports it and the download stays native (Electron decodes
      // for its own stream; we would not).
      req.setHeader('Accept-Encoding', 'identity');
    } catch (err) {
      resolve({ ok: false, reason: 'probe-headers' });
      return;
    }
    // A probe that hasn't answered in 8s describes a slow server, not a
    // broken one — native Electron handles those better than a blind
    // take-over would.
    const deadline = setTimeout(() => finish({ ok: false, reason: 'probe-slow' }), 8000);
    req.on('response', (inp) => {
      const st = inp.statusCode || 0;
      const h = inp.headers || {};
      if (st >= 400) { finish({ ok: false, reason: 'probe-status-' + st }); return; }
      const enc = String(h['content-encoding'] || 'identity').toLowerCase();
      if (enc && enc !== 'identity') { finish({ ok: false, reason: 'probe-encoded' }); return; }
      if (st === 206) {
        // "bytes 0-1/12345" → total size. An unparsable or "*" total means
        // the server's ranges are not trustworthy enough to split on.
        const cr = String(h['content-range'] || '');
        const m = cr.match(/bytes\s+\d+-\d+\/(\d+)/i);
        const total = m ? Number(m[1]) : -1;
        if (!(total > 0)) { finish({ ok: false, reason: 'probe-no-total' }); return; }
        finish({ ok: true, ranges: true, total, etag: h.etag || '', lastModified: h['last-modified'] || '' });
        return;
      }
      // Anything else (200 over a ranged GET, 3xx landing pages): full-body
      // stream → no ranges worth splitting on.
      const len = Number(h['content-length']);
      finish({ ok: true, ranges: false, total: Number.isFinite(len) && len > 0 ? len : -1 });
    });
    req.on('error', () => { finish({ ok: false, reason: 'probe-error' }); });
    try { req.end(); } catch (err) { finish({ ok: false, reason: 'probe-error' }); }
  });
}

// The engine itself. job = { ses, url, referrer, total, etag, lastModified,
// savePath, cfg }; restored (optional) = segment list from a sidecar file,
// which makes this launch a resume instead of a fresh start.
function dlTurbo(entry, job, restored) {
  const ctl = {
    job,
    entry,                 // the host-share governor reads entry.state live (dlPeersOn)
    segs: null,
    fh: null,              // FileHandle for positional writes
    reqs: new Set(),       // live net requests, aborted on cancel
    waiting: [],           // responses paused by the speed cap
    tokens: 0,             // speed-cap token bucket (bytes)
    refill: null,
    tickTimer: null,
    resumeTimer: null,
    sidecarTimer: null,
    cancelled: false,
    finishing: false,
    writeErr: null,
    lastBytes: 0,
    lastTick: Date.now(),
    // Dead-pipe watchdog bookkeeping: the moment the engine last saw byte
    // progress. Reset at every launch/resume; advanced in tick(). Zero
    // progress for DL_DEAD_MS while a socket should be streaming is what
    // trips the Failed-fast park (see tick()).
    lastProgressAt: Date.now(),
    lastProgressBytes: 0,
    // Loop-generation token. Every per-segment retry loop stamps the token
    // it was born with and dies the moment it no longer matches, so a
    // relaunched engine (auto-resume, a carve) can never leave an orphaned
    // loop streaming the same range alongside the new one — two writers on
    // one segment buffer would splice chunks together and corrupt the file.
    loopSeq: 0,
    // Phase 1 (§5.2): a deliberate Pause — chains flushed, sidecar written,
    // handle closed, sockets stopped — that keeps every byte. Resume reuses
    // the interrupted path's relaunch. Paused loops die on this flag.
    paused: false,
    // Phase 1 (§5.3): the offline flip parked this engine on purpose. A
    // failState racing the hold sees this and skips the budget/backoff —
    // the connectivity watcher owns the recovery.
    netHeld: false,
    // Phase 1 (§5.5): connection ramp-up target (0 = no ramping). A fresh
    // download with the experiment on opens half its budget and climbs to
    // this many connections while aggregate throughput keeps climbing.
    rampTarget: 0,
    rampCheck: 0,
    rampSpeed: 0,
    // Host-share dial governor (see the block above dlTurbo): how many of
    // this engine's ranged requests are allowed to be LIVE (dialing or
    // streaming) right now, and the FIFO of segment dials waiting for a
    // slot. The cap moves with the number of engines sharing the host and
    // with pending probes on it.
    inflight: 0,
    dialQueue: [],
    // Phase 1 (§5.4) diagnostics: sampled once per tick, mirrored onto the
    // entry as plain numbers for the downloads page's diagnostics line and
    // the one-line-per-download log entry.
    diag: {
      t0: Date.now(),
      probeMs: job.probeMs != null ? job.probeMs : null,
      ttfbMs: null,
      retries: 0,
      stalls: 0,
      splits: 0,
      socksLive: 0,
      socksPeak: 0,
      socksSum: 0,
      socksN: 0,
      slowBps: 0,
      medBps: 0
    }
  };
  const sidecarPath = job.savePath + '.daybreak-dl.json';
  const segSpan = (s) => s.end - s.start + 1;
  if (Array.isArray(restored) && restored.length) {
    ctl.segs = restored
      .filter((x) => Number.isFinite(x.s) && Number.isFinite(x.e) && Number.isFinite(x.r))
      .map((x) => ({ start: x.s, end: x.e, received: Math.max(0, Math.min(x.r, x.e - x.s + 1)), wn: 0, wb: Buffer.allocUnsafe(DL_FLUSH_BYTES), chain: Promise.resolve() }));
  }
  dlControllers.set(entry.id, ctl);
  // Host-share governor registration: this engine joins its host's pool and
  // every established engine there immediately re-shares (dlPumpHost inside
  // dlHostRegister shrinks them to make room).
  if (!job.host) job.host = dlHostOf(job.url);
  ctl.turbo = true;
  ctl.shareCap = shareCap;
  ctl.pumpDials = pumpDials;
  ctl.dialShrink = dialShrink;
  dlHostRegister(job.host, ctl);

  // ---- the dial gate ----
  // This engine's fair share of the host's socket pool right now: the
  // connection budget split across the live engines on the host. While a
  // probe is pending on the host, the share HALVES: the shrink eats the
  // engine's queued requests first, then its newest live ones — every
  // dropped socket lands in the pool free, and the probe (now first in the
  // pool's FIFO) dials within a round trip instead of waiting for a whole
  // segment range to finish. That wait was what kept the second download at
  // 0% for minutes; the halved share lasts only the probe's round trip and
  // the aborted sockets re-dial from their offsets (no bytes lost).
  function shareCap() {
    const total = Math.max(1, dlCfg().connections);
    const peers = Math.max(1, dlPeersOn(job.host));
    let cap = Math.max(1, Math.ceil(total / peers));
    if ((dlProbePending.get(job.host) || 0) > Date.now()) cap = Math.max(1, Math.ceil(cap / 2));
    return Math.min(cap, total);
  }
  // Grant queued dials while the engine is under its share. A granted
  // closure that dies at grant time (parked engine, stolen loop token)
  // returns its own slot through dialRelease; one that THROWS synchronously
  // has its slot returned here, so the count can never drift.
  function pumpDials() {
    const cap = shareCap();
    while ((ctl.inflight || 0) < cap && ctl.dialQueue.length) {
      const run = ctl.dialQueue.shift();
      ctl.inflight = (ctl.inflight || 0) + 1;
      try { run(); } catch (err) { dialRelease(); }
    }
  }
  // Called by the governor when this engine is above its share: abort the
  // NEWEST live requests first (they are the ones parked in the pool's FIFO
  // queue — the actually-streaming oldest sockets keep working). Each
  // aborted request's segment re-dials through the gate as a `yielded`
  // retry: no retry budget burned, no backoff, bytes keep.
  function dialShrink(cap) {
    if ((ctl.inflight || 0) <= cap) return;
    const arr = Array.from(ctl.reqs); // insertion order: oldest (streaming) first, newest (queued) last
    let surplus = ctl.inflight - cap;
    for (let i = arr.length - 1; i >= 0 && surplus > 0; i--) {
      const seg2 = arr[i].__dlSeg;
      if (!seg2 || !seg2.halt) continue;
      seg2.yielded = true;
      try { seg2.halt(); } catch (err) { /* socket already gone */ }
      surplus--;
    }
  }
  // Every ranged dial goes through here: queue the closure, then let the
  // pump grant it as soon as the engine is under its share.
  function withDialSlot(run) {
    ctl.dialQueue.push(run);
    pumpDials();
  }
  // A request settled (stream finished, failed or was yielded): return the
  // slot, then re-balance the whole host — peers waiting for their share
  // dial, peers above theirs shrink.
  function dialRelease() {
    ctl.inflight = Math.max(0, (ctl.inflight || 0) - 1);
    pumpDials();
    dlPumpHost(job.host);
  }

  function stopRequests() {
    for (const r of ctl.reqs) { try { r.abort(); } catch (err) { /* gone */ } }
    ctl.reqs.clear();
    ctl.waiting = [];
  }
  function stopRefill() {
    if (ctl.refill) { clearInterval(ctl.refill); ctl.refill = null; }
  }
  function closeFile() {
    const fh = ctl.fh;
    ctl.fh = null;
    if (fh) { try { fh.close().catch(() => {}); } catch (err) { /* gone */ } }
  }
  function dlReceived() {
    let sum = 0;
    for (const s of ctl.segs || []) sum += s.received + s.wn + (s.pend || 0);
    return sum;
  }

  // Positional write of one segment's buffer. The segment's `received`
  // counts bytes CONFIRMED on disk: it advances only after the FileHandle
  // write resolves, and `pend` tracks bytes queued-but-unwritten. This is
  // what makes resume honest — the sidecar snapshots `received`, so it can
  // never claim bytes the process would lose in a crash (the old code
  // counted buffered bytes too, and a resume after a restart skipped bytes
  // that had only ever lived in RAM, leaving a hole in the file). Writes
  // stay ordered through the per-segment chain; `pos` is computed at
  // execution time so a flush queued behind another one lands after it.
  function flushSeg(seg) {
    if (!seg.wn) return seg.chain;
    const data = Buffer.from(seg.wb.subarray(0, seg.wn));
    const count = seg.wn;
    seg.wn = 0;
    seg.pend = (seg.pend || 0) + count;
    seg.chain = seg.chain
      .then(() => {
        if (!ctl.fh) throw new Error('Download file was closed');
        const pos = seg.start + seg.received;
        return ctl.fh.write(data, 0, data.length, pos).then(() => {
          seg.received += count;
          seg.pend -= count;
        });
      })
      .catch((err) => {
        seg.pend = Math.max(0, (seg.pend || 0) - count); // the write is lost — stop claiming it
        if (!ctl.writeErr) ctl.writeErr = err;
        throw err;
      });
    return seg.chain;
  }

  // The sidecar is what makes a resume possible after an app restart: the
  // segment table, the URL the bytes came from and the validators (ETag /
  // Last-Modified) that let every later request notice a changed file.
  function writeSidecar(sync) {
    if (!ctl.segs) return;
    try {
      const payload = {
        v: 2, // sidecar format: `received` counts bytes confirmed on disk
        url: job.url,
        total: job.total,
        etag: job.etag || '',
        lastModified: job.lastModified || '',
        filename: entry.filename,
        timestamp: Date.now(),
        segs: ctl.segs.map((s) => ({ s: s.start, e: s.end, r: s.received }))
      };
      if (sync) {
        // State transitions (Pause, the offline hold) write the sidecar
        // synchronously: the moment the entry parks, its resume point must
        // already match what is on disk — no debounce window to crash into.
        fs.writeFileSync(sidecarPath, JSON.stringify(payload));
      } else {
        fs.writeFile(sidecarPath, JSON.stringify(payload), () => {});
      }
    } catch (err) { /* the sidecar is best-effort */ }
  }
  function writeSidecarSoon() {
    if (ctl.sidecarTimer) return;
    ctl.sidecarTimer = setTimeout(() => { ctl.sidecarTimer = null; writeSidecar(); }, 1000);
  }

  // ---- Phase 1 (§5.4) diagnostics: one sample per tick ----
  // Live sockets right now (every in-flight ranged request — the number
  // that shows whether the configured budget is actually parallel), the
  // peak and running average of that number (avg vs peak over a whole
  // download is what settles the per-host socket-ceiling hypothesis), and
  // per-segment throughput for this tick (median + slowest — the imbalance
  // signal the Phase 2 rebalancer will key on). Everything lands on the
  // entry as plain numbers, so the downloads page renders a diagnostics
  // line without knowing any of this machinery.
  function dlSampleDiag(dt) {
    const g = ctl.diag;
    g.socksLive = ctl.reqs.size;
    if (g.socksLive > g.socksPeak) g.socksPeak = g.socksLive;
    if (dt > 0) { g.socksSum += g.socksLive; g.socksN++; }
    const rates = [];
    for (const s of ctl.segs) {
      const finished = s.received >= segSpan(s);
      if (dt > 0 && !finished) {
        const delta = s.received - (s.lastDiag || 0);
        if (delta > 0) rates.push(delta / dt);
      }
      s.lastDiag = s.received;
    }
    if (rates.length) {
      rates.sort((a, b) => a - b);
      g.medBps = rates[Math.floor(rates.length / 2)];
      g.slowBps = rates[0];
    }
    entry.diag = {
      probeMs: g.probeMs,
      ttfbMs: g.ttfbMs,
      retries: g.retries,
      stalls: g.stalls,
      splits: g.splits,
      socks: g.socksLive,
      peak: g.socksPeak,
      avg: g.socksN ? Math.round((g.socksSum / g.socksN) * 10) / 10 : 0,
      slowBps: Math.round(g.slowBps),
      medBps: Math.round(g.medBps)
    };
  }

  // ---- Phase 1 (§5.5) connection ramp-up (experiment, default off) ----
  // With downloadRampUp on, a fresh download opened HALF its budget; this
  // step, every 2 s, adds one more connection while the aggregate speed is
  // still climbing (≥ +10% over the previous window). A window that fails
  // to grow ends the ramp: the server or the pipe is the ceiling, not the
  // connection count, and extra sockets would only add queue depth.
  // Budget, carve floor and split-safety rules are all the existing
  // carveFrom machinery — ramping just paces it.
  function dlRampStep(now) {
    if (!ctl.rampTarget || ctl.paused || ctl.cancelled || ctl.finishing) return;
    if (now - (ctl.rampCheck || 0) < 2000) return;
    const prev = ctl.rampSpeed || 0;
    const cur = entry.speed || 0;
    ctl.rampCheck = now;
    ctl.rampSpeed = cur;
    const active = ctl.segs.filter((s) => s.received < segSpan(s)).length;
    if (active >= ctl.rampTarget) { ctl.rampTarget = 0; return; } // fully ramped
    if (!prev || cur >= prev * 1.1) {
      // Ramp adds use the split rule's own per-piece floor (splitMB), not
      // the 2 MB endgame floor — otherwise medium files could never climb
      // past the halved initial split.
      carveFrom(Math.max(dlCfg().splitMB * 1024 * 1024, DL_FLUSH_BYTES * 2));
    }
    else ctl.rampTarget = active; // plateau — stop where we are
  }

  function tick() {
    if (!ctl.segs || ctl.cancelled || ctl.finishing || ctl.paused) return;
    const now = Date.now();
    const got = dlReceived();
    const dt = (now - ctl.lastTick) / 1000;
    if (dt > 0) {
      const inst = Math.max(0, got - ctl.lastBytes) / dt;
      entry.speed = entry.speed ? (entry.speed * 0.6 + inst * 0.4) : inst;
    }
    ctl.lastBytes = got;
    ctl.lastTick = now;
    if (got > ctl.lastProgressBytes) {
      ctl.lastProgressBytes = got;
      ctl.lastProgressAt = now;
      // Real byte progress resets the healing budgets: a download that is
      // moving again has earned a full set of auto-resumes for its NEXT
      // outage, and the backoff ladder restarts from its first step. An
      // engine that never gets bytes (a dead URL) keeps counting toward
      // the budget and settles as Failed.
      entry.autoResumes = 0;
      entry.reissues = 0;
    }
    entry.received = got;
    dlSampleDiag(dt);
    dlRampStep(now);
    // ---- Dead-pipe watchdog: show Failed fast when the internet dies ----
    // net.isOnline() can stay TRUE while the real route is dead (the router
    // is up but the WAN is down, a captive portal, a VPN tunnel that
    // dropped inside a still-connected socket). The offline flip never
    // fires, the per-socket stall watchdog needs its own silence window
    // per socket, and every retry then pays a dial deadline — the row sat
    // "progressing" with a frozen percentage for up to a minute with NO
    // word of failure (the report). So: if the WHOLE engine has received
    // zero bytes for DL_DEAD_MS while sockets should be streaming, park
    // the engine like the offline flip does — the row flips to Failed
    // with the reason within seconds, the probe-hold polls every 2 s and
    // auto-resumes the moment traffic actually flows, and the Continue /
    // Retry buttons are there immediately.
    if (now - ctl.lastProgressAt >= DL_DEAD_MS && !ctl.netHeld && !ctl.probeTimer && ctl.reqs.size > 0) {
      parkDeadPipe();
      return;
    }
    writeSidecarSoon();
    saveDownloads(); // debounced write + debounced broadcast
  }

  // The watchdog's park: the same controlled stop the offline flip takes
  // (netHold), but with an explicit no-internet reason on the row and the
  // probe-hold armed from THIS side — the engine is down because the pipe
  // measured dead, so recovery is the probe's job, not the retry ladder's.
  function parkDeadPipe() {
    if (ctl.cancelled || ctl.finishing || ctl.paused || ctl.netHeld) return;
    ctl.netHeld = true;
    stopRequests();
    stopRefill();
    if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
    for (const s of ctl.segs || []) { s.chain.catch(() => {}); } // settle queued flushes
    entry.received = ctl.segs ? ctl.segs.reduce((a, s) => a + s.received, 0) : entry.received;
    entry.state = 'interrupted';
    entry.error = 'No internet connection — it resumes automatically when the network is back.';
    entry.speed = 0;
    entry.resumable = true;
    writeSidecar(true);
    closeFile();
    saveDownloadsNow(); // the Failed label lands in every renderer immediately
    dlPumpHost(job.host); // this engine stopped holding sockets — peers take its share now
    startProbeHold();
  }

  function failState(msg) {
    if (ctl.cancelled || ctl.finishing) return;
    stopRequests();
    stopRefill();
    if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
    writeSidecar();
    closeFile();
    entry.state = 'interrupted';
    entry.error = msg || 'Download interrupted.';
    entry.speed = 0;
    entry.resumable = true;
    saveDownloadsNow(); // the Failed flip is broadcast immediately, not debounced
    dlPumpHost(job.host); // the engine is down — peers reclaim its host share
    // Automatic self-healing with a budget: a network drop (Wi-Fi blip,
    // tunnel reconnect, sleep/wake) resumes on its own before the entry
    // settles as Failed. Each resume cycle backs off exponentially — 2s,
    // 4s, 8s, 16s, then 15s caps — so a minutes-long outage rides out
    // without ever losing a byte: the partial file and sidecar stay on
    // disk, and every cycle re-opens and continues from exactly where the
    // segments stand. A manual Resume button remains for anything the
    // budget couldn't outlast.
    // The count is per ENGINE cycle, not per failing segment: every
    // segment exhausts its own budget during one outage and each of them
    // calls failState, but only the first schedules a cycle (the rest find
    // ctl.resumeTimer already pending) — 16 segments failing together must
    // not burn 16 cycles of the budget.
    // A network hold (the offline flip parked this engine on purpose) owns
    // the recovery: no budget burn, no backoff timer — the connectivity
    // watcher resumes the engine the moment the network is back (§5.3).
    // A full disk does not heal on its own — running the auto-resume ladder
    // against it would retry every couple of seconds and fail the same way
    // (the min-free-space guard refuses each relaunch). Settle the row as
    // Failed NOW with the reason; the user frees space and presses
    // Continue or Retry.
    const diskFatal = /not enough disk space/i.test(String(msg || ''));
    if (!ctl.resumeTimer && !ctl.netHeld && !diskFatal) {
      // Probe-hold (§5.3 follow-up): the OS flip said "online", the engine
      // resumed, and it fell straight over again — the classic Wi-Fi that
      // reassociated before its gateway was ready. Blind resumes here burn
      // the budget against a network that is still deaf, which is exactly
      // the "I reconnected and it took up to a minute to continue" report:
      // each failed cycle backed off 2s → 4s → 8s … If the failure is
      // network-shaped AND arrived seconds after a resume, park the engine
      // on a PROBE instead — a tiny ranged GET against the download's own
      // URL, retried every ~2 s without touching the budget, and the engine
      // resumes the moment one probe gets a real answer. The flap budget
      // stays intact for genuinely dead downloads.
      const msgS = String(msg || '');
      // Only NETWORK-shaped failures probe-hold. Fatal answers (a 4xx, the
      // file changed mid-download, a different byte range) and disk errors
      // must take the ordinary path — a probe would just answer "up" and
      // loop the same fatal answer forever.
      const fatalShape = /changed on the server|refused the download|different byte range|save the file|write the file|finalize the file/i.test(msgS);
      const netErr = !fatalShape && /stall|connection|network|socket|reset|closed|aborted|proxy|no response|dropped|dropping|timed?\s?out|ERR/i.test(msgS);
      const recentResume = !!ctl.lastResumeAt && (Date.now() - ctl.lastResumeAt < 20000);
      if (netErr && recentResume && (entry.autoResumes || 0) > 0) {
        ctl.netHeld = true;
        entry.error = 'Waiting for the network…';
        saveDownloadsNow(); // the Failed/Waiting flip is broadcast immediately
        startProbeHold();
        return;
      }
      entry.autoResumes = (entry.autoResumes || 0) + 1;
      saveDownloadsNow();
      const outerBudget = Math.max(12, job.cfg.retries * 2);
      if (entry.autoResumes <= outerBudget) {
        const delay = Math.min(2000 * Math.pow(2, entry.autoResumes - 1), 15000);
        ctl.resumeTimer = setTimeout(() => {
          ctl.resumeTimer = null;
          if (!ctl.cancelled && !ctl.finishing) ctl.resume();
        }, delay);
      }
    }
  }

  // The probe loop behind the probe-hold: every 2 s (1.5 s to the first
  // try), a ranged GET asks the download's own URL whether traffic flows.
  // Any HTTP answer below 500 means the pipe is back → resume from the
  // exact offsets. A 5-minute silence gives up and falls back to the
  // ordinary budgeted path (the user's Resume button always remains).
  function startProbeHold() {
    if (ctl.probeTimer || ctl.cancelled || ctl.finishing || ctl.paused) return;
    const t0 = Date.now();
    const probeOnce = () => {
      ctl.probeTimer = null;
      if (ctl.cancelled || ctl.finishing || ctl.paused || !ctl.netHeld) return;
      if (Date.now() - t0 > 5 * 60000) {
        // Five minutes of dead air: hand the entry back to the normal
        // auto-resume ladder so the budget still eventually settles it.
        ctl.netHeld = false;
        failState('The network stayed unreachable for too long.');
        return;
      }
      let req = null;
      let settled = false;
      const done = (up) => {
        if (settled) return;
        settled = true;
        if (req) { try { req.abort(); } catch (err) { /* gone */ } }
        if (up) {
          // Traffic confirmed — the same relaunch path everything uses.
          if (!ctl.cancelled && !ctl.finishing && !ctl.paused) ctl.resume();
        } else {
          ctl.probeTimer = setTimeout(probeOnce, 2000);
        }
      };
      try {
        req = net.request({ url: job.url, method: 'GET', session: job.ses, useSessionCookies: true, redirect: 'follow' });
      } catch (err) { ctl.probeTimer = setTimeout(probeOnce, 2000); return; }
      try { req.setHeader('Range', 'bytes=0-0'); req.setHeader('Accept-Encoding', 'identity'); } catch (err) { /* cosmetic */ }
      const deadline = setTimeout(() => done(false), 3500);
      req.on('response', (im) => {
        clearTimeout(deadline);
        done((im.statusCode || 0) > 0 && (im.statusCode || 0) < 500);
      });
      req.on('error', () => { clearTimeout(deadline); done(false); });
      try { req.end(); } catch (err) { clearTimeout(deadline); done(false); }
    };
    ctl.probeTimer = setTimeout(probeOnce, 1500);
  }

  // One ranged request streaming its piece into the scratch buffer. Any
  // non-206 answer is fatal for the whole download (a 200 means If-Range
  // rejected the validators — the file changed mid-flight — and 4xx means
  // the URL died); a short body, an exception or a stalled socket is
  // transient and the segment's retry loop re-requests from its offset.
  function streamSeg(seg) {
    return new Promise((resolve, reject) => {
      const span = segSpan(seg);
      const from = seg.start + seg.received;
      const myLoop = seg.loop; // the retry loop that owns this request
      let fin = false;
      let req = null;
      let inp = null;
      let lastData = Date.now();
      let watch = null;     // stall watchdog interval (assigned below)
      let respTimer = null; // dial deadline (assigned below)
      const done = (err) => {
        if (fin) return;
        fin = true;
        if (watch) clearInterval(watch);
        if (respTimer) clearTimeout(respTimer);
        seg.halt = null;
        if (req) { ctl.reqs.delete(req); try { req.abort(); } catch (e) { /* gone */ } }
        if (inp) { const i = ctl.waiting.indexOf(inp); if (i >= 0) ctl.waiting.splice(i, 1); }
        if (err) reject(err); else resolve();
      };
      // The carve/split hook: a segment being split has its live socket
      // aborted through here before its range is handed over to a new
      // segment, so the old stream can never write into the new one's
      // territory. Null whenever no request is in flight.
      seg.halt = () => done(new Error('Segment was split or restarted.'));
      try {
        req = net.request({ url: job.url, method: 'GET', session: job.ses, useSessionCookies: true, redirect: 'follow' });
      } catch (err) { done(err); return; }
      ctl.reqs.add(req);
      req.__dlSeg = seg; // the host-share governor aborts requests THROUGH their segment (see dialShrink)

      if (job.referrer) { try { req.setHeader('Referer', job.referrer); } catch (e) { /* cosmetic */ } }
      try {
        req.setHeader('Range', 'bytes=' + from + '-' + seg.end);
        req.setHeader('Accept-Encoding', 'identity');
        // If-Range: only send byte N-… if the file is still the one we
        // probed. A server that changed it answers 200 instead of 206 and
        // we detect the change instead of stitching two files together.
        if (job.etag) req.setHeader('If-Range', job.etag);
        else if (job.lastModified) req.setHeader('If-Range', job.lastModified);
      } catch (err) { done(err); return; }
      // Stall watchdog: a silent connection is dropped long before a human
      // would notice anything is wrong. Each hit is counted for the
      // diagnostics line (§5.4).
      watch = setInterval(() => {
        if (inp && ctl.waiting.includes(inp)) { lastData = Date.now(); return; } // paused by the cap, not stalled
        if (Date.now() - lastData > DL_STALL_MS) { ctl.diag.stalls++; done(new Error('Connection stalled')); }
      }, 4000);
      // Dial deadline: a request that never gets its response headers
      // (the network reconnected but the route is not ready, a black-holed
      // socket) used to sit until Chromium's own multi-minute connect
      // timeout — the whole "it resumed, but I waited forever" report.
      // Now the segment drops and re-requests within seconds.
      respTimer = setTimeout(() => {
        ctl.diag.stalls++;
        done(new Error('No response from the server'));
      }, DL_FIRSTBYTE_MS);
      req.on('response', (im) => {
        clearTimeout(respTimer); // headers arrived — the dial deadline is done
        inp = im;
        // A loop that lost its token (restarted or carved) must not open
        // another stream — the owner is already re-requesting this range.
        if (seg.loop !== myLoop) { done(new Error('Segment was restarted.')); return; }
        const st = im.statusCode || 0;
        if (st !== 206) {
          // Congestion answers are TRANSIENT, not fatal: 429 (rate limit)
          // and the 5xx gateway family (502/503/504) describe a busy
          // server or an overloaded middlebox, not a dead URL. aria2
          // treats 503 the same way and honors the Retry-After hint when
          // the server sends one; the desktop download managers retry
          // these answers from the segment's own offset. The segment's
          // retry loop re-requests with backoff inside the existing
          // budget (the hint steers that backoff below, capped at 60 s so
          // a hostile header cannot park a download forever). Every other
          // 4xx+ answer stays fatal.
          if (st === 429 || st === 502 || st === 503 || st === 504) {
            const ra = parseInt(String((im.headers || {})['retry-after'] || ''), 10);
            seg.retryAfterMs = (Number.isFinite(ra) && ra > 0) ? Math.min(ra * 1000, 60000) : 0;
            done(new Error('The server is busy (HTTP ' + st + ') — the segment retries with backoff.'));
            return;
          }
          const e = st >= 400
            ? new Error('The server refused the download (HTTP ' + st + ').')
            : new Error('The file changed on the server during the download.');
          done(e);
          return;
        }
        const cr = String((im.headers || {})['content-range'] || '');
        const m = cr.match(/bytes\s+(\d+)-(\d+)\/(\d+)/i);
        if (!m || Number(m[1]) !== from) {
          done(new Error('The server answered a different byte range than requested.'));
          return;
        }
        im.on('data', (chunk) => {
          lastData = Date.now();
          // Time to first byte (§5.4): the engine's start-up cost, measured
          // from the take-over — the number the stream-while-probing change
          // (§5.1) is judged by.
          if (ctl.diag.ttfbMs == null) ctl.diag.ttfbMs = Date.now() - ctl.diag.t0;
          // Token re-check before every write: after a carve the old socket
          // may deliver one straggler chunk — it must not land in the
          // buffer the new owner is already filling.
          if (seg.loop !== myLoop) { done(new Error('Segment was restarted.')); return; }
          if (ctl.writeErr) { done(ctl.writeErr); return; }
          // Speed cap: out of tokens → park the socket; the refill interval
          // wakes it (the watchdog treats parked sockets as alive).
          if (ctl.tokens <= 0) {
            ctl.waiting.push(im);
            try { im.pause(); } catch (e) { /* fine */ }
            return;
          }
          ctl.tokens = Math.max(0, ctl.tokens - chunk.length);
          // Deliver the chunk WHOLE, in buffer-sized pieces. The old code
          // copied min(chunk, room) bytes into the 256 KB scratch buffer
          // and advanced `wn` by the FULL chunk length — so one TCP chunk
          // larger than the buffer (fast LANs, local servers, HTTP/2
          // frames batched by the network stack) truncated the copy
          // silently while the byte counters still claimed the whole
          // chunk, leaving holes in the middle of the finished file that
          // only a checksum could find. Every piece is now copied at its
          // own offset and a flush frees the scratch buffer between
          // pieces; the span room is re-checked per piece, so a chunk
          // tail beyond the segment's end (a server over-sending its
          // ranged body) is dropped exactly as before.
          let at = 0;
          while (at < chunk.length) {
            const room = segSpan(seg) - seg.received - seg.wn - (seg.pend || 0);
            if (room <= 0) { done(new Error('Segment was split or restarted.')); return; }
            let take = Math.min(chunk.length - at, room, seg.wb.length - seg.wn);
            if (take <= 0) {
              // Scratch buffer full: flush it — the queued write
              // snapshots the buffer synchronously and frees it, so the
              // next loop iteration copies the next piece. (Flushing does
              // not change `room` — wn moves into pend — so when the span
              // room itself is the binding constraint, the piece takes
              // what is left and the chunk tail beyond the segment's end
              // is garbage, exactly like the old room-cap.)
              flushSeg(seg);
              take = Math.min(chunk.length - at, room, seg.wb.length - seg.wn);
              if (take <= 0) take = Math.min(chunk.length - at, room);
              if (take <= 0) { done(new Error('Segment was split or restarted.')); return; }
            }
            chunk.copy(seg.wb, seg.wn, at, at + take);
            seg.wn += take;
            at += take;
            if (seg.wn >= DL_FLUSH_BYTES) flushSeg(seg);
          }
          // Early end: this segment's LAST byte just landed in the buffer —
          // flush it and finish NOW instead of waiting for the socket's
          // 'end'. Servers that hold the connection open after the body
          // (keep-alive hangs, a stalled final packet) used to park the
          // last segment until the stall watchdog's whole silence window,
          // which was the tail of the "stuck at a hundred percent" report.
          // done() is idempotent, so the eventual 'end'/'error' is a no-op.
          if (seg.received + seg.wn + (seg.pend || 0) >= span) {
            flushSeg(seg).then(() => {
              if (seg.received >= span) done();
              else done(new Error('Connection closed early'));
            }).catch((err) => done(err));
            return;
          }
        });
        im.on('end', () => {
          flushSeg(seg).then(() => {
            if (seg.received >= span) done();
            else done(new Error('Connection closed early'));
          }).catch((err) => done(err));
        });
        im.on('error', (err) => done(err));
      });
      req.on('error', (err) => done(err));
      try { req.end(); } catch (err) { done(err); }
    });
  }

  function segDone() {
    if (ctl.segs.every((s) => s.received >= segSpan(s))) { complete(); return; }
    carveFrom();
  }

  // Dynamic file allocation, the IDM/aria2 endgame trick: whenever a piece
  // finishes while others are still running, the piece with the most bytes
  // left is split in half and its tail becomes a new segment on a fresh
  // connection. Connections that finished early stop idling on their share
  // of the bandwidth, servers that throttle per connection get re-attacked
  // with live sockets, and the endgame — one huge tail crawling alone while
  // the other connections sit finished — never happens. Splitting respects
  // the connection budget and only cuts pieces that keep at least
  // DL_CARVE_MIN bytes on both sides; the halved segment's loop token is
  // invalidated and its live socket aborted first (seg.halt), so the two
  // halves can never overlap or double-write.
  function carveFrom(minHalf) {
    if (ctl.cancelled || ctl.finishing || ctl.paused || !ctl.segs) return;
    const cfg = dlCfg();
    // The budget counts LIVE connections — a finished piece isn't using
    // one anymore, so its slot returns to the pool and a carve may take
    // it. Without this, a download split into exactly cfg.connections
    // pieces (the default shape) could never carve at all.
    // The ramping experiment (§5.5) may hold the ceiling below the user's
    // configured maximum while it watches the aggregate climb.
    const active = ctl.segs.filter((s) => s.received < segSpan(s)).length;
    if (active >= Math.min(cfg.connections, ctl.rampTarget || cfg.connections)) return;
    let best = null;
    let bestRem = 0;
    for (const s of ctl.segs) {
      const rem = s.end - (s.start + s.received) + 1;
      if (rem > bestRem) { bestRem = rem; best = s; }
    }
    // Piece floor: endgame carves keep DL_CARVE_MIN bytes per half (the
    // classic 2 MB tail guard); ramp-driven adds may go down to the SAME
    // per-piece minimum the initial split rule already accepts
    // (splitMB) — never below it, and always far above DL_FLUSH_BYTES, so
    // the tail still starts beyond anything the old stream has buffered.
    const floor = Math.max(DL_FLUSH_BYTES * 2, minHalf || DL_CARVE_MIN);
    if (!best || bestRem < floor * 2) return;
    // half ≥ DL_CARVE_MIN > DL_FLUSH_BYTES ≥ wn, so the tail always starts
    // beyond anything the old stream still has buffered.
    const half = Math.floor(bestRem / 2);
    const newStart = best.start + best.received + half;
    best.loop = ++ctl.loopSeq;      // kill the old retry loop's continuations
    if (best.halt) { try { best.halt(); } catch (err) { /* socket already gone */ } }
    const tail = { start: newStart, end: best.end, received: 0, wn: 0, wb: Buffer.allocUnsafe(DL_FLUSH_BYTES), chain: Promise.resolve() };
    best.end = newStart - 1;
    ctl.segs.push(tail);
    ctl.diag.splits++;
    entry.connections = ctl.segs.filter((s) => s.received < segSpan(s)).length;
    writeSidecar();
    runSeg(best);
    runSeg(tail);
  }

  async function complete() {
    if (ctl.finishing || ctl.cancelled) return;
    ctl.finishing = true;
    // Tell the UI NOW: every byte is counted and every socket is done, but
    // the file still has to be closed and verified. The row used to sit at
    // 100% with no word of what was happening — the "stuck at a hundred
    // percent" report — so it reads "Finishing…" until Completed lands.
    // The broadcast is immediate, not debounced: this flip IS the moment
    // the user is watching for.
    entry.state = 'finishing';
    entry.speed = 0;
    saveDownloadsNow();
    try {
      stopRequests();
      stopRefill();
      if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
      if (ctl.sidecarTimer) { clearTimeout(ctl.sidecarTimer); ctl.sidecarTimer = null; }
      await Promise.all(ctl.segs.map((s) => s.chain.catch((err) => { throw err; })));
      const got = dlReceived();
      if (job.total > 0 && got !== job.total) {
        // The server promised a size and delivered a different one — do NOT
        // bless a truncated or padded file as Completed. The partial bytes
        // and sidecar stay, so resume can finish the job.
        ctl.finishing = false;
        failState('Incomplete: received ' + got + ' of ' + job.total + ' bytes.');
        return;
      }
      closeFile();
      // Durability without the wait: every fh.write() had already resolved,
      // so the full byte count is in the OS page cache and any reader sees
      // the complete file. The old code fsynced the handle BEFORE flipping
      // the entry — seconds of silence on a large download while the disk
      // flushed megabytes — which was the other half of the stuck-at-100%
      // report. The entry completes now; a background fsync makes sure the
      // bytes also survive a power cut.
      entry.state = 'completed';
      entry.received = got;
      entry.total = job.total > 0 ? job.total : got;
      entry.speed = 0;
      entry.error = '';
      entry.resumable = false;
      entry.autoResumes = 0;
      // Final diagnostics snapshot for the entry (live sockets are done —
      // the aggregates stay as the download's record on the page).
      entry.diag = {
        probeMs: ctl.diag.probeMs,
        ttfbMs: ctl.diag.ttfbMs,
        retries: ctl.diag.retries,
        stalls: ctl.diag.stalls,
        splits: ctl.diag.splits,
        socks: 0,
        peak: ctl.diag.socksPeak,
        avg: ctl.diag.socksN ? Math.round((ctl.diag.socksSum / ctl.diag.socksN) * 10) / 10 : 0,
        slowBps: Math.round(ctl.diag.slowBps),
        medBps: Math.round(ctl.diag.medBps)
      };
      // Phase 1 (§5.4): one scoreboard line per finished download — every
      // later throughput claim in the improvement plan is checked against
      // lines like this one.
      const secs = Math.max(1, Math.round((Date.now() - ctl.diag.t0) / 1000));
      const mb = Math.round(got / 10485.76) / 100;
      console.log('[downloads] completed "' + entry.filename + '" — ' + mb + ' MB in ' + secs + 's' +
        ' (' + (Math.round((mb / secs) * 100) / 100) + ' MB/s avg), peak ' + ctl.diag.socksPeak + ' sockets, retries ' +
        ctl.diag.retries + ', stalls ' + ctl.diag.stalls + ', splits ' + ctl.diag.splits +
        (ctl.diag.probeMs != null ? ', probe ' + ctl.diag.probeMs + ' ms' : '') +
        (ctl.diag.ttfbMs != null ? ', first byte ' + ctl.diag.ttfbMs + ' ms' : ''));
      fs.unlink(sidecarPath, () => {});
      dlControllers.delete(entry.id);
      dlHostLeave(job.host, ctl); // the engine's host share returns to the others immediately
      saveDownloadsNow(); // Completed lands in every renderer this instant
      // The durability half of the completion split (see above): flush the
      // finished file to disk in the background, off the UI's critical path.
      fsp.open(job.savePath, 'r+')
        .then((fh2) => fh2.sync().catch(() => {}).then(() => fh2.close().catch(() => {})))
        .catch(() => { /* best effort — the page cache already holds the bytes */ });
    } catch (err) {
      ctl.finishing = false;
      failState('Could not finalize the file: ' + ((err && err.message) || 'unknown error'));
    }
  }

  // Per-segment retry loop: transient failures (short reads, resets,
  // stalls) re-request from the segment's own offset with backoff; fatal
  // answers or an exhausted budget fail the whole download into the
  // resume path above. Every dial goes through the host-share gate
  // (withDialSlot): a slot is taken for the length of one request and
  // returned the moment it settles, so the engine never queues requests
  // inside Chromium's per-host FIFO pool any deeper than its fair share —
  // that queue depth was exactly what starved the second download.
  function runSeg(seg) {
    const span = segSpan(seg);
    const maxAttempts = Math.max(1, job.cfg.retries);
    seg.yielded = false;
    const myLoop = ++ctl.loopSeq;
    seg.loop = myLoop;
    const dead = () => seg.loop !== myLoop || ctl.cancelled || ctl.finishing || ctl.paused || entry.state === 'interrupted' || entry.state === 'paused';
    // go(n): dial the segment's (n)th attempt. n=1 is the first request;
    // every retry after a transient failure passes n+1 and burns one step
    // of the per-segment budget, exactly like before.
    const go = (n) => {
      if (dead()) return;
      if (seg.received >= span) { segDone(); return; }
      if (n > maxAttempts) {
        failState('The download kept dropping after ' + maxAttempts + ' retries.');
        return;
      }
      if (n > 1) ctl.diag.retries++;
      withDialSlot(() => {
        // The slot was granted — but the loop may have died or lost its
        // token while it waited in the queue. Return the slot unused.
        if (dead()) { dialRelease(); return; }
        // Drop bytes that are still only in the scratch buffer: the retry
        // re-requests from the flushed offset, and a fresh stream writing
        // behind stale buffer content would misalign every position after
        // it. Unflushed bytes are simply re-downloaded — at most one
        // buffer's worth per failure.
        if (seg.wn) seg.wn = 0;
        streamSeg(seg).then(() => {
          dialRelease();
          if (seg.loop !== myLoop || ctl.paused || entry.state === 'interrupted' || entry.state === 'paused') return;
          if (seg.received >= span) segDone();
          else go(n + 1); // clean end short of the span: same budget burn as before
        }).catch((err) => {
          dialRelease();
          if (seg.loop !== myLoop || ctl.cancelled || ctl.finishing || ctl.paused || entry.state === 'interrupted' || entry.state === 'paused') return;
          // A governor yield (the host re-shared and this request was
          // dropped to make room): re-dial immediately — no budget burn,
          // no backoff, the abort was never the segment's fault.
          if (seg.yielded) { seg.yielded = false; go(n); return; }
          if (ctl.writeErr) {
            failState('Could not save the file: ' + (ctl.writeErr.message || 'write error'));
            return;
          }
          if (err && err.message && /refused the download|changed on the server|different byte range/.test(err.message)) {
            failState(err.message);
            return;
          }
          // Backoff: a Retry-After hint from a congestion answer (429 /
          // 502 / 503 / 504) steers the wait when it is longer than the
          // ladder step — the server asked for time, give it time (capped
          // at 60 s by the capture side). Without a hint the familiar
          // per-attempt ladder applies.
          const hintMs = seg.retryAfterMs || 0;
          seg.retryAfterMs = 0;
          const wait = hintMs > 0
            ? Math.min(Math.max(400 * n, hintMs), 60000)
            : Math.min(400 * n, 4000);
          setTimeout(() => go(n + 1), wait);
        });
      });
    };
    go(1);
  }

  async function launch(fresh) {
    try {
      if (ctl.cancelled || ctl.finishing) return;
      const cfg = dlCfg(); // live settings at every (re)launch
      job.cfg = cfg;
      // Throttle tokens: the user's per-download cap OR a fair slice of the
      // global bandwidth cap when that is tighter (dlEffectiveCapKBps
      // divides the global budget across the RUNNING downloads). The refill
      // interval below re-reads the effective cap every 250 ms, so the split
      // rebalances by itself as downloads start and finish — no relaunch.
      const capNow = dlEffectiveCapKBps();
      ctl.tokens = capNow > 0 ? capNow * 1024 : Infinity;
      if ((capNow > 0 || cfg.globalCapKBps > 0) && !ctl.refill) {
        ctl.refill = setInterval(() => {
          const liveCap = dlEffectiveCapKBps();
          if (!(liveCap > 0)) {
            // The caps were lifted while sockets are parked on the bucket:
            // release them, or they would wait for tokens that never come.
            ctl.tokens = Infinity;
            const waiting2 = ctl.waiting;
            ctl.waiting = [];
            for (const im of waiting2) { try { im.resume(); } catch (err) { /* gone */ } }
            return;
          }
          const cap = liveCap * 1024;
          ctl.tokens = Math.min(cap, ctl.tokens + cap / 4);
          const waiting = ctl.waiting;
          ctl.waiting = [];
          for (const im of waiting) { try { im.resume(); } catch (err) { /* gone */ } }
        }, 250);
      }
      const total = job.total;
      // ---- enterprise min-free-space guard (the aria2 --min-free-space
      // behavior) ----: refuse to start or resume onto a disk that cannot
      // hold the REMAINING bytes plus a working margin (sidecar churn,
      // filesystem overhead). Failing at byte 0 with the reason beats
      // failing at 97% after minutes of silent writing — and with
      // pre-allocation below it can never corrupt a file mid-way either.
      const remaining = Math.max(0, (total || 0) - dlReceived());
      if (remaining > 0) {
        const spaceOk = await dlDiskFreeOk(job.savePath, remaining + (16 * 1024 * 1024));
        if (!spaceOk) {
          failState('Not enough disk space to save the file — free some space, then press Continue or Retry.');
          return;
        }
      }
      // Splitting rule: only files at least `splitMB` big get more than one
      // connection, and the connection count is capped so every piece stays
      // at least that size (floor(total/splitMB)) and inside the user's
      // chosen maximum.
      let n = Math.min(cfg.connections, Math.max(1, Math.floor(total / (cfg.splitMB * 1024 * 1024))));
      if (!Number.isFinite(n) || n < 1) n = 1;
      // Connection ramp-up (§5.5, default off): a FRESH download with the
      // experiment enabled opens HALF its budget and climbs toward the full
      // n only while the aggregate keeps improving (dlRampStep). Restored
      // resumes never ramp — their segment table is already the shape the
      // first launch chose for them.
      if (fresh && cfg.ramp && n > 2) {
        ctl.rampTarget = n;
        n = Math.max(2, Math.ceil(n / 2));
      } else if (fresh) {
        ctl.rampTarget = 0;
      }
      if (fresh || !ctl.segs) {
        const base = Math.floor(total / n);
        ctl.segs = [];
        let at = 0;
        for (let i = 0; i < n; i++) {
          const end = i === n - 1 ? total - 1 : at + base - 1;
          ctl.segs.push({ start: at, end, received: 0, wn: 0, wb: Buffer.allocUnsafe(DL_FLUSH_BYTES), chain: Promise.resolve() });
          at = end + 1;
        }
      }
      if (fresh) {
        closeFile();
        ctl.fh = await fsp.open(job.savePath, 'w+');
        await dlPreallocate(ctl.fh, total);
      } else if (!ctl.fh) {
        try {
          ctl.fh = await fsp.open(job.savePath, 'r+');
          // Resume relaunch: extend a partial that lost bytes (external
          // cleanup, a smaller sidecar claim) up to the full size — the
          // received counters stay the truth of what is valid.
          await dlPreallocate(ctl.fh, total);
        } catch (err) {
          // The partial file vanished (cleaned up, moved, disk swapped):
          // start the bytes over with fresh segment offsets.
          ctl.fh = await fsp.open(job.savePath, 'w+');
          ctl.segs = null;
          const base = Math.floor(total / n);
          ctl.segs = [];
          let at = 0;
          for (let i = 0; i < n; i++) {
            const end = i === n - 1 ? total - 1 : at + base - 1;
            ctl.segs.push({ start: at, end, received: 0, wn: 0, wb: Buffer.allocUnsafe(DL_FLUSH_BYTES), chain: Promise.resolve() });
            at = end + 1;
          }
        }
      }
      entry.connections = ctl.segs.filter((s) => s.received < segSpan(s)).length;
      entry.total = total;
      entry.savePath = job.savePath;
      entry.state = 'progressing';
      entry.resumable = false;
      // A write error from the previous generation (most often a flush
      // landing after failState closed the file handle) must not poison
      // this one: the handle is freshly open, the disk may have recovered,
      // so the new loops start with a clean slate.
      ctl.writeErr = null;
      saveDownloadsNow(); // the resumed/started flip is broadcast immediately
      // Fresh grace window for the dead-pipe watchdog: byte progress is
      // re-anchored at every launch (fresh start, resume, probe recovery),
      // so a slow first dial is never mistaken for a dead network.
      ctl.lastProgressBytes = dlReceived();
      ctl.lastProgressAt = Date.now();
      if (!ctl.tickTimer) {
        ctl.lastBytes = dlReceived();
        ctl.lastTick = Date.now();
        ctl.tickTimer = setInterval(tick, DL_TICK_MS);
      }
      writeSidecarSoon();
      // A resume relaunch must start from a clean socket set: retry loops
      // from the failed generation may have re-opened requests during the
      // backoff window, and two streams on one segment would splice
      // responses together. Killing them here is safe — their loops lose
      // their token below the moment runSeg re-stamps each segment, and
      // every flushed byte stays on disk.
      stopRequests();
      for (const seg of ctl.segs) {
        if (seg.received >= segSpan(seg)) continue;
        runSeg(seg);
      }
      // This engine is live again (fresh start, resume, probe recovery) —
      // re-balance the host NOW so peers shrink to their share while this
      // one dials, instead of waiting for their next request to settle.
      dlPumpHost(job.host);
    } catch (err) {
      failState('Could not write the file: ' + ((err && err.message) || 'unknown error'));
    }
  }

  ctl.cancel = () => {
    if (ctl.cancelled) return;
    ctl.cancelled = true;
    if (ctl.resumeTimer) { clearTimeout(ctl.resumeTimer); ctl.resumeTimer = null; }
    if (ctl.probeTimer) { clearTimeout(ctl.probeTimer); ctl.probeTimer = null; }
    if (ctl.sidecarTimer) { clearTimeout(ctl.sidecarTimer); ctl.sidecarTimer = null; }
    if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
    stopRequests();
    stopRefill();
    closeFile();
    // Cancel means gone: the partial bytes and the sidecar are deleted so
    // the list stays honest (this is why Resume only exists for entries
    // that were interrupted, never for ones the user cancelled).
    fs.unlink(sidecarPath, () => {});
    fs.unlink(job.savePath, () => {});
    entry.state = 'cancelled';
    entry.received = 0;
    entry.speed = 0;
    entry.resumable = false;
    entry.error = '';
    dlControllers.delete(entry.id);
    dlHostLeave(job.host, ctl); // the engine's host share returns to the others immediately
    saveDownloadsNow(); // the row disappears everywhere immediately
  };
  ctl.resume = () => {
    if (ctl.cancelled || ctl.finishing) return;
    if (ctl.resumeTimer) { clearTimeout(ctl.resumeTimer); ctl.resumeTimer = null; }
    if (ctl.probeTimer) { clearTimeout(ctl.probeTimer); ctl.probeTimer = null; }
    // A resume from Pause or from the network hold clears those flags —
    // the engine owns itself again (a later failure budgets normally).
    ctl.paused = false;
    ctl.netHeld = false;
    // The probe-hold keys on this: a failure arriving seconds after the
    // resume is a network that is not actually ready, not a dead download.
    ctl.lastResumeAt = Date.now();
    ctl.rampCheck = 0;
    ctl.rampSpeed = 0;
    entry.state = 'progressing';
    entry.error = '';
    entry.resumable = false;
    entry.speed = 0;
    saveDownloadsNow(); // the back-to-progressing flip is broadcast immediately
    launch(false); // continue from exactly where the segments stand
  };

  // ---- Pause (plan §5.2): a deliberate stop that keeps every byte ----
  // Cancel means gone (partial + sidecar deleted, see ctl.cancel); Pause
  // means kept. Every in-flight request is aborted, the segment chains
  // settle, the sidecar is written NOW (not on the one-second debounce),
  // the file handle closes and the entry parks as "paused". Resume reuses
  // the exact relaunch path an interrupted download takes — from the
  // offsets the sidecar just confirmed. Paused loops die on ctl.paused /
  // the paused state check, so nothing keeps streaming behind the pause.
  ctl.pause = () => {
    if (ctl.cancelled || ctl.finishing || ctl.paused) return;
    ctl.paused = true;
    if (ctl.resumeTimer) { clearTimeout(ctl.resumeTimer); ctl.resumeTimer = null; }
    if (ctl.probeTimer) { clearTimeout(ctl.probeTimer); ctl.probeTimer = null; }
    if (ctl.sidecarTimer) { clearTimeout(ctl.sidecarTimer); ctl.sidecarTimer = null; }
    if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
    stopRequests();
    stopRefill();
    // Let pending per-segment chains settle: a flush queued when the pause
    // landed will find the handle closed and fail — swallow that here (the
    // bytes it carried are re-requested on resume) instead of leaving an
    // unhandled rejection behind.
    for (const s of ctl.segs || []) { s.chain.catch(() => {}); }
    // The row now shows the DISK-CONFIRMED count, not the last tick's
    // buffered figure — Pause is the honesty point of the byte budget.
    entry.received = ctl.segs ? ctl.segs.reduce((a, s) => a + s.received, 0) : entry.received;
    entry.state = 'paused';
    entry.speed = 0;
    entry.resumable = true;
    entry.error = '';
    writeSidecar(true);
    closeFile();
    saveDownloadsNow(); // the Paused flip is broadcast immediately
    dlPumpHost(job.host); // the paused engine holds nothing — peers take its share
  };

  // ---- Network hold (plan §5.3): the offline flip parks a live engine
  // WITHOUT burning any retry budget — no autoResumes increment, no
  // backoff timer, just a controlled stop with the sidecar written. The
  // connectivity watcher (dlNetFlip below) resumes the engine the moment
  // the network is back. A failState that races this hold (its sockets
  // dying underneath it) sees ctl.netHeld and skips the budget entirely.
  ctl.netHold = () => {
    if (ctl.cancelled || ctl.finishing || ctl.paused) return;
    if (entry.state !== 'progressing') return; // already down — its own path owns recovery
    ctl.netHeld = true;
    stopRequests();
    stopRefill();
    if (ctl.tickTimer) { clearInterval(ctl.tickTimer); ctl.tickTimer = null; }
    for (const s of ctl.segs || []) { s.chain.catch(() => {}); } // settle queued flushes — same as Pause
    entry.received = ctl.segs ? ctl.segs.reduce((a, s) => a + s.received, 0) : entry.received;
    entry.state = 'interrupted';
    entry.error = 'Waiting for the network…';
    entry.speed = 0;
    entry.resumable = true;
    writeSidecar(true);
    closeFile();
    saveDownloadsNow(); // the offline park is broadcast immediately
    dlPumpHost(job.host); // the held engine holds nothing — peers take its share
  };

  launch(!restored);
  return ctl;
}

// ---- Network-aware healing (plan §5.3) ----
//
// The auto-resume backoff (2 s → 15 s) rides out outages, but it waits out
// its timer blindly: a network that returns after one second still waits
// five. The watcher below makes healing event-driven. Chromium already
// tracks connectivity for every renderer (navigator.onLine) — net.isOnline()
// reads the same signal in the main process, polled once a second purely to
// catch the FLIP. On offline, live engines take a controlled hold that
// burns no retry budget; on online, every held or mid-backoff engine
// resumes at once. The per-entry auto-resume budget still counts each
// healing cycle, so a router flapping every few seconds cannot loop
// forever — it just settles as Failed with a Resume button, exactly as
// before. Sleep/wake gets the same instant-heal path via powerMonitor.
let dlNetUp = true;
let dlNetWatcher = null;
function dlNetFlip(up) {
  if (!up) {
    // Offline: park every live turbo engine deliberately. A held engine's
    // failState (its sockets dying underneath it) finds ctl.netHeld set and
    // skips the budget + backoff scheduling entirely. An engine already
    // mid-backoff is waiting to retry INTO the dead network — stop its
    // timer; the reconnect flip owns it now. Native items need no hold
    // here: their retry path checks dlNetUp and parks itself the same way.
    for (const d of downloads) {
      if (!d) continue;
      const ctl = dlControllers.get(d.id);
      if (!ctl) continue;
      if (d.state === 'progressing' && typeof ctl.netHold === 'function') ctl.netHold();
      else if (ctl.resumeTimer && d.state === 'interrupted') {
        // ADOPT the mid-backoff engine: its timer was aiming at a dead
        // network anyway. Clearing the timer used to be all this flip did —
        // and the reconnect flip below then saw "no timer, not held" and
        // left the entry parked as Failed until the user pressed Continue.
        // Marking the engine held (the same state the offline netHold
        // leaves) is what makes the reconnect flip own its recovery.
        clearTimeout(ctl.resumeTimer);
        ctl.resumeTimer = null;
        ctl.netHeld = true;
      }
    }
    saveDownloads();
    return;
  }
  // Online: instant healing. One count per outage either way — an engine
  // whose failState already budgeted during the drop (it left a timer
  // behind) is resumed WITHOUT a second increment; a held engine gets
  // exactly one here. Engines that failed for non-network reasons (no
  // timer, no hold) are not the watcher's call — the Resume button stays.
  const budget = Math.max(12, dlCfg().retries * 2);
  const nowTs = Date.now();
  let touched = false;
  for (const d of downloads) {
    if (!d || d.state !== 'interrupted') continue;
    const ctl = dlControllers.get(d.id);
    if (!ctl || ctl.cancelled || ctl.finishing) continue;
    const scheduled = !!ctl.resumeTimer;
    const held = ctl.netHeld === true;
    if (!scheduled && !held) continue;
    // A genuinely NEW outage deserves a fresh healing budget: an entry
    // whose last heal was more than 30 s ago starts this cycle with the
    // counter reset, so "the internet came back after a long drop" always
    // picks the download back up wherever it stopped. A flapping network
    // (heals seconds apart) keeps counting — the flap guard still settles
    // a truly dead URL as Failed with the manual Resume button.
    if (!scheduled && nowTs - (d.lastHealAt || 0) > 30000) d.autoResumes = 0;
    if (!scheduled) d.autoResumes = (d.autoResumes || 0) + 1;
    if ((d.autoResumes || 0) > budget) continue; // flap-storm guard — the Resume button remains
    d.lastHealAt = nowTs;
    touched = true;
    try {
      if (typeof ctl.resumeAuto === 'function') ctl.resumeAuto(); // native: budgeted auto path
      else ctl.resume(); // turbo: the same relaunch path everything else uses
    } catch (err) { /* the next poll or the user's Resume button */ }
  }
  if (touched) saveDownloads();
}
function dlStartNetWatcher() {
  if (dlNetWatcher) return;
  try { dlNetUp = net.isOnline(); } catch (err) { dlNetUp = true; }
  dlNetWatcher = setInterval(() => {
    let up;
    try { up = net.isOnline(); } catch (err) { return; }
    if (up !== dlNetUp) {
      dlNetUp = up;
      try { dlNetFlip(up); } catch (err) { /* never let the watcher take the app down */ }
    }
  }, 1000);
  // Wake from sleep: sockets died under the app while it was suspended.
  // Heal exactly like a reconnect (budgeted) instead of waiting out the
  // longest backoff step.
  try {
    powerMonitor.on('resume', () => {
      try { dlNetUp = net.isOnline(); } catch (err) { /* keep last known */ }
      try { dlNetFlip(true); } catch (err) { /* guarded */ }
    });
  } catch (err) { /* powerMonitor unavailable in this environment */ }
}

// The will-download path for one session (the default session and the
// private one get this handler separately). Every download first lands
// here; the probe then decides whether the turbo engine or the instrumented
// native path carries it.
function setupDownloadsFor(ses, priv) {
  dlStartNetWatcher(); // the §5.3 connectivity watcher starts once, idempotent
  ses.on('will-download', (_event, item, wc) => {
    // The page that started this download. Electron's DownloadItem has no
    // referrer API — the previous build called item.getReferrer() here,
    // which threw "TypeError: item.getReferrer is not a function" inside
    // the session event handler and killed the whole app (the OS-level
    // "A JavaScript error occurred in the main process" dialog) the moment
    // any download began. The initiating tab's own URL is what a Referer
    // would have been; read defensively so a missing or destroyed
    // webContents (re-issued downloads via ses.downloadURL, drag-out
    // saves) simply means no Referer, never a crash.
    let initiatorUrl = '';
    try {
      if (wc && !wc.isDestroyed() && typeof wc.getURL === 'function') initiatorUrl = wc.getURL() || '';
    } catch (err) { initiatorUrl = ''; }
    // Apply the resolved download folder before anything else — setSavePath
    // only takes effect until the download starts writing. The site's own
    // rule (Site settings) wins, then the global Location, then the system
    // default Downloads directory when neither is usable. The engine needs
    // a concrete path of its own, so when neither rule applies it mirrors
    // what Electron would have chosen (the system Downloads directory).
    // A re-issued download (Retry on an entry whose engine is gone, the
    // auto-heal's fresh re-request after a reconnect, the Resume button's
    // fall-through) reuses its history entry instead of adding a
    // near-duplicate row. It must be looked up BEFORE the save path is
    // picked: the fresh item writes into the entry's OWN path so the
    // partial bytes and the sidecar already on disk stay addressable — a
    // re-picked path ("file (1).zip", chosen only because the partial
    // file exists) used to orphan them, and the download resumed from 0%
    // (the "it resumes, but it starts from 0% again" report).
    let entry = dlReissue.get(item.getURL()) || null;
    // Restorable on-disk bytes? A v2 sidecar (the engine's own resume
    // table) or a bare native partial (Chromium writes sequentially, so
    // the prefix is the file's real head). While bytes are restorable the
    // item is PAUSED before it can write anything: stream-while-probing
    // would otherwise overwrite the very partial the resume needs. The
    // probe decides with the item held; every branch below either resumes
    // the item (native fresh) or cancels it (turbo, fresh or restored).
    let nativePaused = false; // the item paused on purpose — see above, and §5.2 below
    if (entry && entry.savePath) {
      let restorable = false;
      try {
        restorable = fs.existsSync(entry.savePath) &&
          (fs.existsSync(entry.savePath + '.daybreak-dl.json') || (entry.received || 0) > 0);
      } catch (err) { restorable = false; }
      if (restorable) { try { item.pause(); nativePaused = true; } catch (err) { /* streams anyway — the take-over unlink backstop */ } }
    }

    const targetDir = downloadFolderFor(item.getURL());
    let savePath = '';
    if (entry && entry.savePath) {
      // Continuity wins: reuse the interrupted download's own path (same
      // name, same folder) — never "file (1).zip".
      try {
        item.setSavePath(entry.savePath);
        savePath = entry.savePath;
      } catch (err) { savePath = ''; /* fall through to the normal pick below */ }
    }
    if (!savePath && targetDir) {
      try {
        savePath = uniqueDownloadPath(targetDir, item.getFilename());
        item.setSavePath(savePath);
      } catch (err) { savePath = ''; /* fall back to the system default directory */ }
    }
    if (!savePath) {
      try { savePath = uniqueDownloadPath(app.getPath('downloads'), item.getFilename()); } catch (err) { savePath = ''; }
    }

    if (entry) {
      dlReissue.delete(item.getURL());
      dlControllers.delete(entry.id);
      entry.filename = item.getFilename();
      entry.savePath = savePath || null;
      // The byte count stays the on-disk truth until the probe decides: a
      // restore seeds the engine from it; a fresh native stream overwrites
      // it as the new item reports progress. (Zeroing it here was the
      // other half of the restart-at-0% report.)
      entry.speed = 0;
      entry.state = 'progressing';
      entry.error = '';
      entry.resumable = false;
      entry.autoResumes = 0;
      entry.timestamp = Date.now();
      entry.diag = { probeMs: null, ttfbMs: null, retries: 0 };
    } else {
      entry = {
        id: randomUUID(),
        filename: item.getFilename(),
        url: item.getURL(),
        total: item.getTotalBytes(),
        received: 0,
        state: 'progressing',
        savePath: savePath || null,
        timestamp: Date.now(),
        priv: !!priv,
        speed: 0,
        connections: 0,
        resumable: false,
        error: '',
        autoResumes: 0,
        // Phase 1 (§5.4): both paths record the same core numbers — probe
        // duration, time to first byte and the retry count — while the
        // turbo engine adds the socket/segment aggregates on top.
        diag: { probeMs: null, ttfbMs: null, retries: 0 }
      };
      downloads.push(entry);
      if (downloads.length > DOWNLOADS_MAX) downloads = downloads.slice(downloads.length - DOWNLOADS_MAX);
      saveDownloads();
    }

    // ---- native instrumentation: progress, live speed, auto-resume ----
    // Runs either as the download's whole story (native path) or as the
    // holding pattern while the probe decides. Once the turbo engine takes
    // over, the native item is cancelled on purpose — its events are noise
    // from then on and MUST NOT drive this instrumentation: a cancelled
    // item's 'done' used to fall through into the retry loop and re-issue a
    // duplicate download right on top of the live turbo engine.
    let takenOver = false;
    let nativeRetries = 0;
    let nativeResuming = false;
    // The enterprise min-free-space guard (below) cancelled this item
    // because the disk cannot hold the file. Its verdict stands until the
    // user acts — no native auto-resume may fight it (every retry would
    // fail the same way, and a re-issue would loop the guard forever).
    let diskGuardHit = false;
    // nativePaused is declared ABOVE the re-issued branch (that path pauses
    // the item on purpose so stream-while-probing cannot overwrite the
    // partial bytes a restore needs); the user's deliberate Pause (§5.2)
    // sets the same flag below.
    let lastRec = entry.received;
    let lastTs = Date.now();
    const nativeFail = (msg) => {
      if (entry.state === 'cancelled' || entry.state === 'completed') return;
      recordItemValidators();
      entry.state = 'interrupted';
      entry.error = msg || 'Download interrupted.';
      entry.speed = 0;
      entry.resumable = true;
      saveDownloads();
    };
    const nativeRetry = () => {
      if (entry.state === 'cancelled' || entry.state === 'completed') return;
      if (nativePaused) return;
      if (diskGuardHit) return; // the disk guard owns this entry — no auto retry
      recordItemValidators();
      // Offline (plan §5.3): hold without burning any budget — no retry is
      // scheduled, the entry parks with its bytes until the connectivity
      // watcher resumes it the moment the network is back.
      if (!dlNetUp) {
        nativeController.netHeld = true;
        entry.state = 'interrupted';
        entry.error = 'Waiting for the network…';
        entry.speed = 0;
        entry.resumable = true;
        saveDownloads();
        return;
      }
      if (nativeResuming) return;
      if (nativeRetries >= dlCfg().retries) { nativeFail(); return; }
      nativeRetries++;
      if (entry.diag) entry.diag.retries = nativeRetries;
      nativeResuming = true;
      const backoff = Math.min(800 * nativeRetries, 4000);
      setTimeout(() => {
        nativeResuming = false;
        if (entry.state === 'cancelled' || entry.state === 'completed') return;
        try {
          if (item.canResume()) item.resume();
          else nativeReissue(true); // item dead beyond resume — re-request it fresh
        } catch (err) { nativeReissue(true); }
      }, backoff);
    };
    const nativeReissue = (auto) => {
      // The item is dead beyond resume; re-request the URL as a fresh
      // download attached to the same entry. The budget lives on the entry
      // itself (not this closure), because every reissue lands here with a
      // fresh item and a fresh closure — without it, a permanently dead
      // URL would re-request itself forever. Automatic reissues burn the
      // budget; a manual Resume (auto === false) resets it instead — the
      // user explicitly asked, so the engine gets a fresh set of tries.
      if (entry.state === 'cancelled' || entry.state === 'completed') return;
      if (auto) {
        const budget = Math.max(2, dlCfg().retries);
        entry.reissues = (entry.reissues || 0) + 1;
        if (entry.reissues > budget) {
          entry.reissues = 0;
          nativeFail('This download kept failing after several automatic restarts.');
          return;
        }
      } else {
        entry.reissues = 0;
      }
      try {
        dlReissue.set(entry.url, entry);
        ses.downloadURL(entry.url);
      } catch (err) { nativeFail('This download could not be restarted.'); }
    };
    const nativeController = {
      netHeld: false, // §5.3: set while the offline hold owns this entry
      cancel: () => {
        entry.state = 'cancelled';
        try { item.cancel(); } catch (err) { /* already done */ }
      },
      resume: () => {
        nativeController.netHeld = false;
        nativePaused = false; // a paused item resuming manually streams again
        try {
          if (item.canResume()) {
            entry.state = 'progressing';
            entry.error = '';
            entry.speed = 0;
            saveDownloads();
            item.resume();
          } else nativeReissue(false); // manual — resets the automatic budget
        } catch (err) { nativeReissue(false); }
      },
      // Pause (plan §5.2): Electron's own item pause keeps the partial on
      // disk; the existing Resume path continues it. Same rule as the
      // engine: Pause means kept, Cancel means gone.
      pause: () => {
        if (nativePaused) return;
        if (entry.state !== 'progressing') return;
        nativePaused = true;
        try { item.pause(); } catch (err) { /* item already stopped */ }
        entry.state = 'paused';
        entry.speed = 0;
        entry.error = '';
        entry.resumable = true;
        saveDownloads();
      },
      // Auto-heal (plan §5.3): the reconnect flip's entry point. Resumes
      // the item itself when it can; a dead item goes through the BUDGETED
      // automatic reissue — never the manual path, which resets the budget
      // and would let a flapping network loop forever.
      resumeAuto: () => {
        if (entry.state === 'cancelled' || entry.state === 'completed') return;
        nativeController.netHeld = false;
        nativePaused = false;
        try {
          if (item.canResume()) {
            entry.state = 'progressing';
            entry.error = '';
            entry.speed = 0;
            entry.resumable = false;
            saveDownloads();
            item.resume();
          } else nativeReissue(true);
        } catch (err) { nativeReissue(true); }
      }
    };
    dlControllers.set(entry.id, nativeController);
    item.on('updated', (_e2, state) => {
      if (takenOver) return; // the turbo engine owns this entry now
      if (nativePaused) return; // paused rows freeze on purpose (§5.2)
      if (entry.state === 'queued') return; // a queued row is frozen on purpose — the queue owns it
      if (entry.state === 'cancelled' || entry.state === 'completed') return;
      const rec = item.getReceivedBytes();
      const now = Date.now();
      const dt = now - lastTs;
      // Time to first byte (§5.4): the native path's start-up cost, from
      // entry creation to the first progress tick that carries bytes.
      if (entry.diag && entry.diag.ttfbMs == null && rec > 0) entry.diag.ttfbMs = now - entry.timestamp;
      if (dt > 300 && rec >= lastRec) {
        const inst = ((rec - lastRec) / dt) * 1000;
        entry.speed = entry.speed ? (entry.speed * 0.5 + inst * 0.5) : inst;
        lastRec = rec;
        lastTs = now;
      }
      entry.received = rec;
      if (state === 'interrupted') {
        // Network hiccup mid-flight: Electron keeps the partial file and
        // the item can resume — heal it automatically instead of surfacing
        // "Failed" for a download that recovers on its own.
        nativeRetry();
      } else {
        entry.state = 'progressing';
      }
      saveDownloads();
    });
    item.on('done', (_e2, state) => {
      if (takenOver) return; // the turbo engine owns this entry now
      // A QUEUED item reports 'done' only if its socket died while parked
      // (the item was paused, so 'completed' here is practically
      // impossible). Stay queued either way — promotion resumes the item,
      // or re-issues it fresh when it cannot resume; the queue pump owns
      // this entry until a slot opens.
      if (entry.state === 'queued') return;
      if (state === 'completed') {
        dlControllers.delete(entry.id);
        entry.state = 'completed';
        entry.savePath = item.getSavePath() || entry.savePath;
        entry.received = item.getReceivedBytes();
        entry.speed = 0;
        entry.error = '';
        entry.resumable = false;
        console.log('[downloads] completed "' + entry.filename + '" — native path' +
          (entry.diag && entry.diag.ttfbMs != null ? ', first byte ' + entry.diag.ttfbMs + ' ms' : '') +
          (entry.diag && entry.diag.retries ? ', retries ' + entry.diag.retries : ''));
        saveDownloads();
        return;
      }
      if (entry.state === 'cancelled') {
        dlControllers.delete(entry.id);
        // Cancel means gone: remove the partial the native download left.
        const p = item.getSavePath();
        if (p) fs.unlink(p, () => {});
        entry.received = 0;
        entry.speed = 0;
        saveDownloads();
        return;
      }
      if (nativeResuming) return; // a scheduled retry is already in flight
      nativeRetry();
    });

    // ---- the download queue (enterprise: aria2 --max-concurrent-downloads,
    // the IDM / FDM / AB Download Manager queues) ----
    // When downloadMaxParallel is set and every slot is taken, this download
    // parks as "queued": the item is paused immediately (it never writes
    // while it waits), the row reads Queued with a Start-now button, and the
    // queue pump (dlQueuePump, hooked into the downloads save helpers)
    // promotes waiters FIFO as slots free. The probe below still runs — the
    // decision it records is simply HELD (see decide) and applied at
    // promotion, so a promoted download starts instantly with no second
    // probe round trip. Queuing is soft for self-healing: an interrupted
    // download resuming on its own may momentarily exceed the limit, but a
    // NEW download never starts past it.
    let queueCtl = null;
    {
      const limit = dlCfg().maxParallel;
      // The count EXCLUDES this download itself: the handler already set it
      // "progressing" above, and a download must never queue behind itself.
      if (limit > 0 && dlActiveDownloadCount(entry.id) >= limit) {
        entry.state = 'queued';
        entry.error = 'Waiting for a free download slot…';
        entry.speed = 0;
        entry.resumable = true;
        saveDownloadsNow();
        try { item.pause(); } catch (err) { /* a few streamed bytes — the take-over truncates them */ }
        queueCtl = {
          queued: true,
          pending: null, // the probe's decision, held until a slot opens
          resume: () => {
            if (entry.state !== 'queued') return;
            entry.state = 'progressing';
            entry.error = '';
            entry.speed = 0;
            saveDownloadsNow();
            dlControllers.set(entry.id, nativeController);
            const pending = queueCtl.pending;
            queueCtl.pending = null;
            if (pending) {
              decide(pending.probe, pending.restoreSegs); // the gate is open — it runs now
            } else if (nativePaused && !dlCfg().accel) {
              // Turbo turned off while this waited: no probe will ever
              // decide the restore hold — release it exactly like the
              // accel-off branch below (fresh stream overwrites the
              // partial, sidecar with it).
              nativePaused = false;
              try { if (savePath) fs.unlink(savePath + '.daybreak-dl.json', () => {}); } catch (err) { /* cosmetic */ }
              try { item.resume(); } catch (err) { /* never paused */ }
            } else if (!nativePaused) {
              // Probe still in flight — stream-while-probing resumes here
              // exactly like a normal start; the decision lands when the
              // probe answers.
              try { item.resume(); } catch (err) { /* never paused */ }
            }
            // else: the restore hold owns the item and Turbo is on — the
            // probe lands shortly and decide() runs with the gate open.
          },
          pause: () => { /* already parked — the queue IS the pause */ },
          cancel: () => {
            entry.state = 'cancelled';
            entry.received = 0;
            entry.speed = 0;
            entry.resumable = false;
            entry.error = '';
            dlControllers.delete(entry.id);
            try { item.cancel(); } catch (err) { /* already stopped */ }
            if (savePath) {
              fs.unlink(savePath, () => {});
              fs.unlink(savePath + '.daybreak-dl.json', () => {});
            }
            saveDownloadsNow();
          }
        };
        dlControllers.set(entry.id, queueCtl);
      }
    }

    // ---- the enterprise min-free-space guard (native path) ----
    // The turbo engine runs the same check at every launch; this one fires
    // for downloads that will stay native (or are still deciding). A disk
    // that cannot hold the file fails the download at START with the reason
    // on the row instead of dying mid-stream minutes later.
    (async () => {
      try {
        const need = (typeof item.getTotalBytes === 'function') ? item.getTotalBytes() : 0;
        if (!(need > 0)) return;
        if (await dlDiskFreeOk(savePath || app.getPath('downloads'), need + (16 * 1024 * 1024))) return;
        diskGuardHit = true;
        try { item.cancel(); } catch (err) { /* already stopped */ }
        dlControllers.delete(entry.id); // the queue/native controller must not revive it
        if (entry.state === 'queued' || entry.state === 'progressing') {
          entry.state = 'interrupted';
          entry.error = 'Not enough disk space to save the file — free some space, then press Continue or Retry.';
          entry.speed = 0;
          entry.resumable = true;
          saveDownloadsNow();
        }
      } catch (err) { /* the guard never takes a download down */ }
    })();

    // ---- the take-over decision ----
    const cfg = dlCfg();
    if (!cfg.accel) {
      // Turbo off: there is no probe to resolve the restore hold — release
      // the item so the native download streams. Without byte ranges there
      // is nothing to resume into anyway, so the fresh stream overwrites
      // the partial from byte 0 at the SAME path; the sidecar it would
      // have restored from describes bytes this stream is rewriting.
      // A QUEUED download keeps its hold: the queue pump releases it at
      // promotion (see the queue controller above).
      if (nativePaused && !(queueCtl && entry.state === 'queued')) {
        nativePaused = false;
        try { if (savePath) fs.unlink(savePath + '.daybreak-dl.json', () => {}); } catch (err) { /* cosmetic */ }
        try { item.resume(); } catch (err) { /* never paused */ }
      }
      return; // native path, already instrumented
    }
    let settled = false;
    // Record the DownloadItem's own validators (ETag / Last-Modified) the
    // moment an item reports trouble: a later re-issue seeds the engine
    // from this entry's partial bytes ONLY when the fresh probe's
    // validators match what THIS item actually streamed (see
    // dlRestoreFor). Defensive calls — every Electron build in the wild
    // exposes both, but a missing one must never throw into the handler.
    const recordItemValidators = () => {
      try { if (typeof item.getETag === 'function') entry.dlETag = String(item.getETag() || ''); } catch (err) { /* cosmetic */ }
      try { if (typeof item.getLastModifiedTime === 'function') entry.dlLastModified = String(item.getLastModifiedTime() || ''); } catch (err) { /* cosmetic */ }
    };
    const settleNative = () => {
      if (settled) return;
      settled = true;
      if (entry.state === 'cancelled') { try { item.cancel(); } catch (err) { /* gone */ } return; }
      // Stream-while-probing (plan §5.1): the item was never held back, so
      // the bytes it streamed during the probe window are the download's
      // real first kilobytes — nothing to hand back. resume() stays as a
      // no-op safety net for any path that did pause the item — including
      // the restore hold: the probe missed (no byte ranges), so there is
      // nothing to resume into and the fresh native stream overwrites the
      // partial from byte 0 at the SAME path. The sidecar it would have
      // restored from describes bytes this stream is rewriting — delete
      // it, or a later Resume could graft stale segments onto a new file.
      if (nativePaused) {
        nativePaused = false;
        try { if (savePath) fs.unlink(savePath + '.daybreak-dl.json', () => {}); } catch (err) { /* cosmetic */ }
      }
      try { item.resume(); } catch (err) { /* was never paused */ }
    };
    const takeOver = (probe, restoreSegs) => {
      if (settled) return;
      settled = true;
      takenOver = true; // silence the native instrumentation from here on
      if (entry.state === 'cancelled') return;
      dlControllers.delete(entry.id); // the native controller is obsolete
      try { item.cancel(); } catch (err) { /* already stopped */ }
      if (restoreSegs) {
        // RESTORE: the bytes on disk are proven to belong to this exact
        // file (dlRestoreFor matched the sidecar's or the item's own
        // validators against the fresh probe) — keep every one of them.
        // The engine relaunches from the segment table instead of
        // truncating, so the download continues from exactly where it
        // stopped instead of restarting at 0% (the reconnect report).
        console.log('[downloads] turbo take-over (resume): "' + entry.filename + '" — ' +
          restoreSegs.reduce((a, s) => a + (Number(s.r) || 0), 0) + ' bytes carried over' +
          (probeMs != null ? ', probe ' + probeMs + ' ms' : ''));
        dlTurbo(entry, {
          ses,
          url: entry.url,
          referrer: initiatorUrl,
          total: probe.total,
          etag: probe.etag || '',
          lastModified: probe.lastModified || '',
          savePath,
          probeMs,
          cfg: dlCfg()
        }, restoreSegs);
        return;
      }
      // Fresh start: stream-while-probing leaves the probe window's
      // kilobytes in Electron's partial at the save path — clear it (and
      // any stale sidecar) so the engine starts clean; the engine's own
      // 'w+' open truncates as the backstop. The wasted bytes are the
      // probe round trip — the price of never holding the stream back.
      const partial = item.getSavePath();
      if (partial && partial !== savePath) fs.unlink(partial, () => {});
      fs.unlink(savePath, () => {});
      fs.unlink(savePath + '.daybreak-dl.json', () => {});
      console.log('[downloads] turbo take-over: "' + entry.filename + '" (' + probe.total + ' bytes' +
        (probeMs != null ? ', probe ' + probeMs + ' ms' : '') + ')');
      dlTurbo(entry, {
        ses,
        url: entry.url,
        referrer: initiatorUrl,
        total: probe.total,
        etag: probe.etag || '',
        lastModified: probe.lastModified || '',
        savePath,
        probeMs,
        cfg: dlCfg()
      });
    };
    // The one place every probe answer flows through. The queue gate lives
    // here: a QUEUED download records the decision and lets the queue pump
    // apply it at promotion (takeOver and settleNative both touch sockets
    // and the item — neither may run while the download waits in the
    // queue). The probeDeadline routes through here too, so a hung probe
    // falls back to native no matter which gate it sits behind.
    const decide = (probe, restoreSegs) => {
      if (settled) return;
      if (queueCtl && entry.state === 'queued') {
        queueCtl.pending = { probe, restoreSegs };
        return;
      }
      const cfg3 = dlCfg();
      const big = probe.total >= cfg3.splitMB * 1024 * 1024;
      if (probe.ok && probe.ranges && big) {
        // A re-issued download whose on-disk bytes pass the validator
        // check carries them into the engine; anything else starts clean.
        takeOver(probe, restoreSegs);
      }
      else {
        // The fallback line must read as a decision, not a crash report:
        // a probe that cannot complete (offline, hung host, blocked
        // request) is a perfectly healthy way to end up on the native
        // path, so transport-level probe misses say "probe unavailable"
        // instead of surfacing an error word. Status-based reasons
        // (probe-status-403 …) stay literal — they explain a real server
        // answer.
        const rawReason = probe.reason ||
          (probe.ranges ? 'below split threshold' : 'no byte ranges');
        const why = (rawReason === 'probe-error' || rawReason === 'probe-request' ||
                     rawReason === 'probe-headers' || rawReason === 'probe-slow' ||
                     rawReason === 'probe-deadline')
          ? 'probe unavailable — the native downloader keeps it moving'
          : rawReason;
        console.log('[downloads] native path (' + why + '): "' + entry.filename + '"');
        settleNative();
      }
    };
    // Stream-while-probing (plan §5.1): Electron's item KEEPS STREAMING
    // while the probe decides. The old code paused it here, which made the
    // probe deadline a start-up latency floor — a slow-responding host
    // stopped bytes for up to 9.5 s before the fallback even began. Now a
    // probe hit costs only the round trip's kilobytes (cancelled and
    // truncated on take-over); a probe miss continues the native stream
    // with nothing lost at all. The 9.5 s deadline stays purely as the
    // safety net for a hung probe. A re-issued download with restorable
    // bytes is the one exception — its item is held paused (above) so the
    // partial survives the probe window, and dlRestoreFor decides below
    // whether the take-over restores or restarts.
    const probeT0 = Date.now();
    let probeMs = null;
    // The probe-priority window: while THIS download's probe is unanswered,
    // every turbo engine already streaming from the same host gives up one
    // socket (shareCap drops by one and dlShrink drops a live request), so
    // the probe dials within a round trip instead of sitting behind whole
    // segment ranges in the pool's FIFO — the other half of the "the second
    // download makes zero progress" report. A QUEUED download skips the
    // window: a download that is not allowed to run yet must not steal
    // sockets from the ones that are.
    const probeHost = dlHostOf(entry.url);
    const probeGated = !!(queueCtl && entry.state === 'queued');
    if (!probeGated) {
      dlProbePending.set(probeHost, Date.now() + 12000);
      dlPumpHost(probeHost);
    }
    const probeDeadline = setTimeout(() => decide({ ok: false, reason: 'probe-deadline' }, null), 9500);
    dlProbe(ses, entry.url, initiatorUrl).then((probe) => {
      clearTimeout(probeDeadline);
      if (!probeGated) {
        dlProbePending.delete(probeHost);
        dlPumpHost(probeHost); // window closed — engines on this host re-expand
      }
      probeMs = Date.now() - probeT0;
      if (entry.diag) entry.diag.probeMs = probeMs;
      decide(probe, dlRestoreFor(entry, savePath, probe));
    });
  });
}

// The restore decision for a re-issued download (the auto-heal's fresh
// re-request after a reconnect, the Resume button's fall-through, Retry's
// engine-less re-request): can the bytes already on disk be PROVEN to
// belong to the file the fresh probe describes? Two sources:
//   * a v2 sidecar at the entry's own save path — the engine's own resume
//     table with the validators (ETag / Last-Modified) recorded from the
//     original probe;
//   * a bare native partial — Chromium writes sequentially, so the prefix
//     is the file's real head; the item's own validators (recorded when
//     the item reported trouble) are compared against the fresh probe's.
// A validator mismatch on either side, a URL or size mismatch, or a
// missing side all mean the file may have changed on the server — no
// restore, a fresh start is the safe answer. After the restore the
// engine's own If-Range header keeps guarding every ranged request.
function dlRestoreFor(entry, savePath, probe) {
  try {
    if (!entry || !savePath || !probe || !(probe.total > 0)) return null;
    if (!fs.existsSync(savePath)) return null;
    const sidecar = savePath + '.daybreak-dl.json';
    if (fs.existsSync(sidecar)) {
      const payload = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
      if (!(payload && payload.v === 2 && Array.isArray(payload.segs) && payload.segs.length && payload.total > 0)) return null;
      if (payload.total !== probe.total) return null; // a different file (or version) now sits at that URL
      if ((payload.url || entry.url) !== entry.url) return null;
      // Identity check on the strongest validator pair both sides know:
      // ETag first, Last-Modified as the fallback. When the server offers
      // no validators at all, the URL + total equality above is the same
      // trust the Resume button's own sidecar path extends (If-Range
      // guards every later request that does get a validator).
      const pe = probe.etag || '';
      const se = payload.etag || '';
      const pl = probe.lastModified || '';
      const sl = payload.lastModified || '';
      const same = (pe || se) ? (!!pe && !!se && pe === se)
        : ((pl || sl) ? (!!pl && !!sl && pl === sl) : true);
      if (!same) return null;
      return payload.segs;
    }
    // Bare native partial: no engine record of which bytes are valid —
    // trust the prefix only against the validators the item itself
    // reported. Nothing proves it → nothing is carried over.
    const keep = Math.min(Math.max(0, entry.received || 0), probe.total - 1);
    if (keep <= 0) return null;
    const pe = probe.etag || '';
    const se = entry.dlETag || '';
    const pl = probe.lastModified || '';
    const sl = entry.dlLastModified || '';
    const same = (pe || se) ? (!!pe && !!se && pe === se)
      : ((pl || sl) ? (!!pl && !!sl && pl === sl) : false);
    if (!same) return null;
    const st = fs.statSync(savePath);
    if (!(st.size >= keep)) return null; // fewer bytes than claimed are on disk
    // Segment shape: segment 0 is ALREADY complete (r = keep == its whole
    // span), segment 1 fetches the rest ranged. The engine's restored
    // machinery skips finished segments and streams the live one.
    return [{ s: 0, e: keep - 1, r: keep }, { s: keep, e: probe.total - 1, r: 0 }];
  } catch (err) { return null; }
}

// ---------------- saved pages (offline reading, 1.6.0) ----------------
//
// The site-info popup's "Save page" action captures the WHOLE page — DOM,
// images, stylesheets — into one self-contained MHTML file on disk
// (webContents.savePage, Chromium's own "Save as MHTML"). The file needs
// no network afterwards, so a saved article opens with zero connectivity.
// The index lives in saved-pages.json like every other store: { id, url,
// title, file, size, createdAt, priv }. Private-window saves work too but
// are marked priv and stay in memory only (the file itself is still
// written — a saved page is an explicit user artifact, not session data —
// while the LIST entry vanishes with the private session, mirroring how
// downloads behave).
// Opening a saved page loads its file:// path as a normal tab (the same
// road downloads:openInDaybreak uses), so it works offline, appears in
// history and can be bookmarked like any page. The site-info popup shows
// "Saved — available offline" with a Remove action when the CURRENT tab is
// a saved page (matched by file path inside the Saved Pages directory).

const SAVED_PAGES_DIR = path.join(app.getPath('userData'), 'Saved Pages');
let savedPages = loadJSON('saved-pages.json', []);
if (!Array.isArray(savedPages)) savedPages = [];
savedPages = savedPages.filter((s) => s && typeof s === 'object' && typeof s.id === 'string');
function saveSavedPages() {
  saveJSON('saved-pages.json', savedPages.filter((d) => !d.priv));
}
// savePages.json flushes debounced like the other stores — but a Remove
// must not leave a phantom row if the app quits right after, so removal
// saves immediately.
function savedPagesDirReady() {
  try { fs.mkdirSync(SAVED_PAGES_DIR, { recursive: true }); return true; } catch (e) { return false; }
}
function savedPageFilename(title) {
  const base = String(title || 'page').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'page';
  return base + ' - ' + Date.now().toString(36) + '.mhtml';
}
function savedPageForPath(p) {
  if (!p || typeof p !== 'string') return null;
  const lower = p.toLowerCase();
  return savedPages.find((s) => s.file && s.file.toLowerCase() === lower) || null;
}
ipcMain.handle('page:saveOffline', async (e) => {
  const st = stateFromSender(e.sender);
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to save from.' };
  const tab = [...st.tabs.values()].find((t) => t.view && !t.view.webContents.isDestroyed() && t.view.webContents === e.sender)
    || st.tabs.get(st.activeId);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'No page to save.' };
  const wc = tab.view.webContents;
  let url = '';
  try { url = wc.getURL(); } catch (err) { /* gone */ }
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Only web pages (http/https) can be saved for offline use.' };
  // One saved copy per source URL: saving again refreshes the existing
  // entry instead of piling up near-identical files.
  const existing = savedPages.find((s) => s.url === url && !s.priv);
  if (existing) {
    try { fs.rmSync(existing.file, { force: true }); } catch (err) { /* file already gone */ }
  }
  if (!savedPagesDirReady()) return { ok: false, error: 'The Saved Pages folder could not be created.' };
  let title = '';
  try { title = wc.getTitle(); } catch (err) { /* cosmetic */ }
  const entry = {
    id: randomUUID(),
    url,
    title: String(title || 'Saved page').slice(0, 300),
    file: path.join(SAVED_PAGES_DIR, savedPageFilename(title)),
    size: 0,
    createdAt: Date.now(),
    priv: !!st.priv
  };
  try {
    await wc.savePage(entry.file, 'MHTML');
    entry.size = (() => { try { return fs.statSync(entry.file).size; } catch (err) { return 0; } })();
  } catch (err) {
    try { fs.rmSync(entry.file, { force: true }); } catch (e2) { /* nothing to clean */ }
    return { ok: false, error: (err && err.message) || 'The page could not be saved.' };
  }
  if (existing) {
    // A re-save refreshes the existing row in place (the old file was
    // already deleted above) instead of piling up near-identical entries.
    existing.file = entry.file;
    existing.size = entry.size;
    existing.createdAt = entry.createdAt;
    existing.title = entry.title;
    saveSavedPages();
    broadcastStoreDebounced('savedpages');
    return { ok: true, id: existing.id, title: existing.title, refreshed: true };
  }
  savedPages.unshift(entry);
  saveSavedPages();
  broadcastStoreDebounced('savedpages');
  return { ok: true, id: entry.id, title: entry.title };
});
ipcMain.handle('page:savedList', () => ({
  dir: SAVED_PAGES_DIR,
  items: savedPages.map((s) => ({ id: s.id, url: s.url, title: s.title, size: s.size, createdAt: s.createdAt }))
}));
ipcMain.handle('page:savedRemove', (_e, id) => {
  const entry = savedPages.find((s) => s.id === id);
  if (!entry) return { ok: false, error: 'Unknown saved page.' };
  try { fs.rmSync(entry.file, { force: true }); } catch (err) { /* already gone */ }
  savedPages = savedPages.filter((s) => s.id !== id);
  saveSavedPages();
  broadcastStoreDebounced('savedpages');
  return { ok: true };
});
ipcMain.handle('page:savedOpen', (e, id) => {
  const entry = savedPages.find((s) => s.id === id);
  if (!entry) return { ok: false, error: 'Unknown saved page.' };
  try {
    if (!fs.existsSync(entry.file)) return { ok: false, error: 'The saved file is no longer on disk.' };
    const st = stateFromSender(e.sender);
    if (!st || !winAlive(st)) return { ok: false, error: 'No window to open the page in.' };
    createTab(st, pathToFileURL(entry.file).href);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Could not open the saved page.' };
  }
});

// Update a saved page from its live source — the Saved pages manager's
// Update button. The old copy is a snapshot of the day it was captured; this
// re-fetches the entry's URL and replaces the MHTML in place (same entry id,
// same row, new file + size + capture date). The fetch runs in a throwaway
// OFFSCREEN WebContentsView that is never attached to a window and never
// becomes a tab: load → settle (async images) → savePage → destroy. One
// update per entry at a time; the previous file is deleted only AFTER the
// new copy is safely on disk, so a failed update never loses the old one.
const savedUpdating = new Set();
ipcMain.handle('page:savedUpdate', async (_e, id) => {
  const entry = savedPages.find((s) => s.id === id);
  if (!entry) return { ok: false, error: 'Unknown saved page.' };
  if (!/^https?:\/\//i.test(entry.url)) return { ok: false, error: 'Only web pages (http/https) can be updated.' };
  if (savedUpdating.has(id)) return { ok: false, error: 'This page is already being updated.' };
  if (!savedPagesDirReady()) return { ok: false, error: 'The Saved Pages folder could not be created.' };
  savedUpdating.add(id);
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // A private-window save rides the same in-memory session it was born
      // in; a normal save uses the default (persistent) session — mirrors
      // the save itself, cookies and all.
      partition: entry.priv ? PRIVATE_PARTITION : undefined,
      // Nothing paints here (the view is unattached), so background
      // throttling would only slow the fetch down for no reason.
      backgroundThrottling: false
    }
  });
  let verdict = null;
  let done = null;
  let guard = null;
  try {
    const wc = view.webContents;
    const settled = new Promise((res) => { done = res; });
    wc.on('did-finish-load', () => { setTimeout(() => done('ok'), 1200); }); // let async images land before the capture
    wc.on('did-fail-load', (_ev, code, desc, _url, isMainFrame) => {
      // -3 (Aborted) is also fired for superseded loads in a redirect chain —
      // the loadURL promise below owns the real verdict for those.
      if (isMainFrame && code !== -3) done('fail:' + desc);
    });
    wc.loadURL(entry.url).catch((err) => done('fail:' + ((err && err.message) || 'load error')));
    guard = setTimeout(() => done('timeout'), 45000); // a page that never settles still saves what loaded
    verdict = await settled;
    if (verdict.startsWith('fail:')) return { ok: false, error: 'The page could not be loaded (' + verdict.slice(5) + ').' };
    let title = '';
    try { title = wc.getTitle(); } catch (err) { /* cosmetic */ }
    const fresh = {
      id: entry.id,
      url: entry.url,
      title: String(title || entry.title || 'Saved page').slice(0, 300),
      file: path.join(SAVED_PAGES_DIR, savedPageFilename(title || entry.title)),
      size: 0,
      createdAt: Date.now(),
      priv: entry.priv
    };
    await wc.savePage(fresh.file, 'MHTML');
    fresh.size = (() => { try { return fs.statSync(fresh.file).size; } catch (err) { return 0; } })();
    // New copy is on disk — only now retire the old file and swap the row.
    try { fs.rmSync(entry.file, { force: true }); } catch (err) { /* old copy already gone */ }
    entry.file = fresh.file;
    entry.size = fresh.size;
    entry.createdAt = fresh.createdAt;
    entry.title = fresh.title;
    saveSavedPages();
    broadcastStoreDebounced('savedpages');
    return { ok: true, id: entry.id, title: entry.title };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'The page could not be updated.' };
  } finally {
    savedUpdating.delete(id);
    clearTimeout(guard);
    if (done) { try { done('done'); } catch (e2) { /* promise already settled */ } }
    try { if (view.webContents && !view.webContents.isDestroyed()) view.webContents.close(); } catch (e2) { /* already gone */ }
  }
});

// ---------------- screenshots (daybreak://screenshot, 1.6.0) ----------------
//
// The Screenshot app: capture the page in front of you (the visible area, the
// WHOLE scrollable page, or the whole Daybreak window including its chrome),
// edit it (crop, pen, highlighter, eraser, undo/redo, rotate), then keep it —
// every shot lands in the Screenshots folder next to the profile and its
// index rides screenshots.json, so the gallery survives restarts. Shots are
// renamed, deleted, opened, copied and revealed from the gallery, which shows
// them as blocks (grid) or rows (list). The images themselves are served to
// the gallery through the gated daybreak://shotimg route — only files named
// by an index entry can ever be read, so no URL can probe arbitrary files.

const SCREENSHOTS_DIR = path.join(app.getPath('userData'), 'Screenshots');
let shots = loadJSON('screenshots.json', []);
if (!Array.isArray(shots)) shots = [];
shots = shots.filter((s) => s && typeof s === 'object' && typeof s.id === 'string');
function saveShots() {
  saveJSON('screenshots.json', shots.filter((d) => !d.priv));
}
function shotsDirReady() {
  try { fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true }); return true; } catch (e) { return false; }
}
function shotFilename(title) {
  const base = String(title || 'Screenshot').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Screenshot';
  return base + ' - ' + Date.now().toString(36) + randomInt(1000, 9999).toString(36) + '.png';
}
function shotEntryByName(name) {
  if (!name || typeof name !== 'string') return null;
  const lower = path.basename(String(name)).toLowerCase();
  return shots.find((s) => s.file && path.basename(s.file).toLowerCase() === lower) || null;
}

// Every capture await below is raced against this timeout. A capture that
// cannot produce pixels (an occluded view the compositor refuses to paint,
// a renderer wedged mid-frame, a hidden window) used to leave the shot:take
// promise pending FOREVER — the Screenshot app's button just sat there: no
// toast, no editor, nothing happening. Bounded waits plus the CDP fallback
// make every path terminate: pixels come back, or the page gets an honest
// error message. Nothing hangs.
const SHOT_CAPTURE_TIMEOUT = 2200;
function shotSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function timed(promise, ms) {
  return Promise.race([
    Promise.resolve(promise),
    new Promise((res) => setTimeout(() => res(null), ms || SHOT_CAPTURE_TIMEOUT)),
  ]).catch(() => null);
}

// The CDP frame grab. Page.captureScreenshot asks the compositor for a frame
// directly — it does NOT need the view to be visibly painting — so it is the
// primary capture for every surface that is not in front of the user
// (background tabs, a hidden window, an occluded view) and the fallback for
// those that are. Detached in every path: the session is borrowed for one
// shot and nothing else.
async function cdpShot(wc, opts) {
  const o = opts || {};
  let attached = false;
  try {
    wc.debugger.attach('1.3');
    attached = true;
    const out = await timed(wc.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: !!o.beyond,
      clip: o.clip || undefined
    }), SHOT_CAPTURE_TIMEOUT + 800);
    if (!out || !out.data) return null;
    const buf = Buffer.from(out.data, 'base64');
    return buf.length ? buf : null;
  } catch (e) {
    return null;
  } finally {
    if (attached) { try { wc.debugger.detach(); } catch (e) { /* already gone */ } }
  }
}

// The compositor frame grab, through CDP screencast. Unlike
// Page.captureScreenshot — which answers "Compositing surface not
// initialized or has zero size" for a view that is not being composited —
// screencast asks the renderer to PRODUCE frames, and with background
// throttling disabled (the caller turns it off before this runs) a covered
// view keeps producing them. This is the fallback that reads a background
// tab's pixels while the tab stays exactly where it is.
async function cdpScreencastShot(wc) {
  let attached = false;
  try {
    wc.debugger.attach('1.3');
    attached = true;
    const frame = await new Promise((resolve) => {
      let done = false;
      const finish = (buf) => {
        if (done) return;
        done = true;
        try { wc.debugger.removeListener('message', onMsg); } catch (e) { /* already detached */ }
        resolve(buf && buf.length ? buf : null);
      };
      const onMsg = (_ev, method, params) => {
        if (done || method !== 'Page.screencastFrame' || !params) return;
        try { wc.debugger.sendCommand('Page.screencastFrameAck', { sessionId: params.metadata && params.metadata.sessionId }).catch(() => {}); } catch (e) { /* ack is cosmetic */ }
        try { finish(Buffer.from(params.data, 'base64')); } catch (e) { finish(null); }
      };
      wc.debugger.on('message', onMsg);
      wc.debugger.sendCommand('Page.startScreencast', { format: 'png', everyNthFrame: 1 }).catch(() => {});
      try { wc.invalidate(); } catch (e) { /* best effort */ }
      setTimeout(() => finish(null), SHOT_CAPTURE_TIMEOUT + 900);
    });
    return frame;
  } catch (e) {
    return null;
  } finally {
    if (attached) {
      try { wc.debugger.sendCommand('Page.stopScreencast').catch(() => {}); } catch (e) { /* best effort */ }
      try { wc.debugger.detach(); } catch (e) { /* already gone */ }
    }
  }
}

// The certain fallback: the target view is briefly re-added at the TOP of
// the window's view stack, so the compositor genuinely paints it for a
// moment, then its original z-position is restored. This always produces
// pixels (the view is really visible while the capture runs) — it is the
// path that turns "This page cannot be captured" into a working shot even
// for a tab the compositor had fully parked. The swing costs a brief visual
// swap on the tab in front, which the Screenshot app's busy state frames as
// the capture itself.
async function raisedCapture(st, view) {
  const cv = st.win.contentView;
  let origIndex = -1;
  try {
    if (!cv || !view || view.webContents.isDestroyed()) return null;
    origIndex = cv.children.indexOf(view);
    if (origIndex === -1) return null; // discarded view — nothing attached to raise
    cv.removeChildView(view);
    cv.addChildView(view); // re-add at the top of the stack
    try { view.webContents.invalidate(); } catch (e) { /* best effort */ }
    await shotSleep(170);
    let img = await timed(view.webContents.capturePage(), SHOT_CAPTURE_TIMEOUT + 500);
    if (!img || img.isEmpty()) {
      await shotSleep(240); // one patient re-try after a longer settle
      img = await timed(view.webContents.capturePage(), SHOT_CAPTURE_TIMEOUT + 500);
    }
    if (img && !img.isEmpty()) return img.toPNG();
    return (await cdpShot(view.webContents)) || null;
  } catch (e) {
    return null;
  } finally {
    if (cv && view && view.webContents && !view.webContents.isDestroyed() && origIndex !== -1) {
      try {
        cv.removeChildView(view);
        cv.addChildView(view, Math.min(origIndex, cv.children.length));
      } catch (e) { /* cosmetic — layout() re-asserts bounds on the next pass */ }
    }
  }
}

// The visible-area capture of a view. A BACKGROUND tab's view sits at 0x0
// (capturePage of a zero-sized view returns an empty image), so for the brief
// capture the view is temporarily given the window's content size at the
// BOTTOM of the stack — the same dance the park thumbnails already do — and
// its real bounds go back exactly as they were afterwards. Background views
// are compositor-throttled and may never paint a fresh frame, so the plain
// capturePage is raced against a short timeout and the CDP frame grab (which
// does not depend on painting) covers everything it misses. THE OLD VERSION
// AWAITED capturePage UNBOUNDED: pressing the app's capture button while the
// target page sat behind the editor hung the whole flow — pressed it and
// nothing happened.
async function captureViewAtFullSize(st, view) {
  const wc = view.webContents;
  let old = null;
  try {
    const content = st.win.getContentBounds();
    if (!content || content.width < 2 || content.height < 2) return null;
    old = view.getBounds();
    if (old.width < content.width || old.height < content.height) {
      view.setBounds({ x: 0, y: 0, width: content.width, height: content.height });
    } else {
      old = null;
    }
    try { wc.setBackgroundThrottling(false); } catch (e) { /* older builds */ }
    try { wc.invalidate(); } catch (e) { /* best effort */ }
    // The ladder, most convenient first:
    //   1. the plain visible capture (fast and exact when the view paints);
    //   2. capturePage with stayHidden/stayAwake — Electron's own hidden-
    //      page capture path, which works for covered views that refuse
    //      the plain call;
    //   3. the CDP screencast frame (the renderer PRODUCES frames with
    //      throttling off, even while covered);
    //   4. the CDP one-shot frame grab;
    //   5. raisedCapture — the view is brought to the top of the stack for
    //      the moment of the shot, which the compositor cannot refuse.
    let img = null;
    try { img = await timed(wc.capturePage(), SHOT_CAPTURE_TIMEOUT); } catch (e) { img = null; }
    if (!img || img.isEmpty()) {
      try { img = await timed(wc.capturePage({ stayHidden: true, stayAwake: true }), SHOT_CAPTURE_TIMEOUT); } catch (e) { img = null; }
    }
    if (img && !img.isEmpty()) return img.toPNG();
    let png = await cdpScreencastShot(wc);
    if (!png) png = await cdpShot(wc);
    if (png) return png;
    return (await raisedCapture(st, view)) || null;
  } catch (e) {
    return null;
  } finally {
    try { wc.setBackgroundThrottling(true); } catch (e) { /* cosmetic */ }
    if (old && view.webContents && !view.webContents.isDestroyed()) {
      try { view.setBounds(old); } catch (e2) { /* layout may have moved on */ }
    }
  }
}

// The WHOLE scrollable page, through the page's own debugger: a clip over the
// full content size with captureBeyondViewport renders everything the page
// can scroll to, not just the window. Clamped to a sane maximum (a runaway
// page cannot ask for a 100,000-px canvas); any failure falls back to the
// visible-area capture. Detached in every path — the debugger session is
// borrowed for one shot and nothing else. Debugger round-trips are timed too:
// a renderer that dies mid-command can no longer leave the capture pending.
const SHOT_MAX_W = 8000;
const SHOT_MAX_H = 12000;
async function captureFullPage(wc) {
  let attached = false;
  try {
    wc.debugger.attach('1.3');
    attached = true;
    const metrics = await timed(wc.debugger.sendCommand('Page.getLayoutMetrics'), SHOT_CAPTURE_TIMEOUT);
    const size = metrics && (metrics.cssContentSize || metrics.contentContentSize);
    const w = Math.min(SHOT_MAX_W, Math.ceil((size && size.width) || 0));
    const h = Math.min(SHOT_MAX_H, Math.ceil((size && size.height) || 0));
    if (!w || !h) return null;
    const out = await timed(wc.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: w, height: h, scale: 1 }
    }), SHOT_CAPTURE_TIMEOUT + 1600);
    if (!out || !out.data) return null;
    const buf = Buffer.from(out.data, 'base64');
    return buf.length ? buf : null;
  } catch (e) {
    return null;
  } finally {
    if (attached) { try { wc.debugger.detach(); } catch (e) { /* already gone */ } }
  }
}

// The whole Daybreak window: the chrome (tab strip, toolbar, bookmarks bar —
// the overlay's own document) plus the page beneath it. Both captures are
// device-pixel images from the same window, so the editor can simply draw the
// page first and the chrome on top at the chrome band's device offset — the
// chrome's content area is transparent, so the page shows through exactly
// where it sits in the real window. While the window is HIDDEN (the capture
// ran with "hide Daybreak" on) nothing paints, so the chrome comes through
// the CDP path, which does not depend on painting.
async function captureWindowComposite(st, view) {
  try {
    if (!overlayAlive(st)) return null;
    const hidden = !st.win.isVisible();
    let chromeImg = null;
    if (hidden) {
      const png = await cdpShot(st.overlay.webContents);
      if (png) chromeImg = nativeImage.createFromBuffer(png);
    } else {
      try { chromeImg = await timed(st.overlay.webContents.capturePage(), SHOT_CAPTURE_TIMEOUT); } catch (e) { chromeImg = null; }
      if (!chromeImg || chromeImg.isEmpty()) {
        const png = await cdpShot(st.overlay.webContents);
        if (png) chromeImg = nativeImage.createFromBuffer(png);
      }
    }
    if (!chromeImg || chromeImg.isEmpty()) return null;
    let pagePng = await captureViewAtFullSize(st, view);
    if (!pagePng) return null;
    const scale = chromeImg.getScaleFactor() || 1;
    return {
      chrome: chromeImg.toPNG(),
      page: pagePng,
      top: Math.round(chromeHeight() * scale),
      width: chromeImg.getSize().width,
      height: chromeImg.getSize().height
    };
  } catch (e) {
    return null;
  }
}

// The SCREEN — everything on the display the Daybreak window sits on, from
// desktopCapturer. This is the "capture anything, even behind Daybreak" mode:
// the window hides first (when the page's hide option is on, which is the
// point of the mode), the OS compositor hands over the full-resolution frame,
// and the window comes straight back. The source is matched to the display
// the window lives on so a multi-monitor setup captures the screen in front
// of the user, not whichever one enumerates first.
async function captureScreen(st, hideWindow) {
  let hidden = false;
  try {
    if (hideWindow && winAlive(st) && st.win.isVisible()) {
      try { st.win.hide(); hidden = true; } catch (e) { /* already hidden */ }
    }
    if (hidden) await shotSleep(340); // the OS needs a beat to actually drop the window
    let target = null;
    try {
      const wb = st.win.getBounds();
      target = screen.getDisplayNearestPoint({ x: wb.x + Math.floor(wb.width / 2), y: wb.y + Math.floor(wb.height / 2) });
    } catch (e) { target = null; }
    if (!target) {
      try {
        const all = screen.getAllDisplays();
        target = all.slice().sort((a, b) => (b.bounds.width * b.bounds.height) - (a.bounds.width * a.bounds.height))[0] || null;
      } catch (e) { target = null; }
    }
    const tw = Math.max(640, target ? target.bounds.width : 1280);
    const th = Math.max(480, target ? target.bounds.height : 720);
    const sf = (target && target.scaleFactor) || 1;
    // Two attempts: full resolution first, then a plain-1080p retry. Some
    // GPU/driver combinations fail the oversized thumbnail silently (an
    // empty image, no error), and a second pass at a size every display
    // pipeline handles brings the shot home.
    const grabs = [
      { width: Math.round(tw * sf), height: Math.round(th * sf) },
      { width: 1920, height: 1080 }
    ];
    let img = null;
    for (const size of grabs) {
      const sources = await timed(desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: size
      }), 6000);
      if (!sources || !sources.length) continue;
      let src = target ? sources.find((s) => String(s.display_id || '') === String(target.id)) : null;
      if (!src) src = sources[0];
      const candidate = src && src.thumbnail;
      if (candidate && !candidate.isEmpty()) { img = candidate; break; }
    }
    if (!img) return { ok: false, error: 'The screen could not be captured.' };
    return { ok: true, png: img.toPNG() };
  } catch (e) {
    return { ok: false, error: 'The screen could not be captured.' };
  } finally {
    if (hidden && winAlive(st)) { try { st.win.show(); st.win.focus(); } catch (e) { /* gone */ } }
  }
}

// Which tab object an explicit picker pick names — the tab object does not
// carry its own key, so the id is looked up through the window's map.
function tabIdOf(st, tab) {
  for (const [id, t] of st.tabs) { if (t === tab) return id; }
  return null;
}

// Captures waiting for their editor. The flow is capture → editor tab: main
// takes the pixels, hands them over under a one-time id, and the editor page
// pulls them with shot:pending. Swept like everything transient.
const pendingShots = new Map();
const PENDING_SHOT_TTL = 30 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [id, p] of pendingShots) { if (now - p.at > PENDING_SHOT_TTL) pendingShots.delete(id); }
}, 5 * 60 * 1000).unref();

// Which tab a capture names: an explicit tab wins (menu, shortcut, the
// app's page picker); the app page's own buttons shoot the last WEB page
// the window had in front of it — capturing the screenshot app's own
// chrome is useless.
function resolveShotSource(st, sender) {
  if (sender) {
    const active = st.tabs.get(st.activeId);
    let senderTab = null;
    for (const [, t] of st.tabs) {
      if (t.view && !t.view.webContents.isDestroyed() && t.view.webContents === sender) { senderTab = t; break; }
    }
    if (senderTab) {
      const onAppPage = /^daybreak:\/\/screenshot/i.test(senderTab.url || '') || (active && active === senderTab && /^daybreak:\/\/screenshot/i.test(active.url || ''));
      if (onAppPage) {
        const last = st.lastWebTabId ? st.tabs.get(st.lastWebTabId) : null;
        if (last && last.view && !last.view.webContents.isDestroyed()) return last;
        return null; // no web page to shoot yet — the handler says so honestly
      }
      return active || senderTab;
    }
  }
  return st.tabs.get(st.activeId) || null;
}

async function takeScreenshot(st, tab, mode, hideWindow) {
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to capture from.' };
  if (st.win.isMinimized()) return { ok: false, error: 'The window is minimized — bring it back up first.' };
  const kind = mode === 'full' ? 'full' : (mode === 'window' ? 'window' : (mode === 'screen' ? 'screen' : 'visible'));
  if (kind !== 'screen') {
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'There is no page to capture.' };
    // A frozen tab cannot be captured (its renderer is paused); wake it and
    // give the resume a beat to land before pointing capture engines at it.
    // The wake never reloads the page — the freeze keeps the DOM in RAM and
    // the resume restores it exactly where it was.
    if (tab.frozen) {
      try { unfreezeTab(st, tabIdOf(st, tab)); } catch (e) { /* best effort */ }
      await shotSleep(700);
      if (!tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'There is no page to capture.' };
    }
  }
  const wc = kind === 'screen' ? null : tab.view.webContents;
  let url = '';
  let title = '';
  if (wc) {
    try { url = wc.getURL() || ''; } catch (e) { /* gone */ }
    try { title = wc.getTitle() || ''; } catch (e) { /* cosmetic */ }
  }
  const id = randomUUID();
  const at = Date.now();
  // "Hide Daybreak while capturing" applies to the SCREEN mode only — that
  // is the mode whose whole point is showing what is BEHIND the browser, so
  // the window drops out while desktopCapturer reads the display and comes
  // straight back (the hide itself runs inside captureScreen). The page and
  // window modes never hide the window: a hidden window's compositor stops
  // painting entirely, so every one of those captures used to read back as
  // empty while the option's default-on checkbox silently hid the window
  // under them — the user pressed any capture button and got "This page
  // cannot be captured" for every mode with nothing on screen. The pixels
  // those modes need are Daybreak's OWN, which hiding can only destroy.
  let hiddenForCapture = false;
  try {
    if (kind === 'screen') {
      const r = await captureScreen(st, hideWindow !== false);
      if (!r.ok) return r;
      pendingShots.set(id, { kind, png: r.png, at, meta: shotMeta(tab, url, title, kind) });
    } else if (kind === 'window') {
      const comp = await captureWindowComposite(st, tab.view);
      if (!comp) return { ok: false, error: 'The window could not be captured.' };
      pendingShots.set(id, { kind, comp, at, meta: shotMeta(tab, url, title, kind) });
    } else if (kind === 'full') {
      let png = await captureFullPage(wc);
      if (!png) png = await captureViewAtFullSize(st, tab.view);
      if (!png) return { ok: false, error: 'The page could not be captured.' };
      pendingShots.set(id, { kind, png, at, meta: shotMeta(tab, url, title, kind) });
    } else {
      const png = await captureViewAtFullSize(st, tab.view);
      if (!png) return { ok: false, error: 'The page could not be captured.' };
      pendingShots.set(id, { kind, png, at, meta: shotMeta(tab, url, title, kind) });
    }
  } finally {
    if (hiddenForCapture && winAlive(st)) {
      try { st.win.show(); st.win.focus(); } catch (e) { /* gone */ }
    }
  }
  while (pendingShots.size > 16) {
    const oldest = [...pendingShots.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (!oldest) break;
    pendingShots.delete(oldest[0]);
  }
  // The editor opens in a NEW tab, so the page that was captured stays put.
  createTab(st, 'daybreak://screenshot?edit=' + encodeURIComponent(id));
  return { ok: true, id };
}
function shotMeta(tab, url, title, kind) {
  return {
    source: url,
    title: String(title || '').slice(0, 200),
    kind,
    host: (() => { try { return url ? new URL(url).hostname : ''; } catch (e) { return ''; } })()
  };
}

// The gallery's image route. Only a file named by an index entry can be read
// — the name is matched against the store, never used as a path directly.
function serveShotImage(request) {
  let name = '';
  try { name = new URL(request.url).searchParams.get('name') || ''; } catch (e) { name = ''; }
  const entry = shotEntryByName(name);
  if (!entry || !entry.file) return new Response('Not found', { status: 404 });
  try {
    const buf = fs.readFileSync(entry.file);
    return new Response(buf, { headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' } });
  } catch (e) {
    return new Response('Not found', { status: 404 });
  }
}

ipcMain.handle('shot:take', async (e, payload) => {
  const st = stateFromEvent(e);
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to capture from.' };
  const p = payload || {};
  let tab = null;
  if (p.tabId) {
    // An explicit pick from the app's page picker: capture THAT tab, even
    // though it sits in the background. The tab must belong to this window
    // and still have a live view; a discarded (Memory Saver) tab is revived
    // by the capture path itself, a closed one is reported honestly.
    const t = st.tabs.get(String(p.tabId));
    if (!t || !t.view || t.view.webContents.isDestroyed()) return { ok: false, error: 'That page is gone — it may have been closed.' };
    tab = t;
  } else {
    tab = resolveShotSource(st, e.sender);
    if (!tab) return { ok: false, error: 'Open a page first — there is nothing to capture yet.' };
  }
  return takeScreenshot(st, tab, p.mode, p.hideWindow);
});
// The page picker's source list: every tab in THIS window with a live view,
// title + url + host, whether it is the active tab, and whether it is
// currently frozen (the picker shows the badge; the capture wakes it).
ipcMain.handle('shot:tabs', async (e) => {
  const st = stateFromEvent(e);
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to list.' };
  const items = [];
  for (const [id, t] of st.tabs) {
    if (!t.view || t.view.webContents.isDestroyed()) continue;
    let url = '';
    let title = '';
    try { url = t.view.webContents.getURL() || ''; } catch (err) { url = ''; }
    try { title = t.view.webContents.getTitle() || ''; } catch (err) { title = ''; }
    if (/^about:blank/i.test(url)) url = '';
    items.push({
      id: String(id),
      title: String(title || url || 'Untitled').slice(0, 160),
      url: String(url).slice(0, 500),
      host: (() => { try { return url ? new URL(url).hostname : ''; } catch (err) { return ''; } })(),
      active: id === st.activeId,
      frozen: !!t.frozen
    });
  }
  return { ok: true, items };
});
ipcMain.handle('shot:pending', async (e, payload) => {
  const id = payload && payload.id;
  const p = pendingShots.get(id);
  if (!p) return { ok: false, error: 'That capture is no longer waiting to be edited.' };
  if (p.kind === 'window') {
    return { ok: true, kind: 'window', chrome: p.comp.chrome, page: p.comp.page, top: p.comp.top, width: p.comp.width, height: p.comp.height, meta: p.meta };
  }
  return { ok: true, kind: p.kind, png: p.png, meta: p.meta };
});
ipcMain.handle('shot:save', async (e, payload) => {
  const st = stateFromEvent(e);
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to save into.' };
  const p = payload || {};
  const raw = p.png instanceof ArrayBuffer ? Buffer.from(p.png) : null;
  if (!raw || !raw.length) return { ok: false, error: 'The edited image never arrived.' };
  const title = String(p.title || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || ('Screenshot ' + new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  if (!shotsDirReady()) return { ok: false, error: 'The Screenshots folder could not be created.' };
  const file = path.join(SCREENSHOTS_DIR, shotFilename(title));
  try { fs.writeFileSync(file, raw); } catch (err) {
    return { ok: false, error: 'The screenshot could not be written to disk.' };
  }
  let dims = { width: 0, height: 0 };
  try {
    const img = nativeImage.createFromBuffer(raw);
    const size = img.getSize();
    dims = { width: size.width, height: size.height };
  } catch (err) { /* cosmetic metadata only */ }
  const entry = {
    id: randomUUID(),
    file,
    title,
    width: dims.width,
    height: dims.height,
    size: raw.length,
    createdAt: Date.now(),
    source: (p.meta && p.meta.source) || '',
    host: (p.meta && p.meta.host) || '',
    kind: (p.meta && p.meta.kind) || 'visible',
    priv: !!st.priv
  };
  shots.unshift(entry);
  if (shots.length > 500) shots = shots.slice(0, 500);
  saveShots();
  broadcastStore('screenshots');
  if (p.id) pendingShots.delete(p.id);
  return { ok: true, entry: { id: entry.id, title: entry.title, width: entry.width, height: entry.height, size: entry.size, createdAt: entry.createdAt, name: path.basename(entry.file), source: entry.source, host: entry.host, kind: entry.kind } };
});
ipcMain.handle('shot:copy', async (e, payload) => {
  const p = payload || {};
  const raw = p.png instanceof ArrayBuffer ? Buffer.from(p.png) : null;
  if (!raw || !raw.length) return { ok: false, error: 'Nothing to copy.' };
  const img = nativeImage.createFromBuffer(raw);
  if (img.isEmpty()) return { ok: false, error: 'That image could not be placed on the clipboard.' };
  clipboard.writeImage(img);
  return { ok: true };
});
ipcMain.handle('shot:list', async () => {
  return {
    ok: true,
    dir: SCREENSHOTS_DIR,
    items: shots.map((s) => ({ id: s.id, title: s.title, width: s.width, height: s.height, size: s.size, createdAt: s.createdAt, name: path.basename(s.file), source: s.source, host: s.host, kind: s.kind, priv: !!s.priv }))
  };
});
ipcMain.handle('shot:rename', async (e, payload) => {
  const p = payload || {};
  const entry = shots.find((s) => s.id === p.id);
  if (!entry) return { ok: false, error: 'That screenshot is gone.' };
  const title = String(p.title || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!title) return { ok: false, error: 'Give the screenshot a name.' };
  entry.title = title;
  saveShots();
  broadcastStore('screenshots');
  return { ok: true, title: entry.title };
});
ipcMain.handle('shot:delete', async (e, payload) => {
  const p = payload || {};
  const entry = shots.find((s) => s.id === p.id);
  if (!entry) return { ok: false, error: 'That screenshot is gone.' };
  try { fs.rmSync(entry.file, { force: true }); } catch (err) { /* file already gone */ }
  shots = shots.filter((s) => s.id !== entry.id);
  saveShots(); // a Remove must not leave a phantom row if the app quits right after
  broadcastStore('screenshots');
  return { ok: true };
});
ipcMain.handle('shot:discard', async (e, payload) => {
  const id = payload && payload.id;
  if (id) pendingShots.delete(id);
  return { ok: true };
});
ipcMain.handle('shot:open', async (e, payload) => {
  const st = stateFromEvent(e);
  if (!st || !winAlive(st)) return { ok: false, error: 'No window to open into.' };
  const entry = shots.find((s) => s.id === (payload && payload.id));
  if (!entry || !entry.file) return { ok: false, error: 'That screenshot is gone.' };
  createTab(st, pathToFileURL(entry.file).href);
  return { ok: true };
});
ipcMain.handle('shot:reveal', async (e, payload) => {
  const entry = shots.find((s) => s.id === (payload && payload.id));
  if (!entry || !entry.file) return { ok: false, error: 'That screenshot is gone.' };
  shell.showItemInFolder(entry.file);
  return { ok: true };
});

// Internal page HTML is pure/static — the generated strings never depend on
// request data (only view-source does) — so each page is built ONCE and kept
// as the exact UTF-8 bytes the protocol will hand out. Serving is then a Map
// hit and a zero-copy Response of those bytes: no string re-encoding on any
// navigation (a 100 KB+ page re-encoded per request was the last per-load
// work left on this path). Tens of KB of buffers total.
const internalPageCache = new Map();
function serveInternalPage(key, build) {
  let body = internalPageCache.get(key);
  if (body === undefined) {
    body = Buffer.from(build(), 'utf8');
    internalPageCache.set(key, body);
  }
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

// The internal-page handler is registered on BOTH sessions — tabs live in
// either the default (persistent) session or the private in-memory one, and
// daybreak:// pages must behave identically in both.

// Vendor assets for the Notes app, packed into ONE build-time bundle so the
// whole third-party set ships as a single file instead of 65 (KaTeX's 60 font
// files collapsed into 20 woff2 data URIs, GitHub's light and dark README
// stylesheets embedded as strings, all inside one script):
//   notes_render.js — KaTeX (formulas) + marked (GFM parser) as plain UMD
//     scripts that set window.katex/window.marked, PLUS a style injector that
//     appends <style id="ghLightCss"> (KaTeX css with inlined fonts + GitHub's
//     light README css) and <style id="ghDarkCss"> (GitHub's dark README css,
//     injected disabled) to whatever document loads it — the Notes page from
//     its <head>, the preview frame from its written skeleton. The frame
//     toggles the two by id exactly like it toggled the old <link> pair.
// It is served through the whitelisted daybreak://vendor route with the
// same whitelist + memory-cache discipline as before, so a request path can
// never become an arbitrary filesystem read, and the zip / repo download
// still works WITHOUT an npm step. The libraries the bundle was built from
// (katex, marked, github-markdown-css) stay in package.json devDependencies
// for provenance — nothing here reads node_modules.
//
// The PDF viewer's engine (1.6.0) follows the same one-file discipline, and
// goes further: EVERYTHING the reader needs ships inside a single generated
// script, vendor/pdf-engine.js — the PDF.js API module, the parsing/render
// worker, all 168 CMap tables and all 14 standard font files (with their
// Foxit / Liberation license texts) packed as base64 payloads. The page
// feeds PDF.js the embedded tables from memory through its BinaryDataFactory
// hook (useWorkerFetch: false), so there are no per-file asset routes to
// whitelist any more and the route below stays a strict two-entry allowlist.
const VENDOR_ROOT = path.join(__dirname, 'vendor');
const VENDOR_DIST = {
  'notes_render.js': { file: () => path.join(VENDOR_ROOT, 'notes_render.js'), mime: 'text/javascript; charset=utf-8' },
  'pdf-engine.js': { file: () => path.join(VENDOR_ROOT, 'pdf-engine.js'), mime: 'text/javascript; charset=utf-8' }
};
const vendorCache = new Map();
// The reader boot's SAME-ORIGIN payloads (?part=lib / ?part=worker). The
// one-file engine keeps its bytes in base64 payloads inside
// vendor/pdf-engine.js; the reader page previously imported the API module
// and built its module Worker from in-memory blob: URLs. Blob construction
// on a sandboxed custom-scheme page is the most platform-fragile step of
// the whole reader — a blob module Worker that dies mid-handshake leaves
// the document promise pending forever, which reads to the user as an
// eternal "Loading — 100%". Serving the SAME bytes through the scheme's own
// origin gives import() and the Worker constructor origin-clean URLs: one
// file on disk, no blob in the critical path, and the page's blob ladder
// stays as the fallback. The payloads are decoded from the bundle's source
// once, then cached.
const enginePartCache = { lib: null, worker: null };
function enginePartPayload(name) {
  if (enginePartCache[name]) return enginePartCache[name];
  try {
    const src = fs.readFileSync(path.join(VENDOR_ROOT, 'pdf-engine.js'), 'utf8');
    // Payload entries are plain base64 (no escapes), so a length-guarded
    // charset match cannot hit anything but the real payload entry. The
    // bundle quotes its payload keys ("lib": "…"), which the pattern
    // tolerates.
    const m = src.match(new RegExp('[{,]\\s*["\\\']?' + name + '["\\\']?\\s*:\\s*"([A-Za-z0-9+/=]{1000,})"'));
    if (m && m[1]) enginePartCache[name] = Buffer.from(m[1], 'base64');
  } catch (err) { /* the bundle is missing; the route answers 404 and the page falls back to its blob ladder */ }
  return enginePartCache[name];
}
function serveVendorAsset(request) {
  let rel = '';
  let part = '';
  try {
    const u = new URL(request.url);
    rel = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    part = (u.searchParams.get('part') || '').toLowerCase();
  } catch (e) { return new Response('Not found', { status: 404 }); }
  if (part) {
    if (rel !== 'pdf-engine.js') return new Response('Not found', { status: 404 });
    if (part !== 'lib' && part !== 'worker') return new Response('Not found', { status: 404 });
    const payload = enginePartPayload(part);
    if (!payload) return new Response('Not found', { status: 404 });
    return new Response(payload, {
      headers: {
        'content-type': 'text/javascript; charset=utf-8',
        // Same lifetime as the bundle itself: the bytes never change while
        // the app runs, so both the page and the worker cache hard.
        'cache-control': 'max-age=31536000, immutable'
      }
    });
  }
  const dist = VENDOR_DIST[rel];
  if (!dist) return new Response('Not found', { status: 404 });
  const key = dist.file();
  let buf = vendorCache.get(key);
  if (buf === undefined) {
    try { buf = fs.readFileSync(key); } catch (e) { buf = null; }
    vendorCache.set(key, buf);
  }
  if (!buf) return new Response('Not found', { status: 404 });
  return new Response(buf, {
    headers: {
      'content-type': dist.mime,
      // Both bundles and their payloads are immutable for the app's
      // lifetime — cache hard so a second PDF / Notes tab costs nothing on
      // the wire.
      'cache-control': 'max-age=31536000, immutable'
    }
  });
}

function handleDaybreakRequest(request, ses) {
  const host = new URL(request.url).hostname.toLowerCase();
  switch (host) {
    case 'newtab':
    case 'home':
    case '':
      return serveInternalPage('newtab', pages.newTabPage);
    case 'bookmarks': return serveInternalPage('bookmarks', pages.bookmarksPage);
    case 'history': return serveInternalPage('history', pages.historyPage);
    case 'settings': return serveInternalPage('settings', pages.settingsPage);
    case 'downloads': return serveInternalPage('downloads', pages.downloadsPage);
    case 'passwords': return serveInternalPage('passwords', pages.passwordsPage);
    case 'clipboard': return serveInternalPage('clipboard', pages.clipboardPage);
    case 'adblock': return serveInternalPage('adblock', pages.adblockPage);
    case 'about': return serveInternalPage('about', pages.aboutPage);
    case 'apps': return serveInternalPage('apps', pages.appsPage);
    case 'performance': return serveInternalPage('performance', pages.performancePage);
    // The Notes app (also listed in the Apps hub) — cached like the other
    // internal pages: its HTML is pure, the document data arrives over IPC
    // after load.
    case 'notes': return serveInternalPage('notes', pages.notesPage);
    // The Calendar app (also listed in the Apps hub) — cached like the other
    // internal pages: its HTML is pure, events arrive over IPC after load.
    case 'calendar': return serveInternalPage('calendar', pages.calendarPage);
    // The Weather app (also listed in the Apps hub) — cached like the other
    // internal pages: its HTML is pure, forecast data arrives over the same
    // cached IPC the New Tab widget uses, so app and widget share one
    // upstream request per ten minutes.
    // (The route line itself went missing during the vendor-bundle edit —
    // the comment above it survived while the case it described was
    // overwritten, so daybreak://weather fell through to the 404 default
    // and every Apps-hub click landed on an empty "Not found" page.)
    case 'weather': return serveInternalPage('weather', pages.weatherPage);
    // The Time app (also listed in the Apps hub) — clocks and reminders,
    // cached like the other internal pages: its HTML is pure, reminders
    // arrive over IPC after load.
    case 'time': return serveInternalPage('time', pages.timePage);
    // The Tasks app (also listed in the Apps hub) — a local to-do list whose
    // open items also render on the New Tab's Tasks widget through the
    // shared page store ('dbTasks' — see the sharedstore handlers above).
    // Cached like the other internal pages: its HTML is pure, the task list
    // is held by the main process and pushed to every open page on change.
    case 'tasks': return serveInternalPage('tasks', pages.tasksPage);
    // The Currency app (also listed in the Apps hub) — a converter over the
    // shared USD rates table (see the currency section). Cached like the
    // other internal pages: its HTML is pure, the rates arrive over the same
    // cached IPC the New Tab widget uses, so app and widget share one
    // upstream request per thirty minutes.
    case 'currency': return serveInternalPage('currency', pages.currencyPage);
    // The Translate app (also listed in the Apps hub, 1.6.0) — text
    // translation over the shared engine in main.js (see the translate
    // section): online it asks the free Google endpoint with a MyMemory
    // fallback, offline it answers from its own persisted history cache.
    // Also the landing page of the page-menu's right-click "Translate"
    // action, which opens here with the selection in the query string.
    // Cached like the other internal pages: its HTML is pure, the text and
    // prefs arrive over IPC after load.
    case 'translate': return serveInternalPage('translate', pages.translatePage);
    // Saved pages (offline reading, 1.6.0): the manager for the pages kept
    // on disk via the site-info popup's "Save page" action. Its HTML is
    // pure; the list arrives over IPC after load.
    case 'saved': return serveInternalPage('saved', pages.savedPagesPage);
    // The PDF viewer (1.6.0): Daybreak's own reader for PDF documents —
    // the built-in Chromium plugin is bypassed entirely (see the
    // application/pdf takeover below). Its HTML is pure — the document URL
    // rides the query string and the bytes arrive over IPC after load —
    // so it is cached like every other internal page.
    case 'pdf': return serveInternalPage('pdf', pages.pdfViewerPage);
    // The Screenshot app (1.6.0): capture the active page (visible area, the
    // whole scrollable page, or the whole Daybreak window), edit it, keep it.
    // Its HTML is pure — captures arrive over the shot:* IPC family, gallery
    // images ride the gated shotimg route below.
    case 'screenshot': return serveInternalPage('screenshot', pages.screenshotPage);
    // The screenshots gallery's image route (1.6.0): serves ONLY the PNGs the
    // screenshots index names — the name is matched against the store, never
    // used as a path, so no URL can probe the filesystem.
    case 'shotimg': return serveShotImage(request);
    // The reader's byte route (1.6.0): frame-hosted reader pages (inside a
    // swapped <iframe>) have no preload bridge and pull the document through
    // here instead of pdf:fetchSource. Session-scoped on purpose — the
    // private session's cookie jar rides along for signed-in documents.
    case 'pdfsrc': return servePdfSource(request, ses);
    // The app-lock cover (1.6.0): the full-window screen shown while the
    // browser is locked. Served per request (it is deliberately stateless —
    // every attach reloads it fresh) and kept out of the warm cache on
    // purpose: with the lock off it would be dead weight. The backdrop is
    // resolved here (see lockBackdrop) and baked into the page, so the
    // cover is born in its theme.
    case 'lock': return new Response(pages.lockPage(lockBackdrop()), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    // The Notes app's single renderer bundle (KaTeX + marked + GitHub's README
    // stylesheets in one file — see VENDOR_ROOT above).
    case 'vendor': return serveVendorAsset(request);
    // The split-screen divider strip: per-request only (its theme rides the
    // query string and it is served the moment a split starts), never cached.
    case 'split-divider': {
      const du = new URL(request.url);
      const dtheme = du.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
      return new Response(pages.splitDividerPage(dtheme), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    // Error pages are built per request from their query (failed URL, error
    // code, crash reason, go-back target) — every failure carries different
    // data, so unlike the pages above these are never cached. `back` is the
    // tab's last committed URL (see showTabError); dropping it here would
    // silently strip the error page's Go back button.
    case 'error': {
      const errUrl = new URL(request.url);
      const rawCode = parseInt(errUrl.searchParams.get('code') || '', 10);
      return new Response(pages.errorPage({
        url: errUrl.searchParams.get('url') || '',
        code: isNaN(rawCode) ? null : rawCode,
        type: errUrl.searchParams.get('type') || 'net',
        reason: errUrl.searchParams.get('reason') || '',
        back: errUrl.searchParams.get('back') || ''
      }), { headers: { 'content-type': 'text/html' } });
    }
    // Dynamic: depends on which page view-source was invoked from.
    case 'view-source':
      return new Response(pages.viewSourcePage(lastViewSource.url, lastViewSource.html), { headers: { 'content-type': 'text/html' } });
    // Large static file, read from disk once on first use (see getTwoFaHtml).
    case '2fa':
      return new Response(getTwoFaHtml(), { headers: { 'content-type': 'text/html' } });
    default: return new Response('Not found', { status: 404 });
  }
}

app.whenReady().then(async () => {
  // Each registration closure-captures its own session, so the daybreak://
  // handlers (the pdfsrc byte route in particular) always fetch through the
  // session the request actually came from — cookie jars stay separate.
  protocol.handle('daybreak', (req) => handleDaybreakRequest(req, session.defaultSession));
  getPrivateSes().protocol.handle('daybreak', (req) => handleDaybreakRequest(req, getPrivateSes()));

  // Warm the internal-page string cache for EVERY internal page up front,
  // not just the one the first tab opens. The pages are pure generated
  // strings (tens of KB each, no request data involved), so building them
  // all once here costs a few milliseconds at startup and turns the first
  // click on any of them into a pure serve from the cache — no string
  // assembly on the navigation path, which is part of what made internal
  // pages feel slower than a cached web page.
  // The build runs on the NEXT tick after the first window can show rather
  // than synchronously inside ready: fifteen template assemblies sat on the
  // critical "click → first window" path, and none of them is needed before
  // the user has actually opened something. A miss still builds on demand,
  // so nothing degrades.
  setTimeout(() => {
    for (const [key, build] of [
      ['newtab', pages.newTabPage],
      ['bookmarks', pages.bookmarksPage],
      ['history', pages.historyPage],
      ['settings', pages.settingsPage],
      ['downloads', pages.downloadsPage],
      ['passwords', pages.passwordsPage],
      ['clipboard', pages.clipboardPage],
      ['adblock', pages.adblockPage],
      ['about', pages.aboutPage],
      ['apps', pages.appsPage],
      ['performance', pages.performancePage],
      ['notes', pages.notesPage],
      ['calendar', pages.calendarPage],
      ['weather', pages.weatherPage],
      ['time', pages.timePage],
      ['tasks', pages.tasksPage],
      ['currency', pages.currencyPage],
      ['translate', pages.translatePage],
      ['saved', pages.savedPagesPage],
      ['pdf', pages.pdfViewerPage],
      ['screenshot', pages.screenshotPage]
    ]) serveInternalPage(key, build);
  }, 0);

  // Check the OS credential store and decrypt the saved-login store once,
  // before the first window exists.
  await refreshEncryptionAvailable();
  await loadPasswordStore();
  refreshAdBlockSets();
  setAdBlockerActive();
  installPermissionHandlers(session.defaultSession, false);
  installPermissionHandlers(getPrivateSes(), true);
  // The PDF viewer redirect (see pdfHeadersReceived above) — both sessions.
  attachPdfHeadersReceived();
  setupDownloadsFor(session.defaultSession, false);
  setupDownloadsFor(getPrivateSes(), true);
  // Spellcheck dictionaries: without an explicit list Chromium fetches
  // hunspell dictionaries for every language a page claims, which is
  // background download + resident RAM for languages Daybreak never
  // expected. The interface is English-only, so pin both sessions to the
  // one dictionary. A failure here is cosmetic — spellchecking just stays
  // on Chromium's default behavior.
  try {
    session.defaultSession.setSpellCheckerLanguages(['en-US']);
    getPrivateSes().setSpellCheckerLanguages(['en-US']);
  } catch (e) { /* older Electron: leave defaults */ }
  startClipboardWatcher();
  startReminderScheduler();
  // App lock on launch: with the switch armed and a password on file, the
  // browser is born locked — browserLocked flips BEFORE the first window
  // exists, so createBrowserWindow builds the lock cover as part of the
  // window itself and the window's show-gate below waits for the cover's
  // own load. The first frame the user ever sees is the lock screen; the
  // session underneath (tabs, toolbar, page content) is never painted, not
  // even for the single frame the old "cover rides in 250 ms after show"
  // wiring leaked.
  if (settings.appLockEnabled === true && hasLockPassword()) browserLocked = true;
  createBrowserWindow(false);
  startTabLifecycle();
  // Lock when the OS suspends too (laptop lid closed, sleep): whatever is
  // on screen when the machine comes back stays behind the password.
  try {
    powerMonitor.on('suspend', () => maybeAutoLock());
  } catch (e) { /* platforms without power events: the other triggers still hold */ }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  // Flush any debounced history/downloads writes so a quit right after a
  // burst of navigation doesn't lose the last few entries.
  Object.keys(saveTimers).forEach((name) => {
    clearTimeout(saveTimers[name]);
    delete saveTimers[name];
  });
  saveJSON('history.json', history);
  saveJSON('downloads.json', downloads.filter((d) => !d.priv));
  // The notes store flushes the same way — a quit right after typing must
  // not lose the last debounced autosave.
  saveJSON('notes.json', notesDocs);
  // The clipboard watcher's debounced write is flushed the same way — a
  // quit right after copying something must not lose the entry.
  if (saveTimers['clipboard.json']) { clearTimeout(saveTimers['clipboard.json']); delete saveTimers['clipboard.json']; }
  saveJSON('clipboard.json', clipboardHistory);
});

app.on('activate', () => {
  if (!windows.length) createBrowserWindow(false);
});

// ---------------- IPC: tabs & navigation ----------------

ipcMain.handle('tabs:create', (e, url, opts) => {
  const st = stateFromSender(e.sender);
  if (!st) return null;
  // Only window-agnostic options are honored here — a tab's privacy comes
  // solely from the window it's created in, never from an option or from
  // the "current tab" (that inheritance is exactly what made every tab
  // after one private tab private too).
  const norm = opts && typeof opts === 'object' ? { pinned: !!opts.pinned, background: !!opts.background } : undefined;
  return createTab(st, url || settings.homepage, norm);
});
ipcMain.handle('win:newPrivateWindow', () => { createBrowserWindow(true); });
// Private-window theme toggle: the window itself is the private unit, so the
// dark look is a per-window choice, not a global setting. Flipping it
// re-pushes the toolbar state (chrome re-classes itself) and broadcasts the
// settings store so any open internal page re-applies its theme too — pages
// read the same flag through internal:env.
ipcMain.handle('win:togglePrivateTheme', (e) => {
  const st = stateFromSender(e.sender);
  if (!st || !st.priv || !st.win || st.win.isDestroyed()) return { ok: false };
  st.privLight = !st.privLight;
  try { st.win.setBackgroundColor(st.privLight ? '#ffffff' : '#202124'); } catch (err) { /* cosmetic only */ }
  pushState(st);
  broadcastStore('settings');
  return { ok: true, privLight: st.privLight };
});
// Environment readout for internal pages: private pages go dark regardless
// of the global theme (unless the user toggled this window to light).
ipcMain.handle('internal:env', (e) => {
  const st = stateFromSender(e.sender);
  return { priv: !!(st && st.priv), privLight: !!(st && st.privLight) };
});
ipcMain.handle('tabs:switch', (e, id) => { const st = stateFromTabId(id); if (st) setActiveTab(st, id); });
ipcMain.handle('tabs:close', (e, id) => { const st = stateFromTabId(id); if (st) closeTab(st, id); });
ipcMain.handle('tabs:closeOthers', (e, id) => { const st = stateFromTabId(id); if (st) closeOtherTabs(st, id); });
ipcMain.handle('tabs:duplicate', (e, id) => { const st = stateFromTabId(id); if (st) duplicateTab(st, id); });
// ---------------- cross-window tab drags ----------------

// The top band of every window's content area reads as its tab strip for a
// cross-window drop: the tab row itself plus a small grace margin. The
// window accepts the tab anywhere inside it (dropping on its page area
// appends the tab), but the insertion line and the exact index only apply
// while the cursor is in this band.
const TAB_STRIP_BAND = TAB_ROW_HEIGHT + 10;

// Which OTHER window sits under a screen point. The drag origin is never a
// candidate: dropping over the origin's own page area is the tear-off
// gesture, and dropping back over its strip is an ordinary reorder the
// origin overlay finalizes itself. When several windows overlap, the most
// recently focused one wins — that is the one the user is looking at.
function windowUnderPoint(x, y, exclude) {
  let best = null;
  for (const st of windows) {
    if (st === exclude || !winAlive(st)) continue;
    let b;
    try { b = st.win.getContentBounds(); } catch (e) { continue; }
    if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) continue;
    if (!best || (st.lastFocusedAt || 0) > (best.lastFocusedAt || 0)) best = st;
  }
  return best;
}

// Hover feedback while a tab drag is outside its own window. The dragging
// overlay reports the cursor's SCREEN position, throttled there; main
// resolves which other window is under the cursor and, when the cursor is
// inside that window's strip band, tells ITS overlay to show the insertion
// line at that position. The target overlay answers with the exact strip
// index computed from its own DOM geometry; the drop resolver consumes the
// fresh value, so a tab dropped back into the strip lands exactly where the
// line stood — including back into the very window it was dragged out of.
ipcMain.on('tabs:dragHint', (e, payload) => {
  if (!payload || typeof payload !== 'object') return;
  const id = payload.id;
  const x = Math.round(Number(payload.x));
  const y = Math.round(Number(payload.y));
  if (!id || !isFinite(x) || !isFinite(y)) return;
  const hit = findTab(id);
  if (!hit) { clearDropHints(); return; }
  const target = windowUnderPoint(x, y, hit.st);
  let inBand = false;
  if (target) {
    try {
      const b = target.win.getContentBounds();
      inBand = y >= b.y && y <= b.y + TAB_STRIP_BAND;
    } catch (err) { inBand = false; }
  }
  for (const st of windows) {
    if (st === target && inBand) {
      let cx = 0;
      try { cx = Math.max(0, x - st.win.getContentBounds().x); } catch (err) { cx = 0; }
      if (overlayAlive(st)) st.overlay.webContents.send('tabs:dropHint', { x: cx });
      st.dropHintActive = true;
    } else if (st.dropHintActive) {
      if (overlayAlive(st)) st.overlay.webContents.send('tabs:dropHint', null);
      st.dropHintActive = false;
    }
  }
});
// The target overlay's answer to a shown hint: the strip index its DOM
// geometry produced. Cached per window with a timestamp — the drop resolver
// only trusts it while it is fresh.
ipcMain.on('tabs:dropHintIndex', (e, index) => {
  const st = stateFromSender(e.sender);
  if (!st) return;
  const n = Math.round(Number(index));
  if (isFinite(n) && n >= 0) { st.dropHintIndex = n; st.dropHintAt = Date.now(); }
});
// Drag aborted/finished anywhere: every window's insertion line goes away.
ipcMain.on('tabs:dragEnd', () => { clearDropHints(); });
function clearDropHints() {
  for (const st of windows) {
    if (st.dropHintActive) {
      if (overlayAlive(st)) st.overlay.webContents.send('tabs:dropHint', null);
      st.dropHintActive = false;
    }
    st.dropHintIndex = null;
    st.dropHintAt = 0;
  }
}

// A tab released outside its own strip resolves here. Over ANOTHER window
// it moves into that window — at the hovered strip position when the drop
// was in the strip band, appended otherwise — which is exactly the
// put-it-back gesture: the window it came from is a candidate like any
// other. Over the desktop (or any window that cannot take the tab) it
// tears off into a new window at the drop point, as before. A cross-privacy
// match is refused and falls back to the tear-off, so a private tab can
// never land in a normal window or vice versa.
ipcMain.handle('tabs:dropOutside', (_e, id, x, y) => {
  const sx = Math.round(Number(x));
  const sy = Math.round(Number(y));
  const hit = findTab(id);
  if (!hit || !winAlive(hit.st) || !isFinite(sx) || !isFinite(sy)) { clearDropHints(); return { action: 'none' }; }
  const src = hit.st;
  const target = windowUnderPoint(sx, sy, src);
  if (target && target.priv === src.priv) {
    let index = target.tabs.size;
    if (target.dropHintAt && (Date.now() - target.dropHintAt) < 1500 && target.dropHintIndex != null) {
      index = target.dropHintIndex;
    } else {
      try {
        const b = target.win.getContentBounds();
        if (sy > b.y + TAB_STRIP_BAND) index = target.tabs.size; // below the strip: append
      } catch (err) { /* keep the append fallback */ }
    }
    moveTabToWindow(src, id, target, index);
    clearDropHints();
    return { action: 'moved' };
  }
  detachTabToNewWindow(src, id, { x: sx, y: sy });
  clearDropHints();
  return { action: 'detached' };
});
ipcMain.handle('tabs:togglePin', (e, id) => { const st = stateFromTabId(id); if (st) togglePinTab(st, id); });

// Tab groups. Membership lives on the tab, the group record on the window —
// all four handlers resolve the window from what they are given (tab id or
// group id) so they always act on the sender's own window, never a global
// "current" one.
ipcMain.handle('tabs:groupAdd', (e, tabId, groupId) => {
  const st = stateFromTabId(tabId);
  if (!st) return null;
  // groupId null/undefined creates a fresh group holding just this tab.
  const group = addTabToGroup(st, tabId, groupId || null);
  pushState(st);
  return group ? { id: group.id, name: group.name, color: group.color, collapsed: group.collapsed } : null;
});
ipcMain.handle('tabs:groupRemove', (e, tabId) => {
  const st = stateFromTabId(tabId);
  if (!st) return;
  removeTabFromGroup(st, tabId);
  pushState(st);
});
// Chrome's group-menu "New tab in group": the tab is created in this
// window, filed into the group right away (which also un-collapses the
// block so the user sees what happened) and becomes the active tab.
ipcMain.handle('tabs:groupNewTab', (e, groupId) => {
  const st = stateFromGroupId(groupId);
  if (!st) return null;
  const id = createTab(st, settings.homepage);
  if (!id) return null;
  const group = addTabToGroup(st, id, groupId);
  pushState(st);
  return group ? { id: group.id, name: group.name, color: group.color, collapsed: group.collapsed } : null;
});
ipcMain.handle('tabs:groupProps', (e, groupId, patch) => {
  const st = stateFromGroupId(groupId);
  if (!st) return null;
  const group = setTabGroupProps(st, groupId, patch);
  pushState(st);
  return group ? { id: group.id, name: group.name, color: group.color, collapsed: group.collapsed } : null;
});
ipcMain.handle('tabs:groupUngroup', (e, groupId) => {
  const st = stateFromGroupId(groupId);
  if (!st) return;
  ungroupAll(st, groupId);
  pushState(st);
});
ipcMain.handle('tabs:groupClose', (e, groupId) => {
  const st = stateFromGroupId(groupId);
  if (!st) return;
  closeTabGroup(st, groupId);
  pushState(st);
});
ipcMain.handle('tabs:toggleMute', (e, id) => {
  const hit = findTab(id);
  if (hit && hit.tab.view) {
    hit.tab.view.webContents.setAudioMuted(!safeCall(() => hit.tab.view.webContents.isAudioMuted(), false));
    hit.tab.statsDirty = true;
    pushState(hit.st);
  }
});
ipcMain.handle('tabs:reopenClosed', (e) => {
  const st = stateFromSender(e.sender);
  if (st) reopenClosedTab(st);
});
ipcMain.handle('tabs:viewSource', (e, id) => {
  const hit = findTab(id);
  if (hit && hit.tab.view) viewPageSource(hit.tab.view.webContents, hit.st);
});

// ---------------- split screen IPC ----------------
// tabs:splitStart — the tab's right-click "Split screen" item: the chosen
//   tab takes the LEFT half immediately and the window enters picking mode
//   (full-window overlay hosting the "choose a tab" panel on the right).
// tabs:splitWith — a click in that picker snaps the partner tab in.
// tabs:splitCancel — Esc / backdrop click: no partner picked, back to one
//   normal tab.
// tabs:splitSwap / tabs:splitClosePane — the divider pill's actions (swap
//   sides; close one side — that side's tab actually closes).
// split:* (send) — the divider view's own drag/swap/reset/exit controls.
ipcMain.handle('tabs:splitStart', (e, id) => {
  const st = stateFromTabId(id);
  if (!st) return;
  if (!st.tabs.get(id)) return;
  if (st.split && st.split.b) return; // already split — the menu item hides itself
  enterSplit(st, id, null);
});
ipcMain.handle('tabs:splitWith', (e, id) => {
  const st = stateFromTabId(id);
  if (!st || !st.split || !st.splitPicking) return;
  if (!st.tabs.get(id) || id === st.split.a) return;
  enterSplit(st, st.split.a, id);
});
ipcMain.handle('tabs:splitCancel', (e) => {
  const st = stateFromEvent(e);
  if (!st || !st.split) return;
  exitSplit(st, st.split.a);
});
ipcMain.handle('tabs:splitSwap', (e) => {
  const st = stateFromEvent(e);
  if (st) swapSplitSides(st);
});
ipcMain.handle('tabs:splitClosePane', (e, side) => {
  const st = stateFromEvent(e);
  if (!st || !st.split) return;
  const id = side === 'a' ? st.split.a : st.split.b;
  if (id) closeTab(st, id);
});
ipcMain.on('split:dragStart', (e) => { const st = stateFromEvent(e); if (st) startSplitDrag(st); });
// The expanded drag layer reports pointer moves with the exact content x —
// the ratio is recomputed from each event (event-rate precision, no 24 ms
// polling grid), but the LAYOUT itself is coalesced to one pass per 16ms
// frame. A gaming mouse can fire moves at 125–1000 Hz; relayouting two live
// WebContentsViews on every one of those events would spend real CPU
// repainting frames nobody can see. Storing the latest ratio and draining it
// once per frame keeps the drag at display smoothness with bounded cost.
let splitMoveTimer = null;
let splitMoveSt = null;
ipcMain.on('split:dragMove', (e, x) => {
  const st = stateFromEvent(e);
  if (!st || !st.splitDragging || !st.split || !st.split.b) return;
  const [width] = st.win.getContentSize();
  let ratio = (Number(x) || 0) / Math.max(1, width);
  ratio = Math.min(SPLIT_MAX_RATIO, Math.max(SPLIT_MIN_RATIO, ratio));
  st.split.ratio = Math.round(ratio * 1000) / 1000;
  if (splitMoveTimer) return; // a layout pass is already queued for this frame
  splitMoveSt = st;
  splitMoveTimer = setTimeout(() => {
    splitMoveTimer = null;
    if (splitMoveSt && winAlive(splitMoveSt) && splitMoveSt.splitDragging) layout(splitMoveSt);
    splitMoveSt = null;
  }, 16);
});
ipcMain.on('split:dragEnd', () => stopSplitDrag());
ipcMain.on('split:reset', (e) => {
  const st = stateFromEvent(e);
  if (st && st.split && st.split.b) animateSplitRatio(st, 0.5, 220); // eased, not snapped
});
ipcMain.on('split:swap', (e) => { const st = stateFromEvent(e); if (st) swapSplitSides(st); });
ipcMain.on('split:exit', (e) => {
  const st = stateFromEvent(e);
  if (st && st.split) exitSplit(st, st.activeId || st.split.a);
});


// Real data from Electron's own process metrics, not a synthetic
// indicator — matched against actual tab titles/URLs where the PID
// corresponds to one of our own tab renderers, so this reads like
// something a person can actually act on (which tab is expensive right
// now) rather than an opaque PID list.
//
// Renderer processes will (and should) outnumber tabs: the toolbar is
// its own renderer, and every out-of-process frame a page embeds — with
// the ad blocker off that's each ad/tracker iframe, plus Chromium's
// built-in PDF viewer frame — runs in its own renderer process too.
// Those all used to show up as identical anonymous "Renderer" rows,
// which read like duplicated processes. Walking each tab's frame tree
// (WebFrameMain.osProcessId) names them after the tab and frame URL
// they actually belong to, so the list explains itself.
function mapTabProcesses(tab, pidToTab) {
  const wc = tab.view.webContents;
  const label = tab.title || tab.url;
  const mainPid = safeCall(() => wc.getOSProcessId(), null);
  if (mainPid) pidToTab.set(mainPid, { title: label, url: tab.url });
  try {
    if (!wc.mainFrame) return;
    for (const frame of wc.mainFrame.framesInSubtree) {
      let pid = 0, frameUrl = '';
      try { pid = frame.osProcessId; frameUrl = frame.url; } catch (e) { continue; } // frame torn down mid-walk
      // The main frame and any same-process iframe are already covered by
      // the tab's own PID; only frames in a genuinely separate renderer
      // process get their own labeled row.
      if (!pid || pidToTab.has(pid)) continue;
      pidToTab.set(pid, { title: 'frame of ' + label, url: frameUrl || '(frame)' });
    }
  } catch (e) { /* frame tree can be torn down mid-walk — harmless */ }
}

ipcMain.handle('perf:getMetrics', () => {
  const pidToTab = new Map();
  for (const st of windows) {
    for (const [, tab] of st.tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      mapTabProcesses(tab, pidToTab);
    }
    // Every window's overlay (toolbar / bookmarks bar / menus — index.html)
    // is a WebContentsView that lives outside the tab map, so without this
    // each was permanently one of the anonymous "Renderer" rows.
    if (overlayAlive(st)) {
      const pid = safeCall(() => st.overlay.webContents.getOSProcessId(), null);
      if (pid) {
        pidToTab.set(pid, {
          title: st.priv ? 'Daybreak toolbar (private window)' : 'Daybreak toolbar UI',
          url: safeCall(() => st.overlay.webContents.getURL(), '') || 'index.html'
        });
      }
    }
  }
  return {
    metrics: app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      cpuPercent: m.cpu ? m.cpu.percentCPUUsage : 0,
      memoryMB: m.memory ? Math.round(m.memory.workingSetSize / 1024) : 0,
      tab: pidToTab.get(m.pid) || null
    })),
    // The tiered tab lifecycle's live picture + the system memory the
    // RAM-pressure tier actually reads. The Performance page renders both.
    lifecycle: lifecycleCounts(),
    memory: (() => {
      const mem = safeCall(() => process.getSystemMemoryInfo(), null);
      if (!mem || typeof mem.total !== 'number' || typeof mem.free !== 'number') return null;
      return { totalMB: Math.round(mem.total / 1024), freeMB: Math.round(mem.free / 1024) };
    })()
  };
});

ipcMain.on('tabs:reorder', (e, orderedIds, movedId) => {
  if (!Array.isArray(orderedIds)) return;
  const st = stateFromSender(e.sender);
  if (!st) return;
  reorderTabs(st, orderedIds, typeof movedId === 'string' ? movedId : null);
  pushState(st);
});

ipcMain.handle('nav:go', (_e, { id, url }) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id); // a frozen page cannot run the navigation
  if (hit && hit.tab.view) {
    // A user-driven navigation cancels a pending snapshot restore — the
    // saved state belongs to the page the tab WAS on, not this one.
    hit.tab.needsRestore = false;
    hit.tab.pageState = null;
    const goUrl = resolveInput(url);
    // A typed or dropped local PDF path opens in the reader, not the
    // platform plugin — the same mapping every other tab path uses.
    hit.tab.view.webContents.loadURL(pdfTabUrlFor(goUrl) || goUrl);
  }
});

ipcMain.handle('nav:back', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit) goBackInTab(hit.st, id);
});

ipcMain.handle('nav:forward', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view && hit.tab.view.webContents.navigationHistory.canGoForward()) hit.tab.view.webContents.navigationHistory.goForward();
});

ipcMain.handle('nav:reload', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit) reloadTab(hit.tab);
});

// ---------------- IPC: error page actions ----------------

// The error page doesn't know its own tab id — the sending webContents IS
// the identity (same lookup pattern as the click-away relay below, but
// restricted to tab views only: the overlay must never match). The id rides
// along for callers that need it (the password-capture handler keys its
// pending save bar on it).
function tabFromSender(sender) {
  for (const st of windows) {
    for (const [id, tab] of st.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents === sender) return { st, tab, id };
    }
  }
  return null;
}

// ---------------- IPC: tab lifecycle signals ----------------
//
// Two tiny pings from tab-preload.js drive the state side of the tiered
// lifecycle. All DOM work happens here, in the main process, via the
// collector scripts — the preload only reports the moments.

// visibilitychange → hidden. This is the moment the scroll + form snapshot
// is taken (the Chromium-recommended one): the page can no longer change
// under us, and unlike beforeunload this ALWAYS runs before a later
// freeze/discard decision, whether the renderer dies by our hand or the
// system's.
ipcMain.on('page:visibility', (e, hidden) => {
  const hit = tabFromSender(e.sender);
  if (!hit) return;
  if (hidden !== true) { hit.tab.everVisible = true; return; }
  // A tab that was BORN hidden (background open, startup restore) fires one
  // visibilitychange as Chromium applies its real initial state — long
  // before any user state exists. That empty read is not news: it must not
  // evict the live snapshot, so it is ignored here. Such tabs are
  // snapshotted live by the pre-discard / pre-archive collector instead.
  if (!hit.tab.everVisible) return;
  const wc = hit.tab.view.webContents;
  if (hit.tab.loading || wc.isDestroyed()) return;
  wc.executeJavaScript(LIFE_SNAPSHOT_SCRIPT, true)
    .then((snap) => storePageState(hit.tab, snap))
    .catch(() => { /* renderer gone — the pre-discard collector retries */ });
});

// First input/change on the page: mark it form-dirty. A typed-into page is
// untouchable in every tier until its next real navigation.
ipcMain.on('page:form-dirty', (e) => {
  const hit = tabFromSender(e.sender);
  if (!hit) return;
  hit.tab.formDirty = true;
  applyTabThrottle(hit.st, hit.id, hit.tab);
});

// ---------------- IPC: archived tabs ("deep parking") ----------------
//
// Archive mode: the user parks a tab they are done with but not done with
// FOREVER. The renderer is closed and only the cheap facts survive — URL,
// title, favicon, pinned flag, the scroll+form snapshot, a timestamp — in
// archived-tabs.json. Nothing else stays in RAM. Restoring opens a fresh
// tab at the parked URL and plays the snapshot back.
let archivedTabs = loadJSON('archived-tabs.json', []);
if (!Array.isArray(archivedTabs)) archivedTabs = [];

function saveArchivedTabs() {
  saveJSONDebounced('archived-tabs.json', () => archivedTabs);
  broadcastStoreDebounced('archived');
}

async function archiveTabRecord(st, id) {
  const tab = st.tabs.get(id);
  if (!tab) return { ok: false };
  if (!tab.url || /^daybreak:\/\/newtab\/?$/i.test(tab.url)) return { ok: false, home: true };
  // Last-chance snapshot, exactly like the discard tier: a tab that was
  // BORN hidden (background open) never fired visibilitychange, so its
  // snapshot may not exist yet. A frozen page cannot run the collector,
  // but a frozen page was hidden and already snapshotted.
  const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
  if (wc && !tab.frozen && !tab.loading && !safeCall(() => wc.isDevToolsOpened(), false)) {
    // Fresh capture every time — see discardTab. A frozen page cannot run
    // the collector; it keeps the snapshot it made when it went hidden.
    try {
      const snap = await Promise.race([
        wc.executeJavaScript(LIFE_SNAPSHOT_SCRIPT, true),
        new Promise((res) => setTimeout(() => res(null), 1200))
      ]);
      storePageState(tab, snap);
    } catch (e) { /* park it without a snapshot */ }
  }
  archivedTabs.unshift({
    id: randomUUID(),
    url: tab.url,
    title: tab.title || tab.url || 'New Tab',
    favicon: tab.favicon || null,
    pinned: !!tab.pinned,
    pageState: tab.pageState || null,
    archivedAt: Date.now()
  });
  if (archivedTabs.length > ARCHIVED_MAX) archivedTabs.length = ARCHIVED_MAX;
  saveArchivedTabs();
  // closeTab also lists the tab in the reopen stack (normal windows), so
  // Ctrl+Shift+T brings a just-archived tab straight back if that is what
  // the user actually wanted.
  closeTab(st, id);
  return { ok: true };
}

ipcMain.handle('tabs:archive', async (_e, id) => {
  const hit = findTab(id);
  if (!hit) return { ok: false };
  return await archiveTabRecord(hit.st, id);
});

// ---------------- IPC: manual Memory Saver (tab context menu) ----------------
// "Memory save" on a tab's right-click menu parks that tab NOW, without
// waiting for the freeze delay — in ONE click. It is the user explicitly
// overriding the protection list for one tab, so it is broader than the
// automatic sweep: form-dirty and live-connection tabs may be frozen on
// request (freezing keeps DOM and typed values in RAM; nothing is lost),
// and there is no "measuring" round-trip that could refuse the first click.
// The hard limits still apply: Memory Saver must be on, and the active,
// pinned, loading and audible tabs are untouchable (the menu hides the item
// there; main.js re-checks so a stale overlay can never force a freeze
// through). Before the freeze lands, a FRESH scroll+form snapshot is taken
// — the one moment the page can still run the collector — so the freeze
// watchdog's cache-reload (and any later discard) can put the tab back
// exactly where the user left it, typed values included.
// ---- Memory Saver per-tab accounting ------------------------------------
//
// The hover card shows HOW MUCH memory a parked tab is freeing. The unit
// is the tab's renderer process working set (app.getAppMetrics matched by
// the renderer's OS PID — the same source the Performance page's task
// table uses). Measured:
//   - at the moment a tab is FROZEN (tier 2 / manual park) → _memAtParkMB;
//     the hover then subtracts the process's CURRENT working set, so the
//     number is the real, current saving, not a guess;
//   - at the moment a tab is DISCARDED (tier 3 / pressure / force-fresh) →
//     _memGoneMB: the process dies, so its whole working set at death is
//     what came back to the system.
// A failed measurement answers honestly instead of silently: the hover row
// still reports the park, just without a number it does not have.
function tabWorkingSetMB(wc) {
  if (!wc || wc.isDestroyed()) return 0;
  const pid = safeCall(() => wc.getOSProcessId(), 0);
  if (!pid) return 0;
  try {
    const m = app.getAppMetrics().find((x) => x.pid === pid);
    if (!m || !m.memory) return 0;
    // One decimal of MB: a whole-MB figure rounds a small parked tab down to
    // 0, which then read as "nothing was saved" in the hover card.
    return Math.round(((m.memory.workingSetSize || 0) / 1024) * 10) / 10; // KB → MB
  } catch (e) { return 0; }
}

// The hover card's "how much is parked tab freeing" read. Only answers for
// tabs the Memory Saver actually parked: frozen (tier 2 — saving is the
// park-time working set minus what the frozen process still holds) or
// discarded (tier 3 — the whole renderer working set at death). Memory
// Saver off → no answer; the row simply never shows. A measurement that
// failed (no process metrics, a zero working set) still answers with
// savedMB: null — the card then shows the park WITHOUT a made-up number,
// because "hover a parked tab and learn nothing" was the report.
ipcMain.handle('tabs:memInfo', (_e, id) => {
  if (settings.memorySaverEnabled !== true) return null;
  const hit = findTab(id);
  if (!hit) return null;
  const tab = hit.tab;
  if (tab.frozen) {
    if (tab._memAtParkMB > 0) {
      const now = tab.view && !tab.view.webContents.isDestroyed() ? tabWorkingSetMB(tab.view.webContents) : 0;
      const saved = Math.max(0, Math.round((tab._memAtParkMB - now) * 10) / 10);
      if (saved >= 0.1) return { tier: 'frozen', savedMB: saved, parkedMB: tab._memAtParkMB };
      // Frozen but the process has not given anything measurable back yet —
      // still a parked tab; the card says so without inventing a figure.
      return { tier: 'frozen', savedMB: null, parkedMB: tab._memAtParkMB };
    }
    return { tier: 'frozen', savedMB: null };
  }
  if (!tab.view && tab._memGoneMB > 0) {
    return { tier: 'discarded', savedMB: tab._memGoneMB };
  }
  if (!tab.view) return { tier: 'discarded', savedMB: null };
  return null;
});

ipcMain.handle('tabs:memorySave', async (_e, id) => {
  const st = stateFromTabId(id);
  if (!st || settings.memorySaverEnabled !== true) return { ok: false, reason: 'off' };
  let tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, reason: 'discarded' };
  if (id === st.activeId || tab.pinned || tab.loading || tabAudible(tab)) return { ok: false, reason: 'protected' };
  if (safeCall(() => tab.view.webContents.isDevToolsOpened(), false)) return { ok: false, reason: 'protected' };
  if (tab.frozen) return { ok: true, frozen: true }; // already parked — idempotent
  // Fresh snapshot + thumbnail while the page can still run/paint. Both
  // bounded: a page wedged by its own scripts must not hang the menu. On a
  // failed read the EXISTING visibilitychange snapshot / older thumbnail is
  // kept — a stale one still beats none.
  const wc = tab.view.webContents;
  try {
    const [snap] = await Promise.all([
      Promise.race([
        wc.executeJavaScript(LIFE_SNAPSHOT_SCRIPT, true),
        new Promise((res) => setTimeout(() => res(null), 900))
      ]),
      captureParkPreview(st, tab)
    ]);
    if (typeof snap === 'string' && snap !== 'null') storePageState(tab, snap);
  } catch (e) { /* park it with the snapshot it has */ }
  // The await above opened a window — the user may have clicked the tab
  // meanwhile. Re-check before freezing anything.
  tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed() || id === st.activeId) return { ok: false, reason: 'protected' };
  const ok = freezeTab(st, id, tab);
  if (ok) pushState(st); // dim the chip immediately, not at the next unrelated push
  return { ok, frozen: true };
});

ipcMain.handle('tabs:memoryResume', (_e, id) => {
  const st = stateFromTabId(id);
  if (!st) return { ok: false };
  const tab = st.tabs.get(id);
  if (!tab || !tab.frozen) return { ok: true };
  unfreezeTab(st, id);
  pushState(st); // the chip un-dims right away (unfreeze itself is async)
  return { ok: true };
});

// Hover-card thumbnail. The ACTIVE tab (full-size view) is captured live;
// background tabs fall back to the last switch-away snapshot in tab._preview
// (a zero-sized view yields an empty image, so capture is skipped for them).
// The response carries the URL the thumbnail belongs to — the overlay drops
// answers whose URL no longer matches the tab it is showing.
ipcMain.handle('tabs:preview', async (e, id) => {
  const st = stateFromSender(e.sender);
  if (!st) return { ok: false };
  const tab = st.tabs.get(id);
  if (!tab) return { ok: false };
  const cached = tab._preview;
  // Live capture needs a renderer that still paints — a FROZEN page's
  // compositor is parked, so the capture request may never come back; the
  // park-time thumbnail (captureParkPreview) is exactly the frame the user
  // wants there anyway. Discarded tabs have no view at all.
  if (tab.view && !tab.view.webContents.isDestroyed() && !tab.loading && !tab.frozen) {
    const wc = tab.view.webContents;
    try {
      const img = await wc.capturePage();
      if (img && !img.isEmpty()) {
        const jpeg = img.resize({ width: 360, quality: 'good' }).toJPEG(52);
        if (jpeg && jpeg.length) {
          const dataUrl = PREVIEW_DATA_URL_PREFIX + jpeg.toString('base64');
          tab._preview = { url: tab.url, data: dataUrl };
          return { ok: true, url: tab.url, dataUrl };
        }
      }
    } catch (err) { /* fall through to the cache */ }
  }
  if (cached && cached.url === tab.url && cached.data) {
    return { ok: true, url: tab.url, dataUrl: cached.data };
  }
  return { ok: false, url: tab.url, frozen: !!tab.frozen, discarded: !tab.view };
});

ipcMain.handle('archived:list', () => {
  // The snapshot itself is internal state — the pages list parked tabs plus
  // a hasSnapshot flag (a future UI can hint "restores scroll").
  return archivedTabs.map((r) => ({ id: r.id, url: r.url, title: r.title, favicon: r.favicon, pinned: r.pinned, archivedAt: r.archivedAt, hasSnapshot: !!r.pageState }));
});

ipcMain.handle('archived:restore', (_e, id) => {
  const st = stateFromSender(_e.sender);
  if (!st) return { ok: false };
  const idx = archivedTabs.findIndex((r) => r.id === id);
  if (idx < 0) return { ok: false };
  const rec = archivedTabs[idx];
  archivedTabs.splice(idx, 1);
  const newId = createTab(st, rec.url, { pinned: !!rec.pinned });
  if (newId && rec.pageState) {
    const tab = st.tabs.get(newId);
    if (tab) { tab.pageState = rec.pageState; tab.needsRestore = true; }
  }
  saveArchivedTabs();
  return { ok: !!newId };
});

ipcMain.handle('archived:remove', (_e, id) => {
  const before = archivedTabs.length;
  archivedTabs = archivedTabs.filter((r) => r.id !== id);
  if (archivedTabs.length !== before) saveArchivedTabs();
  return { ok: archivedTabs.length !== before };
});

ipcMain.handle('archived:clear', () => {
  archivedTabs = [];
  saveArchivedTabs();
  return { ok: true };
});

// "Reload" on an error page: retry the URL that failed. Guarded against
// retrying daybreak://error itself, which would just redraw the same page
// in a loop.
ipcMain.on('error:retry', (e, url) => {
  const hit = tabFromSender(e.sender);
  if (!hit) return;
  const target = (typeof url === 'string' && url) ? url : (hit.tab.pendingError && hit.tab.pendingError.url) || '';
  // Only daybreak://error itself is forbidden here (retrying it would loop
  // the error page into itself). A crashed INTERNAL page (daybreak://newtab
  // and friends) is a legitimate retry target — the old blanket daybreak:
  // check made Reload a silent no-op on those.
  if (!target || /^daybreak:\/\/error(\?|$)/i.test(target)) return;
  hit.tab.view.webContents.loadURL(target).catch(() => {});
});

// "Proceed anyway (unsafe)" on a certificate error page: bind the exception
// to the exact host+fingerprint pair that was actually denied, then load
// again — the certificate-error handler above will now accept it.
ipcMain.on('error:accept-cert', (e, url) => {
  const hit = tabFromSender(e.sender);
  if (!hit) return;
  let host = '';
  try { host = new URL(String(url || '')).hostname; } catch (err) { /* deny below */ }
  const fingerprint = host && lastDeniedCert.get(host);
  if (!host || !fingerprint) return; // no real denial ever recorded — refuse to invent one
  if (!allowedCerts.has(host)) allowedCerts.set(host, new Set());
  allowedCerts.get(host).add(fingerprint);
  hit.tab.view.webContents.loadURL(String(url)).catch(() => {});
});

// ---------------- IPC: window controls ----------------

// Window-control IPC is addressed to the sender's own window — with two
// windows open, each overlay's buttons must drive its own BaseWindow.
ipcMain.handle('win:minimize', (e) => { const st = stateFromSender(e.sender); if (st && winAlive(st)) st.win.minimize(); });
ipcMain.handle('win:maximize', (e) => {
  const st = stateFromSender(e.sender);
  if (!st || !winAlive(st)) return;
  if (st.win.isMaximized()) st.win.unmaximize(); else st.win.maximize();
});
ipcMain.handle('win:close', (e) => { const st = stateFromSender(e.sender); if (st && winAlive(st)) st.win.close(); });
ipcMain.handle('win:isMaximized', (e) => {
  const st = stateFromSender(e.sender);
  return st && winAlive(st) ? st.win.isMaximized() : false;
});

// Reserve extra overlay height for a floating menu/find-bar so it isn't
// clipped at the toolbar's normal bottom edge (see the overlayExtra note
// above layout()).
ipcMain.on('ui:setOverlayExtra', (e, extra) => {
  const st = stateFromSender(e.sender);
  if (!st) return;
  st.overlayExtra = Math.max(0, Number(extra) || 0);
  layout(st);
});

// A wheel event that landed on the overlay while a floating menu (or the
// find bar) holds extra overlay height over the page. WebContentsView has
// no click-through, so the grown strip swallows the wheel and the page
// could not scroll until the menu closed — the "open any popup menu and
// the page stops scrolling" report. The overlay renderer relays the wheel
// here; it is re-emitted into the view under the cursor as a real
// mouse-wheel input at the same on-screen position (y minus the toolbar
// strip), so the page scrolls under the open menu exactly like in a normal
// browser. The wheel does NOT close the menu — Chrome behaves the same.
ipcMain.on('ui:forwardWheel', (e, p) => {
  const st = stateFromSender(e.sender);
  if (!st || !winAlive(st) || st.splitPicking) return;
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return;
  const y = Math.round(p.y) - chromeHeight();
  if (y < 0) return; // over the toolbar strip itself — not a page scroll
  // Split mode: the wheel goes to whichever pane sits under the cursor,
  // with x re-offset into that pane's own coordinate space.
  let view = null;
  let vx = Math.round(p.x);
  if (st.split && st.split.b && st.tabs.get(st.split.a) && st.tabs.get(st.split.b)) {
    const width = st.win.getContentSize()[0];
    const leftW = Math.round((width - SPLIT_DIVIDER_W) * st.split.ratio);
    const right = st.tabs.get(st.split.b);
    const left = st.tabs.get(st.split.a);
    if (Math.round(p.x) < leftW) { view = left && left.view; }
    else { view = right && right.view; vx = Math.round(p.x) - leftW - SPLIT_DIVIDER_W; }
  } else {
    const tab = st.tabs.get(st.activeId);
    view = tab && tab.view;
  }
  if (!view || view.webContents.isDestroyed()) return;
  const b = view.getBounds();
  try {
    view.webContents.sendInputEvent({
      type: 'mouseWheel',
      x: Math.max(0, Math.min(vx, b.width - 1)),
      y: Math.max(0, Math.min(y, b.height - 1)),
      deltaX: Number(p.dx) || 0,
      deltaY: Number(p.dy) || 0,
      canScroll: true
    });
  } catch (err) { /* destroyed mid-call */ }
});

// The overlay only covers the toolbar strip, so a click on the PAGE below
// it never reaches the overlay document — which is how an open dropdown
// used to stay open (and keep reserving a dead strip of overlay over the
// page) after the user had clearly clicked somewhere else. Every tab
// relays a bare mousedown here (tab-preload.js); the window's overlay is
// told to close its floating UI. The overlay itself decides whether that
// also shrinks its bounds — it must not while the find bar is open, since
// the find bar lives in that reserved space.
ipcMain.on('page:click', (e) => {
  const st = stateFromSender(e.sender);
  if (st && overlayAlive(st)) st.overlay.webContents.send('ui:click-away');
});

// Dropping a dragged link (or image) — the drag relay in tab-preload.js
// reports the URL here. The URL is re-validated in this process: http(s) is
// loaded as given, a bare domain is resolved like the address bar would,
// and our own daybreak:// pages open as tabs too. The link becomes a normal
// tab of the SENDER's window, so a private window's dropped links stay
// private. Anything else (other schemes, empty strings) is ignored.
ipcMain.on('page:drop-link', (e, url) => {
  const st = stateFromSender(e.sender);
  if (!st || typeof url !== 'string') return;
  const target = url.trim();
  if (!target) return;
  if (/^daybreak:\/\//i.test(target)) { createTab(st, target); return; }
  if (/^https?:\/\//i.test(target)) { createTab(st, target); return; }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && looksLikeUrl(target)) createTab(st, normalizeUrl(target));
});

// Manual window dragging (BaseWindow + multiple WebContentsViews doesn't
// reliably honor -webkit-app-region: drag, so the tab row implements this
// itself using real screen coordinates from mouse events). This only needs
// mousedown/mousemove within the toolbar's own bounds, so — unlike resize —
// it doesn't need the overlay to cover the full window.
ipcMain.handle('win:getPosition', (e) => {
  const st = stateFromSender(e.sender);
  return st && winAlive(st) ? st.win.getPosition() : [0, 0];
});
ipcMain.on('win:setPosition', (e, { x, y }) => {
  const st = stateFromSender(e.sender);
  if (!st || !winAlive(st)) return;
  if (st.dragFixedSize) {
    // Explicitly re-assert the size we started the drag with on every
    // single move. Something during a drag — crossing monitors with
    // different DPI scaling, or Windows silently restoring a previous
    // pre-snap size — was letting the window grow, even though nothing in
    // this app ever asks for that. Pinning width/height on every update
    // corrects it within one frame instead of trying to prevent whatever
    // is causing it.
    st.win.setBounds({ x: Math.round(x), y: Math.round(y), width: st.dragFixedSize.width, height: st.dragFixedSize.height });
  } else {
    st.win.setPosition(Math.round(x), Math.round(y), false);
  }
});
ipcMain.on('win:dragStart', (e) => {
  const st = stateFromSender(e.sender);
  if (!st) return;
  st.dragging = true;
  if (winAlive(st)) {
    // Also turn off resizing for the duration — belt-and-suspenders against
    // Windows Snap Assist, which targets resizable windows moved near a
    // screen edge, on top of the explicit size-pinning below.
    st.win.setResizable(false);
    const b = st.win.getBounds();
    st.dragFixedSize = { width: b.width, height: b.height };
  }
});
ipcMain.on('win:dragEnd', (e) => {
  const st = stateFromSender(e.sender);
  if (!st) return;
  st.dragging = false;
  st.dragFixedSize = null;
  if (winAlive(st)) st.win.setResizable(true);
  layout(st); // catch up on anything a suppressed resize event would have applied
});

// Note on resizing: a custom in-page resize-handle scheme would need the
// overlay to cover the whole window with click-through for everywhere else,
// but WebContentsView has no setIgnoreMouseEvents/click-through mechanism
// to make that safe (that's what crashed here). So resizing relies on the
// native OS resize border instead — BaseWindow is still constructed with
// resizable: true, and Electron keeps a frameless window's edges
// grab-able for resize even with no visible frame.

// ---------------- IPC: find in page ----------------

ipcMain.handle('find:start', (_e, { id, text, forward }) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view && text) hit.tab.view.webContents.findInPage(text, { forward: forward !== false, findNext: false });
});
ipcMain.handle('find:next', (_e, { id, text, forward }) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view && text) hit.tab.view.webContents.findInPage(text, { forward: forward !== false, findNext: true });
});
ipcMain.handle('find:stop', (_e, id) => {
  const hit = findTab(id);
  if (hit && hit.tab.view) hit.tab.view.webContents.stopFindInPage('clearSelection');
});

// ---------------- IPC: zoom ----------------

ipcMain.handle('zoom:in', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view) hit.tab.view.webContents.setZoomLevel(hit.tab.view.webContents.getZoomLevel() + 0.5);
});
ipcMain.handle('zoom:out', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view) hit.tab.view.webContents.setZoomLevel(hit.tab.view.webContents.getZoomLevel() - 0.5);
});
ipcMain.handle('zoom:reset', (_e, id) => {
  const hit = findTab(id);
  if (hit) ensureTabRunning(hit.st, id);
  if (hit && hit.tab.view) hit.tab.view.webContents.setZoomLevel(0);
});

// ---------------- IPC: bookmarks ----------------

// Keep a bookmark in step with its site: when a bookmarked page commits a
// new title or favicon, the stored bookmark adopts them (unless the "title"
// is just the URL, or the favicon is not a real icon URL). Called from the
// page-title-updated and page-favicon-updated handlers, so a site that
// renamed or re-branded shows its CURRENT name and icon on the bar, the
// manager page and the New Tab tiles instead of the ones from the day it
// was bookmarked. The change flows through saveBookmarks() — which also
// broadcasts to every open internal page — plus pushStateAll() so the bar
// and star states catch up in every window.
function syncBookmarkForTab(tab) {
  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) return;
  const b = bookmarks.find((x) => x.url === tab.url);
  if (!b) return;
  let changed = false;
  const t = String(tab.title || '').trim();
  if (t && t !== b.title && t !== tab.url) { b.title = t.slice(0, 500); changed = true; }
  if (tab.favicon && tab.favicon !== b.favicon && /^(https?:\/\/|data:image\/)/i.test(tab.favicon)) { b.favicon = tab.favicon; changed = true; }
  if (changed) {
    saveBookmarks();
    pushStateAll();
  }
}

ipcMain.handle('bookmarks:list', () => bookmarks);
ipcMain.handle('bookmarks:add', (_e, { url, title, favicon, folderId }) => {
  if (!bookmarks.some((b) => b.url === url)) {
    const fid = validFolderId(folderId);
    bookmarks.push(Object.assign(
      { id: randomUUID(), url, title: title || url, favicon: favicon || null, timestamp: Date.now() },
      fid ? { folderId: fid } : {}
    ));
    saveBookmarks();
    // Bookmarks are global data; every open window's bar and star states
    // resync, not just the one the change came from.
    pushStateAll();
  }
  return bookmarks;
});
ipcMain.handle('bookmarks:remove', (_e, id) => {
  const gone = bookmarks.find((b) => b.id === id);
  bookmarks = bookmarks.filter((b) => b.id !== id);
  // The New Tab tile preferences are keyed by URL — a bookmark that no
  // longer exists must not leave a dead "hidden"/"ordered" entry behind.
  if (gone) pruneTilePrefsFor(gone.url);
  saveBookmarks();
  pushStateAll();
  return bookmarks;
});
ipcMain.handle('bookmarks:removeByUrl', (_e, url) => {
  const gone = bookmarks.some((b) => b.url === url);
  bookmarks = bookmarks.filter((b) => b.url !== url);
  if (gone) pruneTilePrefsFor(url);
  saveBookmarks();
  pushStateAll();
  return bookmarks;
});

// Rename / re-URL an existing bookmark (bookmark chip right-click → Edit).
ipcMain.handle('bookmarks:update', (_e, { id, patch }) => {
  const b = bookmarks.find((x) => x.id === id);
  if (!b || !patch || typeof patch !== 'object') return bookmarks;
  if (typeof patch.url === 'string' && patch.url.trim()) {
    // Same resolution rules as the address bar (resolveInput), so typing
    // "example.com" in the editor produces a real URL instead of a dead
    // bookmark, and pasted text is treated like a search only if it
    // genuinely doesn't look like a URL.
    const oldUrl = b.url;
    b.url = resolveInput(patch.url);
    // Tile preferences are keyed by URL: an edit must carry them over, or
    // a hidden or hand-placed tile would silently "reset" after a rename.
    if (b.url !== oldUrl) {
      ['hiddenTiles', 'tileOrder'].forEach((key) => {
        const list = settings[key];
        if (Array.isArray(list) && list.includes(oldUrl)) {
          settings[key] = list.map((u) => (u === oldUrl ? b.url : u));
          saveSettings();
        }
      });
    }
  }
  if (typeof patch.title === 'string') {
    const t = patch.title.trim();
    b.title = t || b.url; // an emptied name falls back to the URL, like Chrome
  }
  // Move between folders: null / '' puts the bookmark back at the top
  // level, a valid id moves it into that folder, an unknown id is ignored.
  if (patch.folderId === null || typeof patch.folderId === 'string') {
    const fid = validFolderId(patch.folderId);
    if (fid) b.folderId = fid; else delete b.folderId;
  }
  saveBookmarks();
  // Bookmarks are global data; every open window's bar and star states resync.
  pushStateAll();
  return bookmarks;
});

// Drag-to-reorder, scoped to one folder or to the top level. The renderer
// sends { ids, folderId } — every listed id joins that scope (which is how
// the manager page's drag moves a bookmark between folder sections) and
// takes the given order; bookmarks not mentioned keep their relative order,
// wherever they live. A bare array (older callers, the whole list) behaves
// as the top-level scope. The stored array stays the single source of truth
// behind the bar, the tiles and the manager page.
ipcMain.on('bookmarks:reorder', (_e, payload) => {
  let ids = null;
  let fid = null;
  if (Array.isArray(payload)) {
    ids = payload;
  } else if (payload && typeof payload === 'object' && Array.isArray(payload.ids)) {
    ids = payload.ids;
    fid = validFolderId(payload.folderId); // null = top level
  }
  if (!ids) return;
  for (const id of ids) {
    const b = bookmarks.find((x) => x.id === id);
    if (!b) continue;
    if (fid) b.folderId = fid; else delete b.folderId;
  }
  const byId = new Map(bookmarks.map((b) => [b.id, b]));
  const next = [];
  for (const id of ids) {
    const b = byId.get(id);
    if (b) { next.push(b); byId.delete(id); }
  }
  for (const b of byId.values()) next.push(b);
  bookmarks = next;
  saveBookmarks();
  pushStateAll();
});

// ---------------- IPC: bookmark folders ----------------

// Folders group bookmarks on the manager page and on the bookmarks bar
// (a folder chip opens a menu of its members). They are one level deep —
// no nesting — and deleting one never destroys anything: its bookmarks
// move back to the top level.
ipcMain.handle('folders:list', () => bookmarkFolders);
ipcMain.handle('folders:create', (_e, name) => {
  const n = String(name == null ? '' : name).trim().slice(0, 100) || 'New folder';
  const folder = { id: randomUUID(), name: n, createdAt: Date.now() };
  bookmarkFolders.push(folder);
  saveBookmarks();
  pushStateAll();
  return { ok: true, folder, folders: bookmarkFolders, bookmarks };
});
ipcMain.handle('folders:rename', (_e, payload) => {
  const id = payload && typeof payload === 'object' ? payload.id : null;
  const name = payload && typeof payload === 'object' ? String(payload.name == null ? '' : payload.name).trim().slice(0, 100) : '';
  const f = bookmarkFolders.find((x) => x.id === id);
  if (!f) return { ok: false, error: 'That folder no longer exists.' };
  if (name) f.name = name;
  saveBookmarks();
  pushStateAll();
  return { ok: true, folders: bookmarkFolders, bookmarks };
});
ipcMain.handle('folders:delete', (_e, id) => {
  const f = bookmarkFolders.find((x) => x.id === id);
  if (!f) return { ok: false };
  bookmarkFolders = bookmarkFolders.filter((x) => x.id !== id);
  let moved = false;
  bookmarks.forEach((b) => { if (b && b.folderId === id) { delete b.folderId; moved = true; } });
  saveBookmarks();
  pushStateAll();
  return { ok: true, folders: bookmarkFolders, bookmarks };
});
// Folder chips on the bookmarks bar drag-reorder among themselves, the same
// gesture the bookmark chips have always had. The payload is the full
// folder-chip order from the bar; unknown ids are ignored, folders missing
// from the payload keep their relative order at the end (a drag commit is
// always built from the live DOM, so this is only a corruption guard).
ipcMain.on('folders:reorder', (_e, payload) => {
  const ids = Array.isArray(payload) ? payload.filter((x) => typeof x === 'string') : null;
  if (!ids || !ids.length) return;
  const byId = new Map(bookmarkFolders.map((f) => [f.id, f]));
  const next = [];
  for (const id of ids) {
    const f = byId.get(id);
    if (f) { next.push(f); byId.delete(id); }
  }
  for (const f of byId.values()) next.push(f);
  bookmarkFolders = next;
  saveBookmarks();
  pushStateAll();
});

// ---------------- IPC: history ----------------

// The list response decorates each entry with the site's learned favicon
// from the shared cache (the same map the frequent tiles and the Passwords
// page read), so the New Tab's Recently visited widget — and the History
// page rows — can show the real site icon instead of a letter avatar
// without a second IPC round-trip.
ipcMain.handle('history:list', () => history.map((h) => {
  if (!h || !/^https?:\/\//i.test(String(h.url || ''))) return h;
  const fav = faviconCache.get(hostnameOf(h.url));
  return fav ? Object.assign({}, h, { favicon: fav }) : h;
}));
ipcMain.handle('history:remove', (_e, id) => {
  history = history.filter((h) => h.id !== id);
  saveHistory();
  return history;
});
ipcMain.handle('history:clear', () => {
  history = [];
  saveHistory();
  return history;
});

// ---------------- IPC: data export / import (bookmarks, history, passwords) ----------------

// Bookmarks, history and passwords can be exported to and imported from a
// plain, versioned .json file — a small local backup/transfer story. The
// file path ALWAYS comes from a native save/open dialog shown here in the
// main process, never from the renderer: an internal page can only ask
// "show the dialog", it can never name a file to write to or read from.
// Imports are merges, not replacements — nothing the user already has is
// ever deleted or overwritten — and duplicates are skipped rather than
// doubled (bookmarks by URL, history entries by URL + timestamp, logins by
// host + username). The passwords export is the one deliberate exception
// to "nothing sensitive leaves the app": the on-disk store is unreadable
// on any other machine, so a MOVE needs a readable file — the page warns
// and asks before every passwords export.

const EXPORT_VERSION = 1;
// Sanity cap for a single import, so a pathological file can't stall the
// app or blow past the history ceiling in one go.
const IMPORT_MAX_ITEMS = 5000;

function dateStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

// The dialog should open over the window the page lives in — the sender is
// a tab view, so resolve it back to its window (null parent is fine: the
// dialog just opens detached).
function dialogParentFor(sender) {
  const hit = tabFromSender(sender);
  return hit && winAlive(hit.st) ? hit.st.win : null;
}

// Calendar export: the whole planner (calendars + events) as one versioned,
// pretty-printed document. Events carry the NAME of their calendar — the
// import pass recreates calendars by name and reattaches events, so ids
// never leave the device. Nothing here is sensitive beyond what the user
// chose to write down, so there is no warning dialog.
async function exportCalendarDocument(e) {
  let docs = '';
  try { docs = app.getPath('documents'); } catch (err) { /* dialog picks its own default */ }
  const { canceled, filePath } = await dialog.showSaveDialog(dialogParentFor(e.sender), {
    title: 'Export calendar',
    defaultPath: path.join(docs, 'daybreak-calendar-' + dateStamp() + '.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const nameOf = (id) => {
      const c = calendarStore.calendars.find((x) => x.id === id);
      return c ? c.name : '';
    };
    const payload = {
      app: 'daybreak',
      kind: 'calendar',
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      count: calendarStore.events.length,
      calendars: calendarStore.calendars.map((c) => ({ name: c.name || 'Calendar', color: c.color || '#6d4aff' })),
      events: calendarStore.events.filter(validEvent).map((ev) => ({
        calendar: nameOf(ev.calId),
        title: ev.title || '',
        allDay: ev.allDay === true,
        start: ev.start,
        end: ev.end,
        location: ev.location || '',
        notes: ev.notes || ''
      }))
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
    return { ok: true, path: filePath, count: payload.events.length };
  } catch (err) {
    return { ok: false, error: 'Could not write the file: ' + ((err && err.message) || 'unknown error') };
  }
}

// One normalized shape for both kinds: {url, title, timestamp[, favicon]}.
// Rows without a usable http(s) URL are dropped (the caller counts them as
// skipped), so a daybreak:// URL or a search-query string can never become
// a dead imported entry.
function normalizeImportItem(raw, withFavicon) {
  if (!raw || typeof raw !== 'object') return null;
  let url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) {
    // Only bare domains are rescued here, resolved the way the address bar
    // would resolve them. Anything else carrying a scheme (daybreak://,
    // file://, ftp://, javascript:, …) or that just doesn't look like a URL
    // is skipped — an imported row must be a real, loadable web address.
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || !looksLikeUrl(url)) return null;
    url = normalizeUrl(url);
  }
  const title = String(raw.title || raw.name || '').trim().slice(0, 500) || url;
  let timestamp = Number(raw.timestamp);
  if (!isFinite(timestamp) || timestamp <= 0) timestamp = Date.now();
  const item = { url, title, timestamp };
  if (withFavicon) {
    item.favicon = typeof raw.favicon === 'string' && /^(https?:\/\/|data:image\/)/i.test(raw.favicon)
      ? raw.favicon.slice(0, 20000)
      : '';
  }
  return item;
}

ipcMain.handle('data:export', async (e, kind) => {
  if (kind !== 'bookmarks' && kind !== 'history' && kind !== 'passwords' && kind !== 'calendar') return { ok: false, error: 'Unknown data type.' };
  // The export carries the data, not internal bookkeeping: ids are
  // regenerated on import, so they are left out here on purpose.
  let items;
  if (kind === 'calendar') {
    // Calendars and events leave as one document: every event rides the
    // NAME of its calendar (ids are regenerated on import, so names are
    // the stable join key — the same contract the bookmark folders use).
    return exportCalendarDocument(e);
  } else if (kind === 'bookmarks') {
    // Folders ride along by NAME (ids are regenerated on import): each row
    // carries the name of its folder, and the folders list keeps empty
    // folders from being lost.
    const folderNameOf = (id) => {
      if (!id) return '';
      const f = bookmarkFolders.find((x) => x.id === id);
      return f ? f.name : '';
    };
    items = bookmarks.map((r) => ({
      title: r.title || '',
      url: r.url,
      timestamp: r.timestamp || Date.now(),
      favicon: r.favicon || '',
      folder: folderNameOf(r.folderId)
    }));
  } else if (kind === 'history') {
    items = history.map((r) => ({ title: r.title || '', url: r.url, timestamp: r.timestamp || Date.now() }));
  } else {
    // Passwords export deliberately writes PLAINTEXT: an export the user
    // cannot read back would be useless for moving to another machine (the
    // on-disk blobs are keyed to THIS device's credential store), so the
    // file is readable and the Passwords page warns and asks before every
    // passwords export. The file also carries the warning in writing. Both
    // kinds ride along — logins with their 2FA seeds and favorite flags,
    // secure notes with their text (the one plaintext copy of those).
    // Folders go out as plain names (rows carry `folder`), so imports into
    // a fresh install recreate them the way bookmark imports do.
    items = passwordStore.items.map((r) => {
      const f = r.folderId ? passwordFolders.find((x) => x.id === r.folderId) : null;
      const row = {
        kind: r.kind === 'note' ? 'note' : 'login',
        name: r.name || '',
        origin: r.kind === 'note' ? '' : (r.origin || ('https://' + (hostnameOf(r.origin) || 'unknown.invalid'))),
        username: r.username || '',
        password: r.password || '',
        notes: r.notes || '',
        totp: r.totp || '',
        favorite: !!r.favorite
      };
      if (f) row.folder = f.name;
      return row;
    });
  }
  let docs = '';
  try { docs = app.getPath('documents'); } catch (err) { /* dialog picks its own default */ }
  const { canceled, filePath } = await dialog.showSaveDialog(dialogParentFor(e.sender), {
    title: 'Export ' + kind,
    defaultPath: path.join(docs, 'daybreak-' + kind + '-' + dateStamp() + '.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const payload = { app: 'daybreak', kind, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), count: items.length, items };
    if (kind === 'bookmarks' && bookmarkFolders.length) {
      payload.folders = bookmarkFolders.map((f) => ({ name: f.name, createdAt: f.createdAt }));
    }
    if (kind === 'passwords' && passwordFolders.length) {
      payload.folders = passwordFolders.map((f) => ({ name: f.name, createdAt: f.createdAt }));
    }
    if (kind === 'passwords') {
      payload.warning = 'This file contains UNENCRYPTED passwords. Anyone who can read this file can read your passwords. Store it safely and delete it after importing.';
    }
    // Pretty-printed on purpose: exports are meant to be human-readable,
    // hand-editable and diffable — unlike the compact runtime data files.
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
    return { ok: true, path: filePath, count: items.length };
  } catch (err) {
    return { ok: false, error: 'Could not write the file: ' + ((err && err.message) || 'unknown error') };
  }
});

// Password import rows. Logins: {origin|site|url, username|user,
// password|pass, notes?, totp?, name?, favorite?}; secure notes:
// {kind:'note'} or a row with no site at all but named note content.
// Origins are normalized like manual adds (a bare domain becomes https://,
// http(s) only); the 2FA seed accepts a base32 string or an otpauth:// URI
// and is normalized into plain base32. A "[object Object]" password is the
// corruption fingerprint of an older build's bug — never re-import it.
function normalizePasswordImport(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 256) : '';
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 10000) : '';
  const totp = normalizeTotpSecret(raw.totp);
  const favorite = !!raw.favorite;
  const username = typeof raw.username === 'string' ? raw.username : (typeof raw.user === 'string' ? raw.user : '');
  const password = typeof raw.password === 'string' ? raw.password : (typeof raw.pass === 'string' ? raw.pass : '');
  if (password === '[object Object]') return null;
  const declaredNote = raw.kind === 'note';
  const hasSite = !!(raw.origin || raw.site || raw.url);
  // A note row: identified explicitly, or by carrying no site at all but
  // named/textual content instead.
  if (declaredNote || (!hasSite && !password && (name || notes))) {
    if (!name && !notes) return null;
    return {
      kind: 'note',
      name: name || (notes.split('\n', 1)[0] || 'Imported note').slice(0, 60),
      origin: '',
      username: '',
      password: '',
      notes,
      totp,
      favorite,
      folder: typeof raw.folder === 'string' ? raw.folder.trim().slice(0, 100) : ''
    };
  }
  const rawOrigin = typeof raw.origin === 'string' && raw.origin.trim() ? raw.origin
    : (typeof raw.site === 'string' && raw.site.trim() ? raw.site : (typeof raw.url === 'string' ? raw.url : ''));
  let origin = rawOrigin.trim();
  if (!origin) return null;
  if (!/^https?:\/\//i.test(origin)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(origin)) return null; // other schemes can never be a login site
    if (!looksLikeUrl(origin)) return null;
    origin = 'https://' + origin;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    origin = parsed.origin;
  } catch (err) {
    return null;
  }
  // A login row must carry SOMETHING to keep: a password, a 2FA seed or a
  // note (a username alone would be an empty shell).
  if (!password && !totp && !notes) return null;
  // The folder rides as a plain NAME (Daybreak's own exports carry one);
  // the import pass turns it into a real folder, creating it if needed.
  return {
    kind: 'login',
    name,
    origin,
    username: username.slice(0, 256),
    password: password.slice(0, 1024),
    notes,
    totp,
    favorite,
    folder: typeof raw.folder === 'string' ? raw.folder.trim().slice(0, 100) : ''
  };
}

ipcMain.handle('data:import', async (e, kind) => {
  if (kind !== 'bookmarks' && kind !== 'history' && kind !== 'passwords' && kind !== 'calendar') return { ok: false, error: 'Unknown data type.' };
  let docs = '';
  try { docs = app.getPath('documents'); } catch (err) { /* dialog picks its own default */ }
  const { canceled, filePaths } = await dialog.showOpenDialog(dialogParentFor(e.sender), {
    title: 'Import ' + kind,
    defaultPath: docs,
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };
  const filePath = filePaths[0];
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    return { ok: false, error: 'That file could not be read as JSON.' };
  }

  let imported = 0;
  let skipped = 0;

  // ---- calendar import (events ride parsed.events, not parsed.items) ----
  // Merged like everything else: calendars are matched by NAME (an existing
  // calendar with the same name is reused — its color wins; new names are
  // created, colors from the file ride along), and events dedupe by
  // calendar + title + start + end + all-day, so re-importing the same file
  // never doubles anything. Nothing already in the planner is overwritten.
  if (kind === 'calendar') {
    const fileEvents = parsed && Array.isArray(parsed.events) ? parsed.events
      : (Array.isArray(parsed) ? parsed : null);
    if (!fileEvents) return { ok: false, error: 'No events array found in that file.' };
    const ensureCalendarImport = (name, color) => {
      const n = String(name == null ? '' : name).trim().slice(0, 60) || 'Calendar';
      let c = calendarStore.calendars.find((x) => (x.name || '').toLowerCase() === n.toLowerCase());
      if (!c) {
        c = {
          id: randomUUID(),
          name: n,
          color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)
            ? color
            : CALENDAR_COLORS[calendarStore.calendars.length % CALENDAR_COLORS.length]
        };
        calendarStore.calendars.push(c);
      }
      return c;
    };
    if (parsed && Array.isArray(parsed.calendars)) {
      parsed.calendars.forEach((c) => { if (c && typeof c === 'object' && typeof c.name === 'string') ensureCalendarImport(c.name, c.color); });
    }
    const calNameOfId = (id) => {
      const c = calendarStore.calendars.find((x) => x.id === id);
      return c ? (c.name || '').toLowerCase() : '';
    };
    const evKey = (calName, title, start, end, allDay) =>
      String(calName).toLowerCase() + '|' + String(title) + '|' + String(start) + '|' + String(end) + '|' + (allDay ? 1 : 0);
    const seen = new Set(calendarStore.events.map((ev) => evKey(calNameOfId(ev.calId), ev.title, ev.start, ev.end, ev.allDay)));
    let added = 0;
    let calendarsAdded = 0;
    const calendarsBefore = calendarStore.calendars.length;
    for (const raw of fileEvents) {
      if (added >= IMPORT_MAX_ITEMS) { skipped += fileEvents.length - added - skipped; break; }
      if (!raw || typeof raw !== 'object') { skipped++; continue; }
      const title = String(raw.title == null ? '' : raw.title).trim().slice(0, 300);
      const start = Math.round(Number(raw.start));
      const end = Math.round(Number(raw.end));
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) { skipped++; continue; }
      if (!title && !raw.location && !raw.notes) { skipped++; continue; } // an empty shell — nothing to keep
      const cal = ensureCalendarImport(raw.calendar, null);
      const key = evKey(cal.name, title || 'Untitled event', start, end, raw.allDay === true);
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
      calendarStore.events.push(sanitizeEventIn({
        id: randomUUID(),
        calId: cal.id,
        title,
        allDay: raw.allDay === true,
        start,
        end,
        location: raw.location,
        notes: raw.notes
      }));
      added++;
      imported++;
    }
    calendarsAdded = calendarStore.calendars.length - calendarsBefore;
    if (added || calendarsAdded) {
      saveJSONDebounced('calendar.json', () => calendarStore);
      broadcastStore('calendar');
    }
    return { ok: true, path: filePath, imported, skipped };
  }

  // Daybreak's own export wraps the rows in { items: [...] }; a bare array
  // (hand-edited files, other tools' simple lists) is accepted too.
  const rawItems = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
  if (!rawItems) return { ok: false, error: 'No items array found in that file.' };

  if (kind === 'bookmarks') {
    // Folders in the file are matched by NAME (ids are regenerated on
    // import); a folders array from Daybreak's own exports is merged in
    // first, and any folder a row references is created on the fly. Rows
    // without a folder land at the top level, so flat older files import
    // exactly as before.
    const folderByName = new Map(bookmarkFolders.map((f) => [f.name, f]));
    const ensureFolder = (name) => {
      const n = String(name == null ? '' : name).trim().slice(0, 100);
      if (!n) return null;
      let f = folderByName.get(n);
      if (!f) {
        f = { id: randomUUID(), name: n, createdAt: Date.now() };
        bookmarkFolders.push(f);
        folderByName.set(n, f);
      }
      return f;
    };
    if (Array.isArray(parsed.folders)) {
      parsed.folders.forEach((f) => { if (f && typeof f === 'object' && typeof f.name === 'string') ensureFolder(f.name); });
    }
    const seen = new Set(bookmarks.map((b) => b.url));
    for (const raw of rawItems) {
      if (imported >= IMPORT_MAX_ITEMS) { skipped += rawItems.length - imported - skipped; break; }
      const item = normalizeImportItem(raw, true);
      if (!item || seen.has(item.url)) { skipped++; continue; }
      seen.add(item.url);
      const fid = ensureFolder(typeof raw === 'object' && raw ? raw.folder : null);
      bookmarks.push(Object.assign(
        { id: randomUUID(), url: item.url, title: item.title, favicon: item.favicon || null, timestamp: item.timestamp },
        fid ? { folderId: fid.id } : {}
      ));
      imported++;
    }
    if (imported || (Array.isArray(parsed.folders) && parsed.folders.length)) {
      saveBookmarks();
      // Bookmarks are global data; every open window's bar and star states resync.
      pushStateAll();
    }
  } else if (kind === 'passwords') {
    // Merged like everything else: a login whose host + username pair
    // already exists is skipped (never overwritten), a note whose NAME
    // already exists likewise; new rows are appended and encrypted into
    // the store like manually added ones. There is no replacement or
    // deletion path in imports — nothing already saved can be lost by
    // importing a file. Folders in the file are matched by NAME and
    // created on the fly (same contract as the bookmark importer).
    const folderByName = new Map(passwordFolders.map((f) => [f.name, f]));
    const ensureFolder = (name) => {
      const n = String(name == null ? '' : name).trim().slice(0, 100);
      if (!n) return null;
      let f = folderByName.get(n);
      if (!f) {
        f = { id: randomUUID(), name: n, createdAt: Date.now() };
        passwordFolders.push(f);
        folderByName.set(n, f);
      }
      return f;
    };
    if (Array.isArray(parsed.folders)) {
      parsed.folders.forEach((f) => { if (f && typeof f === 'object' && typeof f.name === 'string') ensureFolder(f.name); });
    }
    const keyOf = (it) => (it.kind === 'note' ? 'n|' + (it.name || '') : hostnameOf(it.origin) + '|' + it.username);
    const seen = new Set(passwordStore.items.map(keyOf));
    const additions = [];
    for (const raw of rawItems) {
      if (additions.length >= IMPORT_MAX_ITEMS) { skipped += rawItems.length - additions.length - skipped; break; }
      const item = normalizePasswordImport(raw);
      const key = item ? keyOf(item) : null;
      if (!item || seen.has(key)) { skipped++; continue; }
      seen.add(key);
      const fid = ensureFolder(item.folder);
      additions.push({
        id: randomUUID(), kind: item.kind, name: item.name || '', origin: item.origin || '',
        username: item.username || '', password: item.password || '', notes: item.notes || '',
        totp: item.totp || '', favorite: !!item.favorite, folderId: fid || null, trashedAt: 0,
        createdAt: Date.now(), updatedAt: Date.now()
      });
      imported++;
    }
    if (additions.length) {
      passwordStore.items = passwordStore.items.concat(additions);
      await savePasswordStore();
    }
  } else {
    const seen = new Set(history.map((h) => h.url + '|' + h.timestamp));
    const additions = [];
    for (const raw of rawItems) {
      if (additions.length >= IMPORT_MAX_ITEMS) { skipped += rawItems.length - additions.length - skipped; break; }
      const item = normalizeImportItem(raw, false);
      const key = item ? item.url + '|' + item.timestamp : null;
      if (!item || seen.has(key)) { skipped++; continue; }
      seen.add(key);
      additions.push({ id: randomUUID(), url: item.url, title: item.title, timestamp: item.timestamp });
      imported++;
    }
    if (additions.length) {
      // History is stored oldest-first; merged entries keep the file's
      // chronological place and the same HISTORY_MAX ceiling as browsing.
      history = history.concat(additions).sort((a, b) => a.timestamp - b.timestamp);
      if (history.length > HISTORY_MAX) history = history.slice(history.length - HISTORY_MAX);
      saveHistory();
    }
  }
  return { ok: true, path: filePath, imported, skipped };
});

// ---------------- IPC: password manager ----------------

// A login form was submitted on a web page (tab-preload.js relays it — the
// capture listener only runs on http/https pages, so daybreak:// and file://
// pages are never captured). Main validates, checks the never-save list and
// whether the exact credentials are already stored, then parks the prompt on
// the WINDOW state for the bar in the overlay. Nothing is written until the
// user explicitly answers the bar.
ipcMain.on('pw:capture', (e, payload) => {
  const hit = tabFromSender(e.sender);
  if (!hit || !hit.tab || !hit.tab.view) return;
  if (settings.savePasswords === false || !encryptionAvailable()) return;
  if (!payload || typeof payload !== 'object') return;
  const username = typeof payload.username === 'string' ? payload.username.slice(0, 256) : '';
  const password = typeof payload.password === 'string' ? payload.password.slice(0, 1024) : '';
  if (!password) return;
  let parsed;
  try { parsed = new URL(String(payload.origin || '')); } catch (err) { return; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
  const host = hostnameOf(parsed.origin);
  if (!host || passwordStore.neverSave.includes(host)) return;
  // Already stored byte-for-byte (the common re-login) — nothing to ask.
  if (passwordStore.items.some((it) => isLiveLogin(it) && hostnameOf(it.origin) === host && it.username === username && it.password === password)) return;
  hit.st.pwPrompt = {
    tabId: hit.id,
    host,
    origin: parsed.origin,
    username,
    password,
    // The submitting tab's favicon, if it has one — the saved entry keeps
    // it so the Passwords page can show the site's icon. Never a secret.
    favicon: (hit.tab.favicon && typeof hit.tab.favicon === 'string') ? hit.tab.favicon : null,
    mode: passwordStore.items.some((it) => isLiveLogin(it) && hostnameOf(it.origin) === host && it.username === username) ? 'update' : 'save'
  };
  syncPwPrompt(hit.st);
});

// The bar belongs to the ACTIVE tab only: switching tabs hides it, switching
// back brings it up (called from setActiveTab and every place a prompt is
// created or retired).
function syncPwPrompt(st) {
  if (!overlayAlive(st)) return;
  const p = st.pwPrompt && st.pwPrompt.tabId === st.activeId ? st.pwPrompt : null;
  st.overlay.webContents.send('pw:prompt', p ? { host: p.host, username: p.username, mode: p.mode } : null);
}

// The bar answered. 'save' (new or changed credentials) writes the password
// — which only this process ever held; 'never' blocklists the host so no
// bar appears for it again; anything else just retires the prompt. The
// response comes from the overlay, which never knew the password.
ipcMain.on('pw:prompt-respond', async (e, action) => {
  const st = stateFromSender(e.sender);
  if (!st || !st.pwPrompt) return;
  const p = st.pwPrompt;
  st.pwPrompt = null;
  try {
    if (action === 'save') {
      await upsertPassword({ origin: p.origin, username: p.username, password: p.password, favicon: p.favicon });
    } else if (action === 'never') {
      if (!passwordStore.neverSave.includes(p.host)) {
        passwordStore.neverSave.push(p.host);
        await savePasswordStore();
      }
    }
  } catch (err) { /* an unavailable credential store must never crash the answer path */ }
  syncPwPrompt(st);
});

// Page-side management API (daybreak://passwords). The list payload never
// includes passwords, note text or 2FA seeds — those are handed out one at
// a time by explicit id (reveal / notes / totp), and never all at once.
// What it DOES carry is everything the page needs to render: kind, label,
// favorite flag, trash timestamp, which secrets an entry has, its strength
// score, plus the monitor's findings (weak / reused / old) so the page can
// build its security view without seeing any secret.
ipcMain.handle('pw:list', () => ({
  available: encryptionAvailable(),
  // Folder list rides along with the items so the vault rail, the editor's
  // Folder dropdown and the auto-sync all read one consistent snapshot.
  folders: passwordFolders.slice(),
  items: passwordStore.items.map((it) => ({
    id: it.id,
    kind: it.kind === 'note' ? 'note' : 'login',
    name: it.name || '',
    origin: it.origin || '',
    host: it.kind === 'note' ? '' : (hostnameOf(it.origin) || it.origin),
    username: it.username,
    icon: it.icon || null,
    // The site's own favicon: stored on the entry when it was saved, or
    // looked up in the favicon cache from any visit to the site. The
    // Passwords page falls back to it before the colored initial.
    favicon: it.kind === 'note' ? null : (it.favicon || faviconCache.get(hostnameOf(it.origin)) || null),
    favorite: !!it.favorite,
    folderId: it.folderId || null,
    trashedAt: it.trashedAt || 0,
    hasPassword: usablePassword(it.password),
    hasNotes: typeof it.notes === 'string' && !!it.notes,
    hasTotp: typeof it.totp === 'string' && !!it.totp,
    strength: usablePassword(it.password) ? passwordStrength(it.password) : 0,
    createdAt: it.createdAt,
    updatedAt: it.updatedAt
  })),
  neverSave: passwordStore.neverSave.slice(),
  health: passwordHealth()
}));
// Manual order of the saved items (drag rows on the Passwords page). The
// array order IS the display order everywhere: the page lists entries in
// this order and the right-click fill menu offers the first three matches
// in this order. Unknown ids are dropped; entries the page did not mention
// keep their relative order at the end — same contract as bookmark reorder.
ipcMain.handle('pw:reorder', async (_e, orderedIds) => {
  if (!Array.isArray(orderedIds)) return { ok: false };
  const byId = new Map(passwordStore.items.map((it) => [it.id, it]));
  const next = [];
  for (const id of orderedIds) {
    const it = byId.get(id);
    if (it) { next.push(it); byId.delete(id); }
  }
  for (const it of byId.values()) next.push(it);
  passwordStore.items = next;
  await savePasswordStore();
  return { ok: true };
});
// Secret-serving handlers below all refuse while the VAULT LOCK is armed
// and closed (1.6.0): the passwords page's own gate is the first wall, this
// is the second — a locked vault cannot hand out a password, a note or a
// 2FA code even to a caller that skipped the gate.
function vaultSealed() {
  return settings.pwVaultLock === true && hasLockPassword() && !vaultUnlocked;
}
ipcMain.handle('pw:reveal', (_e, id) => {
  if (vaultSealed()) return '';
  const it = passwordStore.items.find((x) => x.id === id);
  return it && usablePassword(it.password) ? it.password : '';
});
// The decrypted note text, one entry at a time — same on-demand contract
// as pw:reveal, for the notes a login or a secure note carries.
ipcMain.handle('pw:notes', (_e, id) => {
  if (vaultSealed()) return '';
  const it = passwordStore.items.find((x) => x.id === id);
  return it ? String(it.notes || '') : '';
});
// The current 2FA code for one entry. The seed itself never leaves this
// process; the page polls this for the code + the seconds left in the
// window.
ipcMain.handle('pw:totp', (_e, id) => {
  if (vaultSealed()) return null;
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it || !it.totp) return null;
  return totpNow(it.totp);
});
// Generate a password with the requested shape. The password is produced
// and scored here and returned once; nothing is stored until the caller
// saves it into an entry.
ipcMain.handle('pw:generate', (_e, opts) => {
  const password = generatePassword(opts);
  return { password, strength: passwordStrength(password) };
});
ipcMain.handle('pw:copy', (_e, id) => {
  if (vaultSealed()) return { ok: false, error: 'The vault is locked. Unlock it to copy passwords.' };
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it || !usablePassword(it.password)) {
    return { ok: false, error: 'There is no readable password stored for this entry.' };
  }
  // A password must never leak into the clipboard history store — the
  // watcher suppresses its next polls so this write is not recorded.
  clipboardSuppressUntil = Date.now() + CLIPBOARD_SUPPRESS_MS;
  clipboard.writeText(it.password);
  return { ok: true };
});

// ---- Chrome-style autofill dropdown (tab-preload.js calls these) ----
//
// 'pw:suggest' returns the saved logins for the asking tab's host WITHOUT
// passwords — that is the list the dropdown under a focused login field
// renders. 'pw:fillById' hands the ONE chosen login's username + password
// back — to the preload script only (the page itself can never reach
// ipcRenderer; contextIsolation keeps it that way), and only while the
// asking tab still shows a site the entry actually belongs to. Both are
// gated on the "Auto-fill passwords" toggle, like the on-load fill.
ipcMain.handle('pw:suggest', (e) => {
  const hit = tabFromSender(e.sender);
  if (!hit || !hit.tab || !hit.tab.view) return { items: [] };
  if (settings.autoFillPasswords === false) return { items: [] };
  let pageUrl = '';
  try { pageUrl = hit.tab.view.webContents.getURL(); } catch (err) { return { items: [] }; }
  if (!/^https?:/i.test(pageUrl)) return { items: [] };
  const host = hostnameOf(pageUrl);
  if (!host) return { items: [] };
  return {
    host,
    items: passwordStore.items
      .filter((it) => isLiveLogin(it) && hostnameOf(it.origin) === host)
      .map((it) => ({ id: it.id, username: it.username, icon: it.icon || null }))
  };
});
ipcMain.handle('pw:fillById', (e, id) => {
  const hit = tabFromSender(e.sender);
  if (!hit || !hit.tab || !hit.tab.view) return { ok: false };
  if (settings.autoFillPasswords === false) return { ok: false };
  const it = passwordStore.items.find((x) => isLiveLogin(x) && x.id === id);
  if (!it) return { ok: false };
  let pageUrl = '';
  try { pageUrl = hit.tab.view.webContents.getURL(); } catch (err) { return { ok: false }; }
  if (!/^https?:/i.test(pageUrl) || hostnameOf(pageUrl) !== hostnameOf(it.origin)) return { ok: false };
  if (!usablePassword(it.password)) return { ok: false };
  return { ok: true, username: fillUsernameFor(it), password: it.password };
});
// Manual add from the Passwords page's editor. Two kinds: a LOGIN (site +
// optional username / password / 2FA seed / note) and a SECURE NOTE (name +
// encrypted text). The site is normalized like the address bar (a bare
// domain becomes https://), http(s) only; a login whose host + username
// pair already exists is updated in place instead of doubled.
ipcMain.handle('pw:save', async (_e, payload) => {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid payload.' };
  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 256) : '';
  const username = typeof payload.username === 'string' ? payload.username.slice(0, 256) : '';
  const password = typeof payload.password === 'string' ? payload.password.slice(0, 1024) : '';
  const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 10000) : '';
  const totp = normalizeTotpSecret(payload.totp);
  const favorite = !!payload.favorite;
  // Folder membership chosen in the editor's Folder dropdown. Only a
  // non-null id moves an EXISTING match — re-saving a login must never
  // yank it out of its folder just because the form did not mention one.
  const folderId = validPwFolderId(typeof payload.folderId === 'string' ? payload.folderId : null);
  if (payload.kind === 'note') {
    if (!name) return { ok: false, error: 'Give the note a name.' };
    if (!notes && !password && !totp && !username) return { ok: false, error: 'The note is empty.' };
    const item = {
      id: randomUUID(), kind: 'note', name, origin: '', username, password,
      notes, totp, favorite, folderId, trashedAt: 0, createdAt: Date.now(), updatedAt: Date.now()
    };
    passwordStore.items.push(item);
    await savePasswordStore();
    return { ok: true, id: item.id };
  }
  let origin = typeof payload.origin === 'string' ? payload.origin.trim() : '';
  if (!origin) return { ok: false, error: 'The site is required.' };
  if (!/^https?:\/\//i.test(origin)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(origin)) return { ok: false, error: 'Only http(s) sites can be saved.' };
    origin = 'https://' + origin;
  }
  let parsed;
  try { parsed = new URL(origin); } catch (err) { return { ok: false, error: 'That site is not a valid URL.' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'Only http(s) sites can be saved.' };
  if (!password && !username && !notes && !totp) return { ok: false, error: 'Fill at least one field to save.' };
  const host = hostnameOf(parsed.origin);
  const existing = passwordStore.items.find((it) => isLiveLogin(it) && hostnameOf(it.origin) === host && it.username === username);
  if (existing) {
    if (password) existing.password = password;
    if (notes) existing.notes = notes;
    if (totp) existing.totp = totp;
    if (name) existing.name = name;
    if (folderId) existing.folderId = folderId;
    existing.updatedAt = Date.now();
    await savePasswordStore();
    return { ok: true, id: existing.id };
  }
  const item = {
    id: randomUUID(), kind: 'login', name, origin: parsed.origin, username,
    password, notes, totp, favorite, folderId, trashedAt: 0, createdAt: Date.now(), updatedAt: Date.now()
  };
  passwordStore.items.push(item);
  await savePasswordStore();
  return { ok: true, id: item.id };
});
ipcMain.handle('pw:update', async (_e, payload) => {
  const id = payload && typeof payload === 'object' ? payload.id : null;
  const patch = payload && typeof payload === 'object' ? payload.patch : null;
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it || !patch || typeof patch !== 'object') return { ok: false };
  if (typeof patch.username === 'string') it.username = patch.username.slice(0, 256);
  if (typeof patch.password === 'string' && patch.password) it.password = patch.password.slice(0, 1024);
  if (typeof patch.name === 'string') it.name = patch.name.trim().slice(0, 256);
  if (typeof patch.notes === 'string') it.notes = patch.notes.slice(0, 10000);
  if (typeof patch.totp === 'string' && patch.totp.trim()) it.totp = normalizeTotpSecret(patch.totp);
  if (typeof patch.favorite === 'boolean') it.favorite = patch.favorite;
  // Folder moves: null unfles the item back to the top level, a valid id
  // files it into that folder — anything else leaves the membership alone.
  if (patch.folderId === null || typeof patch.folderId === 'string') {
    it.folderId = validPwFolderId(patch.folderId);
  }
  if (typeof patch.origin === 'string' && patch.origin.trim()) {
    let origin = patch.origin.trim();
    if (!/^https?:\/\//i.test(origin) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(origin)) origin = 'https://' + origin;
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') it.origin = parsed.origin;
    } catch (err) { /* not a URL — keep the old site */ }
  }
  it.updatedAt = Date.now();
  await savePasswordStore();
  return { ok: true };
});
// Soft deletion: trashing hides an entry from every list, from autofill and
// from capture without destroying anything; restoring brings it back
// exactly as it was. Deleting forever (pw:delete, below) is the only
// irreversible step, and emptying the trash applies it in bulk.
ipcMain.handle('pw:trash', async (_e, id) => {
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it) return { ok: false };
  it.trashedAt = Date.now();
  await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:restore', async (_e, id) => {
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it) return { ok: false };
  it.trashedAt = 0;
  await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:emptyTrash', async () => {
  const had = passwordStore.items.some((x) => x.trashedAt);
  passwordStore.items = passwordStore.items.filter((x) => !x.trashedAt);
  if (had) await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:delete', async (_e, id) => {
  passwordStore.items = passwordStore.items.filter((x) => x.id !== id);
  await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:clear', async () => {
  passwordStore.items = [];
  passwordFolders = [];
  await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:unblock', async (_e, host) => {
  const h = hostnameOf(String(host || ''));
  if (h) {
    passwordStore.neverSave = passwordStore.neverSave.filter((x) => x !== h);
    await savePasswordStore();
  }
  return { ok: true };
});

// ---- vault folders (daybreak://passwords) ----
// One flat level of named groups over logins AND notes, mirroring the
// bookmark folders: create / rename / delete, where a delete only unfles
// its members (nothing an entry holds is ever destroyed by folder
// management). Moving an entry is pw:update with a folderId patch.
ipcMain.handle('pw:folderCreate', async (_e, name) => {
  const n = String(name == null ? '' : name).trim().slice(0, 100) || 'New folder';
  const folder = { id: randomUUID(), name: n, createdAt: Date.now() };
  passwordFolders.push(folder);
  await savePasswordStore();
  return { ok: true, id: folder.id };
});
ipcMain.handle('pw:folderRename', async (_e, payload) => {
  const id = payload && typeof payload === 'object' ? payload.id : null;
  const folder = passwordFolders.find((f) => f.id === id);
  if (!folder) return { ok: false };
  const n = payload && typeof payload.name === 'string' ? payload.name.trim().slice(0, 100) : '';
  if (!n) return { ok: false, error: 'The folder needs a name.' };
  folder.name = n;
  await savePasswordStore();
  return { ok: true };
});
ipcMain.handle('pw:folderDelete', async (_e, id) => {
  const before = passwordFolders.length;
  passwordFolders = passwordFolders.filter((f) => f.id !== id);
  if (passwordFolders.length === before) return { ok: false };
  // Unfile, never destroy: every member keeps all of its data and just
  // becomes a top-level item again.
  let changed = false;
  passwordStore.items.forEach((it) => {
    if (it.folderId === id) { it.folderId = null; changed = true; }
  });
  await savePasswordStore();
  return { ok: true, moved: changed };
});

// ---- login picture upload (Passwords page) ----
// Each saved login can carry a small custom picture that the login-field
// dropdown and the save-password bar show in place of the generic avatar
// (the site's own favicon remains the default for entries without one).
// The page only ever names the ENTRY — the file dialog, the reading, the
// downscale and the storage all live here, exactly like the export/import
// dialogs. The picture is cut to a centered square and re-encoded as a
// small PNG data URL, so a multi-megabyte photo lands as a few kilobytes.
ipcMain.handle('pw:uploadIcon', async (e, id) => {
  const hit = tabFromSender(e.sender);
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it) return { ok: false, error: 'That entry no longer exists.' };
  const owner = hit && winAlive(hit.st) ? hit.st.win : null;
  let picked;
  try {
    picked = await dialog.showOpenDialog(owner, {
      title: 'Choose a picture for this login',
      message: 'Choose a picture for this login',
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
      properties: ['openFile']
    });
  } catch (err) { return { ok: false, error: 'Could not open the picture dialog.' }; }
  if (!picked || picked.canceled || !picked.filePaths || !picked.filePaths.length) return { ok: false, canceled: true };
  const file = picked.filePaths[0];
  let buf;
  try {
    const stat = await fs.promises.stat(file);
    if (stat.size > 8 * 1024 * 1024) return { ok: false, error: 'That picture is too large (over 8 MB).' };
    buf = await fs.promises.readFile(file);
  } catch (err) { return { ok: false, error: 'Could not read that picture.' }; }
  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return { ok: false, error: 'That file is not a readable picture.' };
  // Center-crop to a square (avatars render round), then cap at 48px.
  const size = img.getSize();
  const side = Math.min(size.width, size.height);
  if (!side) return { ok: false, error: 'That picture has no pixels to use.' };
  img = img
    .crop({ x: Math.floor((size.width - side) / 2), y: Math.floor((size.height - side) / 2), width: side, height: side })
    .resize({ width: 48, height: 48, quality: 'good' });
  const dataUrl = img.toDataURL();
  if (!validIconField(dataUrl)) return { ok: false, error: 'That picture could not be encoded.' };
  it.icon = dataUrl;
  it.updatedAt = Date.now();
  await savePasswordStore();
  return { ok: true, icon: dataUrl };
});
ipcMain.handle('pw:removeIcon', async (_e, id) => {
  const it = passwordStore.items.find((x) => x.id === id);
  if (!it) return { ok: false };
  delete it.icon;
  await savePasswordStore();
  return { ok: true };
});

// "Fill password" on a site's own context menu. The values ride inside the
// script as JSON string literals (JSON is a subset of JS string syntax, so
// this is injection-safe), and the native-setter + input/change events make
// framework-managed inputs notice the fill.
//
// Username targeting (shared with the auto-fill body below): the username
// goes to a real login field, not to whatever text box happens to come
// first. Candidate fields are scored — an explicit autocomplete=
// "username"/"email" wins, then a bare email input, then a field whose
// name/id says user/email/login/account/phone — while junk fields (site
// search boxes, url/redirect/came-from/otp inputs, anything invisible or
// URL-valued) are never considered. That is the fill-side half of the
// "it fills the website URL" fix: the other half is the capture heuristic
// in tab-preload.js and the fillUsernameFor guard on the values themselves.
const PW_FILL_HELPERS =
  'function visible(el) { return !!(el.offsetParent || el.getClientRects().length); }' +
  'function junkField(el) {' +
  'var m = (el.name || "") + " " + (el.id || "") + " " + (el.autocomplete || "") + " " + (el.placeholder || "");' +
  'return /search|url|site|redirect|return|came[_-]?from|captcha|otp|one[_-]?time|two[_-]?factor|code/i.test(m);' +
  '}' +
  'function pickUserField(scope, pw) {' +
  'var inputs = scope.querySelectorAll("input");' +
  'var best = null;' +
  'for (var i = 0; i < inputs.length; i++) {' +
  'var el = inputs[i];' +
  'if (el === pw) continue;' +
  'var t = el.type;' +
  'if (t !== "text" && t !== "email") continue;' +
  'if (el.disabled || el.readOnly || !visible(el) || junkField(el)) continue;' +
  'var ac = (el.autocomplete || "").toLowerCase();' +
  'var score = (ac === "username" || ac === "email") ? 3 : (t === "email" ? 2 : (/user|email|login|account|phone|handle/i.test((el.name || "") + " " + (el.id || "")) ? 1 : 0));' +
  'if (!best || score > best.score) best = { el: el, score: score };' +
  '}' +
  'return best ? best.el : null;' +
  '}' +
  'function setVal(el, v) {' +
  'var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;' +
  'var d = Object.getOwnPropertyDescriptor(proto, "value");' +
  'if (d && d.set) d.set.call(el, v); else el.value = v;' +
  'el.dispatchEvent(new Event("input", { bubbles: true }));' +
  'el.dispatchEvent(new Event("change", { bubbles: true }));' +
  '}';

const PW_FILL_BODY =
  PW_FILL_HELPERS +
  'var pw = document.querySelector(\'input[type="password"]:not([disabled]):not([readonly])\');' +
  'if (!pw) return false;' +
  'if (u) {' +
  'var uf = pickUserField(pw.closest("form") || document, pw);' +
  'if (uf && !uf.value) setVal(uf, u);' +
  '}' +
  'setVal(pw, p);' +
  'pw.focus();' +
  'return true;';

function fillPasswordInTab(st, id, entry) {
  if (!usablePassword(entry && entry.password)) return;
  const tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const script = 'try{(function(){var u=' + JSON.stringify(fillUsernameFor(entry)) + ',p=' + JSON.stringify(entry.password) + ';' + PW_FILL_BODY + '})()}catch(e){}';
  tab.view.webContents.executeJavaScript(script).catch(() => {});
}

// Auto-fill variant of the fill script. Differences from the context-menu
// fill: it fills only EMPTY fields (a pre-filled username or an already
// typed password is never overwritten), it skips password inputs that are
// hidden (sites keep invisible password fields for password-change forms),
// and it reports whether a usable login form was present at all — false
// means "no visible password field yet", which is the caller's cue to retry
// for script-built forms.
const PW_AUTOFILL_BODY =
  PW_FILL_HELPERS +
  'var fields = Array.prototype.filter.call(document.querySelectorAll(\'input[type="password"]:not([disabled]):not([readonly])\'), visible);' +
  'if (!fields.length) return false;' +
  'var pw = fields[0];' +
  'if (!pw.value) setVal(pw, p);' +
  'if (u) {' +
  'var uf = pickUserField(pw.closest("form") || document, pw);' +
  'if (uf && !uf.value && !uf.disabled && !uf.readOnly) setVal(uf, u);' +
  '}' +
  'return true;';

// Better autofill: when a page finishes loading, the most recently updated
// saved login for that host is filled into the login form automatically —
// no right-click needed anymore. Guarded end to end: only http(s) pages
// whose host matches a stored login exactly, only empty fields, both the
// "Offer to save passwords" and the "Auto-fill passwords" switches on, and
// the OS credential store actually available. Sites that build their login
// form late get two timed retries; a retry only fires while the tab still
// shows the same site, and never after a form reported "handled".
const AUTOFILL_RETRY_DELAYS = [700, 1800];

function autoFillForTab(st, id, attempt) {
  const tab = st.tabs.get(id);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  if (settings.savePasswords === false || settings.autoFillPasswords === false) return;
  if (!encryptionAvailable() || !passwordStoreLoaded) return;
  let pageUrl = '';
  try { pageUrl = tab.view.webContents.getURL(); } catch (err) { return; }
  if (!/^https?:/i.test(pageUrl)) return; // internal pages and files are never filled
  const host = hostnameOf(pageUrl);
  if (!host) return;
  const matches = passwordStore.items.filter((it) => isLiveLogin(it) && hostnameOf(it.origin) === host);
  if (!matches.length) return;
  const best = matches.reduce((a, b) => ((b.updatedAt || 0) > (a.updatedAt || 0) ? b : a));
  // An entry whose password cannot be read is never typed into a site's
  // form — a half-dead row autofills nothing rather than the artifact. The
  // username goes through the URL guard so a corrupted "username" can never
  // be typed as one.
  if (!usablePassword(best.password)) return;
  const script = 'try{(function(){var u=' + JSON.stringify(fillUsernameFor(best)) + ',p=' + JSON.stringify(best.password) + ';' + PW_AUTOFILL_BODY + '})()}catch(e){}';
  tab.view.webContents.executeJavaScript(script).then((found) => {
    if (found !== false || attempt >= AUTOFILL_RETRY_DELAYS.length) return;
    setTimeout(() => {
      const t = st.tabs.get(id);
      if (!t || !t.view || t.view.webContents.isDestroyed()) return;
      let current = '';
      try { current = t.view.webContents.getURL(); } catch (err) { return; }
      if (hostnameOf(current) !== host) return; // the tab moved on — don't fill a stale form
      autoFillForTab(st, id, attempt + 1);
    }, AUTOFILL_RETRY_DELAYS[attempt]);
  }).catch(() => {});
}

// ---------------- site permissions ----------------

// The permission system websites hit the moment they want the camera, the
// microphone, the location and the like: every requestable permission is
// checked against per-site exceptions and a per-permission default, and an
// "Ask" default raises a small prompt bubble under the toolbar — the same
// shape the mainstream browsers use. Decisions made on the bubble can be
// remembered per site; Settings → Privacy and security → Site settings
// edits both the defaults and every exception later.
//
// Rules live in permissions.json:
//   defaults: { [kind]: 'ask' | 'allow' | 'block' }   — missing kind = ask
//   sites:    { [originKey]: { [kind]: 'allow' | 'block' } }
// An originKey is the URL's origin with a leading "www." stripped off the
// host, so a site and its www twin share one set of rules.

// The managed set — every kind the Settings page lists. Anything a page
// asks for that is NOT here keeps the pre-permission behavior (granted),
// which keeps internal helper permissions (fullscreen, pointer lock,
// sanitized clipboard writes, …) from growing prompts nobody asked for.
const PERMISSION_KINDS = {
  camera: 'Camera',
  microphone: 'Microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  'clipboard-read': 'Clipboard',
  midi: 'MIDI devices',
  'background-sync': 'Background sync',
  'display-capture': 'Screen sharing',
  openExternal: 'External applications',
  'window-management': 'Window management'
};

// Bubble wording per kind (joined with "and" when a request covers several).
const PERMISSION_ASK = {
  camera: 'use your camera',
  microphone: 'use your microphone',
  geolocation: 'see your location',
  notifications: 'show notifications',
  'clipboard-read': 'see text and images copied to the clipboard',
  midi: 'access MIDI devices',
  'background-sync': 'run background sync',
  'display-capture': 'share your screen',
  openExternal: 'open an external application',
  'window-management': 'manage windows'
};

let permissionRules = (() => {
  const raw = loadJSON('permissions.json', null);
  const rules = { defaults: {}, sites: {} };
  if (raw && typeof raw === 'object') {
    if (raw.defaults && typeof raw.defaults === 'object') {
      for (const [k, v] of Object.entries(raw.defaults)) {
        if (PERMISSION_KINDS[k] && (v === 'ask' || v === 'allow' || v === 'block')) rules.defaults[k] = v;
      }
    }
    if (raw.sites && typeof raw.sites === 'object') {
      for (const [origin, kinds] of Object.entries(raw.sites)) {
        if (!kinds || typeof kinds !== 'object') continue;
        const clean = {};
        for (const [k, v] of Object.entries(kinds)) {
          if (PERMISSION_KINDS[k] && (v === 'allow' || v === 'block')) clean[k] = v;
        }
        if (Object.keys(clean).length) rules.sites[origin] = clean;
      }
    }
  }
  return rules;
})();

function savePermissions() {
  saveJSON('permissions.json', permissionRules);
  // The Settings page's Site settings section re-fetches on this push, so
  // defaults or site rules changed in one window appear in every other one
  // without a manual reload — the same auto-sync contract as every other
  // store. The kind is 'settings' because the section lives on that page.
  broadcastStore('settings');
}

function permOriginKey(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin.replace(/^(https?:\/\/)www\./i, '$1');
  } catch (e) { return ''; }
}

// What applies to one kind at one origin: the site exception wins, then the
// per-kind default, then Ask.
function permissionSettingFor(kind, originKey) {
  const site = originKey ? permissionRules.sites[originKey] : null;
  if (site && (site[kind] === 'allow' || site[kind] === 'block')) return site[kind];
  return permissionRules.defaults[kind] || 'ask';
}

// Map one incoming permission request to the managed kind(s) it involves.
// Electron delivers device media as 'media' with mediaTypes; newer builds
// name camera and microphone directly. midiSysex is MIDI with full
// message support — one Settings row and one prompt for both.
function permissionKindsFor(permission, details) {
  if (permission === 'media') {
    const types = details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    const kinds = [];
    if (types.includes('video')) kinds.push('camera');
    if (types.includes('audio')) kinds.push('microphone');
    return kinds.length ? kinds : ['camera']; // a media request with no type info reads as camera
  }
  if (permission === 'midiSysex') return ['midi'];
  if (permission === 'camera' || permission === 'microphone') return [permission];
  if (PERMISSION_KINDS[permission]) return [permission];
  return null; // unmanaged — granted silently by the caller
}

// Prompt queue state, per window. One bubble at a time; a request raised by
// a background tab parks until that tab is active again (a bubble about a
// site the user is not looking at is exactly the "who is asking?" confusion
// the permission prompt exists to avoid).
function enqueuePermissionPrompt(st, tabId, originKey, kinds, callback, priv) {
  st.permQueue = st.permQueue || [];
  st.permQueue.push({ id: randomUUID(), tabId, originKey, kinds, callback, priv });
  showNextPermissionPrompt(st);
}

// Resolve + drop every queued/active prompt that belongs to one tab and one
// origin — navigation away, tab close and tab discard all funnel here, so a
// page can never leave a promise behind that answers after it is gone.
// A prompt STAYS when the tab merely hops within the same origin (a login
// POST, a SPA route) — that page is still waiting for its answer.
function retirePermissionPrompts(st, tabId, newUrl) {
  if (!st || (!st.permQueue || !st.permQueue.length) && !st.permActive) return;
  const key = newUrl ? permOriginKey(newUrl) : '';
  const drop = (p) => {
    if (!p || p.tabId !== tabId) return false;
    if (key && p.originKey === key) return false; // same-origin hop — keep waiting
    try { p.callback(false); } catch (err) { /* the answer path must never throw */ }
    return true;
  };
  st.permQueue = (st.permQueue || []).filter((p) => !drop(p));
  if (st.permActive && drop(st.permActive)) st.permActive = null;
  syncPermissionPrompt(st);
}

// The bubble belongs to the ACTIVE tab only, exactly like the save-password
// bar: switching tabs hides it, switching back brings it up.
function showNextPermissionPrompt(st) {
  if (!st.permActive && st.permQueue && st.permQueue.length) {
    const hit = findTab(st.permQueue[0].tabId);
    if (hit && hit.st === st && st.activeId === st.permQueue[0].tabId) {
      st.permActive = st.permQueue.shift();
    }
  }
  syncPermissionPrompt(st);
}

function syncPermissionPrompt(st) {
  if (!overlayAlive(st)) return;
  const active = st.permActive || null;
  if (!active) {
    st.overlay.webContents.send('perm:prompt', null);
    return;
  }
  const tab = st.tabs.get(active.tabId);
  const host = (() => { try { return new URL(active.originKey).hostname.replace(/^www\./, ''); } catch (e) { return active.originKey; } })();
  st.overlay.webContents.send('perm:prompt', {
    id: active.id,
    host,
    kinds: active.kinds,
    label: active.kinds.map((k) => PERMISSION_ASK[k] || k).join(' and '),
    favicon: tab && tab.favicon ? tab.favicon : null
  });
}

function answerPermissionPrompt(st, id, action) {
  let p = st.permActive && st.permActive.id === id ? st.permActive : null;
  if (!p) p = (st.permQueue || []).find((q) => q.id === id) || null;
  if (!p) return;
  st.permQueue = (st.permQueue || []).filter((q) => q !== p);
  if (st.permActive === p) st.permActive = null;
  // Allow / Block are remembered for the site unless the answer came from a
  // private window — private decisions never persist. Dismiss denies once.
  if ((action === 'allow' || action === 'block') && !p.priv) {
    const site = permissionRules.sites[p.originKey] || (permissionRules.sites[p.originKey] = {});
    p.kinds.forEach((k) => { site[k] = action; });
    savePermissions();
  }
  try { p.callback(action === 'allow'); } catch (err) { /* never let an answer crash the prompt loop */ }
  showNextPermissionPrompt(st);
}

function handlePermissionRequest(priv, wc, permission, callback, details) {
  const kinds = permissionKindsFor(permission, details);
  if (!kinds) { callback(true); return; } // unmanaged kinds keep the always-granted behavior
  let requestingUrl = (details && details.requestingUrl) || '';
  if (!requestingUrl && wc && !wc.isDestroyed()) { try { requestingUrl = wc.getURL(); } catch (err) { /* below */ } }
  // Internal pages are trusted: no prompts, no rules.
  if (/^daybreak:/i.test(requestingUrl)) { callback(true); return; }
  const originKey = permOriginKey(requestingUrl);
  if (!originKey) { callback(false); return; }
  // Resolve against the rules first. In a private window a stored Allow is
  // downgraded to Ask (private browsing re-asks — nothing persists), while
  // a stored Block still applies.
  const effective = kinds.map((k) => ({ kind: k, setting: permissionSettingFor(k, originKey) }));
  if (priv) effective.forEach((s) => { if (s.setting === 'allow') s.setting = 'ask'; });
  if (effective.every((s) => s.setting === 'allow')) {
    callback(true);
    return;
  }
  if (effective.some((s) => s.setting === 'block')) {
    // A request that needs a blocked device (camera AND microphone with the
    // camera blocked) is denied whole — a half-granted media request would
    // only confuse the site's own error handling.
    callback(false);
    return;
  }
  const askKinds = effective.filter((s) => s.setting === 'ask').map((s) => s.kind);
  if (!askKinds.length) { callback(true); return; }
  const hit = tabFromSender(wc);
  if (!hit) { callback(false); return; } // a view outside any window (devtools) — nowhere to ask
  enqueuePermissionPrompt(hit.st, hit.id, originKey, askKinds, callback, !!priv);
}

// Wired on both sessions: the persistent default session and the private
// in-memory partition behave identically except for persistence (private
// answers are never written to permissions.json).
function installPermissionHandlers(ses, priv) {
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    try { handlePermissionRequest(priv, wc, permission, callback, details); }
    catch (err) { try { callback(false); } catch (e2) { /* nothing else to do */ } }
  });
  // Advisory checks (navigator.permissions.query and friends): a stored
  // Allow reads as granted, everything else as not granted. Real access
  // still flows through the request handler above, so this only shapes
  // what a site reports before asking.
  ses.setPermissionCheckHandler((wc, permission, origin, details) => {
    const kinds = permissionKindsFor(permission, details);
    if (!kinds) return true;
    const originKey = permOriginKey(origin || (details && details.requestingUrl) || '');
    if (!originKey) return false;
    return kinds.every((k) => permissionSettingFor(k, originKey) === 'allow');
  });
}

ipcMain.handle('perm:getRules', () => ({
  // Flattened for the Settings page: one row per site × kind.
  kinds: Object.keys(PERMISSION_KINDS),
  labels: PERMISSION_KINDS,
  defaults: Object.assign({}, permissionRules.defaults),
  sites: Object.entries(permissionRules.sites).flatMap(([origin, kinds]) =>
    Object.entries(kinds).map(([kind, setting]) => ({ origin, kind, setting }))),
  // The other two per-site stores the Site settings page manages, in the
  // same flat { origin, value } shape: the forced website theme (dark/light)
  // and the no-picture mode. A rule's removal is a write of the default
  // through the existing handlers, so nothing new is needed to delete.
  themes: Object.entries(siteThemes).map(([origin, value]) => ({ origin, value })),
  images: Object.entries(siteImageBlocks).map(([origin, value]) => ({ origin, value: value ? 'block' : 'default' }))
}));
ipcMain.handle('perm:setDefault', (_e, payload) => {
  const kind = payload && PERMISSION_KINDS[payload.kind] ? payload.kind : null;
  const value = payload && payload.value;
  if (!kind || (value !== 'ask' && value !== 'allow' && value !== 'block')) return { ok: false };
  permissionRules.defaults[kind] = value;
  savePermissions();
  return { ok: true };
});
ipcMain.handle('perm:setSiteRule', (_e, payload) => {
  const originKey = payload ? permOriginKey(payload.origin) : '';
  const kind = payload && PERMISSION_KINDS[payload.kind] ? payload.kind : null;
  const value = payload && payload.value;
  if (!originKey || !kind || (value !== 'allow' && value !== 'block')) return { ok: false };
  const site = permissionRules.sites[originKey] || (permissionRules.sites[originKey] = {});
  site[kind] = value;
  savePermissions();
  return { ok: true };
});
ipcMain.handle('perm:removeSiteRule', (_e, payload) => {
  const originKey = payload ? permOriginKey(payload.origin) : '';
  const kind = payload && PERMISSION_KINDS[payload.kind] ? payload.kind : null;
  if (!originKey || !kind) return { ok: false };
  const site = permissionRules.sites[originKey];
  if (site) {
    delete site[kind];
    if (!Object.keys(site).length) delete permissionRules.sites[originKey];
    savePermissions();
  }
  return { ok: true };
});
// One site's full page-info picture for the URL-bar's site-info popup —
// the whole payload the mainstream page-info bubble is built from:
//   originKey, host, effective — the permission picture (site exception
//                               wins over the per-kind default) as before;
//   secure     — true (https) / false (plain http) / null (no web page);
//   internal   — true for daybreak:// pages (no permissions, no cookies);
//   cookieCount— cookies currently stored for the site, read from the
//                TAB's own session so a private window reports its own jar;
//   url        — the tab URL the answer describes.
// The renderer names the ACTIVE TAB (tabId) rather than a URL string, so the
// answer can never drift from what the tab is showing; the legacy string
// form still resolves (same answer, default-session cookies). This is the
// single read shape — the renderer never touches permissions.json directly.
ipcMain.handle('perm:siteState', async (_e, payload) => {
  const tabId = payload && typeof payload === 'object' ? payload.tabId : null;
  let url = payload && typeof payload === 'object' ? (payload.url || '') : (typeof payload === 'string' ? payload : '');
  let ses = session.defaultSession;
  const hit = tabId ? stateFromTabId(tabId) : null;
  const tab = hit ? hit.tabs.get(tabId) : null;
  if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
    try { url = tab.view.webContents.getURL() || url; } catch (err) { /* keep the pushed URL */ }
    try { ses = tab.view.webContents.session; } catch (err) { /* default session fallback */ }
  }
  const isWebPage = /^https?:\/\//i.test(url);
  const isInternal = /^daybreak:/i.test(url);
  const originKey = permOriginKey(url);
  const effective = {};
  const site = originKey ? permissionRules.sites[originKey] : null;
  for (const kind of Object.keys(PERMISSION_KINDS)) {
    const fromSite = !!(site && (site[kind] === 'allow' || site[kind] === 'block'));
    effective[kind] = {
      value: fromSite ? site[kind] : (permissionRules.defaults[kind] || 'ask'),
      fromSite
    };
  }
  let host = '';
  if (isWebPage || originKey) {
    try { host = new URL(originKey || url).hostname.replace(/^www\./, ''); } catch (err) { host = ''; }
  }
  let cookieCount = 0;
  if (isWebPage && originKey) {
    try { cookieCount = (await ses.cookies.get({ url: originKey })).length; } catch (err) { cookieCount = 0; }
  }
  // The site's download-folder rule for the popup's Downloads section: the
  // rule matches the EXACT host only, so the lookup normalizes both sides
  // to the bare host. null = no rule (toggle off, folder unchosen).
  let dlRule = null;
  if (isWebPage && host) {
    const rules = (settings.siteDownloadFolders && typeof settings.siteDownloadFolders === 'object')
      ? settings.siteDownloadFolders : {};
    for (const [k, v] of Object.entries(rules)) {
      if (dlSiteKey(k) !== host) continue;
      const rule = dlSiteRuleValue(v);
      if (rule) {
        let exists = false;
        try { exists = !!rule.folder && fs.existsSync(rule.folder); } catch (err) { exists = false; }
        dlRule = { folder: rule.folder, enabled: rule.enabled !== false, exists };
      }
      break;
    }
  }
  return {
    originKey,
    host,
    effective,
    url,
    secure: isWebPage ? url.startsWith('https:') : null,
    internal: isInternal,
    cookieCount,
    // The site's forced website theme ('default' when none is set) — the
    // popup's Website theme section renders and edits it from here.
    themeMode: (originKey && siteThemes[originKey]) || 'default',
    // The site's no-picture mode ('default' when pictures load normally) —
    // the popup's Pictures row renders and edits it from here.
    imageMode: (originKey && siteImageBlocks[originKey]) ? 'block' : 'default',
    // The site's download-folder rule ({ folder, enabled, exists }) or null
    // — the popup's Downloads section renders and edits it from here.
    dlRule,
    // Offline (1.6.0): canSave is true for a live web page (the popup shows
    // its "Save page for offline use" action); savedPage names the existing
    // saved-page entry when the CURRENT tab IS one (file:// inside the
    // Saved Pages directory) — the popup then offers Remove instead.
    canSave: isWebPage,
    savedPage: (() => {
      if (!/^file:/i.test(url)) return null;
      let p = '';
      try { p = fileURLToPath(url); } catch (err) { return null; }
      if (!p || p.toLowerCase().indexOf(SAVED_PAGES_DIR.toLowerCase()) !== 0) return null;
      const hitEntry = savedPageForPath(p);
      return hitEntry ? { id: hitEntry.id, url: hitEntry.url, title: hitEntry.title } : null;
    })()
  };
});
// "Clear cookies and site data" for one origin — the site-info popup's
// page-data action: deletes the cookies the browser would send to the site
// and wipes its storage (localStorage, indexed DB, service workers, cache
// entries keyed to the origin). Runs on the SENDER'S WINDOW's active-tab
// session, so a private window clears its own jar, never the persistent one.
ipcMain.handle('perm:clearSiteData', async (e, payload) => {
  const origin = payload ? permOriginKey(payload.origin) : '';
  if (!origin) return { ok: false };
  const st = stateFromSender(e.sender);
  const tab = st && st.activeId ? st.tabs.get(st.activeId) : null;
  let ses = session.defaultSession;
  if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
    try { ses = tab.view.webContents.session; } catch (err) { /* default session fallback */ }
  }
  try {
    const cookies = await ses.cookies.get({ url: origin });
    for (const c of cookies) {
      try { await ses.cookies.remove({ url: origin, name: c.name }); } catch (err) { /* best effort per cookie */ }
    }
    await ses.clearStorageData({ origin });
  } catch (err) { return { ok: false }; }
  return { ok: true };
});
// Wipe every site exception for one origin — the popup's "Reset
// permissions". The per-kind defaults are untouched; the site simply falls
// back to them, exactly what the mainstream page-info bubble's reset does.
ipcMain.handle('perm:resetSite', (_e, payload) => {
  const originKey = payload ? permOriginKey(payload.origin) : '';
  if (!originKey) return { ok: false };
  if (permissionRules.sites[originKey]) {
    delete permissionRules.sites[originKey];
    savePermissions();
  }
  return { ok: true };
});
ipcMain.on('perm:respond', (e, payload) => {
  const st = stateFromSender(e.sender);
  if (!st || !payload || typeof payload !== 'object') return;
  const action = payload.action;
  if (action !== 'allow' && action !== 'block' && action !== 'dismiss') return;
  answerPermissionPrompt(st, String(payload.id || ''), action);
});

// ---------------- per-site website theme ----------------

// Lets the user force how a WEBSITE renders — dark, light, or its own
// default — independently of the browser's own theme setting. The choice is
// per site (one origin, www stripped like the permission rules), lives in
// site-themes.json, and is applied per tab through the webContents' own
// DevTools protocol client:
//   - `Emulation.setEmulatedMedia` pins the `prefers-color-scheme` media
//     query, so sites that ship their own dark/light styling follow it;
//   - `Emulation.setAutoDarkModeOverride` switches on the compositor-level
//     auto-darkening for sites that have no dark styling of their own, so
//     "Dark" actually darkens them instead of doing nothing.
// "Default" clears both, handing the site back to the browser's natural
// behavior. Internal pages and local files never take part.
let siteThemes = (() => {
  const raw = loadJSON('site-themes.json', null);
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if ((v === 'dark' || v === 'light') && permOriginKey(k)) out[permOriginKey(k)] = v;
    }
  }
  return out;
})();

function saveSiteThemes() {
  saveJSON('site-themes.json', siteThemes);
  // The site-info popup re-fetches its state on this push; the Settings
  // page ignores what it does not read, so reusing the settings kind is
  // safe and keeps one broadcast channel for every per-site store.
  broadcastStore('settings');
}

function siteThemeFor(url) {
  const key = permOriginKey(url);
  return (key && siteThemes[key]) || 'default';
}

// (Re)assert the recorded per-site policies on one tab — currently the
// forced website theme and the no-picture mode, which share the tab's ONE
// DevTools protocol client (only one client can sit on a webContents at a
// time, so both ride the same attach). Safe to call from anywhere, as
// often as needed: it attaches the client only when at least one policy is
// actually forced, detaches again when none is, and every command is
// individually guarded — a DevTools window that grabbed the client, a
// torn-down renderer or a refused attach must never break a navigation.
function applyTabPolicies(tab) {
  if (!tab) return;
  const wc = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null;
  if (!wc) return;
  let url = '';
  try { url = wc.getURL() || ''; } catch (e) { return; }
  let theme = siteThemeFor(url);
  // The no-picture mode reads the same origin key shape as the theme
  // store; internal pages and local files never take part in either.
  const originKey = permOriginKey(url);
  let imgBlock = !!(originKey && siteImageBlocks[originKey]);
  if (!/^https?:\/\//i.test(url)) { theme = 'default'; imgBlock = false; }
  const needClient = theme !== 'default' || imgBlock;
  const dbg = wc.debugger;
  try {
    if (!needClient) {
      if (dbg.isAttached()) {
        dbg.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
        dbg.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: false }).catch(() => {});
        if (tab._imgBlockScriptId) {
          dbg.sendCommand('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab._imgBlockScriptId }).catch(() => {});
        }
        try { dbg.detach(); } catch (e) { /* already detached */ }
      }
      tab._themeMode = 'default';
      tab._imgBlockScriptId = null;
      return;
    }
    // A fresh attach means a fresh protocol session: registrations from a
    // previous session (the image-block script id) no longer exist in it.
    // Clearing the stored id makes the block below re-register on this
    // session — the script itself is idempotent (style-id guarded).
    const freshAttach = !dbg.isAttached();
    if (freshAttach) {
      dbg.attach('1.3');
      tab._imgBlockScriptId = null;
    }
    tab._themeMode = theme;
    // Theme emulation, exactly as before — cleared back to natural
    // behavior when the recorded mode is 'default'.
    if (theme === 'default') {
      dbg.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
      dbg.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: false }).catch(() => {});
    } else {
      dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] }).catch(() => {});
      dbg.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: theme === 'dark' }).catch(() => {});
    }
    // No-picture mode: the renderer-side script (see IMG_BLOCK_SCRIPT for
    // why the network filter alone is not enough). Registered once per
    // forced site — Page.addScriptToEvaluateOnNewDocument keeps firing it
    // on every later document of this tab until it is removed again. The
    // Runtime.evaluate run covers the document that is ALREADY on screen
    // (a registration only takes effect from the next document onward).
    if (imgBlock) {
      if (!tab._imgBlockScriptId) {
        dbg.sendCommand('Page.enable').catch(() => {});
        dbg.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: IMG_BLOCK_SCRIPT })
          .then((res) => { if (res && res.identifier) tab._imgBlockScriptId = res.identifier; })
          .catch(() => { /* attach raced a teardown — the next call retries */ });
      }
      dbg.sendCommand('Runtime.evaluate', { expression: IMG_BLOCK_SCRIPT }).catch(() => {});
    } else if (tab._imgBlockScriptId) {
      dbg.sendCommand('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab._imgBlockScriptId }).catch(() => {});
      tab._imgBlockScriptId = null;
    }
  } catch (e) { /* client busy (DevTools) or renderer gone — skip this pass */ }
}

ipcMain.handle('site:setTheme', (_e, payload) => {
  const mode = payload && payload.mode;
  if (mode !== 'default' && mode !== 'dark' && mode !== 'light') return { ok: false };
  const originKey = payload ? permOriginKey(payload.origin) : '';
  if (!originKey) return { ok: false };
  if (mode === 'default') delete siteThemes[originKey];
  else siteThemes[originKey] = mode;
  saveSiteThemes();
  // Apply live to every open tab currently sitting on that origin, in every
  // window — the change must be visible immediately, not on the next
  // navigation.
  for (const st of windows) {
    for (const [, tab] of st.tabs) {
      let u = '';
      try { u = tab.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents.getURL() : (tab.url || ''); } catch (err) { u = tab.url || ''; }
      if (permOriginKey(u) === originKey) applyTabPolicies(tab);
    }
  }
  return { ok: true };
});

// ---------------- IPC: new tab page tile preferences ----------------

// The "Frequently visited" grid is a FREQUENCY view now, not a bookmark
// dump: sites are ranked by how often they are actually visited (visit
// counts from the persistent history), and a bookmark filed anywhere — the
// top level or deep inside a folder — boosts its site so saved entry points
// still show even if they were rarely clicked. The user still shapes the
// grid on the New Tab page itself, WITHOUT the bookmarks bar being affected:
//   hiddenTiles — URLs (and their origins) kept out of the grid. Hiding is
//                 reversible (the page offers "Show hidden tiles") and never
//                 deletes the bookmark itself.
//   tileOrder   — display order for tiles the user placed by dragging;
//                 tiles not in the list fall back to score order.
// Both live in settings.json, and hidden entries are pruned when the
// underlying bookmark is removed (pruneTilePrefsFor above).
const TILE_LIST_CAP = 200; // keeps a stale preference list from ever growing without bound
const TILE_GRID_CAP = 9;   // how many tiles the grid shows
// A bookmarked site ranks as if it had this many extra visits — enough that
// a saved site survives among frequently visited ones, not enough to drown
// out sites the user actually uses every day.
const TILE_BOOKMARK_BOOST = 3;

function saveTilePrefs() {
  saveSettings();
  return settings;
}

function hiddenTileSet() {
  const hidden = new Set();
  if (Array.isArray(settings.hiddenTiles)) settings.hiddenTiles.forEach((u) => { if (typeof u === 'string') hidden.add(u); });
  return hidden;
}

// The frequency model behind the grid. One record per ORIGIN (so /a and /b
// of the same site never split into two tiles), the most-visited page of
// that origin as the tile's target, the newest title, and the bookmark
// boost on top. daybreak:// pages, hidden tiles and non-web URLs never
// appear. Returned in score order — the page applies tileOrder on top.
function buildFrequentTiles() {
  const hidden = hiddenTileSet();
  const byOrigin = new Map(); // origin -> { origin, url, title, favicon, visits, lastVisit, bookmarked, bookmarkId, perUrl, lastUrlAt }
  const rec = (origin) => {
    let r = byOrigin.get(origin);
    if (!r) {
      r = { origin, url: origin + '/', title: '', favicon: null, visits: 0, lastVisit: 0, bookmarked: false, bookmarkId: null, perUrl: new Map(), lastUrlAt: new Map() };
      byOrigin.set(origin, r);
    }
    return r;
  };
  // 1. Real usage: every persistent history entry is one visit.
  for (const h of history) {
    if (!h || !/^https?:\/\//i.test(String(h.url || ''))) continue;
    let origin;
    try { origin = new URL(h.url).origin; } catch (e) { continue; }
    const r = rec(origin);
    const t = h.timestamp || 0;
    r.visits += 1;
    if (t > r.lastVisit) r.lastVisit = t;
    const per = (r.perUrl.get(h.url) || 0) + 1;
    r.perUrl.set(h.url, per);
    if (t > (r.lastUrlAt.get(h.url) || 0)) r.lastUrlAt.set(h.url, t);
    const bestCount = r.perUrl.get(r.url) || 0;
    const bestAt = r.lastUrlAt.get(r.url) || 0;
    // The tile opens the page the user actually lands on most; ties go to
    // the more recent one. The title travels with the winning page.
    if (per > bestCount || (per === bestCount && t >= bestAt)) {
      r.url = h.url;
      r.title = h.title || r.title;
    }
    if (!r.title && h.title) r.title = h.title;
  }
  // 2. Saved intent: a bookmark anywhere in the tree (top level or inside
  //    any folder) boosts and brands its site. The bookmark's own URL only
  //    becomes the tile target when it beats the history choice — i.e. when
  //    the site has no visits of its own, or the user saved a different
  //    entry point on a rarely-visited origin.
  const bookmarkedOrigins = new Set();
  for (const b of bookmarks) {
    if (!b || !/^https?:\/\//i.test(String(b.url || ''))) continue;
    let origin;
    try { origin = new URL(b.url).origin; } catch (e) { continue; }
    const r = rec(origin);
    r.bookmarked = true;
    if (b.id && !r.bookmarkId) r.bookmarkId = b.id;
    if (b.favicon && !r.favicon) r.favicon = b.favicon;
    if (!r.title && b.title) r.title = b.title;
    if (!bookmarkedOrigins.has(origin)) {
      bookmarkedOrigins.add(origin);
      r.visits += TILE_BOOKMARK_BOOST;
    }
    const entryCount = r.perUrl.get(b.url) || 0;
    if (entryCount === 0 && r.lastVisit === 0) {
      // No usage data at all for this site: the bookmark IS the entry point.
      r.url = b.url;
      r.title = b.title || r.title;
    }
  }
  // 3. Rank, filter, cap. Score order with the last visit as the tie-break;
  //    an origin (not just the exact URL) counts as hidden — the user hid
  //    the SITE, not one URL of it. A tile whose record never picked up an
  //    icon falls back to the shared favicon cache, so the grid, the
  //    bookmarks bar and the Passwords page always show the same picture
  //    for the same site.
  const scored = [...byOrigin.values()].map((r) => ({
    url: r.url,
    origin: r.origin,
    host: (() => { try { return new URL(r.origin).hostname.replace(/^www\./, ''); } catch (e) { return r.origin; } })(),
    title: r.title || '',
    favicon: r.favicon || faviconCache.get(hostnameOf(r.origin)) || null,
    visits: r.visits,
    lastVisit: r.lastVisit,
    bookmarked: r.bookmarked,
    bookmarkId: r.bookmarkId,
    score: r.visits
  }));
  scored.sort((a, b) => (b.score - a.score) || ((b.lastVisit || 0) - (a.lastVisit || 0)));
  return scored.filter((t) => !hidden.has(t.url) && !hidden.has(t.origin)).slice(0, TILE_GRID_CAP);
}

ipcMain.handle('tiles:frequent', () => buildFrequentTiles());

ipcMain.handle('tiles:hide', (_e, url) => {
  if (typeof url !== 'string' || !url) return settings;
  if (!Array.isArray(settings.hiddenTiles)) settings.hiddenTiles = [];
  // Hide the tile by URL AND by origin: the frequency model may later pick
  // a different page of the same site as the tile's target, and a hidden
  // site must stay hidden when that happens.
  let originKey = '';
  try { const u = new URL(url); if (u.protocol === 'https:' || u.protocol === 'http:') originKey = u.origin; } catch (err) { /* URL-only hiding */ }
  const add = (v) => { if (v && !settings.hiddenTiles.includes(v)) settings.hiddenTiles.push(v); };
  add(url);
  add(originKey);
  if (settings.hiddenTiles.length > TILE_LIST_CAP) settings.hiddenTiles = settings.hiddenTiles.slice(settings.hiddenTiles.length - TILE_LIST_CAP);
  return saveTilePrefs();
});

ipcMain.handle('tiles:restore', () => {
  if (Array.isArray(settings.hiddenTiles) && settings.hiddenTiles.length) {
    settings.hiddenTiles = [];
    return saveTilePrefs();
  }
  return settings;
});

ipcMain.handle('tiles:order', (_e, orderedUrls) => {
  if (!Array.isArray(orderedUrls)) return settings;
  settings.tileOrder = orderedUrls.filter((u) => typeof u === 'string' && u).slice(0, TILE_LIST_CAP);
  return saveTilePrefs();
});

// A tile preference keyed by a URL that no longer exists is a dead entry;
// keep both lists clean when bookmarks go away.
function pruneTilePrefsFor(url) {
  let changed = false;
  ['hiddenTiles', 'tileOrder'].forEach((key) => {
    const list = settings[key];
    if (Array.isArray(list) && list.includes(url)) {
      settings[key] = list.filter((u) => u !== url);
      changed = true;
    }
  });
  if (changed) saveSettings();
}

// ---------------- IPC: downloads ----------------

ipcMain.handle('downloads:list', () => downloads);
ipcMain.handle('downloads:open', (e, id) => {
  const d = downloads.find((x) => x.id === id);
  if (!d || !d.savePath) return;
  // A downloaded PDF opens in Daybreak's own reader, never in whatever app
  // the OS would pick — the OS default is often a browser, whose plugin is
  // exactly the viewer this feature replaces. Everything else keeps the OS
  // handler. A missing file falls through to the shell (which reports the
  // error the same way it always did).
  const viewerUrl = pdfTabUrlFor(pathToFileURL(d.savePath).href);
  if (viewerUrl && fs.existsSync(d.savePath)) {
    const st = stateFromSender(e.sender);
    if (st && winAlive(st)) { createTab(st, viewerUrl); return; }
  }
  shell.openPath(d.savePath);
});
// Open the finished file INSIDE Daybreak: a new tab of the sender's own
// window loads the file:// URL, so what a tab can view (HTML pages, images,
// plain text, and PDFs through Daybreak's own reader — createTab maps local
// PDF documents onto the reader) opens in the browser instead of in
// whatever external app the OS would pick. The entry must be completed and
// its file must still exist on disk.
ipcMain.handle('downloads:openInDaybreak', (e, id) => {
  const d = downloads.find((x) => x.id === id);
  if (!d || d.state !== 'completed' || !d.savePath) return { ok: false };
  try {
    if (!fs.existsSync(d.savePath)) return { ok: false, error: 'The file is no longer on disk.' };
    const st = stateFromSender(e.sender);
    if (!st || !winAlive(st)) return { ok: false, error: 'No window to open the file in.' };
    createTab(st, pathToFileURL(d.savePath).href);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Could not open the file.' };
  }
});
ipcMain.handle('downloads:showInFolder', (_e, id) => {
  const d = downloads.find((x) => x.id === id);
  if (d && d.savePath) shell.showItemInFolder(d.savePath);
});
ipcMain.handle('downloads:clear', () => {
  downloads = [];
  saveDownloads();
  return downloads;
});

// Cancel: a live turbo engine stops its sockets, deletes its own partial
// bytes and sidecar; a live native item is cancelled through its
// controller (same cleanup in the done handler); anything left "progressing"
// without a controller is a stale row from an earlier session — flipped to
// cancelled with its orphaned partial removed.
ipcMain.handle('downloads:cancel', (_e, id) => {
  const ctl = dlControllers.get(id);
  if (ctl && typeof ctl.cancel === 'function') {
    ctl.cancel();
    return { ok: true };
  }
  const d = downloads.find((x) => x.id === id);
  if (d && d.state === 'progressing') {
    d.state = 'cancelled';
    d.received = 0;
    d.speed = 0;
    d.resumable = false;
    d.error = '';
    saveDownloads();
    if (d.savePath) fs.unlink(d.savePath, () => {});
  }
  return { ok: true };
});

// Pause: a live engine (turbo or native) stops its sockets and keeps every
// byte — segment chains flushed, sidecar written, file handle closed — and
// Resume continues from exactly those offsets. Pause means kept; Cancel
// (the handler above) means gone: it deletes the partial + sidecar by
// design, which is why the two buttons sit apart on the downloads page.
ipcMain.handle('downloads:pause', (_e, id) => {
  const ctl = dlControllers.get(id);
  if (ctl && typeof ctl.pause === 'function') {
    ctl.pause();
    return { ok: true };
  }
  // No live engine: a stale row can only be parked honestly (it keeps its
  // bytes and shows Resume), never "frozen mid-flight".
  const d = downloads.find((x) => x.id === id);
  if (d && d.state === 'progressing') {
    d.state = 'paused';
    d.speed = 0;
    d.error = '';
    d.resumable = !!d.savePath || /^https?:\/\//i.test(d.url || '');
    saveDownloads();
  }
  return { ok: true };
});

// Resume an interrupted download. Priority order: a live controller resumes
// in place; a turbo sidecar restores the segment table and continues from
// the exact bytes on disk (even after an app restart); anything else — the
// native path after its own auto-resume budget ran out — is re-requested as
// a fresh download attached to the SAME entry.
ipcMain.handle('downloads:resume', (_e, id) => {
  const d = downloads.find((x) => x.id === id);
  if (!d) return { ok: false, error: 'That download is no longer in the list.' };
  if (d.state === 'progressing') return { ok: true };
  if (!/^https?:\/\//i.test(d.url || '')) return { ok: false, error: 'This download cannot be resumed.' };
  const ctl = dlControllers.get(id);
  if (ctl && typeof ctl.resume === 'function') {
    ctl.resume();
    return { ok: true };
  }
  const sidecar = d.savePath ? d.savePath + '.daybreak-dl.json' : '';
  if (sidecar && d.savePath) {
    try {
      if (fs.existsSync(sidecar) && fs.existsSync(d.savePath)) {
        const payload = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
        // v2 sidecars only: `received` counts bytes confirmed written to
        // disk. The older format counted bytes still sitting in a RAM
        // buffer, so resuming one could skip bytes that were never saved
        // (a hole in the middle of the file) — those fall through to a
        // fresh re-issue, which is always safe.
        if (payload && payload.v === 2 && Array.isArray(payload.segs) && payload.segs.length && payload.total > 0) {
          d.autoResumes = 0;
          d.reissues = 0;
          dlTurbo(d, {
            ses: d.priv ? getPrivateSes() : session.defaultSession,
            url: payload.url || d.url,
            referrer: '',
            total: payload.total,
            etag: payload.etag || '',
            lastModified: payload.lastModified || '',
            savePath: d.savePath,
            cfg: dlCfg()
          }, payload.segs);
          return { ok: true };
        }
      }
    } catch (err) { /* a corrupt sidecar falls through to a fresh re-issue */ }
  }
  d.state = 'progressing';
  d.error = '';
  d.resumable = false;
  // received STAYS: it is the last byte count confirmed on disk, and the
  // re-issued will-download seeds the engine from it when the fresh probe
  // proves the file is still the same one (dlRestoreFor). Zeroing it here
  // used to guarantee the restart-at-0% behavior this handler's fallback
  // path was reported for. A fresh native stream overwrites the count as
  // the new item reports progress.
  d.speed = 0;
  d.autoResumes = 0;
  d.reissues = 0;
  saveDownloads();
  try {
    dlReissue.set(d.url, d);
    (d.priv ? getPrivateSes() : session.defaultSession).downloadURL(d.url);
  } catch (err) {
    dlReissue.delete(d.url);
    d.state = 'interrupted';
    d.error = 'This download could not be restarted.';
    saveDownloads();
    return { ok: false, error: 'This download could not be restarted.' };
  }
  return { ok: true };
});

// Retry a failed/paused download FROM SCRATCH: the partial bytes and the
// sidecar are deleted (that is the difference from Resume, which continues
// from them), the entry keeps its history row, and the URL is re-requested
// through the dlReissue channel so the fresh will-download item attaches to
// the SAME entry — the probe then decides turbo vs native exactly like a
// first-time download. This is the user's escape hatch for a partial that
// looks broken or a file that changed on the server.
ipcMain.handle('downloads:retry', (_e, id) => {
  const d = downloads.find((x) => x.id === id);
  if (!d) return { ok: false, error: 'That download is no longer in the list.' };
  if (d.state === 'progressing' || d.state === 'finishing') return { ok: true };
  if (!/^https?:\/\//i.test(d.url || '')) return { ok: false, error: 'This download cannot be retried.' };
  // Stop through the entry's own cancel path so every cleanup runs the way
  // it was designed: a live turbo engine deletes its partial + sidecar, a
  // live native item's 'done' handler removes its partial. The entry is
  // parked as 'cancelled' FIRST so the async native cleanup recognizes the
  // state, and the fresh start is deferred a tick until that handler ran.
  d.state = 'cancelled';
  const ctl = dlControllers.get(id);
  if (ctl && typeof ctl.cancel === 'function') ctl.cancel();
  else if (d.savePath) {
    fs.unlink(d.savePath, () => {});
    fs.unlink(d.savePath + '.daybreak-dl.json', () => {});
  }
  setTimeout(() => {
    d.state = 'progressing';
    d.error = '';
    d.received = 0;
    d.speed = 0;
    d.connections = 0;
    d.resumable = false;
    d.autoResumes = 0;
    d.reissues = 0;
    d.timestamp = Date.now();
    d.diag = { probeMs: null, ttfbMs: null, retries: 0 };
    saveDownloads();
    try {
      dlReissue.set(d.url, d);
      (d.priv ? getPrivateSes() : session.defaultSession).downloadURL(d.url);
    } catch (err) {
      dlReissue.delete(d.url);
      d.state = 'interrupted';
      d.error = 'This download could not be restarted.';
      saveDownloads();
    }
  }, 50);
  return { ok: true };
});

// ---- Enterprise integrity: checksum verification (the aria2 --checksum
// behavior, the FDM "verify" action) ----------------------------------------
// The publisher of a file publishes a digest (MD5 / SHA-1 / SHA-256 /
// SHA-512); this handler streams the COMPLETED file through that hash and
// records the verdict on the entry (entry.checksum), so the row shows
// "Checksum verified" or "CHECKSUM MISMATCH" next to the file forever.
// Pasted input is forgiving — "sha-256=9f86…", "SHA256: 9f86…" or a bare
// digest (the algorithm is recognized by its length) all parse. Hashing is
// chunked and asynchronous, so verifying a multi-GB file never blocks the
// main process's event loop; a "verifying" marker on the entry keeps the
// row honest while the hash runs.
const DL_HASHES = { md5: 32, 'sha-1': 40, 'sha-256': 64, 'sha-512': 128 };
function dlNormalizeHashAlgo(raw) {
  const a = String(raw || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (a === 'md5') return 'md5';
  if (a === 'sha1' || a === 'sha-1') return 'sha-1';
  if (a === 'sha256' || a === 'sha-256') return 'sha-256';
  if (a === 'sha512' || a === 'sha-512') return 'sha-512';
  return '';
}
ipcMain.handle('downloads:verify', (_e, id, pasted) => {
  const d = downloads.find((x) => x.id === id);
  if (!d) return { ok: false, error: 'That download is no longer in the list.' };
  if (d.state !== 'completed') return { ok: false, error: 'Only completed downloads can be verified.' };
  if (!d.savePath) return { ok: false, error: 'The file location is unknown.' };
  if (!fs.existsSync(d.savePath)) return { ok: false, error: 'The file is no longer on disk.' };
  // Parse the pasted digest: "algo=hex" / "algo: hex", a bare hex string
  // whose length names the algorithm, or the "<digest>  <filename>" line
  // format of a SHA256SUMS-style checksums file (the leading hex run wins).
  let raw = String(pasted || '').trim().toLowerCase();
  if (!raw) return { ok: false, error: 'Paste the digest the publisher published.' };
  let algo = '';
  const tagged = raw.match(/^([a-z0-9-]+?)\s*[=:]\s*(.+)$/);
  if (tagged && dlNormalizeHashAlgo(tagged[1])) {
    algo = dlNormalizeHashAlgo(tagged[1]);
    raw = tagged[2];
  }
  const lead = raw.match(/^[0-9a-f]{32,128}(?![0-9a-f])/);
  if (lead) raw = lead[0];
  raw = raw.replace(/\s+/g, '');
  if (!/^[0-9a-f]+$/.test(raw)) return { ok: false, error: 'That does not look like a hexadecimal digest.' };
  if (!algo) {
    algo = Object.keys(DL_HASHES).find((k) => DL_HASHES[k] === raw.length) || '';
    if (!algo) return { ok: false, error: 'The digest length matches none of MD5 (32), SHA-1 (40), SHA-256 (64) or SHA-512 (128) hex digits.' };
  }
  if (raw.length !== DL_HASHES[algo]) {
    return { ok: false, error: 'A ' + algo.toUpperCase() + ' digest has exactly ' + DL_HASHES[algo] + ' hex digits — this one has ' + raw.length + '.' };
  }
  if (d.checksum && d.checksum.verifying) return { ok: false, error: 'A verification is already running for this download.' };
  d.checksum = { algo, expected: raw, verifying: true, at: Date.now() };
  saveDownloadsNow(); // the row flips to "Verifying …" everywhere at once
  // Fire-and-forget streaming hash: 16 MB windows keep the event loop
  // responsive; the verdict lands on the entry when it is ready and the
  // broadcast flips the row again.
  (async () => {
    try {
      const hash = createHash(algo.replace('-', ''));
      await new Promise((resolve, reject) => {
        const stream = fs.createReadStream(d.savePath, { highWaterMark: 16 * 1024 * 1024 });
        stream.on('data', (chunk) => { try { hash.update(chunk); } catch (e) { reject(e); } });
        stream.on('end', () => resolve());
        stream.on('error', reject);
      });
      const actual = hash.digest('hex');
      const fresh = downloads.find((x) => x.id === id);
      if (!fresh) return;
      fresh.checksum = { algo, expected: raw, actual, ok: actual === raw, at: Date.now(), verifying: false };
      console.log('[downloads] checksum ' + algo + ' "' + fresh.filename + '" — ' + (actual === raw ? 'matches the published digest' : 'MISMATCH — the file does not match'));
      saveDownloadsNow();
    } catch (err) {
      const fresh = downloads.find((x) => x.id === id);
      if (!fresh) return;
      fresh.checksum = { algo, expected: raw, error: (err && err.message) || 'The file could not be read.', at: Date.now(), verifying: false };
      saveDownloadsNow();
    }
  })();
  return { ok: true, checksum: d.checksum };
});

// The download folder (Settings → Downloads → Location, and the toolbar
// downloads popover's gear row). Empty string means "the system's own
// Downloads folder" — the app's default, read through app.getPath. The
// native picker runs HERE in the main process; the renderer never touches
// a file path beyond what it is shown for display.
ipcMain.handle('downloads:getFolder', () => ({
  folder: settings.downloadFolder || '',
  effective: settings.downloadFolder || app.getPath('downloads'),
  isDefault: !settings.downloadFolder
}));
ipcMain.handle('downloads:chooseFolder', async () => {
  let res;
  try {
    res = await dialog.showOpenDialog({
      title: 'Choose download folder',
      defaultPath: settings.downloadFolder || app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory']
    });
  } catch (err) { return { ok: false, error: 'The folder picker could not be opened.' }; }
  if (!res || res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) return { ok: false };
  settings.downloadFolder = res.filePaths[0];
  saveSettings();
  return { ok: true, effective: settings.downloadFolder };
});
ipcMain.handle('downloads:resetFolder', () => {
  settings.downloadFolder = '';
  saveSettings();
  return { ok: true, effective: app.getPath('downloads') };
});

// Per-site download folders (Settings → Site settings, and the URL-bar
// site-info popup's Downloads section): one site gets its own directory,
// and every file downloaded FROM that site's exact host lands there while
// all other downloads keep using the normal Location (see downloadFolderFor,
// which applies the rule in will-download). Rules live in
// settings.siteDownloadFolders keyed by the BARE HOST with www stripped,
// each value { folder, enabled } — OFF by default; choosing a folder turns
// the rule on, the toggle turns it off without losing the folder. Legacy
// entries (scheme-origin keys, plain path values) are read transparently.
function siteFolderList() {
  const map = (settings.siteDownloadFolders && typeof settings.siteDownloadFolders === 'object')
    ? settings.siteDownloadFolders : {};
  return Object.keys(map).sort().map((k) => {
    const rule = dlSiteRuleValue(map[k]);
    let exists = false;
    try { exists = !!rule && !!rule.folder && fs.existsSync(rule.folder); } catch (err) { exists = false; }
    return {
      origin: dlSiteKey(k),
      folder: rule ? rule.folder : '',
      enabled: rule ? rule.enabled !== false : false,
      exists
    };
  }).filter((r) => r.origin && r.folder);
}
ipcMain.handle('downloads:getSiteFolders', () => ({
  folders: siteFolderList(),
  defaultFolder: settings.downloadFolder || app.getPath('downloads')
}));
ipcMain.handle('downloads:setSiteFolder', async (e, payload) => {
  const host = payload ? dlSiteKey(payload.origin) : '';
  if (!host) return { ok: false, error: 'Type a host like demo.sth.com — paths and other domains never match.' };
  let res;
  try {
    res = await dialog.showOpenDialog({
      title: 'Choose the folder for ' + host,
      defaultPath: settings.downloadFolder || app.getPath('downloads'),
      properties: ['openDirectory', 'createDirectory']
    });
  } catch (err) { return { ok: false, error: 'The folder picker could not be opened.' }; }
  if (!res || res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) return { ok: false };
  if (!settings.siteDownloadFolders || typeof settings.siteDownloadFolders !== 'object') {
    settings.siteDownloadFolders = {};
  }
  // One rule per host: an old-shaped entry under the same host (either key
  // spelling) is replaced by the new { folder, enabled: true } shape —
  // choosing a folder IS turning the rule on.
  for (const k of Object.keys(settings.siteDownloadFolders)) {
    if (dlSiteKey(k) === host) delete settings.siteDownloadFolders[k];
  }
  settings.siteDownloadFolders[host] = { folder: res.filePaths[0], enabled: true };
  saveSettings();
  return { ok: true, origin: host, folder: res.filePaths[0], enabled: true };
});
// The per-site toggle: OFF pauses the rule without deleting the chosen
// folder, ON brings it straight back. Unknown host → not-ok.
ipcMain.handle('downloads:setSiteFolderEnabled', (_e, payload) => {
  const host = payload ? dlSiteKey(payload.origin) : '';
  if (!host) return { ok: false };
  if (!settings.siteDownloadFolders || typeof settings.siteDownloadFolders !== 'object') return { ok: false };
  const map = settings.siteDownloadFolders;
  for (const k of Object.keys(map)) {
    if (dlSiteKey(k) === host) {
      const rule = dlSiteRuleValue(map[k]);
      if (!rule) return { ok: false };
      delete map[k];
      map[host] = { folder: rule.folder, enabled: payload.enabled !== false };
      saveSettings();
      return { ok: true, origin: host, enabled: payload.enabled !== false };
    }
  }
  return { ok: false };
});
ipcMain.handle('downloads:removeSiteFolder', (_e, payload) => {
  const host = payload ? dlSiteKey(payload.origin) : '';
  if (!host) return { ok: false };
  if (settings.siteDownloadFolders && typeof settings.siteDownloadFolders === 'object') {
    let removed = false;
    for (const k of Object.keys(settings.siteDownloadFolders)) {
      if (dlSiteKey(k) === host) { delete settings.siteDownloadFolders[k]; removed = true; }
    }
    if (removed) saveSettings();
  }
  return { ok: true };
});

// ---------------- notes (daybreak://notes, the Apps hub's writing app) ----------------

// A local document store for the Notes app: every document is
// { id, title, content, md, createdAt, updatedAt }, with content carrying
// the editor's own HTML (rich text; rendered formulas ride along as inert,
// non-editable spans) and md the raw GitHub-Markdown source a document
// edited in the GitHub Markdown mode carries alongside it — the two fields
// are independent, and a document may hold either or both. Documents
// persist in notes.json behind the standard
// debounced write, and every mutation broadcasts the 'notes' store kind so
// the document list in any open Notes page re-renders itself in place.
let notesDocs = loadJSON('notes.json', []);
if (!Array.isArray(notesDocs)) notesDocs = [];

function notesMeta(doc) {
  return { id: doc.id, title: doc.title, createdAt: doc.createdAt, updatedAt: doc.updatedAt };
}
function noteById(id) {
  return notesDocs.find((d) => d.id === id) || null;
}

ipcMain.handle('notes:list', () => notesDocs.map(notesMeta).sort((a, b) => b.updatedAt - a.updatedAt));
// The Notes app's "Paste as plain text": the main process is the trusted
// clipboard reader here — no permission dance, and web pages can never call
// it (only internalAPI bridges reach this handler). Every read is wrapped:
// on some Linux setups the native clipboard reader THROWS mid-read (the
// Electron "processing clipboardBuffer is failed" crash) — a failure must
// answer as an empty flavor, never as a rejected promise, so the page's
// paste pipeline can carry on with whatever flavor did read back.
ipcMain.handle('clip:read', () => {
  try { return clipboard.readText() || ''; } catch (err) { return ''; }
});
// The Notes app's right-click "Paste": the same trusted reader, returning
// BOTH clipboard flavors so the page can run its normal paste pipeline
// (rich HTML sanitized, markdown detected, plain text escaped) without
// relying on the renderer's own paste command — which silently fails when
// the document lost focus to the context menu that opened it.
ipcMain.handle('clip:readAll', () => {
  let text = '';
  let html = '';
  try { text = clipboard.readText() || ''; } catch (err) { text = ''; }
  try { html = clipboard.readHTML() || ''; } catch (err) { html = ''; }
  return { text, html };
});
ipcMain.handle('notes:get', (_e, id) => {
  const doc = noteById(String(id || ''));
  // md: the raw GitHub-Markdown source a document edited in the GitHub
  // Markdown mode carries alongside its rich-text HTML. Returned only on
  // get (the list stays metadata-only) so opening a document costs one
  // string, not every document's source.
  return doc ? { id: doc.id, title: doc.title, content: doc.content, md: doc.md || '', createdAt: doc.createdAt, updatedAt: doc.updatedAt } : null;
});
ipcMain.handle('notes:save', (_e, payload) => {
  const p = payload && typeof payload === 'object' ? payload : {};
  const id = p.id ? String(p.id) : randomUUID();
  const now = Date.now();
  let doc = noteById(id);
  if (!doc) {
    doc = { id, title: '', content: '', createdAt: now, updatedAt: now };
    notesDocs.push(doc);
  }
  if (typeof p.title === 'string') doc.title = p.title.slice(0, 300);
  if (typeof p.content === 'string') doc.content = p.content.slice(0, 2 * 1024 * 1024); // a 2 MB ceiling per document
  if (typeof p.md === 'string') doc.md = p.md.slice(0, 2 * 1024 * 1024);
  doc.updatedAt = now;
  saveJSONDebounced('notes.json', () => notesDocs);
  broadcastStore('notes');
  return { id: doc.id, updatedAt: doc.updatedAt };
});
ipcMain.handle('notes:delete', (_e, id) => {
  const i = notesDocs.findIndex((d) => d.id === String(id || ''));
  if (i === -1) return { ok: false };
  notesDocs.splice(i, 1);
  saveJSONDebounced('notes.json', () => notesDocs);
  broadcastStore('notes');
  return { ok: true };
});

// ---------------- calendar (daybreak://calendar, the Apps hub's planner) ----------------

// A local event store: calendars (color + name) and events
// { id, calId, title, allDay, start, end, location, notes, createdAt,
// updatedAt }. start/end are epoch milliseconds (UTC instants); an all-day
// event carries local-midnight stamps the page renders date-only. Persists
// in calendar.json behind the standard debounced write; every mutation
// broadcasts the 'calendar' store kind so any open Calendar page re-renders
// itself in place.
const CALENDAR_COLORS = ['#6d4aff', '#1a73e8', '#188038', '#d93025', '#f9ab00', '#ea4aaa'];
function defaultCalendarStore() {
  return {
    calendars: [
      { id: 'personal', name: 'Personal', color: CALENDAR_COLORS[0] },
      { id: 'work', name: 'Work', color: CALENDAR_COLORS[1] },
      { id: 'family', name: 'Family', color: CALENDAR_COLORS[2] }
    ],
    events: []
  };
}
let calendarStore = loadJSON('calendar.json', null);
if (!calendarStore || !Array.isArray(calendarStore.calendars) || !Array.isArray(calendarStore.events)) {
  calendarStore = defaultCalendarStore();
  saveJSONDebounced('calendar.json', () => calendarStore);
}
// Events the user actually deleted are dropped for real, but anything a
// malformed write could smuggle in (no title ever, garbage stamps) is
// sanitized on the way in, so the store stays renderable forever.
function validEvent(e) {
  return e
    && typeof e.id === 'string' && e.id
    && typeof e.title === 'string'
    && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end >= e.start;
}
function sanitizeEventIn(e) {
  const now = Date.now();
  const out = {
    id: String(e.id).slice(0, 64),
    calId: typeof e.calId === 'string' && calendarStore.calendars.some((c) => c.id === e.calId)
      ? e.calId
      : (calendarStore.calendars[0] ? calendarStore.calendars[0].id : 'personal'),
    title: String(e.title || '').slice(0, 300),
    allDay: e.allDay === true,
    start: Math.round(Number(e.start)),
    end: Math.round(Number(e.end)),
    location: String(e.location || '').slice(0, 300),
    notes: String(e.notes || '').slice(0, 8000),
    createdAt: Number.isFinite(e.createdAt) ? e.createdAt : now,
    updatedAt: now
  };
  if (out.end < out.start) out.end = out.start;
  return out;
}

ipcMain.handle('calendar:list', () => ({ calendars: calendarStore.calendars, events: calendarStore.events.filter(validEvent) }));
ipcMain.handle('calendar:saveEvent', (_e, payload) => {
  const p = payload && typeof payload === 'object' ? payload : {};
  const id = p.id ? String(p.id) : randomUUID();
  const existing = calendarStore.events.find((ev) => ev.id === id);
  const merged = sanitizeEventIn(Object.assign(existing ? { createdAt: existing.createdAt } : {}, p, { id }));
  const i = calendarStore.events.findIndex((ev) => ev.id === id);
  if (i === -1) calendarStore.events.push(merged);
  else calendarStore.events[i] = merged;
  saveJSONDebounced('calendar.json', () => calendarStore);
  broadcastStore('calendar');
  return { id: merged.id, updatedAt: merged.updatedAt };
});
ipcMain.handle('calendar:deleteEvent', (_e, id) => {
  const before = calendarStore.events.length;
  calendarStore.events = calendarStore.events.filter((ev) => ev.id !== String(id || ''));
  if (calendarStore.events.length !== before) {
    saveJSONDebounced('calendar.json', () => calendarStore);
    broadcastStore('calendar');
  }
  return { ok: calendarStore.events.length !== before };
});
ipcMain.handle('calendar:saveCalendars', (_e, list) => {
  // Only the visible set (names/colors) is user-editable today; ids stay
  // stable so events never orphan. Unknown shapes are ignored wholesale.
  if (!Array.isArray(list)) return { ok: false };
  const kept = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const base = calendarStore.calendars.find((c) => c.id === raw.id) ||
      { id: randomUUID(), name: 'Calendar', color: CALENDAR_COLORS[kept.length % CALENDAR_COLORS.length] };
    kept.push({
      id: base.id,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : base.name,
      color: typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : base.color
    });
  }
  if (kept.length) {
    // Events pointing at a removed calendar fold into the first surviving
    // one — nothing is lost.
    const foldId = kept[0].id;
    calendarStore.events.forEach((ev) => { if (!kept.some((c) => c.id === ev.calId)) ev.calId = foldId; });
    calendarStore.calendars = kept;
    saveJSONDebounced('calendar.json', () => calendarStore);
    broadcastStore('calendar');
  }
  return { ok: kept.length > 0, calendars: calendarStore.calendars };
});

// ---------------- weather (New Tab widget) ----------------
//
// The widget's network lives here, not in the page: net.fetch from the main
// process has no CORS surprises, one cache serves every open New Tab, and a
// failed request degrades to a clean "unavailable" instead of a dead widget.
// Sources are key-less and free:
//   - forecast + hourly + daily: api.open-meteo.com (national weather
//     service models, `timezone=auto` so times come back local);
//   - place search: geocoding-api.open-meteo.com;
//   - automatic first location: ipwho.is (IP geolocation — city precision,
//     no permission prompt), with ipapi.co as the fallback.
// Every answer is cached in memory for its TTL: a burst of new tabs opening
// at once costs ONE upstream request, not one per tab.
const weatherCache = new Map(); // url → { at, data }
function weatherCacheGet(url, ttlMs) {
  const hit = weatherCache.get(url);
  if (!hit || Date.now() - hit.at > ttlMs) return null;
  return hit.data;
}
function weatherCachePut(url, data) {
  weatherCache.set(url, { at: Date.now(), data });
  // Keep the cache from growing without bound in a very long session.
  if (weatherCache.size > 64) {
    const oldest = [...weatherCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) weatherCache.delete(oldest[0]);
  }
}
async function fetchJsonCached(url, ttlMs, timeoutMs) {
  const hit = weatherCacheGet(url, ttlMs);
  if (hit) return hit;
  // In-flight dedupe: the New Tab widget and the Weather/Currency app ask
  // for the same URL on their own boot — two callers arriving before the
  // first response lands used to fire two network requests. Sharing the
  // one pending promise halves the sockets and the parse work for free;
  // a failed attempt clears the slot so the next caller retries.
  if (inFlightFetches.has(url)) return inFlightFetches.get(url);
  const p = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 8000);
    try {
      const res = await net.fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      weatherCachePut(url, data);
      return data;
    } finally {
      clearTimeout(timer);
      inFlightFetches.delete(url);
    }
  })();
  inFlightFetches.set(url, p);
  return p;
}
const inFlightFetches = new Map();
ipcMain.handle('weather:current', (_e, lat, lon, unit) => {
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || la < -90 || la > 90 || !Number.isFinite(lo) || lo < -180 || lo > 180) {
    return { ok: false, reason: 'coords' };
  }
  const u = unit === 'f' ? 'fahrenheit' : 'celsius';
  const wind = unit === 'f' ? 'mph' : 'kmh';
  // Serves the New Tab widget AND the Weather app off one cache entry. The
  // widget reads the current conditions, five hours and three days; the app
  // additionally reads the bearing, pressure, precipitation, cloud cover,
  // the 24-hour precipitation probabilities, the sunrise/sunset pair, the
  // UV peak and seven days — extra fields cost nothing for the widget, which
  // simply never touches them.
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + la.toFixed(4) + '&longitude=' + lo.toFixed(4) +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover,surface_pressure' +
    '&hourly=temperature_2m,weather_code,precipitation_probability' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset' +
    '&timezone=auto&forecast_days=7&temperature_unit=' + u + '&wind_speed_unit=' + wind;
  return fetchJsonCached(url, 10 * 60 * 1000, 8000)
    .then((data) => ({ ok: true, data }))
    .catch(() => ({ ok: false }));
});
ipcMain.handle('weather:geocode', (_e, query) => {
  const q = String(query == null ? '' : query).trim().slice(0, 80);
  if (!q) return { ok: false };
  const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=8&language=en&format=json';
  return fetchJsonCached(url, 60 * 60 * 1000, 8000)
    .then((data) => ({ ok: true, results: Array.isArray(data.results) ? data.results : [] }))
    .catch(() => ({ ok: false }));
});
ipcMain.handle('weather:locate', () => {
  // IP geolocation, city precision. The six-hour cache also keeps a string
  // of new tabs from hammering the provider.
  const shape = (d) => {
    if (!d || typeof d.latitude !== 'number' || typeof d.longitude !== 'number') return null;
    // "Hong Kong, Hong Kong, Hong Kong" reads like a stutter — a name part
    // that repeats a later part drops out of the display name.
    const parts = [d.city, d.region, d.country].filter(Boolean);
    const name = parts.filter((v, i) => parts.indexOf(v) === i).join(', ');
    return { lat: d.latitude, lon: d.longitude, name: name || 'My location' };
  };
  return fetchJsonCached('https://ipwho.is/', 6 * 60 * 60 * 1000, 8000)
    .then((d) => { const s = shape(d); if (!s) throw new Error('bad shape'); return { ok: true, place: s }; })
    .catch(() => fetchJsonCached('https://ipapi.co/json/', 6 * 60 * 60 * 1000, 8000)
      .then((d) => {
        const s = shape(d) || (d && typeof d.latitude === 'number' ? { lat: d.latitude, lon: d.longitude, name: [d.city, d.region, d.country_name].filter(Boolean).join(', ') || 'My location' } : null);
        if (!s) throw new Error('bad shape');
        return { ok: true, place: s };
      })
      .catch(() => ({ ok: false })));
});

// ---------------- currency (daybreak://currency, 1.6.0) ----------------
//
// The Currency app and the New Tab's Currency widget both read one rates
// table from HERE. The network runs in the main process (the same shape as
// the weather handlers), through the shared cached fetch:
//   • open.er-api.com is the primary source — 160+ currencies, no key, no
//     quota; frankfurter.app (the ECB feed, ~30 currencies) is the fallback.
//   • One upstream request per 30 minutes no matter how many app tabs,
//     widgets and re-renders ask — the fetchJsonCached memory cache owns
//     the TTL, so the page never needs its own polling logic.
//   • The last successful table is also persisted to currency.json, so an
//     offline start still shows real numbers stamped with their date and
//     marked stale; with no cache at all the answer is ok:false and the
//     page renders an honest offline state.
// All rates are USD-based (the wire format of both sources); the page
// derives any pair from the table — no per-pair requests, ever.
const CURRENCY_RATES_TTL = 30 * 60 * 1000;
let currencyStore = loadJSON('currency.json', null);
if (!currencyStore || typeof currencyStore !== 'object' || !currencyStore.rates || typeof currencyStore.rates !== 'object') currencyStore = null;
ipcMain.handle('currency:rates', async (_e, force) => {
  // force=true (the app's Refresh button) skips the 30-minute memory cache
  // with a one-off cache-buster param — the wire format is unchanged.
  const bust = force === true ? ('?_b=' + Date.now()) : '';
  try {
    const d = await fetchJsonCached('https://open.er-api.com/v6/latest/USD' + bust, CURRENCY_RATES_TTL, 9000);
    if (d && d.result === 'success' && d.rates && typeof d.rates === 'object') {
      currencyStore = { base: 'USD', rates: d.rates, at: Date.now(), source: 'open.er-api.com' };
      saveJSONDebounced('currency.json', () => currencyStore);
      return { ok: true, base: 'USD', rates: currencyStore.rates, at: currencyStore.at, source: currencyStore.source, stale: false };
    }
  } catch (e) { /* fall through to the fallback source */ }
  try {
    const d = await fetchJsonCached('https://api.frankfurter.app/latest?from=USD' + (bust ? bust.replace('?', '&') : ''), CURRENCY_RATES_TTL, 9000);
    if (d && d.rates && typeof d.rates === 'object') {
      currencyStore = { base: 'USD', rates: Object.assign({ USD: 1 }, d.rates), at: Date.now(), source: 'frankfurter.app' };
      saveJSONDebounced('currency.json', () => currencyStore);
      return { ok: true, base: 'USD', rates: currencyStore.rates, at: currencyStore.at, source: currencyStore.source, stale: false };
    }
  } catch (e) { /* fall through to the offline cache */ }
  if (currencyStore) {
    return { ok: true, base: 'USD', rates: currencyStore.rates, at: currencyStore.at, source: currencyStore.source, stale: true };
  }
  return { ok: false, reason: 'offline' };
});

// ---------------- translate (daybreak://translate, 1.6.0) ----------------
//
// The Translate app's engine lives in the main process, shaped like the
// currency section above: the page never touches the network itself, it
// asks one IPC and gets one answer. Providers + three tiers:
//
//   The app speaks to TRANSLATION PROVIDERS, not to one hardcoded service.
//   Four are built in — Google's free endpoint, MyMemory, LibreTranslate
//   and DeepL (the last two bring their own settings: endpoint / API key) —
//   and the Settings card lets the user add more of their own: any
//   translate-shaped REST endpoint configured with a URL template, an
//   optional key and the JSON path of the answer. The preference
//   prefs.provider decides who is asked:
//
//   • 'auto' (the default) — the built-in chain, tried in order:
//       1. Google's free "translate_a/single" endpoint (client=gtx, the
//          same one mainstream browsers' word context-menus use): no key,
//          no quota, 100+ languages, and the only one of the two that
//          accepts sl=auto and names the detected language back.
//       2. MyMemory (api.mymemory.translated.net): no key either, but it
//          needs an EXPLICIT source pair and caps a request at 500
//          characters, so it only takes over for shorter texts. When the
//          caller asked for auto-detect a tiny script/word heuristic
//          (below) names the source first — it only has to be right often
//          enough to beat having no fallback at all.
//   • any explicit provider (built-in or the user's own) — that provider
//     ALONE is asked. No silent rerouting: whoever picks LibreTranslate
//     (or a self-hosted endpoint) does not want their text quietly sent to
//     Google when their pick fails.
//   • Offline — the history cache, always the last tier for every path.
//     Every successful translation is remembered in translate.json; when
//     the provider side fails (no internet, dead endpoint), an exact match
//     for the same text + target language answers from there, stamped
//     stale:true. That is the honest way the app "works offline": anything
//     you translated before still translates, while a never-seen text
//     reports ok:false instead of pretending.
//
// Preferences (the app's Settings card) ride in the same file:
//   prefs.to          the automatic target language ("translate into"),
//                     applied to every new translation and to the
//                     right-click flow
//   prefs.from        the remembered source pick ('auto' by default)
//   prefs.autoTranslate  translate as you type (page-side debounce)
//   prefs.saveHistory keep recordings for the offline tier + History card
//   prefs.provider    who translates: 'auto' (the built-in chain) or one
//                     explicit provider id (built-in or custom:<id>)
//   prefs.providers   the user's own provider definitions (validated on
//                     every write, never trusted raw)
//   prefs.libreUrl / prefs.libreKey   LibreTranslate's endpoint + key
//   prefs.deeplKey / prefs.deeplTier  DeepL's key + free/pro endpoint
//
// Identical in-flight requests share one promise (the debounce + the
// Translate button can fire within milliseconds of each other), and the
// store writes are debounced like every other funnel in this file.
const TRANSLATE_TEXT_MAX = 5000;   // hard cap, validated in the page too
const TRANSLATE_HISTORY_MAX = 300; // remembered translations, oldest evicted
const LANG_CODE_RE = /^([a-z]{2,3})(?:[-_]([a-z0-9]{2,4}))?$/i;

let translateStore = loadJSON('translate.json', null);
if (!translateStore || typeof translateStore !== 'object') translateStore = { prefs: {}, history: [] };
if (!translateStore.prefs || typeof translateStore.prefs !== 'object') translateStore.prefs = {};
if (!Array.isArray(translateStore.history)) translateStore.history = [];

function normalizeLangCode(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = LANG_CODE_RE.exec(s);
  if (!m) return null;
  return m[2] ? (m[1].toLowerCase() + '-' + m[2].toUpperCase()) : m[1].toLowerCase();
}

function normalizeTranslateKey(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Script + common-word guess for the MyMemory fallback's auto path. Only
// ever used when Google (which detects properly) is unreachable — being
// roughly right is strictly better than defaulting everything to English.
function guessSourceLanguage(text) {
  const s = String(text || '').slice(0, 400);
  if (/[\u0400-\u04FF]/.test(s)) return 'ru';
  if (/[\u0600-\u06FF]/.test(s)) return 'ar';
  if (/[\u0590-\u05FF]/.test(s)) return 'he';
  if (/[\u0370-\u03FF]/.test(s)) return 'el';
  if (/[\u0E00-\u0E7F]/.test(s)) return 'th';
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  if (/[\uAC00-\uD7AF]/.test(s)) return 'ko';
  if (/[\u3040-\u30FF]/.test(s)) return 'ja';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh-CN';
  const words = ' ' + s.toLowerCase().replace(/[^a-zà-ÿ\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const score = (list) => list.reduce((n, w) => n + (words.includes(' ' + w + ' ') ? 1 : 0), 0);
  const table = [
    ['es', ['el', 'la', 'los', 'que', 'una', 'para', 'como', 'pero', 'más', 'este', 'porque', 'muy']],
    ['fr', ['le', 'la', 'les', 'des', 'une', 'que', 'pour', 'dans', 'avec', 'pas', 'vous', 'est']],
    ['de', ['der', 'die', 'das', 'und', 'nicht', 'ist', 'ein', 'eine', 'mit', 'auch', 'sich', 'auf']],
    ['it', ['il', 'che', 'non', 'per', 'una', 'sono', 'come', 'anche', 'più', 'questo', 'con', 'del']],
    ['pt', ['que', 'não', 'uma', 'para', 'com', 'como', 'mas', 'mais', 'isso', 'você', 'muito', 'está']],
    ['nl', ['de', 'het', 'een', 'van', 'niet', 'dat', 'een', 'ook', 'maar', 'voor', 'met', 'zijn']],
    ['en', ['the', 'and', 'that', 'have', 'for', 'not', 'with', 'you', 'this', 'but', 'his', 'from']]
  ];
  let best = 'en', bestN = -1;
  for (const [code, list] of table) {
    const n = score(list);
    if (n > bestN) { bestN = n; best = code; }
  }
  return best;
}

// ---- providers ------------------------------------------------------------
// The four built-ins below + the user's own definitions. A provider's
// answer is always the same shape: { result, detected } — detected is best
// effort (null when the provider does not name a source language).
const TRANSLATE_PROVIDER_IDS = ['auto', 'google', 'mymemory', 'libretranslate', 'deepl'];
const TRANSLATE_PROVIDER_NAMES = {
  auto: 'Auto (Google, then MyMemory)',
  google: 'Google',
  mymemory: 'MyMemory',
  libretranslate: 'LibreTranslate',
  deepl: 'DeepL'
};
const TRANSLATE_CUSTOM_MAX = 8; // a sane ceiling on the user's own providers

// The provider name for an engine answer, resolved against the custom
// list at answer time — the page renders whatever this returns as-is.
function translateProviderName(id) {
  if (TRANSLATE_PROVIDER_NAMES[id]) return TRANSLATE_PROVIDER_NAMES[id];
  const custom = String(id || '');
  if (custom.startsWith('custom:')) {
    const def = (translateStore.prefs.providers || []).find((p) => p && p.id === custom);
    if (def && def.name) return def.name;
    return 'Custom provider';
  }
  return 'Unknown provider';
}

// Validation + normalization of one user-defined provider. Returns a clean
// definition or null — the URL template, the JSON path and the key field
// all come from a settings form, so nothing here is trusted until it
// parses. The URL template carries {text} {from} {to} placeholders
// (URL-encoded at call time) and must be an http(s) endpoint.
function sanitizeCustomProvider(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 40);
  const url = String(raw.url || '').trim().slice(0, 2000);
  if (!name || !url) return null;
  if (!/^https?:\/\//i.test(url)) return null;
  if (!/\{text\}/.test(url)) return null; // the text must reach the endpoint somehow
  const method = String(raw.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
  const body = method === 'POST' ? String(raw.body || '').trim().slice(0, 4000) : '';
  if (method === 'POST' && !body) return null; // a POST with no body template is a misconfiguration
  const jsonPath = String(raw.jsonPath || '').trim().slice(0, 200);
  const apiKey = String(raw.apiKey || '').trim().slice(0, 500);
  const keyIn = ['none', 'header', 'query'].includes(raw.keyIn) ? raw.keyIn : (apiKey ? 'header' : 'none');
  const keyHeader = String(raw.keyHeader || 'X-API-Key').trim().slice(0, 100) || 'X-API-Key';
  const keyParam = String(raw.keyParam || 'key').trim().slice(0, 100) || 'key';
  return {
    id: /^custom:[a-z0-9]{6,16}$/.test(String(raw.id || '')) ? raw.id
      : 'custom:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name, url, method, body: body || '',
    jsonPath: jsonPath || '',
    apiKey: apiKey || '', keyIn, keyHeader, keyParam
  };
}

// Follows a JSON path like "data.translations[0].text" into an object.
// Returns undefined when the path does not resolve — the caller treats
// that as a failed answer, never as an empty translation.
function pickJsonPath(obj, path) {
  const parts = String(path || '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

async function translateViaLibreTranslate(text, from, to) {
  const base = String(translateStore.prefs.libreUrl || '').trim() || 'https://libretranslate.com/translate';
  if (!/^https?:\/\//i.test(base)) throw new Error('bad endpoint');
  const key = String(translateStore.prefs.libreKey || '').trim();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await net.fetch(base, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign(
        { q: text, source: from || 'auto', target: to, format: 'text' },
        key ? { api_key: key } : {}
      ))
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const result = d && typeof d.translatedText === 'string' ? d.translatedText : '';
    if (!result) throw new Error('empty');
    const detRaw = d && d.detectedLanguage && (d.detectedLanguage.language || d.detectedLanguage.confidence);
    return { result, detected: normalizeLangCode(detRaw) || from };
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaDeepl(text, from, to) {
  const key = String(translateStore.prefs.deeplKey || '').trim();
  if (!key) throw new Error('no key');
  // DeepL free keys end in ":fx" and live on api-free; pro keys on api.
  const host = translateStore.prefs.deeplTier === 'pro' || !key.endsWith(':fx')
    ? 'api.deepl.com' : 'api-free.deepl.com';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await net.fetch('https://' + host + '/v2/translate', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Authorization': 'DeepL-Auth-Key ' + key,
        'content-type': 'application/json'
      },
      body: JSON.stringify(Object.assign(
        { text: [text], target_lang: String(to).split('-')[0].toUpperCase() },
        (from && from !== 'auto') ? { source_lang: String(from).split('-')[0].toUpperCase() } : {}
      ))
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const t = d && Array.isArray(d.translations) && d.translations[0];
    const result = t && typeof t.text === 'string' ? t.text : '';
    if (!result) throw new Error('empty');
    return { result, detected: normalizeLangCode(t.detected_source_language) || from };
  } finally {
    clearTimeout(timer);
  }
}

// The user's own provider: template out the URL (and body), attach the key
// where the definition asked for it, then read the answer either through
// the configured JSON path or as plain text. Everything is filled through
// encodeURIComponent, so arbitrary text cannot break out of a parameter.
async function translateViaCustom(def, text, from, to) {
  const vars = { text: encodeURIComponent(text), from: encodeURIComponent(from || 'auto'), to: encodeURIComponent(to) };
  let url = def.url.replace(/\{text\}/g, vars.text).replace(/\{from\}/g, vars.from).replace(/\{to\}/g, vars.to);
  if (def.apiKey && def.keyIn === 'query') {
    url += (url.includes('?') ? '&' : '?') + encodeURIComponent(def.keyParam) + '=' + encodeURIComponent(def.apiKey);
  }
  const opts = { method: def.method, signal: undefined };
  const ctrl = new AbortController();
  opts.signal = ctrl.signal;
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    if (def.method === 'POST') {
      const body = def.body
        .replace(/\{text\}/g, text)          // JSON bodies get the RAW text (they quote it themselves)
        .replace(/\{from\}/g, from || 'auto')
        .replace(/\{to\}/g, to);
      opts.headers = { 'content-type': 'application/json' };
      if (def.apiKey && def.keyIn === 'header') opts.headers[def.keyHeader] = def.apiKey;
      opts.body = body;
    } else if (def.apiKey && def.keyIn === 'header') {
      opts.headers = { [def.keyHeader]: def.apiKey };
    }
    const res = await net.fetch(url, opts);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const raw = await res.text();
    let result;
    if (def.jsonPath) {
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) { throw new Error('not JSON'); }
      const picked = pickJsonPath(parsed, def.jsonPath);
      if (typeof picked !== 'string' || !picked) throw new Error('empty at path');
      result = picked;
    } else {
      // No path configured: accept a JSON body only if it carries the text
      // under one of the common shapes, else take the plain response.
      try {
        const parsed = JSON.parse(raw);
        const common = ['translatedText', 'translation', 'result', 'text', 'data.translation', 'data.translatedText', 'translations[0].text', 'translations[0].translatedText'];
        for (const p of common) {
          const picked = pickJsonPath(parsed, p);
          if (typeof picked === 'string' && picked) { result = picked; break; }
        }
      } catch (e) { /* plain text body */ }
      if (!result) result = raw;
    }
    result = String(result).trim();
    if (!result) throw new Error('empty');
    return { result, detected: null };
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaGoogle(text, from, to) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' +
    encodeURIComponent(from || 'auto') + '&tl=' + encodeURIComponent(to) + '&dt=t&q=' + encodeURIComponent(text);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await net.fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    if (!Array.isArray(d) || !Array.isArray(d[0])) throw new Error('bad shape');
    const result = d[0].map((seg) => (seg && typeof seg[0] === 'string') ? seg[0] : '').join('');
    if (!result) throw new Error('empty');
    const detected = (typeof d[2] === 'string' && d[2]) ? normalizeLangCode(d[2]) : null;
    return { result, detected: detected || from };
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaMyMemory(text, from, to) {
  // Anonymous cap: 500 characters per request, explicit source required.
  if (text.length > 500) throw new Error('too long for fallback');
  const src = (from && from !== 'auto') ? from : guessSourceLanguage(text);
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) +
    '&langpair=' + encodeURIComponent(src) + '|' + encodeURIComponent(to);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await net.fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const result = d && d.responseData && typeof d.responseData.translatedText === 'string' ? d.responseData.translatedText : '';
    if (!result || /MYMEMORY WARNING/i.test(result)) throw new Error('bad answer');
    return { result, detected: src };
  } finally {
    clearTimeout(timer);
  }
}

function rememberTranslation(text, result, from, detected, to) {
  if (translateStore.prefs.saveHistory === false) return;
  const key = normalizeTranslateKey(text) + ' > ' + to;
  const now = Date.now();
  // One entry per text+target: a re-translation refreshes its timestamp and
  // result instead of duplicating the row, so the History card and the
  // offline cache stay one and the same body of knowledge.
  translateStore.history = translateStore.history.filter((it) => it.key !== key);
  translateStore.history.unshift({
    id: 't' + now.toString(36) + Math.random().toString(36).slice(2, 7),
    key,
    at: now,
    text: String(text).slice(0, TRANSLATE_TEXT_MAX),
    result: String(result).slice(0, TRANSLATE_TEXT_MAX),
    from: from || 'auto',
    detected: detected || '',
    to
  });
  if (translateStore.history.length > TRANSLATE_HISTORY_MAX) {
    translateStore.history.length = TRANSLATE_HISTORY_MAX;
  }
  saveJSONDebounced('translate.json', () => translateStore);
  broadcastStore('translate');
}

const inFlightTranslates = new Map();

// The one engine every caller shares — the app's IPC, the New Tab widget,
// the right-click popup. Provider preference decides who is asked online;
// the history cache is always the final offline tier.
async function runTranslate(text, from, to) {
  const pref = String(translateStore.prefs.provider || 'auto');
  const customs = Array.isArray(translateStore.prefs.providers) ? translateStore.prefs.providers : [];

  const viaProvider = async (id) => {
    if (id === 'google') {
      const r = await translateViaGoogle(text, from, to);
      return { ...r, provider: 'google' };
    }
    if (id === 'mymemory') {
      const r = await translateViaMyMemory(text, from, to);
      return { ...r, provider: 'mymemory' };
    }
    if (id === 'libretranslate') {
      const r = await translateViaLibreTranslate(text, from, to);
      return { ...r, provider: 'libretranslate' };
    }
    if (id === 'deepl') {
      const r = await translateViaDeepl(text, from, to);
      return { ...r, provider: 'deepl' };
    }
    if (id && id.startsWith('custom:')) {
      const def = customs.find((p) => p && p.id === id);
      if (!def) throw new Error('provider gone');
      const r = await translateViaCustom(def, text, from, to);
      return { ...r, provider: id };
    }
    throw new Error('unknown provider');
  };

  // 'auto' (or anything unrecognizable) runs the built-in chain; an
  // explicit pick runs that provider ALONE — no silent rerouting.
  const chain = (pref === 'auto' || (!TRANSLATE_PROVIDER_IDS.includes(pref) && !pref.startsWith('custom:')))
    ? ['google', 'mymemory']
    : [pref];

  for (const id of chain) {
    try {
      const r = await viaProvider(id);
      rememberTranslation(text, r.result, from, r.detected, to);
      return {
        ok: true, text, result: r.result, from, detected: r.detected, to,
        provider: r.provider, providerName: translateProviderName(r.provider), stale: false
      };
    } catch (e) { /* next tier */ }
  }
  // Offline tier — an exact previous translation of the same text into the
  // same language answers from the persisted history.
  const key = normalizeTranslateKey(text) + ' > ' + to;
  const hit = translateStore.history.find((it) => it.key === key);
  if (hit) {
    return { ok: true, text, result: hit.result, from: hit.from, detected: hit.detected || hit.from, to, provider: 'history', providerName: 'History (offline)', stale: true };
  }
  return { ok: false, reason: 'offline', text, from, to };
}

ipcMain.handle('translate:text', async (_e, payload) => {
  const text = payload && typeof payload.text === 'string' ? payload.text.trim().slice(0, TRANSLATE_TEXT_MAX) : '';
  const to = normalizeLangCode(payload && payload.to);
  const fromRaw = payload && payload.from ? normalizeLangCode(payload.from) : null;
  if (!text || !to) return { ok: false, reason: 'bad-input' };
  const from = fromRaw || 'auto';

  // Merge identical in-flight requests: the page's debounce and its
  // Translate button (or a quick re-click) can ask for the same thing
  // within milliseconds — one network round, one answer for all callers.
  const flightKey = normalizeTranslateKey(text).slice(0, 500) + '|' + from + '|' + to;
  if (inFlightTranslates.has(flightKey)) return inFlightTranslates.get(flightKey);
  const job = runTranslate(text, from, to);
  inFlightTranslates.set(flightKey, job);
  try {
    const out = await job;
    return out;
  } finally {
    inFlightTranslates.delete(flightKey);
  }
});

// One read-shaped view of the prefs, shared by the read + set handlers.
function translatePrefsView() {
  const providers = (Array.isArray(translateStore.prefs.providers) ? translateStore.prefs.providers : [])
    .map((p) => ({
      id: p.id, name: p.name, url: p.url, method: p.method, body: p.body,
      jsonPath: p.jsonPath, keyIn: p.keyIn, keyHeader: p.keyHeader, keyParam: p.keyParam,
      hasKey: !!p.apiKey
    }));
  return {
    to: normalizeLangCode(translateStore.prefs.to) || 'en',
    from: normalizeLangCode(translateStore.prefs.from) || 'auto',
    autoTranslate: translateStore.prefs.autoTranslate !== false,
    saveHistory: translateStore.prefs.saveHistory !== false,
    provider: TRANSLATE_PROVIDER_IDS.includes(translateStore.prefs.provider) || String(translateStore.prefs.provider || '').startsWith('custom:')
      ? translateStore.prefs.provider : 'auto',
    providers,
    libreUrl: String(translateStore.prefs.libreUrl || ''),
    libreKey: String(translateStore.prefs.libreKey || ''),
    deeplKey: String(translateStore.prefs.deeplKey || ''),
    deeplTier: translateStore.prefs.deeplTier === 'pro' ? 'pro' : 'free'
  };
}

ipcMain.handle('translate:prefs', () => translatePrefsView());

ipcMain.handle('translate:prefs:set', (_e, patch) => {
  if (!patch || typeof patch !== 'object') return { ok: false };
  const next = {};
  if (patch.to !== undefined) {
    const code = normalizeLangCode(patch.to);
    if (!code) return { ok: false, reason: 'bad-lang' };
    next.to = code;
  }
  if (patch.from !== undefined) {
    if (patch.from === 'auto') next.from = 'auto';
    else {
      const code = normalizeLangCode(patch.from);
      if (!code) return { ok: false, reason: 'bad-lang' };
      next.from = code;
    }
  }
  if (patch.autoTranslate !== undefined) next.autoTranslate = !!patch.autoTranslate;
  if (patch.saveHistory !== undefined) next.saveHistory = !!patch.saveHistory;
  // The provider pick must be a known id — a built-in or one of the user's
  // own current definitions. Anything else snaps back to 'auto'.
  if (patch.provider !== undefined) {
    const id = String(patch.provider);
    if (TRANSLATE_PROVIDER_IDS.includes(id)) next.provider = id;
    else if (id.startsWith('custom:') && (translateStore.prefs.providers || []).some((p) => p && p.id === id)) next.provider = id;
    else return { ok: false, reason: 'bad-provider' };
  }
  if (patch.libreUrl !== undefined) {
    const u = String(patch.libreUrl || '').trim().slice(0, 2000);
    if (u && !/^https?:\/\//i.test(u)) return { ok: false, reason: 'bad-url' };
    next.libreUrl = u;
  }
  if (patch.libreKey !== undefined) next.libreKey = String(patch.libreKey || '').trim().slice(0, 500);
  if (patch.deeplKey !== undefined) next.deeplKey = String(patch.deeplKey || '').trim().slice(0, 500);
  if (patch.deeplTier !== undefined) next.deeplTier = patch.deeplTier === 'pro' ? 'pro' : 'free';
  // The user's provider list: every entry is re-sanitized; entries that
  // fail validation are dropped rather than stored half-broken. A removal
  // rides the same field — the page sends the list minus the removed row.
  if (patch.providers !== undefined) {
    if (!Array.isArray(patch.providers)) return { ok: false, reason: 'bad-providers' };
    // Every entry is re-sanitized; entries that fail validation are dropped
    // rather than stored half-broken. A removal rides the same field — the
    // page sends the list minus the removed row; surviving ids are kept so
    // an in-use pick does not silently dangle.
    next.providers = patch.providers.slice(0, TRANSLATE_CUSTOM_MAX).map(sanitizeCustomProvider).filter(Boolean);
  }
  Object.assign(translateStore.prefs, next);
  // A removed provider that was the active pick falls back to auto.
  const cur = String(translateStore.prefs.provider || 'auto');
  if (cur.startsWith('custom:') && !(translateStore.prefs.providers || []).some((p) => p && p.id === cur)) {
    translateStore.prefs.provider = 'auto';
  }
  saveJSONDebounced('translate.json', () => translateStore);
  return { ok: true, prefs: translatePrefsView() };
});

// Test a provider definition WITHOUT saving it: the settings form's
// "Test" button sends the raw form fields, the engine runs one real
// translation through them and reports the outcome + timing.
ipcMain.handle('translate:providers:test', async (_e, raw) => {
  const def = sanitizeCustomProvider(Object.assign({}, raw, {
    id: 'test:' + Date.now().toString(36)
  }));
  if (!def) return { ok: false, error: 'The provider definition is incomplete — a name, an http(s) URL with {text} and (for POST) a body template are required.' };
  const target = normalizeLangCode(translateStore.prefs.to) || 'en';
  const started = Date.now();
  try {
    const r = await translateViaCustom(def, 'Hello, how are you today?', 'auto', target);
    return { ok: true, ms: Date.now() - started, result: r.result, to: target };
  } catch (e) {
    return { ok: false, ms: Date.now() - started, error: 'The test request failed (' + String(e && e.message ? e.message : 'network error') + '). Check the URL, the JSON path and the key.' };
  }
});

ipcMain.handle('translate:history', () => translateStore.history);
ipcMain.handle('translate:history:remove', (_e, id) => {
  translateStore.history = translateStore.history.filter((it) => it.id !== String(id));
  saveJSONDebounced('translate.json', () => translateStore);
  return translateStore.history;
});
ipcMain.handle('translate:history:clear', () => {
  translateStore.history = [];
  saveJSON('translate.json', translateStore);
  return translateStore.history;
});

// ---------------- clipboard history ----------------

// The Apps hub's Clipboard history tool. The system clipboard is global —
// anything copied anywhere on the computer lands in it — so the watcher
// below polls the SYSTEM clipboard directly, twice a second, and records
// every NEW text: the user can then reach copies that are up to a thousand
// steps back, which the one-slot clipboard alone makes painfully hard.
// Entries persist in clipboard.json, the page at daybreak://clipboard lists
// them newest first and puts any entry back on the clipboard with one
// click.
//
// The poll lives in the main process and runs for as long as Daybreak is
// running — it does not care whether a window is focused or even open, and
// it does not rely on in-app copy events at all: copies made in other
// applications, while every Daybreak window is in the background, or in
// quick succession all land in the store. The old 1.2 s cadence could
// genuinely lose entries (two copies inside one interval collapsed into
// the last one), which is why the poll now samples five times as fast.
//
// Two deliberate exclusions keep the store from recording things the user
// would not expect it to keep:
//   - copies the app itself makes on the user's behalf that are already
//     accounted for (re-copying a history entry, and every password the
//     Passwords page copies) set a short suppression window instead of
//     re-entering the store;
//   - consecutive duplicates collapse (copying the same thing twice in a
//     row is one entry, not two).
// Copies made on WEB pages (context menu, Ctrl+C) are the point of the
// feature and are always recorded.
const CLIPBOARD_MAX = 1000;           // entries kept, on disk and in memory
const CLIPBOARD_TEXT_MAX = 100000;    // characters recorded per entry
const CLIPBOARD_POLL_MS = 500;        // fast cadence while copies are arriving
const CLIPBOARD_ACTIVE_MS = 12000;    // a change keeps the fast cadence alive this long
const CLIPBOARD_IDLE_MS = 1600;       // relaxed cadence once the clipboard has gone quiet
const CLIPBOARD_DEEP_IDLE_MS = 4000;  // near-sleep cadence after a long quiet stretch
const CLIPBOARD_DEEP_IDLE_AFTER_MS = 5 * 60 * 1000; // quiet this long before the deep cadence
const CLIPBOARD_ULTRA_IDLE_MS = 10000;              // hibernation cadence after half an hour of quiet
const CLIPBOARD_ULTRA_IDLE_AFTER_MS = 30 * 60 * 1000; // quiet this long before the hibernation cadence
const CLIPBOARD_SUPPRESS_MS = 2500;   // suppression window after the app's own writes

let clipboardHistory = (() => {
  const raw = loadJSON('clipboard.json', []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((it) => it && typeof it === 'object' && typeof it.text === 'string' && it.text.length)
    .slice(0, CLIPBOARD_MAX)
    .map((it) => ({
      id: typeof it.id === 'string' && it.id ? it.id : randomUUID(),
      text: String(it.text).slice(0, CLIPBOARD_TEXT_MAX),
      timestamp: Number(it.timestamp) || Date.now()
    }));
})();
// The clipboard text seen by the previous poll — the dedupe baseline.
let clipboardLastText = null;
// Until this instant, poll results are not recorded (see the suppressors).
let clipboardSuppressUntil = 0;

function saveClipboard() {
  saveJSONDebounced('clipboard.json', () => clipboardHistory);
  broadcastStore('clipboard');
}

// Electron 45 made the clipboard API async (readText resolves a Promise,
// the synchronous variant is gone), so the poll is a guarded promise chain:
// an overlapping poll is skipped while one is in flight, and a failed read
// just skips that tick — the watcher can never throw out of the timer (an
// uncaught timer exception would raise the app's fatal-error dialog and
// freeze every window).
//
// CPU shaping: the poll is the only always-running timer in the app, so it
// adapts instead of burning a fixed 500 ms cadence forever. While copies
// are ACTIVELY changing (any change within the last CLIPBOARD_ACTIVE_MS)
// it samples every CLIPBOARD_POLL_MS — that burst window is what protects
// quick successive copies from collapsing. After it goes quiet the cadence
// relaxes to CLIPBOARD_IDLE_MS, after five quiet minutes it drops to
// CLIPBOARD_DEEP_IDLE_MS, and after half an hour of quiet it hibernates at
// CLIPBOARD_ULTRA_IDLE_MS — an overnight session wakes the process ~20x
// less often than the old fixed cadence would (10 s vs 500 ms) without
// giving up the burst protection, because ANY recorded change snaps the
// cadence straight back to the fast tier. With no window open at all the
// poll pauses entirely. The history itself is unchanged — the same system
// clipboard is watched while Daybreak runs.
let clipboardPollBusy = false;
let clipboardLastChangeAt = 0;
function clipboardCadence() {
  const quietFor = Date.now() - clipboardLastChangeAt;
  if (quietFor <= CLIPBOARD_ACTIVE_MS) return CLIPBOARD_POLL_MS;
  if (quietFor > CLIPBOARD_ULTRA_IDLE_AFTER_MS) return CLIPBOARD_ULTRA_IDLE_MS;
  if (quietFor > CLIPBOARD_DEEP_IDLE_AFTER_MS) return CLIPBOARD_DEEP_IDLE_MS;
  return CLIPBOARD_IDLE_MS;
}
function scheduleClipboardPoll() {
  clipboardPollTimer = setTimeout(() => { clipboardPollTimer = null; pollClipboard(); }, clipboardCadence());
}
function pollClipboard() {
  // Nothing to serve while every window is closed — sleep; the next
  // scheduleClipboardPoll wakes on the relaxed cadence until a window
  // exists, then normal watching resumes.
  if (!windows.length) { scheduleClipboardPoll(); return; }
  // While the app lock has the browser covered nothing new can be observed
  // anyway — sleep the poll for the whole locked stretch (a locked session
  // used to keep waking the process on the hibernation cadence for hours).
  // The first poll after the unlock records whatever sits on the clipboard
  // then; copies made while locked collapse into that one, the same
  // trade the overnight hibernation tier already makes.
  if (browserLocked) { scheduleClipboardPoll(); return; }
  if (clipboardPollBusy) { scheduleClipboardPoll(); return; }
  clipboardPollBusy = true;
  Promise.resolve(clipboard.readText()).then((raw) => {
    clipboardPollBusy = false;
    const text = String(raw == null ? '' : raw);
    if (!text || !text.trim()) { clipboardLastText = text; scheduleClipboardPoll(); return; }
    if (text === clipboardLastText) { scheduleClipboardPoll(); return; } // nothing changed since the last poll
    clipboardLastText = text;
    clipboardLastChangeAt = Date.now(); // a fresh copy — stay in the fast burst cadence
    if (Date.now() < clipboardSuppressUntil) { scheduleClipboardPoll(); return; } // the app's own write — not a new copy
    if (clipboardHistory.length && clipboardHistory[0].text === text) { scheduleClipboardPoll(); return; } // already the newest entry
    clipboardHistory.unshift({ id: randomUUID(), text: text.slice(0, CLIPBOARD_TEXT_MAX), timestamp: Date.now() });
    if (clipboardHistory.length > CLIPBOARD_MAX) clipboardHistory = clipboardHistory.slice(0, CLIPBOARD_MAX);
    saveClipboard();
    scheduleClipboardPoll();
  }).catch(() => { clipboardPollBusy = false; scheduleClipboardPoll(); });
}
let clipboardPollTimer = null;
function startClipboardWatcher() {
  // The gate: with every window closed there is nothing the store serves,
  // so the poll sleeps until a window exists again (checked on the same
  // relaxed cadence — waking twice a second to check "any windows?" would
  // defeat the purpose).
  scheduleClipboardPoll();
}

ipcMain.handle('clipboard:list', () => clipboardHistory);
ipcMain.handle('clipboard:copy', (_e, id) => {
  const it = clipboardHistory.find((x) => x.id === id);
  if (!it) return { ok: false, error: 'That copy is gone.' };
  clipboardSuppressUntil = Date.now() + CLIPBOARD_SUPPRESS_MS;
  clipboard.writeText(it.text);
  return { ok: true };
});
ipcMain.handle('clipboard:remove', (_e, id) => {
  clipboardHistory = clipboardHistory.filter((x) => x.id !== id);
  saveClipboard();
  return clipboardHistory;
});
ipcMain.handle('clipboard:clear', () => {
  clipboardHistory = [];
  saveClipboard();
  return clipboardHistory;
});

// Clipboard history export/import (daybreak://clipboard). The export is a
// versioned, readable JSON document of the recorded copies — the same
// document shape the bookmarks / history / calendar exports use, so one
// mental model covers all of them. Copies are potentially sensitive text
// (they can include anything copied anywhere), so the FILE is written
// plaintext (an export the user cannot read back is useless) and the page
// warns and asks before every export. Ids never leave the device — import
// regenerates them.
ipcMain.handle('clipboard:export', async (e) => {
  let docs = '';
  try { docs = app.getPath('documents'); } catch (err) { /* dialog picks its own default */ }
  const { canceled, filePath } = await dialog.showSaveDialog(dialogParentFor(e.sender), {
    title: 'Export clipboard history',
    defaultPath: path.join(docs, 'daybreak-clipboard-' + dateStamp() + '.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const payload = {
      app: 'daybreak',
      kind: 'clipboard',
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      count: clipboardHistory.length,
      items: clipboardHistory.map((it) => ({ text: it.text, timestamp: it.timestamp }))
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
    return { ok: true, path: filePath, count: payload.items.length };
  } catch (err) {
    return { ok: false, error: 'Could not write the file: ' + ((err && err.message) || 'unknown error') };
  }
});

ipcMain.handle('clipboard:import', async (e) => {
  let docs = '';
  try { docs = app.getPath('documents'); } catch (err) { /* dialog picks its own default */ }
  const { canceled, filePaths } = await dialog.showOpenDialog(dialogParentFor(e.sender), {
    title: 'Import clipboard history',
    defaultPath: docs,
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
  } catch (err) {
    return { ok: false, error: 'That file could not be read as JSON.' };
  }
  // The rows live in parsed.items; a bare array (a hand-made file) is
  // accepted too, the way the other imports are.
  const rawItems = parsed && Array.isArray(parsed.items) ? parsed.items
    : (Array.isArray(parsed) ? parsed : null);
  if (!rawItems) return { ok: false, error: 'No items array found in that file.' };
  // Merge, never overwrite: rows dedupe by text + timestamp (the same pair
  // the capture path keeps distinct — re-importing the same file, or a file
  // exported from this very history, therefore adds nothing), and a valid
  // row keeps its ORIGINAL capture time so the merged list reads in true
  // chronological order. Imported text is re-clamped to the per-entry cap
  // and the merged list back to CLIPBOARD_MAX — a huge file cannot blow up
  // the store that the live poll keeps bounded.
  const seen = new Set(clipboardHistory.map((it) => it.text + '\u0000' + it.timestamp));
  let imported = 0;
  let skipped = 0;
  const additions = [];
  for (const raw of rawItems) {
    if (imported >= IMPORT_MAX_ITEMS) { skipped += rawItems.length - imported - skipped; break; }
    const text = raw && typeof raw.text === 'string' ? raw.text.slice(0, CLIPBOARD_TEXT_MAX) : '';
    if (!text.trim()) { skipped++; continue; }
    let timestamp = Number(raw && raw.timestamp);
    if (!Number.isFinite(timestamp) || timestamp <= 0) timestamp = Date.now();
    const key = text + '\u0000' + timestamp;
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    additions.push({ id: randomUUID(), text, timestamp: Math.round(timestamp) });
    imported++;
  }
  if (additions.length) {
    clipboardHistory = clipboardHistory.concat(additions)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, CLIPBOARD_MAX);
    saveClipboard();
  }
  return { ok: true, imported, skipped, total: clipboardHistory.length };
});

// ---------------- time: reminders (daybreak://time) ----------------
// Reminders live in the MAIN process so one fires even when no Time page is
// open: a single 20-second sweep checks due items and raises a system
// notification. The Time page edits the same store through the
// time:reminders:* IPC and re-renders itself via the store auto-sync. The
// sweep is the app's second always-running timer next to the clipboard
// poll; at one call per 20 seconds its idle cost is negligible.
let remindersStore = (() => {
  const raw = loadJSON('reminders.json', []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && typeof r === 'object' && typeof r.title === 'string' && Number.isFinite(Number(r.at)));
})();

function saveReminders() {
  saveJSONDebounced('reminders.json', () => remindersStore);
  broadcastStore('reminders');
}

// One occurrence of a repeating reminder later (null for a one-shot).
function advanceOccurrence(t, repeat) {
  const d = new Date(t);
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
  else return null;
  return d.getTime();
}

function reminderTargetWindow() {
  // The window the user touched last wins; null when no browser window is
  // open (the notification itself still shows).
  return windows.filter(winAlive).sort((a, b) => (b.lastFocusedAt || 0) - (a.lastFocusedAt || 0))[0] || null;
}

function fireReminder(r, dueAt) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: 'Reminder', body: r.title || '', silent: false });
    n.on('click', () => {
      const st = reminderTargetWindow();
      if (st) { try { st.win.show(); st.win.focus(); } catch (e) { /* gone */ } createTab(st, 'daybreak://time'); }
    });
    n.show();
  } catch (e) { /* notifications unavailable: the Time page still lists it as due */ }
}

function sweepReminders() {
  const now = Date.now();
  let changed = false;
  for (const r of remindersStore) {
    let due = Number(r.at);
    if (!Number.isFinite(due)) continue;
    if (r.repeat === 'none') {
      if (!r.fired && due <= now) { fireReminder(r, due); r.fired = true; changed = true; }
      continue;
    }
    // Repeats: every occurrence between the last fired one and now rings,
    // then the schedule advances past `now` for the next sweep.
    let guard = 0;
    while (due <= now && guard++ < 10000) {
      if (due > (Number(r.lastFiredAt) || 0)) { fireReminder(r, due); r.lastFiredAt = due; changed = true; }
      const next = advanceOccurrence(due, r.repeat);
      if (next === null) break;
      due = next;
    }
  }
  if (changed) saveReminders();
}

function startReminderScheduler() {
  setInterval(sweepReminders, 20 * 1000);
}

ipcMain.handle('time:reminders:list', () => remindersStore);
ipcMain.handle('time:reminders:add', (_e, payload) => {
  const p = payload && typeof payload === 'object' ? payload : {};
  const title = String(p.title || '').trim().slice(0, 300);
  const at = Number(p.at);
  const repeat = ['none', 'daily', 'weekly', 'monthly'].indexOf(p.repeat) !== -1 ? p.repeat : 'none';
  if (!title || !Number.isFinite(at)) return remindersStore;
  remindersStore.push({ id: randomUUID(), title, at, repeat, fired: false, lastFiredAt: 0, createdAt: Date.now() });
  saveReminders();
  sweepReminders(); // a reminder set for right now fires on the spot
  return remindersStore;
});
ipcMain.handle('time:reminders:update', (_e, id, patch) => {
  const r = remindersStore.find((x) => x.id === id);
  if (r && patch && typeof patch === 'object') {
    if (typeof patch.title === 'string' && patch.title.trim()) r.title = patch.title.trim().slice(0, 300);
    if (Number.isFinite(Number(patch.at))) r.at = Number(patch.at);
    if (['none', 'daily', 'weekly', 'monthly'].indexOf(patch.repeat) !== -1) r.repeat = patch.repeat;
    r.fired = false; // an edited reminder can ring again
    r.lastFiredAt = 0;
    saveReminders();
  }
  return remindersStore;
});
ipcMain.handle('time:reminders:delete', (_e, id) => {
  remindersStore = remindersStore.filter((x) => x.id !== id);
  saveReminders();
  return remindersStore;
});

// ---------------- IPC: ad blocker ----------------

// The full picture the Ad blocker page (daybreak://adblock) renders: the
// master switch, both site lists, the lifetime total and the heaviest
// sites. Counts are lifetime (persisted across restarts) — the page offers
// a reset for the statistics only, never for the lists.
function adBlockState() {
  const bySite = Object.entries(adBlockStats.bySite)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([site, count]) => ({ site, count }));
  return {
    enabled: settings.adBlockEnabled !== false,
    allowed: (Array.isArray(settings.adBlockAllowSites) ? settings.adBlockAllowSites : []).slice().sort(),
    blocked: (Array.isArray(settings.adBlockBlockSites) ? settings.adBlockBlockSites : []).slice().sort(),
    total: adBlockStats.total,
    bySite
  };
}

// Accepts "example.com", "https://example.com/checkout", "www.example.com"
// — everything collapses to the bare registered host (www stripped), the
// same key the request hook matches with. Anything without a plausible
// hostname is rejected, so a typo cannot silently become a rule that
// matches nothing.
function adNormalizeSite(raw) {
  if (typeof raw !== 'string') return '';
  let v = raw.trim();
  if (!v) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = 'https://' + v;
  const host = hostnameOf(v);
  if (!host || host.indexOf('.') === -1 || /\s/.test(host) || host.length > 253) return '';
  return host;
}

ipcMain.handle('adblock:getState', () => adBlockState());

// The shield button's popover reads this for the ACTIVE tab: whether the
// site is currently allowed to show ads, and how many requests have been
// blocked on it (the badge number).
ipcMain.handle('adblock:siteState', (_e, payload) => {
  const url = payload && typeof payload.url === 'string' ? payload.url : '';
  // Only http(s) pages are "sites" for the shield: daybreak:// pages and
  // local files have no hostname policy to manage (their hostname would
  // otherwise read as e.g. "settings" and look like a real site).
  let host = '';
  let isWeb = false;
  let pageKind = 'other'; // 'web' | 'internal' | 'file' — for the popover's honest label
  try {
    const u = new URL(url);
    if (/^https?:$/i.test(u.protocol)) { host = u.hostname; isWeb = true; pageKind = 'web'; }
    else if (/^daybreak:$/i.test(u.protocol)) pageKind = 'internal';
    else if (/^file:$/i.test(u.protocol)) pageKind = 'file';
  } catch (err) { /* non-URL */ }
  const site = isWeb ? adSiteKey(host) : '';
  return {
    enabled: settings.adBlockEnabled !== false,
    site,
    isWeb,
    pageKind,
    siteAllowed: site ? adAllowSiteSet.has(site) : false,
    blockedOnSite: site ? (adBlockStats.bySite[site] || 0) : 0,
    blockedTotal: adBlockStats.total
  };
});

ipcMain.handle('adblock:setSiteAllowed', (_e, payload) => {
  const site = adNormalizeSite(payload && payload.origin);
  if (!site) return { ok: false, error: 'That is not a valid site address.' };
  const allowed = !!(payload && payload.allowed);
  const list = (Array.isArray(settings.adBlockAllowSites) ? settings.adBlockAllowSites : []).filter((s) => s !== site);
  if (allowed) list.push(site);
  settings.adBlockAllowSites = list.slice(0, 500);
  saveSettings();
  refreshAdBlockSets();
  return Object.assign({ ok: true }, adBlockState());
});

ipcMain.handle('adblock:addBlockSite', (_e, raw) => {
  const site = adNormalizeSite(raw);
  if (!site) return { ok: false, error: 'Type a site like example.com.' };
  // An explicit block wins over an allow: adding to the block list removes
  // the site from the allow list, so the two lists can never contradict.
  settings.adBlockAllowSites = (Array.isArray(settings.adBlockAllowSites) ? settings.adBlockAllowSites : []).filter((s) => s !== site);
  const list = (Array.isArray(settings.adBlockBlockSites) ? settings.adBlockBlockSites : []).filter((s) => s !== site);
  list.push(site);
  settings.adBlockBlockSites = list.slice(0, 500);
  saveSettings();
  refreshAdBlockSets();
  return Object.assign({ ok: true }, adBlockState());
});

ipcMain.handle('adblock:removeBlockSite', (_e, raw) => {
  const site = adNormalizeSite(raw);
  if (!site) return { ok: false };
  settings.adBlockBlockSites = (Array.isArray(settings.adBlockBlockSites) ? settings.adBlockBlockSites : []).filter((s) => s !== site);
  saveSettings();
  refreshAdBlockSets();
  return Object.assign({ ok: true }, adBlockState());
});

ipcMain.handle('adblock:removeAllowedSite', (_e, raw) => {
  const site = adNormalizeSite(raw);
  if (!site) return { ok: false };
  settings.adBlockAllowSites = (Array.isArray(settings.adBlockAllowSites) ? settings.adBlockAllowSites : []).filter((s) => s !== site);
  saveSettings();
  refreshAdBlockSets();
  return Object.assign({ ok: true }, adBlockState());
});

ipcMain.handle('adblock:resetStats', () => {
  if (adStatsSaveTimer) { clearTimeout(adStatsSaveTimer); adStatsSaveTimer = null; }
  adBlockStats = { total: 0, bySite: {} };
  saveJSON('adblock-stats.json', adBlockStats);
  broadcastStore('adblock');
  return adBlockState();
});

// ---------------- IPC: settings ----------------

ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:set', (_e, partial) => {
  // adBlockEnabled lives in here too — when it flips, attach/detach the
  // webRequest listener to match (see setAdBlockerActive, which evaluates
  // the ad-blocker switch AND the per-site no-picture map together). The
  // per-site allow/block lists live in settings too; they are usually
  // written through their own dedicated handlers, but a wholesale settings
  // write still rebuilds the decision Sets so they can never drift from
  // the file.
  const adBlockWas = settings.adBlockEnabled;
  settings = Object.assign({}, settings, partial);
  // The Memory Saver numbers are free-form inputs now, so a hand-edited
  // settings.json or a stale overlay can send anything. Same rules as the
  // Settings page's clampNum: a missing or non-numeric value falls back to
  // the shipped default, an explicit number is clamped to its legal range
  // (typing 0 minutes lands on 1, not the 3-minute default).
  // Pressure discards default OFF (1.5.0): the user's standing request is
  // that Memory Saver must never force a tab to reload, so both pressure
  // tiers ship disabled. A value equal to the OLD shipped default
  // (1024 MB / 24 tabs) was never a deliberate choice — it migrates to 0;
  // anything else was set on purpose and is kept.
  const clampNum = (raw, lo, hi, fb) => {
    if (raw === null || raw === undefined || raw === '') return fb;
    const n = Number(raw);
    if (Number.isNaN(n)) return fb;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  };
  settings.freezeDelayMin = clampNum(settings.freezeDelayMin, 1, 60, 3);
  if (clampNum(settings.discardRamMB, 0, 16384, 0) === 1024) settings.discardRamMB = 0;
  if (clampNum(settings.frozenTabCap, 0, 500, 0) === 24) settings.frozenTabCap = 0;
  settings.discardRamMB = clampNum(settings.discardRamMB, 0, 16384, 0);
  settings.frozenTabCap = clampNum(settings.frozenTabCap, 0, 500, 0);
  // Download acceleration numbers (Download settings on the Downloads
  // page). Connections stay inside 1..32 (each connection is a plain
  // ranged GET; the carve layer keeps them all busy without spamming the
  // server beyond the budget), the split threshold 1..512 MB, retries
  // 1..30 and the speed cap 0..1 GB/s in KB/s with 0 = unlimited.
  // downloadAccelerator is a boolean: anything but an explicit false reads
  // as on, so a hand-edited settings.json can't silently disable Turbo.
  settings.downloadConnections = clampNum(settings.downloadConnections, 1, 32, 16);
  settings.downloadSplitThreshold = clampNum(settings.downloadSplitThreshold, 1, 512, 1);
  settings.downloadRetries = clampNum(settings.downloadRetries, 1, 30, 8);
  settings.downloadSpeedCap = clampNum(settings.downloadSpeedCap, 0, 1048576, 0);
  settings.downloadAccelerator = settings.downloadAccelerator !== false;
  // The enterprise pair: max parallel downloads (the queue, 0 = unlimited)
  // and the total bandwidth cap in KB/s (0 = unlimited) — both clamped to
  // sane ranges so a hand-edited settings.json cannot poison the queue or
  // the throttle.
  settings.downloadMaxParallel = clampNum(settings.downloadMaxParallel, 0, 20, 0);
  settings.downloadGlobalCapKBps = clampNum(settings.downloadGlobalCapKBps, 0, 1048576, 0);
  // Connection ramp-up (the Download settings section's experimental row):
  // a strict boolean, default OFF — the default path must stay
  // deterministic (every connection opens at once), and only an explicit
  // true in settings.json enables the paced ramp.
  settings.downloadRampUp = settings.downloadRampUp === true;
  // App lock + vault lock (1.6.0): strict booleans, and a hand-edited or
  // stale write may not flip either switch while the browser is LOCKED —
  // the cover is exactly what stops that write from mattering, so it is
  // enforced here too. The lock page itself never calls settings:set.
  if (!browserLocked) {
    settings.appLockEnabled = settings.appLockEnabled === true;
    settings.pwVaultLock = settings.pwVaultLock === true;
    if (!settings.pwVaultLock) vaultUnlocked = false;
  }
  // New Tab background (1.6.0): one of the three named presets or
  // 'custom'; anything else falls back to the plain theme surface. The
  // custom image rides as a data URL — an image/* data URL under ~3 MB
  // only (the page downscales before saving), so a poisoned settings.json
  // cannot smuggle in anything huge or non-image.
  if (!['white', 'aurora', 'black', 'custom'].includes(settings.homeBackground)) settings.homeBackground = 'white';
  if (typeof settings.homeBackgroundCustom !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(settings.homeBackgroundCustom) || settings.homeBackgroundCustom.length > 3145728) {
    settings.homeBackgroundCustom = '';
    if (settings.homeBackground === 'custom') settings.homeBackground = 'white';
  }
  // Lock screen background (1.6.0): 'auto' (follow the home page) or one of
  // the same three presets / custom. The custom picture obeys the exact
  // same data-URL rules as the home page's; a bad picture falls back to
  // 'auto', never to a broken cover.
  if (!['auto', 'white', 'aurora', 'black', 'custom'].includes(settings.lockBackground)) settings.lockBackground = 'auto';
  if (typeof settings.lockBackgroundCustom !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(settings.lockBackgroundCustom) || settings.lockBackgroundCustom.length > 3145728) {
    settings.lockBackgroundCustom = '';
    if (settings.lockBackground === 'custom') settings.lockBackground = 'auto';
  }
  // PDF viewer theme (1.6.0): the reader chrome around the document —
  // 'light' (white default) or 'dark'. The document pages themselves keep
  // their own colors in both modes; only the surroundings change.
  if (!['light', 'dark'].includes(settings.pdfViewerTheme)) settings.pdfViewerTheme = 'light';
  // Screenshot app prefs (1.6.0): gallery display mode (blocks/rows) and the
  // "hide the Daybreak window while capturing" option (default ON — it is
  // what makes the screen mode useful).
  settings.screenshotView = settings.screenshotView === 'rows' ? 'rows' : 'blocks';
  settings.screenshotHideWhileCapture = settings.screenshotHideWhileCapture !== false;
  saveSettings();
  refreshAdBlockSets();
  if (settings.adBlockEnabled !== adBlockWas) setAdBlockerActive();
  // The lifecycle keys take effect immediately: turning Memory Saver off
  // resumes every frozen tab and lifts throttling everywhere; turning it
  // on lets the next sweep start applying the tiers. New thresholds are
  // just read live by the sweep.
  windows.forEach((st) => {
    for (const [id, tab] of st.tabs) {
      if (settings.memorySaverEnabled !== true && tab.frozen) unfreezeTab(st, id);
      applyTabThrottle(st, id, tab);
    }
  });
  // showBookmarksBar changes every window's toolbar height, and every
  // window renders settings/bookmarks from its state push — so all
  // windows relayout and resync, not just the sender's.
  windows.forEach((st) => { layout(st); pushState(st); });
  return settings;
});

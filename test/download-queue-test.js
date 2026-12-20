// Functional gate for the enterprise download queue + bandwidth cap logic.
// The REAL dlActiveDownloadCount / dlQueuePump / dlEffectiveCapKBps /
// dlDiskFreeOk functions are extracted VERBATIM from main.js (same
// extraction discipline as the earlier engine gates) and driven over a
// stubbed environment: a live settings object, an in-memory downloads list,
// a controller map whose queue controllers mirror the will-download closure
// (flip state + save, which pumps again), and the REAL setImmediate.
const fs = require('fs');
const path = require('path');

const candidates = [path.join(__dirname, '..', 'download', 'main.js'), path.join(__dirname, '..', 'main.js')];
const mainSrc = fs.readFileSync(candidates.find((p) => fs.existsSync(p)) || candidates[0], 'utf8');

function extract(startMarker, endMarker, name) {
  const i = mainSrc.indexOf(startMarker);
  if (i < 0) throw new Error('start marker not found: ' + name);
  const j = mainSrc.indexOf(endMarker, i);
  if (j < 0) throw new Error('end marker not found: ' + name);
  return mainSrc.slice(i, j);
}

// Verbatim blocks from main.js (marker → the text that ends the block).
const countSrc = extract('function dlActiveDownloadCount', '\nlet dlPumpBusy', 'dlActiveDownloadCount');
const pumpSrc = extract('let dlPumpBusy = false;', '\nfunction dlEffectiveCapKBps', 'dlQueuePump');
const capSrc = extract('function dlEffectiveCapKBps', '\n// The min-free-space guard', 'dlEffectiveCapKBps');

// The stub environment lives on globalThis: the verbatim functions are
// eval'd in global scope, so their free variables (downloads,
// dlControllers, dlCfg, saveDownloadsNow) must resolve there too.
// `saveDownloadsNow` mirrors the real one: record + pump (the real one
// calls dlQueuePump inside).
globalThis.downloads = [];
globalThis.dlControllers = new Map();
globalThis.settingsLive = { downloadMaxParallel: 0, downloadGlobalCapKBps: 0, downloadSpeedCap: 0 };
const saved = [];
globalThis.saved = saved;
globalThis.dlCfg = function dlCfg() {
  const clamp = (raw, lo, hi, fb) => {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fb;
  };
  return {
    maxParallel: clamp(settingsLive.downloadMaxParallel, 0, 20, 0),
    globalCapKBps: clamp(settingsLive.downloadGlobalCapKBps, 0, 1048576, 0),
    capKBps: clamp(settingsLive.downloadSpeedCap, 0, 1048576, 0)
  };
};
globalThis.saveDownloadsNow = function saveDownloadsNow() {
  saved.push(downloads.map((d) => d.state));
  dlQueuePump();
};

// eslint-disable-next-line no-eval
(0, eval)(countSrc + '\n' + pumpSrc + '\n' + capSrc);
// The extracted pump references saveDownloadsNow lazily — already global.
void saved;

// A queue controller that mirrors the will-download closure's behavior
// (resume flips the state synchronously then saves, which pumps again).
function makeQueueCtl(entry) {
  const ctl = {
    queued: true,
    pending: null,
    resume: () => {
      if (entry.state !== 'queued') return;
      entry.state = 'progressing';
      entry.error = '';
      dlControllers.set(entry.id, { native: true });
      const pending = ctl.pending;
      ctl.pending = null;
      if (pending && pending.onPromote) pending.onPromote();
      saveDownloadsNow();
    },
    cancel: () => {
      entry.state = 'cancelled';
      dlControllers.delete(entry.id);
      saveDownloadsNow();
    }
  };
  return ctl;
}
function addEntry(id, state) {
  const entry = { id, state, error: '', speed: 0, resumable: false };
  downloads.push(entry);
  if (state === 'queued') dlControllers.set(id, makeQueueCtl(entry));
  else dlControllers.set(id, {
    // mirrors the real native/turbo controller's minimal surface
    cancel: () => { entry.state = 'cancelled'; entry.speed = 0; dlControllers.delete(id); saveDownloadsNow(); },
    resume: () => { if (entry.state === 'progressing') return; entry.state = 'progressing'; saveDownloadsNow(); }
  });
  return entry;
}
const settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));

(async () => {
  let pass = 0, fail = 0;
  const t = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

  // ---- Scenario C first: the self-exclusion gate (the bug this round caught)
  settingsLive.downloadMaxParallel = 1;
  // A FRESH download starting while NOTHING else runs must NOT queue behind
  // itself — the gate mirrors `limit > 0 && dlActiveDownloadCount(entry.id) >= limit`
  // with the fresh entry's own id excluded from the count. (The pre-fix code
  // counted the entry itself here and queued the FIRST download forever.)
  downloads = []; dlControllers.clear();
  const gateBlocked = (dlCfg().maxParallel > 0 && dlActiveDownloadCount('fresh') >= dlCfg().maxParallel);
  t('gate: a lone download starts immediately (caller excluded from the count)', !gateBlocked);
  const solo = addEntry('solo', 'progressing');
  // And with one OTHER download running, it queues.
  const gateBlocked2 = (dlCfg().maxParallel > 0 && dlActiveDownloadCount('fresh2') >= dlCfg().maxParallel);
  t('gate: a second download queues while the slot is taken', gateBlocked2);
  void solo;

  // ---- Scenario A: FIFO promotion, one slot per pass
  downloads = []; dlControllers.clear();
  settingsLive.downloadMaxParallel = 1;
  const a = addEntry('a', 'queued');   // older
  const b = addEntry('b', 'queued');   // newer
  const aCtl = dlControllers.get('a');
  const bCtl = dlControllers.get('b');
  dlQueuePump();
  await settle();
  t('pump: the OLDER queued entry promotes first (FIFO)', a.state === 'progressing' && b.state === 'queued');
  t('pump: exactly one slot handed out per pass under limit=1', downloads.filter((d) => d.state === 'progressing').length === 1);
  // The running download finishes → its slot frees → B promotes.
  a.state = 'completed';
  saveDownloadsNow();
  await settle();
  t('pump: a freed slot promotes the next waiter within a tick', b.state === 'progressing');
  // Promotion is idempotent: a second call on the (now replaced) queue
  // controller is a no-op — the map holds the native controller after a
  // promotion, exactly like the real will-download closure.
  bCtl.resume();
  t('queue controller: resume on a non-queued entry is a no-op', b.state === 'progressing');
  void aCtl;

  // ---- Scenario B: limit=2, three running → third waits; cancel frees a slot
  downloads = []; dlControllers.clear();
  settingsLive.downloadMaxParallel = 2;
  addEntry('x', 'progressing');
  const y = addEntry('y', 'progressing');
  const z = addEntry('z', 'queued');
  dlQueuePump();
  await settle();
  t('queue: a third download waits while both slots are taken', z.state === 'queued');
  dlControllers.get('y').cancel(); // a cancel frees its slot (native path shape)
  await settle();
  t('queue: a cancel frees the slot for the waiter', z.state === 'progressing');
  void y;

  // ---- Scenario D: the global bandwidth cap splits and re-flows
  downloads = []; dlControllers.clear();
  settingsLive.downloadMaxParallel = 0;
  settingsLive.downloadSpeedCap = 0;
  settingsLive.downloadGlobalCapKBps = 1000;
  t('cap: a lone download gets the whole global budget', dlEffectiveCapKBps() === 1000);
  addEntry('p', 'progressing');
  addEntry('q', 'progressing');
  t('cap: two running downloads split it evenly', dlEffectiveCapKBps() === 500);
  addEntry('r', 'progressing');
  t('cap: three split into thirds', dlEffectiveCapKBps() === 333);
  downloads = downloads.filter((d) => d.id !== 'r');
  t('cap: a finished download flows its share back', dlEffectiveCapKBps() === 500);
  settingsLive.downloadSpeedCap = 200; // a tighter per-download cap wins
  t('cap: the tighter per-download cap wins over the global share', dlEffectiveCapKBps() === 200);
  settingsLive.downloadSpeedCap = 0;
  settingsLive.downloadGlobalCapKBps = 0;
  t('cap: unlimited defaults pass the per-download cap through', dlEffectiveCapKBps() === 0);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });

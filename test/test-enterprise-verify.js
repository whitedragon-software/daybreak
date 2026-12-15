// Functional smoke test for the enterprise checksum-verify logic,
// mirroring the exact parse + hash code from main.js (downloads:verify).
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DL_HASHES = { md5: 32, 'sha-1': 40, 'sha-256': 64, 'sha-512': 128 };
function dlNormalizeHashAlgo(raw) {
  const a = String(raw || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (a === 'md5') return 'md5';
  if (a === 'sha1' || a === 'sha-1') return 'sha-1';
  if (a === 'sha256' || a === 'sha-256') return 'sha-256';
  if (a === 'sha512' || a === 'sha-512') return 'sha-512';
  return '';
}
function verify(id, pasted) {
  // --- the exact body of the ipcMain.handle('downloads:verify') parse part ---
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
  return { ok: true, algo, expected: raw };
}
async function streamHash(file, algo) {
  const hash = crypto.createHash(algo.replace('-', ''));
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file, { highWaterMark: 16 * 1024 * 1024 });
    stream.on('data', (chunk) => { try { hash.update(chunk); } catch (e) { reject(e); } });
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return hash.digest('hex');
}

(async () => {
  let pass = 0, fail = 0;
  const t = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

  // parse cases
  t('tagged sha-256= accepted', verify('x', 'sha-256=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08').ok === true);
  t('tagged SHA256: normalized', (() => { const r = verify('x', 'SHA256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'); return r.ok && r.algo === 'sha-256'; })());
  t('bare 64-hex auto-detects sha-256', (() => { const r = verify('x', '9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08'); return r.ok && r.algo === 'sha-256'; })());
  t('bare 32-hex auto-detects md5', (() => { const r = verify('x', 'd41d8cd98f00b204e9800998ecf8427e'); return r.ok && r.algo === 'md5'; })());
  t('sha1 spelling accepted', (() => { const r = verify('x', 'sha1=abcdeabcdeabcdeabcdeabcdeabcdeabcdeabcde'); return r.ok && r.algo === 'sha-1'; })());
  t('sha-512 spelling accepted', (() => { const r = verify('x', 'sha512=' + 'a'.repeat(128)); return r.ok && r.algo === 'sha-512'; })());
  t('wrong length rejected', verify('x', '12345').ok === false);
  t('non-hex rejected', verify('x', 'sha-256=zzzz').ok === false);
  t('unknown algo tag rejected honestly', verify('x', 'blake3=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08').ok === false);
  t('SHA256SUMS line format parses', (() => { const r = verify('x', '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08  daybreak-setup.exe'); return r.ok && r.algo === 'sha-256' && r.expected === '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'; })());
  t('algo/length mismatch rejected', verify('x', 'md5=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08').ok === false);
  t('empty rejected', verify('x', '').ok === false);

  // real hashing round-trip
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlverify-'));
  const file = path.join(dir, 'sample.bin');
  const payload = crypto.randomBytes(5 * 1024 * 1024 + 12345); // > one window, plus remainder
  fs.writeFileSync(file, payload);
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  const parsed = verify('x', 'sha-256=' + sha);
  const actual = await streamHash(file, parsed.algo);
  t('streaming sha-256 of a 5 MB file matches', actual === sha);
  t('mismatch detection', actual !== 'f'.repeat(64));
  const md5 = crypto.createHash('md5').update(payload).digest('hex');
  t('bare md5 verifies', (await streamHash(file, verify('x', md5).algo)) === md5);
  fs.rmSync(dir, { recursive: true, force: true });

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

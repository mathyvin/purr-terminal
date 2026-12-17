/* Runs the tests of the app: every group (g-*.mjs) runs in its own Node process with its own app, data folder and port.
   Several groups run at the same time (TEST_PARALLEL, default 4), the time-critical groups alone at the end.
   npm test               all groups
   npm test -- cwd status only these groups (TEST_ONLY=<regex> additionally picks single tests)
   TEST_TIMEOUT_MIN       time limit per group in minutes (default 12)
   TEST_PORT_START        first port (default 9400); with APP_TEST_DIR it keeps two runs on one computer apart */
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test';
const N = Math.max(1, +process.env.TEST_PARALLEL || 4), TIMEOUT = (+process.env.TEST_TIMEOUT_MIN || 12) * 60000;
const TIME_CRITICAL = ['guard', 'quit'], /* run one after another on their own: timing and many simultaneous shells do not tolerate other load */ ORDER = ['basics', 'status', 'cwd', 'changes', 'shortcuts', 'space', 'empty']; /* largest first */
const all = readdirSync(here).filter(f => /^g-.+\.mjs$/.test(f)).map(f => f.slice(2, -4));
const picked = process.argv.slice(2).filter(a => !a.startsWith('-')), groups = picked.length ? picked : all;
for (const g of groups) if (!all.includes(g)) { console.error(`Unknown group "${g}". Available: ${all.join(', ')}`); process.exit(2); }
const expectedCount = g => (readFileSync(join(here, `g-${g}.mjs`), 'utf8').match(/await test\(/g) || []).length;
const sorted = a => [...a.filter(g => ORDER.includes(g)).sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y)), ...a.filter(g => !ORDER.includes(g) && !TIME_CRITICAL.includes(g))];
const t0 = Date.now(), results = []; let idx = 0;

function runGroup(g) {
  return new Promise(ok => {
    const start = Date.now(), dataDir = `${BASE}/${g}`; mkdirSync(dataDir, { recursive: true });
    const k = spawn(process.execPath, [join(here, `g-${g}.mjs`)], { env: { ...process.env, APP_TEST_DIR: dataDir, TEST_GROUP: g, TEST_PORT_BASE: String((+process.env.TEST_PORT_START || 9400) + (idx++ % 40) * 100) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', lastStarted = '', settled = false, timedOut = false;
    const collect = d => { out += d.toString(); };
    k.stdout.on('data', collect); k.stderr.on('data', collect);
    const timer = setTimeout(() => { timedOut = true; try { execFileSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000 }); } catch {} }, TIMEOUT);
    k.on('close', code => {
      clearTimeout(timer); if (settled) return; settled = true;
      const lines = out.split('\n'), starts = lines.filter(z => z.startsWith('@@START ')); lastStarted = (starts.at(-1) || '').slice(8).trim();
      const resultLine = lines.find(z => z.startsWith('@@RESULT ')), r = resultLine ? JSON.parse(resultLine.slice(9)) : null, failed = r ? [...r.failed] : [];
      if (timedOut) failed.push([`Time limit of ${TIMEOUT / 60000} min exceeded, stuck at: ${lastStarted || '(before the first test)'}`, '']);
      else if (!r) failed.push([`Group ${g} crashed (exit ${code}), last: ${lastStarted || '(before the first test)'}`, lines.filter(z => /Error/.test(z)).slice(-1)[0] || '']);
      else if (!process.env.TEST_ONLY && r.total < expectedCount(g)) failed.push([`Group ${g} reports ${r.total} tests, expected at least ${expectedCount(g)}`, '']);
      const duration = (Date.now() - start) / 1000, total = r?.total ?? 0;
      console.log(`\n== Group ${g}: ${total - (r?.failed.length || 0)} of ${total} passed, ${duration.toFixed(0)} s`);
      for (const z of lines) if (z && !z.startsWith('@@')) console.log(z);
      for (const [n, m] of failed) if (!r || !r.failed.some(x => x[0] === n)) console.log(`  FAIL  ${n}${m ? '\n        ' + m : ''}`);
      results.push({ g, total, failed, duration }); ok();
    });
  });
}
async function pool(list) { const queue = [...list]; await Promise.all(Array.from({ length: Math.min(N, queue.length) }, async () => { while (queue.length) await runGroup(queue.shift()); })); }
await pool(sorted(groups));
for (const g of groups.filter(x => TIME_CRITICAL.includes(x))) await runGroup(g); /* alone, so that load does not distort the timing */
const sum = results.reduce((s, e) => s + e.total, 0), failed = results.reduce((s, e) => s + e.failed.length, 0);
console.log(`\nTotal: ${sum} tests, ${failed} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s (${N} parallel)`);
process.exit(failed ? 1 : 0);

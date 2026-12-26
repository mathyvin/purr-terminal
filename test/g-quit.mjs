/* Test group: quitting the app with eight terminals (15 times), restart while cleaning up, error.log records errors. Runs alone with: npm test -- quit */
import { launch, execFileSync, createRequire, T, test, equal, check, makeState, alive, appAlive, closeWindow, quitApp, ready, command, errorLogText, finish } from './shared.mjs';
import { rmSync, readdirSync } from 'node:fs'; import { spawn } from 'node:child_process'; import { electronExe, appArgs } from './driver.mjs'; import { fileURLToPath } from 'node:url';
const column = (a, b, c, d) => ({ dir: 'y', r: .5, a: { dir: 'y', r: .5, a: { id: a }, b: { id: b } }, b: { dir: 'y', r: .5, a: { id: c }, b: { id: d } } });
const IDS = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'], EIGHT = () => makeState(IDS, { dir: 'x', r: .5, a: column('w1', 'w2', 'w3', 'w4'), b: column('w5', 'w6', 'w7', 'w8') });
const allReady = async a => { for (const id of IDS) await ready(a, id); };
const durations = [];
/* Snapshot of the process tree with name and start time: a PID later reused by a foreign program does not count as left over. No process is ever ended. */
const ps = command => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', command + ' | ConvertTo-Json -Compress'], { encoding: 'utf8' }) || '[]');
const treeWithStart = root => { const l = [].concat(ps('Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,@{n="S";e={$_.CreationDate.ToString("o")}}')), children = new Map(); for (const p of l) (children.get(p.ParentProcessId) || children.set(p.ParentProcessId, []).get(p.ParentProcessId)).push(p); const start = new Map(l.map(p => [p.ProcessId, p.S])), r = []; /* a child is started after its parent process: that way no foreign process with a reused parent PID counts */
  (function g(p) { for (const k of children.get(p) || []) { if (start.get(p) && k.S < start.get(p)) continue; r.push(k); g(k.ProcessId); } })(root); return r; };
const stillThere = snap => { const ids = snap.map(p => p.ProcessId).join(','); if (!ids) return []; const l = [].concat(ps('Get-CimInstance Win32_Process -Filter "' + snap.map(p => 'ProcessId=' + p.ProcessId).join(' or ') + '" | Select-Object ProcessId,Name,@{n="S";e={$_.CreationDate.ToString("o")}}') || []); return snap.filter(p => l.some(x => x && x.ProcessId === p.ProcessId && x.Name === p.Name && x.S === p.S)); };
for (let i = 1; i <= 15; i++) await test(`Quitting with eight terminals, run ${i} of 15: exit code 0, no processes, no hook file, error.log empty`, async () => {
  const a = await launch({ dataDir: T + '/ud-quit' + i, state: EIGHT() }); await a.wait(1500); await allReady(a);
  const tree = treeWithStart(a.proc.pid); check(tree.length >= 8, 'too few processes: ' + tree.length); const hooks = readdirSync(a.dataDir + '/hooks').length; equal(hooks, 16, 'hook files before quitting (settings and window control, two per window)');
  for (const id of IDS) for (let k = 0; k < 20 && (await a.js(`bridge.isRunning('${id}')`)) !== false; k++) await a.wait(500); /* the question "something is still running" should not get in the way: first wait until every shell is idle */
  const t0 = Date.now(); closeWindow(a); for (let k = 0; k < 300 && appAlive(a); k++) { await a.wait(100); /* under load the "still running" query can fail, then the app asks as intended: the user confirms */ if (k % 10 === 5) { try { if (await Promise.race([a.js('document.querySelector("#ask").open'), a.wait(2000).then(() => false)])) await a.click('#ask [data-answer="yes"]'); } catch {} } }
  if (appAlive(a)) { const askOpen = await Promise.race([a.js('document.querySelector("#ask").open'), a.wait(3000).then(() => 'no answer')]).catch(() => 'unknown'); try { execFileSync('taskkill', ['/PID', String(a.proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} throw new Error('the app did not quit within 30 s, question open: ' + askOpen); }
  durations.push(Date.now() - t0); equal(a.proc.exitCode, 0, 'exit code'); await a.wait(800);
  let leftover = stillThere(tree); for (let k = 0; k < 20 && leftover.length; k++) { await a.wait(500); leftover = stillThere(leftover); } /* helper processes of the console may take a moment to finish but do not stay behind */
  equal(leftover.map(p => p.ProcessId + ':' + p.Name), [], 'processes left even after 10 s'); equal(readdirSync(a.dataDir + '/hooks'), [], 'hook files left'); equal(errorLogText(a.dataDir), '', 'error.log');
});
console.log('  time to quit in ms: ' + durations.join(', '));
await test('Restart while cleaning up: the new start is not lost, the lock is only released afterwards', async () => {
  const port = 9400 + Math.floor(Math.random() * 90), a = await launch({ dataDir: T + '/ud-relaunch', state: EIGHT(), port }); await a.wait(1500); await allReady(a);
  closeWindow(a); let second = null; for (let k = 0; k < 300 && !second; k++) { await a.wait(50); try { if (readdirSync(a.dataDir + '/hooks').length === 0) second = spawn(electronExe, [...appArgs, '--user-data-dir=' + a.dataDir, '--remote-debugging-port=' + port], { stdio: 'ignore' }); } catch {} }
  check(second, 'cleaning up never began'); for (let k = 0; k < 300 && appAlive(a); k++) await a.wait(100); check(!appAlive(a), 'the old app did not quit');
  let target = null; for (let k = 0; k < 150 && !target; k++) { await a.wait(200); try { target = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(t => t.type === 'page' && t.url.startsWith('app://')); } catch {} }
  check(target, 'the new start never arrived (swallowed)');
  try { const v = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(), ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch {}
  for (let k = 0; k < 100; k++) { await a.wait(200); try { await fetch('http://127.0.0.1:' + port + '/json'); } catch { break; } } await a.wait(2000);
});
await test('error.log: a deliberately thrown error is written down (and makes the check in quitApp() fail)', async () => {
  const f = await launch({ dataDir: T + '/ud-error', state: makeState(['w1'], { id: 'w1' }), env: { TERMINAL_TEST_THROW: '1' } }); await f.wait(3500);
  check(errorLogText(f.dataDir).includes('deliberately'), 'the error is not in the log: ' + errorLogText(f.dataDir)); rmSync(f.dataDir + '/error.log', { force: true }); await quitApp(f);
});
await test('Quitting: endRest only affects its own group, endAll also waits for panes that are just being closed one by one (B7)', async () => {
  const { Sessions } = createRequire(import.meta.url)('../sessions.js'), ping = () => spawn('ping.exe', ['-n', '300', '127.0.0.1'], { stdio: 'ignore' });
  const entry = proc => { let ok; const e = { done: false, timer: null, pty: { pid: proc.pid, kill() { try { proc.kill(); } catch {} } }, ended: new Promise(r => { ok = r; }) }; proc.on('exit', () => { e.done = true; ok(); }); return e; };
  const own = []; const spawnOwn = () => { const p = ping(); own.push(p); return [p, entry(p)]; };
  try {
    const s = new Sessions(T + '/shell-b7', () => {}, () => {}); await new Promise(r => setTimeout(r, 300));
    const [, ownEntry] = spawnOwn(), [foreignProc, foreignEntry] = spawnOwn(); s.alive.add(ownEntry); s.alive.add(foreignEntry);
    const r = s.endRest([ownEntry]); check(r instanceof Promise, 'endRest runs asynchronously'); await r; await new Promise(x => setTimeout(x, 500));
    equal([ownEntry.done, alive(ownEntry.pty.pid)], [true, false], 'its own group has ended'); equal([foreignEntry.done, alive(foreignProc.pid)], [false, true], 'a pane of another group stays untouched');
    const [, e1] = spawnOwn(); s.list.set('w1', e1); void s.end('w1'); /* is being closed on its own, the answer is still outstanding */
    await s.endAll(); equal([e1.done, alive(e1.pty.pid)], [true, false], 'endAll only returned once the pane closed on its own was gone too');
  } finally { for (const p of own) try { p.kill(); } catch {} }
});
finish();

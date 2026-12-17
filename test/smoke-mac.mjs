/* Smoke test for macOS: starts the packaged app and uses it like a person would. Run on a Mac after npm run dist:mac:
   TEST_APP_EXE=dist/mac-arm64/Purr.app/Contents/MacOS/Purr node test/smoke-mac.mjs
   Claude and Codex are stand-ins here, nothing real is started. The big test groups need Windows (PowerShell). */
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, realpathSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { execFileSync } from 'node:child_process';
import { launch } from './driver.mjs';
const ROOT = join(realpathSync(tmpdir()), 'purr smöke'), A = join(ROOT, 'proj-a'), B = join(ROOT, 'proj-b'), BIN = join(ROOT, 'bin'), HOME = join(ROOT, 'home'), OUT = join(ROOT, 'calls.txt');
rmSync(ROOT, { recursive: true, force: true }); for (const d of [A, B, BIN, HOME]) mkdirSync(d, { recursive: true }); writeFileSync(OUT, '');
for (const n of ['claude', 'codex']) writeFileSync(join(BIN, n), `#!/bin/sh\n{ printf '${n}'; for x in "$@"; do printf '|%s' "$x"; done; printf '|pane=%s\\n' "$TERMINAL_PANE"; } >> "$FAKE_OUT"\n`, { mode: 0o755 });
/* the start files of the shell put the stand-ins first, as a user's own would */
for (const [f, t] of [['.zshenv', 'export FROM_ENV=yes'], ['.zprofile', 'export PATH="$FAKE_BIN:$PATH"'], ['.zshrc', 'export FROM_RC="$FROM_ENV"\nalias claude="claude --verbose"\nalias codex="codex --x"'], ['.bash_profile', 'export PATH="$FAKE_BIN:$PATH"\nexport FROM_RC=yes\nalias codex="codex --x"']]) writeFileSync(join(HOME, f), t + '\n');
const results = []; const test = async (name, fn) => { try { await fn(); results.push(true); console.log('  ok    ' + name); } catch (e) { results.push(false); console.log('  FAIL  ' + name + '\n        ' + e.message); } };
const check = (v, m) => { if (!v) throw new Error(m); }, equal = (a, b, m) => check(JSON.stringify(a) === JSON.stringify(b), `${m}: is ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);
const until = async (a, f, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await a.wait(150); } return false; };
const text = (a, id) => a.js(`(() => { const t = TERM[${JSON.stringify(id)}]?.term; if (!t) return ''; const b = t.buffer.active, l = []; for (let i = 0; i < b.length; i++) { const x = b.getLine(i); if (x.isWrapped) l[l.length - 1] += x.translateToString(true); else l.push(x.translateToString(true)); } return l.join('\\n').trimEnd(); })()`);
const calls = () => readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean);
const ENV = { HOME, FAKE_OUT: OUT, FAKE_BIN: BIN, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TERM: '', /* as if opened from the Finder */ TERMINAL_TEST_SKILLS_HOME: HOME, SHELL: '/bin/zsh' };
const state = kinds => ({ v: 1, tree: null, order: Object.keys(kinds), active: Object.keys(kinds)[0], counter: 9, settings: {}, recent: [], profiles: [], panes: Object.fromEntries(Object.entries(kinds).map(([id, kind], i) => [id, { folder: i % 2 ? B : A, kind }])) });
const run = async (a, id, line) => { await a.js(`bridge.write(${JSON.stringify(id)}, ${JSON.stringify(line + '\r')}, false); 0`); await a.wait(900); };

let a = await launch({ dataDir: join(ROOT, 'ud1'), state: state({ w1: 'terminal', w2: 'terminal' }), env: ENV }); await a.wait(2500);
await test('The app starts with two shells and without errors', async () => { check(await until(a, async () => (await text(a, 'w1')).length > 0 && (await text(a, 'w2')).length > 0), 'a prompt in both: ' + JSON.stringify([await text(a, 'w1'), a.mainErrors])); equal([a.errors, a.mainErrors], [[], []], 'errors'); });
await test('Opened from the Finder, the app still finds claude and codex (the PATH of the login shell)', async () => { const r = await a.js('bridge.tipsAvailable()'); equal([!!r.claude, !!r.codex], [true, true], 'found'); });
await test('zsh reads the start file of the user, knows the folder, and the interface follows cd', async () => {
  await run(a, 'w1', 'echo "RC=$FROM_RC DIR=$PWD Z=$ZDOTDIR"'); const t = await text(a, 'w1'); check(t.includes('RC=yes DIR=' + A + ' Z=' + HOME), t.slice(-400)); await run(a, 'w1', `cd ${JSON.stringify(B)}`); check(await until(a, () => a.js(`panes.w1.folder === ${JSON.stringify(B)}`), 6000), 'folder: ' + await a.js('panes.w1.folder'));
});
await test('The hook command of Codex reports through the app, also from a path with a space and an umlaut', async () => {
  await run(a, 'w2', `printf '%s' '{"hook_event_name":"UserPromptSubmit","session_id":"11111111-1111-4111-8111-111111111111","prompt":"x"}' | "$TERMINAL_HOOK_BIN/codex-hook"; echo "EXIT=$?"`); check((await text(a, 'w2')).includes('EXIT=0'), (await text(a, 'w2')).slice(-300)); check(await until(a, () => a.js(`panes.w2.state === 'working'`), 5000), 'state: ' + await a.js('panes.w2.state'));
});
await test('claude and codex typed by hand get the settings file and the hooks', async () => {
  await run(a, 'w1', 'claude --version'); await run(a, 'w1', 'codex'); const c = calls(); check(/^claude\|--settings\|.+w1\.json\|--version\|pane=w1$/.test(c[0] || ''), 'claude: ' + c[0]); check(/^codex\|-c\|hooks\./.test(c[1] || ''), 'codex: ' + String(c[1]).slice(0, 200)); await run(a, 'w1', 'claude auth login'); equal(calls().at(-1), 'claude|auth|login|pane=w1', 'auth goes through as typed');
});
await test('Two windows started at the same moment each get their own approval mode', async () => {
  const n = calls().length; await a.js(`Promise.all([openPane(${JSON.stringify(A)}, 'claude', 'w1', 'x', undefined, false, 'normal'), openPane(${JSON.stringify(B)}, 'claude', 'w2', 'x', undefined, false, 'free')]).then(() => 0)`); check(await until(a, () => calls().length >= n + 2, 20000), 'both started: ' + calls().slice(n)); const c = calls().slice(n); equal(c.filter(x => x.includes('bypassPermissions')).length, 1, 'exactly one without questions: ' + c.map(x => x.replace(/--settings\|[^|]+/, '')).join('  ')); 
});
await a.screenshot(join(ROOT, 'mac.png')).catch(e => console.log('no picture', e.message));
await test('Quitting asks first while something is running, and Cancel keeps the app', async () => {
  await run(a, 'w1', 'sleep 300'); a.proc.kill('SIGTERM'); check(await until(a, () => a.js(`document.querySelector('#ask').open`), 6000), 'no question'); await a.js(`document.querySelector('#ask [data-answer=no]').click(); 0`); await a.wait(1500); check(a.proc.exitCode === null && await a.js('order.length > 0'), 'still there');
  await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 2 }); await a.js(`bridge.write('w1', '\x03', false); 0`); await a.wait(800);
});
await test('Quitting leaves no shell behind', async () => {
  const pids = execFileSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)), kids = pids.filter(([, p]) => p === a.proc.pid).map(([p]) => p); check(kids.length >= 2, 'children: ' + kids.length); await a.js('saveNow()').catch(() => {}); a.proc.kill('SIGTERM'); await new Promise(r => setTimeout(r, 6000));
  const left = kids.filter(p => { try { process.kill(p, 0); return true; } catch { return false; } }); equal(left, [], 'left over'); check(a.proc.exitCode !== null || a.proc.signalCode !== null, 'the app is gone');
});
const OWN = join(ROOT, 'own zsh'); mkdirSync(OWN); writeFileSync(join(OWN, '.zprofile'), 'export PATH="$FAKE_BIN:$PATH"\n'); writeFileSync(join(OWN, '.zshrc'), 'export FROM_RC=own\n(sleep 600 &)\n');
a = await launch({ dataDir: join(ROOT, 'ud-own'), state: state({ w1: 'terminal' }), env: { ...ENV, ZDOTDIR: OWN } }); await a.wait(2500);
await test('A start folder of the user (ZDOTDIR) is kept, and a start file that leaves a program running does not hold the app up', async () => { check(await until(a, async () => (await text(a, 'w1')).length > 0), 'prompt: ' + a.mainErrors); await run(a, 'w1', 'echo "RC=$FROM_RC Z=$ZDOTDIR T=[$TERMINAL_USER_ZDOTDIR]"'); check((await text(a, 'w1')).replace(/\n/g, '').includes('RC=own Z=' + OWN + ' T=[]'), (await text(a, 'w1')).slice(-300)); });
a.proc.kill('SIGTERM'); await new Promise(r => setTimeout(r, 3000)); if (a.proc.exitCode === null && a.proc.signalCode === null) a.proc.kill('SIGKILL'); try { execFileSync('/usr/bin/pkill', ['-f', 'sleep 600']); } catch {}
for (const sh of ['/opt/homebrew/bin/fish', '/bin/bash']) {
  a = await launch({ dataDir: join(ROOT, 'ud-' + sh.split('/').pop()), state: state({ w1: 'terminal', w2: 'codex' }), env: { ...ENV, SHELL: sh } }); const n = calls().length; await a.wait(2500);
  await test(`With ${sh} as the shell a window starts too`, async () => { check(await until(a, async () => (await text(a, 'w1')).length > 0), 'prompt: ' + a.mainErrors); await run(a, 'w1', 'echo "RC=$FROM_RC"'); check((await text(a, 'w1')).includes('RC=yes'), (await text(a, 'w1')).slice(-300)); check(await until(a, () => calls().length > n), 'codex started by itself'); });
  a.proc.kill('SIGTERM'); await new Promise(r => setTimeout(r, 2500)); if (a.proc.exitCode === null && a.proc.signalCode === null) a.proc.kill('SIGKILL');
}
console.log(`\nTotal: ${results.length} tests, ${results.filter(x => !x).length} failed`); console.log('picture: ' + join(ROOT, 'mac.png')); process.exit(results.every(Boolean) ? 0 : 1);

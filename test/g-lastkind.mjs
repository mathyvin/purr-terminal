/* Test group: after a restart the program comes back that ran in the window last, not the one the window was opened with. Stand-ins only. Runs alone with: npm test -- lastkind */
import { rmSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { say, useLanguage, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, ready, command, text, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), R = rq('../resume.js'), { HookServer } = rq('../hooks.js'), { configArgs } = rq('../codex-hook.js');
const ROOT = T + '/lastkind', FAKE = ROOT + '/fake', HOME = ROOT + '/home', CLAUDE_OUT = FAKE + '/claude.jsonl', CODEX_OUT = FAKE + '/codex.jsonl';
rmSync(ROOT, { recursive: true, force: true }); for (const d of [FAKE, HOME]) mkdirSync(d, { recursive: true });
const here = p => new URL(p, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
writeFileSync(FAKE + '/claude.cmd', `@"${process.execPath}" "${here('./fake-claude.cjs')}" %*\r\n`);
writeFileSync(FAKE + '/codex.cmd', `@"${process.execPath}" "${here('./fake-codex.cjs')}" %*\r\n`);
writeFileSync(CLAUDE_OUT, ''); writeFileSync(CODEX_OUT, '');
const U = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555'];
const claudeFile = id => HOME + '/.claude/projects/proj/' + id + '.jsonl', codexFile = id => HOME + `/.codex/sessions/2026/12/17/rollout-2026-12-17T10-00-00-${id}.jsonl`;
for (const [i, k] of [[0, 'c'], [1, 'x'], [2, 'x'], [3, 'c'], [4, 'c']]) { const f = k === 'c' ? claudeFile(U[i]) : codexFile(U[i]); mkdirSync(f.replace(/[\\/][^\\/]+$/, ''), { recursive: true }); writeFileSync(f, '{}\n'); }
const lines = f => existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const claudeCalls = () => lines(CLAUDE_OUT), codexCalls = () => lines(CODEX_OUT), hooksFlat = configArgs().flatMap(s => ['-c', s]);
const same = p => String(p).toLowerCase().replace(/\\/g, '/');
const ENV = { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CLAUDE_OUT: CLAUDE_OUT, FAKE_CODEX_OUT: CODEX_OUT, TERMINAL_TEST_CODEX: FAKE + '/codex.cmd', TERMINAL_TEST_CLAUDE: FAKE + '/claude.cmd', TERMINAL_TEST_SKILLS_HOME: HOME };
delete process.env.NoDefaultCurrentDirectoryInExePath;
/* w1 and w2 are Claude windows, w3 a Codex window, w4 a Claude window with an entry of an older version (a Codex session saved as claude) */
const STATE = makeState(['w1', 'w2', 'w3', 'w4'], { dir: 'y', r: .5, a: { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'x', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } }), DATA = T + '/ud-lastkind'; for (const id of ['w1', 'w2', 'w4']) STATE.panes[id].kind = 'claude'; STATE.panes.w3.kind = 'codex';
let a = await launch({ dataDir: DATA, state: STATE, env: ENV }); await a.wait(1500); const UR = {}, TK = {};
for (const id of ['w1', 'w2', 'w3', 'w4']) { await ready(a, id); await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, id)).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); UR[id] = m[1]; TK[id] = m[2]; }
const claude = (id, ev, body) => fetch(UR[id] + ev, { method: 'POST', headers: { 'X-Terminal-Token': TK[id], 'X-Terminal-Program': 'claude' }, body: JSON.stringify(body) }), entry = id => JSON.parse(readFileSync(DATA + '/resume.json', 'utf8')).panes[id];
/* the real hook script of Codex, as Codex runs it */
const codex = (id, ev, sid) => spawnSync(process.execPath, [here('../codex-hook.js')], { input: JSON.stringify({ hook_event_name: ev, session_id: sid }), env: { ...process.env, TERMINAL_HOOK_URL: UR[id], TERMINAL_HOOK_TOKEN: TK[id] } });
await test('Codex started by hand in a Claude window is remembered as Codex, Claude in a Codex window as Claude, and the last one counts', async () => {
  await claude('w1', 'UserPromptSubmit', { session_id: U[0] }); await claude('w1', 'SessionEnd', { session_id: U[0] }); codex('w1', 'SessionStart', U[1]);
  codex('w2', 'SessionStart', U[2]); codex('w2', 'SessionEnd', U[2]); await claude('w2', 'UserPromptSubmit', { session_id: U[3] }); await claude('w3', 'StatusLine', { sessionId: U[4], model: 'x' }); await a.wait(400);
  equal(['w1', 'w2', 'w3'].map(id => [entry(id).kind, entry(id).session]), [['codex', U[1]], ['claude', U[3]], ['claude', U[4]]], 'remembered');
});
await quitApp(a); const j = JSON.parse(readFileSync(DATA + '/resume.json', 'utf8')); j.panes.w4 = { ...j.panes.w1, kind: 'claude', session: U[2] }; writeFileSync(DATA + '/resume.json', JSON.stringify(j));
a = await launch({ dataDir: DATA, clean: false, env: ENV }); await a.wait(2500);
await test('After the restart every window offers the program that ran there last, also with an entry of an older version', async () => {
  equal(await a.js('JSON.stringify(order.map(id => [panes[id].kind, panes[id].offer?.gone]))'), JSON.stringify([['codex', false], ['claude', false], ['claude', false], ['codex', false]]), 'kind and session'); equal(entry('w4').kind, 'codex', 'put right in the file');
});
await test('Continue starts exactly that program with its session, Start new too', async () => {
  const c = claudeCalls().length, x = codexCalls().length; await a.click('.pane[data-id="w1"] [data-cmd="resumeSession"]'); await a.click('.pane[data-id="w3"] [data-cmd="resumeSession"]'); await a.click('.pane[data-id="w4"] [data-cmd="freshSession"]'); check(await until(a, () => codexCalls().length >= x + 2 && claudeCalls().length > c, 15000), 'started: ' + (codexCalls().length - x) + ' ' + (claudeCalls().length - c));
  const k = codexCalls().slice(x).map(o => o.argv.filter(v => v !== '-c' && !v.startsWith('hooks.'))); equal(k.sort((p, q) => q.length - p.length), [['resume', U[1]], []], 'codex'); equal(claudeCalls().at(-1).argv.slice(2), ['--resume', U[4]], 'claude');
});
await test('Whose session it is: only a file that is surely there and surely not at the other one changes the kind', () => {
  const o = { home: HOME, env: {} }, kind = (kind, session) => R.trueKind({ kind, session }, o); equal([kind('claude', U[1]), kind('codex', U[0]), kind('claude', U[0]), kind('codex', U[1]), kind('claude', '99999999-9999-4999-8999-999999999999'), kind('opencode', 'ses_abcdefghijkl')], ['codex', 'claude', 'claude', 'codex', 'claude', 'opencode'], 'kinds');
});
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a);
finish();

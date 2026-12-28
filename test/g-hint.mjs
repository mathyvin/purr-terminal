/* Test group: hints for a program that is working, and stopping it (teamwork.js). The stand-in (fake-agent.cjs) behaves as measured with Claude Code 2.1.358, Codex 0.180.0 and OpenCode 2.6.7. Runs alone with: npm test -- hint */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, text, ready, command, focusPane, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { ERRORS } = rq('../control.js'), here = p => new URL(p, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const FAKE = T + '/hint-fake', OUT = FAKE + '/out.jsonl', UD = T + '/ud-hint'; mkdirSync(FAKE, { recursive: true }); writeFileSync(OUT, ''); const SCRIPT = FAKE + '/my start.cmd';
for (const k of ['claude', 'codex', 'opencode']) writeFileSync(`${FAKE}/${k}.cmd`, `@if "%1"=="--version" (echo ${k} v2.6.7& exit /b 0)\r\n@"${process.execPath}" "${here('./fake-agent.cjs')}" ${k} %*\r\n`);
writeFileSync(SCRIPT, `@set FROM_SCRIPT=1\r\n@"${FAKE.replace(/\//g, '\\')}\\opencode.cmd" --standalone --from-script\r\n`);
const log = () => readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), got = id => log().filter(x => x.id === id && x.got !== undefined).map(x => x.got), low = p => String(p).toLowerCase().replace(/\\/g, '/');
/* w1 asks. w2 Claude, w3 a plain terminal, w4 Codex, w5 OpenCode */
const STATE = makeState(['w1', 'w2', 'w3', 'w4', 'w5'], { dir: 'y', r: .5, a: { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'x', r: .34, a: { id: 'w3' }, b: { dir: 'x', r: .5, a: { id: 'w4' }, b: { id: 'w5' } } } });
STATE.panes.w2.kind = 'claude'; STATE.panes.w4.kind = 'codex'; STATE.panes.w5.kind = 'opencode'; STATE.panes.w1.label = 'Lead';
const own = JSON.stringify({ permissions: [{ action: 'edit', resource: '*', effect: 'deny' }], plugins: ['mine'], mcp: { servers: { other: { type: 'remote', url: 'http://x' } } } });
const ENV = { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_AGENT_OUT: OUT, TERMINAL_TEST_CLAUDE: FAKE + '/claude.cmd', TERMINAL_TEST_CODEX: FAKE + '/codex.cmd', TERMINAL_TEST_OPENCODE: FAKE + '/opencode.cmd', TERMINAL_TEST_SCRIPT: SCRIPT, OPENCODE_CONFIG_CONTENT: own, TERMINAL_TEST_TEAM: JSON.stringify({ typing: 800, ready: 2500, no: 3000, start: 3000, ask: 6000, stop: 5000, settle: 700, again: 1000 }) };
const a = await launch({ dataDir: UD, state: STATE, env: ENV }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w3');
const TK = {}; let BASE = ''; for (const id of ['w1', 'w3']) { await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, id)).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK[id] = m[2]; }
let n = 0; const call = async (name, args = {}, id = 'w1') => { const r = (await (await fetch(`${BASE}/m/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Terminal-Token': TK[id] }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) })).json()).result; return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
const asked = () => a.js('document.querySelector("#ask").open'), question = () => until(a, asked, 9000), answer = yes => a.click(`#ask [data-answer="${yes ? 'yes' : 'no'}"]`), state = id => a.js(`panes.${id}.state`);
const send = async (window, task, yes, from) => { const p = call('send_task', { window, task }, from); if (yes !== undefined) { check(await question(), 'no question'); await answer(yes); } return p; };
const idle = id => until(a, async () => ['done', 'ready'].includes(await state(id)), 9000);

await test('The programs are up', async () => check(await until(a, () => log().filter(x => x.start).length >= 3), 'started: ' + JSON.stringify(log())));
const some = (id, k) => log().filter(x => x.id === id && x[k] !== undefined), yes = async p => { if (await until(a, asked, 2500)) await answer(true); return p; };
for (const [id, who] of [['w2', 'Claude Code'], ['w4', 'Codex'], ['w5', 'OpenCode']]) {
  await test(`${who}: a hint arrives while it works, once, with its sender, and waiting covers the work that follows`, async () => {
    equal((await yes(call('send_task', { window: id, task: 'SLOW one' }))).started, true, 'task'); const k = some(id, 'hint').length, t = some(id, 'took').length, r = await call('send_hint', { window: id, hint: 'use the\nother file' });
    equal([r.sent, r.confirmed], [true, who !== 'Codex'], 'answer: ' + JSON.stringify(r)); const h = some(id, 'hint').slice(k); equal(h.length, 1, 'once'); check(/^\[Hint from the window "Lead", sent through Purr\]\s+use the\s+other file$/.test(h[0].hint), h[0].hint);
    const w = await call('wait_for_window', { window: id, seconds: 20 }); equal([w.finished, w.answer, some(id, 'took').length - t], [true, 'answer to ' + h[0].hint.length, 1], 'the answer after the hint, not the one before: ' + JSON.stringify(w));
  });
  await test(`${who}: stopped in the middle, no Esc too many, and the next task arrives clean`, async () => {
    const e = some(id, 'escAtRest').length, k = some(id, 'stopped').length; await call('send_task', { window: id, task: 'LONG two' }); await a.wait(400); const r = await call('stop_window', { window: id }); equal([r.stopped, await state(id)], [true, 'ready'], JSON.stringify(r)); equal(some(id, 'stopped').length - k, 1, 'stopped once');
    equal((await call('stop_window', { window: id })).stopped, false, 'nothing left to stop'); equal(some(id, 'escAtRest').length, e, 'Esc into a program at rest'); equal((await call('send_hint', { window: id, hint: 'x' })).error, ERRORS.idle, 'no hint for a program at rest');
    equal((await call('send_task', { window: id, task: 'three' })).started, true, 'next task'); check(/Purr\]\s+three$/.test(got(id).at(-1)) && !got(id).at(-1).includes('LONG'), 'old text in it: ' + got(id).at(-1)); await idle(id);
  });
  await test(`${who}: with a waiting hint it would go on after the first stop, so it is stopped again`, async () => {
    const k = some(id, 'stopped').length, e = some(id, 'escAtRest').length; await call('send_task', { window: id, task: 'LONG four' }); await call('send_hint', { window: id, hint: 'more' }); const r = await call('stop_window', { window: id }); equal(r.stopped, true, JSON.stringify(r)); equal([some(id, 'stopped').length - k, some(id, 'escAtRest').length - e], [2, 0], 'both, and no Esc more'); await a.wait(1800); check(!/esc (to )?interrupt/.test((await text(a, id)).trimEnd().split('\n').at(-1)), 'still working');
  });
}
await test('Neither a hint nor Esc goes into an open approval or beside the typing of the user', async () => {
  await call('send_task', { window: 'w2', task: 'ASK' }); check(await until(a, async () => await state('w2') === 'waiting'), 'approval'); const k = log().filter(x => x.id === 'w2').length; for (const [n, x] of [['send_hint', { hint: 'yes' }], ['stop_window', {}]]) equal((await call(n, { window: 'w2', ...x })).error, ERRORS.approval, n); await a.wait(500); equal(log().filter(x => x.id === 'w2').length, k, 'something arrived'); await focusPane(a, 'w2'); await a.wait(1400); await a.press('Enter'); await idle('w2'); await a.wait(1000);
  await call('send_task', { window: 'w2', task: 'LONG five' }); await focusPane(a, 'w2'); await a.type('my own'); for (const [n, x] of [['send_hint', { hint: 'z' }], ['stop_window', {}]]) equal((await call(n, { window: 'w2', ...x })).error, ERRORS.typing, n); await a.wait(1000); equal((await call('send_hint', { window: 'w2', hint: 'z' })).error, ERRORS.typing, 'unsent text'); for (let i = 0; i < 6; i++) await a.press('Backspace'); await a.wait(1000); equal((await call('stop_window', { window: 'w2' })).stopped, true, 'afterwards');
});
await test('A program that does not react to Esc: said as it is', async () => { await call('send_task', { window: 'w4', task: 'STUBBORN' }); equal((await call('stop_window', { window: 'w4' })).error, ERRORS.stuck, 'answer'); await until(a, async () => await state('w4') === 'done', 15000); });
await test('Hints and stopping need the yes of the user too, and a plain terminal gets neither', async () => { for (const [n, x] of [['send_hint', { hint: 'x' }], ['stop_window', {}]]) equal((await call(n, { window: 'w3', ...x })).error, ERRORS.noAgent, n); await yes(call('send_task', { window: 'w5', task: 'SLOW' })); const k = some('w5', 'stopped').length, p = call('stop_window', { window: 'w5' }, 'w3'); check(await question(), 'question'); await answer(false); equal([(await p).error, some('w5', 'stopped').length], [ERRORS.denied, k], 'no'); await idle('w5'); });
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a);
finish();

/* Test group: windows that work together (teamwork.js) and OpenCode as a kind of window (opencode.js). The programs are stand-ins that report like the real ones (fake-agent.cjs). Runs alone with: npm test -- team */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, text, ready, command, focusPane, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { ERRORS } = rq('../control.js'), { openCodeConfig, checkScript } = rq('../opencode.js'), { HookServer } = rq('../hooks.js'), here = p => new URL(p, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const FAKE = T + '/team-fake', OUT = FAKE + '/out.jsonl', UD = T + '/ud-team'; mkdirSync(FAKE, { recursive: true }); writeFileSync(OUT, ''); const SCRIPT = FAKE + '/my start.cmd';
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

await test('The programs are up; OpenCode gets the settings of Purr on top of the own ones, and its own server', async () => {
  check(await until(a, () => log().filter(x => x.start).length >= 3), 'started: ' + JSON.stringify(log())); const o = log().find(x => x.kind === 'opencode'), c = JSON.parse(o.content); equal(o.start, ['--standalone'], 'arguments');
  equal(c.permissions, [{ action: 'edit', resource: '*', effect: 'deny' }, { action: 'purr_*', resource: '*', effect: 'allow' }], 'what the user forbids stays'); equal([c.plugins[0], c.plugins.length, Object.keys(c.mcp.servers)], ['mine', 2, ['other', 'purr']], 'plugins and servers');
  equal(c.mcp.servers.purr.url, BASE + '/m/w5', 'address'); check(!/[0-9a-f]{48}/.test(o.content), 'token in the settings'); const dir = decodeURIComponent(new URL(c.plugins[1]).pathname).slice(1); check(existsSync(dir + '/index.mjs') && existsSync(dir + '/package.json'), 'plugin folder'); equal(await state('w5'), 'ready', 'state');
});
await test('The first task asks the user, with both names and the task, and the focus is on no; allowed, it arrives with its sender', async () => {
  const p = call('send_task', { window: 'w2', task: 'Check the\nREADME' }); check(await question(), 'question'); const t = await a.js('document.querySelector("#ask").innerText'); for (const x of ['Lead', 'Claude', 'README', say('team.yes')]) check(t.includes(x), x + ' is missing: ' + t); equal(await a.js('document.activeElement.dataset.answer'), 'no', 'focus'); equal(got('w2'), [], 'nothing before the answer');
  await answer(true); equal(await p, { started: true, window: 'w2' }, 'answer'); const g = got('w2'); equal(g.length, 1, 'once'); check(/^\[Task from the window "Lead", sent through Purr\]\s+Check the\s+README$/.test(g[0]), g[0]);
  const r = await call('wait_for_window', { window: 'w2', seconds: 10 }); equal([r.finished, r.answer], [true, 'answer to ' + g[0].length], 'result');
});
await test('The yes counts for this pair and direction: no second question, but one for another window', async () => {
  equal((await send('w2', 'again')).started, true, 'second task'); equal(await asked(), false, 'asked again'); await idle('w2'); const p = call('send_task', { window: 'w5', task: 'x' }); check(await question(), 'the other window'); await answer(true); equal((await p).started, true, 'opencode'); check(await idle('w5'), 'done');
  const back = call('read_window', { window: 'w1' }, 'w3'); check(await question(), 'another direction'); await answer(false); equal((await back).error, ERRORS.denied, 'no');
});
await test('No means no: refused at once for a while, without another question', async () => {
  equal(await send('w1', 'x', undefined, 'w3'), { error: ERRORS.noAgent }, 'a plain terminal takes no task'); equal((await call('read_window', { window: 'w1' }, 'w3')).error, ERRORS.denied, 'still no'); equal(await asked(), false, 'asked again');
});
await test('Codex says nothing before its first task: it is known to be ready because it has connected and nobody has typed', async () => {
  equal(await state('w4'), 'unknown', 'state'); equal((await send('w4', 'first', true)).started, true, 'first task'); check(await idle('w4'), 'done'); equal(got('w4').length, 1, 'arrived');
});
await test('While it works, or while an approval is open, nothing is written into it, and Enter never answers the approval', async () => {
  await send('w2', 'SLOW'); equal((await call('send_task', { window: 'w2', task: 'y' })).error, ERRORS.busy, 'busy'); const early = await call('wait_for_window', { window: 'w2', seconds: 1 }); equal([early.finished, early.state, 'answer' in early], [false, 'working', false], 'not finished'); await idle('w2');
  await send('w2', 'ASK'); check(await until(a, async () => await state('w2') === 'waiting'), 'approval'); const k = got('w2').length; equal((await call('send_task', { window: 'w2', task: 'yes' })).error, ERRORS.approval, 'refused'); await a.wait(600); check(!log().some(x => x.approved), 'approved by a task'); equal(got('w2').length, k, 'text');
  check((await call('wait_for_window', { window: 'w2', seconds: 1 })).state.startsWith('waits for the user'), 'said'); await focusPane(a, 'w2'); await a.wait(1400); await a.press('Enter'); check(await until(a, () => log().some(x => x.approved)), 'the user can'); equal((await call('wait_for_window', { window: 'w2', seconds: 5 })).answer, 'after approval', 'answer');
});
await test('What the user has typed and not sent stays alone', async () => {
  await focusPane(a, 'w2'); await a.type('half a sen'); await a.wait(1000); const k = got('w2').length; equal((await call('send_task', { window: 'w2', task: 'z' })).error, ERRORS.typing, 'refused'); equal(got('w2').length, k, 'nothing sent'); for (let i = 0; i < 10; i++) await a.press('Backspace'); await a.wait(1000); equal((await send('w2', 'now')).started, true, 'empty again'); await idle('w2');
});
await test('A text cannot press keys, and a command at the beginning stays text', async () => {
  await send('w2', '!calc \u001b[201~\r\u0003/clear'); const g = got('w2').at(-1); check(g.startsWith('[Task from') && g.includes('!calc') && g.includes('/clear') && !/[\u0003\u001b]/.test(g), JSON.stringify(g)); await idle('w2');
  for (const [args, e] of [[{ window: 'w2', task: ' \n ' }, ERRORS.empty], [{ window: 'w1', task: 'x' }, ERRORS.self], [{ window: 'w77', task: 'x' }, ERRORS.window]]) equal((await call('send_task', args)).error, e, JSON.stringify(args)); check((await call('send_task', { window: 'w2', task: 'x'.repeat(20001) })).error, 'too long'); check((await call('wait_for_window', { window: 'w2', seconds: 9999 })).error, 'too long a wait');
});
await test('read_window: also a plain terminal, after the question', async () => { await command(a, 'w3', 'echo "marker-$(40+2)"'); const p = call('read_window', { window: 'w3' }); check(await question(), 'question'); await answer(true); const r = await p; check(r.screen?.includes('marker-42'), 'screen: ' + JSON.stringify(r)); equal((await call('send_task', { window: 'w3', task: 'dir' })).error, ERRORS.noAgent, 'but no task'); });
await test('A program that is gone (crash): the text does not land in the shell', async () => {
  await focusPane(a, 'w2'); await a.press('c', 'C'); check(await until(a, async () => /PS [^\n]*> ?$/.test((await text(a, 'w2')).trimEnd() + ' ')), 'prompt'); await a.wait(1200); equal((await call('send_task', { window: 'w2', task: 'echo LANDED' })).error, ERRORS.noAgent, 'refused'); check(!(await text(a, 'w2')).includes('LANDED'), 'in the shell');
});
await test('Nobody answers the question: that is no no, and the question goes away', async () => { const id = (await call('open_window', { kind: 'claude' })).window; check(id, 'opened'); await until(a, () => log().some(x => x.id === id)); const p = call('read_window', { window: id }); check(await question(), 'question'); equal((await p).error, ERRORS.noAnswer, 'answer'); equal(await asked(), false, 'closed'); await a.js(`closePane('${id}', true); 0`); await a.wait(500); });
await test('Switched off: the pairs are forgotten, a waiting call ends', async () => {
  await send('w5', 'SLOW'); const p = call('wait_for_window', { window: 'w5', seconds: 20 }); await a.wait(400); await a.js('updateSettings({ agentControl: false })'); equal((await p).error, ERRORS.off, 'the waiting call'); equal((await call('send_task', { window: 'w5', task: 'x' })).error, ERRORS.off, 'a new one'); await a.js('updateSettings({ agentControl: true })'); await idle('w5');
  const q = call('send_task', { window: 'w5', task: 'x' }); check(await question(), 'asks again'); await answer(true); equal((await q).started, true, 'works again'); await idle('w5');
});
await test('The start script of the user: chosen in the dialog, run in the folder of the window, with the reports of Purr', async () => {
  await a.js("openNewDialog('w5'); 0"); await a.wait(400); const t = await a.js('document.querySelector("#newDialog").innerText'); check(t.includes(say('open.hint.plain')), 'row'); await a.click('#newDialog [data-open="choose"]'); check(await until(a, async () => (await a.js('document.querySelector("#newDialog").innerText')).includes('my start.cmd')), 'name'); await a.js('document.querySelector("#newDialog").close()');
  const k = log().length, id = (await call('open_window', { kind: 'opencode', folder: FOLDER })).window; check(await until(a, () => log().slice(k).some(x => x.id === id && x.start)), 'started'); const s = log().slice(k).find(x => x.id === id); equal(s.start, ['--standalone', '--from-script'], 'through the script'); equal(low(s.cwd), low(FOLDER), 'folder'); check(s.content.includes('/m/' + id), 'settings of the window'); check(await until(a, async () => await state(id) === 'ready'), 'state');
  equal(await a.js(`bridge.resumeOffer('w99', 'opencode')`), { at: 0, gone: true, script: true }, 'after a restart it waits'); await a.js('bridge.openCodeReset()'); equal(checkScript(FAKE + '/out.jsonl'), '', 'another file'); equal(checkScript('//server/x.cmd'), '', 'network');
});
await test('A subcommand of opencode stays as typed and gets only the own settings', async () => { await command(a, 'w3', 'opencode run hi', 1500); const s = log().filter(x => x.id === 'w3').at(-1); equal([s.start, s.content], [['run', 'hi'], own], 'as typed'); });
await test('A task that Claude Code reports in its tag for pasted text is known as one (no tips about it)', () => { const { HEAD } = rq('../teamwork.js'), h = '[Task from the window "Lead", sent through Purr]\n\nx'; equal([h, h.replace('Task', 'Hint'), '\n\n<pasted_content id="7206">\n' + h, 'see ' + h].map(x => HEAD.test(x)), [true, true, true, false], 'heads'); });
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a);

await test('Codex typed by hand into a plain terminal, without reports: after an Enter of the user nobody knows its state, so nothing is sent', async () => {
  const S = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }); writeFileSync(OUT, ''); const b = await launch({ dataDir: UD + '-c', state: S, env: { ...ENV, FAKE_CODEX_SILENT: '1' } });
  try {
    await ready(b, 'w1'); await ready(b, 'w2'); await command(b, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(b, 'w1')).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK.w1 = m[2];
    await command(b, 'w2', 'codex', 2500); await command(b, 'w2', 'do it'); equal(await b.js('panes.w2.state'), 'ready', 'what Purr shows'); await b.wait(1000); equal((await call('send_task', { window: 'w2', task: 'x' })).error, ERRORS.silent, 'refused'); equal(got('w2'), ['do it'], 'only the user');
  } finally { await quitApp(b); }
});
/* One window that asks (w1) and an OpenCode (w2) that behaves in a certain way at its start */
const withOpenCode = async (how, fn) => {
  const S = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }); S.panes.w2.kind = 'opencode'; writeFileSync(OUT, ''); const b = await launch({ dataDir: UD + '-' + how, state: S, env: { ...ENV, FAKE_OPENCODE: how, TERMINAL_TEST_TEAM: JSON.stringify({ typing: 800, ready: 2500, boot: 12000, arrive: 1500, again: 800, start: 4000, ask: 6000 }) } });
  try {
    await ready(b, 'w1'); await command(b, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(b, 'w1')).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK.w1 = m[2]; check(await until(b, () => log().some(x => x.start)), 'started');
    const p = call('send_task', { window: 'w2', task: 'first\ntask' }); check(await until(b, () => b.js('document.querySelector("#ask").open'), 15000), 'question'); await b.click('#ask [data-answer="yes"]'); await fn(await p, b);
  } finally { await quitApp(b); }
};
await test('OpenCode that has connected but shows no input yet: the task waits for the input and arrives once', () => withOpenCode('slow', r => { equal(r, { started: true, window: 'w2' }, 'answer'); equal([log().filter(x => x.dropped !== undefined), got('w2').length], [[], 1], 'nothing lost, once'); }));
await test('OpenCode that does not take the text: said as it is, and no Enter', () => withOpenCode('never', r => { equal(r, { error: ERRORS.lost }, 'answer'); check(!log().some(x => /^\r/.test(x.dropped || '')), 'Enter'); }));
await test('OpenCode that ignores the first Enter: one more, because the text still stands there', () => withOpenCode('deaf', r => { equal(r, { started: true, window: 'w2' }, 'answer'); equal([log().filter(x => x.deaf).length, got('w2').length], [1, 1], 'once'); }));
await test('A program that failed and is gone leaves no error behind, and the header names the program that really runs', async () => {
  const S = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }); S.panes.w2.kind = 'claude'; writeFileSync(OUT, ''); const b = await launch({ dataDir: UD + '-e', state: S, env: ENV }), st = () => b.js('panes.w2.state'), kind = () => b.js('(k => k.hidden ? "" : k.textContent)(el.w2.querySelector(".kind"))'), pic = () => b.js('el.w2.querySelector("canvas.pixel").toDataURL()');
  try {
    await ready(b, 'w1'); check(await until(b, () => log().some(x => x.start)), 'started'); await b.wait(800); const calm = await pic(); await focusPane(b, 'w2'); await b.type('ERROR'); await b.press('Enter'); check(await until(b, async () => await st() === 'error'), 'error'); await b.wait(900); check(await pic() !== calm, 'the picture shows the error');
    await b.press('c', 'C'); check(await until(b, async () => await st() === 'ready'), 'state after the end: ' + await st()); await b.wait(900); equal(await pic(), calm, 'the picture is whole again');
    await command(b, 'w2', 'codex', 1500); check(await until(b, async () => await kind() === 'Codex'), 'name: ' + await kind()); equal(await st(), 'ready', 'no old error in Codex'); await b.press('c', 'C'); check(await until(b, async () => await kind() === ''), 'back to the kind of the window: ' + await kind());
  } finally { await quitApp(b); }
});
await test('A question at the start (trust, update) and a Codex that does not report get no Enter', async () => {
  const S = makeState(['w1', 'w2', 'w3'], { dir: 'x', r: .34, a: { id: 'w1' }, b: { dir: 'x', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } }); S.panes.w2.kind = 'claude'; S.panes.w3.kind = 'codex'; writeFileSync(OUT, '');
  const b = await launch({ dataDir: UD + '-b', state: S, env: { ...ENV, FAKE_CLAUDE_START: 'question', FAKE_CODEX_SILENT: '1' } });
  try {
    await ready(b, 'w1'); await command(b, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(b, 'w1')).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK.w1 = m[2]; check(await until(b, () => log().filter(x => x.start).length === 2), 'started');
    equal((await call('send_task', { window: 'w2', task: 'x' })).error, ERRORS.noAgent, 'question open'); check(!log().some(x => x.answered), 'the question was answered');
    const p = call('send_task', { window: 'w3', task: 'x' }); check(await until(b, () => b.js('document.querySelector("#ask").open')), 'question'); await b.click('#ask [data-answer="yes"]'); equal((await p).started, null, 'not reported'); equal((await call('send_task', { window: 'w3', task: 'y' })).error, ERRORS.silent, 'no second one'); equal(got('w3').length, 1, 'one text');
  } finally { await quitApp(b); }
});
await test('The title of OpenCode: without its short name in front, and none for its plain name', () => { const { topicFromTitle } = rq('../topic.js'); equal([topicFromTitle('OC | Fix the login'), topicFromTitle('OpenCode'), topicFromTitle('OCR | x')], ['Fix the login', null, 'OCR | x'], 'titles'); });
await test('Settings for OpenCode: unreadable own ones stay untouched, control off means no server', () => { equal(openCodeConfig({ plugin: 'C:/p', control: 'x', own: '{ // no' }), null, 'unreadable'); const o = JSON.parse(openCodeConfig({ plugin: 'C:/p', control: '', own: '' })); equal([Object.keys(o), o.plugins.length], [['plugins'], 1], 'only the plugin'); });
await test('The plugin: states, approval, subagent, answer, and never what the user wrote', async () => {
  const seen = [], h = new HookServer(T + '/team-hooks', () => {}); await h.start(); h.register('w1', FOLDER, 'opencode'); h.onEvent = (_i, e, d) => seen.push([e, h.stateOf('w1').state, d]); process.env.TERMINAL_HOOK_URL = `${h.base}/h/w1/`; process.env.TERMINAL_HOOK_TOKEN = h.tokenOf('w1'); writeFileSync(FAKE + '/plugin.mjs', readFileSync(here('../opencode-plugin.js'), 'utf8'));
  const S = 'ses_d4d96e903ffeWeU38C0o3DWAa6', C = 'ses_child00000000000', ev = (type, data) => ({ type, data }), list = [ev('session.created', { sessionID: S }), ev('session.inbox.enqueued', { sessionID: S, item: { payload: { text: 'PRIVATE' } } }), ev('session.execution.started', { sessionID: S }), ev('session.step.started', { sessionID: S, model: { id: 'qwen' } }), ev('session.created', { sessionID: C, parentID: S }), ev('session.execution.started', { sessionID: C }),
    ev('permission.asked', { sessionID: C, id: 'p1' }), ev('session.text.ended', { sessionID: C, text: 'child' }), ev('permission.replied', { sessionID: C, requestID: 'p1' }), ev('session.execution.succeeded', { sessionID: C }), ev('session.tool.input.started', { sessionID: S, id: 't1', name: 'read' }), ev('session.tool.called', { sessionID: S, id: 't1', input: { path: 'PRIVATE' } }), ev('session.tool.failed', { sessionID: S, id: 't1', error: { message: 'PRIVATE' } }), ev('session.tool.input.started', { sessionID: S, id: 't2', name: 'shell' }), ev('session.tool.called', { sessionID: S, id: 't2', input: {} }), ev('session.tool.success', { sessionID: S, id: 't2', metadata: { exit: 1 } }), ev('session.text.delta', { sessionID: S, delta: 'PRIVATE' }), ev('session.step.ended', { sessionID: S, tokens: { input: 900, output: 50, reasoning: 0, cache: { read: 50, write: 0 } } }), ev('session.step.ended', { sessionID: S, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } }),
    ev('form.created', { form: { id: 'f1', sessionID: S } }), ev('form.replied', { sessionID: S, id: 'f1' }), ev('session.text.ended', { sessionID: S, text: 'the answer' }), ev('session.execution.succeeded', { sessionID: S }), ev('server.x', null)];
  const plugin = (await import('file:///' + FAKE + '/plugin.mjs')).default, states = []; h.onChange = (_i, s) => states.push(s.state + (s.agents.length ? '+' : ''));
  plugin.setup({ event: { async *subscribe() { yield* list; } } }); check(await until({ wait: ms => new Promise(r => setTimeout(r, ms)) }, () => seen.some(x => x[0] === 'Stop')), 'reported: ' + JSON.stringify(seen.map(x => x[0]))); equal(states, ['ready', 'working', 'working+', 'waiting+', 'working+', 'working', 'waiting', 'working', 'done'], 'states');
  equal(h.inboxOf('w1'), 1, 'a text arrived'); equal([h.answerOf('w1'), h.values.get('w1').model, h.sessionOf.get('w1')], ['the answer', 'qwen', S], 'answer, model, session'); check(!JSON.stringify(seen).includes('PRIVATE'), 'the text of the user'); const w = h.watch.status('w1'); equal([w.tool_calls, w.failed_calls, w.last_tools, w.context_tokens], [2, 2, ['read (failed)', 'shell (failed)'], 1000], 'for the watch; a step without numbers changes nothing'); h.close(); for (const k of ['TERMINAL_HOOK_URL', 'TERMINAL_HOOK_TOKEN']) delete process.env[k];
});
finish();

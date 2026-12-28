/* Test group: Claude Code and Codex control the windows (control.js, ui/agents.js). The calls are made over HTTP like the programs make them; the programs themselves are stand-ins. Runs alone with: npm test -- control */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, FOLDER2, test, equal, check, makeState, quitApp, text, ready, command, focusPane, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { TOOLS, ERRORS, checkFolder } = rq('../control.js'), here = p => new URL(p, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const FAKE = T + '/control-fake', COUT = FAKE + '/claude.jsonl', XOUT = FAKE + '/codex.jsonl'; mkdirSync(FAKE, { recursive: true }); writeFileSync(COUT, ''); writeFileSync(XOUT, '');
writeFileSync(FAKE + '/claude.cmd', `@"${process.execPath}" "${here('./fake-claude.cjs')}" %*\r\n`); writeFileSync(FAKE + '/codex.cmd', `@"${process.execPath}" "${here('./fake-codex.cjs')}" %*\r\n`);
const calls = f => readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), low = p => String(p).toLowerCase().replace(/\\/g, '/');
const STATE = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }); STATE.panes.w1.kind = 'claude';
const a = await launch({ dataDir: T + '/ud-control', state: STATE, env: { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CLAUDE_OUT: COUT, FAKE_CODEX_OUT: XOUT, TERMINAL_TEST_CLAUDE: FAKE + '/claude.cmd', TERMINAL_TEST_CODEX: 'none' } });
await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w2');
const TK = {}; let BASE = '';
for (const id of ['w1', 'w2']) { await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const flat = (await text(a, id)).replace(/\n/g, ''), m = flat.match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK[id] = m[2]; }
const http = (id, body, o = {}) => fetch(`${BASE}/m/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Terminal-Token': TK[id], ...o.headers }, body: typeof body === 'string' ? body : JSON.stringify(body), ...(o.method ? { method: o.method, body: undefined } : {}) });
let n = 0; const rpc = async (method, params, id = 'w1') => (await http(id, { jsonrpc: '2.0', id: ++n, method, params })).json();
const call = async (name, args = {}, id = 'w1') => { const r = (await rpc('tools/call', { name, arguments: args }, id)).result; return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
const order = () => a.js('order'), pause = () => a.wait(3200); /* longer than the 3 s after a key */

await test('The programs get the server for their one start: address of the window in a file, the token only by its name', async () => {
  const c = calls(COUT)[0]; equal(c.control.length, 1, 'one argument'); const file = c.control[0].slice('--mcp-config='.length), j = JSON.parse(readFileSync(file, 'utf8')); equal(j.mcpServers.purr.url, BASE + '/m/w1', 'address'); equal(j.mcpServers.purr.timeout, 3900000, 'time to wait for another window'); check(!readFileSync(file, 'utf8').includes(TK.w1), 'token in the file');
  equal(JSON.parse(readFileSync(file.replace('.control', ''), 'utf8')).permissions, { allow: ['mcp__purr__*'] }, 'only the tools of Purr are allowed');
  await command(a, 'w2', 'codex', 1500); const x = calls(XOUT).at(-1); equal(x.control.length, 1, 'codex'); check(x.control[0].includes(BASE + '/m/w2') && !x.control[0].includes(TK.w2), 'codex: ' + x.control[0]);
  await command(a, 'w2', 'codex exec hi', 1500); equal(calls(XOUT).at(-1).control, [], 'a subcommand stays as typed'); await command(a, 'w2', 'claude auth status', 1500); equal(calls(COUT).at(-1).control, [], 'the sign-in too');
});
await test('Protocol: handshake, notification, list of tools, unknown method, broken text', async () => {
  const i = (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result; equal([i.protocolVersion, i.serverInfo.name], ['2025-06-18', 'purr'], 'handshake'); equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25', 'unknown version');
  const r = await http('w1', { jsonrpc: '2.0', method: 'notifications/initialized' }); equal([r.status, await r.text()], [202, ''], 'notification'); equal((await rpc('tools/list')).result.tools.map(t => t.name), ['list_windows', 'open_window', 'focus_window', 'rename_window', 'arrange_windows', 'send_task', 'send_hint', 'stop_window', 'wait_for_window', 'supervise_window', 'window_status', 'read_window'], 'tools');
  equal((await rpc('nope')).error.code, -32601, 'method'); equal((await http('w1', '{')).status, 400, 'broken'); equal((await http('w1', '', { method: 'GET' })).status, 405, 'no stream');
});
await test('Without the token, or with the one of another window, nothing gets in', async () => {
  for (const t of ['', 'x', TK.w2]) equal((await http('w1', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { headers: { 'X-Terminal-Token': t } })).status, 403, 'token ' + t.slice(0, 4));
});
await test('list_windows: every window with its folder and state, the own one is marked', async () => {
  const { windows: w } = await call('list_windows', {}, 'w2'); equal(w.map(x => [x.id, x.kind, x.you === true]), [['w1', 'claude', false], ['w2', 'terminal', true]], 'windows'); equal(low(w[0].folder), low(FOLDER), 'folder');
});
await test('open_window: beside the caller, in the right folder and with its name, and what the user types stays in the old window', async () => {
  check(await until(a, async () => /PS [^\n]*>$/.test((await text(a, 'w1')).trimEnd())), 'prompt'); await focusPane(a, 'w1'); await a.type('ab'); const p = call('open_window', { folder: FOLDER2, name: 'Tests', place: 'below' }); await a.type('cdefgh', 60); const r = await p; equal([r.window, r.kind], ['w3', 'terminal'], 'answer'); equal(await a.js('active'), 'w1', 'focus'); await a.type('ij'); await ready(a, 'w3');
  check(/> ?abcdefghij$/.test((await text(a, 'w1')).replace(/\n/g, '').trimEnd()), 'the typed text: ' + (await text(a, 'w1')).slice(-120)); check(!/[a-j]{2}$/.test((await text(a, 'w3')).trimEnd()), 'keys in the new window'); await a.press('c', 'C');
  equal([low(await a.js('panes.w3.folder')), await a.js('panes.w3.label')], [low(FOLDER2), 'Tests'], 'folder and name'); const [y1, y3, x1, x3] = await a.js('[rects.w1.y, rects.w3.y, rects.w1.x, rects.w3.x]'); check(y3 > y1 && x1 === x3, 'below'); check((await a.js('document.querySelector("#toast").textContent')).length > 5, 'note');
});
await test('open_window: refused for a missing folder, a network path, a program that is not installed, a wrong side, an unknown argument', async () => {
  const before = await order(); for (const [args, e] of [[{ folder: T + '/nope' }, ERRORS.folder], [{ folder: '//server/share' }, ERRORS.folder], [{ folder: '\\\\?\\C:\\' }, ERRORS.folder], [{ kind: 'codex' }, ERRORS.kind], [{ beside: 'w99' }, ERRORS.window], [{ beside: 'w1"]' }, ERRORS.window]]) equal((await call('open_window', args)).error, e, JSON.stringify(args));
  for (const args of [{ place: 'middle' }, { kind: 'cmd' }, { command: 'calc' }, { mode: 'free' }, { folder: 5 }]) check((await call('open_window', args)).error, 'accepted: ' + JSON.stringify(args)); equal(await order(), before, 'windows'); check(checkFolder('..', FOLDER, T), 'a relative folder');
});
await test('open_window with claude: starts it in the normal approval mode, without any text', async () => {
  const k = calls(COUT).length, r = await call('open_window', { kind: 'claude' }); check(r.window, 'opened: ' + JSON.stringify(r)); check(await until(a, () => calls(COUT).length > k), 'started'); equal(calls(COUT).at(-1).argv.length, 2, 'only --settings'); equal(low(calls(COUT).at(-1).cwd), low(FOLDER), 'the folder of the caller');
});
await test('focus_window: refused while the user types or a dialog is open, works afterwards, also for a hidden window', async () => {
  await focusPane(a, 'w1'); await a.press('a'); equal((await call('focus_window', { window: 'w2' })).error, ERRORS.typing, 'typing'); equal(await a.js('active'), 'w1', 'stays'); await a.press('Backspace'); await pause();
  await a.js('openPalette(); 0'); equal((await call('focus_window', { window: 'w2' })).error, ERRORS.typing, 'dialog'); await a.js('document.querySelector("#palette").close()'); await a.wait(200);
  await a.js("hidePane('w2'); 0"); equal((await call('list_windows')).windows.find(w => w.id === 'w2').hidden, true, 'hidden'); equal(await call('focus_window', { window: 'w2' }), { done: true }, 'focus'); equal([await a.js('active'), await a.js("isHidden('w2')")], ['w2', false], 'shown');
});
await test('rename_window and arrange_windows', async () => {
  await call('rename_window', { name: 'Server\u001b[31m  <b>' }); const l = await a.js('panes.w1.label'); check(l.startsWith('Server') && !/[\u0000-\u001f]/.test(l), 'cleaned: ' + JSON.stringify(l)); check(!(await a.js(`!!document.querySelector('.pane[data-id="w1"] .head b:not([class])')`)), 'as text');
  await call('rename_window', { name: '' }); equal(await a.js('panes.w1.label'), '', 'empty'); await call('arrange_windows', { layout: 'columns' }); equal(await a.js('layout'), 'columns', 'layout'); equal(await a.js('new Set(visibleIds().map(i=>rects[i].y)).size'), 1, 'side by side'); check((await call('arrange_windows', { layout: 'x' })).error, 'unknown layout');
});
await test('There is no tool to press keys, answer, close or choose a mode, and only two that hand over text (send_task and send_hint, see g-team)', () => { const all = JSON.stringify(TOOLS.filter(t => !['send_task', 'send_hint'].includes(t.name)).map(t => [t.name, Object.keys(t.inputSchema.properties)])); check(!/type|send|write|close|mode|approve|answer|command|text|task|key/i.test(all), all); });
await test('At most 12 windows', async () => { const r = await a.js(`AGENT_OPS.open({ by: 'w1', folder: panes.w1.folder, kind: 'terminal', beside: 'w1', place: null, label: '', max: order.length })`); equal(r, { error: 'tooMany' }, 'limit'); });
await test('Switched off in the settings: every call is refused at once, a new window gets no server, and on again it works', async () => {
  await a.js('updateSettings({ agentControl: false })'); await a.wait(200); equal((await call('list_windows')).error, ERRORS.off, 'call'); const k = calls(COUT).length; await a.js(`(async()=>{await openPane(panes.w2.folder,'claude',null,null)})()`); check(await until(a, () => calls(COUT).length > k), 'started'); equal(calls(COUT).at(-1).control, [], 'no argument');
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); check((await a.js('document.querySelector("#settingsMenu").innerText')).includes(say('agent.setting')), 'in the menu'); await a.js(`document.querySelector('[data-toggle="agentControl"]').click()`); await a.wait(300); await a.js('document.querySelector("#settingsMenu").hidePopover()'); check((await call('list_windows')).windows.length > 2, 'on again');
});
await test('A closed window loses its access and its file', async () => { const id = 'w3', f = T + '/ud-control/hooks/w3.control.json'; check(existsSync(f), 'file'); await a.js(`closePane('${id}', true); 0`); check(await until(a, () => !existsSync(f)), 'file stays'); });
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a); finish();

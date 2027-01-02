/* Test group: watching over long work (watch.js, supervise_window and window_status in teamwork.js). A minute is one second here. Runs alone with: npm test -- watch */
import { utimesSync } from 'node:fs';
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T,  FOLDER, test, equal, check, makeState, quitApp, text, ready, command, focusPane, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { ERRORS } = rq('../control.js'), here = p => new URL(p, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const FAKE = T + '/watch-fake', OUT = FAKE + '/out.jsonl', UD = T + '/ud-watch'; mkdirSync(FAKE, { recursive: true }); writeFileSync(OUT, ''); const SCRIPT = FAKE + '/my start.cmd';
for (const k of ['claude', 'codex', 'opencode', 'grok']) writeFileSync(`${FAKE}/${k}.cmd`, `@if "%1"=="--version" (echo ${k} v2.6.7& exit /b 0)\r\n@"${process.execPath}" "${here('./fake-agent.cjs')}" ${k} %*\r\n`);
writeFileSync(SCRIPT, `@set FROM_SCRIPT=1\r\n@"${FAKE.replace(/\//g, '\\')}\\opencode.cmd" --standalone --from-script\r\n`);
const log = () => readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), got = id => log().filter(x => x.id === id && x.got !== undefined).map(x => x.got), low = p => String(p).toLowerCase().replace(/\\/g, '/');
/* w1 asks. w2 Claude, w3 a plain terminal, w4 Codex, w5 OpenCode */
const STATE = makeState(['w1', 'w2', 'w3', 'w4', 'w5', 'w6'], { dir: 'y', r: .5, a: { dir: 'x', r: .34, a: { id: 'w1' }, b: { dir: 'x', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } }, b: { dir: 'x', r: .34, a: { id: 'w4' }, b: { dir: 'x', r: .5, a: { id: 'w5' }, b: { id: 'w6' } } } });
STATE.panes.w2.kind = 'claude'; STATE.panes.w4.kind = 'codex'; STATE.panes.w5.kind = 'opencode'; STATE.panes.w6.kind = 'grok'; STATE.panes.w1.label = 'Lead';
const own = JSON.stringify({ permissions: [{ action: 'edit', resource: '*', effect: 'deny' }], plugins: ['mine'], mcp: { servers: { other: { type: 'remote', url: 'http://x' } } } });
const ENV = { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_AGENT_OUT: OUT, TERMINAL_TEST_CLAUDE: FAKE + '/claude.cmd', TERMINAL_TEST_CODEX: FAKE + '/codex.cmd', TERMINAL_TEST_OPENCODE: FAKE + '/opencode.cmd', TERMINAL_TEST_GROK: FAKE + '/grok.cmd', TERMINAL_TEST_SCRIPT: SCRIPT, OPENCODE_CONFIG_CONTENT: own, TERMINAL_TEST_TEAM: JSON.stringify({ typing: 800, ready: 2500, no: 3000, start: 3000, ask: 6000, stop: 5000, settle: 700, again: 1000, minute: 1000 }) };
const a = await launch({ dataDir: UD, state: STATE, env: ENV }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w3');
const TK = {}; let BASE = ''; for (const id of ['w1', 'w3']) { await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, id)).replace(/\n/g, '').match(/U=\[(http[^\]]+)\] *T=\[(\w+)\]/); BASE = m[1].replace(/\/h\/.*/, ''); TK[id] = m[2]; }
let n = 0; const call = async (name, args = {}, id = 'w1') => { const r = (await (await fetch(`${BASE}/m/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Terminal-Token': TK[id] }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) })).json()).result; return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
const asked = () => a.js('document.querySelector("#ask").open'), question = () => until(a, asked, 9000), answer = yes => a.click(`#ask [data-answer="${yes ? 'yes' : 'no'}"]`), state = id => a.js(`panes.${id}.state`);
const send = async (window, task, yes, from) => { const p = call('send_task', { window, task }, from); if (yes !== undefined) { check(await question(), 'no question'); await answer(yes); } return p; };
const idle = id => until(a, async () => ['done', 'ready'].includes(await state(id)), 9000);

await test('The programs are up', async () => check(await until(a, () => log().filter(x => x.start).length >= 4), 'started: ' + JSON.stringify(log())));
const { Watch } = rq('../watch.js'), yes = async p => { let over = false; p.then(() => { over = true; }, () => { over = true; }); while (!over) { if (await asked()) await answer(true); await a.wait(150); } return p; } /* the question can come late on a busy computer */, watch = (window, o = {}) => call('supervise_window', { window, idle_minutes: 200, ...o });
await test('Counting: series, loops with several steps, a hint ends a series, only names and hashes are kept', () => {
  let t = 1e6; const w = new Watch(() => t), told = new Set(), o = { idle: 5, failures: 3, repeats: 4, checkIn: 0 }, step = (n, failed, id = 'c' + t) => { const d = { tool_name: 'Bash', tool_input: { command: 'secret' + n }, tool_use_id: id }; w.note('w1', 'PreToolUse', d, true); t += 1000; w.note('w1', failed ? 'PostToolUseFailure' : 'PostToolUse', d, true); }, look = x => { const r = w.trouble('w1', { ...o, ...x }, told); if (r) told.add(r.key); return r?.event || null; };
  w.note('w1', 'Alive', {}); equal(w.of('w1'), null, 'nothing without work'); w.note('w1', 'UserPromptSubmit'); step(1, true); step(2, true); equal(look(), null, 'two failures'); step(3, false); step(4, true); step(5, true); equal(look(), null, 'a success ends the series'); step(6, true); equal([look(), look()], ['failures', null], 'told once'); for (let i = 7; i < 10; i++) step(i, true); equal(look(), 'failures', 'and again when it goes on');
  w.note('w1', 'UserPromptSubmit', {}, true); equal([w.status('w1').failures_in_a_row, w.status('w1').tool_calls], [0, 9], 'a hint'); for (let i = 0; i < 8; i++) step(i % 2, false); equal([look(), look()], ['repeating', null], 'A B A B'); equal(w.status('w1').most_repeated_call, { tool: 'Bash', times: 4, of_last: 8 }, 'status');
  t += 5 * 60000; equal([look(), look()], ['no_activity', null], 'quiet'); w.note('w1', 'Alive', { tokens: 900 }, true); equal([look(), w.status('w1').context_tokens], [null, 900], 'a sign of life'); equal([look({ checkIn: 5 }), look({ checkIn: 5 })], ['check_in', null], 'check in'); t += 5 * 60000; w.note('w1', 'Alive', {}, true); equal(look({ checkIn: 5 }), 'check_in', 'next one');
  w.note('w1', 'PreToolUse', { tool_name: 'Render', tool_input: {}, tool_use_id: 'r' }, true); t += 90000; equal(w.status('w1').running_tools, [{ tool: 'Render', seconds: 90 }], 'running'); check(!JSON.stringify([...w.of('w1').recent, w.status('w1')]).includes('secret'), 'content kept'); w.note('w1', 'UserPromptSubmit', {}, false); equal(w.status('w1').tool_calls, 0, 'a new task');
});
await test('No result: busy, but no file changes; a new file ends it, and too many files claim nothing', async () => {
  const { newestFile } = rq('../watch.js'), dir = T + '/watch-files', w = new Watch(), told = new Set(), o = { idle: 900, failures: 9, repeats: 30, checkIn: 0, result: 1 }; mkdirSync(dir + '/sub/node_modules', { recursive: true }); writeFileSync(dir + '/a.txt', 'x'); utimesSync(dir + '/a.txt', 1e9, 1e9);
  w.note('w1', 'UserPromptSubmit'); w.of('w1').since -= 5000; const look = async () => { await w.lookForFiles('w1', dir); const r = w.trouble('w1', o, told, 1000); if (r) told.add(r.key); return r?.event || null; }; equal([await look(), await look()], ['no_result', null], 'told once'); writeFileSync(dir + '/sub/node_modules/b.txt', 'x'); await new Promise(r => setTimeout(r, 1100)); equal(await look(), 'no_result', 'again later, and a package does not count'); writeFileSync(dir + '/sub/c.png', 'x'); equal(await look(), null, 'a new file'); check(w.status('w1').seconds_since_file_change <= 1, 'status'); equal([await newestFile(dir, 1), await newestFile(dir + '/none')], [null, null], 'nothing claimed');
});
/* What can happen between two looks. Found in a review by another model. */
const { Teamwork } = rq('../teamwork.js'), sleep = ms => new Promise(r => setTimeout(r, ms)), mk = () => { const x = { on: true, token: 't', s: { state: 'done', since: 1, agents: [], pending: [] }, screen: '', wrote: [], ask: async () => ({ answer: 'yes' }), field: null, input: 0, turn: 1 }; x.team = new Teamwork({ on: () => x.on, fail: c => new Error(c), folderOf: () => '', times: { settle: 300, minute: 1000, paste: 10, again: 200, typing: 50, start: 100, arrive: 100 }, sessions: () => ({ has: () => true, guarded: () => false, draftOf: () => 0, lastInputOf: () => x.input, lastEnterOf: () => 0, isRunning: async () => true, agentWrite: (_i, d) => { x.wrote.push(d); return true; } }),
  hooks: { stateOf: () => x.s, tokenOf: () => x.token, present: () => true, reports: () => true, connectedAt: () => 1, turnOf: () => x.turn, inboxOf: () => 0, runningIn: () => x.kind || 'claude', kindOf: () => 'claude', answerOf: () => 'old answer', values: new Map(), watch: new Watch() }, ui: async op => op === 'consent' ? x.ask() : x.field ? x.field() : { text: x.screen, takes: true } }); return x; };
await test('Grok: a text of the user that came back into the input is not sent along with a task', async () => {
  const x = mk(); x.kind = 'grok'; x.team.t.ready = 300; x.screen = 'my own words\nEnter:send'; equal(await x.team.send('w1', 'w2', 'task', 'Lead').catch(e => e.message), 'typing', 'refused'); equal(x.wrote, [], 'nothing written');
  x.screen = 'ready'; x.field = () => ({ text: x.wrote.length ? '[Task from the window "Lead"' : x.screen, takes: true }); await x.team.send('w1', 'w2', 'task', 'Lead').catch(() => {}); check(x.wrote.length >= 2, 'an empty input takes it');
});
await test('Grok: a key that comes while the screen is read keeps the stop away, and a question broken into lines is one', async () => {
  const x = mk(); x.kind = 'grok'; x.team.t.typing = 2000; x.s.state = 'working'; x.team.pairs.add('w1>w2'); let reads = 0; x.field = () => { if (++reads === 2) x.input = Date.now(); return { text: 'Ctrl+c:cancel', takes: true }; }; equal(await x.team.stop('w1', 'w2').catch(e => e.message), 'typing', 'refused'); equal([reads, x.wrote], [2, []], 'no key');
  for (const t of ['1 (x) Yes, proceed', '1 (x) Yes,\n     proceed', '│ Yes, │\n│ proceed │', 'Do you trust\nthe contents']) check(x.team.asks('w2', t), t); check(!x.team.asks('w2', 'Yes, we can proceed'), 'other words');
});
await test('Nothing is read from a window any more once the control was switched off while the screen was read', async () => {
  for (const op of ['read', 'status']) { const x = mk(); x.team.pairs.add('w1>w2'); x.team.hinted.add('w2'); x.screen = 'secret'; const p = x.team[op]('w1', 'w2').then(r => JSON.stringify(r), e => e.message); await sleep(50); x.on = false; x.team.clear(); equal(await p, 'off', op); }
});
await test('The name of a window carries no control characters into another one', () => { const { taskText } = rq('../teamwork.js'); equal(taskText('a\x1b[201~\rb"', 'x').split('\n')[0], '[Task from the window "a[201~\'b\'", sent through Purr]', 'head'); });
await test('Between two looks: a subagent still at work is not done', async () => {
  const x = mk(); x.s.agents = ['sub']; const r = await x.team.supervise('a', 'b', { minutes: 1 }); equal([r.event, r.finished, 'answer' in r], ['nothing_new', false, false], 'done, but a subagent works');
});
await test('Between two looks: an open question is reported again', async () => {
  const x = mk(); x.s.state = 'waiting'; equal((await x.team.supervise('a', 'b', { minutes: 1 })).event, 'question', 'question'); equal((await x.team.supervise('a', 'b', { minutes: 1 })).event, 'question', 'still open at the end of the next call');
});
await test('Between two looks: a yes to a question from before switching off', async () => {
  const x = mk(); let yes; x.ask = () => new Promise(o => yes = o); let p = x.team.allow('a', 'b'); await sleep(20); x.team.clear(); yes({ answer: 'yes' }); equal([await p.catch(e => e.message), x.team.pairs.size], ['off', 0], 'a yes to an old question');
});
await test('Between two looks: another run in the same window', async () => {
  const x = mk(); x.s.state = 'working'; const p = x.team.supervise('a', 'b', { minutes: 5 }); await sleep(250); x.token = 'new'; equal(await p.catch(e => e.message), 'closed', 'another run in the same window');
});
await test('Between two looks: work between two moments of rest', async () => {
  const x = mk(); x.team.hinted.add('b'); const t = Date.now(); const p = x.team.waitFor('a', 'b', 5); setTimeout(() => { x.s = { ...x.s, state: 'working' }; }, 150); setTimeout(() => { x.s = { ...x.s, state: 'done' }; }, 900); await p; check(Date.now() - t >= 1150, 'the time at work counted as rest: ' + (Date.now() - t));
});
await test('Between two looks: an unreadable screen', async () => {
  const x = mk(); x.team.hinted.add('b'); x.field = async () => { throw new Error('x'); }; equal((await x.team.waitFor('a', 'b', 1)).finished, false, 'an unreadable screen is no rest');
});
await test('Between two looks: an approval while the screen is read', async () => {
  const x = mk(); x.kind = 'opencode'; x.s.state = 'working'; let looks = 0; x.field = async () => { const late = x.wrote.includes('\r'); if (late) x.s = { ...x.s, state: 'waiting', pending: [{}] }; return { takes: true, text: late || ++looks > 5 ? '[Hint from the window' : '' }; }; await x.team.hint('a', 'b', 'x', 'n').catch(() => {}); equal(x.wrote.filter(d => d === '\r').length, 1, 'a second Enter into an approval');
});
await test('Between two looks: a question of Grok that only its screen shows', async () => {
  const q = 'Yes, proceed', head = '[Task from the window [Hint from the window', mkG = state => { const x = mk(); x.kind = 'grok'; x.s.state = state; return x; }, ok = p => p.then(r => r, e => e.message);
  let x = mkG('working'); x.screen = q; equal([await ok(x.team.hint('a', 'b', 'x', 'n')), await ok(x.team.stop('a', 'b')), x.wrote], ['approval', 'approval', []], 'nothing is written'); x = mkG('done'); x.screen = q; equal([await ok(x.team.send('a', 'b', 'x', 'n')), x.wrote], ['approval', []], 'no task');
  x = mkG('working'); x.field = async () => ({}); equal([await ok(x.team.hint('a', 'b', 'x', 'n')), x.wrote], ['approval', []], 'a screen that cannot be read');
  for (const [k, state, key] of [['send', 'done', '\r'], ['hint', 'working', '\n']]) { x = mkG(state); x.team.t.start = 700; let pressed = false; x.field = async () => { pressed ||= x.wrote.includes(key); return { takes: true, text: x.wrote.length ? head + (pressed ? '\n' + q : '') : 'x' }; }; await ok(x.team[k]('a', 'b', 'x', 'n')); equal(x.wrote.filter(d => d === key).length, 1, k + ': pressed again into the question'); }
  x = mkG('working'); x.team.given.set('b', 1); x.team.gaveAt.set('b', Date.now() + 9e6); x.team.leftOver = async () => { x.input = 5; return true; }; x.wrote.push = d => { x.s = { ...x.s, state: 'ready' }; return Array.prototype.push.call(x.wrote, d); }; x.field = async () => { return { takes: true, text: x.wrote.length ? 'Enter:send' : 'Ctrl+c:cancel' }; }; await ok(x.team.stop('a', 'b')); equal(x.wrote, ['\x03'], 'the user began to type while the screen was read: nothing is taken out');
});
await test('Between two looks: the user begins to type, the window starts anew, the screen cannot be read, a hint is not taken up yet', async () => {
  const ok = p => p.then(r => r, e => e.message); let x = mk(); x.kind = 'codex'; x.s.state = 'working'; let n = 0; x.field = async () => { if (++n > 0) x.input = 5; return { text: '', takes: true }; }; equal([await ok(x.team.hint('a', 'b', 'x', 'n')), x.wrote], ['typing', []], 'into what the user types');
  for (const change of [y => { y.token = 'new'; }, y => y.team.clear()]) { x = mk(); x.team.pairs.add('a>b'); const real = x.team.atRest.bind(x.team); let k = 0; x.team.atRest = async id => { await real(id); if (++k === 2) change(x); }; check(['closed', 'off'].includes(await ok(x.team.send('a', 'b', 'x', 'n'))), 'refused'); equal(x.wrote, [], 'an old yes'); }
  x = mk(); x.s.state = 'working'; x.field = async () => { throw new Error('x'); }; x.team.t.stop = 900; x.wrote.push = d => { x.s = { ...x.s, state: 'ready' }; return Array.prototype.push.call(x.wrote, d); }; equal([await ok(x.team.stop('a', 'b')), x.wrote], ['stuck', ['\x1b']], 'no key into a program of which nobody knows whether it works');
  x = mk(); x.team.hinted.add('b'); setTimeout(() => { x.s = { ...x.s, state: 'working' }; }, 120); equal([await ok(x.team.send('a', 'b', 'x', 'n')), x.wrote], ['busy', []], 'in the gap before a hint is taken up');
});
await test('Between two looks: calls from before a hint', async () => {
  const w = new Watch(), call = (id, ph) => w.note('w1', 'Tool', { phase: ph, tool_name: 'x', key: id, call_id: id }, true); w.note('w1', 'UserPromptSubmit'); for (const i of ['1', '2', '3']) call(i, 'called'); w.note('w1', 'Inbox', {}, true); for (const i of ['1', '2', '3']) call(i, 'failed'); equal([w.status('w1').failures_in_a_row, w.status('w1').failed_calls], [0, 3], 'calls from before the hint');
});
await test('Between two looks: a file from the future', async () => {
  const dir = T + '/watch-future'; mkdirSync(dir, { recursive: true }); writeFileSync(dir + '/a', 'x'); utimesSync(dir + '/a', 1e9, 1e9); writeFileSync(dir + '/b', 'x'); utimesSync(dir + '/b', 4e9, 4e9); equal(await rq('../watch.js').newestFile(dir), 1e12, 'a file from the future');
});
await test('Errors of the model are counted and told, and waiting for its first word is no standstill', () => {
  let t = 1e6; const w = new Watch(() => t), told = new Set(), o = { idle: 5, failures: 9, repeats: 30, checkIn: 0 }, look = () => { const r = w.trouble('w1', o, told); if (r) told.add(r.key); return r?.event || null; }, n = (e, d = {}, working = true) => w.note('w1', e, d, working);
  n('UserPromptSubmit', {}, false); n('Alive', { call: 'waiting' }); t += 10 * 60000; equal([look(), w.status('w1').waiting_for_model_seconds], [null, 600], 'reads the prompt'); t += 21 * 60000; equal(look(), 'no_activity', 'but not for ever'); n('Alive', { call: 'answering' }); t += 6 * 60000; equal(look(), 'no_activity', 'silent in the middle of an answer');
  n('ModelError', { kind: 'provider.internal' }); n('ModelError', { kind: 'provider.internal' }); equal(look(), null, 'two tries'); n('ModelError', { kind: 'provider.transport' }); equal([look(), look(), w.status('w1').model_errors, w.status('w1').last_model_error], ['model_error', null, 3, 'provider.transport'], 'three'); n('Alive', { tokens: 5 }); n('ModelError', { kind: 'x' }); equal(look(), null, 'an answer in between ends the series');
  n('StopFailure'); n('UserPromptSubmit', {}, false); equal([look(), look(), w.status('w1').model_errors], ['model_error', null, 4], 'gone on by itself right after the error'); n('Stop'); t += 200000; n('UserPromptSubmit', {}, false); equal([look(), w.status('w1').model_errors], [null, undefined], 'a new task much later');
});
await test('Watching needs the yes of the user', async () => { const p = watch('w5'); check(await question(), 'question'); await answer(false); equal((await p).error, ERRORS.denied, 'no'); const q = call('window_status', { window: 'w4' }); check(await question(), 'status'); await answer(false); equal((await q).error, ERRORS.denied, 'status'); await a.wait(3100); });
for (const [id, who] of [['w2', 'Claude Code'], ['w4', 'Codex'], ['w5', 'OpenCode'], ['w6', 'Grok']]) {
  await test(`${who}: done comes back at once with the answer, no activity and a loop while it works, each told once`, async () => {
    await yes(call('send_task', { window: id, task: 'SLOW STEP' })); const d = await watch(id); equal([d.event, d.finished, /^answer to/.test(d.answer), d.activity.tool_calls], ['done', true, true, 1], JSON.stringify(d));
    await call('send_task', { window: id, task: 'LONG LOOP' }); const t = Date.now(), l = await watch(id, { max_repeats: 5 }); equal([l.event, l.finished, l.state, l.activity.most_repeated_call.times], ['repeating', false, 'working', 5], JSON.stringify(l)); check(Date.now() - t < 3000, 'at once');
    equal((await watch(id, { max_repeats: 5, minutes: 1 })).event, 'nothing_new', 'not twice'); equal((await watch(id, { idle_minutes: 2 })).event, 'no_activity', 'quiet'); equal((await watch(id, { check_in_minutes: 3 })).event, 'check_in', 'check in'); equal((await watch(id, { no_result_minutes: 2 })).event, 'no_result', 'no file'); equal((await call('stop_window', { window: id })).stopped, true, 'stop'); equal((await watch(id)).event, 'stopped', 'stopped');
  });
}
await test('Failures in a row, a question to the user, an error', async () => {
  for (const id of ['w2', 'w5', 'w6']) { await call('send_task', { window: id, task: 'LONG FAILS' }); const f = await watch(id); equal([f.event, f.activity.failed_calls], ['failures', 5], JSON.stringify(f)); const s = await call('window_status', { window: id }); equal([s.state, s.finished, s.activity.last_tools.at(-1), 'answer' in s], ['working', false, 'Bash (failed)', false], 'status'); await call('stop_window', { window: id }); }
  await call('send_task', { window: 'w4', task: 'ASK' }); equal((await watch('w4')).event, 'question', 'question'); equal((await watch('w4', { minutes: 1 })).event, 'question', 'still open, said again at the end'); await focusPane(a, 'w4'); await a.wait(1400); await a.press('Enter'); await idle('w4'); await a.wait(1000); await call('send_task', { window: 'w4', task: 'ERROR' }); equal((await watch('w4')).event, 'failed', 'error');
});
await test('The answer begins at once, so no client gives up, and a caller that is gone ends the watching', async () => {
  await call('send_task', { window: 'w5', task: 'LONG' }); const c = new AbortController(), t = Date.now(), r = await fetch(`${BASE}/m/w1`, { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', 'X-Terminal-Token': TK.w1 }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'supervise_window', arguments: { window: 'w5', check_in_minutes: 4 } } }) }); check(Date.now() - t < 1000 && r.status === 200, 'headers'); c.abort(); await a.wait(5000);
  equal((await watch('w5', { check_in_minutes: 4, minutes: 1 })).event, 'check_in', 'nothing was told to nobody'); await call('stop_window', { window: 'w5' });
});
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a);
finish();

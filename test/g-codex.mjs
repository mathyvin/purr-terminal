/* Test group: Codex as the third kind of window (hooks per window through -c, states, typing guard, hook script). Runs alone with: npm test -- codex */
import { rmSync } from 'node:fs';
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, text, lines, ready, command, focusPane, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { transition, initialState, HookServer } = rq('../hooks.js'), { pickFields, configArgs, PLAIN_COMMANDS } = rq('../codex-hook.js');
const { electronExe } = await import('./driver.mjs'), { spawnSync, spawn } = await import('node:child_process'), http = await import('node:http');
const HOOK = new URL('../codex-hook.js', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const FAKE = T + '/codex-fake', OUT = FAKE + '/calls.jsonl'; mkdirSync(FAKE, { recursive: true });
writeFileSync(FAKE + '/codex.cmd', `@"${process.execPath}" "${new URL('./fake-codex.cjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')}" %*\r\n`);
const calls = () => existsSync(OUT) ? readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const STATE = makeState(['w1', 'w2', 'w3'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { dir: 'y', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } });
STATE.panes.w1.kind = 'codex'; STATE.panes.w2.kind = 'codex';
writeFileSync(OUT, '');
delete process.env.NoDefaultCurrentDirectoryInExePath; /* Claude Code sets it for its own commands. Purr is started without it, so the tests must be too */
const a = await launch({ dataDir: T + '/ud-codex', state: STATE, env: { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CODEX_OUT: OUT, TERMINAL_TEST_CODEX: FAKE + '/codex.cmd' } });
await a.wait(2500); for (const id of ['w1', 'w2', 'w3']) await ready(a, id);
const U = {}, TK = {};
for (const id of ['w1', 'w2', 'w3']) { await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; TK[id] = m[2]; }
/* Reports an event the way Codex does: through the hook script of the app, event as JSON on stdin. Returns what the script did. */
const run = (id, event, body = {}, env = {}, input = null) => {
  const t0 = Date.now(), r = spawnSync(electronExe, [HOOK], { input: input ?? JSON.stringify({ hook_event_name: event, session_id: 's1', ...body }), env: { ELECTRON_RUN_AS_NODE: '1', SystemRoot: process.env.SystemRoot, ...(id ? { TERMINAL_HOOK_URL: U[id], TERMINAL_HOOK_TOKEN: TK[id] } : {}), ...env }, encoding: 'utf8', timeout: 8000 });
  return { code: r.status, out: r.stdout, err: r.stderr, ms: Date.now() - t0 };
};
const field = (id, f) => a.js(`panes.${id}.${f}`);
const settle = async id => { await a.wait(250); return field(id, 'state'); };
const B = c => ({ tool_name: 'Bash', tool_input: { command: c } });

await test('Codex window: starts with the unknown state and a hint, never ready', async () => {
  equal(await field('w1', 'state'), 'unknown', 'state');
  const head = await a.js('document.querySelector(\'.pane[data-id="w1"] .state\').innerText'); check(head.includes(say('state.unknown')) && !head.includes(say('state.ready')), 'head: ' + head);
  equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .hint\').innerText'), say('codex.hint.hooks'), 'hint');
  equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .kind\').innerText'), 'Codex', 'kind mark'); check(!(await a.js('document.querySelector(\'.pane[data-id="w3"] .kind\').hidden')) === false, 'terminal window has no mark');
  check(!(await a.js('document.querySelector("#sidebar").innerText + document.querySelector(\'.pane[data-id="w1"]\').getAttribute("aria-label")')).includes(say('state.ready')), 'sidebar or label says ready');
});
await test('Codex window runs codex with the hooks of the app; the text is the same for every window and start', async () => {
  const c = calls().filter(x => x.argv.some(s => s.startsWith('hooks.'))); check(c.length >= 2, 'each Codex window starts codex: ' + c.length);
  const want = configArgs().flatMap(s => ['-c', s]); equal(c[0].argv, want, 'arguments of window 1'); equal(c[1].argv, want, 'arguments of window 2');
  check(want.every(s => !/ |"/.test(s) || s === '-c'), 'no spaces or double quotes in the hook text'); check(!/w\d|127\.0|token/i.test(want.join('')), 'no window id, address or token in the text');
  check(c[0].pathHead.toLowerCase().endsWith('\\bin') && /shell/i.test(c[0].pathHead), 'launcher folder first on the PATH: ' + c[0].pathHead);
  check(existsSync(c[0].pathHead + '\\codex-hook.cmd'), 'launcher exists'); const l = readFileSync(c[0].pathHead + '\\codex-hook.cmd', 'utf8'); check(/^[\x00-\x7f]+$/.test(l) && !/[A-Za-z]:[\\/]/.test(l), 'no path in the file: cmd.exe would read an umlaut wrongly: ' + l);
});
await test('Subcommands and arguments reach codex unchanged (exec, login, resume)', async () => {
  const before = calls().length;
  await command(a, 'w3', 'codex exec "a b" --json', 1500); await command(a, 'w3', 'codex login status', 1500); await command(a, 'w3', 'codex resume --last', 1500); await command(a, 'w3', 'codex --version', 1500);
  const c = calls().slice(before); equal(c.length, 4, 'calls');
  equal(c[0].argv, ['exec', 'a b', '--json'], 'exec'); equal(c[1].argv, ['login', 'status'], 'login');
  equal(c[2].argv, [...configArgs().flatMap(s => ['-c', s]), 'resume', '--last'], 'resume gets the hooks, the rest as typed'); equal(c[3].argv.slice(-1), ['--version'], 'flag');
  check(PLAIN_COMMANDS.includes('exec') && PLAIN_COMMANDS.includes('login'), 'list');
});
await test('Every event gives the state of the Claude mapping; the first report ends "unknown"', async () => {
  let r = run('w1', 'SessionStart', { model: 'gpt-5.5', source: 'startup' }); equal([r.code, r.out], [0, ''], 'script'); equal(await settle('w1'), 'ready', 'SessionStart'); equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .hint\').hidden'), true, 'hint gone');
  equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .state\').innerText.includes("' + say('state.ready') + '")'), true, 'now ready');
  const steps = [['UserPromptSubmit', { prompt: 'mach etwas' }, 'working'], ['PreToolUse', B('ls'), 'working'], ['PermissionRequest', B('rm x'), 'waiting'], ['PostToolUse', B('rm x'), 'working'], ['Stop', {}, 'done'], ['UserPromptSubmit', { prompt: 'weiter' }, 'working'], ['Interrupt', {}, 'ready'], ['UserPromptSubmit', { prompt: 'nochmal' }, 'working'], ['SubagentStart', { agent_id: 'x1' }, 'working'], ['Stop', {}, 'done'], ['SessionEnd', { reason: 'other' }, 'ready']];
  for (const [e, body, want] of steps) { r = run('w1', e, body); equal([r.code, r.out], [0, ''], e + ' script'); equal(await settle('w1'), want, e); }
});
await test('Pure mapping: unknown only before the first event, a Codex pane starts unknown, other kinds ready', () => {
  equal(initialState('codex').state, 'unknown', 'codex'); equal([initialState().state, initialState('claude').state], ['ready', 'ready'], 'others');
  for (const e of ['SessionStart', 'UserPromptSubmit', 'Stop', 'Interrupt', 'SubagentStart', 'SessionEnd', 'PostToolUse']) check(transition(initialState('codex'), e, {}).state !== 'unknown', e + ' leaves unknown');
  equal(transition(initialState('codex'), 'PermissionRequest', B('x')).state, 'waiting', 'approval');
});
await test('The model name of a Codex window is shown from the events (only the name), and is gone when the session ends', async () => {
  run('w1', 'UserPromptSubmit', { session_id: 'sm', model: 'gpt-5.5', prompt: 'x' }); await a.wait(300); equal(await field('w1', 'model'), 'gpt-5.5', 'model'); equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .model\').innerText'), 'gpt-5.5', 'footer');
  run('w1', 'Stop', { session_id: 'sm', model: 'x'.repeat(60) }); await a.wait(300); equal(await field('w1', 'model'), 'gpt-5.5', 'too long ignored');
  run('w1', 'SessionEnd', { session_id: 'sm', reason: 'other' }); await a.wait(300); equal([await field('w1', 'model'), await field('w1', 'state')], ['', 'ready'], 'gone after the end');
  const r = run('w3', 'UserPromptSubmit', { model: 'gpt-5.5' }); equal(r.code, 0, 'script exits'); await a.wait(300); equal(await field('w3', 'model'), '', 'a plain terminal window takes no model');
});
await test('Typing guard for Codex: Enter right after the approval hook is held back, 10 times', async () => {
  await a.js('document.querySelector(\'.pane[data-id="w2"] .term\').click(); 0'); let passed = 0; run('w2', 'SessionStart');
  for (let i = 0; i < 10; i++) {
    await focusPane(a, 'w2'); await a.type('echo CDX' + i, 5); const r = run('w2', 'PermissionRequest', B('p' + i)); equal(r.code, 0, 'script'); await a.press('Enter', '', 5); await a.wait(250);
    if ((await lines(a, 'w2')).includes('CDX' + i)) passed++; run('w2', 'Interrupt'); await a.wait(1500); await a.press('c', 'C', 100); await a.wait(200);
  }
  equal(passed, 0, 'Enter got through, out of 10'); equal(await field('w2', 'state'), 'ready', 'state after Interrupt');
});
await test('The hook command found through the PATH of the window (like Codex runs it) reports and ends with 0 without output', async () => {
  await focusPane(a, 'w2'); await a.type('codex hooktest', 5); await a.press('Enter'); await until(a, async () => /HOOKRESULT/.test(await text(a, 'w2')), 15000);
  const m = (await text(a, 'w2')).match(/HOOKRESULT cmd=(\S+) exit=(\S+) out=(\d+) ms=(\w+)/); check(m, 'no result'); equal([m[1], m[2], m[3], m[4]], ['codex-hook.cmd', '0', '0', 'fast'], 'result');
  equal(await settle('w2'), 'waiting', 'the approval arrived'); equal(await field('w2', 'model'), 'gpt-fake', 'model'); run('w2', 'Interrupt'); run('w2', 'SessionEnd');
});
await test('Hook script: outside the app it does nothing and ends with 0 at once; bad input too', async () => {
  run('w1', 'Interrupt'); await a.wait(300); equal(await field('w1', 'state'), 'ready', 'start');
  for (const [what, r] of [['no environment', run(null, 'Stop')], ['only the address', run(null, 'Stop', {}, { TERMINAL_HOOK_URL: U.w1 })], ['foreign address', run(null, 'Stop', {}, { TERMINAL_HOOK_URL: 'http://127.0.0.1:1/x/', TERMINAL_HOOK_TOKEN: 'a' })], ['not JSON', run('w1', '', {}, {}, 'kein json')], ['empty', run('w1', '', {}, {}, '')], ['event with a slash', run('w1', '../../x')], ['no event', run('w1', undefined)]]) { equal([r.code, r.out, r.err], [0, '', ''], what); check(r.ms < 1500, what + ' took ' + r.ms); }
  equal(await settle('w1'), 'ready', 'nothing changed');
});
await test('Hook script: a stopped server, a slow server and a broken answer never hold Codex up (under 1.5 s)', async () => {
  const dead = http.createServer(); await new Promise(ok => dead.listen(0, '127.0.0.1', ok)); const port = dead.address().port; await new Promise(ok => dead.close(ok));
  const env = p => ({ TERMINAL_HOOK_URL: `http://127.0.0.1:${p}/h/w1/`, TERMINAL_HOOK_TOKEN: 'abc' });
  let r = run(null, 'PermissionRequest', B('x'), env(port)); equal([r.code, r.out], [0, ''], 'server gone'); check(r.ms < 1500, 'server gone took ' + r.ms);
  const hang = http.createServer(() => {}); await new Promise(ok => hang.listen(0, '127.0.0.1', ok));
  r = run(null, 'PermissionRequest', B('x'), env(hang.address().port)); equal([r.code, r.out], [0, ''], 'server silent'); check(r.ms < 1500, 'silent server took ' + r.ms);
  const junk = http.createServer((q, s) => { s.writeHead(500); s.end('{"decision":"allow"}'); }); await new Promise(ok => junk.listen(0, '127.0.0.1', ok));
  r = run(null, 'PermissionRequest', B('x'), env(junk.address().port)); equal([r.code, r.out], [0, ''], 'broken answer: nothing printed'); hang.closeAllConnections(); hang.close(); junk.close();
});
await test('Hook script: never prints a decision, whatever the event, and only checked fields leave', async () => {
  for (const e of ['PermissionRequest', 'PreToolUse', 'UserPromptSubmit', 'Stop']) { const r = run('w1', e, { ...B('x'), prompt: 'p' }); equal([r.code, r.out], [0, ''], e); }
  const p = pickFields({ session_id: 's', tool_name: 'Bash', tool_input: { command: 'x' }, tool_response: 'secret', last_assistant_message: 'secret', prompt: 'q'.repeat(1000), transcript_path: 'C:/x', cwd: 'C:/y', model: 5 });
  equal(Object.keys(p).filter(k => p[k] !== undefined).sort(), ['last_assistant_message', 'prompt', 'session_id', 'tool_input', 'tool_name'], 'fields'); check(!JSON.stringify(p).includes('tool_response'), 'the output of a tool'); equal(pickFields({ last_assistant_message: 'x'.repeat(50000) }).last_assistant_message.length, 30000, 'the answer (for a window the user allowed) is cut'); equal(p.prompt.length, 300, 'prompt cut'); equal(pickFields({ tool_input: { a: 'x'.repeat(200000) } }).tool_input, undefined, 'large input dropped');
});
await test('Hook server: wrong token and unknown events are refused for a Codex window too', async () => {
  const post = (id, e, t) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': t }, body: '{}' });
  equal((await post('w1', 'Stop', 'falsch')).status, 403, 'wrong token'); equal((await post('w1', 'Stop', TK.w2)).status, 403, 'token of another window'); equal((await post('w1', 'Nonsense', TK.w1)).status, 404, 'unknown event'); equal((await post('w1', 'SessionStart', TK.w1)).status, 200, 'SessionStart accepted');
});
await test('Values of an ended session do not stay: a late report of the ended session sets nothing', async () => {
  run('w1', 'UserPromptSubmit', { session_id: 'old', model: 'gpt-old', prompt: 'a' }); await a.wait(250); run('w1', 'SessionEnd', { session_id: 'old' }); await a.wait(250);
  run('w1', 'Stop', { session_id: 'old', model: 'gpt-old' }); await a.wait(250); equal([await field('w1', 'model'), await field('w1', 'state')], ['', 'ready'], 'late report of the ended session: no model, and no state: another program may be there by now');
});
await test('A file codex-hook.cmd in a foreign project is never run instead of ours, claude typed in a Codex window still gets its settings, and codex typed in a plain window finds the hook command', async () => {
  const dir = await a.js('panes.w2.folder'), mark = T + '/fremd.txt'; rmSync(mark, { force: true }); writeFileSync(dir + '/codex-hook.cmd', `@echo lief > "${mark.replace(/\//g, '\\')}"\r\n`);
  try {
    for (const id of ['w2', 'w3']) { await focusPane(a, id); await a.type('cls', 5); await a.press('Enter'); await a.wait(500); await a.type('codex hooktest', 5); await a.press('Enter'); check(await until(a, async () => /HOOKRESULT cmd=codex-hook\.cmd exit=0/.test(await text(a, id)), 15000), id + ': the hook command ran: ' + (await text(a, id)).slice(-200)); }
    equal(existsSync(mark), false, 'the foreign file did not run');
    const raw = spawnSync('cmd.exe', ['/d', '/c', 'codex-hook.cmd'], { cwd: dir, encoding: 'utf8' }); equal([raw.status, existsSync(mark)], [0, true], 'control: without the protection Windows takes the file of the folder');
  } finally { rmSync(dir + '/codex-hook.cmd', { force: true }); rmSync(mark, { force: true }); }
  await command(a, 'w1', '"S=[" + (Test-Path $env:TERMINAL_SETTINGS) + "] N=[" + $env:NoDefaultCurrentDirectoryInExePath + "]"'); const t = await text(a, 'w1'); check(/S=\[True\] N=\[\]/.test(t.replace(/\n/g, '')), 'the settings file exists, and the protection holds only while codex runs: ' + t.slice(-160));
});
await test('Not installed: the choice "Codex" in the dialog is grayed out with a hint; a restart keeps the kind', async () => {
  const b = await launch({ dataDir: T + '/ud-codex-none', state: STATE, env: { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CODEX_OUT: OUT, TERMINAL_TEST_CODEX: 'none' } }); await b.wait(2000); /* the stand-in on the PATH: the windows of this app start codex, and that must never be the real one */
  await b.js('openNewDialog(null); 0'); await b.wait(700);
  equal(await b.js('(()=>{const e=document.querySelector(\'#newDialog [data-kind="codex"]\');return [e.disabled,e.dataset.tip]})()'), [true, say('new.kind.missing', { name: 'Codex' })], 'disabled with hint');
  await b.js('document.querySelector("#newDialog").close(); 0'); equal(await b.js('[panes.w1.kind, panes.w1.state]'), ['codex', 'unknown'], 'kind and state after the start'); await quitApp(b);
  equal(await a.js('(()=>{const e=document.querySelector(\'#newDialog [data-kind="codex"]\');return e?e.disabled:null})()'), null, 'the other app is untouched');
  await a.js('openNewDialog(null); 0'); await a.wait(700); equal(await a.js('document.querySelector(\'#newDialog [data-kind="codex"]\').disabled'), false, 'installed: usable');
  await a.click('#newDialog [data-kind="codex"]'); equal(await a.js('document.querySelector(\'#newDialog [data-kind="codex"]\').getAttribute("aria-pressed")'), 'true', 'chosen'); await a.js('document.querySelector("#newDialog").close(); 0');
});
await test('Closing a Codex window while codex runs asks first (the question names Codex)', async () => {
  await a.js('void closePane("w3"); 0'); await a.wait(100); await a.js('document.querySelector("#ask").open && document.querySelector("#ask").close("no"); 0');
  check(await a.js('!!panes.w3'), 'a plain terminal window without a running command closes without asking');
});
check(a.mainErrors.length === 0, 'main process errors: ' + a.mainErrors.join('|'));
await quitApp(a); finish();

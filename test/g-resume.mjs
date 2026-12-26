/* Test group: continuing the last session after a restart and the approval mode of a new window.
   Stand-ins for claude and codex that only write down their arguments (never the real programs). Runs alone with: npm test -- resume */
import { rmSync, readdirSync, statSync } from 'node:fs';
import { say, useLanguage, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, ready, command, text, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), R = rq('../resume.js'), { HookServer } = rq('../hooks.js'), { configArgs } = rq('../codex-hook.js');
const ROOT = T + '/resume', FAKE = ROOT + '/fake', HOME = ROOT + '/home', CLAUDE_OUT = FAKE + '/claude.jsonl', CODEX_OUT = FAKE + '/codex.jsonl';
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
const SENT = 'GEHEIMER-AUFTRAGSSATZ-4711';

/* ---------- pure parts ---------- */
await test('Session id: only a real UUID passes (space, semicolon, quotes, line break, other shapes do not)', () => {
  equal(R.sessionId(U[0]), U[0], 'uuid'); equal(R.sessionId(U[0].toUpperCase()), U[0], 'upper case is made lower case');
  for (const bad of ['abc', U[0] + ' ', U[0] + '\n', U[0] + ';calc', 'a b c', U[0].slice(0, 35) + '"', '"' + U[0].slice(1), U[0].replace(/-/g, ''), "x'; calc; '", '../../x', '', null, undefined, 5, {}, [U[0]], U[0] + U[0]]) equal(R.sessionId(bad), null, 'bad: ' + JSON.stringify(bad));
  for (const bad of ['x y', 'a;b', 'a"b', U[0] + '\n']) { let threw = false; try { R.launchArgs({ kind: 'claude', session: bad, mode: 'free' }); } catch { threw = true; } check(threw, 'launchArgs throws for ' + JSON.stringify(bad) + ' and never falls back to a mode'); }
});
await test('Approval modes: exactly the right arguments per kind, anything else is normal', () => {
  equal(R.modeArgs('claude', 'normal'), [], 'normal'); equal(R.modeArgs('claude', 'edits'), ['--permission-mode', 'acceptEdits'], 'edits'); equal(R.modeArgs('claude', 'auto'), ['--permission-mode', 'auto'], 'auto'); equal(R.modeArgs('claude', 'free'), ['--permission-mode', 'bypassPermissions'], 'free');
  equal(R.modeArgs('codex', 'auto'), ['--approve-for-me'], 'codex auto'); equal(R.modeArgs('codex', 'free'), [], 'codex has no free'); equal(R.modeArgs('codex', 'edits'), [], 'codex has no edits'); equal(R.modeArgs('terminal', 'free'), [], 'terminal');
  for (const bad of ['bypassPermissions', 'Free', 'free;calc', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', null, undefined, 3, {}, ['free']]) { equal(R.modeArgs('claude', bad), [], 'claude ' + JSON.stringify(bad)); equal(R.modeArgs('codex', bad), [], 'codex ' + JSON.stringify(bad)); }
  equal(R.launchArgs({ kind: 'claude', session: U[0], mode: 'free' }), ['--resume', U[0]], 'continuing carries no mode'); equal(R.launchArgs({ kind: 'codex', session: U[1], mode: 'auto' }), ['resume', U[1]], 'codex continuing carries no mode');
  equal(R.modeNames('claude'), ['normal', 'edits', 'auto', 'free'], 'list'); equal(R.realMode('bypassPermissions'), 'bypassPermissions', 'real'); equal([R.realMode('free'), R.realMode('x;y'), R.realMode(1)], [null, null, null], 'real bad');
});
await test('Saved entries are checked again on loading (foreign file): bad id, kind, folder, time, extra fields', () => {
  const now = Date.now(), ok = { kind: 'claude', session: U[0], folder: FOLDER, at: now - 1000 };
  equal(R.checkEntry({ ...ok, mode: 'free', prompt: SENT }, now), ok, 'only four fields survive');
  for (const bad of [{ ...ok, session: 'a b' }, { ...ok, session: U[0] + ';x' }, { ...ok, kind: 'terminal' }, { ...ok, kind: 'claude;x' }, { ...ok, folder: '' }, { ...ok, folder: 'a\nb' }, { ...ok, folder: 5 }, { ...ok, at: now + 3600000 }, { ...ok, at: 5 }, { ...ok, at: 'x' }, { ...ok, at: now - 40 * 86400000 }, null, [], 'x']) equal(R.checkEntry(bad, now), null, JSON.stringify(bad));
  const saved = []; const m = new R.SessionMemory({ load: () => ({ v: 1, panes: { w1: ok, 'w2; x': ok, w3: { ...ok, session: 'bad id' }, w4: { ...ok, mode: 'free' } } }), save: o => saved.push(o) });
  equal([m.get('w1')?.session, m.get('w2; x'), m.get('w3'), Object.keys(m.get('w4'))], [U[0], null, null, ['kind', 'session', 'folder', 'at']], 'loaded'); m.note('w5', 'claude', 'a b', FOLDER); m.note('w5', 'terminal', U[0], FOLDER); equal(m.get('w5'), null, 'bad notes dropped');
});
await test('Closed windows: the session moves to the closed ones, newest first, at most ten, checked on loading, the topic is never saved', () => {
  const now = Date.now(), id = n => U[0].slice(0, -2) + String(n).padStart(2, '0'); let saved = null; const m = new R.SessionMemory({ load: () => null, save: o => { saved = JSON.parse(JSON.stringify(o)); } });
  for (let i = 1; i <= 12; i++) { m.note('w' + i, 'claude', id(i), FOLDER); m.close('w' + i, { label: i === 12 ? 'Own name' : '', topic: 'TOPIC' + i }); }
  equal(m.closed.map(e => e.session), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(id), 'newest first, ten'); equal([m.closed[0].label, m.closed[0].topic, saved.closed[0].label], ['Own name', 'TOPIC12', 'Own name'], 'names'); check(!JSON.stringify(saved).includes('TOPIC'), 'the topic was saved');
  m.close('w99', {}); equal(m.closed.length, 10, 'a window without a session adds nothing'); m.note('w20', 'claude', id(12), FOLDER); check(!m.closed.some(e => e.session === id(12)), 'open again elsewhere: no longer offered');
  m.note('w21', 'claude', id(12), FOLDER); m.close('w21', {}); check(!m.closed.some(e => e.session === id(12)), 'still open in another window: not offered');
  const k = m.closed[0].key; m.reopened('w30', k); equal([m.get('w30').session, m.closedEntry(k)], [id(11), null], 'reopened');
  const good = { kind: 'codex', session: U[1], folder: FOLDER, at: now - 5 }, l = new R.SessionMemory({ load: () => ({ v: 1, panes: {}, closed: [{ ...good, session: 'x; calc' }, { ...good, kind: 'terminal' }, { ...good, label: 'a\nb', topic: 'T', mode: 'free' }, good, { ...good, session: U[2], label: 'Name' }] }), save: () => {} });
  equal(l.closed.map(e => [e.session, e.label, e.topic, e.mode]), [[U[1], '', '', undefined], [U[2], 'Name', '', undefined]], 'loaded');
});
await test('Hook server: only a UUID is handed on as a session, only a known permission_mode word is shown, SessionEnd clears it', async () => {
  const hs = new HookServer(ROOT + '/hk', () => {}); await hs.start(); hs.register('w1', FOLDER, 'claude'); const got = []; hs.onSession = (id, s) => got.push(s);
  const post = (ev, body) => fetch(`${hs.base}/h/w1/${ev}`, { method: 'POST', headers: { 'X-Terminal-Token': hs.tokenOf('w1') }, body: JSON.stringify(body) });
  for (const bad of ['abc def; calc "x"', U[0] + '\n', 'x'.repeat(50), 5]) await post('UserPromptSubmit', { session_id: bad });
  equal(got, [], 'bad ids are not handed on'); await post('UserPromptSubmit', { session_id: U[0].toUpperCase(), permission_mode: 'acceptEdits' }); equal(got, [U[0]], 'good id, lower case'); equal(hs.stateOf('w1').mode, 'acceptEdits', 'mode');
  await post('PreToolUse', { session_id: U[0], permission_mode: 'free; calc' }); equal(hs.stateOf('w1').mode, 'acceptEdits', 'a word that is not on the list changes nothing');
  await post('PreToolUse', { session_id: U[0], permission_mode: 'bypassPermissions' }); equal(hs.stateOf('w1').mode, 'bypassPermissions', 'bypass reported'); await post('PreToolUse', { session_id: U[0] }); equal(hs.stateOf('w1').mode, 'bypassPermissions', 'stays until a new report');
  await post('SessionEnd', { session_id: U[0], permission_mode: 'bypassPermissions' }); equal(hs.stateOf('w1').mode, null, 'SessionEnd clears'); hs.close();
});
await test('Updates of Claude Code: switched on for WinGet and Homebrew, the choice of the user counts, nothing else is inherited', () => {
  const { Sessions } = rq('../sessions.js'), NAME = 'CLAUDE_CODE_PACKAGE_MANAGER_AUTO_UPDATE', names = [NAME, 'DISABLE_AUTOUPDATER', 'DISABLE_UPDATES', 'CLAUDE_CODE_SIMPLE'], before = names.map(n => process.env[n]);
  const get = own => { for (const n of names) delete process.env[n]; Object.assign(process.env, own); return Sessions.prototype.environment.call({ hookBin: 'x' }, 'w1', { base: 'x', oscOf: () => 'x', tokenOf: () => 'x' }, ''); };
  try {
    equal(get({})[NAME], '1', 'on by default'); equal(get({ [NAME]: '0' })[NAME], '0', 'switched off by the user'); equal(get({ [NAME]: '1' })[NAME], '1', 'switched on by the user');
    equal(get({ DISABLE_AUTOUPDATER: '1' })[NAME], undefined, 'no updates in the background'); equal(get({ DISABLE_UPDATES: '1' })[NAME], undefined, 'no updates at all'); equal(get({ CLAUDE_CODE_SIMPLE: '1' }).CLAUDE_CODE_SIMPLE, undefined, 'the rest of a surrounding session stays out');
  } finally { names.forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; }); }
});

/* ---------- the app: first run, events, quit ---------- */
const TREE = { dir: 'x', r: .2, a: { id: 'w1' }, b: { dir: 'x', r: .25, a: { id: 'w2' }, b: { dir: 'x', r: .33, a: { id: 'w3' }, b: { dir: 'x', r: .5, a: { id: 'w4' }, b: { id: 'w5' } } } } };
const STATE = makeState(['w1', 'w2', 'w3', 'w4', 'w5'], TREE); ['w1', 'w4', 'w5'].forEach(id => STATE.panes[id].kind = 'claude'); ['w2', 'w3'].forEach(id => STATE.panes[id].kind = 'codex');
const DATA = T + '/ud-resume';
let a = await launch({ dataDir: DATA, state: STATE, env: ENV }); await a.wait(2500); for (const id of ['w1', 'w2', 'w3', 'w4', 'w5']) await ready(a, id);
const UR = {}, TK = {};
for (const id of ['w1', 'w2', 'w3', 'w4', 'w5']) { await command(a, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); UR[id] = m[1]; TK[id] = m[2]; }
const post = (id, ev, body) => fetch(UR[id] + ev, { method: 'POST', headers: { 'X-Terminal-Token': TK[id] }, body: JSON.stringify(body) });
const head = (c, id) => c.js(`(()=>{const m=document.querySelector('.pane[data-id="${id}"] .head .mode');return {hidden:m.hidden,text:m.textContent.trim(),free:m.classList.contains('free'),color:getComputedStyle(m).color,border:getComputedStyle(m).borderTopColor}})()`);
const grey = rgb => { const v = rgb.match(/\d+/g).slice(0, 3).map(Number); return Math.max(...v) - Math.min(...v) <= 24; };

await test('New Claude and Codex windows start as before: no resume, no mode argument', () => {
  const c = claudeCalls(), x = codexCalls().filter(k => k.argv.some(s => s.startsWith('hooks.'))); equal(c.length, 3, 'claude calls'); for (const k of c) { equal(k.argv.length, 2, 'only --settings'); equal(k.argv[0], '--settings', 'settings'); check(k.hasHookUrl, 'hook address in the environment'); equal(k.autoUpdate, '1', 'update switch reaches claude'); }
  equal(x.length, 2, 'codex calls'); for (const k of x) equal(k.argv, hooksFlat, 'codex gets only the hooks');
});
await test('The real mode follows the reports: bypass shows a calm sign in head and sidebar, no amber, and goes away again', async () => {
  await post('w1', 'UserPromptSubmit', { session_id: U[0], prompt: SENT, permission_mode: 'bypassPermissions' }); await a.wait(400);
  let h = await head(a, 'w1'); equal([h.hidden, h.text, h.free], [false, say('mode.free'), true], 'head'); check(grey(h.color) && grey(h.border), 'neutral colors: ' + h.color + ' ' + h.border);
  const side = await a.js(`document.querySelector('.session[data-id="w1"]').innerText`); check(side.includes(say('mode.free')), 'sidebar: ' + side); equal((await head(a, 'w2')).hidden, true, 'other windows show nothing');
  await post('w1', 'PreToolUse', { session_id: U[0], permission_mode: 'acceptEdits', tool_name: 'Bash', tool_input: { command: 'ls' } }); await a.wait(300); h = await head(a, 'w1'); equal([h.hidden, h.text, h.free], [false, say('mode.edits'), false], 'edits'); check(!(await a.js(`document.querySelector('.session[data-id="w1"]').innerText`)).includes(say('mode.free')), 'sidebar sign gone');
  await post('w1', 'PostToolUse', { session_id: U[0], permission_mode: 'default', tool_name: 'Bash', tool_input: { command: 'ls' } }); await a.wait(300); equal((await head(a, 'w1')).hidden, true, 'default shows nothing');
  await post('w1', 'Stop', { session_id: U[0], permission_mode: 'bypassPermissions' }); await a.wait(300); equal((await head(a, 'w1')).free, true, 'bypass again, stays until the end of the session');
});
await test('Narrow window: the sign for a window that never asks keeps its symbol and its name, and never pushes the state out of sight', async () => {
  await post('w1', 'PermissionRequest', { session_id: U[0], permission_mode: 'bypassPermissions', tool_name: 'Bash', tool_input: { command: 'x' } }); await a.wait(300);
  const look = w => a.js(`(() => { const p = document.querySelector('.pane[data-id="w1"]'); p.style.maxWidth = '${w}'; const m = p.querySelector('.head .mode'), g = p.querySelector('.head .state svg, .head .state .glyph') || p.querySelector('.head .state').firstElementChild, r = g.getBoundingClientRect(), b = p.getBoundingClientRect(), s = m.querySelector('svg').getBoundingClientRect(); const out = [r.width > 0 && r.right <= b.right + .5, s.width > 0 && s.right <= b.right + .5, m.getAttribute('aria-label')]; p.style.maxWidth = ''; return out; })()`);
  for (const w of ['9rem', '16rem', '28rem']) equal(await look(w), [true, true, say('mode.free')], w + ': state and sign are in sight');
  await post('w1', 'Stop', { session_id: U[0], permission_mode: 'bypassPermissions' }); await a.wait(200);
});
await test('Sessions are noted from the reports; a bad id changes nothing', async () => {
  await post('w2', 'SessionStart', { session_id: U[1], model: 'gpt-x' }); await post('w3', 'SessionStart', { session_id: U[2] }); await post('w4', 'UserPromptSubmit', { session_id: U[3], prompt: SENT }); await post('w5', 'UserPromptSubmit', { session_id: U[4] });
  await post('w3', 'UserPromptSubmit', { session_id: 'abc def; calc "x"', prompt: SENT }); await post('w3', 'Stop', { session_id: U[2] + '\n' }); await a.wait(500);
});
await quitApp(a);
await test('resume.json holds kind, id, folder and time only: no prompt, no mode, bad id not kept', () => {
  const j = JSON.parse(readFileSync(DATA + '/resume.json', 'utf8')); equal(Object.keys(j.panes).sort(), ['w1', 'w2', 'w3', 'w4', 'w5'], 'windows');
  equal([j.panes.w1.session, j.panes.w2.session, j.panes.w3.session, j.panes.w4.session, j.panes.w5.session], U, 'ids');
  for (const e of Object.values(j.panes)) { equal(Object.keys(e).sort(), ['at', 'folder', 'kind', 'session'], 'fields'); check(Math.abs(Date.now() - e.at) < 600000, 'time'); }
  equal([j.panes.w1.kind, j.panes.w2.kind], ['claude', 'codex'], 'kinds'); equal(same(j.panes.w1.folder), same(FOLDER), 'folder');
  const hits = []; const walk = d => { for (const n of readdirSync(d, { withFileTypes: true })) { const p = d + '/' + n.name; if (n.isDirectory()) walk(p); else if (statSync(p).size < 3e6) { const s = readFileSync(p, 'utf8'); if (s.includes(SENT) || /bypassPermissions/.test(s)) hits.push(n.name); } } }; walk(DATA);
  equal(hits, [], 'files with a prompt or the bypass word');
});

/* ---------- restart ---------- */
rmSync(claudeFile(U[3]));
const before = { c: claudeCalls().length, x: codexCalls().length };
a = await launch({ dataDir: DATA, clean: false, env: ENV }); await a.wait(1500);
const card = id => a.js(`document.querySelector('.pane[data-id="${id}"] .offer').innerText`);
await test('After a restart nothing starts by itself: every window with a remembered session waits for a click', async () => {
  await a.wait(4000); equal([claudeCalls().length, codexCalls().length], [before.c, before.x], 'no program was started');
  equal(await a.js('Object.keys(TERM)'), [], 'no terminal was started'); equal(await a.js('JSON.stringify(order.map(id=>!!panes[id].offer))'), JSON.stringify([true, true, true, true, true]), 'all five wait');
  for (const id of ['w1', 'w2', 'w3', 'w5']) { const t = await card(id); check(t.includes(say('resume.go')) && t.includes(say('resume.fresh')) && /\d\d:\d\d/.test(t) && t.includes(say('resume.when', { time: '@@' }).split('@@')[0].trim()), id + ': ' + t); }
  const g = await card('w4'); check(g.includes(say('resume.gone')) && g.includes(say('resume.fresh')) && !g.includes(say('resume.go')), 'gone: ' + g);
  check((await a.js('document.querySelector(\'.pane[data-id="w2"] .state\').textContent')).includes(say('resume.state')), 'state word'); equal(await a.js('document.querySelector(\'.pane[data-id="w2"] .hint\').hidden'), true, 'no hooks hint before the start');
  check((await a.js('document.querySelector("#topbar").innerText')).includes(say('resume.all')), 'continue all in the top bar');
  equal(await a.js('document.activeElement.dataset.cmd + "|" + (document.activeElement.closest(".pane").dataset.id === active)'), 'resumeSession|true', 'continue is preselected in the active window');
  await a.screenshot(ROOT + '/offer.png');
});
await test('Continue starts claude through the function with --resume and the id from memory, no mode, in the session folder', async () => {
  await a.click('.pane[data-id="w1"] [data-cmd="resumeSession"]'); check(await until(a, () => claudeCalls().length > before.c, 15000), 'claude was started'); const k = claudeCalls().at(-1);
  equal(k.argv[0], '--settings', 'through the function (settings file)'); equal(k.argv.slice(2), ['--resume', U[0]], 'arguments'); check(k.hasHookUrl, 'hooks reach it'); equal(same(k.cwd), same(FOLDER), 'folder');
  await ready(a, 'w1'); equal(await a.js('panes.w1.offer'), null, 'card gone'); equal(await a.js('document.querySelector(\'.pane[data-id="w1"] .term\').hidden'), false, 'terminal shown');
  check(!k.argv.includes('--permission-mode'), 'the mode of the old session (bypass) is not taken over');
});
await test('Start new forgets the remembered session and starts without --resume', async () => {
  const n = claudeCalls().length; await a.click('.pane[data-id="w5"] [data-cmd="freshSession"]'); check(await until(a, () => claudeCalls().length > n, 15000), 'started'); equal(claudeCalls().at(-1).argv.length, 2, 'only --settings');
  check(!('w5' in JSON.parse(readFileSync(DATA + '/resume.json', 'utf8')).panes), 'forgotten in the file');
});
await test('Continue all starts the others with codex resume <id> (hooks included), a gone one stays and offers a new start', async () => {
  const n = codexCalls().length; await a.click('#topbar [data-cmd="resumeAll"]'); check(await until(a, () => codexCalls().length >= n + 2, 20000), 'both started'); const k = codexCalls().slice(n);
  equal(k.map(x => x.argv.slice(-2)).sort(), [['resume', U[1]], ['resume', U[2]]], 'ids'); for (const x of k) equal(x.argv.slice(0, -2), hooksFlat, 'hooks');
  equal(await a.js('JSON.stringify([panes.w2.offer, panes.w3.offer, !!panes.w4.offer?.gone])'), '[null,null,true]', 'w4 still waits, gone'); check(!(await a.js('document.querySelector("#topbar").innerText')).includes(say('resume.all')), 'button gone');
  const c = claudeCalls().length; await a.click('.pane[data-id="w4"] [data-cmd="freshSession"]'); check(await until(a, () => claudeCalls().length > c, 15000), 'w4 fresh'); equal(claudeCalls().at(-1).argv.length, 2, 'no resume');
});
await test('The interface cannot slip anything into the command: unknown session, odd modes, extra fields', async () => {
  const n = claudeCalls().length, x = codexCalls().length; const base = { folder: FOLDER, cols: 80, rows: 24 };
  equal(await a.js(`bridge.start(${JSON.stringify({ id: 'w9', kind: 'claude', ...base, resume: true })}).then(r=>[r.ok,r.gone])`), [false, true], 'resume without memory'); equal(claudeCalls().length, n, 'nothing started');
  await a.js(`bridge.start(${JSON.stringify({ id: 'w9', kind: 'claude', ...base, mode: 'bypassPermissions; calc', session: 'x y; z', launch: ['--evil'] })})`); check(await until(a, () => claudeCalls().length > n, 15000), 'started'); equal(claudeCalls().at(-1).argv.length, 2, 'odd mode is normal, extra fields ignored'); await a.js("bridge.end('w9')");
  await a.js(`bridge.start(${JSON.stringify({ id: 'w8', kind: 'codex', ...base, mode: 'free' })})`); check(await until(a, () => codexCalls().length > x, 15000), 'codex started'); equal(codexCalls().at(-1).argv, hooksFlat, 'codex has no free mode'); await a.js("bridge.end('w8')");
});

/* ---------- the dialog ---------- */
await a.js("panes.w2.label='My window'; panes.w3.topic='Export invoices'; 0");
for (const id of ['w4', 'w5', 'w2', 'w3']) { await a.js(`closePane('${id}', true); 0`); await a.wait(500); } await a.js("focusPane('w1')");
await test('Recently closed: dialog and palette offer the chats of closed windows, the interface never sees the session id', async () => {
  check(await until(a, () => a.js('closedChats.length === 2'), 5000), 'two: ' + await a.js('JSON.stringify(closedChats)')); const raw = await a.js('bridge.closedList().then(JSON.stringify)'); check(!U.some(u => raw.includes(u)), 'an id reached the interface');
  await a.js('openNewDialog(active); 0'); await a.wait(300); const t = await a.js(`[...document.querySelectorAll('#newDialog [data-closed]')].map(b => b.innerText)`); check(t.length === 2 && t[0].includes('Export invoices') && t[1].includes('My window'), 'newest first, with names: ' + JSON.stringify(t)); await a.screenshot(ROOT + '/closed.png');
  await a.js(`document.querySelector('#newDialog').close(); openPalette(); 0`); await a.wait(200); await a.type('invoices'); await a.wait(200); equal(await a.js(`document.querySelectorAll('#hits .item').length`), 1, 'found in the palette'); await a.js(`document.querySelector('#palette').close(); 0`);
  const disk = readFileSync(DATA + '/resume.json', 'utf8'); check(disk.includes('My window') && !disk.includes('Export invoices'), 'own name saved, topic not');
});
await test('Recently closed: a click continues exactly this session and brings the name back, Ctrl+Shift+T takes the newest, then nothing is left', async () => {
  let n = codexCalls().length; await a.js('openNewDialog(active); 0'); await a.wait(300); await a.click('#newDialog [data-closed] + [data-closed]'); check(await until(a, () => codexCalls().length > n, 15000), 'started'); equal(codexCalls().at(-1).argv, [...hooksFlat, 'resume', U[1]], 'the chosen one'); equal(await a.js('panes[active].label'), 'My window', 'name');
  check(await until(a, () => a.js('closedChats.length === 1 && !reopening'), 8000), 'one left'); n = codexCalls().length; await a.js('focusTerminal(active); 0'); await a.press('t', 'CS'); check(await until(a, () => codexCalls().length > n, 15000), 'started by key'); equal(codexCalls().at(-1).argv.slice(-2), ['resume', U[2]], 'the newest');
  check(await until(a, () => a.js('closedChats.length === 0 && !reopening'), 8000), 'none left'); const o = await a.js('order.length'); await a.press('t', 'CS'); await a.wait(600); equal(await a.js('order.length'), o, 'nothing opens');
  n = codexCalls().length; equal(await a.js(`bridge.start(${JSON.stringify({ id: 'w90', kind: 'codex', folder: FOLDER, cols: 80, rows: 24, closed: 1 })}).then(r => [r.ok, r.gone])`), [false, true], 'a used key starts nothing'); await a.wait(500); equal(codexCalls().length, n, 'no start');
  await a.js(`order.filter(id => id !== 'w1').forEach(id => closePane(id, true)); 0`); await a.wait(800); await a.js("focusPane('w1')");
});
const dlg = () => a.js(`(()=>{const d=document.querySelector('#newDialog');return {open:d.open,modes:[...d.querySelectorAll('[data-approval]')].map(b=>b.innerText+(b.getAttribute('aria-pressed')==='true'?'*':'')),hint:d.querySelector('.mode-hint')?.innerText||'',kinds:[...d.querySelectorAll('[data-kind]')].map(b=>b.innerText+(b.getAttribute('aria-pressed')==='true'?'*':''))}})()`);
const openDlg = async () => { await a.js('document.querySelector("#newDialog").open&&document.querySelector("#newDialog").close(); openNewDialog(active)'); await a.wait(300); };
await test('Dialog: the approvals row, Normal preselected, one sentence per choice, the last one warns; Codex has two, Terminal none', async () => {
  /* the two sentences that matter are checked word for word, in both languages: "Normal" must not promise questions, "No questions" must warn */
  const WORDING = { en: { normal: 'in your Claude settings', free: 'Claude may run almost anything right away, including deleting. Best used only in projects where everything is committed.' }, de: { normal: 'in deinen Claude-Einstellungen', free: 'Claude darf fast alles sofort ausführen, auch löschen. Am besten nur in Projekten, die committet sind.' } };
  let d;
  for (const lang of ['en', 'de']) {
    await useLanguage(a, lang); await openDlg(); d = await dlg(); equal(d.modes, [say('mode.normal', {}, lang) + '*', say('mode.edits', {}, lang), say('mode.auto', {}, lang), say('mode.free', {}, lang)], lang + ': claude row'); check(d.hint.includes(WORDING[lang].normal), lang + ': no switch is passed, so the settings decide, and the sentence must not promise questions: ' + d.hint);
    await a.click('#newDialog [data-approval="free"]'); d = await dlg(); equal(d.modes[3], say('mode.free', {}, lang) + '*', lang + ': selected'); check(d.hint.includes(WORDING[lang].free), lang + ': ' + d.hint);
    if (lang === 'de') await a.screenshot(ROOT + '/dialog.png');
  }
  await useLanguage(a, 'en'); await a.js('document.querySelector("#newDialog").close(); 0'); await openDlg();
  await a.click('#newDialog [data-kind="codex"]'); d = await dlg(); equal(d.modes, [say('mode.normal') + '*', say('mode.auto')], 'codex row, back to normal'); await a.click('#newDialog [data-kind="terminal"]'); equal((await dlg()).modes, [], 'terminal has no row');
  await a.click('#newDialog [data-kind="claude"]'); equal((await dlg()).modes[0], say('mode.normal') + '*', 'normal after switching');
});
await test('Never remembered: after reopening, after splitting and after opening a window the choice is Normal again', async () => {
  await a.click('#newDialog [data-approval="free"]'); await a.js('document.querySelector("#newDialog").close()'); await a.wait(200); await openDlg(); equal((await dlg()).modes[0], say('mode.normal') + '*', 'reopened');
  await a.click('#newDialog [data-approval="free"]'); await a.js('document.querySelector("#newDialog").close(); openNewDialog(active, "x")'); await a.wait(300); equal((await dlg()).modes[0], say('mode.normal') + '*', 'split question');
  await a.js('document.querySelector("#newDialog").close()');
});
const newClaude = async (mode) => { const n = claudeCalls().length, ids = await a.js('order.length'); await openDlg(); if (mode) await a.click(`#newDialog [data-approval="${mode}"]`); await a.click('#newDialog [data-same]'); check(await until(a, () => claudeCalls().length > n, 15000), 'started ' + mode); const k = claudeCalls().at(-1); await a.js('closePane(order.at(-1), true); 0'); await a.wait(500); return k.argv.slice(2); };
await test('Enter on the freshly opened dialog opens a normal window, even after "No questions" was chosen before', async () => {
  await openDlg(); await a.click('#newDialog [data-approval="free"]'); await a.js('document.querySelector("#newDialog").close()'); await a.wait(200);
  const n = claudeCalls().length; await openDlg(); await a.press('Enter'); check(await until(a, () => claudeCalls().length > n, 15000), 'started'); equal(claudeCalls().at(-1).argv.slice(2), [], 'no mode argument'); await a.js('closePane(order.at(-1), true); 0'); await a.wait(500);
});
await test('Each Claude mode gives exactly its arguments', async () => {
  equal(await newClaude(null), [], 'normal'); equal(await newClaude('edits'), ['--permission-mode', 'acceptEdits'], 'edits'); equal(await newClaude('auto'), ['--permission-mode', 'auto'], 'auto'); equal(await newClaude('free'), ['--permission-mode', 'bypassPermissions'], 'free');
});
await test('Codex: Normal gives the hooks only, "Checked automatically" adds --approve-for-me', async () => {
  const run = async mode => { const n = codexCalls().length; await openDlg(); await a.click('#newDialog [data-kind="codex"]'); if (mode) await a.click(`#newDialog [data-approval="${mode}"]`); await a.click('#newDialog [data-same]'); check(await until(a, () => codexCalls().length > n, 15000), 'started'); const k = codexCalls().at(-1); await a.js('closePane(order.at(-1), true); 0'); await a.wait(500); return k.argv; };
  equal(await run(null), hooksFlat, 'normal'); equal(await run('auto'), [...hooksFlat, '--approve-for-me'], 'auto');
});
await test('After the window with "No questions" was opened and the app quit, nothing of it is saved and the window starts normal', async () => {
  const n = claudeCalls().length; await openDlg(); await a.click('#newDialog [data-approval="free"]'); await a.click('#newDialog [data-same]'); check(await until(a, () => claudeCalls().length > n, 15000), 'started'); await a.wait(800);
  await quitApp(a); for (const f of ['state.json', 'resume.json']) { const s = existsSync(DATA + '/' + f) ? readFileSync(DATA + '/' + f, 'utf8') : ''; check(!/bypass|free|permission/i.test(s), f + ' mentions the mode'); }
  const m = claudeCalls().length; a = await launch({ dataDir: DATA, clean: false, env: ENV }); await a.wait(3000); check(await until(a, () => claudeCalls().length >= m + 1, 20000), 'the window without a memory starts'); await a.wait(1000); equal(claudeCalls().slice(m).map(k => k.argv.length), [2], 'one start, no mode argument after the restart'); equal(await a.js('!!panes.w1.offer'), true, 'the window with a memory waits');
  await a.screenshot(ROOT + '/restart.png');
});
await quitApp(a);

/* ---------- a foreign resume.json ---------- */
const BAD = 'abc def; calc "x"', now = Date.now();
const FSTATE = makeState(['w1', 'w2', 'w3', 'w4'], { dir: 'x', r: .25, a: { id: 'w1' }, b: { dir: 'x', r: .33, a: { id: 'w2' }, b: { dir: 'x', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } } }); for (const id of ['w1', 'w2', 'w3', 'w4']) FSTATE.panes[id].kind = 'claude';
const e = (session, extra = {}) => ({ kind: 'claude', session, folder: FOLDER, at: now - 5000, ...extra });
const m0 = claudeCalls().length;
a = await launch({ dataDir: T + '/ud-resume-foreign', state: FSTATE, env: ENV, prepare: d => writeFileSync(d + '/resume.json', JSON.stringify({ v: 1, panes: { w1: e(BAD), w2: e(U[0], { mode: 'free', launch: ['--evil'] }), w3: e(U[0], { at: now + 3600000 }), w4: e(U[0] + '\n'), 'w5; x': e(U[0]) } })) });
await test('The time on the card: today only the time, in the last days the weekday, before that the date', async () => {
  check(await until(a, () => a.js('typeof pastText === "function"')), 'the page is loaded');
  for (const [lang, locale, join] of [['en', 'en-GB', ' '], ['de', 'de-DE', '. ']]) { /* the format follows the language: the 24-hour clock in both, the day before the month in both */
    await useLanguage(a, lang);
    const t = await a.js(`[0, 2, 20].map(d => { const x = new Date(); x.setDate(x.getDate() - d); x.setHours(0, 0, 5, 0); return [pastText(x.getTime() / 1000), x.toLocaleDateString('${locale}', { weekday: 'long' }), x.getDate() + '${join}' + x.toLocaleDateString('${locale}', { month: 'long' })]; })`);
    equal([t[0][0], t[1][0], t[2][0]], ['00:00', t[1][1] + ' 00:00', t[2][2] + ' 00:00'], lang + ': times');
  }
  await useLanguage(a, 'en');
});
await test('A foreign resume.json: bad ids and times are dropped, a good entry offers, extra fields never reach the command', async () => {
  check(await until(a, () => claudeCalls().length >= m0 + 3, 20000), 'three windows started'); await a.wait(1500); equal(claudeCalls().length, m0 + 3, 'exactly three'); for (const k of claudeCalls().slice(m0)) equal(k.argv.length, 2, 'normal start');
  equal(await a.js('JSON.stringify(order.map(id=>!!panes[id].offer))'), '[false,true,false,false]', 'only the good one waits');
  await a.click('.pane[data-id="w2"] [data-cmd="resumeSession"]'); check(await until(a, () => claudeCalls().length > m0 + 3, 15000), 'continued'); equal(claudeCalls().at(-1).argv.slice(2), ['--resume', U[0]], 'only the id');
  check(!claudeCalls().some(k => JSON.stringify(k.argv).match(/evil|calc|free/)), 'nothing foreign in any command');
});
await quitApp(a);
finish();

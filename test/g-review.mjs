/* Test group: the faults found by the review of 17.12.2026, so that they do not come back. Runs alone with: npm test -- review
   Where a failing answer of the main process is needed, the function of the page is run with a stand-in for `bridge` (the real one cannot be replaced from the page). */
import { rmSync } from 'node:fs'; import http from 'node:http';
import { say, launch, mkdirSync, readFileSync, writeFileSync, createRequire, T, test, equal, check, makeState, quitApp, closeWindow, appAlive, execFileSync, text, ready, command, until, finish } from './shared.mjs';
const rq = createRequire(import.meta.url), { HookServer } = rq('../hooks.js'), RS = rq('../resume.js'), PK = rq('../pictures.js'), PI = rq('../project-icons.js');
const ROOT = T + '/review', A = ROOT + '/proj-a', B = ROOT + '/proj-b', C = ROOT + '/proj-c', HOME = ROOT + '/home', U = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
rmSync(ROOT, { recursive: true, force: true }); for (const d of [A, B, C, HOME + '/.claude/projects/p']) mkdirSync(d, { recursive: true });

await test('Hooks: a report whose body arrives after its window was closed and replaced changes nothing in the new window', async () => {
  const hs = new HookServer(ROOT + '/hk', () => {}); await hs.start(); hs.register('w1', A, 'claude'); const url = new URL(hs.base), seen = []; hs.onSession = (id, s) => seen.push(s);
  for (const [event, body] of [['UserPromptSubmit', { session_id: U[0], permission_mode: 'bypassPermissions' }], ['StatusLine', { sessionId: U[0], model: 'Old' }]]) {
    const raw = JSON.stringify(body), q = http.request({ host: url.hostname, port: url.port, path: `/h/w1/${event}`, method: 'POST', headers: { 'X-Terminal-Token': hs.tokenOf('w1'), 'Content-Length': Buffer.byteLength(raw) } });
    const answer = new Promise((ok, no) => { q.on('response', r => { r.resume(); ok(r.statusCode); }); q.on('error', no); }); q.write(raw.slice(0, 5)); await new Promise(r => setTimeout(r, 200));
    hs.remove('w1'); hs.register('w1', B, 'claude'); q.end(raw.slice(5)); equal(await answer, 403, event + ' is refused'); equal([hs.stateOf('w1').state, hs.stateOf('w1').mode, seen], ['ready', null, []], event + ': the new window is untouched');
  }
  hs.close();
});
await test('Hooks: a session that had ended and is continued by hand in the same window is followed again', async () => {
  const hs = new HookServer(ROOT + '/hk2', () => {}); await hs.start(); hs.register('w1', A, 'claude'); const seen = []; hs.onSession = (id, s) => seen.push(s);
  const post = (e, body) => fetch(`${hs.base}/h/w1/${e}`, { method: 'POST', headers: { 'X-Terminal-Token': hs.tokenOf('w1') }, body: JSON.stringify(body) });
  for (const u of U) { await post('UserPromptSubmit', { session_id: u }); await post('SessionEnd', { session_id: u }); } await post('UserPromptSubmit', { session_id: U[0] }); equal(seen, [U[0], U[1], U[0]], 'the first one is the current one again'); hs.close();
});
await test('Pictures: whoever writes a description never has a file of the project sent, not even when it is one endless word', async () => {
  writeFileSync(A + '/README.md', 'GEHEIME-PROJEKTBESCHREIBUNG'); const sent = []; const m = new PK.PictureMaker({ countCall: () => {}, advise: (p, prompt) => { sent.push(prompt); return Promise.resolve({ ok: false, error: 'error' }); }, cancelAdvice: () => {} });
  const draw = d => m.draw({ provider: 'claude', project: A, description: d }); await draw('x'.repeat(260)); equal(sent.length, 1, 'one request'); check(!sent[0].includes('GEHEIME'), 'the file is not in it'); check(sent[0].includes('x'.repeat(150)), 'the word is, cut');
  await draw(''); check(sent[1]?.includes('GEHEIME'), 'control: without a description the file is used');
});
await test('Automatic picture: one word counts once, even if two keywords fit it', () => equal(PI.scoreText('Roboter'), { robot: 1 }, 'score'));
await test('Search for a session: what could not be looked through completely is offered, not called gone', () => {
  const home = ROOT + '/many'; for (let i = 0; i < 5001; i++) mkdirSync(`${home}/.claude/projects/p${i}`, { recursive: true });
  equal([RS.sessionExists('claude', U[0], { home, env: {} }), RS.sessionExists('claude', U[0], { home: HOME, env: {} })], [true, false], 'unfinished search, finished search');
});

/* ---------- the app ---------- */
const DATA = T + '/ud-review', now = Date.now(), STATE = makeState(['w1', 'w2', 'w3', 'w4'], { dir: 'x', r: .5, a: { dir: 'y', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'y', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } });
Object.assign(STATE.panes, { w1: { folder: A, kind: 'terminal' }, w2: { folder: B, kind: 'terminal' }, w3: { folder: A, kind: 'terminal' }, w4: { folder: C, kind: 'claude' } });
writeFileSync(`${HOME}/.claude/projects/p/${U[0]}.jsonl`, '{}\n');
let a = await launch({ dataDir: DATA, state: STATE, env: { TERMINAL_TEST_SKILLS_HOME: HOME }, prepare: d => writeFileSync(d + '/resume.json', JSON.stringify({ v: 1, panes: { w4: { kind: 'claude', session: U[0], folder: C, at: now - 60000 } } })) }); await a.wait(2500);
for (const id of ['w1', 'w2', 'w3']) await ready(a, id);
/* runs a function of the page with its own bridge */
const withBridge = async (name, stub, call) => { const src = await a.js(name + '.toString()'); return a.js(`(() => { const bridge = ${stub}; ${src}; return (async () => ${call})(); })()`); };

await test('Continuing: no answer to "is there a session" means waiting for a click, never a start', async () => {
  const r = await withBridge('startOrOffer', '{ resumeOffer: () => Promise.reject(new Error("x")) }', `{ const before = panes.w4.offer; const r = await startOrOffer('w4'); const o = panes.w4.offer, t = !!TERM.w4; panes.w4.offer = before; updatePane('w4'); return [r, !!o, t]; }`); equal(r, [false, true, false], 'not started, the card is there');
});
await test('Continuing: a start that fails says why on the card, leaves no terminal behind, and the old session is still remembered', async () => {
  check(await a.js('!!panes.w4.offer'), 'the window waits'); rmSync(C, { recursive: true, force: true }); for (let i = 0; i < 2; i++) { await a.js(`continuePane('w4', false)`); }
  equal(await a.js(`(() => { const p = document.querySelector('.pane[data-id="w4"]'); return [!!panes.w4.offer, p.querySelector('.offer').hidden, p.querySelector('.offer').innerText.includes(${JSON.stringify(say('err.folderGone'))}), p.querySelectorAll('.xterm').length, !!TERM.w4]; })()`), [true, false, true, 0, false], 'card with the reason, no terminal');
  mkdirSync(C, { recursive: true }); equal((await a.js(`bridge.resumeOffer('w4', 'claude')`))?.gone, false, 'the session can still be continued'); check(readFileSync(DATA + '/resume.json', 'utf8').includes(U[0]), 'and is still saved');
});
await test('Terminal: a size that changes while the shell is starting reaches the shell', async () => {
  await a.js(`(() => { bridge.end('w1'); TERM.w1.term.dispose(); delete TERM.w1; })(); 0`); await a.wait(1500);
  await a.js(`(() => { const p = startTerm('w1'); const h = document.querySelector('.pane[data-id="w1"] .term'); h.style.width = '260px'; fitPane('w1'); window.ST = p; })(); 0`); await a.js('ST'); await ready(a, 'w1'); await command(a, 'w1', '"W=" + $Host.UI.RawUI.WindowSize.Width', 900);
  equal(+(await text(a, 'w1')).match(/W=(\d+)/g).at(-1).slice(2), await a.js('TERM.w1.term.cols'), 'the shell has the width of the terminal'); await a.js(`document.querySelector('.pane[data-id="w1"] .term').style.width = ''; fitPane('w1'); 0`);
});
await test('Own name: if the main process does not answer, the name stays', async () => {
  await a.js(`panes.w2.label = 'Mein Name'; openRename('w2'); document.querySelector('#renameInput').value = 'Neu'; 0`); await withBridge('saveRename', '{ cleanLabel: () => Promise.reject(new Error("x")) }', 'saveRename()'); equal(await a.js('panes.w2.label'), 'Mein Name', 'label');
});
await test('Titles: only the spinner in front is ignored, "/Build" and "Build" are two titles; a long title with wide characters is not cut in the middle of one', async () => {
  equal(await a.js(`[titleKey('/Build') === titleKey('Build'), titleKey('✳ Build') === titleKey('⠂ Build')]`), [false, true], 'keys');
  await command(a, 'w3', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(a, 'w3')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); await fetch(m[1] + 'UserPromptSubmit', { method: 'POST', headers: { 'X-Terminal-Token': m[2] }, body: JSON.stringify({ session_id: U[1], prompt: 'x' }) });
  await a.js(`TERM.w3.term.write('\\x1b]2;a' + '\u{1D49C}'.repeat(79) + '\\x07'); 0`); check(await until(a, () => a.js(`[...panes.w3.topic].length > 60`), 5000), 'the topic arrived: ' + await a.js('panes.w3.topic')); equal(await a.js('[panes.w3.topic.isWellFormed(), [...panes.w3.topic].length]'), [true, 80], 'whole characters, all of them');
});
await test('Sidebar: after the pointer leaves the list for another part of the bar, the order catches up', async () => {
  const r = await a.js(`(() => { updateSettings({ sidebarSort: 'importance' }); sidebarHover = true; panes.w2.state = 'waiting'; renderSidebar(); const held = deferredRender; document.querySelector('#sidebar .sessions').parentElement.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); const out = [held, deferredRender, importanceOrder[0]]; panes.w2.state = 'ready'; renderSidebar(); updateSettings({ sidebarSort: 'project' }); return out; })()`); equal(r, [true, false, 'w2'], 'held back, then caught up');
});
await test('Sidebar: closing the first window of a project does not move the project', async () => {
  const names = () => a.js('projectGroups().map(g => g.project.split(/[\\\\/]/).pop())'); equal(await names(), ['proj-a', 'proj-b', 'proj-c'], 'before'); await a.js(`closePane('w1', true)`); await a.wait(400); equal(await names(), ['proj-a', 'proj-b', 'proj-c'], 'after'); await a.js(`closePane('w3', true)`); await a.wait(400); equal(await names(), ['proj-b', 'proj-c'], 'the last window takes the project along');
});
await test('Setup: skipping while the choice of the tips is being applied leaves them off; a step that is only passed changes nothing, even if the writer cannot be found', async () => {
  equal(await a.js(`(async () => { setupDone = false; await openSetup(); setupGo(2); setupTipsDraft = 'claude'; setupTipsTouched = true; setupAvail = { claude: true, codex: true }; const p = setupNext(); setupFinish(); await p; await new Promise(r => setTimeout(r, 300)); return [tipsPrefs.on, setupIsOpen(), setupStep]; })()`), [false, false, 2], 'off, closed, no step further');
  equal(await a.js(`(async () => { const keep = [tipsPrefs, tipsData]; tipsPrefs = { on: true, provider: 'claude' }; tipsData = { ...tipsData, enabled: true }; await openSetup(); setupAvail = { claude: false, codex: false }; setupGo(2); await setupNext(); const on = tipsPrefs.on; setupFinish(); [tipsPrefs, tipsData] = keep; return on; })()`), true, 'what was on stays on');
});
await quitApp(a);
await test('A damaged order in state.json does not keep the app from starting, a double entry counts once', async () => {
  for (const [order, n] of [[{}, 0], ['w1', 0], [['w1', 'w1', 5, null, 'w2'], 2]]) { const b = await launch({ dataDir: T + '/ud-review-b', state: { ...STATE, tree: null, order, panes: { w1: { folder: A, kind: 'terminal' }, w2: { folder: B, kind: 'terminal' } } } }); check(await until(b, () => b.js('typeof loading !== "undefined" && loading === false'), 10000), 'started with ' + JSON.stringify(order)); equal([await b.js('order.length'), b.errors], [n, []], JSON.stringify(order)); await quitApp(b); }
});
await test('Closing while the interface does not answer: with something running the system asks, "Cancel" keeps the app, "Quit" ends it', async () => {
  for (const [answer, stays] of [['1', true], ['0', false]]) {
    const b = await launch({ dataDir: T + '/ud-review-c' + answer, state: makeState(['w1'], { id: 'w1' }), env: { TERMINAL_TEST_STUCK_ANSWER: answer } }); await b.wait(1500); await ready(b, 'w1'); await b.type('ping -n 90 127.0.0.1', 5); await b.press('Enter'); await b.wait(2500);
    b.send('Runtime.evaluate', { expression: 'for (;;);' }); await b.wait(500); closeWindow(b); let gone = false; for (let i = 0; i < 60 && !gone; i++) { await b.wait(250); gone = !appAlive(b); } equal(gone, !stays, 'answer ' + answer); if (!gone) execFileSync('taskkill', ['/PID', String(b.proc.pid), '/T', '/F'], { stdio: 'ignore' });
  }
});
finish();

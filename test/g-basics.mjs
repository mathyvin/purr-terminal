/* Test group: main run with two panes: input, splitting, hooks, states, menus, closing, restart. Runs alone with: npm test -- basics */
import { makeState, say, launch, existsSync, writeFileSync, pathToFileURL, createRequire, checkLink, T, FOLDER, FOLDER2, test, equal, check, TWO, processTree, alive, appAlive, closeWindow, quitApp, text, lines, ready, command, focusPane, termSize, until, PROBLEMS, visitViews, finish } from './shared.mjs';
/* ---------- Group 2: main run with two panes ---------- */
const a = await launch({ dataDir: T + '/ud-main', state: TWO }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w2');
const root = a.proc.pid;
await test('Type a command, read output with umlauts', async () => { await command(a, 'w1', 'echo "Grüße äöü ß"'); check((await lines(a, 'w1')).includes('Grüße äöü ß'), 'output missing'); });
await test('PTY columns and rows match xterm (both panes)', async () => {
  for (const id of ['w1', 'w2']) { await command(a, id, '"GR=" + $Host.UI.RawUI.WindowSize.Width + "x" + $Host.UI.RawUI.WindowSize.Height'); const m = (await text(a, id)).match(/GR=(\d+)x(\d+)/g)?.at(-1)?.match(/(\d+)x(\d+)/); const [c, r] = await termSize(a, id); equal([+m[1], +m[2]], [c, r], 'size ' + id); }
});
await test('Split right: new pane, sizes match, folder is taken over', async () => {
  await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w1"] .head h2')), { button: 'none' }); await a.click('.pane[data-id="w1"] [data-cmd="splitRight"]'); await a.wait(300); await a.press('Enter'); await a.wait(1500);
  equal(await a.js('order'), ['w1', 'w2', 'w3'], 'order'); await ready(a, 'w3'); equal((await a.js("panes.w3.folder")).replace(/\\/g, "/").toLowerCase(), FOLDER.toLowerCase(), "folder");
  for (const id of ['w1', 'w3']) { await command(a, id, '"GR=" + $Host.UI.RawUI.WindowSize.Width'); const m = (await text(a, id)).match(/GR=(\d+)/g).at(-1).slice(3); equal(+m, (await termSize(a, id))[0], 'columns ' + id); }
});
await test('Split down', async () => { await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w2"] .head h2')), { button: 'none' }); await a.click('.pane[data-id="w2"] [data-cmd="splitDown"]'); await a.wait(300); await a.press('Enter'); await a.wait(1500); await ready(a, 'w4'); await command(a, 'w4', '"GR=" + $Host.UI.RawUI.WindowSize.Height'); equal(+(await text(a, 'w4')).match(/GR=(\d+)/g).at(-1).slice(3), (await termSize(a, 'w4'))[1], 'rows'); });

/* Hooks */
let URL, TOKEN; const TOK = {};
await test('Hook address and token are in the environment of the shell', async () => {
  await command(a, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"');
  const m = (await text(a, 'w1')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); URL = m[1]; TOKEN = m[2]; TOK.w1 = TOKEN; check(/^http:\/\/127\.0\.0\.1:\d+\/h\/w1\/$/.test(URL) && TOKEN.length >= 32, 'shape ' + URL);
});
const post = (e, body = {}, token = null, id = 'w1') => fetch(URL.replace('/w1/', `/${id}/`) + e, { method: 'POST', headers: { 'X-Terminal-Token': token ?? TOK[id] ?? TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const state = async (id = 'w1') => { await a.wait(180); return a.js(`panes.${id}.state`); };
await test('Every pane has its own token', async () => {
  await command(a, 'w2', '"T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); TOK.w2 = (await text(a, 'w2')).match(/T=\[(\w+)\]/g).at(-1).slice(3, -1); check(TOK.w2.length >= 32 && TOK.w2 !== TOK.w1, 'tokens equal or empty');
});
await test('Hook with the right token changes the state, answer 200 and empty', async () => { const r = await post('UserPromptSubmit'); equal([r.status, (await r.text()).length], [200, 0], 'answer'); equal(await state(), 'working', 'state'); });
await test('Hook with a wrong or missing token: 403, the state stays', async () => {
  const r = await post('Stop', {}, 'falsch'); equal(r.status, 403, 'status'); const r2 = await fetch(URL + 'Stop', { method: 'POST' }); equal(r2.status, 403, 'without token'); equal(await state(), 'working', 'state');
});
await test('Hook: unknown event, foreign pane and wrong method are rejected', async () => {
  equal((await post('DoesNotExist')).status, 404, 'event'); equal((await post('Stop', {}, TOKEN, 'w99')).status, 403, 'pane'); equal((await post('Stop', {}, TOK.w1, 'w2')).status, 403, 'the token of w1 is not valid for w2'); equal((await fetch(URL + 'Stop', { method: 'GET', headers: { 'X-Terminal-Token': TOKEN } })).status, 405, 'GET'); equal(await state(), 'working', 'state');
});
await test('Hook: a very large body is limited, the event counts anyway', async () => { const r = await post('Stop', { x: 'a'.repeat(1.5e6) }); equal(r.status, 200, 'status'); equal(await state(), 'done', 'state'); });
const B = c => ({ tool_name: 'Bash', tool_input: { command: c } });
await test('State mapping of all events', async () => {
  const f = [['UserPromptSubmit', {}, 'working'], ['PermissionRequest', B('a'), 'waiting'], ['PreToolUse', B('a'), 'waiting'], ['PostToolUse', B('a'), 'working'], ['PreToolUse', {}, 'working'],
    ['Notification', { notification_type: 'idle_prompt' }, 'working'], ['Notification', { notification_type: 'permission_prompt' }, 'waiting'], ['Stop', {}, 'done'], ['UserPromptSubmit', {}, 'working'], ['StopFailure', {}, 'error'],
    ['UserPromptSubmit', {}, 'working'], ['Interrupt', {}, 'ready'], ['PermissionRequest', B('a'), 'waiting'], ['PostToolUseFailure', B('a'), 'working'], ['PermissionRequest', B('a'), 'waiting'], ['SessionEnd', {}, 'ready']];
  const WORD = Object.fromEntries(['working', 'waiting', 'done', 'error', 'ready'].map(k => [k, say('state.' + k)]));
  for (const [e, b, expected] of f) { await post(e, b); equal(await state(), expected, e + ' ' + JSON.stringify(b)); equal(await a.js(`document.querySelector('.pane[data-id="w1"] .state').textContent.split('·')[0].trim()`), WORD[expected], 'header after ' + e); }
  await post('SubagentStart', { agent_id: 'a1' }); await post('SubagentStart', { agent_id: 'a2' }); await a.wait(200); equal(await a.js('panes.w1.agents'), 2, 'subagents 2'); await post('SubagentStop', { agent_id: 'a1' }); await a.wait(200); equal(await a.js('panes.w1.agents'), 1, 'subagents 1');
  await post('SubagentStop', { agent_id: 'gibt-es-nicht' }); await post('SubagentStop', { agent_id: { toString: null } }); await a.wait(200); equal(await a.js('panes.w1.agents'), 1, 'an unknown id removes nothing (B4)');
  await post('SessionEnd'); await a.wait(200); equal(await a.js('panes.w1.agents'), 0, 'after the end');
});
await test('Several pending approvals: it only becomes "working" when none is left (A4)', async () => {
  await post('UserPromptSubmit'); await post('PermissionRequest', B('p1')); await post('PermissionRequest', B('p2')); await post('PostToolUse', B('p1')); equal(await state(), 'waiting', 'one still pending'); await post('PostToolUse', B('fremd')); equal(await state(), 'waiting', 'a foreign tool does not end the call'); await post('PostToolUse', B('p2')); equal(await state(), 'working', 'all settled');
  await post('PermissionRequest', B('m')); await post('PermissionRequest', { ...B('x'), agent_id: 'ag1' }); await post('Stop', { agent_id: 'ag1' }); equal(await state(), 'waiting', 'the end of a subagent clears only its own approvals'); await post('PostToolUse', B('m')); equal(await state(), 'working', 'main approval settled');
  await post('PermissionRequest', B('q')); await post('Stop'); equal(await state(), 'done', 'Stop clears everything'); await post('Interrupt');
});
await test('Pending approvals: whole input in the key, identical parallel requests count, SubagentStop clears its own, PermissionRequest replaces the entry from Notification (B2)', async () => {
  const { transition, initialState } = createRequire(import.meta.url)('../hooks.js'), longText = 'x'.repeat(2500), bash = c => ({ tool_name: 'Bash', tool_input: { command: c } }); let s = initialState();
  s = transition(s, 'PermissionRequest', bash(longText + 'A')); s = transition(s, 'PermissionRequest', bash(longText + 'B')); equal(s.pending.length, 2, 'two inputs that only differ after 2000 characters');
  s = transition(s, 'PostToolUse', bash(longText + 'A')); equal([s.pending.length, s.state], [1, 'waiting'], 'only the settled one goes away');
  s = transition(initialState(), 'PermissionRequest', bash('ls')); s = transition(s, 'PermissionRequest', bash('ls')); equal(s.pending.length, 2, 'identical parallel requests count separately');
  s = transition(s, 'PostToolUse', bash('ls')); equal([s.pending.length, s.state], [1, 'waiting'], 'one of two settled'); s = transition(s, 'PostToolUse', bash('ls')); equal([s.pending.length, s.state], [0, 'working'], 'both settled');
  s = transition(initialState(), 'SubagentStart', { agent_id: 'ag' }); s = transition(s, 'PermissionRequest', { ...bash('y'), agent_id: 'ag' }); equal(s.state, 'waiting', 'the subagent needs you');
  s = transition(s, 'SubagentStop', { agent_id: 'ag' }); equal([s.pending.length, s.state, s.agents.length], [0, 'working', 0], 'SubagentStop also removes the approvals of the agent');
  s = transition(initialState(), 'PermissionRequest', bash('main')); s = transition(s, 'PermissionRequest', { ...bash('sub'), agent_id: 'ag' }); s = transition(s, 'SubagentStop', { agent_id: 'ag' }); equal([s.pending.length, s.state], [1, 'waiting'], 'the approval of the main agent stays');
  s = transition(initialState(), 'Notification', { notification_type: 'permission_prompt' }); equal(s.pending.length, 1, 'provisional entry'); s = transition(s, 'PermissionRequest', bash('r')); equal(s.pending.length, 1, 'PermissionRequest replaces it');
  s = transition(s, 'PostToolUse', bash('r')); equal([s.pending.length, s.state], [0, 'working'], 'after the tool nothing is pending any more');
});
await test('Done: green frame without subagents, also in the active pane, gone with the next prompt and never over a call', async () => {
  const frame = async id => { await a.wait(600); return a.js(`(()=>{const p=document.createElement('i');p.style.color='var(--border-done)';document.body.append(p);const g=getComputedStyle(p).color;p.remove();return getComputedStyle(document.querySelector('.pane[data-id="${id}"]')).borderTopColor===g})()`); };
  for (const id of ['w1', 'w2']) {
    await focusPane(a, 'w1'); await post('UserPromptSubmit', {}, null, id); equal(await frame(id), false, id + ' working');
    await post('SubagentStart', { agent_id: 'bg' }, null, id); await post('Stop', {}, null, id); equal(await frame(id), false, id + ' a subagent is still running'); await post('SubagentStop', { agent_id: 'bg' }, null, id); await post('Stop', {}, null, id); equal(await frame(id), true, id + ' done');
    await post('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'x' } }, null, id); equal(await frame(id), false, id + ' needs the user'); await post('Stop', {}, null, id); equal(await frame(id), true, id + ' done again'); await post('UserPromptSubmit', {}, null, id); equal(await frame(id), false, id + ' next prompt'); await post('Interrupt', {}, null, id);
  }
});
await test('Done: the green frame goes as soon as the user was there (click, key, pasting, jump from the sidebar or by shortcut), not by itself or by hovering, and comes back with the next answer', async () => {
  const green = id => a.js(`document.querySelector('.pane[data-id="${id}"]').classList.contains('finished')`), done = async id => { await post('UserPromptSubmit', {}, null, id); await post('Stop', {}, null, id); check(await until(a, () => green(id)), id + ' newly done is green'); };
  await focusPane(a, 'w1'); await done('w2'); await done('w1'); await a.js("renderAll(); updatePane('w1'); updatePane('w2'); 0"); await a.wait(300); equal([await green('w1'), await green('w2')], [true, true], 'stays without the user, also when drawn anew');
  const box = await a.js(`(()=>{const r=document.querySelector('.pane[data-id="w2"] .term').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.mouse('mouseMoved', box[0], box[1], { button: 'none' }); await a.wait(200); equal(await green('w2'), true, 'hovering is not enough');
  await focusPane(a, 'w2'); equal([await green('w1'), await green('w2')], [true, false], 'a click, and only for that window'); await a.js("updatePane('w2'); renderAll(); 0"); equal(await green('w2'), false, 'it does not come back when drawn anew'); equal(await a.js('panes.w2.state'), 'done', 'the state itself stays');
  await done('w2'); await a.press('Control'); equal(await green('w2'), true, 'a held key alone does not count'); await a.type('x'); check(await until(a, async () => !(await green('w2'))), 'typing'); await a.press('Backspace'); await done('w2'); await a.js("pasteText('w2', 'y'); 0"); equal(await green('w2'), false, 'pasting'); await a.press('Backspace');
  await done('w1'); await a.click('#sidebar .session[data-id="w1"]'); check(await until(a, async () => !(await green('w1'))), 'jump from the sidebar'); await done('w2'); await a.js('cyclePane(1); 0'); equal([await a.js('active'), await green('w2')], ['w2', false], 'jump by shortcut');
  await post('SubagentStart', { agent_id: 'late' }, null, 'w2'); await a.wait(200); equal(await green('w2'), false, 'a subagent goes on'); await post('SubagentStop', { agent_id: 'late' }, null, 'w2'); check(await until(a, () => green('w2')), 'green again when it has finished too');
  for (const id of ['w1', 'w2']) await post('Interrupt', {}, null, id); await focusPane(a, 'w1');
});
await test('A program that dies without cleaning up leaves a usable shell: marking, pasting, keys, first screen, the cursor stays in place', async () => {
  writeFileSync(T + '/dies.cjs', "process.stdin.setRawMode(true); process.stdin.resume(); process.stdout.write('\\x1b[?1049h\\x1b[?1000h\\x1b[?1003h\\x1b[?1006h\\x1b[?1004h\\x1b[?2004h\\x1b[?1h\\x1b[?9001h', () => setTimeout(() => process.kill(process.pid), 1500));");
  const modes = () => a.js(`(()=>{const m=TERM.w1.term.modes;return [m.mouseTrackingMode,m.bracketedPasteMode,m.applicationCursorKeysMode,TERM.w1.term.buffer.active.type]})()`), last = async () => (await text(a, 'w1')).trimEnd().split('\n').at(-1);
  await command(a, 'w1', 'echo before-it', 600); await a.type(`& '${process.execPath}' '${T}/dies.cjs'`); await a.press('Enter');
  check(await until(a, async () => (await modes())[0] === 'any'), 'control: the modes were on: ' + JSON.stringify(await modes())); check(await until(a, async () => (await modes())[3] === 'normal'), 'still on the second screen'); await a.wait(600); equal(await modes(), ['none', false, false, 'normal'], 'modes');
  check((await text(a, 'w1')).includes('before-it'), 'the text before it is still there'); await a.js(`bridge.copy('echo one two'); 0`); await focusPane(a, 'w1'); await a.press('v', 'C'); await a.wait(700); check(/> echo one two$/.test(await last()), 'pasted: ' + await last());
  await a.press('Backspace', 'C'); await a.wait(400); check(/> echo one$/.test((await last()).trimEnd()), 'Ctrl+Backspace deletes the word: ' + await last()); await a.press('Escape'); await a.wait(200);
  for (const w of ['first', 'second']) await command(a, 'w1', 'echo ' + w, 700); const l = (await text(a, 'w1')).trimEnd().split('\n').slice(-5).map(x => x.replace(/^PS .*> ?/, '> ').trim()); equal(l, ['> echo first', 'first', '> echo second', 'second', '>'], 'nothing is overwritten at a normal prompt');
});
await test('Broken hook bodies do not crash the main process (B3)', async () => {
  for (const k of [{ agent_id: { toString: null }, tool_name: { a: 1 }, tool_input: 5 }, { agent_id: ['x'], notification_type: {} }, []]) for (const e of ['PermissionRequest', 'SubagentStart', 'Stop', 'Notification', 'PostToolUse']) equal((await post(e, k)).status, 200, e);
  equal(a.mainErrors, [], 'main process'); await post('Interrupt');
});
await test('Observer: cat and panel follow the states, jump to the pane', async () => {
  await post('PermissionRequest', {}, null, 'w2'); await a.wait(300); equal(await a.js('avatarState()'), 'decision', 'cat');
  equal(await a.js('document.querySelector("#topbar .call").innerText.trim()'), say('call.one', { n: 1 }), 'text in the top bar'); check(await a.js(`(() => { const b = document.querySelector('#topbar [data-cmd="observer"]'), n = b.querySelector('.num').getBoundingClientRect(), r = b.getBoundingClientRect(); return n.left > b.querySelector('canvas').getBoundingClientRect().right && n.bottom <= r.bottom + 1; })()`), 'the number stands next to the cat, not below it');
  await a.click('#topbar [data-cmd="observer"]'); await a.wait(300); check((await a.js('document.querySelector("#observer").innerText')).includes(say('state.waiting')), 'section');
  await focusPane(a, 'w1'); await a.click('#observer [data-goto="w2"]'); equal(await a.js('active'), 'w2', 'jump');
  await post('Stop', {}, null, 'w2'); await a.wait(300); equal(await a.js('avatarState()'), 'success', 'success'); await a.js('successUntil=0'); await post('StopFailure', {}, null, 'w2'); await a.wait(300); equal(await a.js('avatarState()'), 'error', 'error');
  await post('Interrupt', {}, null, 'w2'); await a.click('#observer [data-cmd="closeObserver"]');
});

await test('A click that only focuses the pane sends nothing (mouse reports)', async () => {
  await a.js(`window.RECORDED=[]; window.ORIG=toPty; window.toPty=(id,d)=>RECORDED.push([id,d]); TERM.w1.term.write('\\x1b[?1000h\\x1b[?1006h')`);
  await focusPane(a, 'w2'); await a.js('RECORDED.length=0'); await a.click('.pane[data-id="w1"] .term'); await a.wait(500);
  const raw = await a.js('JSON.stringify(RECORDED.filter(x=>x[0]==="w1"&&!/^\\x1b\\[[IO]$/.test(x[1])))'); if (raw !== '[]') { await a.js('window.toPty=ORIG; 0'); throw new Error('data after the focus click: ' + raw); }
  await a.click('.pane[data-id="w1"] .term'); await a.wait(500); const control = await a.js('RECORDED.some(x=>x[0]==="w1"&&/^\\x1b\\[</.test(x[1]))'); await a.js('window.toPty=ORIG; 0'); check(control, 'control: the second click should send mouse reports');
  await a.js(`TERM.w1.term.write('\\x1b[?1000l\\x1b[?1006l'); window.toPty=ORIG; 0`);
});
await test('Pasting several lines executes nothing (substitute clipboard)', async () => {
  await a.js('bridge.copy("echo EINS\\necho ZWEI\\n")'); await focusPane(a, 'w1'); await a.press('v', 'C'); await a.wait(700);
  const l = await lines(a, 'w1'); check(!l.includes('EINS') && !l.includes('ZWEI'), 'lines were executed: ' + l.slice(-5).join('|')); check(l.some(x => /echo EINS.*echo ZWEI/.test(x)), 'the text is not in the input line: ' + l.slice(-4).join('|'));
  await a.press('c', 'C'); await a.wait(300);
});
await test('Ctrl+C with a selection copies to the substitute clipboard', async () => {
  await command(a, 'w1', 'echo KOPIERMICH'); await a.js('TERM.w1.term.selectAll()'); await a.press('c', 'C'); await a.wait(400);
  check((await a.js('bridge.clipboard()')).includes('KOPIERMICH'), 'clipboard'); await a.js('TERM.w1.term.clearSelection()');
});

/* OSC 52: Claude Code marks text itself (it catches the mouse) and copies it with this sequence. Written here by PowerShell, right after the Enter of the user, or later on its own. */
const osc52 = (value, delay = 0) => `${delay ? `sleep -m ${delay}; ` : ''}[Console]::Write([char]27 + "]52;c;${value}" + [char]7)`;
const b64 = t => Buffer.from(t, 'utf8').toString('base64');
await test('A program copies with OSC 52 right after a key or click of the user: the text is in the clipboard, and a short note says so', async () => {
  await a.js('bridge.copy("old")'); await command(a, 'w1', osc52(b64('Grüße aus Claude, zwei\nZeilen')), 1200);
  equal(await a.js('bridge.clipboard()'), 'Grüße aus Claude, zwei\nZeilen', 'clipboard'); check((await a.js('document.querySelector("#toast").innerText')).includes(say('term.copied')), 'note');
});
await test('OSC 52 without input just before (a file that is only shown), a request to read the clipboard, and broken data change nothing', async () => {
  await a.js('bridge.copy("stays")'); await command(a, 'w1', osc52(b64('sneaked in'), 4000), 300); await a.wait(5200); check((await text(a, 'w1')).includes('sleep -m 4000'), 'control: the command ran');
  for (const v of ['?', '', '%%%not-base64']) await command(a, 'w1', osc52(v), 1000); equal(await a.js('bridge.clipboard()'), 'stays', 'clipboard unchanged');
  check(!(await text(a, 'w1')).includes('c;c3RheXM'), 'nothing of the clipboard was written back');
});

/* Links from the terminal */
await test('Links: the main process only lets http, https and local files through', async () => {
  const kindOf = u => checkLink(u)?.kind;
  equal([kindOf('https://example.org/a?b=1'), kindOf('http://example.org/'), kindOf(pathToFileURL(FOLDER).href), kindOf('file:///' + FOLDER.replace(/^[A-Za-z]:\//, '')) === 'reveal' || kindOf('file:///' + FOLDER) === 'reveal'], ['external', 'external', 'reveal', true], 'allowed');
  for (const u of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.org/x', 'file://server/share/x', 'file:////server/share/x', 'file://c$/windows', '\\\\server\\share', 'https://user:pw@example.org/', 'vbscript:x', '', 'file:///' + FOLDER + '/does-not-exist.txt', 'x'.repeat(3000)]) equal(checkLink(u), null, 'rejected: ' + u.slice(0, 40));
});
await test('Links: a click opens neither dialog nor link, Ctrl+click opens exactly once, the tooltip shows the target', async () => {
  await focusPane(a, 'w1'); await a.js(`window.OPENED=[]; window.ORIG_LINK=openLink; window.openLink=t=>OPENED.push(t); TERM.w1.term.write('\\r\\n\\x1b]8;;https://example.org/pfad\\x07Harmloser-Text\\x1b]8;;\\x07 und \\x1b]8;;javascript:alert(1)\\x07Gefaehrlich\\x1b]8;;\\x07\\r\\n')`); await a.wait(400);
  const pos = async word => a.js(`(()=>{const t=TERM.w1.term, b=t.buffer.active; for(let i=b.viewportY;i<b.viewportY+t.rows;i++){const s=b.getLine(i).translateToString(true), k=s.indexOf('${word}'); if(k>=0){const r=document.querySelector('.pane[data-id="w1"] .xterm-screen').getBoundingClientRect(); return [r.x+(k+2)*r.width/t.cols, r.y+(i-b.viewportY+.5)*r.height/t.rows]}} return null})()`);
  const [x, y] = await pos('Harmloser-Text'); check(x > 0, 'link not found');
  await a.mouse('mouseMoved', x, y, { button: 'none' }); await a.wait(500); const tip = await a.js('document.querySelector("#tip").matches(":popover-open") ? document.querySelector("#tip").innerText : ""'); check(/example\.org\/pfad/.test(tip) && tip.includes(say('link.click.win')), 'tooltip: ' + tip);
  await a.click([x, y]); await a.wait(400); equal([a.dialogs, await a.js('OPENED.length')], [[], 0], 'normal click');
  await a.click([x, y], 2); await a.wait(400); equal([a.dialogs, await a.js('OPENED')], [[], ['https://example.org/pfad']], 'Ctrl+click');
  const [x2, y2] = await pos('Gefaehrlich'); await a.js('OPENED.length=0'); await a.click([x2, y2], 2); await a.wait(300); const raw = await a.js('OPENED'); await a.js('window.openLink=ORIG_LINK; 0');
  check(raw.every(l => !checkLink(l)), 'javascript: would be opened: ' + raw.join(','));
});


/* Questions, menu, focus, start */
await test('Question: Esc after an earlier "yes" counts as "no", and no palette opens meanwhile (A1)', async () => {
  await a.js('window.R=[]; ask({title:"A",text:"x",yes:"Ja",no:"Nein"}).then(v=>R.push(v)); 0'); await a.wait(200); await a.click('#ask [data-answer="yes"]'); await a.wait(200);
  await a.js('ask({title:"B",text:"x",yes:"Ja",no:"Nein"}).then(v=>R.push(v)); 0'); await a.wait(200); await a.press('Escape'); await a.wait(300); equal(await a.js('R'), [true, false], 'results');
  await a.js('ask({title:"C",text:"x",yes:"Ja",no:"Nein"}).then(v=>R.push(v)); 0'); await a.wait(200); await a.press('p', 'CS'); await a.wait(200); equal(await a.js('document.querySelector("#palette").open'), false, 'palette'); await a.js('ask({title:"D",text:"x",yes:"Ja",no:"Nein"}).then(v=>R.push(v)); 0'); await a.click('#ask [data-answer="no"]'); await a.wait(300); equal(await a.js('JSON.stringify(R)'), '[true,false,false,false]', 'a second question must not overwrite the first');
});
await test('No default menu: Ctrl+W and Ctrl+R reach the terminal and do nothing outside it (A7)', async () => {
  equal(await a.js('bridge.menuActive()'), false, 'the default menu is active'); await focusPane(a, 'w1'); await a.js('window.MARK=1; window.RECORDED=[]; window.ORIG3=toPty; window.toPty=(i,d)=>{RECORDED.push([i,d]); return ORIG3(i,d)}; 0');
  await a.press('w', 'C'); await a.press('r', 'C'); await a.wait(300); const typed = await a.js('JSON.stringify(RECORDED.map(x=>x[1]))'); check(typed.includes('\\u0017') && typed.includes('\\u0012'), 'not both reached the terminal: ' + typed);
  await a.js('document.activeElement.blur(); 0'); await a.click('#topbar .count'); await a.press('w', 'C'); await a.press('r', 'C'); await a.wait(800);
  equal([await a.js('window.MARK'), await a.js('document.querySelector("#ask").open')], [1, false], 'the page stayed, nothing closed or reloaded'); await a.js('window.toPty=ORIG3; 0'); await a.js('TERM.w1.term.focus(); 0'); await a.press('c', 'C', 200);
});
await test('Shift+Enter and Ctrl+Enter: their own keys for a program that asks for extended keys, a plain Enter for the shell before and after', async () => {
  await focusPane(a, 'w1'); await a.press('c', 'C', 200); await a.js('window.RECORDED=[]; window.ORIG4=toPty; window.toPty=(i,d)=>{RECORDED.push(d)}; 0');
  const keys = async () => { await a.js('RECORDED.length=0; 0'); await a.press('Enter', 'S'); await a.press('Enter', 'C'); await a.press('Enter'); await a.wait(150); return a.js('RECORDED.slice()'); };
  try {
    equal(await keys(), ['\r', '\r', '\r'], 'shell before'); await a.js(`new Promise(ok => TERM.w1.term.write('\\x1b[?u', ok))`);
    equal(await keys(), ['\x1b[13;2u', '\x1b[13;5u', '\r'], 'program with extended keys');
  } finally { await a.js('window.toPty=ORIG4; 0'); }
  await a.press('Enter'); await a.wait(900); await a.js('window.toPty=(i,d)=>{RECORDED.push(d)}; 0'); /* a real prompt of the shell */
  try { equal(await keys(), ['\r', '\r', '\r'], 'shell after its next prompt'); } finally { await a.js('window.toPty=ORIG4; 0'); }
});
await test('Held Ctrl+X: its repeats do not reach a program with extended keys (they would cancel Ctrl+X Ctrl+S), a shell gets them', async () => {
  await focusPane(a, 'w1'); await a.js('window.RECORDED=[]; window.ORIG5=toPty; window.toPty=(i,d)=>{RECORDED.push(d)}; 0');
  const down = repeat => a.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88, modifiers: 2, autoRepeat: repeat });
  const held = async () => { await a.js('RECORDED.length=0; 0'); await down(false); for (let i = 0; i < 3; i++) await down(true); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'x', code: 'KeyX', windowsVirtualKeyCode: 88, modifiers: 2 }); await a.press('s', 'C'); await a.wait(150); return a.js('RECORDED.slice()'); };
  try {
    await a.js('TERM.w1.extendedKeys = false; 0'); equal(await held(), ['\x18', '\x18', '\x18', '\x18', '\x13'], 'shell');
    await a.js('TERM.w1.extendedKeys = true; 0'); equal(await held(), ['\x18', '\x13'], 'program with extended keys');
  } finally { await a.js('window.toPty=ORIG5; TERM.w1.extendedKeys = false; 0'); }
});
await test('The focus does not jump back if the user is somewhere else by now (A8)', async () => {
  await focusPane(a, 'w1'); await a.js(`window.NEU=openPane(${JSON.stringify(FOLDER2)}, 'terminal'); focusPane('w1'); 0`); await a.wait(2500);
  equal(await a.js(`active`) + '|' + await a.js(`!!document.activeElement.closest('.pane[data-id="w1"]')`), 'w1|true', 'focus'); const id = (await a.js('order')).at(-1); await a.js(`closePane('${id}', true); 0`); await a.wait(500);
});
await test('Closing while starting: no errors, no orphaned PTY (A9)', async () => {
  for (const delay of [-1, 120]) { /* -1: closed in the same tick, before the start has even begun */
    const id = 'w' + (await a.js('counter') + 1); await a.js(`window.N=openPane(${JSON.stringify(FOLDER)}, 'terminal'); ${delay < 0 ? `closePane('${id}', true);` : ''} 0`); if (delay >= 0) { await a.wait(delay); await a.js(`closePane('${id}', true); 0`); } await a.wait(2500);
    equal([await a.js(`bridge.paneState('${id}')`), await a.js(`order.includes('${id}')`)], [null, false], 'leftovers after ' + delay + ' ms');
  }
  equal(a.errors, [], 'script errors');
});

await test('Narrow sidebar: hiding and showing it gives a narrow one again (C3)', async () => {
  await a.js('updateSettings({sidebar:"icons"}); 0'); await focusPane(a, 'w1'); await a.press('b', 'CS'); equal(await a.js('settings.sidebar'), 'off', 'off'); await a.press('b', 'CS'); equal(await a.js('settings.sidebar'), 'icons', 'back on'); await a.js('updateSettings({sidebar:"full"}); 0');
});

await test('Every terminal lies completely inside its pane, panes never scroll: after splitting, with side panels and at 100 % and 150 %', async () => {
  const problems = []; const checkNow = async what => { await a.wait(500); let f = await a.js(PROBLEMS); for (let i = 0; i < 20 && f.length; i++) { await a.wait(250); f = await a.js(PROBLEMS); } /* on a busy computer fitting takes longer, what counts is the settled state */ if (f.length) problems.push(what + ': ' + f.join('; ')); };
  for (const id of await a.js('order')) { await focusPane(a, id); await a.type('echo Platz', 3); await a.press('Enter'); } await checkNow('initial layout with input');
  await a.click('#topbar [data-cmd="observer"]'); await checkNow('observer open'); await a.click('#topbar [data-cmd="observer"]'); await a.mouse('mouseMoved', 800, 600, { button: 'none' }); await checkNow('observer closed');
  await a.press('b', 'CS'); await checkNow('sidebar off'); await a.press('b', 'CS'); await checkNow('sidebar on');
  await a.js('updateSettings({ui:1.5}); 0'); await checkNow('150 %'); await a.click('#topbar [data-cmd="observer"]'); await checkNow('150 % with observer'); await a.click('#topbar [data-cmd="observer"]'); await a.js('updateSettings({ui:1}); 0'); await checkNow('100 %');
  const n = (await a.js('order')).length; await a.js(`splitPane(active, 'y'); 0`); await a.wait(1800); await checkNow('after splitting'); const newId = (await a.js('order')).at(-1); await a.js(`closePane('${newId}', true); 0`); await checkNow('after closing');
  for (const id of await a.js('order')) { await focusPane(a, id); await a.js(`document.querySelector('.pane[data-id="${id}"]').scrollTop`); } await checkNow('after focusing every pane');
  equal(problems, [], 'display errors');
});

/* Closing with a question */
await test('Closing asks when something is running', async () => {
  await command(a, 'w4', 'ping -t 127.0.0.1', 300); await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w4"] .head h2')), { button: 'none' }); await a.click('.pane[data-id="w4"] [data-cmd="close"]'); await a.wait(1500);
  equal(await a.js('document.querySelector("#ask").open'), true, 'dialog open'); check((await a.js('document.querySelector("#ask").innerText')).includes(say('common.close')), 'text');
  await a.click('#ask [data-answer="no"]'); await a.wait(300); equal(await a.js('order.includes("w4")'), true, 'still there');
  await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w4"] .head h2')), { button: 'none' }); await a.click('.pane[data-id="w4"] [data-cmd="close"]'); await a.wait(1500); await a.click('#ask [data-answer="yes"]'); await a.wait(500); equal(await a.js('order.includes("w4")'), false, 'gone');
});
await test('Closing does not ask when nothing is running', async () => {
  await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w3"] .head h2')), { button: 'none' }); await a.click('.pane[data-id="w3"] [data-cmd="close"]'); await a.wait(1800); equal([await a.js('document.querySelector("#ask").open'), await a.js('order.includes("w3")')], [false, false], 'dialog/pane');
});

/* Font sizes, menus, errors */
await test('At most three font sizes outside the terminal (all views, 100 % and 150 %)', async () => {
  for (const ui of [1, 1.5]) { const g = await visitViews(a, ui); check(g.length <= 3, `sizes at ${ui}: ${g.join(', ')}`); if (ui === 1) equal(g.map(x => parseFloat(x)).sort((p, q) => p - q), [12, 13, 16], 'expected 12, 13, 16'); }
  await a.js('updateSettings({ui:1})');
});
await test('All menus, palette, avatars, layouts and profiles without script errors', async () => {
  const clickAll = async (sel) => { const n = await a.js(`document.querySelectorAll(${JSON.stringify(sel)}).length`); for (let i = 0; i < n; i++) { await a.js(`document.querySelectorAll(${JSON.stringify(sel)})[${i}].click()`); } };
  await a.click('#topbar [data-cmd="settings"]'); await clickAll('#settingsMenu [data-pick-avatar]'); await clickAll('#settingsMenu [data-setting]'); await clickAll('#settingsMenu [data-toggle]'); await clickAll('#settingsMenu [data-step]'); await a.js('updateSettings({sidebar:"full",pixelIcons:"mono",ui:1,fontSize:14,lang:"en"})'); await a.js('document.querySelector("#settingsMenu").hidePopover()');
  for (const kind of ['layoutMain', 'layoutColumns', 'layoutRows', 'layoutGrid', 'layoutBack']) { await a.click('#topbar [data-cmd="layout"]'); await a.wait(150); await a.js(`document.querySelector('#layoutMenu [data-cmd="${kind}"]').click()`); await a.wait(200); }
  await a.click('#topbar [data-cmd="layout"]'); await a.js('document.querySelector("#layoutMenu [data-new-profile]").click()'); await a.type('Mein Profil'); await a.press('Enter'); await a.wait(300);
  await a.click('#topbar [data-cmd="layout"]'); await a.js('document.querySelector("#layoutMenu [data-load-profile]").click()'); await a.wait(300); await a.click('#topbar [data-cmd="layout"]'); await a.js('document.querySelector("#layoutMenu [data-delete-profile]").click()'); await a.js('document.querySelector("#layoutMenu").hidePopover()');
  await a.press('p', 'CS'); await a.wait(300); await a.type(say('palette.commands').slice(0, 3)); await a.press('Escape'); await a.press('f', 'CS'); await a.press('f', 'CS'); await a.press('b', 'CS'); await a.press('b', 'CS'); await a.press('l', 'CS'); await a.press('l', 'CS'); await a.press('ArrowRight', 'CS'); await a.press('Enter', 'CS'); await a.press('Enter', 'CS');
  await a.js('document.querySelector("#topbar [data-cmd=nextCall]")?.click()');
  await a.click('#topbar [data-cmd="new"]'); await a.wait(200); await a.click('#newDialog [data-kind="terminal"]'); await a.click('#newDialog [data-kind="claude"]'); await a.press('Escape'); await a.wait(200);
  equal([a.errors, a.mainErrors, a.dialogs], [[], [], []], 'errors');
});
await test('New pane from the list of recent folders', async () => {
  await a.click('#topbar [data-cmd="new"]'); await a.wait(200); await a.click('#newDialog [data-kind="terminal"]'); const rows = (await a.js(`[...document.querySelectorAll('#newDialog [data-folder]')].map(e => e.dataset.folder)`)).filter(x => x.replace(/\\/g, '/').toLowerCase() === FOLDER2.toLowerCase()); equal(rows.length, 1, 'the folder is in the list once, whatever its spelling'); await a.click(`#newDialog [data-folder=${JSON.stringify(rows[0])}]`); await a.wait(1800);
  const id = (await a.js('order')).at(-1); equal((await a.js(`panes.${id}.folder`)).replace(/\\/g, '/').toLowerCase(), FOLDER2.toLowerCase(), 'folder'); await ready(a, id);
});
await test('Layout profile and dragging a divider are saved', async () => { const [x, y] = await a.js(`(()=>{const g=document.querySelector('.handle:not([hidden])');const r=g.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.drag([x, y], [x + 80, y]); await a.wait(600); check(existsSync(T + '/ud-main/state.json'), 'file'); });
const stateBefore = JSON.parse(await a.js('JSON.stringify({tree,order})'));
await test('"Ruhende Terminals abdunkeln": only panes that are not active, waiting, pointed at or hovered step back, and the setting switches it off', async () => {
  const opacity = id => a.js(`+getComputedStyle(document.querySelector('.pane[data-id="${id}"] .body')).opacity`), others = await a.js('order');
  const act = await a.js('active'), idle = others.find(x => x !== act), idle2 = others.find(x => x !== act && x !== idle) || idle;
  await a.mouse('mouseMoved', 700, 12, { button: 'none' }); /* the mouse is over the top bar, no pane is hovered */
  await a.js('updateSettings({dimIdle:true}); 0'); check(await a.js('document.body.classList.contains("calm")'), 'the setting puts the class on the body');
  check(await until(a, async () => (await opacity(idle)) === .88), 'an idle pane steps back: ' + await opacity(idle)); equal(await opacity(act), 1, 'the active pane stays at full strength');
  await a.js(`panes.${idle}.state='waiting'; updatePane('${idle}'); 0`); check(await until(a, async () => (await opacity(idle)) === 1), 'a waiting pane stays at full strength');
  await a.js(`panes.${idle}.state='ready'; updatePane('${idle}'); highlightPane('${idle2}'); 0`); check(await until(a, async () => (await opacity(idle2)) === 1), 'a pane the observer points at stays at full strength'); await a.js('highlightPane(); 0');
  await a.mouse('mouseMoved', ...(await a.center(`.pane[data-id="${idle}"] .head h2`)), { button: 'none' }); check(await until(a, async () => (await opacity(idle)) === 1), 'a hovered pane stays at full strength'); await a.mouse('mouseMoved', 700, 12, { button: 'none' });
  await a.js('updateSettings({dimIdle:false}); 0'); check(await until(a, async () => (await opacity(idle2)) === 1), 'switched off: nothing is dimmed'); await a.js('updateSettings({dimIdle:true}); 0');
});
await test('Start child processes (one in the foreground, one with its own console)', async () => { await command(a, 'w2', 'Start-Process ping.exe -ArgumentList "-t","127.0.0.1" -WindowStyle Hidden', 1500); await command(a, 'w1', 'ping -t 127.0.0.1', 200); });
const before = processTree(root); await a.wait(800); const processCount = before.length;
await test('Our own processes are running (shells, children)', async () => check(processCount >= 6, 'only ' + processCount));
await test('Closing the app asks when something is still running in terminals, and stops on cancel (A6)', async () => {
  closeWindow(a); await a.wait(4000); check(appAlive(a), 'the app quit without asking'); const t = await a.js('document.querySelector("#ask").open ? document.querySelector("#ask").innerText : ""'); const [qa, qb] = say('quit.many', { n: '@@' }).split('@@'); check(t.includes(qa) && t.includes(qb) || t.includes(say('quit.one')), 'question missing: ' + t);
  await a.click('#ask [data-answer="no"]'); await a.wait(5000); check(appAlive(a), 'the app closed despite cancelling');
});
await quitApp(a); await a.wait(1500);
await test('After the end none of our own processes are left', async () => { const leftover = before.filter(alive); check(!alive(root) && leftover.length === 0, 'left: ' + leftover.join(',')); });
await test('The settings files of the hooks are removed after the end', async () => { const { readdirSync } = await import('node:fs'); equal(readdirSync(T + '/ud-main/hooks'), [], 'hooks folder'); });

/* ---------- Group 3: restart ---------- */
{
  const b = await launch({ dataDir: T + '/ud-main', clean: false }); await b.wait(2500);
  await test('A restart restores arrangement, folders and kinds', async () => {
    const now = JSON.parse(await b.js('JSON.stringify({tree,order})')); equal(now, stateBefore, 'arrangement'); for (const id of now.order) { await ready(b, id); check(['claude', 'terminal'].includes(await b.js(`panes.${id}.kind`)), 'kind'); }
    equal(await b.js(`panes.${now.order[0]}.folder`).then(x => x.length > 0), true, 'folder');
  });
  await test('Restart: no script errors', async () => equal([b.errors, b.mainErrors], [[], []], 'errors'));
  await quitApp(b);
}

/* ---------- The real clipboard ---------- */
/* All other tests use a stand-in. Here the app reads the real one, only reading: nothing of it is printed or changed. (22.12.2026: Electron answers with a promise, the stand-in did not, and Ctrl+V was broken for days while every test passed.) */
{
  const d = await launch({ dataDir: T + '/ud-clipboard', env: { TERMINAL_TEST_CLIPBOARD: '0' }, state: makeState(['w1'], { id: 'w1' }) }); await ready(d, 'w1');
  await test('The real clipboard can be read: the main process answers with a text, not with an error', async () => equal(await d.js(`bridge.clipboard().then(x => typeof x, e => 'error: ' + e.message)`), 'string', 'answer'));
  await quitApp(d);
  const e = await launch({ dataDir: T + '/ud-clipboard2', env: { TERMINAL_TEST_CLIPBOARD: 'broken' }, state: makeState(['w1'], { id: 'w1' }) }); await ready(e, 'w1');
  await test('If the clipboard cannot be read, Ctrl+V says so instead of doing nothing', async () => { await focusPane(e, 'w1'); await e.press('v', 'C'); check(await until(e, async () => (await e.js('document.querySelector("#toast").textContent')).includes(say('term.pasteFailed'))), 'no note'); });
  await quitApp(e);
}

finish();

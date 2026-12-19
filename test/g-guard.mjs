/* Test group: time-critical: typing guard, minimum lock, back pressure (runs alone at the end). Runs alone with: npm test -- guard */
import { say, launch, T, test, equal, check, TWO, quitApp, text, lines, ready, command, focusPane, finish } from './shared.mjs';
const a = await launch({ dataDir: T + '/ud-guard', state: TWO }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w2');
/* Hooks */
let URL, TOKEN; const TOK = {};
await test('Hook address and token are in the environment of the shell', async () => {
  await command(a, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"');
  const m = (await text(a, 'w1')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); URL = m[1]; TOKEN = m[2]; TOK.w1 = TOKEN; check(/^http:\/\/127\.0\.0\.1:\d+\/h\/w1\/$/.test(URL) && TOKEN.length >= 32, 'shape ' + URL);
});
const post = (e, body = {}, token = null, id = 'w1') => fetch(URL.replace('/w1/', `/${id}/`) + e, { method: 'POST', headers: { 'X-Terminal-Token': token ?? TOK[id] ?? TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
await test('Every pane has its own token', async () => {
  await command(a, 'w2', '"T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); TOK.w2 = (await text(a, 'w2')).match(/T=\[(\w+)\]/g).at(-1).slice(3, -1); check(TOK.w2.length >= 32 && TOK.w2 !== TOK.w1, 'tokens equal or empty');
});
const B = c => ({ tool_name: 'Bash', tool_input: { command: c } });
const state = async (id = 'w1') => { await a.wait(180); return a.js(`panes.${id}.state`); };

/* Protection from approvals */
const clearLine = async () => { await post('Interrupt'); await a.wait(1500); await a.press('c', 'C', 100); await a.wait(200); }; /* waits for the quiet period, then clears the input line */
const there = async w => (await lines(a, 'w1')).includes(w);
await test('The typing guard holds Enter back and lets it through afterwards', async () => {
  await post('Interrupt'); await focusPane(a, 'w1'); await a.type('echo SCHUTZ1', 10); await post('PermissionRequest', B('s1')); await a.press('Enter');
  await a.wait(500); check(!await there('SCHUTZ1'), 'Enter got through'); equal(await a.js('panes.w1.guard'), true, 'hint active');
  check((await a.js('document.querySelector(\'.pane[data-id="w1"] .hint\').innerText')).includes(say('foot.guard')), 'hint missing');
  await a.wait(1500); equal(await a.js('panes.w1.guard'), false, 'guard over'); await a.press('Enter'); await a.wait(700); check(await there('SCHUTZ1'), 'Enter after the quiet period was not let through');
});
await test('Typing guard: Enter right after the HTTP answer, 20 times, none gets through', async () => {
  let passed = 0;
  for (let i = 0; i < 20; i++) { await focusPane(a, 'w1'); await a.type('echo DIREKT' + i, 5); await post('PermissionRequest', B('d' + i)); await a.press('Enter', '', 5); await a.wait(250); if (await there('DIREKT' + i)) passed++; await clearLine(); }
  equal(passed, 0, 'Enter got through, out of 20');
});
await test('Typing guard: keys held back extend the quiet period', async () => {
  await focusPane(a, 'w1'); await a.type('echo X', 5); await post('PermissionRequest', B('v')); await a.wait(100); equal(await a.js('panes.w1.guard'), true, 'guard');
  for (let i = 0; i < 6; i++) await a.press('q', '', 300); await a.press('Enter'); await a.wait(200); check(!await there('Xqqqqqq'), 'Enter after 1.8 s of typing got through'); await clearLine();
});
await test('Typing guard: Ctrl+S is held back but does not extend the quiet period', async () => {
  await post('Interrupt'); await a.wait(1500); await focusPane(a, 'w1'); await a.type('echo STASHX', 5); await post('PermissionRequest', B('cs')); const t0 = Date.now();
  while (Date.now() - t0 < 900) await a.press('s', 'C', 100); check(!(await text(a, 'w1')).includes('i-search'), 'Ctrl+S got through while guarded'); equal(await a.js('panes.w1.guard'), true, 'hint');
  await a.wait(Math.max(0, 1600 - (Date.now() - t0))); await a.press('Enter'); await a.wait(600); check(await there('STASHX'), 'Ctrl+S extended the quiet period'); await clearLine();
});
await test('Every approval blocks for at least 500 ms, even without typing before and without a hint (A3)', async () => {
  await focusPane(a, 'w1'); await a.type('echo RUHIG', 5); await clearLine(); await a.type('echo RUHIG2', 5); await a.wait(1500);
  await post('PermissionRequest', B('r')); await a.wait(60); equal(await a.js('panes.w1.guard'), false, 'no hint if nothing was typed'); await a.press('Enter', '', 5); await a.wait(200); check(!await there('RUHIG2'), 'Enter right after the approval got through'); equal(await a.js('panes.w1.guard'), true, 'hint as soon as something was held back');
  await a.wait(1400); await a.press('Enter'); await a.wait(500); check(await there('RUHIG2'), 'after the quiet period Enter has to get through');
  await a.type('echo RUHIG3', 5); await a.wait(1500); await post('PermissionRequest', B('r3')); await a.wait(650); await a.press('Enter'); await a.wait(500); check(await there('RUHIG3'), 'without typing Enter gets through after 500 ms'); await post('Interrupt');
});
await test('A second approval right after the first is guarded again (A2)', async () => {
  await post('Interrupt'); await a.wait(1500); await post('PermissionRequest', B('e1')); await a.wait(1800); await focusPane(a, 'w1'); await a.type('echo ZWEIX', 5);
  await post('PermissionRequest', B('e2')); await a.press('Enter', '', 5); await a.wait(300); check(!await there('ZWEIX'), 'Enter confirmed the second approval'); await clearLine();
});
await test('Enter, digit or Esc answers the oldest approval, with the last one it becomes "working" (A5)', async () => {
  await post('Interrupt'); await a.wait(1500); await post('PermissionRequest', B('f1')); await post('PermissionRequest', B('f2')); await a.wait(1800); await focusPane(a, 'w1');
  await a.press('Enter'); await a.wait(300); equal(await state(), 'waiting', 'one is still pending'); await a.press('2'); await a.wait(300); equal(await state(), 'working', 'after the second answer');
  await post('Interrupt'); await post('Notification', { notification_type: 'permission_prompt' }); await a.wait(1800); await a.press('Escape'); await a.wait(300); equal(await state(), 'working', 'Esc for a call from Notification'); await post('Interrupt'); await clearLine();
});
await test('Replies of the terminal: only complete patterns, while guarded nothing with a line break gets through (B5)', async () => {
  await focusPane(a, 'w1'); await a.type('echo B5X', 5); await post('PermissionRequest', B('b5')); await a.wait(60);
  await a.js(`bridge.write('w1','\\x1b[?1;2c\\recho B5LEAK\\r',false); 0`); await a.wait(300); check(!await there('B5LEAK'), 'input disguised as a reply got through'); await clearLine();
});
/* Real key, with autoRepeat for repeats (KeyboardEvent.repeat is then set). The keyUp only comes when the key is released. */
const KEY = { Enter: [13, 'Enter', '\r'], '2': [50, 'Digit2', '2'], Escape: [27, 'Escape', undefined], q: [81, 'KeyQ', 'q'] };
const keyDown = (k, repeat) => a.send('Input.dispatchKeyEvent', { type: KEY[k][2] ? 'keyDown' : 'rawKeyDown', key: k, code: KEY[k][1], windowsVirtualKeyCode: KEY[k][0], text: KEY[k][2], autoRepeat: repeat });
const keyUp = k => a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: KEY[k][1], windowsVirtualKeyCode: KEY[k][0] });
const repeatKey = async (k, n) => { for (let i = 0; i < n; i++) { await keyDown(k, true); await a.wait(30); } };
const promptCount = async () => (await lines(a, 'w1')).filter(x => /^PS .*>/.test(x)).length;
await test('Held Enter after a dialog: repeats do not reach the terminal, afterwards Enter works again (A1)', async () => {
  await post('Interrupt'); await a.wait(1500); await focusPane(a, 'w1'); await a.type('echo A1DIALOG', 5);
  await a.js('openPalette(); 0'); await a.wait(300); equal(await a.js('document.querySelector("#palette").open'), true, 'palette open');
  await keyDown('Enter', false); await a.wait(200); equal(await a.js('document.querySelector("#palette").open'), false, 'Enter closed the palette');
  const before = await promptCount(); await repeatKey('Enter', 6); await keyUp('Enter'); await a.wait(500);
  check(!await there('A1DIALOG'), 'repeated Enter executed the input line'); equal(await promptCount(), before, 'no new prompt from repeats');
  await a.press('Enter'); await a.wait(600); check(await there('A1DIALOG'), 'after releasing, Enter gets through again');
});
await test('Held Esc and Enter after a menu and after the question do not arrive; normal repeat (letters, Enter without a dialog and without an approval) stays (A1)', async () => {
  await focusPane(a, 'w1'); await a.type('echo A1MENUE', 5); await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); equal(await a.js(`document.querySelector('#settingsMenu').matches(':popover-open')`), true, 'menu open'); await keyDown('Escape', false); await a.wait(150); equal(await a.js(`document.querySelector('#settingsMenu').matches(':popover-open')`), false, 'Esc closed the menu');
  await a.js(`focusTerminal('w1'); 0`); await repeatKey('Escape', 4); await keyUp('Escape'); await a.wait(200); await repeatKey('q', 1); await a.wait(100);
  /* Confirm the question with Enter (the focus is on "Abbrechen"): after that the repeats go nowhere */
  await a.js('void ask({title:"T",text:"x",yes:"Ja",no:"Nein"}); 0'); await a.wait(200); await keyDown('Enter', false); await a.wait(150); equal(await a.js('document.querySelector("#ask").open'), false, 'Enter closed the question');
  await a.js(`focusTerminal('w1'); 0`); const before = await promptCount(); await repeatKey('Enter', 5); await keyUp('Enter'); await a.wait(400); check(!await there('A1MENUE'), 'repeated Enter after the question executed the line'); equal(await promptCount(), before, 'no new prompt');
  /* Control: without a dialog and without an approval the repeat stays */
  await keyDown('q', false); await repeatKey('q', 3); await keyUp('q'); await a.wait(300); check((await text(a, 'w1')).includes('A1MENUEqqqq'), 'letter repeat did not arrive');
  await a.press('Enter'); await a.wait(400); const n0 = await promptCount(); await keyDown('Enter', false); await repeatKey('Enter', 3); await keyUp('Enter'); await a.wait(500); check(await promptCount() >= n0 + 3, 'Enter repeat without a dialog and without an approval has to arrive: ' + n0 + ' -> ' + await promptCount());
});
await test('An Enter already held before the dialog opens: its repeats neither operate the dialog nor reach the terminal afterwards', async () => {
  await post('Interrupt'); await a.wait(1500); await focusPane(a, 'w1'); await keyDown('Enter', false); await a.wait(80); await a.type('echo HELDBEFORE', 5); await a.js('openPalette(); 0'); await a.wait(300);
  await repeatKey('Enter', 1); await a.wait(200); equal(await a.js('document.querySelector("#palette").open'), true, 'a repeat operates no dialog'); await a.js(`document.querySelector('#palette').close(); focusTerminal('w1'); 0`);
  const before = await promptCount(); await repeatKey('Enter', 5); await a.wait(400); check(!await there('HELDBEFORE'), 'the held Enter executed the input line'); equal(await promptCount(), before, 'no new prompt'); await keyUp('Enter'); await clearLine();
});
await test('Pending approval: repeats of Enter, digits and Esc never reach the PTY, letters do, a single Enter answers (A1)', async () => {
  await post('Interrupt'); await a.wait(1500); await focusPane(a, 'w1'); await a.type('echo A1FREI', 5); await post('PermissionRequest', B('a1')); await a.wait(1800); equal(await state(), 'waiting', 'approval pending');
  await repeatKey('Enter', 4); await repeatKey('2', 4); await repeatKey('Escape', 3); await a.wait(300); equal(await state(), 'waiting', 'repeats answer nothing'); check(!await there('A1FREI'), 'Enter repeat executed'); check(!(await text(a, 'w1')).includes('A1FREI2'), 'digit repeat was typed');
  await repeatKey('q', 2); await a.wait(200); check((await text(a, 'w1')).includes('A1FREIqq'), 'letter repeat did not arrive');
  await a.press('Enter'); await a.wait(500); check(await there('A1FREIqq'), 'a single Enter gets through'); equal(await state(), 'working', 'and answers the approval'); await post('Interrupt');
});
await test('A second approval does not shorten the running quiet period, not even after keys were held back (A2)', async () => {
  await post('Interrupt'); await a.wait(1500); await focusPane(a, 'w1'); await a.type('echo A2ZEIT', 5); await a.wait(1500);
  await post('PermissionRequest', B('z1')); await a.wait(100); await a.press('q', '', 5); /* is held back and extends the quiet period */
  await a.wait(50); await post('PermissionRequest', B('z2')); await a.wait(900); await a.press('Enter', '', 5); await a.wait(300);
  check(!await there('A2ZEIT'), 'Enter 1 s after the key that was held back got through (quiet period shortened)'); await clearLine();
});
await test('No typing guard hint if nothing was typed before', async () => { await post('Interrupt'); await a.wait(1600); await post('PermissionRequest', B('k')); await a.wait(200); equal(await a.js('panes.w1.guard'), false, 'hint'); await post('Interrupt'); await a.wait(1500); });
await test('A lot of output: another pane stays usable, no line is missing at the end (B7)', async () => {
  await command(a, 'w2', 'foreach($i in 1..60000){[Console]::WriteLine("Z$i")}', 100);
  await command(a, 'w1', 'echo FLOTT', 100); let ok = false; for (let i = 0; i < 12 && !ok; i++) { ok = await there('FLOTT'); await a.wait(250); } check(ok, 'w1 did not stay usable during the flood');
  let done = false; for (let i = 0; i < 240 && !done; i++) { done = (await lines(a, 'w2')).includes('Z60000'); if (!done) await a.wait(500); } check(done, 'Z60000 never arrived');
  const nums = (await lines(a, 'w2')).filter(x => /^Z\d+$/.test(x)).map(x => +x.slice(1)).slice(-9000); check(nums.length > 8000, 'too few lines: ' + nums.length); check(nums.every((n, i) => i === 0 || n === nums[i - 1] + 1), 'lines are missing or out of order');
});
await quitApp(a);
finish();

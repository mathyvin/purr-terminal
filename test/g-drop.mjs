/* Test group: dragging files into a terminal. Real drag events of the browser with real files. Runs alone with: npm test -- drop */
import { say, launch, mkdirSync, writeFileSync, T, test, equal, check, TWO, quitApp, text, ready, focusPane, until, finish } from './shared.mjs';
const DIR = T + '/drop files', win = p => p.replace(/\//g, '\\'); mkdirSync(DIR, { recursive: true });
const PLAIN = win(T + '/picture.png'), SPACE = win(DIR + '/Bild äöü & mehr.png'), RISKY = win(DIR + "/it's $(echo BAD).txt"); for (const f of [PLAIN, SPACE, RISKY]) writeFileSync(f, 'x');
const a = await launch({ dataDir: T + '/ud-drop', state: TWO }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w2');
const drag = async (type, sel, files) => { const [x, y] = await a.center(sel); const r = await a.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files, dragOperationsMask: 1 } }); if (r.error) throw new Error(JSON.stringify(r.error)); };
const drop = async (sel, files) => { for (const t of ['dragEnter', 'dragOver', 'drop']) await drag(t, sel, files); await a.wait(500); };
const term = id => `.pane[data-id="${id}"] .term`, flat = async id => (await text(a, id)).replace(/\n/g, ''), clear = async id => { await focusPane(a, id); await a.press('Escape'); await a.wait(200); };
const marked = () => a.js(`[...document.querySelectorAll('.pane.dropping')].map(x=>x.dataset.id)`), toastText = () => a.js('document.querySelector("#toast").textContent');

await test('A dropped file: its path is in the input of that window, which becomes the active one, and nothing is sent', async () => {
  await focusPane(a, 'w1'); await drop(term('w2'), [PLAIN]); check(await until(a, async () => (await flat('w2')).trimEnd().endsWith('> ' + PLAIN)), 'input: ' + (await flat('w2')).slice(-200));
  equal(await a.js('active'), 'w2', 'active'); check(!(await flat('w1')).includes('picture.png'), 'the other window got it too'); await clear('w2');
});
await test('Several files, with a space, an umlaut and a name a shell would act on: PowerShell reads exactly these files', async () => {
  await focusPane(a, 'w1'); await a.type('(Get-Item -LiteralPath '); await drop(term('w1'), [SPACE]); await a.type(',') ; await drop(term('w1'), [RISKY]); await a.type(').Name -join "|"'); await a.press('Enter');
  check(await until(a, async () => (await text(a, 'w1')).split('\n').some(l => l.trim() === "Bild äöü & mehr.png|it's $(echo BAD).txt")), 'output: ' + (await flat('w1')).slice(-300));
  await drop(term('w1'), [PLAIN, SPACE]); check((await flat('w1')).includes(`${PLAIN} "${SPACE}"`), 'two at once: ' + (await flat('w1')).slice(-300)); await clear('w1');
});
await test('Quotes: plain, double, single with doubled quotes, and backslashes on a Mac', async () => {
  const q = (p, w) => a.js(`quotePath(${JSON.stringify(p)}, ${w})`);
  equal([await q('C:\\a\\b-1.png', true), await q('C:\\a b.png', true), await q("C:\\it's.png", true), await q('C:\\a;b.png', true), await q("C:\\$x'’.png", true), await q('C:\\a`b.png', true), await q('C:\\a”b.png', true)], ['C:\\a\\b-1.png', '"C:\\a b.png"', '"C:\\it\'s.png"', '"C:\\a;b.png"', "'C:\\$x''’’.png'", "'C:\\a`b.png'", "'C:\\a”b.png'"], 'Windows');
  equal([await q('/a/b.png', false), await q("/a b/it's $(x).png", false)], ['/a/b.png', "/a\\ b/it\\'s\\ \\$\\(x\\).png"], 'Mac');
});
await test('While a file is held over a terminal it is marked, elsewhere nothing is, and a drop there changes nothing', async () => {
  await drag('dragEnter', term('w2'), [PLAIN]); await drag('dragOver', term('w2'), [PLAIN]); equal(await marked(), ['w2'], 'over the terminal'); await drag('dragOver', '#topbar', [PLAIN]); equal(await marked(), [], 'over the top bar');
  const before = [await text(a, 'w1'), await text(a, 'w2')], url = await a.js('location.href'); await drag('drop', '#topbar', [PLAIN]); await a.wait(400); equal([await text(a, 'w1'), await text(a, 'w2'), await a.js('location.href')], [...before, url], 'unchanged');
});
await test('While an approval waits nothing is inserted, and a note says so', async () => {
  const before = await text(a, 'w2'); await a.js(`panes.w2.state='waiting'; 0`); await drop(term('w2'), [PLAIN]); const note = await toastText(), name = await a.js('panes.w2.name'); await a.js(`panes.w2.state='ready'; 0`);
  equal(await text(a, 'w2'), before, 'input'); check(note.includes(say('diag.all.wait', { name })), 'note: ' + note);
});
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a); finish();

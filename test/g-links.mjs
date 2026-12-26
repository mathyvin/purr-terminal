/* Test group: web addresses that stand in a terminal as plain text. The browser is never opened, the main process writes the address to a file. Runs alone with: npm test -- links */
import { say, launch, existsSync, readFileSync, writeFileSync, T, test, equal, check, TWO, quitApp, ready, focusPane, until, finish } from './shared.mjs';
const LOG = T + '/opened.log'; writeFileSync(LOG, '');
const a = await launch({ dataDir: T + '/ud-links', state: TWO, env: { TERMINAL_TEST_OPEN_LOG: LOG } }); await a.wait(1500); await ready(a, 'w1'); await ready(a, 'w2');
const opened = () => existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean) : [];
const show = async s => { await a.js(`TERM.w1.term.write(${JSON.stringify('\x1b[2J\x1b[H' + s)})`); await a.wait(300); };
/* The middle of a cell of the visible part, both counted from 0 */
const cell = (col, row) => a.js(`(()=>{const t=TERM.w1.term,r=document.querySelector('.pane[data-id="w1"] .xterm-screen').getBoundingClientRect();return [r.x+(${col}+.5)*r.width/t.cols,r.y+(${row}+.5)*r.height/t.rows]})()`);
const hover = async p => { await a.mouse('mouseMoved', p[0], p[1] + 60, { button: 'none' }); await a.wait(150); await a.mouse('mouseMoved', ...p, { button: 'none' }); await a.wait(400); };
const ctrlClick = async (col, row) => { writeFileSync(LOG, ''); const p = await cell(col, row); await hover(p); await a.click(p, 2); await a.wait(300); return opened(); };
await focusPane(a, 'w1');

await test('A plain address: the hint names it, a click alone opens nothing, Ctrl+click opens it once in the browser', async () => {
  await show('  Local: http://localhost:3000/ ready'); const p = await cell(12, 0); await hover(p); const tip = await a.js('document.querySelector("#tip").matches(":popover-open") ? document.querySelector("#tip").innerText : ""');
  check(tip.includes('http://localhost:3000') && tip.includes(say('link.click.win')), 'hint: ' + tip); await a.click(p); await a.wait(300); equal(opened(), [], 'click alone'); equal(await ctrlClick(12, 0), ['external http://localhost:3000/'], 'Ctrl+click');
});
await test('Also while a program catches the mouse, as Claude Code does', async () => {
  await show('\x1b[?1000h\x1b[?1006hSee https://example.org/a?b=1#c now'); const r = await ctrlClick(10, 0); await a.js(`TERM.w1.term.write('\\x1b[?1000l\\x1b[?1006l')`); equal(r, ['external https://example.org/a?b=1#c'], 'opened');
});
await test('Punctuation around an address does not belong to it, brackets inside do', async () => {
  for (const [s, u] of [['(see https://example.org/x).', 'https://example.org/x'], ['at    https://example.org/x_(y), then', 'https://example.org/x_(y)'], ['"     https://example.org/x"', 'https://example.org/x'], ['**    https://example.org/x**', 'https://example.org/x'], ['\u2502     https://example.org/x\u2502', 'https://example.org/x']]) { await show(s); equal(await ctrlClick(12, 0), ['external ' + u], s); }
});
await test('An address over several rows is opened whole, from every row', async () => {
  const u = 'https://example.org/' + 'abcdefghi/'.repeat(20) + 'end'; await show(u); check(u.length > await a.js('TERM.w1.term.cols'), 'it does not wrap'); equal(await ctrlClick(5, 0), ['external ' + u], 'first row'); equal(await ctrlClick(2, 1), ['external ' + u], 'second row');
});
await test('Shortened, other schemes and addresses with a password are not opened', async () => {
  for (const s of ['xxxx https://example.org/abc\u2026', 'xxxx https://example.org/abc...', 'xxxx javascript:alert(1)', 'xxxx ftp://example.org/x', 'xxxx https://user:pw@example.org/']) { await show(s); equal(await ctrlClick(8, 0), [], s); }
});
await test('No errors in the interface', () => equal(a.errors, [], 'errors'));
await quitApp(a); finish();

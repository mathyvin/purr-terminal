/* Test group: viewer for Markdown files and pictures. Runs alone with: npm test -- viewer */
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { say, launch, T, test, equal, check, quitApp, ready, command, until, useLanguage, createRequire, finish } from './shared.mjs';
import { makeProject } from './viewer-fixture.mjs';
const V = createRequire(import.meta.url)('../viewer.js');
const P = T + '/viewer-data/weather-app', LOG = T + '/viewer-open.log'; makeProject(P); rmSync(LOG, { force: true });
const win = p => p.replace(/\//g, '\\');

await test('Main process: only existing Markdown files and pictures are found, with line numbers, ~ and absolute paths; nothing else', async () => {
  mkdirSync(P + '/folder.md', { recursive: true }); const r = n => V.resolveName(n, [P], T);
  equal([r('README.md'), r('docs/plan.md:3'), r('docs\\plan.md:3:7'), r('img/cat.png'), r(P + '/README.md'), r('~/viewer-data/weather-app/README.md')].map(x => x && win(x)), [win(P + '/README.md'), win(P + '/docs/plan.md'), win(P + '/docs/plan.md'), win(P + '/img/cat.png'), win(P + '/README.md'), win(P + '/README.md')], 'found');
  equal([r('missing.md'), r('notes.txt'), r('run.cmd'), r('folder.md'), r('\\\\server\\share\\x.md'), r('//server/share/x.md'), r(''), r('a'.repeat(500) + '.md'), r('README.md\nx')], [null, null, null, null, null, null, null, null, null], 'refused');
  equal([V.readFile(P + '/run.cmd'), V.readFile(P + '/notes.txt'), V.readFile('README.md'), V.stampOf(P + '/run.cmd')], [null, null, null, null], 'reading other files');
  const f = V.readFile(P + '/fake.png'); equal([f.kind, f.broken, 'data' in f], ['picture', true, false], 'a text named .png is not shown as a picture');
  check(V.pictureMatches('svg', Buffer.from('<?xml version="1.0"?><svg xmlns="x">')) && !V.pictureMatches('png', Buffer.from('GIF89a')), 'magic bytes');
});

const state = { v: 1, tree: { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, order: ['w1', 'w2'], active: 'w1', counter: 2, settings: {}, recent: [P], profiles: [], panes: { w1: { folder: P, kind: 'terminal' }, w2: { folder: P, kind: 'terminal' } } };
const a = await launch({ dataDir: T + '/ud-viewer', state, env: { TERMINAL_TEST_OPEN_LOG: LOG } }); await a.wait(2000); await ready(a, 'w1'); await ready(a, 'w2');
/* Where a text stands on the screen of a pane: the middle of its character at offset k */
async function spot(id, needle, k = 1) {
  const p = await a.js(`(() => { const b = TERM.${id}.term.buffer.active; for (let y = b.length - 1; y >= 0; y--) { const s = b.getLine(y).translateToString(); const x = s.indexOf(${JSON.stringify(needle)}); if (x >= 0 && !s.includes('echo') && !s.includes('Write(')) return [x, y - b.viewportY]; } return null; })()`); if (!p) throw new Error('not on screen: ' + needle);
  const g = await a.js(`(r => [r.x, r.y, r.width / TERM.${id}.term.cols, r.height / TERM.${id}.term.rows])(document.querySelector('.pane[data-id="${id}"] .xterm-screen').getBoundingClientRect())`);
  return [g[0] + (p[0] + k + .5) * g[2], g[1] + (p[1] + .5) * g[3]];
}
const links = (id, needle) => a.js(`new Promise(ok => { const b = TERM.${id}.term.buffer.active; let y = -1; for (let i = b.length - 1; i >= 0 && y < 0; i--) { const s = b.getLine(i).translateToString(); if (s.includes(${JSON.stringify(needle)}) && !s.includes('echo')) y = i; } fileLinkProvider('${id}').provideLinks(y + 1, l => ok((l || []).map(x => x.text))); })`);
const viewer = () => a.js(`document.querySelector('#viewer').open ? document.querySelector('#viewer h2').innerText : ''`);
const inViewer = s => a.js(`document.querySelector('#viewer').querySelector(${JSON.stringify(s)})?.innerText ?? null`);
const closeViewer = async () => { await a.press('Escape'); await a.wait(300); };

await test('In a terminal, names of existing Markdown files and pictures become links, others stay text', async () => {
  await command(a, 'w1', 'echo "Changed README.md, docs/plan.md:3 and img/cat.png; not missing.md, notes.txt or run.cmd or fake.txt.md"', 1200);
  equal(await links('w1', 'Changed README'), ['README.md', 'docs/plan.md:3', 'img/cat.png'], 'links');
});
await test('A click on README.md opens it formatted: headings, emphasis, lists, tasks, table, quote, code', async () => {
  await a.click(await spot('w1', 'README.md', 2)); check(await until(a, async () => await viewer() === 'README.md', 4000), 'viewer open');
  equal([await inViewer('.md .md-h1'), await inViewer('.md strong'), await inViewer('.md em'), await inViewer('.md del')], ['Weather app', 'weather', 'today', 'yesterday'], 'text');
  equal(await a.js(`[...document.querySelectorAll('#viewer ol > li')].length + ' ' + [...document.querySelectorAll('#viewer ol ul > li')].map(x => x.innerText).join('|')`), '3 with canvas|and a legend', 'nested list');
  equal(await a.js(`[...document.querySelectorAll('#viewer li.task')].map(x => [x.innerText.trim(), x.querySelector('.md-check').classList.contains('on')])`), [['Login fixed', true], ['Tests written', false]], 'tasks');
  equal(await a.js(`[...document.querySelectorAll('#viewer tbody tr')].map(r => [...r.cells].map(c => c.innerText))`), [['Login', 'done', '3'], ['Chart', 'open | later', '5']], 'table with an escaped bar');
  equal(await a.js(`[...document.querySelectorAll('#viewer th')].map(c => c.style.textAlign)`), ['', 'center', 'right'], 'alignment');
  equal([await inViewer('.md blockquote'), await inViewer('.md .md-code')], ['A quote that stays a quote.', "const html = '<script>alert(1)</script>';"], 'quote and code');
});
await test('Nothing from the file runs or loads from the web: no script, no web picture, no javascript link, unknown words in angle brackets stay', async () => {
  equal(await a.js(`[document.querySelectorAll('#viewer script, #viewer iframe, #viewer [onerror], #viewer [onclick]').length, document.querySelectorAll('#viewer a[data-href^="javascript"]').length, [...document.querySelectorAll('#viewer img')].every(i => i.src.startsWith('data:image/'))]`), [0, 0, true], 'elements');
  equal(await a.js(`[...document.querySelectorAll('#viewer .md-pic.remote')].map(x => x.innerText)`), ['A picture from the web'], 'web picture as text'); check((await inViewer('.md')).includes('<Button> word'), 'angle brackets');
});
await test('A local picture in the file is shown at the width the file asks for', async () => {
  check(await until(a, () => a.js(`!!document.querySelector('#viewer .md-pic.loaded img')`), 4000), 'loaded'); equal(await a.js(`[document.querySelector('#viewer .md-pic.loaded img').alt, Math.round(document.querySelector('#viewer .md-pic.loaded img').getBoundingClientRect().width)]`), ['The cat', 120], 'alt and width');
});
await test('Links: another Markdown file opens in the viewer with a way back, a web address goes to the browser through the check', async () => {
  await a.click('#viewer a[data-href="https://example.com/docs"]'); await a.wait(300); check(readFileSync(LOG, 'utf8').includes('external https://example.com/docs'), 'browser');
  await a.click('#viewer a[data-href="docs/plan.md"]'); check(await until(a, async () => await viewer() === 'plan.md'), 'plan open'); equal(await inViewer('.md .md-front'), 'name: plan', 'head of the file as it is');
  await a.click('#viewer [data-cmd="viewBack"]'); check(await until(a, async () => await viewer() === 'README.md'), 'back'); equal(await a.js(`!!document.querySelector('#viewer [data-cmd="viewBack"]')`), false, 'no way further back');
});
await test('"Text" shows the file as it is, "Show in folder" and "Open in its usual program" go through the main process', async () => {
  await a.click('#viewer [data-view-raw="1"]'); await a.wait(200); check((await inViewer('.md-source')).startsWith('# Weather app\n\nA small app that shows the **weather**'), 'source'); await a.click('#viewer [data-view-raw="0"]');
  await a.click('#viewer [data-cmd="viewReveal"]'); await a.click('#viewer [data-cmd="viewApp"]'); await a.wait(300); const l = readFileSync(LOG, 'utf8');
  check(l.includes('reveal ' + win(P + '/README.md')) && l.includes('app ' + win(P + '/README.md')), l); equal(await a.js(`bridge.viewOutside('app', ${JSON.stringify(P + '/run.cmd')})`), false, 'a program is never opened');
});
await test('When the file changes while it is open, the view follows at the same place', async () => {
  writeFileSync(P + '/README.md', readFileSync(P + '/README.md', 'utf8') + Array.from({ length: 60 }, (_, i) => `\nLine ${i}\n`).join('')); check(await until(a, async () => (await inViewer('.md')).includes('Line 59'), 5000), 'longer');
  const before = await a.js(`(e => { e.scrollTop = 120; return [e.scrollTop, e.scrollHeight, e.clientHeight]; })(document.querySelector('#viewer .inner'))`); check(before[0] === 120, 'control: the page can be scrolled ' + before); writeFileSync(P + '/README.md', readFileSync(P + '/README.md', 'utf8').replace('# Weather app', '# Weather app 2'));
  check(await until(a, async () => await inViewer('.md .md-h1') === 'Weather app 2', 5000), 'updated'); await a.wait(600); const after = await a.js(`document.querySelector('#viewer .inner').scrollTop`); equal(after, 120, 'same place');
});
await test('Esc closes it and the keyboard is back in the terminal', async () => { await closeViewer(); equal([await viewer(), await a.js(`document.activeElement.closest('.pane')?.dataset.id`)], ['', 'w1'], 'closed'); });
await test('A picture: shown fitted with its real size, a click shows it at full size; a text file named .png is not shown', async () => {
  await a.click(await spot('w1', 'img/cat.png', 3)); check(await until(a, async () => await viewer() === 'cat.png'), 'open'); check(await until(a, async () => await inViewer('.view-size') === '1024 × 1024'), 'size');
  const w = () => a.js(`Math.round(document.querySelector('#viewer .view-pic img').getBoundingClientRect().width)`), fitted = await w(); await a.click('#viewer .view-pic img'); await a.wait(200); check(fitted < 1024 && await w() === 1024, `fitted ${fitted}, then ${await w()}`); await closeViewer();
  await a.js(`openViewer({ path: ${JSON.stringify(P + '/fake.png')} }); 0`); check(await until(a, async () => (await inViewer('.view-note')) === say('view.broken')), 'note'); equal(await a.js(`document.querySelectorAll('#viewer img').length`), 0, 'no picture'); await closeViewer();
});
await test('The click that only brings an inactive window forward opens nothing', async () => {
  await command(a, 'w2', 'echo "See README.md"', 1000); await a.click('.pane[data-id="w1"] .term'); await a.wait(300);
  const at = await spot('w2', 'README.md', 2); await a.mouse('mouseMoved', ...at, { button: 'none' }); check(await until(a, () => a.js(`document.querySelector('#tip').innerText.includes(${JSON.stringify(say('view.click'))})`), 3000), 'control: the link is there before the click');
  await a.click(at); await a.wait(800); equal([await a.js('active'), await viewer()], ['w2', ''], 'only focused'); await a.click(await spot('w2', 'README.md', 2)); check(await until(a, async () => await viewer() === 'README.md'), 'the next click opens'); await closeViewer();
});
await test('File links from a program (OSC 8): file: and the editor links of Codex open in the viewer with a plain click', async () => {
  const url = 'file:///' + encodeURI(P.replace(/\\/g, '/')) + '/docs/plan.md', code = 'vscode://file/' + encodeURI(P.replace(/\\/g, '/')) + '/img/cat.png:4';
  await a.click('.pane[data-id="w1"] .term'); await a.wait(200);
  await a.js(`TERM.w1.term.write('\\r\\n\\x1b]8;;${url}\\x07PLANLINK\\x1b]8;;\\x07 and \\x1b]8;;${code}\\x07CATLINK\\x1b]8;;\\x07\\r\\n'); 0`); await a.wait(300);
  await a.click(await spot('w1', 'PLANLINK', 3)); check(await until(a, async () => await viewer() === 'plan.md'), 'file link'); await closeViewer();
  await a.click(await spot('w1', 'CATLINK', 3)); check(await until(a, async () => await viewer() === 'cat.png'), 'editor link'); await closeViewer();
  equal(await a.js(`Promise.all([bridge.viewOpen({ link: 'vscode://file/${encodeURI(P.replace(/\\/g, '/'))}/run.cmd' }), bridge.viewOpen({ link: 'https://example.com/a.md' }), bridge.viewOpen({ link: 'file://server/share/a.md' })])`), [null, null, null], 'other links are not served');
});
await test('German: the viewer speaks the language of the interface', async () => {
  await useLanguage(a, 'de'); await a.js(`openViewer({ path: ${JSON.stringify(P + '/README.md')} }); 0`); check(await until(a, async () => !!(await viewer())), 'open');
  equal([await inViewer('[data-view-raw="0"]'), await a.js(`document.querySelector('#viewer [data-cmd="viewReveal"]').getAttribute('aria-label')`)], [say('view.rendered', {}, 'de'), say('view.reveal', {}, 'de')], 'texts'); await closeViewer(); await useLanguage(a, 'en');
});
await test('No script errors', async () => equal([a.errors, a.mainErrors], [[], []], 'errors'));
await quitApp(a);
finish();

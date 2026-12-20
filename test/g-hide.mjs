/* Test group: hiding windows and bringing them back. Runs alone with: npm test -- hide */
import { readFileSync } from 'node:fs';
import { say, launch, T, FOLDER, test, equal, check, makeState, quitApp, ready, text, command, until, useLanguage, PROBLEMS, finish } from './shared.mjs';
const THREE = makeState(['w1', 'w2', 'w3'], { dir: 'x', r: .37, a: { id: 'w1' }, b: { dir: 'y', r: .42, a: { id: 'w2' }, b: { id: 'w3' } } });
const head = async (a, id, cmd) => { await a.mouse('mouseMoved', ...(await a.center(`.pane[data-id="${id}"] .head h2`)), { button: 'none' }); await a.wait(200); await a.click(`.pane[data-id="${id}"] [data-cmd="${cmd}"]`); await a.wait(350); };
const rect = (a, id) => a.js(`(()=>{const r=document.querySelector('.pane[data-id="${id}"]').getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})()`);
const seen = (a, id) => a.js(`getComputedStyle(document.querySelector('.pane[data-id="${id}"]')).visibility==='visible'`);
const focused = a => a.js(`document.activeElement.closest('.pane')?.dataset.id || ''`);
/* The panes on the stage lie inside it and do not overlap */
const tidy = a => a.js(`(()=>{const [W,H]=stageSize(),l=visibleIds().map(id=>rects[id]);return l.every(r=>r&&r.x>=0&&r.y>=0&&r.x+r.w<=W+1&&r.y+r.h<=H+1)&&l.every((p,i)=>l.every((q,j)=>i===j||p.x+p.w<=q.x||q.x+q.w<=p.x||p.y+p.h<=q.y||q.y+q.h<=p.y))})()`);
{
  const a = await launch({ dataDir: T + '/ud-hide', state: THREE }); await a.wait(2500); for (const id of ['w1', 'w2', 'w3']) await ready(a, id);
  const before = {}; for (const id of ['w1', 'w2', 'w3']) before[id] = await rect(a, id);
  await test('The button in the header hides a window: it leaves the stage, the others take its room, the program in it keeps running', async () => {
    await command(a, 'w2', '1..40 | % { "tick$_"; sleep -m 500 }', 1200); await head(a, 'w2', 'hide');
    equal([await seen(a, 'w2'), await a.js('visibleIds()'), await a.js('order')], [false, ['w1', 'w3'], ['w1', 'w2', 'w3']], 'hidden, but still open');
    const r = await rect(a, 'w3'); equal([r[1], r[3]], [before.w1[1], before.w1[3]], 'w3 has the whole height'); check(await tidy(a), 'no overlap');
    const n = async () => Math.max(0, ...[...(await text(a, 'w2')).matchAll(/tick(\d+)/g)].map(m => +m[1])), x = await n(); check(await until(a, async () => await n() >= x + 3), 'the output goes on while hidden'); equal(await a.js('panes.w2.alive'), true, 'alive');
  });
  await test('A hidden window is never the one that gets the keyboard, and the list and the top bar show it', async () => {
    equal([await a.js('active'), await focused(a)], ['w3', 'w3'], 'the neighbor is active'); check(await a.js(`!!document.querySelector('.session[data-id="w2"].away .away-mark svg')`), 'mark in the list'); equal(await a.js(`document.querySelectorAll('.session.away').length`), 1, 'only this one');
    check((await a.js(`document.querySelector('.session[data-id="w2"]').getAttribute('aria-label')`)).includes(say('pane.hidden')), 'also for screen readers'); equal(await a.js(`document.querySelector('#topbar [data-cmd="hiddenMenu"]').innerText.replace(/\\s+/g,' ').trim()`), '1 ' + say('pane.hidden'), 'top bar');
  });
  await test('A click in the list brings it back to exactly the same place, with the keyboard in it and the right terminal size', async () => {
    await a.click('.session[data-id="w2"]'); await a.wait(500); for (const id of ['w1', 'w2', 'w3']) equal(await rect(a, id), before[id], id);
    equal([await seen(a, 'w2'), await a.js('active'), await focused(a), await a.js(`document.querySelector('#topbar [data-cmd="hiddenMenu"]') === null`)], [true, 'w2', 'w2', true], 'back');
    equal(await a.js('(d => [d.cols, d.rows])(TERM.w2.fit.proposeDimensions())'), await a.js('[TERM.w2.term.cols, TERM.w2.term.rows]'), 'size'); equal(await a.js(PROBLEMS), [], 'layout problems');
  });
  await test('Keys: Ctrl+Shift+H hides the active window, Ctrl+Shift+U brings back the last hidden one first', async () => {
    await a.click('.pane[data-id="w3"] .term'); await a.press('h', 'CS'); await a.wait(300); const next = await a.js('active'); await a.press('h', 'CS'); await a.wait(300); equal([next, await a.js('hiddenIds()')], ['w2', ['w3', 'w2']], 'two hidden, in this order, which is not the order of opening');
    await a.press('u', 'CS'); await a.wait(300); equal(await a.js('[hiddenIds(), active]'), [['w3'], 'w2'], 'the last one first'); await a.press('u', 'CS'); await a.wait(400); equal(await a.js('[hiddenIds(), active]'), [[], 'w3'], 'then the other');
    for (const id of ['w1', 'w2', 'w3']) equal(await rect(a, id), before[id], id); await a.press('u', 'CS'); await a.wait(200); equal(await a.js('visibleIds().length'), 3, 'with nothing hidden the key does nothing');
  });
  await test('A maximized window can be hidden, the others are there again', async () => {
    await a.js(`toggleMaximize('w1'); 0`); await a.wait(300); await head(a, 'w1', 'hide'); equal([await a.js('maximized'), await seen(a, 'w1'), await seen(a, 'w2'), await seen(a, 'w3')], [null, false, true, true], 'hidden'); await a.js(`focusPane('w1'); 0`); await a.wait(400); equal(await rect(a, 'w1'), before.w1, 'back at its place');
  });
  await test('A hidden window that needs the user calls, but does not come back by itself; the call leads to it', async () => {
    await a.js(`hidePane('w3'); 0`); await a.js(`hidePane('w1'); 0`); await a.js(`Object.assign(panes.w3, { state: 'waiting', since: Date.now() }); updatePane('w3'); renderSidebar(); renderTopbar(); 0`); await a.wait(300);
    equal([await seen(a, 'w3'), await a.js('active'), await a.js(`!!document.querySelector('#topbar .call')`)], [false, 'w2', true], 'calls, stays hidden'); await a.press('a', 'CS'); await a.wait(400); equal([await seen(a, 'w3'), await a.js('active')], [true, 'w3'], 'the call brings it back');
    await a.js(`panes.w3.state = 'ready'; focusPane('w1'); 0`); await a.wait(300);
  });
  await test('The menu in the top bar lists the hidden windows, one click shows one, another shows all', async () => {
    await a.js(`hidePane('w1'); hidePane('w2'); 0`); await a.wait(300); await a.click('#topbar [data-cmd="hiddenMenu"]'); await a.wait(300); equal(await a.js(`[...document.querySelectorAll('#hiddenMenu [data-show]')].map(x => x.dataset.show)`), ['w2', 'w1'], 'the last one first');
    check(await a.js(`(r => r.left >= 0 && r.right <= innerWidth && r.width > 100)(document.querySelector('#hiddenMenu').getBoundingClientRect())`), 'inside the window'); await a.click('#hiddenMenu [data-show="w1"]'); await a.wait(400); equal(await a.js('[hiddenIds(), active]'), [['w2'], 'w1'], 'one is back'); equal(await focused(a), 'w1', 'keyboard');
    await a.js(`hidePane('w1'); 0`); await a.wait(200); await a.click('#topbar [data-cmd="hiddenMenu"]'); await a.wait(300); await a.click('#hiddenMenu [data-cmd="showAllHidden"]'); await a.wait(400); equal(await a.js('hiddenIds()'), [], 'all are back'); for (const id of ['w1', 'w2', 'w3']) equal(await rect(a, id), before[id], id);
  });
  await test('A new arrangement is made of the visible windows only; a hidden one comes back without covering any', async () => {
    for (const kind of ['grid', 'columns', 'rows', 'main']) {
      await a.js(`hidePane('w2'); setLayout('${kind}'); 0`); await a.wait(300); check(await tidy(a), kind); equal(await a.js('ids(tree).sort()'), ['w1', 'w2', 'w3'], kind + ': the tree still holds all');
      check(await a.js(`(([W,H]) => Math.abs(Object.values(rects).reduce((s,r) => s + r.w*r.h, 0) / (W*H) - 1) < .03)(stageSize())`), kind + ': the two fill the stage'); await a.js(`focusPane('w2'); 0`); await a.wait(300); check(await tidy(a), kind + ': back'); check(await a.js('rects.w2.w >= 240 && rects.w2.h >= 120'), kind + ': large enough');
    }
    await a.js(`hidePane('w2'); saveProfile('Two'); 0`); equal(await a.js(`profiles.find(p => p.name === 'Two').n`), 2, 'a profile counts the visible ones'); await a.js(`loadProfile('Two'); focusPane('w2'); deleteProfile('Two'); 0`); await a.wait(300); check(await tidy(a), 'after a profile'); equal(await a.js('ids(tree).length'), 3, 'tree');
  });
  await test('Everything hidden: the stage says so and offers the way back, and a new window gets the whole stage', async () => {
    await a.js('for (const id of [...order]) hidePane(id); 0'); await a.wait(300); const t = await a.js(`document.querySelector('#empty').innerText`); check(t.includes(say('hidden.title')) && t.includes(say('hidden.last')) && !t.includes(say('empty.title')), t); equal([await a.js('active'), await a.js(`document.activeElement.closest('#empty') !== null`)], [null, true], 'the keyboard is on the way back');
    await a.js('observerOpen = true; renderAll(); observerOpen = false; renderAll(); openPalette(); 0'); await a.wait(200); await a.press('Escape'); await a.wait(200);
    const id = await a.js(`openPane(${JSON.stringify(FOLDER)}, 'terminal')`); await ready(a, id); await a.wait(300); equal(await a.js(`(([W,H]) => [rects.${id}.w === W, rects.${id}.h === H, document.querySelector('#empty') === null])(stageSize())`), [true, true, true], 'whole stage');
    await a.js(`closePane('${id}', true); 0`); await a.wait(300); check(await a.js(`!!document.querySelector('#empty')`), 'closing it leads back to the note'); await a.click('#empty [data-cmd="showAllHidden"]'); await a.wait(400); equal(await a.js('[hiddenIds().length, visibleIds().length]'), [0, 3], 'all back'); check(await tidy(a), 'no overlap');
  });
  await test('German: the texts follow the language', async () => { await a.js(`hidePane('w2'); 0`); await useLanguage(a, 'de'); check((await a.js(`document.querySelector('#topbar [data-cmd="hiddenMenu"]').innerText`)).includes(say('pane.hidden', {}, 'de')), 'top bar'); equal(await a.js(`document.querySelector('.pane[data-id="w1"] [data-cmd="hide"]').getAttribute('aria-label')`), say('pane.hide', {}, 'de'), 'button'); await useLanguage(a, 'en'); });
  await test('No script errors', async () => equal([a.errors, a.mainErrors], [[], []], 'errors'));
  await a.js(`focusPane('w2'); hidePane('w2'); saveNow()`); await quitApp(a);
  await test('A restart keeps it: the hidden window starts too, stays hidden and comes back with the right size', async () => {
    const s = JSON.parse(readFileSync(T + '/ud-hide/state.json', 'utf8')); check(s.panes.w2.hiddenSince > 0 && !('hiddenSince' in s.panes.w1), 'saved');
    const b = await launch({ dataDir: T + '/ud-hide', clean: false }); await b.wait(2500); for (const id of ['w1', 'w2', 'w3']) await ready(b, id); equal([await b.js('hiddenIds()'), await seen(b, 'w2'), await b.js('active') !== 'w2'], [['w2'], false, true], 'still hidden');
    await b.click('.session[data-id="w2"]'); await b.wait(600); equal(await b.js('(d => [d.cols, d.rows])(TERM.w2.fit.proposeDimensions())'), await b.js('[TERM.w2.term.cols, TERM.w2.term.rows]'), 'size'); equal([b.errors, b.mainErrors], [[], []], 'errors'); await quitApp(b);
  });
}

finish();

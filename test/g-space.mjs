/* Test group: space, saving on close, window position. Runs alone with: npm test -- space */
import { say, launch, mkdirSync, readFileSync, writeFileSync, createRequire, T, FOLDER, FOLDER2, test, equal, check, makeState, TWO, appAlive, closeWindow, quitApp, ready, finish } from './shared.mjs';
/* ---------- Group 4: space, saving on close, window position ---------- */
{
  const ONE = makeState(['w1'], { id: 'w1' });
  const b = await launch({ dataDir: T + '/ud-space', state: ONE }); await b.wait(2500); await ready(b, 'w1');
  await test('Split as often as you like: no pane gets smaller than 240 x 120, then a short message (B8)', async () => {
    let n = 0, no = false; for (let i = 0; i < 40 && !no; i++) { const r = await b.js(`openPane(${JSON.stringify(FOLDER)}, 'terminal')`); if (r) n++; else no = true; }
    check(no && n >= 4 && n < 40, `n=${n}, refused=${no}`); equal(await b.js('Object.values(rects).every(r=>r.w>=240&&r.h>=120)'), true, 'minimum size'); check((await b.js('document.querySelector("#toast").innerText')).includes(say('pane.noRoom')), 'message');
  });
  await quitApp(b);
  const c = await launch({ dataDir: T + '/ud-save', state: ONE }); await c.wait(2500); await ready(c, 'w1');
  await test('Changes shortly before closing are not lost (B9)', async () => { await c.js('updateSettings({fontSize:17}); 0'); closeWindow(c); for (let i = 0; i < 30 && appAlive(c); i++) await c.wait(300); check(!appAlive(c), 'the app did not close'); const s = JSON.parse(readFileSync(T + '/ud-save/state.json', 'utf8')); equal(s.settings.fontSize, 17, 'saved font size'); });
  await test('Data from the time when the app was called "terminal-app" is taken over once, nothing is overwritten, and the cat keeps its place under the new name', async () => {
    const { takeOver } = createRequire(import.meta.url)('../migrate.js'), { rmSync, readdirSync } = await import('node:fs'), OLD = T + '/ud-terminal-app', NEW = T + '/ud-purr'; for (const x of [OLD, NEW]) { rmSync(x, { recursive: true, force: true }); mkdirSync(x, { recursive: true }); }
    const state = { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: { fontSize: 18, avatar: 'russ' }, recent: [], profiles: [], tips: { on: false, provider: 'claude' }, panes: { w1: { folder: FOLDER, project: FOLDER, kind: 'terminal' } } }; writeFileSync(OLD + '/state.json', JSON.stringify(state)); writeFileSync(OLD + '/tips.json', '{"muted":["x"]}'); writeFileSync(OLD + '/rules.json', 'kaputt {'); writeFileSync(OLD + '/limits.json', '{"a":1}'); writeFileSync(NEW + '/limits.json', '{"b":2}');
    equal(takeOver(OLD, NEW), ['state.json', 'tips.json'], 'taken over: not what is there already, not what is broken'); equal([readFileSync(NEW + '/limits.json', 'utf8'), readFileSync(OLD + '/state.json', 'utf8') === JSON.stringify(state), readdirSync(NEW).some(f => f.endsWith('.tmp'))], ['{"b":2}', true, false], 'untouched, no leftovers'); equal(takeOver(OLD, NEW), [], 'a second time does nothing'); rmSync(NEW + '/limits.json');
    const m = await launch({ dataDir: NEW, clean: false }); await m.wait(2500); await ready(m, 'w1'); equal(await m.js('[settings.fontSize, settings.avatar, tipsPrefs.provider, avatarName(), document.title]'), [18, 'sumi', 'claude', 'Sumi', 'Purr'], 'settings, cat and title');
    const shown = await m.js('appIconShown'); await m.js("updateSettings({avatar:'nib'}); 0"); await m.wait(300); equal([shown, await m.js('appIconShown')], ['sumi', 'nib'], 'the window shows the chosen figure'); equal(await m.js(`Promise.all([bridge.appIcon(appIconCanvas(48).toDataURL('image/png')), bridge.appIcon('data:image/png;base64,AAAA'), bridge.appIcon('file:///C:/x.png'), bridge.appIcon(5)])`), [true, false, false, false], 'only a small PNG is taken as the window picture');
    equal([m.errors, m.mainErrors], [[], []], 'errors'); await quitApp(m);
  });
  await test('Data of the version with German names is taken over once, the old folder stays unchanged', async () => {
    const { migrate } = createRequire(import.meta.url)('../migrate.js'), { rmSync } = await import('node:fs'), OLD = T + '/ud-old-format', NEW = T + '/ud-migrated'; for (const x of [OLD, NEW]) rmSync(x, { recursive: true, force: true }); mkdirSync(OLD, { recursive: true });
    const now = Date.now(), old = { v: 1, baum: { dir: 'x', r: .3, a: { id: 'w3' }, b: { id: 'w7' } }, reihe: ['w3', 'w7'], aktiv: 'w7', zaehler: 9, layout: 'spalten', S: { groesse: 17, ui: 1.1, zeichen: 'farbe', seite: 'icons', dimmen: false, avatar: 'nib', avatarFarbe: true, avatarBewegt: false, fZweig: false, fAend: true, fModell: true, fKontext: true, seiteBreit: 250, beobBreit: 330 },
      zuletzt: [FOLDER2], profile: [{ name: 'Mine', n: 2, form: { dir: 'y', r: .5, a: { id: 0 }, b: { id: 1 } } }], fenster: { w3: { ordner: FOLDER, projekt: FOLDER, art: 'terminal' }, w7: { ordner: FOLDER2, projekt: FOLDER2, art: 'terminal' } } };
    writeFileSync(OLD + '/zustand.json', JSON.stringify(old)); writeFileSync(OLD + '/limits.json', JSON.stringify({ fuenf: { pct: 61, resets: Math.floor(now / 1000) + 3600, zeit: now - 60000 }, woche: { pct: 22, resets: Math.floor(now / 1000) + 86400, zeit: now - 60000 } })); writeFileSync(OLD + '/fenster.json', JSON.stringify({ x: 60, y: 60, width: 1300, height: 800, max: false }));
    equal(migrate(OLD, NEW), ['state.json', 'limits.json', 'window.json'], 'written'); equal(JSON.parse(readFileSync(OLD + '/zustand.json', 'utf8')), old, 'the old file is unchanged'); equal(migrate(OLD, NEW), [], 'a second time does nothing');
    const m = await launch({ dataDir: NEW, clean: false }); await m.wait(2500); await ready(m, 'w3'); await ready(m, 'w7');
    equal(await m.js('[order, active, counter, layout, tree.r]'), [['w3', 'w7'], 'w7', 9, 'columns', .3], 'arrangement'); equal((await m.js('[panes.w3.folder, panes.w7.folder]')).map(x => x.replace(/\\/g, '/').toLowerCase()), [FOLDER, FOLDER2].map(x => x.toLowerCase()), 'folders');
    equal(await m.js('settings'), { fontSize: 17, ui: 1.1, pixelIcons: 'color', sidebar: 'icons', dimIdle: false, avatar: 'nib', avatarColored: true, avatarMoves: false, showBranch: false, showChanges: true, showModel: true, showContext: true, sidebarWidth: 250, observerWidth: 330, sidebarSort: 'project', limits: 'both', rulesAuto: true, lang: 'en', screenReader: false, agentControl: true }, 'settings (an old state has no language: English)');
    await m.js("loadProfile('Mine'); 0"); await m.wait(300); equal(await m.js('tree.dir'), 'y', 'a saved profile still works'); equal(await m.js('[limits.fiveHour.pct, limits.week.pct]'), [61, 22], 'limits'); equal([m.errors, m.mainErrors], [[], []], 'errors'); await quitApp(m);
  });
  const d = await launch({ dataDir: T + '/ud-position', state: ONE, prepare: dir => writeFileSync(dir + '/window.json', JSON.stringify({ x: -30000, y: -30000, width: 800, height: 600 })) }); await d.wait(1500);
  await test('A window on a screen that no longer exists opens visibly (B10)', async () => { const x = await d.js('screenX'), y = await d.js('screenY'); check(x > -200 && y > -200 && x < 4000, `position ${x},${y}`); });
  await quitApp(d);
  const e = await launch({ dataDir: T + '/ud-counter', state: { ...TWO, counter: 0 } }); await e.wait(2500); await ready(e, 'w1'); await ready(e, 'w2');
  await test('Pane counter: on load at least the highest existing number, a new pane does not overwrite an old one (C4)', async () => {
    equal(await e.js('counter'), 2, 'counter'); const id = await e.js(`openPane(${JSON.stringify(FOLDER)}, 'terminal')`); equal(id, 'w3', 'new number'); equal(await e.js('order'), ['w1', 'w2', 'w3'], 'all three there');
  });
  await quitApp(e);
}

finish();

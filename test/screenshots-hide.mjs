/* Pictures for looking at hidden windows: button, list, top bar, menu, narrow bar, everything hidden, palette. Usage: node test/screenshots-hide.mjs [folder]. Own test folders only. */
import { launch, mkdirSync, T, ready } from './shared.mjs';
import { join } from 'node:path';
const OUT = process.argv[2] || T + '/hide-shots', A = T + '/hide-data/weather-app', B = T + '/hide-data/recipes'; for (const d of [OUT, A, B]) mkdirSync(d, { recursive: true });
const ids = ['w1', 'w2', 'w3', 'w4'], state = { v: 1, tree: null, order: ids, active: 'w1', counter: 4, settings: {}, recent: [A, B], profiles: [], panes: Object.fromEntries(ids.map((id, i) => [id, { folder: i < 2 ? A : B, kind: 'terminal', label: ['Fix the login', '', 'Sort the shopping list by aisle', 'Tests'][i] }])) };
const c = await launch({ dataDir: T + '/ud-hide-shots', state }); await c.wait(2500); for (const id of ids) await ready(c, id);
await c.send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 760, deviceScaleFactor: 1, mobile: false }); await c.wait(400);
const shot = async n => { await c.wait(400); await c.screenshot(join(OUT, n + '.png')); console.log(n); };
await c.mouse('mouseMoved', ...(await c.center('.pane[data-id="w2"] [data-cmd="hide"]')), { button: 'none' }); await c.wait(700); await shot('1-button');
await c.js(`Object.assign(panes.w3, { state: 'working', since: Date.now() - 720000 }); hidePane('w2'); hidePane('w3'); 0`); await shot('2-two-hidden');
await c.click('#topbar [data-cmd="hiddenMenu"]'); await shot('3-menu'); await c.press('Escape');
await c.js(`updateSettings({ sidebarSort: 'importance' }); 0`); await shot('4-by-importance'); await c.js(`updateSettings({ sidebarSort: 'project', sidebar: 'icons' }); 0`); await shot('5-narrow'); await c.js(`updateSettings({ sidebar: 'full', lang: 'de' }); 0`);
await c.js(`openPalette(); 0`); await shot('6-palette'); await c.press('Escape'); await c.js('for (const id of [...order]) hidePane(id); 0'); await shot('7-all-hidden');
console.log('errors', c.errors, c.mainErrors); c.proc.kill(); process.exit(0);

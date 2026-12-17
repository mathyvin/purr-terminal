/* Pictures for looking at the own pictures: entry opened, drawing, three proposals, "Eigene", narrow window.
   Usage: node test/screenshots-pictures.mjs [folder] [answer.json]. The program is a stand-in; the answer file holds a list of pictures ({ name, rows, colors }), by default three invented ones. */
import { launch, mkdirSync, writeFileSync, readFileSync, T, ready, command } from './shared.mjs';
import { rmSync } from 'node:fs'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const OUT = process.argv[2] || T + '/pictures-shots', ROOT = T + '/pictures-shots-data', FAKE = ROOT + '/fake', A = ROOT + '/katzen-wecker', B = ROOT + '/wetter-app'; mkdirSync(OUT, { recursive: true }); rmSync(ROOT, { recursive: true, force: true });
for (const d of [FAKE, A, B]) mkdirSync(d, { recursive: true }); writeFileSync(A + '/README.md', '# Katzen-Wecker\nEin Wecker für Katzenbesitzer.\n');
const FAKE_JS = fileURLToPath(new URL('./fake-ai.cjs', import.meta.url));
const rows = ['..r......r..', '.rrr....rrr.', '.rrrrrrrrrr.', '.rrrrrrrrrr.', '.rwwrrrrwwr.', '.rwkrrrrwkr.', '.rrrrppprrr.', '..rrrrrrrr..', '...rrrrrr...', '..rrrrrrrr..', '.rrrrrrrrrr.', '.rr......rr.'], colors = [{ key: 'r', color: '#e0a060' }, { key: 'w', color: '#f5f0e0' }, { key: 'k', color: '#303030' }, { key: 'p', color: '#d88090' }];
const answer = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : [{ name: 'cat', rows, colors }, { name: 'cat 2', rows, colors: colors.map(c => ({ ...c, color: c.key === 'r' ? '#8fa3b8' : c.color })) }, { name: 'cat 3', rows, colors: colors.map(c => ({ ...c, color: c.key === 'r' ? '#8cbd67' : c.color })) }];
writeFileSync(FAKE + '/mode.json', JSON.stringify({ answer: { pictures: answer.slice(0, 3) } }));
const state = { v: 1, tree: null, order: ['w1', 'w2'], active: 'w1', counter: 2, settings: {}, recent: [A, B], profiles: [], tips: { on: false, provider: 'claude' }, panes: { w1: { folder: A, kind: 'terminal' }, w2: { folder: B, kind: 'terminal' } } };
const c = await launch({ dataDir: ROOT + '/ud', state, env: { TERMINAL_TEST_CLAUDE: FAKE_JS, TERMINAL_TEST_CODEX: 'none', FAKE_AI_DIR: FAKE } }); await c.wait(3000);
for (const id of ['w1', 'w2']) { await ready(c, id); await command(c, id, 'cls', 400); } /* no token on the screen */
await c.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false }); await c.wait(400);
const shot = async n => { await c.wait(400); await c.screenshot(join(OUT, n + '.png')); console.log(n); };
await c.click('.pane[data-id="w1"] .head-icon'); await c.wait(400); await c.click('#iconPicker [data-pick-draw="open"]'); await c.wait(300); await c.click('#drawText'); await c.type('eine schlafende Katze'); await shot('1-open');
writeFileSync(FAKE + '/mode.json', JSON.stringify({ delayMs: 4000, answer: { pictures: answer.slice(0, 3) } })); await c.click('#iconPicker [data-pick-draw="go"]'); await c.wait(500); await shot('2-drawing');
for (let i = 0; i < 80 && (await c.js('pic.status')) !== 'done'; i++) await c.wait(200); await shot('3-proposals');
await c.click('#iconPicker [data-pick-cand="0"]'); await c.wait(500); await c.click('.pane[data-id="w2"] .head-icon'); await c.wait(400); await shot('5-own');
await c.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: false }); await c.wait(500); await shot('4-narrow-resized');
await c.press('Escape'); await c.wait(300); await c.click('.pane[data-id="w1"] .head-icon'); await c.wait(400); await c.click('#iconPicker [data-pick-draw="open"]'); await shot('4-narrow');
console.log('errors', c.errors, c.mainErrors); c.proc.kill(); process.exit(0);

/* Pictures of the viewer. Usage: node test/screenshots-viewer.mjs [folder]. Own test folders only. */
import { launch, mkdirSync, T, ready, command } from './shared.mjs';
import { makeProject } from './viewer-fixture.mjs';
import { join } from 'node:path';
const OUT = process.argv[2] || T + '/viewer-shots', P = T + '/viewer-data/weather-app'; mkdirSync(OUT, { recursive: true }); makeProject(P);
const c = await launch({ dataDir: T + '/ud-viewer-shots', state: { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [P], profiles: [], panes: { w1: { folder: P, kind: 'terminal' } } } }); await c.wait(2500); await ready(c, 'w1');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 820, deviceScaleFactor: 1, mobile: false }); await c.wait(300);
const shot = async n => { await c.wait(500); await c.screenshot(join(OUT, n + '.png')); console.log(n); };
await c.wait(800); await command(c, 'w1', 'echo "Updated README.md, docs/plan.md:3 and img/cat.png, not missing.md"', 1200);
const cell = await c.js(`(() => { const b = TERM.w1.term.buffer.active; for (let y = b.length - 1; y >= 0; y--) { const s = b.getLine(y).translateToString(); const x = s.indexOf('Updated README'); if (x >= 0 && !s.includes('echo')) return [x + 10, y - b.viewportY]; } })()`);
const g = await c.js(`(r => [r.x, r.y, r.width / TERM.w1.term.cols, r.height / TERM.w1.term.rows])(document.querySelector('.pane[data-id="w1"] .xterm-screen').getBoundingClientRect())`);
const at = col => [g[0] + (col + .5) * g[2], g[1] + (cell[1] + .5) * g[3]];
await c.mouse('mouseMoved', ...at(cell[0]), { button: 'none' }); await c.wait(900); await shot('1-hover');
await c.click(at(cell[0])); await shot('2-readme'); await c.js(`document.querySelector('#viewer .inner').scrollTop = 9999; 0`); await shot('3-readme-end');
await c.click('#viewer [data-view-raw="1"]'); await shot('4-source'); await c.press('Escape');
await c.click(at(cell[0] + 30)); await shot('5-picture'); await c.press('Escape');
await c.js(`updateSettings({ lang: 'de' }); openViewer({ path: ${JSON.stringify(P + '/docs/plan.md')} }); 0`); await shot('6-plan-de');
console.log('errors', c.errors, c.mainErrors); c.proc.kill(); process.exit(0);

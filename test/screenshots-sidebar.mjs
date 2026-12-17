/* Pictures for looking at the sidebar: eight windows in two projects (both orders), narrow bar, picture choice, sheet of the sixteen pictures, tight height.
   Usage: node test/screenshots-sidebar.mjs [folder]. Own test folders only, the Codex values are invented. */
import { launch, mkdirSync, writeFileSync, T, ready, command, text } from './shared.mjs';
import { rmSync } from 'node:fs'; import { join } from 'node:path';
const OUT = process.argv[2] || T + '/sidebar-shots', ROOT = T + '/sidebar-shots-data'; mkdirSync(OUT, { recursive: true }); rmSync(ROOT, { recursive: true, force: true });
const A = ROOT + '/japan-pfad', B = ROOT + '/wetter-app', HOME = ROOT + '/home'; for (const d of [A, B, HOME + '/.codex/sessions/2026/12/17']) mkdirSync(d, { recursive: true });
const now = Math.floor(Date.now() / 1000), ts = s => new Date(s * 1000).toISOString();
writeFileSync(HOME + '/.codex/sessions/2026/12/17/a.jsonl', JSON.stringify({ timestamp: ts(now - 300), payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: 26, window_minutes: 300, resets_at: now + 5000 }, secondary: { used_percent: 9, window_minutes: 10080, resets_at: now + 4 * 86400 } } } }) + '\n');
const ids = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'], state = { v: 1, tree: null, order: ids, active: 'w1', counter: 8, settings: {}, recent: [A, B], profiles: [], panes: Object.fromEntries(ids.map((id, i) => [id, { folder: i < 5 ? A : B, kind: 'terminal' }])) };
const c = await launch({ dataDir: ROOT + '/ud', state, env: { TERMINAL_TEST_SKILLS_HOME: HOME } }); await c.wait(3000);
const U = {}, K = {};
for (const id of ids) { await ready(c, id); await command(c, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(c, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; K[id] = m[2]; await command(c, id, 'cls', 200); }
const post = (id, e, b = {}) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': K[id], 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 's1', ...b }) });
const topics = ['Suche umbauen', 'Login reparieren', 'Rechnungen sortieren', 'Tests schreiben', 'Dokumentation aufräumen', 'Wetterdaten laden', 'Sensor kalibrieren', 'Kamera testen'];
for (const [i, id] of ids.entries()) { await post(id, 'UserPromptSubmit', { prompt: topics[i] }); await post(id, 'StatusLine', { model: 'Haiku 4.5', context: { pct: 20 + i * 5, tokens: 40000, size: 200000 }, sessionName: topics[i], fiveHour: { pct: 61, resets: now + 5000 }, week: { pct: 20, resets: now + 3 * 86400 } }); }
await post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'x' } }); await post('w4', 'Stop'); await post('w7', 'StopFailure', { error: 'other' }); await post('w5', 'Interrupt');
await c.js('refreshCodex(true)'); await c.wait(800);
await c.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1080, deviceScaleFactor: 1, mobile: false }); await c.wait(500);
const shot = async n => { await c.wait(400); await c.screenshot(join(OUT, n + '.png')); console.log(n); };
await shot('1-by-project'); await c.js(`updateSettings({sidebarSort:'importance'})`); await shot('2-by-importance'); await c.js(`updateSettings({sidebarSort:'project'})`);
await c.click('#sidebar .proj-head'); await shot('3-collapsed-call'); await c.click('#sidebar .proj-head');
await c.js(`updateSettings({sidebar:'icons'})`); await shot('4-narrow'); await c.js(`updateSettings({sidebar:'full'})`);
await c.click('.pane[data-id="w1"] .head-icon'); await shot('5-picker'); await c.press('Escape');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 560, deviceScaleFactor: 1, mobile: false }); await shot('6-tight');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1080, deviceScaleFactor: 1, mobile: false });
/* sheet of all pictures, enlarged */
await c.js(`(() => { const d = document.createElement('div'); d.id = 'sheetTmp'; d.style.cssText = 'position:fixed;inset:0;background:#101010;z-index:99;display:grid;grid-template-columns:repeat(4,1fr);gap:24px;padding:48px;align-content:center'; for (const n of pickableIcons()) { const w = document.createElement('div'); w.style.cssText = 'display:grid;justify-items:center;gap:8px;color:#ddd'; const k = document.createElement('canvas'); k.width = k.height = 12; k.style.cssText = 'width:192px;height:192px;image-rendering:pixelated'; drawIcon(k, n, 'working', 'color'); w.append(k, document.createTextNode(n)); d.append(w); } document.body.append(d); })()`); await shot('7-sheet-color');
await c.js(`document.querySelector('#sheetTmp').remove()`);
console.log('errors', c.errors, c.mainErrors); await c.js('0'); c.proc.kill();
process.exit(0);

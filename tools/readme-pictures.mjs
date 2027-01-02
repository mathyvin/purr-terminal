/* Makes the pictures and the short film of the README from the real app: node tools/readme-pictures.mjs
   Everything shown is invented demo data in three made-up projects (real Git folders in the temp folder, so branch and changes are real).
   No real Claude or Codex is started: the windows are plain shells that print a prepared text. The film needs ffmpeg on the PATH. */
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
import { launch } from '../test/driver.mjs'; import { ready, fillScreen } from '../test/shared.mjs';

const OUT = fileURLToPath(new URL('../docs/images/', import.meta.url)), ROOT = join(tmpdir(), 'purr-demo'), FRAMES = join(ROOT, 'frames');
rmSync(ROOT, { recursive: true, force: true }); for (const d of [OUT, FRAMES]) mkdirSync(d, { recursive: true });
const P = { weather: join(ROOT, 'weather-station'), invoice: join(ROOT, 'invoice-app'), notes: join(ROOT, 'notes') };

/* ---------- three small projects with a real history and real open changes ---------- */
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=demo', '-c', 'user.email=demo@example.org', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...args], { cwd: dir, stdio: 'ignore' });
function project(dir, files, changed) {
  mkdirSync(dir, { recursive: true }); for (const [f, t] of Object.entries(files)) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), t); }
  git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'Start'); for (const [f, t] of Object.entries(changed)) { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), t); }
}
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n') + '\n';
project(P.weather, { 'CLAUDE.md': '# Weather station\nRun `npm test` before you call something done.\n', 'AGENTS.md': '# Weather station\nRun `npm test` before you call something done.\n',
  'src/dashboard/chart.ts': lines(40, i => `export const point${i} = (t: number) => t * ${i};`), 'src/sensors/parser.ts': lines(30, i => `// line ${i}`) },
  { 'src/dashboard/chart.ts': lines(40, i => i % 7 === 3 ? `export const hour${i} = (t: number) => Math.round(t * ${i});` : `export const point${i} = (t: number) => t * ${i};`) + lines(18, i => `export const forecast${i} = hourly(${i});`),
    'src/dashboard/hourly.ts': lines(34, i => `export function hourly${i}() { return load(${i}); }`), 'src/sensors/parser.ts': lines(30, i => i === 12 ? 'const value = Number.parseFloat(raw.trim());' : `// line ${i}`) });
project(P.invoice, { 'AGENTS.md': '# Invoice app\nAmounts are integers in cents.\n', 'src/export.ts': lines(20, i => `// ${i}`) }, { 'src/export.ts': lines(20, i => `// ${i}`) + lines(12, i => `export const pdf${i} = page(${i});`) });
project(P.notes, { 'README.md': '# Notes\n', 'ideas.md': 'One idea\n' }, {});

/* ---------- what the windows show: prepared text with colors, printed by the shell itself ---------- */
const E = '\x1b[', dim = t => `${E}2m${t}${E}0m`, b = t => `${E}1m${t}${E}0m`, green = t => `${E}32m${t}${E}0m`, red = t => `${E}31m${t}${E}0m`, cyan = t => `${E}36m${t}${E}0m`;
const TEXT = {
  w1: [`${dim('>')} Add an hourly forecast`, '', `● ${b('Read')}(src/dashboard/chart.ts)`, dim('  └ Read 142 lines'), '', `● ${b('Update')}(src/dashboard/chart.ts)`, dim('  └ Added 24 lines, removed 6'), green('    + forecast = hourly(station)'), red('    - forecast = daily(station)'), '', `● ${b('Write')}(src/dashboard/hourly.ts)`, dim('  └ Wrote 34 lines')],
  w2: [`${dim('>')} Fix the sensor parser, it drops`, `  values with a space in front`, '', `● ${b('Update')}(src/sensors/parser.ts)`, dim('  └ Added 1 line, removed 1'), '', `● ${b('Bash')}(npm test -- sensors)`, '', ` ${b('Do you want to proceed?')}`, ` ${cyan('❯ 1. Yes')}`, `   2. Yes, and don't ask again`, `   3. No`],
  w3: [`${dim('›')} Export open invoices as PDF`, '', `• Added ${b('src/export.ts')}`, dim('  One PDF per customer, in cents'), `• Ran ${b('npm test')}: 42 passed`, '', dim('  Worked for 6m 12s'), '', `${dim('›')} `],
  w4: [`${green('notes')} ${cyan('main')} ${dim('$')} git log --oneline -3`, 'a41c9e2 Ideas for the next release', '7d02b11 Meeting notes', '1f3a6c0 Start', `${green('notes')} ${cyan('main')} ${dim('$')} `]
};

const ids = ['w1', 'w2', 'w3', 'w4'], folder = { w1: P.weather, w2: P.weather, w3: P.invoice, w4: P.notes };
const state = { v: 1, tree: { dir: 'x', r: .5, a: { dir: 'y', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'y', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } }, order: ids, active: 'w1', counter: 4, layout: null,
  settings: { lang: 'en', avatar: 'sumi', avatarMoves: true }, recent: Object.values(P), profiles: [], setup: { done: true }, panes: Object.fromEntries(ids.map(id => [id, { folder: folder[id], kind: 'terminal' }])) };
const a = await launch({ dataDir: join(ROOT, 'ud'), state, env: { TERMINAL_TEST_CLAUDE: 'none', TERMINAL_TEST_CODEX: 'none' } }); await a.wait(2500); for (const id of ids) await ready(a, id);
/* Only the size is set. The sharpness stays the one of the real screen: xterm draws for that one and does not follow an invented value. */
const size = (width, height) => a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false });
await size(1600, 960); await a.wait(900); console.log('screen sharpness', await a.js('devicePixelRatio'));
/* The shells go quiet and the terminals become pure displays: what a window shows is written into it directly, and a change of size no longer asks the shell to paint again */
for (const id of ids) await a.js(`bridge.write(${JSON.stringify(id)}, 'cls; Start-Sleep 86400\\r', false); 0`);
await a.wait(2000); await a.js(`for (const id of order) TERM[id].started = false; 0`);
const paint = (texts = TEXT) => a.js(`(() => { const t = ${JSON.stringify(texts)}; for (const id of Object.keys(t)) { TERM[id].term.reset(); TERM[id].term.write(t[id].join('\\r\\n')); } })()`);

/* The folder shown in the pictures must not exist: the app lists the neighbours of a project ("Found nearby"), and those would be the real projects of whoever makes the pictures */
const SHOWN = ['C:\\\\code', 'C:\\\\projects', 'Q:\\\\code'].find(d => !existsSync(d.replace(/\\\\/g, '\\')));
if (!SHOWN) throw new Error('no free folder name for the pictures');
/* ---------- the invented state of the windows, set again before every picture ---------- */
const DEMO = (extra = '') => `(() => {
  { ${fillScreen(join(ROOT, 'other')).replace(/^\(\(\) => \{/, '').replace(/return 0;\s*\}\)\(\)\s*;?\s*$/, '')} }
  const now = Date.now(), sec = now / 1000; settings.sidebar = 'full';
  Object.assign(panes.w1, { kind: 'claude', state: 'working', since: now - 4 * 60000, model: 'Sonnet 5.5', context: { pct: 42, size: 200000, tokens: 84000 }, branch: 'main', changes: { fileCount: 3, plus: 59, minus: 7 }, mode: null, agents: 2, guard: false, topic: 'Add the hourly forecast', label: '', alive: true, offer: null });
  Object.assign(panes.w2, { kind: 'claude', state: 'waiting', since: now - 3 * 60000, model: 'Sonnet 5.5', context: { pct: 67, size: 200000, tokens: 134000 }, branch: 'main', changes: { fileCount: 3, plus: 59, minus: 7 }, mode: null, agents: 0, guard: false, topic: 'Fix the sensor parser', label: '', alive: true, offer: null });
  Object.assign(panes.w3, { kind: 'codex', state: 'done', since: now - 60000, model: 'gpt-6.3', context: null, branch: 'main', changes: null, mode: null, agents: 0, guard: false, topic: 'Export invoices as PDF', label: '', alive: true, offer: null });
  Object.assign(panes.w4, { kind: 'terminal', state: 'ready', since: now, model: '', context: null, mode: null, agents: 0, guard: false, topic: '', label: '', alive: true, offer: null });
  limits = { fiveHour: { pct: 38, resets: sec + 9000, at: now - 60000, minutes: 300 }, week: { pct: 61, resets: sec + 3 * 86400, at: now - 3600000, minutes: 10080 } };
  /* shown paths are made up, so that no real folder of the computer is in a picture (the windows themselves stay where they are) */
  const shown = { w1: '${SHOWN}\\\\weather-station', w2: '${SHOWN}\\\\weather-station', w3: '${SHOWN}\\\\invoice-app', w4: '${SHOWN}\\\\notes' };
  for (const id of order) { projectIcons.auto ||= {}; const icon = panes[id].icon; panes[id].folder = panes[id].project = shown[id]; panes[id].icon = icon; }
  recent = [shown.w1, shown.w3, shown.w4]; profiles = [];
  rulesData = { auto: true, hints: [] }; tipsPrefs = { on: true, provider: 'claude' };
  tipsData = { enabled: true, provider: 'claude', busy: false, usage: { claude: 2 }, pausedUntil: 0, tips: [
    { id: 't0', paneId: 'w1', kind: 'workers', art: 'workers', title: '', sentence: '', params: { n: 2 }, text: 'Split this task.', workers: { parts: [{ name: 'Forecast data', does: 'Loads the hourly values and tests them.', area: 'src/forecast' }, { name: 'Chart', does: 'Draws 24 points instead of 7.', area: 'src/dashboard' }], reviewer: 'Runs npm test and compares both parts.' }, read: false, stale: false, at: now + 1 },
    { id: 't1', paneId: 'w1', kind: 'prompt', art: 'prompt', title: 'Say when it is done', sentence: 'The task names no check, so Claude has to guess when to stop.', text: 'Add an hourly forecast to the dashboard chart in src/dashboard/chart.ts.\\nDone when npm test passes and the chart shows 24 points for [which station].', read: false, stale: false, at: now },
    { id: 't2', paneId: 'w2', kind: 'skill', art: 'skill', skill: { id: 'sensor-check' }, params: {}, sentence: 'You have a skill for exactly this kind of parser bug.', read: false, stale: false, at: now - 1, text: '/sensor-check' } ] };
  diagPrefs = { checked: ['context', 'usage', 'instructions', 'skills'] }; diagOpen.clear(); diagOpen.add('context:0');
  diagData = { runId: 1, running: false, paneId: 'w1', project: 'weather-station', provider: 'claude', order: ['context', 'usage', 'instructions', 'skills'], items: {
    context: { state: 'done', result: { status: 'notes', at: now, facts: [{ code: 'context', params: { pct: 88 } }, { code: 'age', params: { minutes: 130 } }], notes: [{ code: 'ctx.full', params: { pct: 88 }, copy: '/compact focus on [the goal, what is open, the important files and the next step]' }] } },
    usage: { state: 'done', result: { status: 'ok', at: now, facts: [{ code: 'total', params: { days: 7, n: 1200 } }], notes: [] } },
    instructions: { state: 'done', result: { status: 'notes', at: now, facts: [{ code: 'file', params: { file: 'CLAUDE.md', lines: 248 } }], notes: [{ code: 'inst.long', params: { file: 'CLAUDE.md', n: 248 }, copy: 'Go through CLAUDE.md and propose how to bring it under 200 lines. Show the proposal first and change nothing yet.' }] } },
    skills: { state: 'done', result: { status: 'ok', at: now, facts: [{ code: 'skills', params: { project: 2, user: 5, plugin: 0 } }], notes: [] } } } };
  ${extra}
  renderAll(); })()`;
const closeAll = () => a.js(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.querySelectorAll('[popover]:popover-open').forEach(p => p.hidePopover()); 0`);
const shot = async (name, clip = null) => { await a.mouse('mouseMoved', 720, 4, { button: 'none' }); await a.wait(500); await paint(); await a.wait(300); const r = await a.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log(name); };
const box = (sel, pad = 14) => a.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: Math.max(0, r.x - ${pad}), y: Math.max(0, r.y - ${pad}), width: Math.min(innerWidth, r.width + ${2 * pad}), height: Math.min(innerHeight, r.height + ${2 * pad}) }; })()`);

await a.js(DEMO(`observerOpen = false; tipsOpen.clear();`)); await shot('main');
await a.js(DEMO(`observerOpen = true; observerView = 'tips'; tipsOpen.add('t1');`)); await shot('observer');
await a.js(DEMO(`observerOpen = true; observerView = 'diagnosis';`)); await a.wait(600); await shot('diagnosis', await box('#observer', 0));
await a.js(DEMO(`observerOpen = false;`)); await a.js(`openNewDialog('w1', 'x'); 0`); await a.wait(500); await a.js(`document.querySelector('#newDialog [data-approval="auto"]').click(); 0`); await shot('new-terminal', await box('#newDialog'));
await closeAll(); await a.js(DEMO(`panes.w4.kind = 'claude'; panes.w4.offer = { at: Date.now() - 42 * 60000 }; panes.w4.label = 'Release notes';`)); await a.wait(300); await shot('continue', await box('.pane[data-id="w4"]', 6));
await a.js(DEMO()); await a.js(`(async () => { setupDone = false; await openSetup(); setupStep = 1; setupConn = { claude: 'ready', codex: 'out', home: '', hooks: 10 }; setupChecking = false; setupRender(); })()`); await a.wait(600); await shot('setup', await box('#setupDialog')); await a.js(`setupFinish(); 0`);
await closeAll(); await a.js(DEMO()); await a.js(`openSheet('w1'); 0`); await a.wait(1800); await a.js(`document.querySelector('#sheet details').open = true; 0`); await a.wait(1200); await shot('changes');
await closeAll(); await a.js(`document.querySelector('#sheet')?.close?.(); 0`);

/* ---------- every figure, drawn by the app itself ---------- */
await a.js(DEMO(`observerOpen = false;`)); await a.js(`(() => {
  const d = document.createElement('div'); d.id = 'cast'; d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--app);display:grid;place-items:center;';
  d.innerHTML = '<div id="castGrid" style="display:grid;grid-template-columns:repeat(5,11rem);gap:2.25rem 1rem;padding:2.5rem 2rem;">' + AVATARS.list.map(v => '<div style="display:grid;justify-items:center;gap:.5rem;text-align:center"><canvas data-cast="' + v.id + '"></canvas><b style="font-weight:500;font-size:var(--fs-title);color:var(--text-1)">' + v.name + '</b><span style="font-size:var(--fs-small);color:var(--text-2)">' + tx('avatar.' + v.id + '.kind') + '</span></div>').join('') + '</div>';
  document.body.append(d); for (const c of d.querySelectorAll('canvas')) { const p = AVATARS.bestFit(96); c.style.width = c.style.height = p.px + 'px'; AVATARS.draw(c, c.dataset.cast, 'idle', 1000, p.n, false); }
})()`); await shot('avatars', await box('#castGrid', 0));
await a.js(`(() => { const g = document.querySelector('#castGrid'); g.style.gridTemplateColumns = 'repeat(8, 8rem)'; g.innerHTML = AVATARS.states.filter(s => s !== 'hover').map(s => '<div style="display:grid;justify-items:center;gap:.5rem"><canvas data-state="' + s + '"></canvas><span style="font-size:var(--fs-small);color:var(--text-2)">' + s + '</span></div>').join('');
  for (const c of g.querySelectorAll('canvas')) { const p = AVATARS.bestFit(72); c.style.width = c.style.height = p.px + 'px'; AVATARS.draw(c, 'sumi', c.dataset.state, 1000, p.n, true); } })()`); await shot('sumi-states', await box('#castGrid', 0));
await a.js(`document.querySelector('#cast').remove(); 0`);

/* ---------- the short film: calm work, one window calls, the answer, calm again ---------- */
await size(1280, 760); await a.wait(1200); await a.mouse('mouseMoved', 120, 520, { button: 'none' }); console.log('terminal', await a.js('[TERM.w1.term.cols, TERM.w1.term.rows]'));
const frames = []; let n = 0;
const film = async (ms, each = null) => { const end = Date.now() + ms; while (Date.now() < end) { if (each) await each(); const r = await a.send('Page.captureScreenshot', { format: 'png' }); const f = join(FRAMES, String(n++).padStart(4, '0') + '.png'); writeFileSync(f, Buffer.from(r.result.data, 'base64')); frames.push([f, Date.now()]); } };
const type = (id, t) => a.js(`TERM.${id}.term.write(${JSON.stringify(t)}); 0`);
const set = js => a.js(`(() => { ${js}; renderAll(); })()`);
await a.js(DEMO(`observerOpen = false; tipsData.tips = []; panes.w2.state = 'working'; panes.w3.state = 'working'; panes.w3.since = Date.now() - 6 * 60000; active = 'w1';`));
await paint({ w1: TEXT.w1.slice(0, 4), w2: TEXT.w2.slice(0, 3), w3: TEXT.w3.slice(0, 1), w4: TEXT.w4 });
const w1rest = TEXT.w1.slice(4), w2rest = TEXT.w2.slice(3, 7); let k = 0;
await film(2600, async () => { k++; if (k % 3 === 0 && w1rest.length) await type('w1', '\r\n' + w1rest.shift()); if (k % 4 === 0 && w2rest.length) await type('w2', '\r\n' + w2rest.shift()); });
await type('w2', '\r\n' + [...w2rest, ...TEXT.w2.slice(7)].join('\r\n')); await set(`panes.w2.state = 'waiting'; panes.w2.since = Date.now()`); await film(2400);
await set(`observerOpen = true; observerView = 'tips'`); await film(2200);
await set(`active = 'w2'`); await a.js(`renderActive(); 0`); await film(700);
await a.js(`TERM.w2.term.reset(); 0`); await type('w2', [...TEXT.w2.slice(3, 7), dim('  └ 18 passed'), '', '● All sensor tests pass.'].join('\r\n')); await set(`panes.w2.state = 'working'; panes.w2.since = Date.now(); successUntil = 0`); await film(1300);
await set(`panes.w2.state = 'done'; panes.w2.since = Date.now(); panes.w3.state = 'done'; panes.w3.since = Date.now()`); await type('w3', '\r\n' + TEXT.w3.slice(1).join('\r\n')); await film(1500);
await set(`observerOpen = false`); await film(1400);
const list = frames.map(([f, t], i) => `file '${f.replace(/\\/g, '/')}'\nduration ${(((frames[i + 1]?.[1] ?? t + 120) - t) / 1000).toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1)[0].replace(/\\/g, '/')}'\n`;
writeFileSync(join(FRAMES, 'list.txt'), list);
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(FRAMES, 'list.txt'), '-vf', 'fps=10,scale=1280:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', '-loop', '0', join(OUT, 'demo.gif')], { encoding: 'utf8' });
console.log('film', frames.length, 'frames', r.status === 0 ? 'ok' : r.stderr || r.error?.message);
console.log('errors', a.errors, a.mainErrors); a.proc.kill(); process.exit(0);

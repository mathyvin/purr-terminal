/* Screenshots for footers, limits and the state limit: four panes with Claude data (values reported by hand), limits at 100 %, then one pane in the state limit. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test', B = T + '/images'; mkdirSync(B, { recursive: true });
const names = ['japan-lernen', 'wetter-station', 'rechnungen', 'terminal-app'], folders = names.map(n => { mkdirSync(`${T}/bst/${n}`, { recursive: true }); return `${T}/bst/${n}`; });
execFileSync('git', ['-C', folders[0], 'init', '-q']); writeFileSync(folders[0] + '/neu.txt', 'a\nb\nc\n'); writeFileSync(folders[3] + '/x.txt', 'x\n');
const tree = { dir: 'x', r: .5, a: { dir: 'y', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'y', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } };
const makeState = { v: 1, tree, order: ['w1', 'w2', 'w3', 'w4'], active: 'w1', counter: 4, settings: {}, recent: [], profiles: [], panes: Object.fromEntries([1, 2, 3, 4].map(i => ['w' + i, { folder: folders[i - 1], kind: 'terminal' }])) };
const a = await launch({ dataDir: T + '/ud-bst', state: makeState }); await a.wait(3500);
const text = id => a.js(`(()=>{const t=TERM.${id}.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(!t.getLine(i+1)?.isWrapped)}return s})()`);
const U = {}, TK = {};
for (const id of ['w1', 'w2', 'w3', 'w4']) { for (let k = 0; k < 60 && !/PS .*>/.test(await text(id)); k++) await a.wait(250); await a.click(`.pane[data-id="${id}"] .term`); await a.type('"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); await a.press('Enter'); await a.wait(800); const m = (await text(id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; TK[id] = m[2]; }
const post = (id, e, body) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': TK[id] }, body: JSON.stringify(body) });
const nowSec = Math.floor(Date.now() / 1000), l = { fiveHour: { pct: 100, resets: nowSec + 5400 }, week: { pct: 54, resets: nowSec + 3 * 86400 } };
const values = [['Haiku 5.5', 22], ['Opus 5.5', 71], ['Sonnet 5.5', 86], ['Haiku 5.5', 9]];
for (const [i, id] of ['w1', 'w2', 'w3', 'w4'].entries()) { await post(id, 'StatusLine', { model: values[i][0], context: { pct: values[i][1], tokens: values[i][1] * 2000, size: 200000 }, ...(i === 0 ? l : {}) }); await post(id, 'UserPromptSubmit', {}); }
await post('w3', 'Stop', {}); await post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'ls' } });
await a.click('.pane[data-id="w1"] .term'); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.wait(2500); await a.screenshot(B + '/5-four-panes-footers-limits.png');
await post('w4', 'StopFailure', { error: 'rate_limit' }); await a.click('#topbar [data-cmd="observer"]'); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.wait(1500); await a.screenshot(B + '/6-state-limit.png');
console.log('screenshots in', B, a.errors, a.mainErrors); a.proc.kill();

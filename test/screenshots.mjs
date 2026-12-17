/* Screenshots for visual inspection: empty state, two panes, four panes with one call. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync } from 'node:fs';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test', B = T + '/images'; mkdirSync(B, { recursive: true });
const folders = ['project-a', 'project-b', 'project-c', 'project-d'].map(n => { mkdirSync(`${T}/${n}`, { recursive: true }); return `${T}/${n}`; });
const makeState = n => ({ v: 1, tree: n === 2 ? { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } } : { dir: 'x', r: .5, a: { dir: 'y', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'y', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } }, order: [1, 2, 3, 4].slice(0, n).map(i => 'w' + i), active: 'w1', counter: n, settings: {}, recent: [], profiles: [], panes: Object.fromEntries([1, 2, 3, 4].slice(0, n).map(i => ['w' + i, { folder: folders[i - 1], kind: 'terminal' }])) });
const text = (a, id) => a.js(`(()=>{const t=TERM.${id}.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(!t.getLine(i+1)?.isWrapped)}return s})()`);
async function shoot(n, file, after) {
  const a = await launch({ dataDir: `${T}/ud-shot${n}`, state: makeState(n) }); await a.wait(3500);
  for (const id of ['w1', 'w2', 'w3', 'w4'].slice(0, n)) { await a.click(`.pane[data-id="${id}"] .term`); await a.type('Get-ChildItem C:\\Windows | Select-Object -First 6 | Format-Table Mode,Name', 8); await a.press('Enter'); await a.wait(500); }
  await a.wait(800); await after?.(a); await a.wait(500); await a.screenshot(`${B}/${file}`); console.log(file, a.errors, a.mainErrors); a.proc.kill();
}
{ const a = await launch({ dataDir: T + '/ud-shot0' }); await a.wait(2000); await a.screenshot(B + '/1-empty-state.png'); a.proc.kill(); }
await shoot(2, '2-two-panes.png');
await shoot(4, '3-four-panes-one-call.png', async a => {
  const tok = {}; let base;
  for (const id of ['w1', 'w2', 'w3', 'w4']) {
    await a.click(`.pane[data-id="${id}"] .term`); await a.type('"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); await a.press('Enter'); await a.wait(700);
    const m = (await text(a, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); tok[id] = m[2]; if (id === 'w1') base = m[1];
  }
  await a.click('.pane[data-id="w1"] .term');
  const post = (id, e) => fetch(base.replace('/w1/', `/${id}/`) + e, { method: 'POST', headers: { 'X-Terminal-Token': tok[id] }, body: '{}' });
  await post('w1', 'UserPromptSubmit'); await post('w3', 'Stop'); await post('w2', 'PermissionRequest'); await post('w4', 'SubagentStart'); await a.wait(500); await a.click('#topbar [data-cmd="observer"]'); await a.mouse('mouseMoved', 700, 1100, { button: 'none' }); await a.wait(800);
});

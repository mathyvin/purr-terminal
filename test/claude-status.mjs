/* A real, short Claude Code session (haiku) in an empty test folder, started by hand (shell function claude).
   Proves: model, context ring and limits of the app match the user's own status line that Claude shows at the same moment. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, writeFileSync } from 'node:fs';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test', DIR = T + '/claude-status-empty', B = T + '/images'; mkdirSync(DIR, { recursive: true }); mkdirSync(B, { recursive: true });
const a = await launch({ dataDir: T + '/ud-claude-status', state: { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [], profiles: [], panes: { w1: { folder: DIR, kind: 'terminal' } } } });
const text = () => a.js(`(()=>{const t=TERM.w1.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(true)}return s})()`);
const t0 = Date.now(), report = {}, log = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...x);
try {
  for (let k = 0; k < 40 && !/PS .*>/.test(await text()); k++) await a.wait(250);
  await a.js('TERM.w1.term.focus()'); await a.type('claude --model haiku', 8); await a.press('Enter');
  for (let k = 0; k < 60; k++) { const t = await text(); if (/Yes, I trust this folder/.test(t) && !report.trustQuestion) { report.trustQuestion = true; await a.press('ArrowDown'); await a.press('Enter'); await a.wait(2500); } if (/❯/.test(t) && /Haiku|haiku/.test(t)) break; await a.wait(500); }
  log('Claude is running'); await a.type('Antworte nur mit dem Wort ok.', 6); await a.press('Enter');
  let ok = false; for (let k = 0; k < 120 && !ok; k++) { await a.wait(500); ok = await a.js('panes.w1.state === "done" && !!panes.w1.context'); } report.done = ok; await a.wait(2500);
  report.app = await a.js(`({ model: panes.w1.model, context: panes.w1.context, limits: JSON.parse(JSON.stringify(limits)), state: panes.w1.state, footHidden: document.querySelector('.foot').hidden, ring: document.querySelector('.context')?.innerText, tip: document.querySelector('.context')?.dataset.tip, tip2: document.querySelector('.context')?.dataset.tip2, sidebar: document.querySelector('#sidebar .usage')?.innerText })`);
  const z = (await text()).split('\n').map(x => x.trimEnd()).filter(Boolean); report.lowest = z.slice(-6); await a.screenshot(B + '/4-real-claude-session.png');
  await a.click('.pane[data-id="w1"] .term'); await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w1"] .context')), { button: 'none' }); await a.wait(900); await a.screenshot(B + '/4b-real-claude-session-hover.png');
  report.tip = await a.js('document.querySelector("#tip").innerText');
} catch (e) { report.errors = String(e.message).slice(0, 300); }
report.scriptErrors = a.errors; report.mainErrors = a.mainErrors;
writeFileSync(T + '/claude-status.json', JSON.stringify(report, null, 1)); console.log(JSON.stringify(report, null, 1));
await a.js('TERM.w1.term.focus()'); await a.type('/exit', 5); await a.press('Enter'); await a.wait(1500); await a.type('exit', 5); await a.press('Enter'); await a.wait(500);
a.proc.kill();

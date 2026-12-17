/* A real, short Claude Code session (haiku) in an empty test folder, started by hand (shell function claude).
   Proves: the reports arrive (working, waiting, done), two approvals in a row cannot be confirmed
   by hammering Enter, and after approving it is "working" again at once. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test', DIR = T + '/claude-empty';
mkdirSync(DIR, { recursive: true }); for (const f of ['hallo.txt', 'hallo2.txt']) rmSync(DIR + '/' + f, { force: true });
const a = await launch({ dataDir: T + '/ud-claude', state: { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [], profiles: [], panes: { w1: { folder: DIR, kind: 'terminal' } } } });
const text = () => a.js(`(()=>{const t=TERM.w1.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(true)}return s})()`);
const state = () => a.js('panes.w1.state'), t0 = Date.now(), history = [], report = {}; let lastState = '';
const log = (...x) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...x);
async function waitUntil(expected, ms, whileWaiting) { const s0 = Date.now(); while (Date.now() - s0 < ms) { const s = await state(); if (s !== lastState) { lastState = s; history.push([s, Date.now() - t0]); log('state', s); } if (s === expected) return true; if (whileWaiting) await whileWaiting(); else await a.wait(120); } return false; }
const press = async (k, code) => { await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code, windowsVirtualKeyCode: k === 'Enter' ? 13 : 0, text: k === 'Enter' ? '\r' : k }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code, windowsVirtualKeyCode: k === 'Enter' ? 13 : 0 }); };
try {
  for (let k = 0; k < 40 && !/PS .*>/.test(await text()); k++) await a.wait(250);
  await a.js('TERM.w1.term.focus()'); await a.type('claude --model haiku --permission-mode default', 8); await a.press('Enter');
  for (let k = 0; k < 60; k++) { const t = await text(); if (/Haiku/.test(t) && /❯/.test(t)) break; await a.wait(500); }
  log('Claude is running'); await a.screenshot(T + '/claude-1-start.png');
  await a.type('Lege zuerst die Datei hallo.txt mit dem Inhalt hallo an und danach die Datei hallo2.txt mit dem Inhalt hallo2. Nutze dafür das Write-Werkzeug, jeweils einzeln.', 6); await a.press('Enter');
  report.working = await waitUntil('working', 20000); report.waiting1 = await waitUntil('waiting', 90000);
  const dialog1 = (await text()).split('\n').filter(x => /Do you want|Yes|No|1\.|2\.|3\./.test(x)).map(x => x.trim()).slice(-6); report.dialog1 = dialog1; await a.screenshot(T + '/claude-2-dialog1.png');
  await a.wait(2000); report.guardOver = await a.js('panes.w1.guard');
  /* first approval with Enter, from here on the user keeps hammering Enter */
  const tEnter = Date.now(); await press('Enter', 'Enter'); let immediate = null; for (let i = 0; i < 60 && immediate === null; i++) { if ((await state()) === 'working') immediate = Date.now() - tEnter; else await a.wait(25); } report.workingAfterApprovalMs = immediate; log('working after approval in ms', immediate);
  let secondThere = false; const hammer = async () => { await press('Enter', 'Enter'); await a.wait(120); }; report.waiting2 = await waitUntil('waiting', 60000, hammer);
  const afterWaiting2 = Date.now(); for (let i = 0; i < 12; i++) await hammer(); /* another 1.5 s of hammering Enter, now in front of the second dialog */
  const s2 = await text(); report.secondDialogStillThere = /Do you want/.test(s2.split('\n').slice(-25).join('\n')); report.stateAfterHammering = await state(); report.hello2ByHammering = existsSync(DIR + '/hallo2.txt'); report.hint = await a.js(`document.querySelector('.pane .hint').hidden ? '' : document.querySelector('.pane .hint').innerText`);
  await a.screenshot(T + '/claude-3-dialog2.png');
  await a.wait(1800); await press('Enter', 'Enter'); report.done = await waitUntil('done', 90000); log('done', report.done); report.hello2AfterDeliberateEnter = existsSync(DIR + '/hallo2.txt'); await a.screenshot(T + '/claude-4-done.png');
} catch (e) { report.errors = String(e.message).slice(0, 300); }
report.history = history; report.scriptErrors = a.errors; report.mainErrors = a.mainErrors;
writeFileSync(T + '/claude-live.json', JSON.stringify(report, null, 1)); console.log(JSON.stringify(report, null, 1));
await a.js('TERM.w1.term.focus()'); await a.press('c', 'C'); await a.wait(500); await a.type('exit', 5); await a.press('Enter'); await a.wait(500);
a.proc.kill();

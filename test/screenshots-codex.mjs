/* Screenshots for Codex windows: unknown state with hint, waiting, the new-window dialog. Start: node test/screenshots-codex.mjs [folder]
   Uses a stand-in for codex (the one of the tests), never the real program, so ~/.codex is not touched. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, writeFileSync } from 'node:fs';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/purr-test', B = process.argv[2] || T + '/images'; mkdirSync(B, { recursive: true });
const folders = ['wetter-station', 'rechnungen'].map(n => { mkdirSync(`${T}/cdx/${n}`, { recursive: true }); return `${T}/cdx/${n}`; });
const state = { v: 1, tree: { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, order: ['w1', 'w2'], active: 'w1', counter: 2, settings: {}, recent: folders, profiles: [], panes: { w1: { folder: folders[0], kind: 'codex' }, w2: { folder: folders[1], kind: 'terminal' } } };
const FAKE = T + '/cdx/fake'; mkdirSync(FAKE, { recursive: true }); writeFileSync(FAKE + '/codex.cmd', `@"${process.execPath}" "${new URL('./fake-codex.cjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')}" %*\r\n`);
const a = await launch({ dataDir: T + '/ud-cdx-shot', state, env: { PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CODEX_OUT: FAKE + '/calls.jsonl', TERMINAL_TEST_CODEX: FAKE + '/codex.cmd' } }); await a.wait(3500);
const text = id => a.js(`(()=>{const t=TERM.${id}.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(!t.getLine(i+1)?.isWrapped)}return s})()`);
for (const id of ['w1', 'w2']) for (let k = 0; k < 60 && !/PS .*>/.test(await text(id)); k++) await a.wait(250);
await a.click('.pane[data-id="w1"] .term'); await a.type('"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); await a.press('Enter'); await a.wait(800);
const m = (await text('w1')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/);
const post = (e, body) => fetch(m[1] + e, { method: 'POST', headers: { 'X-Terminal-Token': m[2] }, body: JSON.stringify(body) });
await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.wait(600); await a.screenshot(B + '/codex-1-unknown.png');
await post('UserPromptSubmit', { session_id: 's1', model: 'gpt-5.5', prompt: 'Wetterdaten pruefen' }); await post('PermissionRequest', { session_id: 's1', model: 'gpt-5.5', tool_name: 'Bash', tool_input: { command: 'ls' } });
await a.wait(1800); await a.screenshot(B + '/codex-2-waiting.png');
await a.js('openNewDialog(null); 0'); await a.wait(800); await a.screenshot(B + '/codex-3-dialog.png');
console.log('screenshots in', B, a.errors, a.mainErrors); a.proc.kill();

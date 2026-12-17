/* Starts the real app and drives it via CDP with real mouse and keyboard events. */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), appDir = join(here, '..');
/* TEST_APP_EXE: a packaged app (dist/win-unpacked/Purr.exe) instead of the working copy. Its main file is inside, so none is named. */
const packaged = process.env.TEST_APP_EXE || null;
export const electronExe = packaged || join(appDir, 'node_modules', 'electron', 'dist', 'electron.exe'), appArgs = packaged ? [] : [join(appDir, 'main.js')];

/* The setup of the first start never shows in a test unless the test asks for it: env: { TERMINAL_TEST_SETUP_DONE: '0' } (the main process then reads state.json as it is). */
export async function launch({ dataDir, port = (+process.env.TEST_PORT_BASE || 9400) + Math.floor(Math.random() * 90), env = {}, clean = true, state = null, prepare = null }) {
  if (clean) rmSync(dataDir, { recursive: true, force: true }); mkdirSync(dataDir, { recursive: true });
  prepare?.(dataDir);
  if (state) writeFileSync(join(dataDir, 'state.json'), JSON.stringify(state));
  const proc = spawn(electronExe, [...appArgs, `--user-data-dir=${dataDir}`, `--remote-debugging-port=${port}`], { env: { ...process.env, TERMINAL_TEST_CLIPBOARD: '1', TERMINAL_TEST_QUIET: '1', TERMINAL_TEST_SETUP_DONE: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const mainErrors = [], dialogs = []; let log = '';
  const collect = d => { const t = d.toString(); log += t; /* known noise from node-pty: the helper process queries the process list of a shell that has already ended */
    if (/Error|Exception|Uncaught/.test(t) && !/gpu|GPU|network_service|conpty_console_list_agent|AttachConsole failed/.test(t)) mainErrors.push(t.trim().slice(0, 300)); };
  proc.stdout.on('data', collect); proc.stderr.on('data', collect);
  let target; for (let i = 0; i < 80 && !target; i++) { await new Promise(r => setTimeout(r, 150)); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.startsWith('app://')); } catch {} }
  if (!target) throw new Error('App not reachable: ' + log.slice(0, 500));
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const waiting = new Map(), errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text + ' ' + (d.params.entry.url || ''));
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push('console.error ' + d.params.args.map(a => a.value ?? a.description).join(' '));
    if (d.method === 'Page.javascriptDialogOpening') { dialogs.push(d.params.type + ': ' + d.params.message); send('Page.handleJavaScriptDialog', { accept: false }); }
    if (d.method === 'Inspector.targetCrashed') errors.push('Renderer crashed'); };
  const send = (method, params = {}) => new Promise(r => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Inspector.enable');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const js = async e => { const r = await Promise.race([send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }), new Promise((_, no) => setTimeout(() => no(new Error('Timeout: ' + e.slice(0, 80))), 30000))]); if (r.result?.exceptionDetails) throw new Error(e.slice(0, 120) + ' -> ' + r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: o.button ?? 'left', clickCount: o.n ?? 1, buttons: o.buttons ?? 0, modifiers: o.mod ?? 0 });
  const center = s => js(`(()=>{const e=document.querySelector(${JSON.stringify(s)});if(!e)throw new Error('missing: '+${JSON.stringify(s)});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  const a = { send, js, wait, errors, mainErrors, dialogs, center, mouse, proc, port, dataDir, get log() { return log; },
    async click(s, mod = 0) { const [x, y] = typeof s === 'string' ? await center(s) : s; await mouse('mouseMoved', x, y, { button: 'none' }); await mouse('mousePressed', x, y, { buttons: 1, mod: mod }); await mouse('mouseReleased', x, y, { mod: mod }); await wait(200); },
    async drag(from, to) { await mouse('mouseMoved', ...from, { button: 'none' }); await mouse('mousePressed', ...from, { buttons: 1 }); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8, { buttons: 1 }); await mouse('mouseReleased', ...to); await wait(300); },
    /* Real key: key, modifiers as C, S, A */
    async press(key, mod = '', pause = 40) {
      const m = (mod.includes('C') ? 2 : 0) + (mod.includes('S') ? 8 : 0) + (mod.includes('A') ? 1 : 0);
      const codes = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, Backspace: 8 }, vk = codes[key] || (/^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0);
      const text = key === 'Enter' ? '\r' : key.length === 1 && !(m & 3) ? key : undefined;
      const code = key.length === 1 ? (/[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : key === ',' ? 'Comma' : key) : key;
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: m, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: m }); await wait(pause);
    },
    async type(t, pause = 15) { for (const c of t) await a.press(c, '', pause); },
    async screenshot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(name, Buffer.from(r.result.data, 'base64')); },
    async disconnect() { try { await js('0'); } catch {} try { ws.close(); } catch {} }
  };
  return a;
}

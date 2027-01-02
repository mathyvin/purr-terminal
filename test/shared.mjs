/* Shared helpers of the test groups. Every group runs in its own Node process with its own app, data folder (APP_TEST_DIR) and port. */
/* Tests of the real app. Start: npm test. Every test uses real mouse and keyboard events via CDP. */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import vm from 'node:vm';
const { checkLink } = createRequire(import.meta.url)('../links.js');
/* The texts of the interface (ui/texts.js and ui/rules-texts.js): a test compares with the key, not with a word. The app starts in English, so say(key) is what a fresh window shows.
   say(key, values, 'de') is the German text. TEXTS is the list itself. */
const textContext = vm.createContext({});
for (const f of ['texts.js', 'rules-texts.js']) vm.runInContext(readFileSync(new URL('../ui/' + f, import.meta.url), 'utf8'), textContext, { filename: f });
const TEXTS = vm.runInContext('TEXTS', textContext), textIn = vm.runInContext('textIn', textContext), say = (key, values = {}, lang = 'en') => textIn(lang, key, values);
/* Switches the language of a running test app the way the setting does */
const useLanguage = async (a, lang) => { await a.js(`updateSettings({ lang: \'${lang}\' }); 0`); await a.wait(200); };
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/purr-test';
const FOLDER = T + '/project-a', FOLDER2 = T + '/project-b';
mkdirSync(FOLDER, { recursive: true }); mkdirSync(FOLDER2, { recursive: true });
const results = [];
async function test(name, fn) { if (process.env.TEST_ONLY && !new RegExp(process.env.TEST_ONLY).test(name)) return; console.log('@@START ' + name); try { await fn(); results.push([name, true]); console.log('  ok    ' + name); } catch (e) { results.push([name, false, e.message]); console.log('  FAIL  ' + name + '\n        ' + String(e.message).split('\n')[0].slice(0, 300)); } }
const equal = (actual, expected, what) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`); };
const check = (b, what) => { if (!b) throw new Error(what); };
const makeState = (ids, tree) => ({ v: 1, tree, order: ids, active: ids[0], counter: ids.length, settings: {}, recent: [FOLDER, FOLDER2], profiles: [], panes: Object.fromEntries(ids.map((id, i) => [id, { folder: i % 2 ? FOLDER2 : FOLDER, kind: 'terminal' }])) });
const TWO = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } });

function processTree(root) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,@{n=\'t\';e={$_.CreationDate.Ticks/1e7}} | ConvertTo-Json -Compress'], { encoding: 'utf8' });
  const l = JSON.parse(out), children = new Map(), since = new Map(l.map(p => [p.ProcessId, p.t])); /* Windows gives process numbers out again: whoever is older than its "parent" is not its child (20.12.2026: OneDrive) */ for (const p of l) (children.get(p.ParentProcessId) || children.set(p.ParentProcessId, []).get(p.ParentProcessId)).push(p.ProcessId);
  const r = []; (function g(p) { for (const k of children.get(p) || []) { if (since.get(k) < since.get(p)) continue; r.push(k); g(k); } })(root); return r;
}
const alive = pid => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue | Measure-Object).Count`], { encoding: 'utf8' }).trim() !== '0'; } catch { return false; } };
const appAlive = a => a.proc.exitCode === null && a.proc.signalCode === null;
/* Closes the app window like the user does with the X: WM_CLOSE to the main window */
const closeWindow = a => execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${a.proc.pid}).CloseMainWindow() | Out-Null`], { timeout: 15000 });
/* error.log in the data folder: Electron shows unexpected errors of the main process only as a window, the app writes them here */
const errorLogText = dataDir => { try { return readFileSync(dataDir + '/error.log', 'utf8').trim(); } catch { return ''; } };
/* Quits the app like a user: close the window, and if the app asks, confirm with "Beenden" */
/* With a time limit: if the app hangs, its tree is ended and a failed test reported. After that every call checks that the main process wrote no error to error.log. */
async function quitApp(a) {
  const deadline = Date.now() + 60000; try { closeWindow(a); } catch {}
  for (let i = 0; Date.now() < deadline && appAlive(a); i++) { await a.wait(500); try { if (i > 4 && await Promise.race([a.js('document.querySelector("#ask").open'), a.wait(3000).then(() => false)])) await a.click('#ask [data-answer="yes"]'); } catch {} }
  if (appAlive(a)) { try { execFileSync('taskkill', ['/PID', String(a.proc.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000 }); } catch {} results.push(['App quits within 60 s: ' + a.dataDir, false, 'hung while quitting']); console.log('  FAIL  App quits within 60 s: ' + a.dataDir); }
  await a.wait(1500);
  const log = errorLogText(a.dataDir); const name = 'main process without errors (error.log) in ' + a.dataDir.split('/').pop();
  { if (log) { results.push([name, false, log.slice(0, 300)]); console.log('  FAIL  ' + name + '\n        ' + log.split('\n')[0].slice(0, 300)); } else { results.push([name, true]); console.log('  ok    ' + name); } }
}

const text = (a, id) => a.js(`(()=>{const t=TERM.${id}.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(!t.getLine(i+1)?.isWrapped)}return s})()`);
const lines = async (a, id) => (await text(a, id)).split('\n').map(x => x.trim());
/* Waits for the terminal and its prompt (30 s limit, even under load) */
async function ready(a, id) { for (let i = 0; i < 150; i++) { try { if (/PS .*>/.test(await text(a, id))) return; } catch {} await a.wait(200); } let d = ''; try { d = JSON.stringify({ order: await a.js('order'), f: await a.js(`(()=>{const f=panes.${id};return f&&{alive:f.alive,state:f.state}})()`), term: await a.js(`!!TERM.${id}`), dialog: await a.js('!!document.querySelector("dialog[open]")'), text: ((await text(a, id).catch(x => 'ERR ' + x.message)) || '').slice(-200) }); } catch (e) { d = 'no diagnosis: ' + e.message; } throw new Error('Shell of ' + id + ' not ready | ' + d); }
async function command(a, id, b, waitMs = 900) { await focusPane(a, id); await a.type(b); await a.press('Enter'); await a.wait(waitMs); }
const focusPane = async (a, id) => { await a.click(`.pane[data-id="${id}"] .term`); await a.js(`active==='${id}'`); };
/* Waits until a condition holds (true) or the time is up (false). For everything that only has to happen at all: fixed waits are too short under load. */
async function until(a, condition, ms = 8000) { const end = Date.now() + ms; for (;;) { if (await condition()) return true; if (Date.now() > end) return false; await a.wait(100); } }
/* Minimizes the window of a test app and waits until the page counts as hidden (it then paints no frames, which is what these tests are about).
   Windows really minimizes it every time, but for some minutes at a time the page is not told. So only this preparation is repeated, never the check after it. */
async function minimize(a) {
  const show = n => execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(`Add-Type -Name W -Namespace F -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);'; [void][F.W]::ShowWindowAsync((Get-Process -Id ${a.proc.pid}).MainWindowHandle, ${n})`, 'utf16le').toString('base64')], { stdio: 'ignore' });
  for (let i = 0; i < 6; i++) { show(6); if (await until(a, () => a.js('document.hidden'), 4000)) return true; show(4); await a.wait(800); } /* 4: back without taking the focus */
  return false;
}
const termSize = (a, id) => a.js(`[TERM.${id}.term.cols, TERM.${id}.term.rows]`);

const PROBLEMS = `(()=>{const f=[];for(const e of document.querySelectorAll('.pane:not(.gone)')){const r=e.getBoundingClientRect(),s=e.querySelector('.xterm-screen').getBoundingClientRect(),k=e.querySelector('.head').getBoundingClientRect(),foot=e.querySelector('.foot'),u=foot.hidden?{top:r.bottom}:foot.getBoundingClientRect();if(e.scrollTop!==0||e.scrollLeft!==0||k.top<r.top-.5||s.bottom>u.top+1||s.bottom>r.bottom+.5||s.right>r.right+.5)f.push(e.dataset.id+' scroll='+e.scrollTop+' kopf='+Math.round(k.top-r.top)+' unten='+Math.round(s.bottom-u.top))}return f})()`;
const FONT_SIZES = `(()=>{const s=new Set();for(const e of document.querySelectorAll('body *')){if(e.closest('.xterm,svg,canvas'))continue;if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;const r=e.getBoundingClientRect();if(!r.width)continue;s.add(getComputedStyle(e).fontSize)}return [...s]})()`;
async function visitViews(a, ui) {
  const g = new Set(), collect = async () => (await a.js(FONT_SIZES)).forEach(x => g.add(x));
  await a.js(`updateSettings({ui:${ui}})`); await a.wait(400); await collect();
  await a.click('#topbar [data-cmd="observer"]'); await a.wait(250); await collect(); await a.click('#topbar [data-cmd="observer"]');
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); await collect(); await a.js('document.querySelector("#settingsMenu").hidePopover()');
  await a.click('#topbar [data-cmd="layout"]'); await a.wait(300); await collect(); await a.js('document.querySelector("#layoutMenu").hidePopover()');
  await a.js('openNewDialog()'); await a.wait(300); await collect(); await a.js('document.querySelector("#newDialog").close()');
  await a.js('openPalette()'); await a.wait(300); await collect(); await a.js('document.querySelector("#palette").close()');
  await a.js('void ask({title:"T",text:"Text",yes:"Ja",no:"Nein"}); 0'); await a.wait(200); await collect(); await a.js('document.querySelector("#ask").close("no")');
  await a.mouse('mouseMoved', ...(await a.center('.pane .head h2')), { button: 'none' }); await a.wait(200); await collect();
  return [...g];
}

const GROUP = process.env.TEST_GROUP || 'single';
/* Reports the result of the group to the runner (run.mjs) and ends the process */
function finish() { const failed = results.filter(e => !e[1]); console.log('@@RESULT ' + JSON.stringify({ group: GROUP, total: results.length, failed: failed.map(e => [e[0], String(e[2] || '').split('\n')[0].slice(0, 300)]) })); process.exit(failed.length ? 1 : 0); }

/* Puts every kind of thing on the screen that has a text: states, footers, limits, offers, tips, diagnosis, rules */
/* Puts every kind of thing on the screen that has a text (states, footers, limits, tips, rules, diagnosis), with invented data. Used by g-language and screenshots-language.
   Needs the three windows w1, w2, w3. folder: a folder that exists, for the list of recent folders. */
const fillScreen = folder => `(() => {
  const now = Date.now(), sec = now / 1000; settings.sidebar = 'full';
  Object.assign(panes.w1, { state: 'waiting', since: now - 300000, model: 'Opus 4.1', context: { pct: 84, size: 200000, tokens: 168000 }, branch: 'main', changes: { fileCount: 8, plus: 14, minus: 3 }, mode: 'bypassPermissions', agents: 2, guard: true, topic: 'Fix the login', alive: true });
  Object.assign(panes.w2, { kind: 'codex', state: 'unknown', alive: true, offer: null }); Object.assign(panes.w3, { state: 'limit', alive: false, since: now - 600000 });
  limits = { fiveHour: { pct: 100, resets: sec + 5400, at: now - 120000, minutes: 300 }, week: { pct: 88, resets: sec + 3 * 86400, at: now - 3600000, minutes: 10080 } };
  tipsPrefs = { on: true, provider: 'claude' };
  tipsData = { enabled: true, provider: 'claude', busy: false, usage: { claude: 1 }, pausedUntil: 0, tips: [
    { id: 't1', paneId: 'w1', kind: 'context', art: 'rule', params: { pct: 85 }, read: false, stale: false, at: now, text: 'x' }, { id: 't2', paneId: 'w1', kind: 'corrections', art: 'rule', params: {}, read: false, stale: false, at: now - 1, text: 'x' },
    { id: 't3', paneId: 'w2', kind: 'corrections', art: 'rule', params: {}, read: true, stale: true, at: now - 2, text: 'x' }, { id: 't4', paneId: 'w1', kind: 'workers', art: 'workers', params: { n: 2 }, workers: { parts: [{ name: 'A', does: 'x', area: 'a/' }, { name: 'B', does: 'x', area: 'b/' }], reviewer: '' }, read: true, stale: false, at: now - 3, text: 'x' },
    { id: 't5', paneId: 'w1', kind: 'skill', art: 'skill', skill: { id: 'helper' }, params: {}, read: false, stale: false, at: now - 4, text: '/helper' }, { id: 't7', paneId: 'w1', kind: 'library', art: 'skill', skill: { id: 'frontend-design', maker: 'Anthropic', official: true, program: 'claude' }, params: {}, read: false, stale: false, at: now - 4.5, text: '/plugin install frontend-design@claude-plugins-official' }, { id: 't6', paneId: 'w1', kind: 'newskill', art: 'skill', params: {}, draft: 'failed', read: false, stale: false, at: now - 5, text: 'x' } ] };
  rulesData = { auto: true, hints: [{ key: 'k1', kind: 'both', name: 'project-a' }, { key: 'k2', kind: 'pending', global: true }, { key: 'k3', undo: 'u1', name: 'project-a' }] };
  diagData = { runId: 1, running: false, provider: 'claude', usage: { claude: 2 }, items: {
    context: { state: 'done', result: { status: 'notes', at: now, facts: [{ code: 'context', params: { pct: 88 } }, { code: 'age', params: { minutes: 130 } }], notes: [{ code: 'ctx.full', params: { pct: 88 } }, { code: 'cache.cold', params: {} }] } },
    usage: { state: 'done', result: { status: 'ok', at: now, facts: [{ code: 'total', params: { days: 7, n: 1200 } }], notes: [] } }, skills: { state: 'waiting' }, instructions: { state: 'cancelled' }, split: { state: 'done', result: { status: 'answer', at: now, split: { recommendation: 'single', reviewer: false, why: 'x', prompts: [{ role: 'agent', title: 'T', text: 'Do [x].' }] } } } } };
  diagOpen.clear(); diagOpen.add('context:0'); recent = [${JSON.stringify(folder)}]; profiles = [{ name: 'Mine', n: 3, shape: shapeOf(tree, ids(tree)) }];
  for (const id of order) updatePane(id); renderAll(); return 0; })()`;

export { fillScreen, TEXTS, textIn, say, useLanguage, launch, mkdirSync, existsSync, readFileSync, writeFileSync, pathToFileURL, execFileSync, createRequire, checkLink, T, FOLDER, FOLDER2, results, test, equal, check, makeState, TWO, processTree, alive, appAlive, closeWindow, quitApp, text, lines, ready, command, focusPane, until, minimize, termSize, errorLogText, PROBLEMS, FONT_SIZES, visitViews, finish, GROUP };

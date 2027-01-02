'use strict';
/* Main process: window, strict security, bridge to the terminals. */
const { app, BrowserWindow, ipcMain, dialog, protocol, net, session, clipboard, shell, Menu, screen, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { HookServer } = require('./hooks');
const { Sessions } = require('./sessions');
const { branchOf } = require('./git');
const { checkLink } = require('./links');
const Viewer = require('./viewer');
const { Changes } = require('./changes');
const { checkCwd, projectOf, suggestProjects, instructionText } = require('./cwd');
const { Topics, cleanLabel } = require('./topic');
const { chooseIcon, ICON_NAMES } = require('./project-icons');
const { readCodexLimits } = require('./codex-limits');
const { migrate, takeOver } = require('./migrate');
const os = require('node:os');
const { Tips } = require('./tips');
const { Advisor } = require('./advisor');
const { findSkills } = require('./skills');
const { findLibrary } = require('./library');
const { Diagnosis, IDS: DIAGNOSIS_IDS } = require('./diagnosis');
const { PictureMaker, checkStored: checkOwnPictures } = require('./pictures');
const { Rules } = require('./rules');
const { WINDOW_KINDS, isProgram } = require('./ui/programs.js');
const { writeGrokPlugin } = require('./grok');
const { SessionMemory, launchArgs, sessionExists, trueKind } = require('./resume');
const Setup = require('./setup');
const { Control, Refused } = require('./control');
const { configArgs } = require('./codex-hook');
const { writePlugin, openCodeWorks, checkScript } = require('./opencode');
const { Teamwork, HEAD } = require('./teamwork');
const { textIn } = require('./ui/texts.js');

const MAC = process.platform === 'darwin';
const BACKGROUND = '#080808', BAR = '#101010', SYMBOL = '#a3a3a3', BAR_PX = 40;
const ROOTS = { ui: path.join(__dirname, 'ui'), lib: path.join(__dirname, 'node_modules', '@xterm') };
const CSP = "default-src 'none'; script-src app://ui app://lib; style-src app://ui app://lib 'unsafe-inline'; font-src app://ui; img-src app://ui data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
const ID = /^w\d{1,6}$/;
/* The home folder for everything we look up beside the sessions (Codex values, neighbor projects). Test runs replace it, then no real environment variable is used either. */
const TEST_HOME = process.env.TERMINAL_TEST_SKILLS_HOME || '', HOME = TEST_HOME || os.homedir(), LOOKUP_ENV = TEST_HOME ? {} : process.env, NO_REAL_CODEX = process.env.TERMINAL_TEST_QUIET === '1' && !TEST_HOME; /* a test run without its own home never reads the real Codex files */

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

/* In test runs (the switch is only set there) the clipboard lives in memory, the user's real one stays untouched */
const SETUP_MS = Number.isFinite(+process.env.TERMINAL_TEST_SETUP_MS) && +process.env.TERMINAL_TEST_SETUP_MS > 0 ? +process.env.TERMINAL_TEST_SETUP_MS : 8000; /* time limit of one login question, a test run may shorten it */
const TEST_CLIPBOARD = process.env.TERMINAL_TEST_CLIPBOARD; /* 1: in memory, broken: reading fails */ let fakeClipboard = '';
/* Electron answers with promises here. The stand-in does the same, otherwise the tests pass while pasting is broken in the real app. */
const BOARD = TEST_CLIPBOARD === '1' || TEST_CLIPBOARD === 'broken' ? { writeText: async t => { fakeClipboard = t; }, readText: async () => { if (TEST_CLIPBOARD === 'broken') throw new Error('broken'); return fakeClipboard; } } : clipboard;
const copyText = t => BOARD.writeText(t), readClipboard = async () => String(await BOARD.readText() ?? '');
const changes = new Changes(), folderOf = new Map(), kindOf = new Map(), changeTimers = new Map(); /* pane id -> folder, only the main process decides which folder is queried */
let setupAsk = null, codexRead = null, win = null, hooks = null, sessions = null, quitting = false, tips = null, advisor = null, diagnosis = null, diagAdvisor = null, picAdvisor = null, pictureMaker = null, control = null, team = null;
/* The language of the interface ('en' or 'de'), told by the interface. It decides the language of the answers of the observer and of the texts the operating system needs. */
let uiLanguage = 'en';
const checkLanguage = l => l === 'de' ? 'de' : 'en';
let rules = null; /* shared rules for Claude and Codex (rules.js) */
let memory = null; /* the last session per window (resume.js): kind, id, folder, time. Never a prompt. */
const resumeFile = () => path.join(app.getPath('userData'), 'resume.json');
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
/* Is the remembered session still there (its file) and its folder too? A test run without its own home never looks into the real Codex files. */
const resumable = e => !!e && isDir(e.folder) && !(e.kind === 'codex' && NO_REAL_CODEX) && sessionExists(e.kind, e.session, { home: HOME, env: LOOKUP_ENV });
/* OpenCode: found and version 2 (asked once at the start), the start script of the user, and the windows that were started with it.
   Such a window is not continued by itself: only the script knows the settings, and without them the conversation could go to another model than the user wants. */
let openReady = Promise.resolve(false); const scripted = new Set(), openFile = () => path.join(app.getPath('userData'), 'opencode.json'), openScript = () => checkScript(readJson(openFile(), null)?.script), scriptAnswer = () => { const s = openScript(); return { name: s && path.basename(s), path: s }; };
const typedAt = new Map(); /* pane id -> when the user typed last (only kept while the tips are on) */
const topics = new Topics(); /* the automatic topic of each window, only in memory */
const claudeRuns = id => !!hooks && (hooks.values.has(id) || !['ready', 'unknown'].includes(hooks.stateOf(id)?.state || 'ready'));
/* Tells the interface the topic of a window when it changed. text: finished text or an empty string. */
const topicChanged = (id, text) => { if (text !== null && text !== undefined) send('topic', id, text); };
const topicContext = id => ({ running: claudeRuns(id), project: folderOf.get(id) || '' });
/* One number per pane, raised on folder change, session end and close. Answers to queries that started with an older number are dropped (STALE).
   If a query of the same kind with the same number is already running for a pane, no second one starts, both share the answer. */
const CWD_DELAY = process.env.TERMINAL_TEST_CWD_DELAY === '1' ? 1500 : 0; /* switch for test runs only: delays finding the project */
const seqs = new Map(), inflight = new Map(), cwds = new Map(), STALE = Object.freeze({ stale: true });
const seqOf = id => seqs.get(id) || 0, bumpSeq = id => { seqs.set(id, seqOf(id) + 1); return seqOf(id); };
function once(kind, id, fn) { const k = kind + id, l = inflight.get(k); if (l && l.n === seqOf(id)) return l.p; const p = fn().finally(() => { if (inflight.get(k)?.p === p) inflight.delete(k); }); inflight.set(k, { n: seqOf(id), p }); return p; }
/* A pane is over (ended, session gone, interface reloaded): forget everything about it */
function forget(id) { team?.forget(id); scripted.delete(id); topics.forget(id); rules?.touch(); tips?.forgetPane(id); typedAt.delete(id); bumpSeq(id); folderOf.delete(id); kindOf.delete(id); cwds.delete(id); clearTimeout(changeTimers.get(id)); changeTimers.delete(id); changes.forget(id); }
const stateFile = () => path.join(app.getPath('userData'), 'state.json');
const limitsFile = () => path.join(app.getPath('userData'), 'limits.json');
const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
const tipsFile = () => path.join(app.getPath('userData'), 'tips.json');
const rulesFile = () => path.join(app.getPath('userData'), 'rules.json');
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };
function writeJson(p, obj) { const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj)); fs.renameSync(t, p); }
const send = (channel, ...a) => { try { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, ...a); } catch {} };

function endAllPanes() { for (const id of sessions.ids()) { hooks.remove(id); forget(id); sessions.end(id); } }

function createWindow() {
  const m = readJson(boundsFile(), {});
  /* If the remembered position is no longer on any connected screen, the window opens centered */
  const visible = Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.width) && Number.isFinite(m.height) && screen.getAllDisplays().some(d => { const b = d.workArea; return m.x < b.x + b.width - 40 && m.x + m.width > b.x + 40 && m.y < b.y + b.height - 40 && m.y + 40 > b.y; });
  if (!visible) { delete m.x; delete m.y; }
  win = new BrowserWindow({
    width: m.width || 1360, height: m.height || 860, x: m.x, y: m.y, minWidth: 640, minHeight: 420,
    backgroundColor: BACKGROUND, show: false, title: 'Purr', icon: path.join(__dirname, 'assets', 'purr.ico'),
    titleBarStyle: MAC ? 'hiddenInset' : 'hidden',
    ...(MAC ? {} : { titleBarOverlay: { color: BAR, symbolColor: SYMBOL, height: BAR_PX } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged }
  });
  if (m.max) win.maximize();
  if (process.env.TERMINAL_TEST_QUIET === '1') { win.setIgnoreMouseEvents(true); win.setSkipTaskbar(true); if (process.env.TERMINAL_TEST_SHOW !== '1') win.setOpacity(0); } /* the real mouse of whoever sits at the computer must not operate a test window. Input of the test driver does not come through the window system. Nobody sees it either (TERMINAL_TEST_SHOW=1 shows it); it still counts as visible, so it paints as usual */
  win.once('ready-to-show', () => process.env.TERMINAL_TEST_QUIET === '1' ? win.showInactive() : win.show()); /* switch for test runs only: the window does not take the focus from the user */
  const wc = win.webContents;
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  let timer; const saveBounds = () => { clearTimeout(timer); timer = setTimeout(() => { if (!win || win.isDestroyed() || win.isMinimized()) return; writeJson(boundsFile(), { ...win.getNormalBounds(), max: win.isMaximized() }); }, 400); };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  /* Closing: if something is still running in a terminal, the interface asks. If it does not answer (crashed), the window closes after 4 seconds anyway. */
  let closeTimer = null, closeAllowed = false, askedAt = 0, alive = false;
  win.on('session-end', () => { closeAllowed = true; }); /* shutting down Windows is never blocked */
  /* The interface does not answer. Nothing running: close. Otherwise the system asks in its place, so that a busy moment never costs a running session. */
  const closeStuck = async () => {
    const n = (await Promise.all([...(sessions?.list.keys() || [])].map(id => sessions.isRunning(id).catch(() => false)))).filter(Boolean).length; if (closeAllowed || !win || win.isDestroyed()) return;
    if (n) {
      const test = process.env.TERMINAL_TEST_STUCK_ANSWER; /* test runs only: the answer instead of the system dialog */
      const r = test ? +test : (await dialog.showMessageBox(win, { type: 'question', message: textIn(uiLanguage, 'quit.stuck'), detail: textIn(uiLanguage, n === 1 ? 'quit.one' : 'quit.many', { n }), buttons: [textIn(uiLanguage, 'quit.yes'), textIn(uiLanguage, 'common.cancel')], defaultId: 1, cancelId: 1, noLink: true })).response;
      if (r !== 0) { closeTimer = null; return; }
    }
    closeAllowed = true; win?.close();
  };
  win.on('close', e => {
    if (!closeAllowed && !quitting && !wc.isDestroyed() && !wc.isCrashed()) { e.preventDefault(); /* if the interface reported in but has not answered for 5 s, another click starts the request again */
      if (!closeTimer || (alive && Date.now() - askedAt >= 5000)) { clearTimeout(closeTimer); alive = false; askedAt = Date.now(); wc.send('close-request'); closeTimer = setTimeout(closeStuck, 4000); } return; }
    clearTimeout(timer); writeJson(boundsFile(), { ...win.getNormalBounds(), max: win.isMaximized() });
  });
  win.closing = { alive: () => { clearTimeout(closeTimer); alive = true; }, answer: yes => { clearTimeout(closeTimer); closeTimer = null; alive = false; if (yes === true) { closeAllowed = true; win.close(); } } };
  /* Reloading the interface must not leave PTYs orphaned */
  let loaded = false;
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) { if (loaded) endAllPanes(); loaded = true; } });
  wc.on('render-process-gone', () => endAllPanes());
  win.on('closed', () => { win = null; });
  win.loadURL('app://ui/index.html');
}

/* Only our own interface may use the bridge */
const isTrusted = e => e.senderFrame?.url?.startsWith('app://ui/');
function handle(channel, fn) { ipcMain.handle(channel, (e, ...a) => { if (!isTrusted(e)) throw new Error('not allowed'); return fn(...a); }); }
const isId = id => typeof id === 'string' && ID.test(id);
const isInt = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;

function registerBridge() {
  handle('start', async o => {
    if (!o || typeof o !== 'object' || !isId(o.id) || typeof o.folder !== 'string' || o.folder.length > 1000 || !WINDOW_KINDS.includes(o.kind) || !isInt(o.cols, 1, 1000) || !isInt(o.rows, 1, 500)) return { ok: false, error: 'invalid' };
    if (sessions.has(o.id)) return { ok: false, error: 'running' };
    /* What the program is started with is decided here: continuing (id from the memory, never from the interface, no mode) or a new session (mode from the fixed list, anything else is normal) */
    const script = o.kind === 'opencode' ? openScript() : ''; await Promise.race([openReady, new Promise(ok => setTimeout(ok, 1500))]); if (sessions.has(o.id)) return { ok: false, error: 'running' };
    let folder = o.folder, launch = [], shellKind = o.kind;
    if (o.signIn !== undefined) { /* the sign-in window of the setup: a plain terminal that starts exactly one fixed command (setup.js), nothing from the interface but the name of the program */
      if (o.kind !== 'terminal' || !Setup.isProvider(o.signIn)) return { ok: false, error: 'invalid' }; launch = Setup.signInArgs(o.signIn); shellKind = o.signIn;
    } else if (o.kind !== 'terminal' && !script) {
      if (o.closed !== undefined) { /* a window that was closed before: the interface names only the key */
        await Promise.race([Promise.all(sessions.ending), new Promise(ok => setTimeout(ok, 5000))]); if (sessions.has(o.id)) return { ok: false, error: 'running' }; /* the old program may still be writing its session */
        const e = memory.closedEntry(o.closed); if (!e || e.kind !== o.kind || !resumable(e)) return { ok: false, gone: true, error: 'sessionGone' };
        folder = e.folder; launch = launchArgs({ kind: o.kind, session: e.session });
      } else if (o.resume === true) {
        const e = memory.get(o.id); if (!e || e.kind !== o.kind || !resumable(e)) return { ok: false, gone: true, error: 'sessionGone' };
        folder = e.folder; launch = launchArgs({ kind: o.kind, session: e.session });
      } else launch = launchArgs({ kind: o.kind, mode: o.mode });
    }
    bumpSeq(o.id); const file = hooks.register(o.id, folder, o.kind), r = sessions.start(o.id, { ...o, kind: shellKind, folder, launch, script, language: checkLanguage(o.language) }, hooks, file);
    if (!r.ok) hooks.remove(o.id); else { if (script) scripted.add(o.id); if (o.fresh === true && o.kind !== 'terminal') memory.forget(o.id); /* only now: a start that failed must not cost the old session */ if (o.closed !== undefined && o.kind !== 'terminal') memory.reopened(o.id, o.closed); r.folder = folder; folderOf.set(o.id, folder); kindOf.set(o.id, o.kind); cwds.set(o.id, folder); rules?.touch(); }
    return r;
  });
  /* Window control: the switch of the settings, and the answers of the interface to a call */
  handle('controlConfigure', on => { control.enabled = on === true; if (!control.enabled) team.clear(); return control.enabled; });
  handle('agentAnswer', (n, r) => { control.answered(n, r); });
  /* The interface tells its language at the start and whenever it changes */
  handle('setLanguage', l => { uiLanguage = checkLanguage(l); tips?.setLanguage(uiLanguage); diagnosis?.setLanguage(uiLanguage); return uiLanguage; });
  handle('write', (id, d, byUser) => { if (isId(id) && typeof d === 'string' && d.length <= 1 << 20 && typeof byUser === 'boolean') { if (byUser && tips?.enabled) typedAt.set(id, Date.now()); sessions.input(id, d, byUser); } });
  handle('resize', (id, c, r) => { if (isId(id) && isInt(c, 1, 1000) && isInt(r, 1, 500)) sessions.resize(id, c, r); });
  handle('end', (id, names) => { if (!isId(id)) return; hooks.remove(id); forget(id); const name = v => typeof v === 'string' && v.length <= 400 ? cleanLabel(v) : ''; memory.close(id, { label: name(names?.label), topic: name(names?.topic) }); sessions.end(id); }); /* the window is closed on purpose: its session moves to the closed ones */
  /* The windows closed last, newest first, only those whose session is still there. Never the id. */
  handle('closedList', () => memory.closed.filter(e => resumable(e) && !(e.kind === 'opencode' && openScript())).map(({ key, kind, folder, at, label, topic }) => ({ key, kind, folder, at, label, topic })));
  /* After a restart: is there a session to continue for this window? Only the time and whether it is still there go back, never the id. */
  handle('resumeOffer', (id, kind) => { if (!isId(id) || !isProgram(kind) || sessions.has(id)) return null; const e = memory.get(id), last = e?.kind || kind; /* the program that ran there last, whatever the window was opened with */ if (last === 'opencode' && openScript()) return { at: 0, gone: true, script: true, kind: last }; return e ? { at: e.at, gone: !resumable(e), kind: last } : null; });
  /* The folder the shell reports, after checking the key. Answer: { folder, project } or null (invalid or outdated). A folder other than the last one raises the pane's number. */
  handle('reportFolder', async (id, d) => {
    if (!isId(id) || !folderOf.has(id) || typeof d !== 'string') return null; const o = checkCwd(hooks.oscOf(id), d); if (!o) return null; hooks.sawPrompt(id);
    if (cwds.get(id) !== o) { cwds.set(id, o); bumpSeq(id); } const n = seqOf(id);
    if (CWD_DELAY) await new Promise(ok => setTimeout(ok, CWD_DELAY)); /* test runs only */
    const project = await projectOf(o, { home: HOME }); if (seqOf(id) !== n || !folderOf.has(id)) return null;
    folderOf.set(id, project); bumpSeq(id); rules?.touch(); /* once more at the actual swap: a query from the gap before it carried the new number with the old project */
    return { folder: o, project };
  });
  handle('changes', id => !isId(id) || !folderOf.has(id) ? STALE : once('a', id, async () => { const n = seqOf(id), r = await changes.get(folderOf.get(id)); return seqOf(id) === n ? changes.summary(r) : STALE; }));
  /* The list for the changes sheet comes with a ticket. Patches are only handed out for it: the sheet stays with the snapshot it was opened with. */
  handle('changeList', async id => {
    if (!isId(id) || !folderOf.has(id)) return STALE; const n = seqOf(id), project = folderOf.get(id), r = await changes.get(project); if (seqOf(id) !== n) return STALE;
    if (!r) return { nothing: true, project }; if (r.error) return { error: true, project };
    return { project, fileCount: r.fileCount, plus: r.plus, minus: r.minus, atLeast: r.atLeast, incomplete: r.incomplete, ticket: changes.remember(id, r), files: r.files.map(x => ({ path: x.path, oldPath: x.oldPath || '', plus: x.plus, minus: x.minus, bin: x.bin, tooBig: !!x.tooBig, unreadable: !!x.unreadable, isNew: x.isNew })) };
  });
  handle('patch', (id, ticket, filePath) => isId(id) && typeof filePath === 'string' && filePath.length < 2000 ? changes.patch(id, ticket, filePath) : null);
  /* Window title and own names. The title comes from the terminal: only checked text goes back. */
  handle('title', (id, t) => { if (isId(id) && folderOf.has(id) && typeof t === 'string' && t.length <= 400) topicChanged(id, topics.title(id, t, topicContext(id))); });
  handle('cleanLabel', t => typeof t === 'string' && t.length <= 2000 ? cleanLabel(t) : '');
  /* Picture of a project: words in the name, then in the start of the instruction file, otherwise a checksum. Only the picture's name leaves. */
  handle('pickIcon', async (project, taken) => {
    if (typeof project !== 'string' || !project || project.length > 1000 || !Array.isArray(taken)) return null;
    const used = taken.filter(x => ICON_NAMES.includes(x)).slice(0, 40), name = project.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || project;
    let text = ''; try { text = await instructionText(project); } catch {}
    return chooseIcon({ name, text, taken: used }).icon;
  });
  handle('codexLimits', () => NO_REAL_CODEX ? null : codexRead ||= readCodexLimits({ home: HOME, env: LOOKUP_ENV }).finally(() => { codexRead = null; }));
  handle('suggestProjects', known => Array.isArray(known) && known.length <= 60 ? suggestProjects(known, { home: HOME }) : []);
  handle('isRunning', id => isId(id) ? sessions.isRunning(id) : false);
  handle('branch', id => !isId(id) || !folderOf.has(id) ? null : once('z', id, async () => { const n = seqOf(id), z = await branchOf(folderOf.get(id)); return seqOf(id) === n ? z : null; }));
  handle('limits', () => hooks.limits);
  handle('paneState', id => isId(id) ? hooks.stateOf(id) || null : null);
  /* The start script of OpenCode: only from the file dialog, the interface never names a path */
  handle('openCodeScript', scriptAnswer);
  handle('openCodeChoose', async () => {
    const test = process.env.TERMINAL_TEST_SCRIPT, r = test ? { filePaths: [test] } : await dialog.showOpenDialog(win, { properties: ['openFile'], title: textIn(uiLanguage, 'dialog.openScript'), filters: [{ name: 'Script', extensions: process.platform === 'win32' ? ['bat', 'cmd', 'ps1'] : ['sh', 'command'] }] });
    const s = r.canceled ? '' : checkScript(r.filePaths[0]); if (s) writeJson(openFile(), { script: s }); return { ...scriptAnswer(), ...(r.canceled || s ? {} : { refused: true }) };
  });
  handle('openCodeReset', () => { try { fs.rmSync(openFile(), { force: true }); } catch {} return scriptAnswer(); });
  handle('chooseFolder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: textIn(uiLanguage, 'dialog.chooseFolder') }); return r.canceled ? null : r.filePaths[0]; });
  /* Saved own pictures go through the same strict check as a fresh answer */
  handle('loadState', () => {
    let s = readJson(stateFile(), null); if (s && typeof s === 'object' && s.icons && typeof s.icons === 'object') s.icons = { ...s.icons, custom: checkOwnPictures(s.icons.custom) };
    if (process.env.TERMINAL_TEST_SETUP_DONE === '1') s = { ...(s && typeof s === 'object' ? s : { v: 1 }), setup: { done: true } }; /* switch for test runs only: the setup of the first start stays away unless a test wants it */
    return s;
  });
  handle('saveState', o => { if (o && typeof o === 'object' && JSON.stringify(o).length < 2e6) writeJson(stateFile(), o); });
  handle('ack', (id, n) => { if (isId(id) && Number.isInteger(n) && n >= 0) sessions.ack(id, n); });
  handle('copy', async t => { if (typeof t === 'string' && t.length < 1e6) await copyText(t); });
  handle('clipboard', async () => (await readClipboard()).slice(0, 1e6));
  /* OSC 52 from a program in a terminal (Claude Code copies a marked text this way). Only setting, never reading, only text, and only within 3 s after a key or click in that window: a file that is merely shown cannot fill the clipboard. */
  handle('terminalCopy', async (id, d) => {
    if (!isId(id) || typeof d !== 'string' || d.length > 1.4e6 || !sessions.recentInput(id, 3000)) return false;
    const m = /^[cpqs0-7]*;([A-Za-z0-9+/]+={0,2})$/.exec(d.replace(/\s+/g, '')); if (!m) return false; /* "?" (reading) and an empty value (clearing) are not served */
    const t = Buffer.from(m[1], 'base64').toString('utf8'); if (!t || t.length > 1e6 || t.includes('\ufffd')) return false; await copyText(t); return true;
  });
  handle('titleBarHeight', px => { if (!MAC && win && isInt(Math.round(px), 20, 120)) win.setTitleBarOverlay({ color: BAR, symbolColor: SYMBOL, height: Math.round(px) }); });
  /* Opening something outside: test runs write it to a file instead */
  const openOutside = (how, target) => { if (process.env.TERMINAL_TEST_OPEN_LOG) fs.appendFileSync(process.env.TERMINAL_TEST_OPEN_LOG, how + ' ' + target + '\n'); else if (how === 'external') shell.openExternal(target); else if (how === 'reveal') shell.showItemInFolder(target); else if (how === 'app') shell.openPath(target); };
  handle('link', t => { const r = checkLink(t); if (!r) return false; openOutside(r.kind, r.target); return true; });
  /* Viewer for Markdown and pictures (viewer.js). Names from a terminal are looked up in the folder of the window and in its project, a link in a Markdown file next to that file. */
  handle('viewFind', (id, names) => { if (!isId(id) || !folderOf.has(id) || !Array.isArray(names) || names.length > 40) return []; const bases = [...new Set([cwds.get(id), folderOf.get(id)].filter(Boolean))]; return names.map(n => Viewer.resolveName(n, bases, HOME)); });
  handle('viewOpen', o => {
    if (!o || typeof o !== 'object') return null;
    if (typeof o.from === 'string' && Viewer.viewable(o.from) && path.isAbsolute(o.from)) { const f = Viewer.resolveName(o.name, [path.dirname(o.from)], HOME); return f && Viewer.readFile(f); }
    if (typeof o.link === 'string' && o.link.length < 2000) { /* a file link (OSC 8) from a terminal, also the editor links of Codex */
      const m = /^(?:vscode|vscode-insiders|cursor|windsurf):\/\/file\/([^?#]+)$/i.exec(o.link);
      if (m) { let p; try { p = decodeURIComponent(m[1]).replace(/(?::\d+){1,2}$/, ''); } catch { return null; } if (!/^[a-z]:[\\/]/i.test(p)) p = '/' + p.replace(/^\/+/, ''); return Viewer.readFile(path.normalize(p)); }
      const r = checkLink(o.link); return r?.kind === 'reveal' ? Viewer.readFile(r.target) : null;
    }
    return Viewer.readFile(o.path);
  });
  handle('viewStamp', f => Viewer.stampOf(f));
  handle('viewOutside', (how, f) => { if ((how !== 'reveal' && how !== 'app') || Viewer.stampOf(f) === null) return false; openOutside(how, f); return true; }); /* only files the viewer serves itself, so nothing that runs */
  handle('closeAlive', () => win?.closing?.alive());
  handle('closeAnswer', yes => win?.closing?.answer(yes));
  handle('menuActive', () => Menu.getApplicationMenu() !== null);
  handle('platform', () => process.platform);
  /* Tips: the interface only sets the switch and the provider and asks for actions. Prompts never go there, only finished tips. */
  handle('tipsConfigure', o => {
    if (!o || typeof o !== 'object') return tips.snapshot(); const before = tips.epoch, was = tips.provider; tips.configure({ enabled: o.enabled === true, provider: typeof o.provider === 'string' ? o.provider : '' });
    if (tips.epoch !== before) advisor.cancel(); if (tips.provider !== was) pictureMaker?.cancel(); if (!tips.enabled) typedAt.clear(); return tips.snapshot();
  });
  handle('tipsAvailable', () => advisor.available());
  /* Setup of the first start. Status: only the four words per program (and the home folder for a sign-in window, the number of Codex hooks), asked of the programs themselves. One question at a time: a second one gets the same answer. */
  handle('setupStatus', () => setupAsk ||= Setup.connections(advisor, SETUP_MS).then(c => ({ ...c, home: HOME, hooks: configArgs().length }), () => ({ claude: 'unknown', codex: 'unknown', home: HOME, hooks: configArgs().length })).finally(() => { setupAsk = null; }));
  /* The guide of a missing program, from the fixed list, in the browser (test runs write the address to a file instead) */
  handle('setupGuide', p => {
    const url = Setup.isProvider(p) ? Setup.DOCS[p] : null, r = url && checkLink(url); if (!r || r.kind !== 'external') return false;
    if (process.env.TERMINAL_TEST_OPEN_LOG) fs.appendFileSync(process.env.TERMINAL_TEST_OPEN_LOG, r.target + '\n'); else shell.openExternal(r.target); return true;
  });
  /* Own pictures: the interface names the window and the typed wish; project, provider and the text for the model are decided here. Only checked pictures go back. */
  handle('picturesDraw', async (id, text) => {
    if (!isId(id) || !folderOf.has(id) || (text !== '' && typeof text !== 'string') || text.length > 400) return { status: 'nopane' };
    const provider = tips.provider; if (!provider) return { status: 'noprovider', provider };
    const r = await pictureMaker.draw({ project: folderOf.get(id), provider, description: text }); return { ...r, provider };
  });
  handle('picturesCancel', () => { pictureMaker?.cancel(); });
  handle('tipsState', () => tips.snapshot());
  handle('tipsAction', async (action, arg) => {
    const tipId = typeof arg === 'string' && /^t\d{1,9}$/.test(arg) ? arg : null;
    switch (action) {
      case 'read': return tipId ? tips.markRead(tipId) : null; case 'dismiss': return tipId ? tips.dismiss(tipId) : null;
      case 'mute': return typeof arg === 'string' && arg.length < 100 ? tips.muteSkill(arg) : null;
      case 'analyze': return isId(arg) ? tips.analyzeNow(arg) : { status: 'none' };
      case 'draft': return tipId ? tips.draft(tipId) : { status: 'none' };
    }
    return null;
  });
  /* Diagnosis: the interface only says which checks to run for which window and asks for the state. The texts for a model and what is read from files never go there, only the finished results. */
  handle('diagnosisState', () => diagnosis.snapshot());
  handle('diagnosisChoices', id => isId(id) ? diagnosis.choices(id) : null);
  handle('diagnosisStart', o => {
    if (!o || typeof o !== 'object' || !isId(o.paneId) || !Array.isArray(o.ids) || o.ids.length > 8 || !o.ids.every(x => DIAGNOSIS_IDS.includes(x))) return { status: 'none' };
    return diagnosis.start({ ids: o.ids, paneId: o.paneId, skill: typeof o.skill === 'string' && o.skill.length <= 100 ? o.skill : '', text: typeof o.text === 'string' && o.text.length <= 6000 ? o.text : '', from: o.from === 'text' ? 'text' : 'last' });
  });
  handle('diagnosisCancel', () => diagnosis.cancel());
  /* Shared rules: the interface names a project (it must be one with an open window) and the choices, everything else is decided and checked here */
  handle('rulesState', () => rules.snapshot());
  handle('rulesConfigure', o => rules.configure(o));
  handle('rulesOpen', key => typeof key === 'string' && key.length < 1000 ? rules.open(key) : null);
  handle('rulesPreview', (key, token, choices) => typeof key === 'string' && typeof token === 'string' ? rules.preview(key, token, choices) : null);
  handle('rulesApply', (key, token, choices) => typeof key === 'string' && typeof token === 'string' ? rules.apply(key, token, choices) : { ok: false, error: 'none' });
  handle('rulesUndo', (key, id) => typeof key === 'string' && typeof id === 'string' ? rules.undo(key, id) : { ok: false, error: 'none' });
  handle('rulesMute', key => typeof key === 'string' ? rules.mute(key) : false);
  /* The chosen figure as the picture of the window (taskbar, Alt+Tab). Only a small PNG is taken. */
  handle('appIcon', url => {
    if (typeof url !== 'string' || url.length > 100000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(url)) return false;
    const image = nativeImage.createFromDataURL(url), s = image.getSize(); if (image.isEmpty() || s.width !== s.height || s.width < 16 || s.width > 256) return false;
    try { if (MAC) app.dock?.setIcon(image); else win?.setIcon(image); } catch { return false; } return true;
  });
  handle('folderExists', o => { try { return typeof o === 'string' && fs.statSync(o).isDirectory(); } catch { return false; } });
}

/* Our own data folder. With main.js as the start file it would otherwise be called "Electron" and be shared with other programs. Tests pass their own. */
if (!app.commandLine.hasSwitch('user-data-dir')) { const data = n => path.join(app.getPath('appData'), n); app.setPath('userData', data('Purr')); takeOver(data('terminal-app'), data('Purr')); migrate(data('eigenes-terminal'), data('Purr')); }
/* Write unexpected errors down instead of showing a window that stops everything. Only time and error text, no terminal content. */
const errorLogFile = () => path.join(app.getPath('userData'), 'error.log');
function logError(kind, f) { try { const p = errorLogFile(); if (fs.existsSync(p) && fs.statSync(p).size > 500000) fs.renameSync(p, p + '.old'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.appendFileSync(p, `${new Date().toISOString()} ${kind}: ${f?.stack || f}\n`); } catch {} }
process.on('uncaughtException', f => logError('Error', f)); process.on('unhandledRejection', f => logError('Promise', f));
let quitPromise = null, readyToQuit = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  /* If the user starts the app while the old one is still cleaning up, the new start is not lost: after cleaning up, the old one releases the lock and relaunches. */
  let relaunchWanted = false;
  app.on('second-instance', () => { if (quitPromise) { relaunchWanted = true; return; } if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  const pathReady = require('./login-path').completePath().catch(() => false); /* macOS only */
  app.whenReady().then(async () => { await pathReady;
    protocol.handle('app', req => {
      const u = new URL(req.url), root = ROOTS[u.hostname]; if (!root) return new Response('', { status: 404 });
      const file = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
      if (!file.startsWith(root + path.sep)) return new Response('', { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    });
    /* No default menu: it would claim Ctrl+W (close) and Ctrl+R (reload), even when the focus is not in the terminal */
    Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
    session.defaultSession.setPermissionRequestHandler((_w, _p, ok) => ok(false));
    session.defaultSession.webRequest.onHeadersReceived((d, ok) => ok({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [CSP] } }));
    const ud = app.getPath('userData');
    /* Tips: the stand-ins for the programs, the skill folder and the timings can only be changed by switches for test runs */
    const testOptions = (() => { try { const o = JSON.parse(process.env.TERMINAL_TEST_TIPS_OPTIONS || '{}'); return Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v))); } catch { return {}; } })();
    const skillHome = process.env.TERMINAL_TEST_SKILLS_HOME || os.homedir();
    advisor = new Advisor({ folder: path.join(ud, 'tips-run'), overrides: Object.fromEntries([['claude', process.env.TERMINAL_TEST_CLAUDE], ['codex', process.env.TERMINAL_TEST_CODEX], ['opencode', process.env.TERMINAL_TEST_OPENCODE || (process.env.TERMINAL_TEST_QUIET === '1' ? 'none' : '')], ['grok', process.env.TERMINAL_TEST_GROK || (process.env.TERMINAL_TEST_QUIET === '1' ? 'none' : '')]].filter(([, v]) => v).map(([k, v]) => [k, v === 'none' ? false : v])) });
    const accountLimit = () => { const now = Date.now(), l = ['fiveHour', 'week'].map(k => hooks?.limits[k]).filter(x => x && x.resets * 1000 > now).map(x => x.pct); return l.length ? Math.max(...l) : null; };
    tips = new Tips({
      language: uiLanguage, userName: (() => { try { return os.userInfo().username; } catch { return ''; } })(), options: testOptions,
      advise: (kind, { provider, prompt, schema }) => advisor.run(provider, kind, prompt, schema), libraryFor: (id, skills) => findLibrary({ program: kindOf.get(id) === 'codex' ? 'codex' : 'claude', home: skillHome, skills }), skillsFor: (project, id) => findSkills({ program: kindOf.get(id) === 'codex' ? 'codex' : 'claude', home: skillHome, project: project || null }), /* a Codex window gets the skills of Codex and calls them with $name */
      ownTexts: () => diagnosis?.suggested() || [], projectOf: id => folderOf.get(id) || '', typedAt: id => typedAt.get(id) || 0, limitOf: provider => provider === 'claude' ? accountLimit() : null,
      memory: { load: () => readJson(tipsFile(), null), save: o => writeJson(tipsFile(), o) }, onChange: s => send('tips', s)
    });
    /* Diagnosis: its own program runner (never the one of the tips), the same chosen provider and the same counter of the day */
    diagAdvisor = new Advisor({ folder: path.join(ud, 'diagnosis-run'), overrides: advisor.overrides });
    diagnosis = new Diagnosis({
      home: skillHome, language: uiLanguage, userName: (() => { try { return os.userInfo().username; } catch { return ''; } })(),
      advise: (kind, { provider, prompt, schema }) => diagAdvisor.run(provider, kind, prompt, schema), cancelAdvice: now => diagAdvisor.cancel(now), providerOf: () => tips.provider, countCall: provider => tips.countCall(provider),
      projectOf: id => folderOf.get(id) || '', valuesOf: id => ({ values: hooks?.values.get(id) || null, extras: hooks?.extrasOf(id) || null }), lastTaskOf: id => tips.lastTask(id),
      skillsFor: project => findSkills({ program: 'claude', home: skillHome, project: project || null }), libraryFor: skills => findLibrary({ program: 'claude', home: skillHome, skills }), onChange: s => send('diagnosis', s)
    });
    /* Own pictures: their own program runner too, the same chosen provider and the same counter of the day */
    picAdvisor = new Advisor({ folder: path.join(ud, 'pictures-run'), overrides: advisor.overrides });
    pictureMaker = new PictureMaker({ userName: (() => { try { return os.userInfo().username; } catch { return ''; } })(), advise: (provider, prompt, schema, model) => picAdvisor.run(provider, 'pictures', prompt, schema, model), cancelAdvice: now => picAdvisor.cancel(now), countCall: provider => tips.countCall(provider) });
    let hasCodex = null; /* looked up once */
    rules = new Rules({
      quietMs: /^\d+$/.test(process.env.TERMINAL_TEST_RULES_QUIET || '') ? +process.env.TERMINAL_TEST_RULES_QUIET : 60000, codexInstalled: () => hasCodex ??= !!advisor.available().codex, dataDir: ud, home: skillHome, projectsOf: () => [...new Set(folderOf.values())], memory: { load: () => readJson(rulesFile(), null), save: o => writeJson(rulesFile(), o) }, onChange: (s, ev) => send('rules', s, ev),
      busyOf: project => [...folderOf].some(([id, f]) => { const z = f === project && hooks?.stateOf(id); return !!z && (z.state === 'working' || z.state === 'waiting' || z.agents?.length > 0); })
    });
    hooks = new HookServer(path.join(ud, 'hooks'), (id, st, info) => { if (info.calling) sessions?.approval(id); send('state', id, st); rules?.touch(); });
    hooks.onProgram = (id, kind) => send('program', id, kind);
    /* Remember the account limits across restarts, with their age. They are checked on load just like on receipt. */
    const stored = readJson(limitsFile(), {}); for (const kind of ['fiveHour', 'week']) { const l = stored?.[kind]; if (l && typeof l.pct === 'number' && l.pct >= 0 && l.pct <= 100 && Number.isInteger(l.resets) && l.resets > 1e9 && l.resets < 4e9 && Number.isFinite(l.at) && l.at > 1e12 && l.at <= Date.now() + 60000) hooks.limits[kind] = { pct: l.pct, resets: l.resets, at: l.at }; }
    memory = new SessionMemory({ load: () => readJson(resumeFile(), null), save: o => writeJson(resumeFile(), o) }); memory.repair(e => trueKind(e, { home: HOME, env: LOOKUP_ENV }));
    hooks.onSession = (id, sid, program) => { const kind = kindOf.get(id); if (kind && kind !== 'terminal' && !scripted.has(id) && sessions?.has(id)) memory.note(id, program || kind, sid, cwds.get(id) || folderOf.get(id)); };
    hooks.onSessionName = (id, name) => topicChanged(id, topics.sessionName(id, name, topicContext(id)));
    hooks.onValues = (id, w) => { send('values', id, w); tips.values(id, w); topicChanged(id, w ? topics.refresh(id, topicContext(id)) : topics.end(id)); };
    /* Recount after tool runs and answers, bundled: several events in quick succession give one query */
    hooks.onEvent = (id, e, data) => { const task = typeof data.prompt === 'string' && HEAD.test(data.prompt); /* from another window, not written by the user: no tips about it, and none for a program the tips do not know */ tips.hook(id, e, task || hooks.runningIn(id) === 'grok' ? { ...data, prompt: '' } : data); if (e === 'UserPromptSubmit') topicChanged(id, topics.prompt(id, task ? data.prompt.replace(HEAD, '').replace(/\s*<\/pasted_content[^>]*>\s*$/, '') : data.prompt, topicContext(id), (() => { try { return os.userInfo().username; } catch { return ''; } })())); if (e === 'SessionEnd') topicChanged(id, topics.end(id)); if (e !== 'PostToolUse' && e !== 'Stop') return; clearTimeout(changeTimers.get(id)); changeTimers.set(id, setTimeout(async () => { changeTimers.delete(id); const o = folderOf.get(id), n = seqOf(id); if (!o) return; const r = await changes.get(o); if (!quitting && seqOf(id) === n) send('changes', id, changes.summary(r)); }, 500)); };
    hooks.onLimits = l => { send('limits', l); if (tips.enabled) tips.emit(); try { writeJson(limitsFile(), l); } catch {} };
    control = hooks.control = new Control({
      send: (n, op, args) => { if (op === 'focus' && isId(args.window)) sessions.approval(args.window); /* a short quiet period: a key on its way must not land in an approval there */ send('agent', n, op, args); },
      folderOf: id => cwds.get(id) || folderOf.get(id) || '', installed: kind => advisor.available()[kind] === true, cleanName: cleanLabel, home: HOME, version: app.getVersion()
    });
    team = control.team = new Teamwork({ hooks, sessions: () => sessions, ui: (op, args, ms) => control.ui(op, args, ms), fail: code => new Refused(code), on: () => control.enabled, folderOf: id => folderOf.get(id) || '', times: (() => { try { return JSON.parse(process.env.TERMINAL_TEST_TEAM || '{}'); } catch { return {}; } })() /* shorter times, test runs only */ });
    openReady = openCodeWorks(advisor.fileFor('opencode')).then(ok => { if (ok) hooks.plugin = writePlugin(path.join(ud, 'shell')); return ok; }).catch(e => { logError('OpenCode', e); return false; });
    try { hooks.grokPlugin = writeGrokPlugin(path.join(ud, 'shell')); } catch (e) { logError('Grok', e); }
    await hooks.start();
    sessions = new Sessions(path.join(ud, 'shell'), send, (id, code) => { hooks.remove(id); forget(id); send('ended', id, code); }); sessions.onProblem = e => logError('Hook launcher', e);
    sessions.onAnswer = (id, key) => hooks.answer(id, key);
    registerBridge(); createWindow();
    if (process.env.TERMINAL_TEST_THROW === '1') setTimeout(() => { throw new Error('deliberately thrown error (test runs only)'); }, 1500); /* switch for test runs only: proves that error.log and the check for it work */
  });
  /* Shut down everything of ours cleanly: PTYs with their child processes, settings files, server */
  /* The window disappears at once. Then: hook files gone (each step guarded on its own), after that the terminals, 10 s in total. */
  const shutDown = () => quitPromise ||= (async () => {
    quitting = true; for (const u of changeTimers.values()) clearTimeout(u);
    try { if (win && !win.isDestroyed()) win.hide(); } catch {}
    try { advisor?.cancel(); advisor?.cancelProbes(); } catch {}
    try { diagnosis?.cancel(); diagAdvisor?.cancel(); pictureMaker?.cancel(); } catch {}
    try { rules?.close(); } catch {}
    try { memory?.flush(); } catch {}
    try { hooks?.close(); } catch {}
    try { await Promise.race([sessions?.endAll(), new Promise(ok => setTimeout(ok, 10000))]); } catch {}
    if (relaunchWanted) { try { app.releaseSingleInstanceLock(); app.relaunch(); } catch {} }
    readyToQuit = true;
  })();
  app.on('before-quit', e => {
    if (readyToQuit) return; e.preventDefault();
    if (MAC && !quitting && win && !win.isDestroyed()) return win.close(); /* Cmd+Q goes the way of the close button: it asks if something is still running */
    shutDown().then(() => app.quit());
  });
  app.on('window-all-closed', () => { shutDown().then(() => app.quit()); });
  process.on('exit', () => { try { advisor?.cancel(true); advisor?.cancelProbes(true); } catch {} try { diagAdvisor?.cancel(true); } catch {} try { picAdvisor?.cancel(true); } catch {} try { sessions?.endRestSync(); } catch {} });
}

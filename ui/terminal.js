'use strict';
/* One real terminal per pane: xterm.js in the interface, the PTY in the main process.
   The protective rules for approvals live here too. */
const TERM = {};
const GUARD_MS = 1200, MAX_COLS = 1000, MAX_ROWS = 500; /* the same limits as in the main process */
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function theme() {
  const color = css('--t-text');
  return {
    background: css('--terminal'), foreground: color, cursor: css('--text-1'), cursorAccent: css('--terminal'), selectionBackground: 'rgb(255 255 255 / .2)',
    black: css('--line-active'), red: css('--t-red'), green: css('--t-green'), yellow: css('--t-yellow'), blue: css('--t-blue'), magenta: css('--t-violet'), cyan: css('--t-cyan'), white: color,
    brightBlack: css('--t-number'), brightRed: css('--t-red'), brightGreen: css('--t-green'), brightYellow: css('--t-yellow'), brightBlue: css('--t-blue'), brightMagenta: css('--t-violet'), brightCyan: css('--t-cyan'), brightWhite: css('--text-1')
  };
}
const terminalOptions = () => ({ fontFamily: css('--mono'), fontSize: settings.fontSize, lineHeight: parseFloat(css('--lh-terminal')) || 1.25, screenReaderMode: settings.screenReader === true }); /* the setting "For screen readers" */

/* Links from the terminal (OSC 8): a normal click does nothing, Ctrl+click (macOS: Cmd+click) opens via the main process, which checks. */
function openLink(text) { bridge.openLink(text); }
function shortLink(text) {
  try { const u = new URL(text); if (u.protocol === 'http:' || u.protocol === 'https:') { const p = u.pathname + u.search; return u.protocol + '//' + u.host + (p.length > 48 ? p.slice(0, 40) + '…' + p.slice(-6) : p === '/' ? '' : p); } if (u.protocol === 'file:') { const p = decodeURIComponent(u.pathname); return p.length > 60 ? '…' + p.slice(-58) : p; } } catch {}
  return null;
}
const VIEW_FILE = /\.(md|markdown|png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;
/* A link to a Markdown file or picture: file:, or the editor links Codex writes (vscode://file/C:/x.md:12). It opens in the viewer with a plain click, like a name in the text. */
const viewableLink = t => /^(file:|(vscode|vscode-insiders|cursor|windsurf):\/\/file\/)/i.test(t) && VIEW_FILE.test(t.split(/[?#]/)[0].replace(/(:\d+){1,2}$/, ''));
const linkHandler = {
  allowNonHttpProtocols: true, /* only for file:, the main process drops everything except http, https and local files */
  activate(e, text) { if (viewableLink(text)) { if (!TERM[e.target?.closest?.('.pane')?.dataset.id]?.focusOnly) openViewer({ link: text }); return; } if (isMac() ? e.metaKey : e.ctrlKey) openLink(text); },
  hover(e, text) { if (viewableLink(text)) return fileLinkTip(e, linkPathText(text)); const k = shortLink(text), t = $('#tip'); t.classList.remove('long'); t.innerHTML = `<div><span>${esc(k || tx('link.none'))}</span>${k ? `<kbd>${esc(tx(isMac() ? 'link.click.mac' : 'link.click.win'))}</kbd>` : ''}</div>`; t.showPopover(); const q = t.getBoundingClientRect(); t.style.left = clamp(e.clientX + 8, 6, innerWidth - q.width - 6) + 'px'; t.style.top = (e.clientY + 22 + q.height > innerHeight ? e.clientY - q.height - 10 : e.clientY + 22) + 'px'; },
  leave() { hideTip(); }
};

/* Web addresses that stand in the text as plain words (a dev server, Codex, a shell; many programs mark no link with OSC 8). Same hint and same Ctrl+click as marked links.
   An address that runs over several rows is read as one. Cut off with … it is no link: it would open the wrong page. */
const WEB_ADDRESS = /\bhttps?:\/\/[^\s<>"'`{}|\\^\u0000-\u001f\u007f\u00ab\u00bb\u2018-\u201f\u2500-\u259f]+/gi;
function trimAddress(u) {
  for (;;) { const c = u.at(-1), open = { ')': '(', ']': '[' }[c]; if (/[.,;:!?*_~]/.test(c) || open && u.split(c).length > u.split(open).length) u = u.slice(0, -1); else return u; }
}
function webLinkProvider(id) {
  return { provideLinks(y, done) {
    const term = TERM[id]?.term, b = term?.buffer.active; if (!b?.getLine(y - 1)) return done(undefined);
    let from = y - 1, to = y - 1; while (b.getLine(from).isWrapped && from > 0 && y - from < 30) from--; while (b.getLine(to + 1)?.isWrapped && to - y < 30) to++;
    let s = ''; const at = []; for (let r = from; r <= to; r++) { const l = lineCells(b.getLine(r), term.cols); s += l.s; for (const x of l.at) at.push({ x: x + 1, y: r + 1 }); }
    const links = [...s.matchAll(WEB_ADDRESS)].filter(m => !/\u2026|\.{3}$/.test(m[0])).map(m => ({ text: trimAddress(m[0]), start: m.index })).filter(l => shortLink(l.text)).map(({ text, start }) => ({
      text, range: { start: at[start], end: at[start + text.length - 1] }, decorations: { underline: true, pointerCursor: true }, activate: linkHandler.activate, hover: linkHandler.hover, leave: linkHandler.leave })).filter(l => l.range.start.y <= y && l.range.end.y >= y);
    done(links.length ? links : undefined);
  } };
}

/* Key repeat and approvals (security relevant). A dialog or menu is often operated with Enter or Esc, the focus then goes into the terminal, and the repeat of the held key would confirm an approval there.
   1. After a key that operated a dialog or menu (open when the key was pressed, or opened right after), its repeats go nowhere until keyup.
   2. While an approval is pending in a pane, repeats of Enter, digits and Esc never reach the PTY there. Normal repeat (arrows, backspace, letters, Enter without an approval) stays. */
const pressedKeys = new Set(), handledKeys = new Set();
const dialogOpen = () => !!document.querySelector('dialog[open], .menu:popover-open, .picker:popover-open');
const keyOf = e => e.code || e.key;
addEventListener('keydown', e => {
  const k = keyOf(e);
  if (!e.repeat) {
    pressedKeys.add(k); if (dialogOpen()) handledKeys.add(k); else handledKeys.delete(k);
    setTimeout(() => { if (pressedKeys.has(k) && dialogOpen()) handledKeys.add(k); }, 0); /* the key itself opened a dialog (activation runs after the event) */
    return;
  }
  if (dialogOpen()) handledKeys.add(k); /* the key was already held before the dialog opened and a repeat operates it: block until keyup */
  const f = panes[e.target.closest?.('.pane')?.dataset.id], approvalKey = f && f.state === 'waiting' && (e.key === 'Enter' || e.key === 'Escape' || /^[0-9]$/.test(e.key));
  if (handledKeys.has(k) || approvalKey) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
addEventListener('keyup', e => { const k = keyOf(e); pressedKeys.delete(k); handledKeys.delete(k); }, true);

/* The spoken call: once when a pane starts to need the user, in its own quiet live region (no duration, no progress). Cleared first, so that the same words can be said again later. */
let announceTimer; const announceIds = new Set(); /* several at almost the same moment are said together */
function announceCall(id) {
  const r = $('#announce'); if (!panes[id] || !r) return; announceIds.add(id); r.textContent = ''; clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    const l = [...announceIds].filter(x => panes[x]?.state === 'waiting'); announceIds.clear();
    r.textContent = l.map(x => { const f = panes[x], topic = topicOf(f); return tx(topic ? 'aria.call.topic' : 'aria.call', { name: f.name, topic }); }).join('. ');
  }, 60);
}
/* The text field of a terminal has a name of its own per window, in the language of the interface (xterm names it in English) */
const nameTerminalField = id => { const f = panes[id], t = el[id]?.querySelector('.xterm-helper-textarea'); if (f && t) t.setAttribute('aria-label', tx('aria.terminal', { name: f.name })); };

/* The only place where input goes to the PTY */
/* Replies of the terminal itself (device queries, cursor position, focus) are not user input */
const TERMINAL_REPLY = /^(\x1b\[(\?[\d;]*c|>[\d;]*c|\d+;\d+R|\?\d+;\d+\$y|[IO])|\x1bP[^\r\n\x1b]{0,200}\x1b\\|\x1b\][^\r\n\x07\x1b]{0,200}(\x07|\x1b\\))$/;
function toPty(id, d) { bridge.write(id, d, !TERMINAL_REPLY.test(d)); }

/* opts: resume (continue the remembered session), fresh (start new on purpose, the remembered one is forgotten), mode (approval mode of a new window, a name from the fixed list).
   The session id never comes here: the main process takes it from its own memory. */
async function startTerm(id, opts = {}) {
  if (!panes[id] || !el[id]) return false;
  const f = panes[id], host = el[id].querySelector('.term');
  const term = new Terminal({ ...terminalOptions(), theme: theme(), scrollback: 10000, allowProposedApi: true, cursorBlink: false, cursorInactiveStyle: 'outline', customGlyphs: true, macOptionIsMeta: true, linkHandler,
    windowsPty: platform === 'win32' ? { backend: 'conpty', buildNumber: 22621 } : undefined });
  const fit = new FitAddon.FitAddon(); term.loadAddon(fit);
  const u = new Unicode11Addon.Unicode11Addon(); term.loadAddon(u); term.unicode.activeVersion = '11';
  term.open(host); nameTerminalField(id);
  term.parser.registerOscHandler(7777, d => { t.extendedKeys = false; onFolderReport(id, d); return true; }); /* folder of the shell, checked in the main process */
  term.parser.registerOscHandler(52, d => { bridge.terminalCopy(id, d.slice(0, 1.4e6)).then(ok => { if (ok) toast(tx('term.copied')); }, () => {}); return true; }); /* a program copies (Claude Code after marking with the mouse); the main process checks */
  term.registerLinkProvider(webLinkProvider(id));
  term.registerLinkProvider(fileLinkProvider(id)); /* names of Markdown files and pictures (viewer.js) */
  term.onTitleChange(title => onTitle(id, title)); /* the window title of Claude Code: the main process turns it into the topic of the window */
  try { const w = new WebglAddon.WebglAddon(); w.onContextLoss(() => w.dispose()); term.loadAddon(w); } catch {} /* falls back to the DOM renderer */
  const t = TERM[id] = { term, fit, focusOnly: false, started: false, stuck: null, timer: null, extendedKeys: false };
  /* Claude Code asks with CSI ? u whether the terminal knows extended keys: whoever asks can read them. It counts until the shell is back at its prompt (OSC 7777). The question itself stays unanswered. */
  term.parser.registerCsiHandler({ prefix: '?', final: 'u' }, () => { t.extendedKeys = true; return true; });
  /* Bundled resize, about 50 ms */
  new ResizeObserver(() => fitSoon(id)).observe(host);
  term.onResize(({ cols, rows }) => { if (t.started) bridge.resize(id, cols, rows); });
  term.onData(d => {
    if (t.focusOnly && /^\x1b\[(<|M)/.test(d)) return; /* a click that only fetches the pane sends nothing */
    toPty(id, d);
  });
  term.attachCustomKeyEventHandler(e => keyFilter(id, e));
  host.addEventListener('paste', e => { e.preventDefault(); e.stopPropagation(); pasteText(id, e.clipboardData?.getData('text/plain') || ''); }, true);
  fitPane(id, true);
  const asked = { cols: term.cols, rows: term.rows }, r = await bridge.start({ id, folder: f.folder, kind: f.kind, ...asked, resume: opts.resume === true, fresh: opts.fresh === true, ...(Number.isInteger(opts.closed) ? { closed: opts.closed } : {}), mode: typeof opts.mode === 'string' ? opts.mode : 'normal', ...(typeof opts.signIn === 'string' && opts.signIn ? { signIn: opts.signIn } : {}), language: textLanguage() }).catch(e => ({ ok: false, error: 'shell', detail: String(e?.message || '').slice(0, 300) }));
  if (!panes[id] || TERM[id] !== t) { if (r.ok) bridge.end(id); return false; } /* closed in the meantime: end the late PTY at once */
  if (r.gone) { term.dispose(); delete TERM[id]; f.offer = { ...(f.offer || { at: Date.now() }), gone: true }; updatePane(id); renderSidebar(); return false; } /* the session is gone: say so and offer a new start */
  if (r.ok && r.folder && r.folder !== f.folder) { f.folder = r.folder; save(); } /* continuing starts in the folder of the session */
  if (r.ok && f.offer) { f.offer = null; renderSidebar(); renderTopbar(); }
  if (!r.ok) {
    const why = tx('err.' + (TEXTS['err.' + r.error] ? r.error : 'invalid'), { detail: typeof r.detail === 'string' ? r.detail : '' });
    if (f.offer) { term.dispose(); delete TERM[id]; f.offer = { ...f.offer, error: why }; updatePane(id); return false; } /* the card stays and says why, nothing is left behind for the next try */
    f.alive = false; term.write(`\r\n\x1b[2m${why}\x1b[0m\r\n`); updatePane(id); return false;
  }
  t.started = true; if (term.cols !== asked.cols || term.rows !== asked.rows) bridge.resize(id, term.cols, term.rows); /* the size changed while the shell was starting */ f.alive = true; updatePane(id); return true;
}
/* Follow the size in bundles (about 50 ms). The ResizeObserver is part of painting and does not fire in a hidden or minimized window: when the app itself changes a size, it calls this directly. */
function fitSoon(id) { const t = TERM[id]; if (!t) return; clearTimeout(t.timer); t.timer = setTimeout(() => fitPane(id), 50); }
function fitAllSoon() { Object.keys(TERM).forEach(fitSoon); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { arrange(true); fitAll(); } }); /* visible again: catch up once */
function fitPane(id) { const t = TERM[id]; if (!t || !el[id] || el[id].classList.contains('gone') && !el[id].classList.contains('maximized')) return; try { if (el[id].querySelector('.term').clientWidth > 20) { const d = t.fit.proposeDimensions(); /* at most as much as the main process accepts */
    if (d && Number.isFinite(d.cols) && Number.isFinite(d.rows)) { if (d.cols <= MAX_COLS && d.rows <= MAX_ROWS) t.fit.fit(); else { const c = Math.min(d.cols, MAX_COLS), r = Math.min(d.rows, MAX_ROWS); if (c !== t.term.cols || r !== t.term.rows) t.term.resize(c, r); } } } } catch {} updateRowHeight(id); }
/* The footer is exactly as high as one terminal line, at most one line is lost */
function updateRowHeight(id) { const t = TERM[id], s = el[id]?.querySelector('.xterm-screen'); if (!t || !s || !t.term.rows) return; const h = s.getBoundingClientRect().height / t.term.rows; if (h > 8 && Math.abs(h - (t.rowHeight || 0)) > .01) { t.rowHeight = h; el[id].style.setProperty('--row-px', h + 'px'); } }
function fitAll() { Object.keys(TERM).forEach(id => fitPane(id)); }
function applyOptions() { for (const t of Object.values(TERM)) Object.assign(t.term.options, terminalOptions(), { theme: theme() }); fitAll(); }

/* Keys: app shortcuts and protection of approvals. Returns true if xterm should handle the key. */
function keyFilter(id, e) {
  const t = TERM[id];
  if (e.type === 'keydown') {
    if (shortcutOf(e)) return false;
    if (!['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) seen(id); /* not for a key that is only held for a shortcut */
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 'c' && t.term.hasSelection()) { bridge.copy(t.term.getSelection()); t.term.clearSelection(); return false; }
    if (ctrl && k === 'v') { e.preventDefault(); bridge.clipboard().then(x => pasteText(id, x), () => toast(tx('term.pasteFailed'))); return false; } /* no ^V into the shell */
    /* Ctrl+Backspace deletes a word. xterm sends ^H, which PowerShell reads as a plain Backspace, so it goes out as Ctrl+W: that deletes a word in the shells, Claude Code and Codex. */
    if (ctrl && !e.shiftKey && e.key === 'Backspace' && !isMac()) { e.preventDefault(); toPty(id, '\x17'); return false; }
    /* Ctrl+X starts a key sequence in Claude Code (Ctrl+X Ctrl+S: send now). Held a little too long, its repeats would cancel the sequence again. */
    if (ctrl && !e.shiftKey && k === 'x' && e.repeat && t.extendedKeys) { e.preventDefault(); return false; }
    /* Shift+Enter (new line) and Ctrl+Enter (send now) would both arrive as a plain Enter. Only for a program that can read them, a shell keeps its Enter. */
    if (e.key === 'Enter' && t.extendedKeys && !e.isComposing && !e.altKey && !e.metaKey && e.shiftKey !== e.ctrlKey) { e.preventDefault(); toPty(id, e.shiftKey ? '\x1b[13;2u' : '\x1b[13;5u'); return false; }
  }
  return true;
}
/* Pasting: several lines never submit themselves */
function pasteText(id, text) {
  const t = TERM[id]; if (!t) return; seen(id);
  text = text.replace(/\r\n?/g, '\n'); if (!text) return;
  if (!t.term.modes.bracketedPasteMode) text = text.replace(/\n+$/, '').replace(/\n/g, ' ');
  t.term.paste(text);
}
/* Files dragged into a terminal: their paths go into the input like a paste, nothing is sent. Quoted, because a file name can contain characters a shell would act on.
   Windows: double quotes (Claude Code and Codex read those too), single ones if PowerShell would replace something inside double quotes. It also accepts typographic quotes as quotes. */
function quotePath(p, win = platform === 'win32') {
  if (!win) return p.replace(/[^\p{L}\p{M}\p{N}_@%+=:,./-]/gu, '\\$&');
  if (/^[\p{L}\p{M}\p{N}_:\\/.-]+$/u.test(p)) return p;
  return /[$`\u201c-\u201e]/.test(p) ? "'" + p.replace(/['\u2018-\u201b]/g, '$&$&') + "'" : '"' + p + '"';
}
function dropFiles(id, files) {
  const f = panes[id]; if (!TERM[id]?.started || !f?.alive) return;
  if (f.guard || f.state === 'waiting') return toast(tx('diag.all.wait', { name: f.name })); /* it would land in the approval */
  const paths = [...files].map(x => bridge.filePath(x)).filter(p => p && !/[\u0000-\u001f\u007f-\u009f]/.test(p)); if (!paths.length) return toast(tx('term.dropFailed'));
  focusPane(id); pasteText(id, paths.map(p => quotePath(p)).join(' '));
}
{
  const target = e => { const p = e.target.closest?.('.term')?.closest('.pane'), id = p?.dataset.id; return id && TERM[id]?.started && panes[id]?.alive ? p : null; };
  const mark = p => { for (const x of document.querySelectorAll('.pane.dropping')) if (x !== p) x.classList.remove('dropping'); p?.classList.add('dropping'); };
  const withFiles = e => !!e.dataTransfer?.types.includes('Files');
  for (const n of ['dragenter', 'dragover']) document.addEventListener(n, e => { if (!withFiles(e)) return; e.preventDefault(); const p = target(e); e.dataTransfer.dropEffect = p ? 'copy' : 'none'; mark(p); }, true);
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) mark(null); }, true);
  document.addEventListener('drop', e => { mark(null); if (!withFiles(e)) return; e.preventDefault(); e.stopPropagation(); const p = target(e); if (p) dropFiles(p.dataset.id, e.dataTransfer.files); }, true);
}
/* The main process holds the typing guard. Here there is only the hint about it. */
bridge.onGuard((id, on) => { if (panes[id]) { panes[id].guard = on; updatePane(id); } });

bridge.onData((id, d) => { const t = TERM[id]; if (t) t.term.write(d, () => bridge.ack(id, d.length)); else bridge.ack(id, d.length); });
const bumpSeq = f => { f.seq = (f.seq || 0) + 1; }; /* one number per pane: answers that started with an older one are dropped */
bridge.onEnd(id => { const f = panes[id]; if (!f) return; bumpSeq(f); f.alive = false; f.state = 'ready'; f.agents = 0; f.mode = null; f.model = ''; f.context = null; f.changes = null; f.topic = ''; f.running = ''; TERM[id]?.term.write(`\r\n\x1b[2m${tx('term.ended')}\x1b[0m\r\n`); if (panes[id]) panes[id].guard = false; updatePane(id); renderSidebar(); renderTopbar(); });
bridge.onState((id, st) => {
  const f = panes[id]; if (!f) return; const before = f.state, isNew = st.state !== before, wasFinished = isFinished(f);
  Object.assign(f, { state: st.state, since: st.since, agents: st.agents.length, mode: st.mode || null });
  if (!isFinished(f)) f.unseen = false; else if (!wasFinished) f.unseen = true; /* newly done: green until the user has been there */
  if (isNew && st.state === 'done') successUntil = Date.now() + 4000;
  if (isNew && st.state === 'waiting') announceCall(id);
  updatePane(id); renderSidebar(); renderTopbar(); if (isNew) animate(id); if (observerOpen) renderObserver();
  if (isNew && st.state === 'done') loadBranch(id);
});
/* The program that really runs in the window, empty: the kind it was opened as */
bridge.onProgram((id, kind) => { const f = panes[id]; if (!f) return; f.running = kind; order.forEach(updatePane); renderSidebar(); });
/* Model and context come from the status line of Claude Code, null means: session over */
bridge.onValues((id, w) => { const f = panes[id]; if (!f) return; const isNew = !f.model && !f.context; f.model = w?.model || ''; f.context = w?.context || null; if (!w) f.changes = null; updatePane(id); if (isNew && w) loadChanges(id); });
/* Uncommitted changes: reported by the main process after tool runs, otherwise every 10 seconds, only for panes with Claude data */
bridge.onChanges((id, a) => { const f = panes[id]; if (f && f.alive !== false && JSON.stringify(f.changes) !== JSON.stringify(a)) { f.changes = a; updatePane(id); } });
/* The shell has reported its folder. Name, icon, branch and changes follow the project (Git root), not every subfolder. */
async function onFolderReport(id, data) {
  const r = await bridge.reportFolder(id, data), f = panes[id]; if (!r || !f) return;
  const changed = f.folder !== r.folder; f.folder = r.folder;
  if (f.project === r.project) { if (changed) { updatePane(id); loadBranch(id); loadChanges(id); } return save(); } /* the tooltip with the full path follows subfolders too */
  bumpSeq(f); f.project = r.project; f.name = projectName(r.project); f.icon = iconOfProject(r.project); ensureIcon(r.project); f.branch = ''; f.changes = null; rememberFolder(r.project);
  updatePane(id); renderSidebar(); renderTopbar(); if (observerOpen) renderObserver(); loadBranch(id); loadChanges(id); save();
}
async function loadChanges(id) {
  const f = panes[id]; if (!f || f.alive === false || !(f.model || f.context)) return; const n = f.seq, a = await bridge.changes(id), g = panes[id];
  if (!g || g.seq !== n || a?.stale || g.alive === false) return; if (JSON.stringify(g.changes) !== JSON.stringify(a)) { g.changes = a; updatePane(id); }
}
/* Limits of the account: the latest value from all panes */
bridge.onLimits(l => { limits = l || {}; renderSidebar(); order.forEach(id => panes[id]?.state === 'limit' && updatePane(id)); if (observerOpen) renderObserver(); });
async function loadBranch(id) { const f = panes[id]; if (!f) return; const n = f.seq, z = await bridge.branch(id), g = panes[id]; if (!g || g.seq !== n || typeof z !== 'string') return; if (g.branch !== z) { g.branch = z; updatePane(id); } }
setInterval(() => order.forEach(id => { loadBranch(id); loadChanges(id); }), 10000);

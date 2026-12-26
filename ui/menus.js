'use strict';
/* Commands, menus, palette, dialogs, hints and tooltips. */
const COMMANDS = {
  palette: { get label() { return tx('cmd.palette'); }, icon: 'search', keys: 'C S p', run: () => openPalette(), silent: true },
  nextCall: { get label() { return tx('cmd.nextCall'); }, icon: 'arrow-right', keys: 'C S a', run: focusNextCall, available: () => waitingPanes().length },
  new: { get label() { return tx('cmd.new'); }, icon: 'plus', keys: 'C S s', macKeys: ['C t', 'C S s'], run: () => openNewDialog() },
  splitRight: { get label() { return tx('cmd.splitRight'); }, icon: 'square-split-horizontal', keys: ['C S e', 'C S d', 'A C ArrowRight'], macKeys: ['C d', 'C S e', 'C K ArrowRight'], run: () => active && openNewDialog(active, 'x'), available: () => active },
  splitLeft: { get label() { return tx('cmd.splitLeft'); }, icon: 'square-split-horizontal', keys: 'A C ArrowLeft', macKeys: 'C K ArrowLeft', run: () => active && openNewDialog(active, 'x', true), available: () => active },
  splitDown: { get label() { return tx('cmd.splitDown'); }, icon: 'square-split-vertical', keys: ['C S o', 'A C ArrowDown'], macKeys: ['C S d', 'C S o', 'C K ArrowDown'], run: () => active && openNewDialog(active, 'y'), available: () => active },
  splitUp: { get label() { return tx('cmd.splitUp'); }, icon: 'square-split-vertical', keys: 'A C ArrowUp', macKeys: 'C K ArrowUp', run: () => active && openNewDialog(active, 'y', true), available: () => active },
  maximize: { get label() { return tx('cmd.maximize'); }, icon: 'maximize-2', keys: 'C S Enter', run: () => toggleMaximize(), available: () => active },
  hide: { get label() { return tx('cmd.hide'); }, icon: 'eye-off', keys: 'C S h', run: () => hidePane(), available: () => active },
  showHidden: { get label() { return tx('cmd.showHidden'); }, icon: 'eye', keys: 'C S u', run: showLastHidden, available: () => hiddenIds().length },
  showAllHidden: { get label() { return tx('cmd.showAllHidden'); }, icon: 'eye', run: showAllHidden, available: () => hiddenIds().length > 1 },
  close: { get label() { return tx('cmd.close'); }, icon: 'x', keys: 'C S x', macKeys: ['C w', 'C S x'], run: () => active && closePane(active), available: () => active },
  reopen: { get label() { return tx('closed.command'); }, icon: 'history', keys: 'C S t', run: () => reopenClosed() },
  previous: { get label() { return tx('cmd.previous'); }, icon: 'arrow-left', macKeys: 'C [', run: () => cyclePane(-1), available: () => visibleIds().length > 1 },
  next: { get label() { return tx('cmd.next'); }, icon: 'arrow-right', macKeys: 'C ]', run: () => cyclePane(1), available: () => visibleIds().length > 1 },
  fontLarger: { get label() { return tx('cmd.fontLarger'); }, icon: 'plus', keys: ['C =', 'C +', 'C S +'], run: () => stepFont(1) },
  fontSmaller: { get label() { return tx('cmd.fontSmaller'); }, icon: 'minus', keys: 'C -', run: () => stepFont(-1) },
  fontReset: { get label() { return tx('cmd.fontReset'); }, icon: 'minus', keys: 'C 0', run: () => stepFont(0) },
  sidebar: { get label() { return tx('cmd.sidebar'); }, icon: 'panel-left', keys: 'C S b', run: () => { if (focusMode) { focusMode = false; if (settings.sidebar !== 'off') return renderAll(); } if (settings.sidebar === 'off') return updateSettings({ sidebar: sidebarBefore }); sidebarBefore = settings.sidebar; updateSettings({ sidebar: 'off' }); } },
  focusMode: { get label() { return tx('cmd.focusMode'); }, icon: 'focus', keys: 'C S f', run: () => { focusMode = !focusMode; renderAll(); focusTerminal(active); } },
  observer: { get label() { return tx('cmd.observer'); }, icon: 'eye', keys: 'C S l', run: () => { observerOpen = focusMode ? true : !observerOpen; focusMode = false; renderAll(); if (!observerOpen) focusTerminal(active); } },
  layoutGrid: { get label() { return tx('cmd.layoutGrid'); }, icon: 'layout-grid', run: () => setLayout('grid'), available: () => visibleIds().length },
  layoutColumns: { get label() { return tx('cmd.layoutColumns'); }, icon: 'columns-3', run: () => setLayout('columns'), available: () => visibleIds().length },
  layoutRows: { get label() { return tx('cmd.layoutRows'); }, icon: 'rows-2', run: () => setLayout('rows'), available: () => visibleIds().length },
  layoutMain: { get label() { return tx('cmd.layoutMain'); }, icon: 'layout-panel-left', run: () => setLayout('main'), available: () => visibleIds().length },
  layoutBack: { get label() { return tx('cmd.layoutBack'); }, icon: 'undo-2', keys: 'C S z', run: restoreLayout },
  settings: { get label() { return tx('cmd.settings'); }, icon: 'settings-2', keys: 'C ,', run: () => { const m = $('#settingsMenu'); m.matches(':popover-open') ? m.hidePopover() : m.showPopover(); } },
  changes: { get label() { return tx('cmd.changes'); }, icon: 'file-diff', run: () => openSheet(), available: () => active && panes[active]?.changes },
  rules: { get label() { return tx('rules.command'); }, icon: 'search', run: () => { const f = panes[active]; if (f) rulesOpen(f.project || f.folder); } }, /* also the way back after "Nicht mehr erinnern" */
  diagnosis: { get label() { return tx('diag.command'); }, icon: 'search', run: () => { observerOpen = true; focusMode = false; observerView = 'diagnosis'; renderAll(); diagRefreshChoices(true); } },
  renameWindow: { get label() { return tx('rename.command'); }, icon: 'pencil', run: () => openRename(), available: () => active },
  changeIcon: { get label() { return tx('icon.change'); }, icon: 'shapes', run: () => openIconPicker(active, $(`.pane[data-id="${active}"] .head-icon`)), available: () => active },
  resumeAll: { get label() { return tx('resume.command.all'); }, icon: 'history', run: () => continueAll(), available: () => offerIds().some(id => !panes[id].offer.gone) },
  resumeActive: { get label() { return tx('resume.command'); }, icon: 'history', run: () => continuePane(active, true), available: () => active && panes[active]?.offer && !panes[active].offer.gone },
  setup: { get label() { return tx('setup.command'); }, icon: 'settings-2', run: () => openSetup() },
  layout: { get label() { return tx('cmd.layout'); }, icon: 'layout-grid', run: () => {}, silent: true }
};
const isMac = () => platform === 'darwin';
/* Shortcuts in a placeholder notation: C = Ctrl (Mac: Cmd), S = Shift, A = Alt (Mac: Option), K = Ctrl on the Mac. In a list the first one is displayed.
   Windows specialty: Ctrl+D stays free (ends the shell and Claude Code), and so do Ctrl+Shift+- and Ctrl+_ (undo in Claude Code). */
const keysFor = b => { const x = isMac() ? (b.macKeys ?? b.keys) : b.keys; return x ? [].concat(x) : []; };
const keysLabel = b => {
  const s = keysFor(COMMANDS[b] || {})[0]; if (!s) return '';
  const mac = { C: '⌘', S: '⇧', A: '⌥', K: '⌃', Enter: '↩', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }, win = { C: 'Ctrl', S: 'Shift', A: 'Alt', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
  return isMac() ? s.split(' ').map(x => mac[x] || x.toUpperCase()).join('') : s.split(' ').map(x => win[x] || x.toUpperCase()).join(' ');
};
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
function shortcutOf(e) {
  const mac = isMac(); if (e.getModifierState?.('AltGraph')) return null; /* AltGr (Ctrl+Alt) does not count */
  if (!(mac ? e.metaKey : e.ctrlKey) || (!mac && e.metaKey)) return null;
  const mods = ['C', e.shiftKey && 'S', e.altKey && 'A', mac && e.ctrlKey && 'K'].filter(Boolean).sort().join('');
  const t = e.code === 'Comma' ? ',' : e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (ARROWS[e.key] && (mods === 'CS' || (mac && mods === 'AC'))) return { neighbor: ARROWS[e.key] }; /* switch panes */
  for (const [k, b] of Object.entries(COMMANDS)) for (const s of keysFor(b)) { const p = s.split(' '); if (p.at(-1) === t && p.slice(0, -1).sort().join('') === mods) return { command: k }; }
  return null;
}
/* A shortcut that opens a panel brings the keyboard into it (the way out of a terminal: Tab and Shift+Tab belong to the shell). Esc closes it again and returns to the terminal. */
const FOCUS_INTO = { settings: '#settingsMenu', observer: '#observer', diagnosis: '#observer' };
function focusInto(sel) { const p = $(sel); if (p && !p.hidden && (!p.matches('[popover]') || p.matches(':popover-open'))) p.querySelector('button, input, select, [tabindex="0"]')?.focus({ focusVisible: true }); }
addEventListener('keydown', e => {
  const k = shortcutOf(e); if (!k) return; e.preventDefault(); e.stopPropagation();
  if (k.neighbor) return !$('dialog[open]') && focusNeighbor(...k.neighbor);
  if ($('#ask').open || ($('dialog[open]') && k.command !== 'palette')) return; const b = COMMANDS[k.command]; if (!b.available || b.available()) { b.run(); if (FOCUS_INTO[k.command]) focusInto(FOCUS_INTO[k.command]); }
}, true);

/* ---------- Dialogs ---------- */
let resolveAsk;
function ask({ title, text, yes, no }) {
  const d = $('#ask'); if (d.open) return Promise.resolve(false); d.returnValue = ''; d.innerHTML = `<h2>${esc(title)}</h2>${[text].flat().map(t => `<p>${esc(t)}</p>`).join('')}<div class="actions"><button class="btn" data-answer="no">${esc(no)}</button><button class="btn main" data-answer="yes">${esc(yes)}</button></div>`;
  return new Promise(ok => { resolveAsk = ok; d.showModal(); d.querySelector('[data-answer="no"]').focus(); });
}
/* The answer comes right on the click or on Esc, not only with the close event: Chrome reports that with the next frame, and a hidden or minimized window paints none. */
function answerDialog(yes) { const ok = resolveAsk; resolveAsk = null; if ($('#ask').open) $('#ask').close(); ok?.(yes); }
$('#ask').addEventListener('click', e => { const w = e.target.closest('[data-answer]')?.dataset.answer; if (w) answerDialog(w === 'yes'); });
$('#ask').addEventListener('cancel', e => { e.preventDefault(); answerDialog(false); });
$('#ask').addEventListener('close', () => { if (!$('#ask').open) answerDialog(false); });

const cyclePane = d => { const l = visibleIds(); if (l.length > 1) focusPane(l[(l.indexOf(active) + d + l.length) % l.length]); };
/* Terminal font in steps of 1 px, same setting and same limits as in the menu */
function stepFont(d) { const g = d === 0 ? 14 : clamp(settings.fontSize + d, 11, 24); if (g !== settings.fontSize) updateSettings({ fontSize: g }); toast(tx('font.toast', { n: g })); }
let newAvailable = {}; /* which programs are installed (Codex and OpenCode can be missing here) */
const missingKind = k => (k === 'codex' || k === 'opencode') && newAvailable[k] === false;
/* OpenCode can start through a script of the user, for example with a local model. The main process keeps the path. */
let openScript = { name: '', path: '' };
const openRowHtml = () => `<h3>${esc(tx('open.title'))}</h3><div class="item"><span${openScript.path ? ` data-tip="${esc(openScript.path)}"` : ''}>${esc(openScript.name || tx('open.plain'))}</span><div class="seg" role="group" aria-label="${esc(tx('open.title'))}"><button data-open="choose">${esc(tx('open.choose'))}</button>${openScript.name ? `<button data-open="reset">${esc(tx('open.reset'))}</button>` : ''}</div></div><p class="mode-hint" role="status">${esc(tx(openScript.name ? 'open.hint.script' : 'open.hint.plain'))}</p>`;
let newKind = 'claude', newTarget = { id: null, dir: null, before: false };
/* The approval mode of the window to be opened: always "normal" when the question opens and when the kind changes, never remembered. The list is the same as in resume.js (the main process decides). */
let newMode = 'normal'; const NEW_MODES = { claude: ['normal', 'edits', 'auto', 'free'], codex: ['normal', 'auto'] };
const modeRowHtml = () => { if (newKind === 'opencode') return openRowHtml(); const l = NEW_MODES[newKind]; if (!l) return ''; return `<h3>${esc(tx('mode.title'))}</h3><div class="seg modes" role="group" aria-label="${esc(tx('mode.title'))}">${l.map(m => `<button data-approval="${m}" aria-pressed="${newMode === m}">${esc(tx('mode.' + m))}</button>`).join('')}</div><p class="mode-hint" role="status">${esc(tx(`mode.hint.${newKind}.${newMode}`))}</p>`; };
const normPath = p => { const t = String(p).replace(/[\\/]+$/, ''); return platform === 'win32' ? t.toLowerCase() : t; };
/* One question for "new terminal", "split right" and "split down". Pane and direction are fixed on opening, even if choosing takes longer. */
function openNewDialog(target = active, dir = null, before = false) {
  const d = $('#newDialog'); if (d.open) return; $$('.menu:popover-open').forEach(x => x.hidePopover());
  newMode = 'normal'; newTarget = { id: panes[target] ? target : null, dir, before }; if (panes[newTarget.id]) newKind = panes[newTarget.id].kind; suggested = []; suggestToken++; if (missingKind(newKind)) newKind = 'claude'; renderNewDialog(); d.showModal(); bridge.openCodeScript().then(s => { if (s) { openScript = s; if (d.open && newKind === 'opencode') renderNewDialog(); } }).catch(() => {}); bridge.tipsAvailable().then(a => { const was = newAvailable; newAvailable = a || {}; if (missingKind(newKind)) newKind = 'claude'; if (d.open && (was.codex !== newAvailable.codex || was.opencode !== newAvailable.opencode)) { renderNewDialog(); $('#newDialog [data-same], #newDialog [data-folder], #newDialog [data-cmd="choose"]')?.focus(); } }).catch(() => {}); $('#newDialog [data-same], #newDialog [data-folder], #newDialog [data-cmd="choose"]')?.focus(); loadSuggestions();
}
/* Projects found next to the known ones, only looked up when the question opens. Nothing is opened by itself. */
let suggested = [], suggestToken = 0;
const suggestedHtml = () => suggested.length ? `<h3>${esc(tx('new.found'))}</h3>${suggested.map(o => `<button class="item" data-folder="${esc(o)}" data-tip="${esc(o)}">${ic('folder')}<span>${esc(projectName(o))}</span><kbd>${esc(o.length > 38 ? '…' + o.slice(-36) : o)}</kbd></button>`).join('')}` : '';
async function loadSuggestions() {
  const n = ++suggestToken; suggested = []; let r = null; const known = [...new Set([...recent, ...order.map(id => panes[id].project)])];
  try { r = await bridge.suggestProjects(known); } catch {}
  if (n !== suggestToken || !$('#newDialog').open || !Array.isArray(r)) return; /* answer for an earlier question or a closed one */
  const shown = new Set(known.map(normPath)); suggested = r.filter(x => typeof x === 'string' && !shown.has(normPath(x))).slice(0, 8);
  const box = $('#newDialog .suggested'); if (box) { box.innerHTML = suggestedHtml(); }
}
function renderNewDialog() {
  const d = $('#newDialog'), f = panes[newTarget.id], project = f ? f.project || f.folder : null, others = recent.filter(o => !project || normPath(o) !== normPath(project));
  d.innerHTML = `<header><h2>${esc(tx('new.title'))}</h2>${iconButton('close', 'x', tx('common.close'), 'small')}</header>
    <div class="item"><span>${esc(tx('kind.type'))}</span><div class="seg" role="group">${[['claude', tx('kind.claude')], ['codex', tx('kind.codex')], ['opencode', tx('kind.opencode')], ['terminal', tx('kind.terminal')]].map(([k, t]) => { const off = missingKind(k); return `<button data-kind="${k}" aria-pressed="${newKind === k}"${off ? ` disabled data-tip="${esc(tx('new.kind.missing', { name: t }))}"` : ''}>${t}</button>`; }).join('')}</div></div>
    ${modeRowHtml()}
    ${f ? `<h3>${esc(tx('new.same'))}</h3><button class="item" data-same data-folder="${esc(f.folder)}" data-tip="${esc(f.folder)}">${pixelIcon(newTarget.id)}<span>${esc(f.name)}</span><kbd>${esc(f.folder.length > 38 ? '…' + f.folder.slice(-36) : f.folder)}</kbd></button>` : ''}
    ${closedChats.length ? `<h3>${esc(tx('closed.title'))}</h3>${closedChats.slice(0, 5).map(c => `<button class="item" data-closed="${c.key}" data-tip="${esc(c.folder)}">${ic('history')}<span>${esc(closedName(c))}</span><kbd>${esc(closedInfo(c))}</kbd></button>`).join('')}` : ''}
    <h3>${esc(tx('new.other'))}</h3>${others.map(o => `<button class="item" data-folder="${esc(o)}" data-tip="${esc(o)}">${ic('folder')}<span>${esc(projectName(o))}</span><kbd>${esc(o.length > 38 ? '…' + o.slice(-36) : o)}</kbd></button>`).join('')}
    <div class="suggested" aria-live="polite">${suggestedHtml()}</div>
    <div class="dialog-foot"><button class="btn" data-cmd="choose">${ic('folder', 'sm')}${esc(tx('new.choose'))}</button></div>`;
  drawIcons();
}
async function openWith(folder, kind = newKind, z = newTarget, mode = newMode) { /* kind and target are fixed at the click, even if there is waiting before it */
  $('#newDialog').close(); if (!await bridge.folderExists(folder)) { recent = recent.filter(x => x !== folder); save(); return toast(tx('new.gone')); }
  newMode = 'normal'; await openPane(folder, kind, z.id && panes[z.id] ? z.id : active, z.dir, undefined, z.before, NEW_MODES[kind]?.includes(mode) ? mode : 'normal');
}
$('#newDialog').addEventListener('click', async e => {
  const q = s => e.target.closest(s); let x;
  if (e.target === $('#newDialog') || q('[data-cmd="close"]')) return $('#newDialog').close();
  if (x = q('[data-kind]')) { newKind = x.dataset.kind; newMode = 'normal'; renderNewDialog(); return $(`#newDialog [data-kind="${newKind}"]`).focus(); }
  if (x = q('[data-open]')) { const how = x.dataset.open, s = await (how === 'choose' ? bridge.openCodeChoose() : bridge.openCodeReset()).catch(() => null); if (s) { openScript = s; if (s.refused) toast(tx('open.refused')); } if ($('#newDialog').open) { renderNewDialog(); $('#newDialog [data-open]')?.focus(); } return; }
  if (x = q('[data-approval]')) { if (NEW_MODES[newKind]?.includes(x.dataset.approval)) newMode = x.dataset.approval; renderNewDialog(); return $(`#newDialog [data-approval="${newMode}"]`)?.focus(); }
  if (x = q('[data-closed]')) { const z = newTarget; $('#newDialog').close(); return reopenClosed(+x.dataset.closed, z); }
  if (x = q('[data-folder]')) return openWith(x.dataset.folder);
  if (q('[data-cmd="choose"]')) { const kind = newKind, z = newTarget, md = newMode, o = await bridge.chooseFolder(); if (o) openWith(o, kind, z, md); }
});
/* Arrow keys choose, Enter takes. The Enter is consumed here so that no key press reaches the terminal. */
$('#newDialog').addEventListener('keydown', e => {
  const l = $$('#newDialog [data-folder], #newDialog [data-closed], #newDialog [data-cmd="choose"]'), i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (d) { e.preventDefault(); if (l.length) l[i < 0 ? (d > 0 ? 0 : l.length - 1) : (i + d + l.length) % l.length].focus(); } /* without a selection, arrow up jumps to the last entry */
  else if (e.key === 'Enter' && e.target.matches('button')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
});
$('#newDialog').addEventListener('close', () => { newMode = 'normal'; }); /* nothing of the choice stays */
$('#newDialog').addEventListener('close', () => setTimeout(() => { if (!$('dialog[open]')) focusTerminal(active); }, 60));

/* ---------- Palette ---------- */
let hits = [], selected = 0;
function openPalette() {
  if ($('#ask').open || setupIsOpen()) return; const p = $('#palette'); if (p.open) return p.close(); $$('.menu:popover-open').forEach(x => x.hidePopover());
  p.innerHTML = `<label>${ic('search')}<input id="search" placeholder="${esc(tx('palette.placeholder'))}" aria-label="${esc(tx('palette.placeholder'))}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="hits"></label><div id="hits" role="listbox"></div>`;
  selected = 0; search(''); p.showModal(); const i = $('#search'); i.oninput = () => { selected = 0; search(i.value); };
  i.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && hits.length) { e.preventDefault(); selected = (selected + d + hits.length) % hits.length; search(i.value); } if (e.key === 'Enter') { e.preventDefault(); pick(selected); } };
}
function search(q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), matches = t => w.every(x => t.toLowerCase().includes(x));
  const s = [...waitingPanes(), ...order.filter(id => panes[id].state !== 'waiting')].filter(id => matches(panes[id].name + ' ' + topicOf(panes[id]) + ' ' + stateText(panes[id]) + (isHidden(id) ? ' ' + tx('pane.hidden') : ''))).map(id => ({ group: tx('palette.terminals'), html: `${pixelIcon(id)}<span>${esc(panes[id].name)}${topicOf(panes[id]) ? `<span class="topic">${esc(topicOf(panes[id]))}</span>` : ''}</span>${hiddenMark(panes[id])}${glyph(panes[id].state)}<kbd class="num">${esc(stateText(panes[id]))}</kbd>`, run: () => focusPane(id) }));
  const b = Object.entries(COMMANDS).filter(([, x]) => !x.silent && (!x.available || x.available()) && matches(x.label)).map(([k, x]) => ({ group: tx('palette.commands'), html: `${ic(x.icon)}<span>${esc(x.label)}</span><kbd>${keysLabel(k)}</kbd>`, run: x.run }));
  const p = profiles.filter(x => matches(tx('palette.profile') + ' ' + x.name)).map(x => ({ group: tx('palette.profiles'), html: `${ic('layout-panel-left')}<span>${esc(x.name)}</span><kbd>${esc(tx('palette.layout'))}</kbd>`, run: () => loadProfile(x.name) }));
  const c = closedChats.filter(x => matches(tx('closed.title') + ' ' + closedName(x) + ' ' + closedInfo(x))).map(x => ({ group: tx('closed.title'), html: `${ic('history')}<span>${esc(closedName(x))}</span><kbd>${esc(closedInfo(x))}</kbd>`, run: () => reopenClosed(x.key) }));
  hits = [...s, ...(w.length ? c : c.slice(0, 5)), ...p, ...b]; let g = '';
  $('#hits').innerHTML = hits.map((t, i) => `${t.group !== g ? `<h3>${g = t.group}</h3>` : ''}<button class="item" role="option" tabindex="-1" data-index="${i}" aria-selected="${i === selected}">${t.html}</button>`).join('') || `<p class="empty">${esc(tx('palette.none'))}</p>`;
  drawIcons(); $('#hits [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function pick(i) { const t = hits[i]; $('#palette').close(); t?.run(); }
$('#palette').addEventListener('click', e => { if (e.target === $('#palette')) return $('#palette').close(); const i = e.target.closest('[data-index]'); if (i) pick(+i.dataset.index); });
$('#palette').addEventListener('pointermove', e => { const i = e.target.closest('[data-index]'); if (i && +i.dataset.index !== selected) { selected = +i.dataset.index; $$('#hits [data-index]').forEach(x => x.setAttribute('aria-selected', +x.dataset.index === selected)); } });
$('#palette').addEventListener('close', () => focusTerminal(active));

/* ---------- Menus ---------- */
const seg = (k, l) => `<div class="seg" role="group">${l.map(([v, t]) => `<button data-setting="${k}" data-value="${v}" aria-pressed="${String(settings[k]) === String(v)}">${t}</button>`).join('')}</div>`;
const stepper = (k, text, value) => `<div class="item"><span>${text}</span><div class="seg"><button data-step="${k}" data-delta="-1" aria-label="${esc(tx('set.smaller', { text }))}">${ic('minus', 'sm')}</button><output class="num">${value}</output><button data-step="${k}" data-delta="1" aria-label="${esc(tx('set.larger', { text }))}">${ic('plus', 'sm')}</button></div></div>`;
const checkItem = (k, t) => `<button class="item" data-toggle="${k}" role="menuitemcheckbox" aria-checked="${settings[k]}"><span>${t}</span>${settings[k] ? ic('check') : ''}</button>`;
const commandItem = (b, t, on) => `<button class="item" data-cmd="${b}">${ic(COMMANDS[b].icon)}<span>${t || COMMANDS[b].label}</span>${on ? ic('check') : `<kbd>${keysLabel(b)}</kbd>`}</button>`;
const avatarPicker = () => `<h3>${esc(tx('set.avatar'))}<span>${esc(avatarName())}</span></h3><div class="avatars" role="radiogroup" aria-label="${esc(tx('set.avatar.aria'))}">${AVATARS.list.map(a => `<button role="radio" data-pick-avatar="${a.id}" aria-checked="${a.id === settings.avatar}" aria-label="${esc(a.name)}, ${esc(tx(`avatar.${a.id}.kind`))}" data-tip="${esc(a.name)}" data-tip2="${esc(tx(`avatar.${a.id}.motto`))}">${avatarCanvas(24, a.id)}</button>`).join('')}</div>${checkItem('avatarColored', esc(tx('set.avatar.colored')))}${checkItem('avatarMoves', esc(tx('set.avatar.moves')))}`;
let addingProfile = false;
function layoutMenu() {
  const z = (b, t, kind) => `<button class="item" data-cmd="${b}">${ic(COMMANDS[b].icon)}<span>${t}</span><kbd class="num">${visibleIds().length ? sizeTextFor(kind) : ''}</kbd>${layout === kind ? ic('check') : '<i class="slot"></i>'}</button>`;
  return `<h3>${esc(tx('lay.title'))}<em>${esc(tx('lay.hint'))}</em></h3>${z('layoutGrid', esc(tx('lay.grid')), 'grid')}${z('layoutMain', esc(tx('lay.main')), 'main')}${z('layoutColumns', esc(tx('lay.columns')), 'columns')}${z('layoutRows', esc(tx('lay.rows')), 'rows')}<hr>${commandItem('maximize', esc(tx(maximized ? 'pane.restore' : 'lay.maximize')))}${commandItem('layoutBack')}<hr>
    <h3>${esc(tx('lay.profiles'))}</h3>${profiles.map(p => `<div class="item profile"><button data-load-profile="${esc(p.name)}">${esc(p.name)}</button><button class="icon-btn small" data-delete-profile="${esc(p.name)}" data-tip="${esc(tx('lay.delete'))}" aria-label="${esc(tx('lay.delete.aria', { name: p.name }))}">${ic('x', 'sm')}</button></div>`).join('')}
    ${addingProfile ? `<form class="item profile-form"><input id="profileName" maxlength="40" placeholder="${esc(tx('lay.placeholder'))}" aria-label="${esc(tx('lay.name.aria'))}" autocomplete="off"></form>` : `<button class="item" data-new-profile>${ic('plus')}<span>${esc(tx('lay.save'))}</span></button>`}`;
}
/* The hidden windows, the last one first */
const hiddenMenu = () => { const l = hiddenIds().reverse(); return `<h3>${esc(tx('hidden.menu'))}</h3>${l.map(id => { const f = panes[id], topic = topicOf(f); return `<button class="item" data-show="${id}">${pixelIcon(id)}<span class="name">${esc(f.name)}${topic ? `<span class="topic">${esc(topic)}</span>` : ''}</span>${glyph(f.state)}<kbd class="num">${esc(stateText(f))}</kbd></button>`; }).join('')}${l.length > 1 ? `<hr>${commandItem('showAllHidden', esc(tx('hidden.all')))}` : ''}`; };
const MENUS = {
  hiddenMenu,
  settingsMenu: () => `${stepper('fontSize', tx('set.font'), settings.fontSize + ' px')}${stepper('ui', tx('set.ui'), Math.round(settings.ui * 100) + ' %')}<hr>
    <div class="item"><span>${esc(tx('lang.label'))}</span>${seg('lang', [['en', esc(tx('lang.en'))], ['de', esc(tx('lang.de'))]])}</div><hr>
    <h3>${esc(tx('set.sidebar'))}</h3><div class="item">${seg('sidebar', [['full', esc(tx('set.wide'))], ['icons', esc(tx('set.narrow'))], ['off', esc(tx('set.off'))]])}</div>
    <div class="item"><span>${esc(tx('side.sort.label'))}</span>${seg('sidebarSort', [['project', tx('side.sort.project')], ['importance', tx('side.sort.importance')]])}</div>
    <div class="item"><span>${esc(tx('limits.setting'))}</span>${seg('limits', [['claude', tx('limits.claude')], ['codex', tx('limits.codex')], ['both', tx('limits.both')], ['off', tx('limits.off')]])}</div>
    <h3>${esc(tx('set.footer'))}</h3>${checkItem('showBranch', esc(tx('set.branch')))}${checkItem('showChanges', esc(tx('set.changes')))}${checkItem('showModel', esc(tx('set.model')))}${checkItem('showContext', esc(tx('set.context')))}<hr>
    <h3>${esc(tx('tips.heading'))}</h3><button class="item" data-tips-menu="toggle" role="menuitemcheckbox" aria-checked="${tipsOn()}"><span>${esc(tx('tips.name'))}</span>${tipsOn() ? ic('check') : ''}</button>${tipsOn() ? `<div class="item"><span>${esc(tx('tips.writer'))}</span><div class="seg" role="group">${Object.entries(TIPS_NAMES).map(([k, t]) => `<button data-tips-provider="${k}" aria-pressed="${tipsPrefs.provider === k}">${t}</button>`).join('')}</div></div>` : ''}<hr>
    <h3>${esc(tx('rules.heading'))}</h3>${checkItem('rulesAuto', esc(tx('rules.auto')))}${checkItem('agentControl', esc(tx('agent.setting')))}<hr>
    <h3>${esc(tx('set.pixel'))}</h3><div class="item">${seg('pixelIcons', [['mono', esc(tx('set.gray'))], ['muted', esc(tx('set.muted'))], ['color', esc(tx('set.color'))], ['off', esc(tx('set.off'))]])}</div><hr>
    ${avatarPicker()}<hr>${checkItem('dimIdle', esc(tx('set.dim')))}${checkItem('screenReader', esc(tx('set.reader')))}${commandItem('focusMode', null, focusMode)}${commandItem('palette')}${commandItem('setup')}`,
  layoutMenu: layoutMenu
};
function renderMenu(m) { const o = m.scrollTop; m.innerHTML = MENUS[m.id](); m.scrollTop = o; drawAvatars(); if (m.id === 'hiddenMenu') drawIcons(); }
const MENU_BUTTON = { settingsMenu: '[data-cmd="settings"]', layoutMenu: '[data-cmd="layout"]', hiddenMenu: '[data-cmd="hiddenMenu"]' };
$$('.menu').forEach(m => {
  m.addEventListener('beforetoggle', e => { const q = $('#topbar ' + MENU_BUTTON[m.id]); q?.setAttribute('aria-expanded', e.newState === 'open'); if (e.newState !== 'open' || !q) return; renderMenu(m); const r = q.getBoundingClientRect(); m.style.top = r.bottom + 4 + 'px'; if (m.id === 'hiddenMenu') m.style.left = Math.max(8, Math.min(r.left, innerWidth - 8 - 19 * 16 * settings.ui)) + 'px'; /* its button is on the left */ else m.style.right = Math.max(8, innerWidth - r.right) + 'px'; });
  m.addEventListener('toggle', e => { if (e.newState === 'closed') { addingProfile = false; if (!$('dialog[open]')) focusTerminal(active); } });
  m.addEventListener('click', e => {
    const q = s => e.target.closest(s); let x;
    if (m.id === 'layoutMenu') {
      if (x = q('[data-load-profile]')) { m.hidePopover(); return loadProfile(x.dataset.loadProfile); } if (x = q('[data-delete-profile]')) { deleteProfile(x.dataset.deleteProfile); return renderMenu(m); }
      if (q('[data-new-profile]')) { addingProfile = true; renderMenu(m); const i = $('#profileName'); i.focus(); i.form.onsubmit = ev => { ev.preventDefault(); saveProfile(i.value); m.hidePopover(); }; return; }
    }
    if (x = q('[data-show]')) { m.hidePopover(); return focusPane(x.dataset.show); }
    if (x = q('[data-tips-menu]')) { tipsToggle(); return; } if (x = q('[data-tips-provider]')) { tipsSetProvider(x.dataset.tipsProvider); return; }
    if (x = q('[data-pick-avatar]')) updateSettings({ avatar: x.dataset.pickAvatar });
    else if (x = q('[data-step]')) { const d = +x.dataset.delta; updateSettings(x.dataset.step === 'ui' ? { ui: UI_SCALES[clamp(UI_SCALES.indexOf(settings.ui) + d, 0, UI_SCALES.length - 1)] } : { fontSize: clamp(settings.fontSize + d, 11, 24) }); }
    else if (x = q('[data-setting]')) updateSettings({ [x.dataset.setting]: x.dataset.value });
    else if (x = q('[data-toggle]')) updateSettings({ [x.dataset.toggle]: !settings[x.dataset.toggle] });
    else if (x = q('[data-cmd]')) { m.hidePopover(); return COMMANDS[x.dataset.cmd].run(); } else return;
    renderMenu(m); const r = $('#topbar ' + MENU_BUTTON[m.id])?.getBoundingClientRect(); if (r) m.style.top = r.bottom + 4 + 'px';
  });
  m.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d || e.target.matches('input')) return; e.preventDefault(); const l = [...m.querySelectorAll('button')]; l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus(); });
});
let toastTimer;
function toast(t) { const m = $('#toast'); clearTimeout(toastTimer); m.innerHTML = `<span>${esc(t)}</span>`; if (!m.matches(':popover-open')) m.showPopover(); toastTimer = setTimeout(() => m.hidePopover(), 3200); }

/* ---------- Tooltips ---------- */
let tipTimer, tipLast = 0;
const NO_SHORTCUT = ['closeObserver', 'choose', 'close'];
function showTip(k) {
  const t = $('#tip'), b = k.dataset.cmd, s = b && COMMANDS[b] && !NO_SHORTCUT.includes(b) && !k.closest('dialog') ? keysLabel(b) : ''; const second = k.dataset.tip2; t.classList.toggle('long', !!second); t.innerHTML = `<div><span>${esc(k.dataset.tip)}</span>${s ? `<kbd>${s}</kbd>` : ''}</div>${second ? `<small>${esc(second)}</small>` : ''}`; t.showPopover();
  const r = k.getBoundingClientRect(), q = t.getBoundingClientRect(), sideways = k.closest('.sidebar'); t.style.left = (sideways ? $('#sidebar').getBoundingClientRect().right + 8 : clamp(r.left + r.width / 2 - q.width / 2, 6, innerWidth - q.width - 6)) + 'px'; t.style.top = (sideways ? r.top + r.height / 2 - q.height / 2 : r.bottom + 6 + q.height > innerHeight ? r.top - q.height - 6 : r.bottom + 6) + 'px';
}
function hideTip() { clearTimeout(tipTimer); if ($('#tip').matches(':popover-open')) { $('#tip').hidePopover(); tipLast = Date.now(); } }
const clipped = e => !!e && e.scrollWidth > e.clientWidth + 1;
const tipNeeded = k => k.isConnected && !(k.matches('.session, .proj-head') && sidebarMode() !== 'icons' && ![...k.querySelectorAll('.name, .step, .branch')].some(clipped));
addEventListener('pointerover', e => { const k = e.target.closest?.('[data-tip]'); hideTip(); if (k && !e.buttons) tipTimer = setTimeout(() => tipNeeded(k) && showTip(k), Date.now() - tipLast < 300 ? 0 : 450); });
addEventListener('pointerdown', hideTip, true); addEventListener('blur', hideTip); document.addEventListener('mouseleave', hideTip); document.addEventListener('visibilitychange', hideTip);
addEventListener('focusin', e => { hideTip(); if (e.target.matches('[data-tip]:focus-visible')) tipTimer = setTimeout(() => tipNeeded(e.target) && showTip(e.target), 300); });

'use strict';
/* Panes on the stage: building, arranging, dividers, reordering, splitting, closing. */
const iconButton = (command, icon, text, extra = '') => `<button class="icon-btn ${extra}" data-cmd="${command}" data-tip="${esc(text)}" aria-label="${esc(text)}">${ic(icon)}</button>`;
/* The texts of a pane's header buttons, set on every update so that they follow the language */
function paneTexts(e) {
  const set = (sel, key) => { const b = e.querySelector(sel); if (!b) return; const t = tx(key); b.dataset.tip = t; b.setAttribute('aria-label', t); };
  set('.head-icon', 'icon.change'); set('[data-cmd="splitRight"]', 'pane.splitRight'); set('[data-cmd="splitDown"]', 'pane.splitDown'); set('[data-cmd="hide"]', 'pane.hide'); set('[data-cmd="close"]', 'common.close');
}
const pixelIcon = id => `<canvas class="pixel" width="12" height="12" data-icon="${id}" aria-hidden="true"></canvas>`;

/* Codex and OpenCode have said nothing yet, so their state is not known. The main process starts with the same (hooks.js). */
const firstState = kind => kind === 'codex' || kind === 'opencode' ? 'unknown' : 'ready';
function buildPane(id) {
  const e = document.createElement('section'); e.className = 'pane'; e.dataset.id = id;
  e.innerHTML = `<header class="head"><button class="head-icon" data-cmd="pickIcon" aria-haspopup="dialog">${pixelIcon(id)}</button><h2></h2><span class="meta kind" hidden></span><span class="topic" hidden></span><span class="meta branch" hidden></span><span class="mode" hidden></span><div class="state"></div><button class="chip num" hidden></button>
    <div class="tools">${iconButton('splitRight', 'square-split-horizontal', '', 'small')}${iconButton('splitDown', 'square-split-vertical', '', 'small')}${iconButton('hide', 'minus', '', 'small')}${iconButton('maximize', 'maximize-2', '', 'small')}${iconButton('close', 'x', '', 'small')}</div></header>
    <div class="body"><div class="offer" hidden></div><div class="term"></div></div>
    <footer class="foot" hidden><span class="hint" role="status" hidden></span><span class="spacer"></span><button class="meta changes" data-cmd="changes" hidden></button><span class="meta model" hidden></span><span class="context" hidden></span></footer>`;
  /* A click that only fetches the pane should trigger nothing in the terminal */
  e.addEventListener('pointerdown', ev => {
    seen(id);
    const wasActive = active === id; if (!wasActive) { active = id; renderActive(); if (TERM[id]) TERM[id].focusOnly = true; setTimeout(() => { if (TERM[id]) TERM[id].focusOnly = false; }, 400); }
  }, true);
  e.addEventListener('pointerup', () => setTimeout(() => { if (TERM[id]) TERM[id].focusOnly = false; }, 80));
  $('#stage').append(e); el[id] = e;
}

/* Done without a running subagent. The green frame stays only until the user has been there: a click, a key, pasting, or a jump to the window. Only the class goes, so the button under the mouse is not redrawn. */
const isFinished = f => f.state === 'done' && !f.agents;
function seen(id) { const f = panes[id]; if (!f?.unseen) return; f.unseen = false; el[id]?.classList.remove('finished'); }
function updatePane(id) {
  const e = el[id], f = panes[id]; if (!e || !f) return; const concealed = isHidden(id) || maximized && maximized !== id;
  e.className = `pane s-${f.state}${isFinished(f) && f.unseen ? ' finished' : ''}${id === active ? ' active' : ''}${maximized === id ? ' maximized' : ''}${concealed ? ' gone' : ''}${f.alive === false ? ' ended' : ''}`;
  const kd = e.querySelector('.kind'); const other = k => k === 'codex' || k === 'opencode'; const kindOf = p => p?.running || p?.kind, shown = kindOf(f); kd.hidden = !(other(shown) || shown === 'claude' && order.some(o => other(kindOf(panes[o])))); /* only where it tells something apart: with Claude windows alone nothing is labelled */ kd.textContent = tx('kind.' + shown);
  const topic = topicOf(f); e.setAttribute('aria-label', `${f.name}${topic ? ', ' + topic : ''}, ${stateText(f)}`);
  const h2 = e.querySelector('h2'); h2.textContent = f.name; h2.dataset.tip = f.folder; paneTexts(e);
  const md = e.querySelector('.mode'), mt = modeText(f.mode); md.hidden = !mt; md.className = 'mode'; md.classList.toggle('free', f.mode === 'bypassPermissions'); md.innerHTML = mt ? (f.mode === 'bypassPermissions' ? ic('triangle-alert', 'sm') : '') + `<span>${esc(mt)}</span>` : ''; md.dataset.tip = f.mode === 'bypassPermissions' ? tx('mode.free.tip') : mt; if (mt) { md.setAttribute('role', 'img'); md.setAttribute('aria-label', mt); }
  renderOffer(e, f);
  const tp = e.querySelector('.topic'); tp.hidden = !topic; tp.textContent = topic; tp.dataset.tip = topic;
  e.querySelector('.state').innerHTML = `${glyph(f.state)}<span class="word num">${f.offer ? esc(tx('resume.state')) : STATES[f.state].word}${quiet(f.state) || f.offer ? '' : `<span class="duration"> · ${esc(durationOf(f))}</span>`}</span>`;
  const ch = e.querySelector('.chip'); ch.hidden = !f.agents; ch.innerHTML = `${ic('bot', 'sm')}<span>${f.agents}</span>`; ch.dataset.tip = tx('pane.agents'); ch.dataset.tip2 = plural(f.agents, 'pane.agents'); ch.setAttribute('aria-label', ch.dataset.tip2);
  const g = e.querySelector('[data-cmd="maximize"]'); g.innerHTML = ic(maximized === id ? 'minimize-2' : 'maximize-2'); g.dataset.tip = tx(maximized === id ? 'pane.restore' : 'pane.maximize'); g.setAttribute('aria-label', g.dataset.tip);
  renderFooter(e, f); nameTerminalField(id);
  drawIcons(id);
}

/* The approval mode a running program reported (permission_mode of the hooks), as words. "default" is the normal case and shows nothing. */
const modeText = m => m && m !== 'default' ? tx('mode.real.' + m) : '';
/* After a restart: a calm card instead of a terminal. Nothing is started before a click, the keys of the card never reach a shell. */
function renderOffer(e, f) {
  const box = e.querySelector('.offer'), o = f.offer; box.hidden = !o; e.querySelector('.term').hidden = !!o;
  const when = o && o.at ? tx('resume.when', { time: pastText(o.at / 1000) }) : '', why = o?.error ? `<p class="offer-text" role="alert">${esc(o.error)}</p>` : '', sig = o ? JSON.stringify([when, why, !!o.gone, !!o.script, f.label, textLanguage()]) : ''; /* with the text of the time: after midnight it changes */ if (box._sig === sig) return; box._sig = sig;
  if (!o) { box.innerHTML = ''; return; }
  box.innerHTML = o.gone
    ? `<p class="offer-text">${esc(tx(o.script ? 'resume.script' : 'resume.gone'))}</p>${why}<div class="actions"><button class="btn main" data-cmd="freshSession">${esc(tx('resume.fresh'))}</button></div>`
    : `${f.label ? `<h3>${esc(f.label)}</h3>` : ''}${when ? `<p class="offer-text">${esc(when)}</p>` : ''}${why}<div class="actions"><button class="btn main" data-cmd="resumeSession">${ic('history', 'sm')}${esc(tx('resume.go'))}</button><button class="btn" data-cmd="freshSession">${esc(tx('resume.fresh'))}</button></div><p class="offer-note">${esc(tx('resume.note'))}</p>`;
}
const offerIds = () => order.filter(id => panes[id]?.offer);
/* Continue (resume) or start new (fresh) one window that is waiting after a restart */
async function continuePane(id, resume) {
  const f = panes[id]; if (!f?.offer || f.starting) return false; f.starting = true;
  try {
    if (resume) { const o = await bridge.resumeOffer(id, f.kind).catch(() => undefined); /* no answer: the start itself decides */ if (!panes[id]) return false; if (o === null || o?.gone) { f.offer = { ...f.offer, gone: true }; updatePane(id); renderSidebar(); renderTopbar(); return false; } }
    el[id].querySelector('.offer').hidden = true; el[id].querySelector('.term').hidden = false; /* the terminal needs its size before it starts */
    const ok = await startTerm(id, resume ? { resume: true } : { fresh: true });
    if (ok && panes[id]) { loadBranch(id); renderTopbar(); if (active === id && !$('dialog[open]')) focusTerminal(id); }
    return ok;
  } finally { if (panes[id]) panes[id].starting = false; }
}
async function continueAll() { for (const id of offerIds()) { if (panes[id]?.offer && !panes[id].offer.gone) await continuePane(id, true); } }

/* ---------- Footer: only for panes with Claude data, at most one terminal line high ---------- */
/* Context as a ring. Stays neutral, gets lighter and stronger from 80 %. */
const ring = p => `<svg class="ring${p >= 80 ? ' full' : ''}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="${p} 100" transform="rotate(-90 8 8)"/></svg>`;
const formatNumber = n => Math.round(n).toLocaleString(textLocale());
function contextTexts(k) {
  const p = Math.round(k.pct), tokens = k.tokens ?? (k.size ? k.size * k.pct / 100 : null);
  const detail = k.size && tokens !== null ? tx('foot.context.detail', { used: formatNumber(Math.round(tokens / 1000) * 1000), size: formatNumber(k.size) }) : tx('foot.context.only');
  return { p, tip: tx('foot.context.tip', { p }), detail };
}
function renderFooter(e, f) {
  const claude = !!(f.model || f.context), foot = e.querySelector('.foot'), wasHidden = foot.hidden;
  const withBranch = settings.showBranch && !!f.branch, withModel = settings.showModel && !!f.model, withContext = settings.showContext && !!f.context, unknownHooks = f.kind === 'codex' && f.state === 'unknown' && f.alive !== false && !f.offer, withHint = !!(f.guard || f.alive === false || unknownHooks);
  const z = e.querySelector('.branch'); z.hidden = !withBranch; z.innerHTML = withBranch ? `${ic('git-branch', 'sm')}<span>${esc(f.branch)}</span>` : ''; z.dataset.tip = tx('foot.branch');
  const withChanges = claude && settings.showChanges && !!f.changes, chg = e.querySelector('.changes'); chg.hidden = !withChanges;
  if (withChanges && f.changes.error) { chg.textContent = '?'; chg.dataset.tip = tx('foot.changes.err'); chg.dataset.tip2 = tx('foot.changes.err2'); chg.setAttribute('aria-label', chg.dataset.tip); }
  else if (withChanges) { const atLeast = f.changes.atLeast; chg.textContent = `${atLeast ? tx('foot.atLeast') : ''}+${f.changes.plus}${f.changes.minus ? ` −${f.changes.minus}` : ''}`; chg.dataset.tip = tx(atLeast ? 'foot.changes.tip.atLeast' : 'foot.changes.tip', { files: plural(f.changes.fileCount, 'count.files') }); chg.dataset.tip2 = tx(atLeast ? 'foot.changes.limit' : 'foot.changes.own'); chg.setAttribute('aria-label', tx(atLeast ? 'foot.changes.aria.atLeast' : 'foot.changes.aria', { tip: chg.dataset.tip, plus: f.changes.plus, minus: f.changes.minus })); }
  const m = e.querySelector('.model'); m.hidden = !withModel; m.textContent = withModel ? f.model : ''; m.dataset.tip = tx('foot.model');
  const k = e.querySelector('.context'); k.hidden = !withContext;
  if (withContext) { const t = contextTexts(f.context); k.innerHTML = `${ring(t.p)}<span class="meta">${t.p} %</span>`; k.dataset.tip = t.tip; k.dataset.tip2 = t.detail; k.setAttribute('role', 'img'); k.setAttribute('aria-label', `${t.tip}. ${t.detail}`); } else k.innerHTML = '';
  const h = e.querySelector('.hint'); h.hidden = !withHint; h.textContent = f.alive === false ? tx('foot.ended') : f.guard ? tx('foot.guard') : tx('codex.hint.hooks');
  foot.hidden = !(withChanges || withModel || withContext || withHint); if (wasHidden !== foot.hidden) fitSoon(f.id); /* the footer changes the height of the terminal */
}

/* ---------- Pixel icons ---------- */
function drawIcons(id, opt) { $$(`canvas[data-icon${id ? `="${id}"` : ''}]`).forEach(c => { const f = panes[c.dataset.icon]; c.dataset.icon === 'logo' ? drawIcon(c, 'logo', null, 'mono') : drawIcon(c, f?.icon, f?.state, settings.pixelIcons, opt); }); }
const animations = {};
function animate(id) {
  clearTimeout(animations[id]); if (reducedMotion || settings.pixelIcons === 'off' || !panes[id]) return drawIcons(id);
  const b = motionFrames(panes[id].icon, panes[id].state); let i = 0;
  (function step() { if (!panes[id]) return; if (i >= b.length) { delete animations[id]; return drawIcons(id); } drawIcons(id, b[i]); animations[id] = setTimeout(step, b[i++].ms); })();
}

/* ---------- Arrangement ---------- */
let rects = {};
function arrange(instant) {
  const b = $('#stage'), W = b.clientWidth, H = b.clientHeight, G = 6, handles = [];
  if (instant) { b.classList.add('dragging'); requestAnimationFrame(() => requestAnimationFrame(() => { if (!b._dragging) b.classList.remove('dragging'); })); }
  rects = {}; if (shows(tree)) (function place(n, x, y, w, h) {
    if (n.id) { rects[n.id] = { x, y, w, h }; return; }
    if (!shows(n.a)) return place(n.b, x, y, w, h); if (!shows(n.b)) return place(n.a, x, y, w, h); /* a hidden part leaves its room to the other one */
    const horizontal = n.dir === 'x', l = (horizontal ? w : h) - G, a = Math.round(l * n.r);
    if (horizontal) { place(n.a, x, y, a, h); handles.push({ n, x: x + a, y, w: G, h, s: x, l }); place(n.b, x + a + G, y, l - a, h); }
    else { place(n.a, x, y, w, a); handles.push({ n, x, y: y + a, w, h: G, s: y, l }); place(n.b, x, y + a + G, w, l - a); }
  })(tree, 0, 0, W, H);
  if (maximized && el[maximized]) rects[maximized] = { x: 0, y: 0, w: W, h: H };
  for (const [id, r] of Object.entries(rects)) if (el[id]) Object.assign(el[id].style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  const prev = $$('.handle');
  handles.forEach((g, i) => { const d = prev[i] || newHandle(); d._g = g; d.className = `handle ${g.n.dir}${d._active ? ' active' : ''}`; d.hidden = !!maximized; d.setAttribute('aria-label', tx('pane.resize')); d.setAttribute('aria-orientation', g.n.dir === 'x' ? 'vertical' : 'horizontal'); d.setAttribute('aria-valuenow', Math.round(g.n.r * 100)); Object.assign(d.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px' }); });
  prev.slice(handles.length).forEach(d => d.remove()); fitAllSoon(); /* sizes have changed: do not wait for the ResizeObserver */
}
function newHandle() {
  const d = document.createElement('div'); d.tabIndex = 0; d.setAttribute('role', 'separator'); $('#stage').append(d);
  const setRatio = v => { d._g.n.r = clamp(v, .12, .88); layout = null; arrange(true); };
  d.onpointerdown = e => {
    d.setPointerCapture(e.pointerId); d._active = true; $('#stage')._dragging = true; d.classList.add('active'); const q = $('#stage').getBoundingClientRect();
    d.onpointermove = m => setRatio(((d._g.n.dir === 'x' ? m.clientX - q.left : m.clientY - q.top) - d._g.s - 3) / d._g.l);
    d.onpointerup = d.onpointercancel = () => { d.onpointermove = null; d._active = false; $('#stage')._dragging = false; $('#stage').classList.remove('dragging'); d.classList.remove('active'); save(); };
  };
  d.ondblclick = () => { d._g.n.r = .5; arrange(); save(); };
  d.onkeydown = e => { const s = { ArrowLeft: -.02, ArrowUp: -.02, ArrowRight: .02, ArrowDown: .02 }[e.key]; if (s) { e.preventDefault(); setRatio(d._g.n.r + s); save(); } };
  return d;
}

/* ---------- New pane, splitting, closing ---------- */
const MIN_W = 240, MIN_H = 120, GAP = 6;
/* Where does another pane fit? The requested direction first, then the other one, then the largest pane. Null if nothing fits. */
function splitSpot(target, dir) {
  const fits = (r, d) => d === 'x' ? r.w >= 2 * MIN_W + GAP : r.h >= 2 * MIN_H + GAP, onStage = ids(visibleTree(tree)), existing = id => onStage.includes(id) ? id : null;
  const z = existing(target) || existing(active) || onStage[0], r = rects[z] || { w: 2, h: 1 }, first = dir || (r.w >= r.h * 1.3 ? 'x' : 'y'), second = first === 'x' ? 'y' : 'x';
  if (fits(r, first)) return { id: z, dir: first }; if (fits(r, second)) return { id: z, dir: second };
  const bySize = Object.entries(rects).filter(([i]) => onStage.includes(i)).sort((p, q) => q[1].w * q[1].h - p[1].w * p[1].h);
  for (const [i, q] of bySize) { const d = q.w >= q.h * 1.3 ? 'x' : 'y'; if (fits(q, d)) return { id: i, dir: d }; if (fits(q, d === 'x' ? 'y' : 'x')) return { id: i, dir: d === 'x' ? 'y' : 'x' }; }
  return null;
}
async function openPane(folder, kind, target = null, dir = null, id = 'w' + (counter + 1), before = false, mode = 'normal', signIn = '', closed = null, agent = null) { /* agent: opened by a program (agents.js), then the focus stays where it is */
  let spot = null; if (shows(tree)) { spot = splitSpot(target, dir); if (!spot) { toast(tx('pane.noRoom')); return null; } }
  counter++; if (!signIn) rememberFolder(folder); rememberLayout(); ensureIcon(folder);
  panes[id] = { id, folder, project: folder, kind, name: projectName(folder), icon: iconOfProject(folder), label: closed?.label || agent?.label || '', topic: '', state: firstState(kind), since: Date.now(), agents: 0, branch: '', model: '', context: null, changes: null, alive: true };
  order.push(id); if (!agent) maximized = null;
  if (!tree) tree = leaf(id); else if (!spot) tree = split('x', tree, leaf(id)); /* all others are hidden */ else tree = replaceNode(tree, spot.id, n => before ? split(spot.dir, leaf(id), n) : split(spot.dir, n, leaf(id)));
  layout = null; if (!agent || !active) active = id; buildPane(id); renderAll(); save(); await nextFrame(); arrange(true);
  if (await startTerm(id, { mode, signIn, closed: closed?.key }) && panes[id]) { loadBranch(id); if (active === id && !$('dialog[open]')) focusTerminal(id); } return id;
}
const splitPane = (id, dir) => panes[id] && openPane(panes[id].folder, panes[id].kind, id, dir);
async function closePane(id, force) {
  const f = panes[id]; if (!f) return;
  if (!force && f.alive !== false && (await bridge.isRunning(id)) !== false) { if (!await ask({ title: tx('pane.close.title', { name: `${f.name}${topicOf(f) ? ` (${topicOf(f)})` : ''}` }), text: f.kind === 'claude' ? tx('pane.close.claude') : f.kind === 'codex' ? tx('codex.close') : f.kind === 'opencode' ? tx('opencode.close') : tx('pane.close.shell'), yes: tx('common.close'), no: tx('common.cancel') })) return focusTerminal(id); }
  rememberLayout(); bridge.end(id, { label: f.label, topic: f.topic }).then(refreshClosed, () => {}); TERM[id]?.term.dispose(); delete TERM[id];
  tree = replaceNode(tree, id, () => null); order = order.filter(x => x !== id); layout = null; if (maximized === id) maximized = null;
  el[id]?.remove(); delete el[id]; delete panes[id]; clearTimeout(animations[id]);
  if (active === id) active = ids(visibleTree(tree))[0] || null; renderAll(); save(); if (active) focusTerminal(active);
}
/* The chats of windows that were closed, newest first (resume.js). The list is kept here, so that dialog and palette show it at once. */
let closedChats = [], reopening = false;
async function refreshClosed() { const l = await bridge.closedList().catch(() => null); if (Array.isArray(l)) closedChats = l; }
const closedName = c => c.label || c.topic || projectName(c.folder);
const closedInfo = c => [...(c.label || c.topic ? [projectName(c.folder)] : []), tx('kind.' + c.kind), pastText(c.at / 1000)].join(' · ');
async function reopenClosed(key, z = {}) {
  if (reopening) return; reopening = true;
  try {
    await refreshClosed(); const c = key === undefined ? closedChats[0] : closedChats.find(x => x.key === key); if (!c) return toast(tx('closed.none'));
    await openPane(c.folder, c.kind, z.id && panes[z.id] ? z.id : active, z.dir, undefined, z.before, 'normal', '', c); await refreshClosed();
  } finally { reopening = false; }
}
function focusTerminal(id) { if (id && panes[id]?.offer) { el[id]?.querySelector('.offer .btn.main')?.focus(); return; } if (id && TERM[id]) TERM[id].term.focus(); }
/* Hiding a pane, like minimizing a program: it leaves the stage, everything in it keeps running, the sidebar and the top bar still show it. Only the user brings it back, a call does not. */
function hidePane(id = active) {
  if (!panes[id] || isHidden(id)) return; const l = ids(visibleTree(tree)), i = l.indexOf(id);
  panes[id].hiddenSince = Math.max(Date.now(), ...hiddenIds().map(x => panes[x].hiddenSince + 1)); layout = null; if (maximized === id) maximized = null;
  if (active === id) active = l[i + 1] || l[i - 1] || null; renderAll(); active ? focusTerminal(active) : $('#empty button')?.focus();
}
function showAllHidden() { const l = hiddenIds(); if (!l.length) return; for (const id of l) panes[id].hiddenSince = 0; layout = maximized = null; active = l.at(-1); seen(active); renderAll(); focusTerminal(active); }
const showLastHidden = () => focusPane(hiddenIds().at(-1));
function focusPane(id) { if (!panes[id]) return; seen(id); const back = isHidden(id); if (back) { panes[id].hiddenSince = 0; layout = null; } if (maximized && maximized !== id) maximized = id; active = id; maximized || back ? renderAll() : renderActive(); focusTerminal(id); save(); }
function toggleMaximize(id = active) { if (!panes[id]) return; maximized = maximized === id ? null : id; active = id; renderAll(); focusTerminal(id); }
function focusNeighbor(dx, dy) {
  if (!active || !rects[active]) return; const m = r => [r.x + r.w / 2, r.y + r.h / 2], [x, y] = m(rects[active]); let best = null, score = 1e9;
  for (const [id, r] of Object.entries(rects)) { const [a, b] = m(r), v = (a - x) * dx + (b - y) * dy, q = Math.abs((a - x) * dy) + Math.abs((b - y) * dx); if (id !== active && v > 4 && v + q * 2 < score) { score = v + q * 2; best = id; } }
  if (best) focusPane(best);
}
const waitingPanes = () => order.filter(id => panes[id].state === 'waiting');
const focusNextCall = () => { const r = waitingPanes(); if (r.length) focusPane(r[(r.indexOf(active) + 1) % r.length]); };

/* Grab panes by their header and rearrange them */
$('#stage').addEventListener('pointerdown', e => {
  const k = e.target.closest('.head'); if (!k || e.button || e.target.closest('button:not(.head-icon)') || maximized) return;
  const id = k.parentElement.dataset.id, sx = e.clientX, sy = e.clientY; let ghost, dropZone, target;
  const onMove = m => {
    if (!ghost) { if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return; document.body.classList.add('moving'); el[id].classList.add('source'); ghost = document.createElement('div'); ghost.className = 'ghost'; ghost.innerHTML = pixelIcon(id) + esc(panes[id].name) + (topicOf(panes[id]) ? ` · ${esc(topicOf(panes[id]))}` : ''); document.body.append(ghost); drawIcons(id); dropZone = document.createElement('div'); dropZone.className = 'drop-zone'; dropZone.hidden = true; $('#stage').append(dropZone); }
    ghost.style.left = m.clientX + 12 + 'px'; ghost.style.top = m.clientY + 8 + 'px';
    const q = $('#stage').getBoundingClientRect(), x = m.clientX - q.left, y = m.clientY - q.top; target = null;
    for (const [otherId, r] of Object.entries(rects)) if (otherId !== id && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      const u = (x - r.x) / r.w, v = (y - r.y) / r.h, edge = [['l', u], ['r', 1 - u], ['t', v], ['b', 1 - v]].sort((a, b) => a[1] - b[1])[0], side = edge[1] < .25 ? edge[0] : 'swap'; target = { id: otherId, side };
      const hw = r.w / 2, hh = r.h / 2, p = { l: [r.x, r.y, hw, r.h], r: [r.x + hw, r.y, hw, r.h], t: [r.x, r.y, r.w, hh], b: [r.x, r.y + hh, r.w, hh], swap: [r.x, r.y, r.w, r.h] }[side];
      ['left', 'top', 'width', 'height'].forEach((s, i) => dropZone.style[s] = p[i] + 'px');
    }
    dropZone.hidden = !target;
  };
  const finishDrag = cancelled => {
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onEscape, true); if (!ghost) return; ghost.remove(); dropZone.remove(); document.body.classList.remove('moving'); el[id].classList.remove('source');
    lastDragEnd = Date.now(); if (cancelled || !target) return; rememberLayout(); layout = null;
    if (target.side === 'swap') { const t = target.id; (function w(n) { if (n.id) { n.id = n.id === id ? t : n.id === t ? id : n.id; return; } w(n.a); w(n.b); })(tree); }
    else { tree = replaceNode(tree, id, () => null); const d = 'lr'.includes(target.side) ? 'x' : 'y', before = 'lt'.includes(target.side); tree = replaceNode(tree, target.id, n => before ? split(d, leaf(id), n) : split(d, n, leaf(id))); }
    renderAll(); save();
  };
  const onUp = () => finishDrag(), onCancel = () => finishDrag(true), onEscape = t => { if (t.key === 'Escape') { t.preventDefault(); t.stopPropagation(); finishDrag(true); } };
  addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onCancel); addEventListener('keydown', onEscape, true);
});
$('#stage').addEventListener('dblclick', e => { if (e.target.closest('.head') && !e.target.closest('button')) toggleMaximize(e.target.closest('.pane').dataset.id); });
$('#stage').addEventListener('click', e => {
  const id = e.target.closest('.pane')?.dataset.id, b = e.target.closest('[data-cmd]'); if (!id || !b) return;
  if (b.dataset.cmd === 'pickIcon' && Date.now() - lastDragEnd < 400) return; /* the end of a drag that began on the picture is no click */
  ({ splitRight: () => openNewDialog(id, 'x'), splitDown: () => openNewDialog(id, 'y'), hide: () => hidePane(id), maximize: () => toggleMaximize(id), close: () => closePane(id), changes: () => openSheet(id), pickIcon: () => openIconPicker(id, b), resumeSession: () => continuePane(id, true), freshSession: () => continuePane(id, false) })[b.dataset.cmd]?.();
});

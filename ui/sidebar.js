'use strict';
/* Sidebar: the windows grouped by project (default) or sorted by importance, and the usage limits of Claude and Codex at the bottom.
   Order by project is stable (the order of opening). Order by importance may change, but never while the pointer is over the list or an entry has the keyboard focus. */
const sidebarMode = () => settings.sidebar === 'icons' || innerWidth < 900 * settings.ui && settings.sidebar === 'full' ? 'icons' : settings.sidebar;
/* Most important first: needs you, error, done, limit, working, ready */
const RANK = { waiting: 0, error: 1, done: 2, limit: 3, working: 4, ready: 5, unknown: 5 };
const collapsedGroups = new Set();
let importanceOrder = [], sidebarHover = false, deferredRender = false;

/* ---------- Usage limits ---------- */
let codexLimits = null, codexSeq = 0, codexFetchedAt = 0, codexFetchedMode = '';
const limitsShown = () => settings.limits === 'claude' || settings.limits === 'codex' ? settings.limits : settings.limits === 'off' ? 'off' : 'both';
const windowLabel = m => m === 10080 ? tx('limits.window.week') : m <= 2880 ? tx('limits.window.hours', { n: Math.max(1, Math.round(m / 60)) }) : tx('limits.window.days', { n: Math.round(m / 1440) });
/* One row: label, bar and percent. A window that is over shows "neu begonnen" and never the old percent. */
function limitRow(label, l, tipName, who) {
  const age = ageText(l.at), withDay = l.minutes === 10080 || l.minutes > 2880, resetAt = resetText(l.resets, withDay);
  if (hasExpired(l)) return `<div class="expired" data-tip="${esc(tipName)} ${esc(tx('limits.began', { time: resetAt }))}" data-tip2="${esc(tx('limits.expired.detail.' + who, { age }))}"><span>${esc(label)}</span><i style="--w:0%"></i><span>${esc(tx('limits.restarted'))}</span></div>`;
  const p = Math.round(l.pct);
  return `<div data-tip="${esc(tipName)} ${esc(tx('limits.begins', { time: resetAt }))}" data-tip2="${esc(tx('limits.detail.' + who, { age }))}"><span>${esc(label)}</span><i style="--w:${p}%"></i><span>${p} %</span></div>`;
}
/* The rows of the account of Claude (from the status lines of the windows) */
function claudeRows() {
  return [['fiveHour', 300], ['week', 10080]].map(([k, minutes]) => {
    const l = limits[k]; if (!l || !Number.isFinite(l.pct) || !Number.isFinite(l.resets)) return '';
    return limitRow(windowLabel(minutes), { ...l, minutes }, tx('limits.tip.name', { window: windowLabel(minutes) }), 'claude');
  }).join('');
}
/* The rows of Codex: the periods come from the data, not from an assumption */
function codexRows() {
  const c = codexLimits; if (!c || !Array.isArray(c.windows)) return '';
  return [...c.windows].sort((a, b) => a.minutes - b.minutes).map(w => limitRow(windowLabel(w.minutes), { ...w, at: c.at }, tx('limits.tip.name.codex', { window: windowLabel(w.minutes) }), 'codex')).join('');
}
function usageHtml() {
  const mode = limitsShown(); if (mode === 'off') return '';
  const part = (name, rows, only) => rows ? `<button class="provider" data-limits-cycle data-tip="${esc(tx('limits.cycle'))}">${esc(name)}</button>${rows}` : only ? `<button class="provider" data-limits-cycle data-tip="${esc(tx('limits.cycle'))}">${esc(name)}</button><p class="none">${esc(tx('limits.none'))}</p>` : '';
  const html = (mode !== 'codex' ? part(tx('limits.claude'), claudeRows(), mode === 'claude') : '') + (mode !== 'claude' ? part(tx('limits.codex'), codexRows(), mode === 'codex') : '');
  return html ? `<div class="usage num" role="group" aria-label="${esc(tx('limits.title'))}">${html}</div>` : '';
}
/* Codex values come from the main process (session files of Codex), at most once a minute and only while the window is visible */
async function refreshCodex(force) {
  const mode = limitsShown(); if (mode === 'claude' || mode === 'off') { if (codexLimits) { codexLimits = null; } codexFetchedMode = mode; return; }
  if (document.hidden) return; const now = Date.now(); if (!force && codexFetchedMode === mode && now - codexFetchedAt < 55000) return;
  const n = ++codexSeq; codexFetchedAt = now; codexFetchedMode = mode; let r = null; try { r = await bridge.codexLimits(); } catch {}
  if (n !== codexSeq || limitsShown() === 'claude' || limitsShown() === 'off') return; /* a newer request or another choice in the meantime: this answer is old */
  codexLimits = r && Array.isArray(r.windows) && r.windows.length ? r : null; renderSidebar();
}
setInterval(() => refreshCodex(), 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshCodex(); });
const nextLimits = () => ({ both: 'claude', claude: 'codex', codex: 'both' })[limitsShown()] || 'both';

/* ---------- Entries ---------- */
const sidebarFrozen = () => sidebarHover || !!document.activeElement?.closest?.('#sidebar .session, #sidebar .proj-head');
/* Windows in order of opening, grouped by project. A project keeps its place for as long as one of its windows is open. */
/* A project keeps its place until its last window is closed */
let projectOrder = [];
function projectGroups() {
  const g = new Map();
  for (const id of order) { const f = panes[id], k = projectKey(f.project); if (!g.has(k)) g.set(k, { key: k, project: f.project, ids: [] }); g.get(k).ids.push(id); }
  projectOrder = [...projectOrder.filter(k => g.has(k)), ...[...g.keys()].filter(k => !projectOrder.includes(k))]; return projectOrder.map(k => g.get(k));
}
function importanceIds() {
  const live = [...order].sort((a, b) => RANK[panes[a].state] - RANK[panes[b].state] || order.indexOf(a) - order.indexOf(b));
  if (!sidebarFrozen()) { deferredRender = false; return importanceOrder = live; }
  deferredRender = true; const kept = importanceOrder.filter(id => panes[id]); return importanceOrder = [...kept, ...live.filter(id => !kept.includes(id))];
}
const briefHtml = f => `<span class="brief num">${glyph(f.state)}<span>${quiet(f.state) ? '' : esc(f.state === 'limit' && limitUntil() ? clockTime(limitUntil()) : durationText(f.since))}</span></span>`;
const entryTip = f => [f.name, topicOf(f), stateText(f), f.hiddenSince ? tx('pane.hidden') : '', f.mode === 'bypassPermissions' ? tx('mode.real.bypassPermissions') : ''].filter(Boolean).join(' · ');
/* A window that runs without questions says so in the list, calmly and always */
const modeMark = f => f.mode === 'bypassPermissions' ? `<span class="mode-mark" data-tip="${esc(tx('mode.free.tip'))}">${ic('triangle-alert', 'sm')}<span>${esc(tx('mode.real.bypassPermissions'))}</span></span>` : '';
/* A hidden window stays at its place in the list, a click brings it back */
const hiddenMark = f => f.hiddenSince ? `<span class="away-mark">${ic('eye-off', 'sm')}</span>` : '';
function sessionButton(id, kind, text = '') {
  const f = panes[id], tip = esc(entryTip(f)), cls = `session ${kind} s-${f.state}${id === active ? ' selected' : ''}${f.hiddenSince ? ' away' : ''}`, cur = id === active ? ' aria-current="true"' : '';
  if (kind === 'sub') return `<button class="${cls}" data-id="${id}" aria-label="${tip}"${cur} data-tip="${tip}"><span class="label"><span class="name">${esc(text)}</span>${modeMark(f)}</span>${hiddenMark(f)}${briefHtml(f)}</button>`;
  const sub = topicOf(f) || subfolderOf(f);
  return `<button class="${cls}" data-id="${id}" aria-label="${tip}"${cur} data-tip="${tip}">${pixelIcon(id)}<span class="label"><span class="name">${esc(f.name)}</span>${sub ? `<span class="step">${esc(sub)}</span>` : ''}${modeMark(f)}</span>${hiddenMark(f)}${briefHtml(f)}</button>`;
}
function groupHtml(g, narrow) {
  const ids = g.ids;
  if (narrow) return `<div class="proj">${ids.map(id => sessionButton(id, 'single')).join('')}</div>`;
  if (ids.length === 1) return `<div class="proj solo">${sessionButton(ids[0], 'single')}</div>`;
  const top = [...ids].sort((a, b) => RANK[panes[a].state] - RANK[panes[b].state])[0], f = panes[top], collapsed = collapsedGroups.has(g.key);
  const branch = ids.map(id => panes[id].branch).find(Boolean) || '', shown = collapsed ? ids.filter(id => panes[id].state === 'waiting') : ids;
  const tip = esc(`${f.name} · ${g.project}`), summary = `${collapsed ? glyph(f.state) : ''}<span>${ids.length}</span>`, label = `${f.name}, ${tx(ids.length === 1 ? 'side.windows.one' : 'side.windows.many', { n: ids.length })}`;
  return `<div class="proj${collapsed ? ' collapsed' : ''}"><button class="proj-head s-${f.state}${collapsed && ids.includes(active) ? ' has-active' : ''}" data-group="${esc(g.key)}" aria-expanded="${!collapsed}" aria-label="${esc(label)}" data-tip="${tip}">${ic(collapsed ? 'chevron-right' : 'chevron-down', 'sm')}${pixelIcon(top)}<span class="name">${esc(f.name)}</span>${branch ? `<span class="branch">${esc(branch)}</span>` : ''}<span class="sum num">${summary}</span></button>
    ${shown.map(id => sessionButton(id, 'sub', topicOf(panes[id]) || subfolderOf(panes[id]) || tx('side.window', { n: ids.indexOf(id) + 1 }))).join('')}</div>`;
}
function sortToggle(kind) {
  const by = settings.sidebarSort === 'importance' ? 'importance' : 'project', name = tx(by === 'project' ? 'side.sort.project' : 'side.sort.importance');
  if (kind === 'icons') return `<div class="side-top"><button class="icon-btn small" data-sidebar-sort="${by === 'project' ? 'importance' : 'project'}" data-tip="${esc(name)}" aria-label="${esc(tx('side.sort.label'))}: ${esc(name)}">${ic(by === 'project' ? 'folder' : 'signal-high')}</button></div>`;
  return `<div class="side-top"><div class="seg" role="group" aria-label="${esc(tx('side.sort.label'))}">${['project', 'importance'].map(k => `<button data-sidebar-sort="${k}" aria-pressed="${by === k}">${esc(tx('side.sort.' + k))}</button>`).join('')}</div></div>`;
}
function renderSidebar() { if (holdRender(renderSidebar)) return;
  const s = $('#sidebar'), kind = sidebarMode(), a = document.activeElement, hadId = a?.closest?.('.session')?.dataset.id, hadGroup = a?.closest?.('.proj-head')?.dataset.group;
  const scroll = s.querySelector('.sessions')?.scrollTop || 0; s.dataset.mode = kind;
  let body = ''; if (order.length) body = settings.sidebarSort === 'importance' ? importanceIds().map(id => sessionButton(id, 'single')).join('') : projectGroups().map(g => groupHtml(g, kind === 'icons')).join('');
  if (settings.sidebarSort !== 'importance') deferredRender = false;
  s.innerHTML = `${order.length ? sortToggle(kind) : ''}<div class="sessions" data-sort="${settings.sidebarSort === 'importance' ? 'importance' : 'project'}">${body}</div>${usageHtml()}<div class="resizer"></div>`;
  s.querySelector('.sessions').scrollTop = scroll; drawIcons();
  if (hadId) s.querySelector(`[data-id="${hadId}"]`)?.focus(); else if (hadGroup) [...s.querySelectorAll('.proj-head')].find(x => x.dataset.group === hadGroup)?.focus();
}
$('#sidebar').addEventListener('click', e => {
  const q = x => e.target.closest(x); let x;
  if (x = q('[data-sidebar-sort]')) return updateSettings({ sidebarSort: x.dataset.sidebarSort });
  if (x = q('.proj-head')) { const k = x.dataset.group; collapsedGroups.has(k) ? collapsedGroups.delete(k) : collapsedGroups.add(k); return renderSidebar(); }
  if (q('.usage')) return updateSettings({ limits: nextLimits() });
  const id = q('.session')?.dataset.id; if (id) focusPane(id);
});
$('#sidebar').addEventListener('dblclick', e => { const id = e.target.closest('.session')?.dataset.id; if (id) openRename(id); });
$('#sidebar').addEventListener('keydown', e => {
  const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault();
  const l = $$('#sidebar .session, #sidebar .proj-head'); if (!l.length) return; l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus();
});
/* Order by importance holds still while the pointer is on the list or an entry has the focus, and catches up afterwards */
function catchUp() { if (deferredRender && !sidebarFrozen()) renderSidebar(); }
$('#sidebar').addEventListener('pointerover', e => { const was = sidebarHover; sidebarHover = !!e.target.closest?.('.sessions'); if (was && !sidebarHover) catchUp(); });
$('#sidebar').addEventListener('pointerleave', () => { sidebarHover = false; catchUp(); });
$('#sidebar').addEventListener('focusout', () => setTimeout(catchUp, 0));

'use strict';
/* Tips of the observer: the switch, the choice of who writes them, the list. Everything here is text that the main process
   has already checked, and it only ever enters the page as text. No button in here writes into a terminal. */
const TIPS_NAMES = { claude: 'Claude', codex: 'Codex' };
const tipsOn = () => tipsPrefs.on && !!tipsData?.enabled;
/* Tips that belong to a window that is still there. Unread ones that are not outdated are what the avatar and the top bar point to. */
const tipsList = () => (tipsData?.tips || []).filter(t => panes[t.paneId]);
const tipsUnread = () => tipsOn() ? tipsList().filter(t => !t.read && !t.stale) : [];
function tipsSentence() {
  const l = tipsUnread(); if (!l.length) return ''; const names = [...new Set(l.map(t => panes[t.paneId].name))];
  return names.length === 1 && l.length === 1 ? tx('tips.say.one.pane', { name: names[0] }) : l.length === 1 ? tx('tips.say.one') : tx('tips.say.many', { n: l.length });
}
function tipsBadge() { const n = tipsUnread().length; return n ? `<span class="tips-count num" aria-hidden="true">${ic('lightbulb', 'sm')}${n}</span>` : ''; }

/* ---------- Switch and provider ---------- */
async function tipsApply() { tipsData = await bridge.tipsConfigure({ enabled: tipsPrefs.on, provider: tipsPrefs.provider }); tipsRender(); }
function tipsRender() { renderTopbar(); if (observerOpen) renderObserver(); const m = $('#settingsMenu'); if (m.matches(':popover-open')) renderMenu(m); }
/* Off: everything collected is dropped in the main process. On for the first time: the question comes first, cancelling leaves it off. */
async function tipsToggle() {
  if (tipsPrefs.on) { tipsPrefs = { ...tipsPrefs, on: false }; save(); return tipsApply(); }
  if (tipsPrefs.provider) { tipsPrefs = { ...tipsPrefs, on: true }; save(); return tipsApply(); }
  return openTipsDialog();
}
async function tipsSetProvider(p) {
  if (!TIPS_NAMES[p] || tipsPrefs.provider === p) return; const available = await bridge.tipsAvailable();
  if (!available[p]) return toast(tx('tips.notInstalled', { name: TIPS_NAMES[p] }));
  tipsPrefs = { ...tipsPrefs, provider: p }; save(); return tipsApply();
}
let tipsAsking = false; /* a second click or a key repeat while the answer is on its way must not open it twice */
let tipsDialogMode = { kind: 'tips', then: null }; /* 'diagnosis': the same question, but the tips are not switched on, and the start goes on afterwards */
async function openTipsDialog(kind = 'tips', then = null) {
  const d = $('#tipsDialog'); if (d.open || tipsAsking) return; tipsAsking = true; tipsDialogMode = { kind: kind === 'diagnosis' || kind === 'pictures' ? kind : 'tips', then };
  let available; try { available = await bridge.tipsAvailable(); } finally { tipsAsking = false; } if (d.open) return;
  const choice = p => `<button class="choice" data-provider="${p}" ${available[p] ? '' : 'disabled'}><span class="choice-name">${TIPS_NAMES[p]}</span><span class="choice-note">${available[p] ? tx('tips.uses', { name: TIPS_NAMES[p] }) : tx('tips.notInstalled.short')}</span></button>`;
  const forDiagnosis = tipsDialogMode.kind !== 'tips', own = tipsDialogMode.kind === 'pictures' ? 'pic' : 'diag'; /* diagnosis and pictures: only the provider is chosen */
  d.setAttribute('aria-label', tx(forDiagnosis ? own + '.question.aria' : 'tips.question.aria'));
  d.innerHTML = `<header><h2>${esc(tx(forDiagnosis ? own + '.question' : 'tips.question'))}</h2>${iconButton('closeTips', 'x', tx('tips.close'), 'small')}</header>
    <div class="choices">${choice('claude')}${choice('codex')}</div>
    <p class="fine">${esc(tx(forDiagnosis ? own + '.fine' : 'tips.fine'))}</p>
    <div class="actions"><button class="btn" data-tips-cancel>${esc(tx('tips.cancel'))}</button></div>`;
  $$('.menu:popover-open').forEach(x => x.hidePopover()); d.showModal(); d.querySelector('[data-tips-cancel]').focus(); /* like every question: the safe answer has the focus */
}
$('#tipsDialog').addEventListener('click', async e => {
  const d = $('#tipsDialog'), p = e.target.closest('[data-provider]')?.dataset.provider;
  if (e.target === d || e.target.closest('[data-tips-cancel], [data-cmd="closeTips"]')) return d.close();
  if (p && TIPS_NAMES[p]) {
    const mode = tipsDialogMode; d.close();
    if (mode.kind !== 'tips') { tipsPrefs = { ...tipsPrefs, provider: p }; save(); await tipsApply(); mode.then?.(); return; } /* only the provider is chosen, the tips stay as they were */
    tipsPrefs = { on: true, provider: p }; save(); await tipsApply();
  }
});
/* Arrow keys choose, Enter takes. The Enter is consumed here so that no key press reaches the terminal. */
$('#tipsDialog').addEventListener('keydown', e => {
  const l = $$('#tipsDialog button:not([disabled])'), i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); } else if (e.key === 'Enter' && e.target.matches('button')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
});
$('#tipsDialog').addEventListener('close', () => { tipsDialogMode = { kind: 'tips', then: null }; setTimeout(() => { if (!$('dialog[open]')) focusTerminal(active); }, 60); });

/* ---------- The section in the observer ---------- */
const tipsCopy = t => { bridge.copy(t); toast(tx('tips.copied')); };
function tipsStatus() {
  const d = tipsData, parts = [], n = d.usage?.[d.provider] || 0, until = d.pausedUntil;
  parts.push(tx(n === 1 ? 'tips.usage.one' : 'tips.usage.many', { n, name: TIPS_NAMES[d.provider] || '…' }));
  if (until) parts.push(tx('tips.pause', { time: clockTime(Math.ceil(until / 1000)), reason: tx('tips.pause.' + (['limit', 'login', 'timeout', 'notfound'].includes(d.pauseReason) ? d.pauseReason : 'error'), { name: TIPS_NAMES[d.provider] }) }));
  else if (d.limitHold) parts.push(tx('tips.limitHold'));
  if (d.note && !until) parts.push(tx('tips.good'));
  return parts;
}
const tipTitle = t => t.title || tx(`tip.${t.kind}.title`, { name: t.skill?.id, ...t.params });
/* The sketch of the workers: the task, who runs beside whom, the reviewer after them. Side by side where the panel has room for all of them, otherwise one below the other (container query in app.css). */
function workersMap(w) {
  const box = (role, name, does, area) => `<p class="map-role">${esc(role)}</p>${name ? `<p class="map-name">${esc(name)}</p>` : ''}<p>${esc(does)}</p>${area ? `<p class="map-role">${esc(tx('tip.workers.area', { area }))}</p>` : ''}`;
  return `<div class="map-wrap"><div class="map n${w.parts.length}${w.reviewer ? ' rev' : ''}"><p class="map-task">${esc(tx('tip.workers.task'))}</p><ol class="map-team">${w.parts.map((p, i) => `<li class="map-box">${box(tx('diag.role.worker') + ' ' + (i + 1), p.name, p.does, p.area)}</li>`).join('')}</ol>${w.reviewer ? `<div class="map-box map-check">${box(tx('diag.role.reviewer'), '', w.reviewer)}</div>` : ''}</div></div>
    <p class="advice-meta">${w.reviewer ? '' : esc(tx('tip.workers.noReviewer')) + ' '}${esc(tx('diag.split.cost'))}</p>`;
}
/* The tip in front */
function tipItem(t) {
  const f = panes[t.paneId], sentence = t.sentence || tx(`tip.${t.kind}.sentence`, t.params || {}), library = t.kind === 'library', workers = t.kind === 'workers' && t.workers, foldable = t.kind !== 'skill' && !library && (t.kind !== 'newskill' || t.draft === 'done'), open = foldable && tipsOpen.has(t.id), id = esc(t.id);
  /* One button is the thing to do and looks like it, the others stay quiet */
  const button = (act, text, extra = '', main = false) => `<button class="btn ${main ? 'main' : 'quiet'}" data-tips="${act}" data-tip-id="${id}" data-fk="${act}:${id}" ${extra}>${esc(text)}</button>`;
  const main = library || t.kind === 'skill' ? button(library ? 'copy' : 'copy-call', tx(library ? 'tips.copyInstall' : 'tips.copyCall'), '', true)
    : t.kind === 'newskill' && t.draft !== 'done' ? button('draft', tx(t.draft === 'running' ? 'tips.drafting' : t.draft === 'failed' ? 'tips.draftRetry' : 'tips.draft'), t.draft === 'running' ? 'disabled' : '', true)
    : button('copy', tx(workers ? 'tips.copyWorkers' : 'tips.copy'), '', true);
  const details = library ? `<p class="advice-meta">${esc(tx('tip.library.maker', { maker: t.skill.maker }))}</p><pre class="advice-text">${esc(t.text)}</pre><p class="advice-meta">${esc(tx('tip.library.how.' + (t.skill.program === 'codex' ? 'codex' : 'claude'), { name: t.skill.id }))}</p>`
    : open ? `<pre class="advice-text">${esc(t.text)}</pre>${t.kind === 'prompt' && /\[[^\]\n]{2,80}\]/.test(t.text) ? `<p class="advice-meta">${esc(tx('tips.brackets'))}</p>` : ''}` : t.kind === 'newskill' && t.draft === 'failed' ? `<p class="advice-meta">${esc(tx('tips.draftFailed'))}</p>` : '';
  return `<div class="advice-item"><button class="where" data-goto="${esc(t.paneId)}" data-fk="where">${pixelIcon(t.paneId)}<span>${esc(f.name)}</span>${t.stale ? `<em>${esc(tx('tips.older'))}</em>` : ''}</button>
    <p class="advice-title" tabindex="-1" data-fk="lead">${esc(tipTitle(t))}</p><p class="advice-sentence">${esc(sentence)}</p>${workers ? workersMap(workers) : ''}${details}${main}
    <div class="advice-actions">${foldable ? button('open', tx(open ? 'tips.foldText' : 'tips.showText'), `aria-expanded="${open}"`) : ''}${t.skill ? button('mute', tx('tips.mute')) : ''}${button('dismiss', tx('tips.dismiss'))}</div></div>`;
}
/* All the others: one line each, a click brings it to the front */
const tipRow = t => `<li><button class="advice-row" data-tips="choose" data-tip-id="${esc(t.id)}" data-fk="row:${esc(t.id)}">${pixelIcon(t.paneId)}<span><span class="row-title">${esc(t.skill ? tx('tips.row.skill', { name: t.skill.id }) : tipTitle(t))}</span><small>${esc(panes[t.paneId].name)}${t.stale ? ' · ' + esc(tx('tips.older')) : ''}</small></span>${ic('chevron-right', 'sm')}</button></li>`;
/* Fresh before older, workers before the rest, then the newest. What the user chose or used stays in front until it goes or the observer is closed, whatever arrives meanwhile. */
function tipsSorted() {
  const l = tipsList().sort((a, b) => a.stale - b.stale || (b.kind === 'workers') - (a.kind === 'workers') || b.at - a.at), i = l.findIndex(t => t.id === tipsChosen);
  return i > 0 ? [l[i], ...l.slice(0, i), ...l.slice(i + 1)] : l;
}
function tipsSectionHtml() {
  const on = tipsOn(), check = `<button class="check-row" role="checkbox" aria-checked="${on}" data-tips="toggle" data-fk="toggle"><i class="check-box">${on ? ic('check', 'sm') : ''}</i><span>${esc(tx('tips.name'))}</span></button>`;
  if (!on) return `<section class="advice">${check}</section>`;
  const [lead, ...rest] = tipsSorted(), state = tipsStatus().map(esc).join(' · '), busy = tipsData.busy;
  return `${lead ? `<section class="advice">${tipItem(lead)}${rest.length ? `<h3>${esc(tx('tips.more'))}</h3><ol class="advice-rows">${rest.map(tipRow).join('')}</ol>` : ''}</section>` : ''}
    <section class="advice">${check}<p class="advice-meta num" data-tips-status>${state}</p>${lead ? '' : `<p class="advice-meta">${esc(tx('tips.none'))}</p>`}
    <div class="advice-foot"><button class="btn" data-tips="analyze" data-fk="analyze" ${busy || !active ? 'disabled' : ''}>${esc(tx(busy ? 'tips.analyzing' : 'tips.analyze'))}</button></div></section>`;
}
/* Rendering the observer anew would lose the focus: remember which button had it */
let tipsFocusSeen = true; /* was the mark of the focus visible? After a click with the mouse the new place needs none */
const tipsFocusKey = () => { const e = document.activeElement?.closest?.('#observer [data-fk]'); if (e) tipsFocusSeen = e.matches(':focus-visible'); return e?.dataset.fk || null; };
const tipsRestoreFocus = k => {
  if (!k) return; const same = $(`#observer [data-fk="${CSS.escape(k)}"]:not(:disabled)`); if (same) return same.focus({ focusVisible: true, preventScroll: true }); /* whoever scrolled on stays there */
  if (observerView !== 'diagnosis') $('#observer :is([data-fk="lead"], [data-fk="toggle"])')?.focus({ focusVisible: tipsFocusSeen, preventScroll: true }); /* the tip is gone or now in front: go on there */
};

async function tipsAct(act, id, button) {
  const t = tipsList().find(x => x.id === id);
  if (act === 'toggle') return tipsToggle();
  if (act === 'analyze') { tipsChosen = null; /* asked for: the answer may come to the front */ const r = await bridge.tipsAction('analyze', active); if (r?.status === 'none') toast(tx('tips.noTask')); else if (r?.status === 'busy') toast(tx('tips.running')); else if (r?.status === 'bad') toast(tx('tips.bad')); return; }
  if (!t) return;
  if (act === 'choose') { tipsChosen = id; if (!t.read) bridge.tipsAction('read', id); tipsRender(); $('#observer .advice-title').scrollIntoView({ block: 'nearest' }); return; }
  if (act !== 'dismiss' && act !== 'mute') tipsChosen = id; /* in use: nothing new takes its place */
  if (act === 'open') { if (t.kind === 'skill' || t.kind === 'library') return; if (tipsOpen.has(id)) tipsOpen.delete(id); else tipsOpen.add(id); if (!t.read) bridge.tipsAction('read', id); return tipsRender(); }
  if (act === 'copy') { tipsCopy(t.text); if (!t.read) bridge.tipsAction('read', id); return; }
  if (act === 'copy-call') { tipsCopy(t.text + ' '); if (!t.read) bridge.tipsAction('read', id); return; }
  if (act === 'dismiss') { tipsOpen.delete(id); return bridge.tipsAction('dismiss', id); }
  if (act === 'mute') return bridge.tipsAction('mute', t.skill?.id);
  if (act === 'draft') { tipsOpen.add(id); const r = await bridge.tipsAction('draft', id); if (r?.status === 'busy') toast(tx('tips.running')); }
}
/* Whoever is at the buttons of the tip in front keeps it there, whatever comes in */
$('#observer').addEventListener('focusin', e => { const b = e.target.closest('.advice [data-tip-id]'); if (b && b.dataset.tips !== 'choose') tipsChosen = b.dataset.tipId; });
$('#observer').addEventListener('click', e => { const b = e.target.closest('[data-tips]'); if (b && !b.disabled) tipsAct(b.dataset.tips, b.dataset.tipId, b); });
bridge.onTips(s => { tipsData = s; tipsRender(); });
async function tipsStart() { if (tipsPrefs.on || tipsPrefs.provider) await tipsApply(); } /* with only a provider (chosen for the diagnosis) the tips stay off */

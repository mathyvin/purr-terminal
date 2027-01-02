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
function tipItem(t) {
  const f = panes[t.paneId], title = t.title || tx(`tip.${t.kind}.title`, { name: t.skill?.id, ...t.params }), sentence = t.sentence || tx(`tip.${t.kind}.sentence`, t.params || {}), open = tipsOpen.has(t.id), library = t.kind === 'library', workers = t.kind === 'workers' && t.workers, foldable = t.kind !== 'skill' && !library && (t.kind !== 'newskill' || t.draft === 'done'), id = esc(t.id);
  /* The first button of a tip is the thing to do and looks like one, the others stay quiet */
  const button = (act, text, extra = '', main = false) => `<button class="btn ${main ? 'act' : 'quiet'}" data-tips="${act}" data-tip-id="${id}" data-fk="${act}:${id}" ${extra}>${text}</button>`;
  const actions = library || t.kind === 'skill' ? `${button(library ? 'copy' : 'copy-call', tx(library ? 'tips.copyInstall' : 'tips.copyCall'), '', true)}${button('mute', tx('tips.mute'))}`
    : t.kind === 'newskill' ? (t.draft === 'done' ? button('copy', tx('tips.copy'), '', true) : t.draft === 'running' ? button('draft', tx('tips.drafting'), 'disabled', true) : button('draft', tx(t.draft === 'failed' ? 'tips.draftRetry' : 'tips.draft'), '', true))
    : button('copy', tx(workers ? 'tips.copyWorkers' : 'tips.copy'), '', true);
  /* Who does what: always in sight, only the text to copy is folded away */
  const team = workers ? `<ol class="advice-team">${workers.parts.map((p, i) => `<li><p class="advice-role">${esc(tx('diag.role.worker'))} ${i + 1}: ${esc(p.name)}</p><p>${esc(p.does)}</p><p class="advice-meta">${esc(tx('tip.workers.area', { area: p.area }))}</p></li>`).join('')}${workers.reviewer ? `<li><p class="advice-role">${esc(tx('diag.role.reviewer'))}</p><p>${esc(workers.reviewer)}</p></li>` : ''}</ol><p class="advice-meta">${workers.reviewer ? '' : esc(tx('tip.workers.noReviewer')) + ' '}${esc(tx('diag.split.cost'))}</p>` : '';
  const body = `<div class="advice-body">${team}${library ? `<p class="advice-meta">${esc(tx('tip.library.maker', { maker: t.skill.maker }))}</p><pre class="advice-text">${esc(t.text)}</pre><p class="advice-meta">${esc(tx('tip.library.how.' + (t.skill.program === 'codex' ? 'codex' : 'claude'), { name: t.skill.id }))}</p>` : ''}${foldable && open ? `<pre class="advice-text">${esc(t.text)}</pre>${t.kind === 'prompt' && /\[[^\]\n]{2,80}\]/.test(t.text) ? `<p class="advice-meta">${esc(tx('tips.brackets'))}</p>` : ''}` : t.kind === 'newskill' && t.draft === 'failed' ? `<p class="advice-meta">${esc(tx('tips.draftFailed'))}</p>` : ''}<div class="advice-actions">${actions}${button('dismiss', tx('tips.dismiss'))}</div></div>`;
  return `<li class="advice-item${t.stale ? ' stale' : ''}"><button class="where" data-goto="${esc(t.paneId)}">${pixelIcon(t.paneId)}<span>${esc(f.name)}</span>${t.stale ? `<em>${esc(tx('tips.older'))}</em>` : ''}</button>
    <button class="advice-title" data-tips="open" data-tip-id="${id}" data-fk="open:${id}" ${foldable ? `aria-expanded="${open}"` : ''}><span>${esc(title)}</span>${foldable ? ic('chevron-down', 'sm') : ''}</button><p class="advice-sentence">${esc(sentence)}</p>${body}</li>`;
}
function tipsSectionHtml() {
  const on = tipsOn(), check = `<button class="check-row" role="checkbox" aria-checked="${on}" data-tips="toggle" data-fk="toggle"><i class="check-box">${on ? ic('check', 'sm') : ''}</i><span>${esc(tx('tips.name'))}</span></button>`;
  if (!on) return `<section class="advice">${check}</section>`;
  const l = tipsList().sort((a, b) => a.stale - b.stale || b.at - a.at), state = tipsStatus().map(esc).join(' · '), busy = tipsData.busy;
  return `<section class="advice">${check}<p class="advice-meta num">${state}</p>
    <div class="advice-foot"><button class="btn" data-tips="analyze" data-fk="analyze" ${busy || !active ? 'disabled' : ''}>${esc(tx(busy ? 'tips.analyzing' : 'tips.analyze'))}</button></div>${l.length ? `<ol class="advice-list">${l.map(tipItem).join('')}</ol>` : `<p class="advice-meta">${esc(tx('tips.none'))}</p>`}</section>`;
}
/* Rendering the observer anew would lose the focus: remember which button had it */
const tipsFocusKey = () => document.activeElement?.closest?.('#observer [data-fk]')?.dataset.fk || null;
const tipsRestoreFocus = k => { if (k) $(`#observer [data-fk="${CSS.escape(k)}"]`)?.focus({ focusVisible: true }); };

async function tipsAct(act, id, button) {
  const t = tipsList().find(x => x.id === id);
  if (act === 'toggle') return tipsToggle();
  if (act === 'analyze') { const r = await bridge.tipsAction('analyze', active); if (r?.status === 'none') toast(tx('tips.noTask')); else if (r?.status === 'busy') toast(tx('tips.running')); else if (r?.status === 'bad') toast(tx('tips.bad')); return; }
  if (!t) return;
  if (act === 'open') { if (t.kind === 'skill' || t.kind === 'library') return; if (tipsOpen.has(id)) tipsOpen.delete(id); else tipsOpen.add(id); if (!t.read) bridge.tipsAction('read', id); return tipsRender(); }
  if (act === 'copy') { tipsCopy(t.text); if (!t.read) bridge.tipsAction('read', id); return; }
  if (act === 'copy-call') { tipsCopy(t.text + ' '); if (!t.read) bridge.tipsAction('read', id); return; }
  if (act === 'dismiss') { tipsOpen.delete(id); return bridge.tipsAction('dismiss', id); }
  if (act === 'mute') return bridge.tipsAction('mute', t.skill?.id);
  if (act === 'draft') { tipsOpen.add(id); const r = await bridge.tipsAction('draft', id); if (r?.status === 'busy') toast(tx('tips.running')); }
}
$('#observer').addEventListener('click', e => { const b = e.target.closest('[data-tips]'); if (b && !b.disabled) tipsAct(b.dataset.tips, b.dataset.tipId, b); });
bridge.onTips(s => { tipsData = s; tipsRender(); });
async function tipsStart() { if (tipsPrefs.on || tipsPrefs.provider) await tipsApply(); } /* with only a provider (chosen for the diagnosis) the tips stay off */

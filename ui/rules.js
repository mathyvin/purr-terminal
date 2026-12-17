'use strict';
/* Shared rules for Claude and Codex: the hints in the observer, the sheet to compare and sync, the undo. Everything that is read from files
   enters the page as text only. All reading, deciding and writing happens in the main process, here only the choices are sent. */
let rulesData = { auto: true, hints: [] };
const rulesName = h => h.global ? tx('rules.global') : h.name;
const rulesVisible = () => (rulesData.hints || []).filter(h => h.kind || h.undo);

/* ---------- Hints in the observer ---------- */
function rulesHintsHtml() {
  const l = rulesVisible(); if (!l.length) return '';
  return l.map((h, i) => {
    const text = h.kind ? tx('rules.hint.' + h.kind, { name: rulesName(h) }) : tx('rules.hint.undo', { name: rulesName(h) });
    const buttons = h.kind ? `<button class="btn" data-rules="open" data-key="${esc(h.key)}" data-fk="rules-open-${i}">${esc(tx('rules.view'))}</button><button class="btn quiet" data-rules="mute" data-key="${esc(h.key)}" data-fk="rules-mute-${i}">${esc(tx('rules.mute'))}</button>`
      : `<button class="btn" data-rules="undo" data-key="${esc(h.key)}" data-id="${esc(h.undo)}" data-fk="rules-undo-${i}">${esc(tx('rules.undo'))}</button>`;
    return `<section class="advice" data-rules-hint="${i}"><p>${esc(text)}</p><div class="advice-foot">${buttons}</div></section>`;
  }).join('');
}
function rulesRender() { renderTopbar(); if (observerOpen) renderObserver(); }
let rulesSyncedAuto = null;
/* The setting "Always keep in sync" goes to the main process, which does the checking and the automatic part */
function rulesSync() { const on = settings.rulesAuto !== false; if (rulesSyncedAuto === on) return; rulesSyncedAuto = on; bridge.rulesConfigure({ auto: on }).then(s => { if (s) { rulesData = s; rulesRender(); } }); }
bridge.onRules((s, ev) => {
  rulesData = s; rulesRender();
  if (ev?.auto?.length) for (const x of ev.auto) rulesToast(tx('rules.done.auto', { name: x.name }), x.key, x.id);
  if ($('#rulesSheet').open && $('#rulesSheet')._key && !$('#rulesSheet')._busy) rulesStale();
});

/* ---------- Toast with undo ---------- */
function rulesToast(text, key, id) {
  toast(text); if (!key || !id) return; const m = $('#toast'), b = document.createElement('button');
  b.className = 'btn quiet'; b.dataset.rulesUndo = id; b.dataset.key = key; b.textContent = tx('rules.undo'); m.append(b); clearTimeout(toastTimer); toastTimer = setTimeout(() => m.hidePopover(), 12000);
}
const rulesError = (r, undo = false) => toast(tx(undo && r?.error === 'changed' ? 'rules.err.undo.changed' : 'rules.err.' + (TEXTS['rules.err.' + r?.error] ? r.error : 'none')));
async function rulesUndo(key, id) {
  const r = await bridge.rulesUndo(key, id);
  if (r?.ok) { toast(tx('rules.undone')); if ($('#rulesSheet').open) $('#rulesSheet').close(); } else rulesError(r, true);
}
$('#toast').addEventListener('click', e => { const b = e.target.closest('[data-rules-undo]'); if (b) rulesUndo(b.dataset.key, b.dataset.rulesUndo); });

/* ---------- Sheet ---------- */
const rulesChoices = ['both', 'claude', 'codex'];
let rulesNo = 0, rulesPrevNo = 0;
function rulesItemHtml(x) {
  const title = x.title || tx('rules.item.start'), n = x.lines.length, seg = rulesChoices.map(c => `<button data-rules="choice" data-id="${esc(x.id)}" data-value="${c}" aria-pressed="${x.choice === c}">${esc(tx('rules.choice.' + c))}</button>`).join('');
  return `<div data-r="item" data-item="${esc(x.id)}"><div><strong>${esc(title)}</strong><span class="seg" role="group" aria-label="${esc(title)}">${seg}</span></div>
    ${x.conflict ? `<small>${esc(tx('rules.item.conflict'))}</small>` : ''}
    <details><summary>${esc(n === 1 ? tx('rules.item.lines.one') : tx('rules.item.lines', { n }))}</summary><pre data-r="lines"></pre></details></div>`;
}
function rulesFillPreview(b, p) {
  const one = k => `<details data-r="preview" open><summary>${esc(tx('rules.preview.' + k))}</summary><pre data-r="${k}"></pre></details>`;
  b.querySelector('[data-r="preview-box"]').innerHTML = (p?.ok === false ? `<p data-r="warn">${esc(tx('rules.warn.lost'))}</p>` : '') + (p?.warnings?.includes('big') ? `<p data-r="warn">${esc(tx('rules.warn.big'))}</p>` : '') + (Object.values(b._choices || {}).includes('codex') ? `<p>${esc(tx('rules.codex.note'))}</p>` : '') + (p && !p.changed ? `<p>${esc(tx('rules.preview.same'))}</p>` : '') + one('claude') + one('agents');
  for (const k of ['claude', 'agents']) { const e = b.querySelector(`pre[data-r="${k}"]`); if (e) e.textContent = p?.[k] ?? tx('rules.preview.none'); }
  b.querySelector('[data-rules="apply"]').disabled = !p || !p.changed || p.ok === false;
}
function rulesRenderSheet(d) {
  const b = $('#rulesSheet'), head = `<header><h2>${esc(d.global ? tx('rules.sheet.global') : tx('rules.sheet.title'))}</h2><span>${esc(d.global ? '' : d.name)}</span>${iconButton('closeRules', 'x', tx('rules.close'), 'small')}</header>`;
  b._key = d.key; b._data = d; b._busy = false; b._choices = null;
  if (d.locked) { b.innerHTML = `${head}<div data-r="body" tabindex="-1"><p>${esc(tx('rules.sheet.locked'))}</p></div><footer><small></small><div><button class="btn" data-rules="close">${esc(tx('rules.close'))}</button></div></footer>`; return; }
  const by = s => d.items.filter(x => x.src === s), group = s => by(s).length ? `<h3>${esc(tx('rules.group.' + s))}</h3>${by(s).map(rulesItemHtml).join('')}` : '';
  b.innerHTML = `${head}<div data-r="body" tabindex="-1"><p>${esc(tx('rules.sheet.' + d.state))}</p>${d.global ? `<p>${esc(tx('rules.sheet.globalNote'))}</p>` : ''}${group('both')}${group('claude')}${group('agents')}<div data-r="preview-box"></div></div>
    <footer><small>${esc(tx('rules.backup.note'))}</small><div>${d.undo ? `<button class="btn quiet" data-rules="undo" data-key="${esc(d.key)}" data-id="${esc(d.undo)}">${esc(tx('rules.undo'))}</button>` : ''}<button class="btn" data-rules="close">${esc(tx('rules.cancel'))}</button><button class="btn main" data-rules="apply">${esc(tx('rules.sync'))}</button></div></footer>`;
  b._choices = Object.fromEntries(d.items.map(x => [x.id, x.choice]));
  for (const x of d.items) { const pre = b.querySelector(`[data-item="${CSS.escape(x.id)}"] pre`); if (pre) pre.textContent = x.lines.join('\n'); }
  rulesFillPreview(b, d.preview);
}
async function rulesOpen(key) {
  const b = $('#rulesSheet'), my = ++rulesNo; $$('.menu:popover-open').forEach(x => x.hidePopover());
  if (!b.open) { b._key = null; b.innerHTML = `<header><h2>${esc(tx('rules.sheet.title'))}</h2><span></span>${iconButton('closeRules', 'x', tx('rules.close'), 'small')}</header><div data-r="body"><p>${esc(tx('rules.sheet.reading'))}</p></div><footer></footer>`; b.showModal(); }
  const d = await bridge.rulesOpen(key); if (my !== rulesNo || !b.open) return;
  if (!d) { b.close(); return toast(tx('rules.err.none')); }
  rulesRenderSheet(d); b.querySelector('[data-r="body"]')?.focus({ focusVisible: false });
}
/* The files changed while the sheet was open: show them anew, the choices start from the defaults again */
function rulesStale() { const b = $('#rulesSheet'), k = b._key; if (!k) return; bridge.rulesOpen(k).then(d => { if (d && b.open && b._key === k && !b._busy && d.token !== b._data?.token) rulesRenderSheet(d); }); }
async function rulesChoose(id, value) {
  const b = $('#rulesSheet'); if (!b._choices || !rulesChoices.includes(value)) return; b._choices[id] = value; const my = ++rulesPrevNo;
  b.querySelectorAll(`[data-rules="choice"][data-id="${CSS.escape(id)}"]`).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.value === value)));
  const p = await bridge.rulesPreview(b._key, b._data.token, b._choices); if (my !== rulesPrevNo || !b.open) return;
  if (p?.stale) return rulesStale(); rulesFillPreview(b, p);
}
async function rulesApply() {
  const b = $('#rulesSheet'); if (!b._key || b._busy || !b._choices) return; b._busy = true; const key = b._key;
  const r = await bridge.rulesApply(key, b._data.token, b._choices); b._busy = false;
  if (r?.ok) { b.close(); if (r.noop) toast(tx('rules.preview.same')); else rulesToast(tx('rules.done'), key, r.backupId); return; }
  rulesError(r); if (r?.error === 'changed') rulesStale();
}
$('#rulesSheet').addEventListener('click', e => {
  const b = $('#rulesSheet'); if (e.target === b || e.target.closest('[data-cmd="closeRules"], [data-rules="close"]')) return b.close();
  const x = e.target.closest('[data-rules]'); if (!x || x.disabled) return;
  if (x.dataset.rules === 'choice') rulesChoose(x.dataset.id, x.dataset.value); else if (x.dataset.rules === 'apply') rulesApply(); else if (x.dataset.rules === 'undo') rulesUndo(x.dataset.key, x.dataset.id);
});
$('#rulesSheet').addEventListener('close', () => { $('#rulesSheet')._key = null; rulesNo++; setTimeout(() => { if (!$('dialog[open]')) focusTerminal(active); }, 60); });
/* The buttons in the observer */
$('#observer').addEventListener('click', e => {
  const x = e.target.closest('[data-rules]'); if (!x) return;
  if (x.dataset.rules === 'open') rulesOpen(x.dataset.key); else if (x.dataset.rules === 'mute') bridge.rulesMute(x.dataset.key); else if (x.dataset.rules === 'undo') rulesUndo(x.dataset.key, x.dataset.id);
});
rulesSync();

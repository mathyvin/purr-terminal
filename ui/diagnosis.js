'use strict';
/* Diagnosis in the observer: the list of checks with ticks, the start, the progress and the results. Everything shown here is text that the main process
   has already checked, and it only ever enters the page as text. Nothing in here writes into a terminal or changes a file. */
const DIAG_CHECKS = [
  { id: 'context', cost: 0 }, { id: 'usage', cost: 0 }, { id: 'instructions', cost: 0 }, { id: 'skills', cost: 0 }, { id: 'models', cost: 0 },
  { id: 'lastTask', cost: 1 }, { id: 'instructionsDeep', cost: 1 }, { id: 'skillDeep', cost: 1 }, { id: 'split', cost: 1 }
];
const DIAG_IDS = DIAG_CHECKS.map(c => c.id);
const MAX_SHOWN = 3;
let diagChoices = null, diagChoicesFor = null, diagFetching = false, diagFetchTimer = 0; /* what exists in the project of the active window */
let diagSkill = '', diagText = '', diagFrom = 'last', diagCaret = null, diagRunSeen = 0; const diagMore = new Set(), diagOpen = new Set(); /* unfolded: more notes of a check, single notes */
const observerIs = v => observerView === v;
/* Which window is checked: the one chosen in the list, otherwise the active one (then it follows the focus). A chosen window that was closed falls back to the active one. */
let diagTarget = null;
const diagPane = () => { if (diagTarget && !panes[diagTarget]) diagTarget = null; return diagTarget || active; };
/* A window by name, as the sidebar names it: project and topic, or its number within the project */
function diagWindowName(id) {
  const f = panes[id]; if (!f) return ''; const same = order.filter(x => projectKey(panes[x].project) === projectKey(f.project)), sub = topicOf(f) || subfolderOf(f) || (same.length > 1 ? tx('side.window', { n: same.indexOf(id) + 1 }) : '');
  return sub ? `${f.name} · ${sub}` : f.name;
}

/* A key with a variant for a count of 1: "name.one" if it exists */
function diagTx(key, params = {}) { return params.n === 1 && TEXTS[key + '.one'] ? tx(key + '.one', params) : tx(key, params); }
const diagNum = n => Number(n).toLocaleString(textLocale());
const diagTime = at => clockTime(Math.ceil(at / 1000));
function diagDuration(minutes) { const h = Math.floor(minutes / 60), m = minutes % 60; return h ? `${h} ${tx('diag.unit.h')} ${m} ${tx('diag.unit.min')}` : `${m} ${tx('diag.unit.min')}`; }

/* ---------- What exists, what is ticked, what can run ---------- */
async function diagRefreshChoices(force = false) {
  const id = diagPane(); if (!id || (diagFetching && !force)) return; diagFetching = true;
  try { const r = await bridge.diagnosisChoices(id); if (id === diagPane()) { diagChoices = r; diagChoicesFor = id; if (diagChoices && diagSkill && !diagChoices.skills.some(s => s.id === diagSkill)) diagSkill = ''; } }
  finally { diagFetching = false; } if (observerOpen && observerIs('diagnosis')) renderObserver();
}
const diagSoon = () => { clearTimeout(diagFetchTimer); diagFetchTimer = setTimeout(() => diagRefreshChoices(), 400); };
/* Rows that cannot run for this window: nothing to take from */
function diagOff(id) {
  const c = diagChoices; if (!c) return false;
  if (id === 'lastTask') return !c.hasTask; if (id === 'instructionsDeep') return !c.hasClaudeMd; if (id === 'skillDeep') return !c.skills.length; return false;
}
const diagTicked = id => diagPrefs.checked.includes(id);
function diagRunnable(id) {
  if (!diagTicked(id) || diagOff(id)) return false;
  if (id === 'skillDeep') return !!diagSkill; if (id === 'split') return diagFrom === 'last' ? !!diagChoices?.hasTask : diagText.trim().length >= 10; return true;
}
const diagPlan = () => DIAG_CHECKS.filter(c => diagRunnable(c.id)).map(c => c.id);
const diagCalls = () => diagPlan().filter(id => DIAG_CHECKS.find(c => c.id === id).cost).length;
const diagRunning = () => !!diagData?.running;

/* ---------- Everything that was found, at once ---------- */
/* The suggested requests of all notes, in the order of the list */
function diagAllTexts() { const d = diagData, l = []; for (const id of d?.order || []) for (const n of d.items?.[id]?.result?.notes || []) if (typeof n.copy === 'string' && n.copy.trim()) l.push(n.copy.trim()); return l; }
const diagAllText = () => diagAllTexts().join('\n\n').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ''); /* plain text: no control character ever reaches a terminal from here */
/* Puts them into the input of the window they belong to. Only as a paste into a running program that asked for pastes (Claude and Codex do): then line breaks stay text.
   Into a bare shell every line would be a command, so there the text is copied instead. Nothing is ever sent: Enter stays with the user. Not while an approval waits. */
async function diagInsertAll() {
  const text = diagAllText(); if (!text || diagRunning()) return; const id = diagData.paneId, f = panes[id], t = TERM[id], name = diagWindowName(id);
  if (!f || !t || f.alive === false) { bridge.copy(text); return toast(tx('diag.all.gone')); }
  const waits = () => panes[id].guard || panes[id].state === 'waiting'; if (waits()) return toast(tx('diag.all.wait', { name }));
  let runs = false; try { runs = (await bridge.isRunning(id)) === true; } catch {}
  if (!panes[id] || TERM[id] !== t) return; if (waits()) return toast(tx('diag.all.wait', { name }));
  if (!runs || !t.term.modes.bracketedPasteMode) { bridge.copy(text); return toast(tx('diag.all.copied', { name })); }
  t.term.paste(text); focusPane(id); toast(tx('diag.all.inserted', { name }));
}

/* ---------- Start and cancel ---------- */
async function diagStart() {
  if (diagRunning()) return; const ids = diagPlan(); if (!ids.length) return toast(tx('diag.none')); const paneId = diagPane(); if (!paneId) return toast(tx('diag.noPane'));
  if (diagCalls() && !tipsPrefs.provider) return openTipsDialog('diagnosis', diagStart); /* the same question as for the tips, without switching them on */
  const r = await bridge.diagnosisStart({ ids, paneId, skill: diagSkill, text: diagText, from: diagFrom });
  if (r?.status === 'busy') toast(tx('diag.busy')); else if (r?.status === 'nopane') toast(tx('diag.noPane')); else if (r?.status === 'none') toast(tx('diag.none')); else if (r?.status === 'noprovider') openTipsDialog('diagnosis', diagStart);
}
async function diagCancel() { diagCancelling = true; renderObserver(); await bridge.diagnosisCancel(); diagCancelling = false; }
let diagCancelling = false;

/* ---------- Results ---------- */
const diagCause = c => TEXTS['diag.cause.' + c] ? tx('diag.cause.' + c) : c.replace(/_/g, ' '), diagCauseText = c => c ? ` · ${diagCause(c)}` : '';
/* claude-opus-5-5 -> Opus 5.5, anything else stays as it is. The space does not break. */
const diagModel = m => { const r = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(m); return r ? `${r[1][0].toUpperCase()}${r[1].slice(1)}\u00a0${r[2]}${r[3] ? '.' + r[3] : ''}` : m; };
function diagFactHtml(f) {
  const p = f.params || {}, line = t => `<li>${esc(t)}</li>`;
  switch (f.code) {
    case 'context': return line(tx('diag.fact.context', { pct: p.pct }));
    case 'age': return line(tx('diag.fact.age', { time: diagDuration(p.minutes) }));
    case 'hit': return line(tx('diag.fact.hit', { pct: p.pct, requests: diagNum(p.requests) }));
    case 'warm': return line(tx('diag.fact.warm', { time: clockTime(Math.floor(p.time / 1000)) }));
    case 'misses': return line(tx('diag.fact.misses', { misses: p.misses, requests: diagNum(p.requests), cause: diagCauseText(p.cause) }));
    case 'last': return line(tx('diag.fact.last', { fresh: diagNum(p.fresh), cached: diagNum(p.cached) }));
    case 'total': return line(diagTx('diag.fact.total', { days: p.days, n: p.n, count: diagNum(p.n) }));
    case 'none': return line(tx('diag.fact.none', p));
    case 'subagents': return line(tx('diag.fact.subagents', { pct: Math.round(p.pct) }));
    case 'cache': return line(tx('diag.fact.cache', { pct: Math.round(p.pct) }));
    case 'unpriced': return line(tx('diag.fact.unpriced', { names: p.names.map(diagModel).join(', ') }));
    case 'skipped': return line(diagTx('diag.fact.skipped', p));
    case 'ids': return line(diagTx('diag.fact.ids', p));
    case 'file': return line(tx('diag.fact.file', p));
    case 'skills': return line(tx('diag.fact.skills', p));
    case 'chars': return line(tx('diag.fact.chars', { tokens: diagNum(p.tokens) }));
    case 'discarded': return line(diagTx('diag.fact.discarded', { n: p.n }));
    case 'projects': case 'models': { /* shares as small bars, in percent of the whole */
      const rows = [...p.items, ...(p.other >= 0.5 ? [{ name: tx('diag.fact.other'), pct: p.other }] : [])];
      return `<li class="diag-shares"><span class="diag-share-title">${esc(tx('diag.fact.' + f.code))}</span>${rows.map(x => `<span class="diag-share"><span class="diag-share-name">${esc((f.code === 'models' ? diagModel(x.name) : x.name) || '?')}</span><i style="--w:${Math.max(1, Math.min(100, x.pct))}%"></i><span class="num">${x.pct < 1 ? '< 1' : Math.round(x.pct)} %</span></span>`).join('')}</li>`;
    }
    default: return line(tx(`diag.fact.${f.code}`, p));
  }
}
/* A note: one line that says what. Unfolded: why, what you can do, and the ready request, visible before it is copied */
function diagNoteHtml(checkId, n, i) {
  const k = 'diag.n.' + n.code, values = n.code === 'use.model' ? { ...n.params, name: diagModel(n.params.name) } : n.params, what = n.title || diagTx(k + '.what', values), why = n.why || (TEXTS[k + '.why'] ? diagTx(k + '.why', values) : '') + (n.params?.cause ? ' ' + tx('diag.n.cache.misses.last', { cause: diagCause(n.params.cause) }) : ''), todo = n.todo || (TEXTS[k + '.todo'] ? tx(k + '.todo', n.params) : '');
  const key = `${checkId}:${i}`, open = diagOpen.has(key), head = `<button class="advice-title diag-what" data-diag="note" data-check="${esc(checkId)}" data-note="${i}" data-fk="note:${esc(key)}" aria-expanded="${open}"><span>${esc(what)}</span>${ic('chevron-down', 'sm')}</button>`;
  if (!open) return `<li class="diag-note">${head}</li>`;
  return `<li class="diag-note">${head}${n.quote ? `<p class="diag-quote">${esc(n.quote)}</p>` : ''}${why ? `<p class="advice-sentence">${esc(why)}</p>` : ''}${todo ? `<p class="advice-sentence">${esc(tx('diag.todo', { text: todo }))}</p>` : ''}
    ${n.copy ? `<pre class="advice-text">${esc(n.copy.trim())}</pre><div class="advice-actions"><button class="btn quiet" data-diag="copy" data-check="${esc(checkId)}" data-note="${i}" data-fk="copy:${esc(checkId)}:${i}">${esc(tx('diag.copy'))}</button></div>` : ''}</li>`;
}
function diagSplitHtml(checkId, s) {
  return `<div class="diag-split"><p class="diag-what">${esc(tx('diag.split.rec.' + s.recommendation))}${s.reviewer ? ` · ${esc(tx('diag.split.reviewer'))}` : ''}</p><p class="advice-sentence">${esc(s.why)}</p>
    <ol class="diag-notes">${s.prompts.map((p, i) => `<li class="diag-note"><p class="diag-what">${esc(tx('diag.role.' + p.role))}: ${esc(p.title)}</p><pre class="advice-text">${esc(p.text)}</pre><div class="advice-actions"><button class="btn quiet" data-diag="copy-split" data-check="${esc(checkId)}" data-note="${i}" data-fk="copy-split:${i}">${esc(tx('diag.copy'))}</button></div></li>`).join('')}</ol>
    <p class="advice-meta">${esc(tx('diag.split.cost'))}${s.recommendation === 'single' ? ' ' + esc(tx('diag.split.single')) : ''}</p></div>`;
}
function diagResultHtml(id, it) {
  const wait = key => `<p class="advice-meta diag-state">${esc(tx(key))}</p>`;
  if (it.state === 'waiting') return wait('diag.state.waiting');
  if (it.state === 'running') return `<p class="advice-meta diag-state running">${esc(tx('diag.state.running'))}${it.progress ? ` · ${esc(tx('diag.progress', it.progress))}` : ''}</p>`;
  if (it.state === 'cancelled') return wait('diag.state.cancelled'); if (it.state === 'skipped') return wait('diag.state.skipped');
  const r = it.result; if (!r) return '';
  const when = `<span class="num">${esc(tx('diag.at', { time: diagTime(r.at) }))}</span>`;
  if (r.status === 'unavailable') return `<p class="advice-meta">${esc(tx('diag.unavailable.' + (TEXTS['diag.unavailable.' + r.reason] ? r.reason : 'unknown')))}</p>`;
  if (r.status === 'error') return `<p class="advice-meta">${esc(tx('diag.err.' + (TEXTS['diag.err.' + r.error] ? r.error : 'error'), { name: TIPS_NAMES[diagData.provider] || '' }))}</p>`;
  const facts = (r.facts || []).map(diagFactHtml).join('');
  if (r.status === 'answer') return `<div class="diag-result"><p class="diag-status">${when}</p>${diagSplitHtml(id, r.split)}</div>`;
  const n = r.notes.length, open = diagMore.has(id), shown = open ? r.notes : r.notes.slice(0, MAX_SHOWN);
  const head = r.status === 'ok' ? tx('diag.ok') : tx(n === 1 ? 'diag.notes.one' : 'diag.notes.many', { n });
  const more = n > MAX_SHOWN ? `<button class="btn quiet diag-more" data-diag="more" data-check="${esc(id)}" data-fk="more:${esc(id)}" aria-expanded="${open}">${esc(open ? tx('diag.less') : tx('diag.more', { n: n - MAX_SHOWN }))}</button>` : '';
  return `<div class="diag-result"><p class="diag-status"><span class="diag-verdict">${esc(head)}</span> · ${when}</p>${facts ? `<ul class="diag-facts advice-meta">${facts}</ul>` : ''}${n ? `<ol class="diag-notes">${shown.map((x, i) => diagNoteHtml(id, x, i)).join('')}</ol>${more}` : ''}</div>`;
}

/* ---------- The list ---------- */
function diagRowHtml(c) {
  const id = c.id, off = diagOff(id), on = diagTicked(id) && !off, it = diagData?.items?.[id], busy = diagRunning(), key = esc(id);
  const price = c.cost ? tx('diag.price.call') : ''; /* the group heading already says "ohne Tokenkosten" */
  const sends = c.cost && on && !off ? `<p class="advice-meta diag-sends">${esc(tx('diag.sends.' + id))} ${esc(tx('diag.sends.fine'))}</p>` : '';
  const offText = off ? `<p class="advice-meta diag-sends">${esc(tx('diag.off.' + id))}</p>` : '';
  return `<li class="diag-item"><button class="check-row diag-check" role="checkbox" aria-checked="${on}" ${off || busy ? 'aria-disabled="true"' : ''} data-diag="tick" data-check="${key}" data-fk="tick:${key}"><i class="check-box">${on ? ic('check', 'sm') : ''}</i>
    <span class="diag-text"><span class="diag-name">${esc(tx('diag.check.' + id))}</span>${it?.result && !busy ? '' : `<span class="diag-sentence">${esc(tx('diag.check.' + id + '.sentence'))}</span>`}</span>${price ? `<span class="diag-price call">${esc(price)}</span>` : ''}</button>${offText}${sends}${diagInputs(id, on)}${it ? diagResultHtml(id, it) : ''}</li>`;
}
function diagInputs(id, on) {
  if (!on || diagRunning()) return '';
  if (id === 'skillDeep') return `<label class="diag-field"><span class="advice-meta">${esc(tx('diag.skill.label'))}</span><select class="diag-select" data-diag-skill data-fk="skill"><option value="">${esc(tx('diag.skill.choose'))}</option>${(diagChoices?.skills || []).map(s => `<option value="${esc(s.id)}" ${s.id === diagSkill ? 'selected' : ''}>${esc(s.id)}</option>`).join('')}</select></label>`;
  if (id === 'split') return `<div class="diag-field"><div class="seg" role="group">${['last', 'text'].map(k => `<button data-diag="from" data-from="${k}" data-fk="from:${k}" aria-pressed="${diagFrom === k}" ${k === 'last' && !diagChoices?.hasTask ? 'aria-disabled="true"' : ''}>${esc(tx('diag.split.' + k))}</button>`).join('')}</div>
    ${diagFrom === 'text' ? `<textarea class="diag-textarea" data-diag-text data-fk="text" rows="4" maxlength="6000" placeholder="${esc(tx('diag.split.placeholder'))}" aria-label="${esc(tx('diag.split.placeholder'))}">${esc(diagText)}</textarea>` : !diagChoices?.hasTask ? `<p class="advice-meta">${esc(tx('diag.split.noTask'))}</p>` : ''}</div>`;
  return '';
}
function diagSumText() {
  const n = diagCalls(), plan = diagPlan(); if (!plan.length) return tx('diag.sum.none'); if (!n) return tx('diag.sum.free');
  const name = TIPS_NAMES[tipsPrefs.provider]; return name ? tx(n === 1 ? 'diag.sum.one' : 'diag.sum.many', { n, name }) : tx(n === 1 ? 'diag.sum.ask.one' : 'diag.sum.ask.many', { n });
}
function diagHtml() {
  const id = diagPane(); if (id && diagChoicesFor !== id) diagRefreshChoices();
  if (!id || !panes[id]) return `<section class="diagnosis"><p class="advice-meta">${esc(tx('diag.noProject'))}</p></section>`;
  const name = panes[id].name, running = diagRunning(), other = diagData?.paneId ? diagData.paneId !== id : diagData?.project && diagData.project !== (diagChoices?.project || name), old = !!diagData?.runId && other;
  /* With more than one window the window is chosen from a list. The first entry follows the focus, the others stay where they are. */
  const head = order.length > 1
    ? `<label class="diag-target"><span class="diag-project">${esc(tx('diag.target.label'))}</span><select class="diag-select" data-diag-target data-fk="target" ${running ? 'disabled' : ''}><option value="" ${diagTarget ? '' : 'selected'}>${esc(tx('diag.target.active', { name: diagWindowName(active) }))}</option>${order.map(x => `<option value="${x}" ${x === diagTarget ? 'selected' : ''}>${esc(diagWindowName(x))}</option>`).join('')}</select></label>`
    : `<p class="diag-project">${esc(tx('diag.project', { name }))}</p>`;
  const group = (title, cost) => `<h3>${esc(tx(title))}</h3><ul class="diag-list">${DIAG_CHECKS.filter(c => !!c.cost === cost).map(diagRowHtml).join('')}</ul>`;
  const foot = running ? `<button class="btn" data-diag="cancel" data-fk="cancel" ${diagCancelling ? 'disabled' : ''}>${esc(tx(diagCancelling ? 'diag.cancelling' : 'diag.cancel'))}</button>` : `<button class="btn main" data-diag="start" data-fk="start" ${diagPlan().length ? '' : 'disabled'}>${esc(tx('diag.start'))}</button>`;
  const found = running ? 0 : diagAllTexts().length, into = diagWindowName(diagData?.paneId);
  const all = found ? `<div class="diag-all"><span class="advice-meta">${esc(tx('diag.all.label', { n: found }))}</span><span class="diag-all-actions"><button class="btn quiet" data-diag="copy-all" data-fk="copy-all">${esc(tx('diag.all.copy'))}</button>${into ? `<button class="btn" data-diag="insert-all" data-fk="insert-all" data-tip="${esc(tx('diag.all.tip', { name: into }))}">${esc(tx('diag.all.insert'))}</button>` : ''}</span></div>` : '';
  return `<section class="diagnosis">${head}${all}${old && !running ? `<p class="advice-meta">${esc(tx('diag.resultsFor', { name: diagWindowName(diagData.paneId) || diagData.project }))}</p>` : ''}
    ${group('diag.group.free', false)}${group('diag.group.call', true)}<div class="diag-foot"><span class="advice-meta">${esc(diagSumText())}</span>${foot}</div></section>`;
}

/* ---------- Actions ---------- */
function diagTick(id) {
  if (!DIAG_IDS.includes(id) || diagRunning() || diagOff(id)) return; const l = new Set(diagPrefs.checked); l.has(id) ? l.delete(id) : l.add(id);
  diagPrefs = { checked: DIAG_IDS.filter(x => l.has(x)) }; save(); renderObserver();
}
function diagCopy(text) { bridge.copy(text); toast(tx('diag.copied')); }
function diagAct(b) {
  const act = b.dataset.diag, id = b.dataset.check, item = diagData?.items?.[id];
  if (act === 'copy-all') { const all = diagAllText(); return all ? diagCopy(all) : undefined; } if (act === 'insert-all') return diagInsertAll();
  if (act === 'tick') return diagTick(id); if (act === 'start') return diagStart(); if (act === 'cancel') return diagCancel();
  if (act === 'view') { observerView = b.dataset.view === 'diagnosis' ? 'diagnosis' : 'tips'; if (observerView === 'diagnosis') diagRefreshChoices(true); return renderObserver(); }
  if (act === 'more') { diagMore.has(id) ? diagMore.delete(id) : diagMore.add(id); return renderObserver(); }
  if (act === 'note') { const key = `${id}:${b.dataset.note}`; diagOpen.has(key) ? diagOpen.delete(key) : diagOpen.add(key); return renderObserver(); }
  if (act === 'from') { if (b.getAttribute('aria-disabled') === 'true') return; diagFrom = b.dataset.from === 'text' ? 'text' : 'last'; return renderObserver(); }
  const n = +b.dataset.note; if (!item?.result) return;
  if (act === 'copy') { const c = item.result.notes[n]?.copy; if (c) diagCopy(c); } else if (act === 'copy-split') { const c = item.result.split?.prompts[n]?.text; if (c) diagCopy(c); }
}
$('#observer').addEventListener('click', e => { const b = e.target.closest('[data-diag]'); if (b && !b.disabled) diagAct(b); });
$('#observer').addEventListener('change', e => {
  if (e.target.matches('[data-diag-skill]')) { diagSkill = e.target.value; renderObserver(); }
  if (e.target.matches('[data-diag-target]') && !diagRunning()) { const v = e.target.value; diagTarget = v && panes[v] ? v : null; diagChoices = null; diagChoicesFor = null; diagRefreshChoices(true); renderObserver(); }
});
$('#observer').addEventListener('input', e => { if (e.target.matches('[data-diag-text]')) { diagText = e.target.value; diagCaret = [e.target.selectionStart, e.target.selectionEnd]; const b = $('#observer [data-diag="start"]'); if (b) b.disabled = !diagPlan().length; const s = $('#observer .diag-foot .advice-meta'); if (s) s.textContent = diagSumText(); } });
bridge.onDiagnosis(s => { diagData = s; if (s.runId !== diagRunSeen) { diagRunSeen = s.runId; diagOpen.clear(); diagMore.clear(); } if (observerOpen && observerIs('diagnosis')) renderObserver(); });
/* After rendering anew: the text field gets its place in the text back */
function diagAfterRender(key) { if (key === 'text' && diagCaret) { const t = $('#observer [data-diag-text]'); if (t) try { t.setSelectionRange(...diagCaret); } catch {} } }
async function diagStartup() { try { diagData = await bridge.diagnosisState(); } catch {} }
document.addEventListener('selectionchange', () => { const t = document.activeElement; if (t?.matches?.('[data-diag-text]')) diagCaret = [t.selectionStart, t.selectionEnd]; });
/* The switch between the tips and the diagnosis, above the list */
const diagTabs = () => `<div class="observer-tabs"><div class="seg" role="group" aria-label="${esc(tx('diag.tabs.aria'))}">${['tips', 'diagnosis'].map(v => `<button data-diag="view" data-view="${v}" data-fk="view:${v}" aria-pressed="${observerView === v}">${esc(tx('diag.tab.' + v))}</button>`).join('')}</div></div>`;
diagStartup();

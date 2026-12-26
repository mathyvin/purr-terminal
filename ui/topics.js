'use strict';
/* The topic of a window. Claude Code sets the window title; the main process checks and cleans it (topic.js) and sends the finished text back.
   Shown: the user's own name for the window first, otherwise the automatic topic, and that only while Claude runs in the window.
   Everything shown here is put in as text. The automatic topic is never saved, the own name is (state.json, field "label" of the window). */

/* Does Claude run in this window? The status line reports a model or context, or a hook has moved the state. */
const claudeActive = f => !!(f.model || f.context) || !quiet(f.state);
const topicOf = f => f.label || (claudeActive(f) && f.topic) || '';
/* What to show next to the project name when there is no topic: the subfolder the window is in */
function subfolderOf(f) {
  const a = String(f.project).replace(/[\\/]+$/, ''), b = String(f.folder).replace(/[\\/]+$/, '');
  if (!b || normPath(a) === normPath(b) || !normPath(b).startsWith(normPath(a) + (platform === 'win32' ? '\\' : '/'))) return '';
  return b.slice(a.length + 1).replace(/\\/g, '/');
}

/* ---------- Window title -> main process ---------- */
const titleSent = {};
const titleKey = t => String(t).replace(/^[\s\u2800-\u28ff\u2700-\u27bf\u25a0-\u25ff\u2190-\u21ff\u2300-\u23ff\u2022\u00b7*]+/u, '').slice(0, 400); /* the same characters as LEADING in topic.js */ /* the spinner in front changes all the time, the text after it does not */
function onTitle(id, title) {
  const k = titleKey(title); if (titleSent[id] === k) return; titleSent[id] = k;
  bridge.title(id, String(title).slice(0, 400)).catch?.(() => {});
}
/* The main process reports the topic of a window: text or an empty string (nothing, or the session is over) */
bridge.onTopic((id, text) => {
  const f = panes[id]; if (!f) return; const t = typeof text === 'string' ? [...text].slice(0, 80).join('') : ''; if (f.topic === t) return;
  f.topic = t; updatePane(id); renderSidebar(); if (observerOpen) renderObserver();
});

/* ---------- Own name ---------- */
let renamePane = null;
function openRename(id = active) {
  const f = panes[id], d = $('#renameDialog'); if (!f || d.open || $('dialog[open]')) return; $$('.menu:popover-open, .picker:popover-open').forEach(x => x.hidePopover());
  renamePane = id;
  d.innerHTML = `<h2>${esc(tx('rename.title'))}</h2><p class="hint-text">${esc(f.name)}</p>
    <input id="renameInput" maxlength="60" autocomplete="off" spellcheck="false" aria-label="${esc(tx('rename.title'))}" placeholder="${esc(tx('rename.placeholder'))}" value="${esc(f.label || '')}">
    <p class="hint-text">${esc(tx('rename.hint'))}</p>
    <div class="actions"><button class="btn" data-rename="cancel">${esc(tx('rename.cancel'))}</button><button class="btn main" data-rename="save">${esc(tx('rename.save'))}</button></div>`;
  d.showModal(); const i = $('#renameInput'); i.focus(); i.select();
}
async function saveRename() {
  const id = renamePane, f = panes[id], i = $('#renameInput'); $('#renameDialog').close(); if (!f || !i) return;
  let t = null; try { t = await bridge.cleanLabel(i.value); } catch {}
  if (!panes[id] || typeof t !== 'string') return; /* no answer: the name stays as it was */ setLabel(id, t);
}
function setLabel(id, t) { panes[id].label = t; updatePane(id); renderSidebar(); if (observerOpen) renderObserver(); save(); }
$('#renameDialog').addEventListener('click', e => { const b = e.target.closest('[data-rename]')?.dataset.rename; if (b === 'save') saveRename(); else if (b === 'cancel' || e.target === $('#renameDialog')) $('#renameDialog').close(); });
/* Enter belongs to the dialog only, it must never reach a terminal */
$('#renameDialog').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('#renameInput')) { e.preventDefault(); e.stopPropagation(); saveRename(); } });
$('#renameDialog').addEventListener('close', () => setTimeout(() => { if (!$('dialog[open]')) focusTerminal(active); }, 60));

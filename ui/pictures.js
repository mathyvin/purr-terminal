'use strict';
/* Project pictures. One picture per project (Git root, otherwise the folder), the same in every window of the project, in the header, sidebar, palette and observer.
   chosen: what the user picked. auto: what the main process picked once (words in the name or instruction file, otherwise a checksum) and keeps for the project.
   Both are saved in state.json under "icons". */
const pickableIcons = () => Object.keys(PIXEL_ICONS).filter(k => k !== 'logo');
let projectIcons = { chosen: {}, auto: {} };
const MAX_AUTO = 300;
/* Same key for "C:/x/y" and "C:\\X\\y\\" (the shell reports the second form) */
const projectKey = p => normPath(p).replace(/[\\/]+/g, platform === 'win32' ? '\\' : '/');
/* Only known pictures from the saved file, no more than a sane number of entries */
function checkIcons(o) {
  const ok = m => Object.fromEntries(Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {}).filter(([k, v]) => typeof k === 'string' && k.length < 1000 && pickableIcons().includes(v)).slice(-MAX_AUTO));
  return { chosen: ok(o?.chosen), auto: ok(o?.auto) };
}
const iconOfProject = project => { const k = projectKey(project); return projectIcons.chosen[k] || projectIcons.auto[k] || null; };
const redrawIcons = () => { for (const id of order) if (panes[id]) panes[id].icon = iconOfProject(panes[id].project); drawIcons(); };
/* The pictures of the other open projects, so that the automatic choice can avoid them */
const otherIcons = project => [...new Set(order.filter(id => projectKey(panes[id].project) !== projectKey(project)).map(id => iconOfProject(panes[id].project)).filter(Boolean))];

/* One request after the other: a second project opened at the same moment sees what the first one got */
let iconQueue = Promise.resolve();
function ensureIcon(project) {
  if (!project || iconOfProject(project)) return;
  const k = projectKey(project);
  iconQueue = iconQueue.then(async () => {
    if (iconOfProject(project)) return;
    let r = null; try { r = await bridge.pickIcon(project, otherIcons(project)); } catch {}
    if (!pickableIcons().includes(r) || iconOfProject(project)) return;
    projectIcons.auto[k] = r; for (const old of Object.keys(projectIcons.auto).slice(0, -MAX_AUTO)) delete projectIcons.auto[old];
    redrawIcons(); renderSidebar(); if (observerOpen) renderObserver(); save();
  }).catch(() => {});
}
/* The user's choice for a project, or null for "Automatisch". All windows of the project change at once. */
function chooseIcon(project, name) {
  const k = projectKey(project);
  if (name === null) delete projectIcons.chosen[k]; else if (pickableIcons().includes(name)) projectIcons.chosen[k] = name; else return;
  if (!iconOfProject(project)) ensureIcon(project);
  redrawIcons(); renderAll();
}

/* ---------- Picker ---------- */
let pickerPane = null, lastDragEnd = 0;
const pickerEl = () => $('#iconPicker');
function renderIconPicker() {
  const f = panes[pickerPane], m = pickerEl(); if (!f) return;
  const chosen = projectIcons.chosen[projectKey(f.project)] || null, tone = settings.pixelIcons === 'off' ? 'mono' : settings.pixelIcons;
  m.innerHTML = `<h3>${esc(tx('icon.pick.title'))}<span>${esc(f.name)}</span></h3>
    <div class="avatars icon-grid" role="radiogroup" aria-label="${esc(tx('icon.pick.title'))}">${pickableIcons().map(n => `<button role="radio" data-pick-icon="${n}" aria-checked="${n === f.icon}" aria-label="${esc(tx('icon.name.' + n))}" data-tip="${esc(tx('icon.name.' + n))}"><canvas class="pixel" width="12" height="12" data-picture="${n}" aria-hidden="true"></canvas></button>`).join('')}</div>
    <hr><button class="item" data-pick-icon="auto" role="radio" aria-checked="${!chosen}"><span>${esc(tx('icon.auto'))}</span>${!chosen ? ic('check') : ''}</button>`;
  m.querySelectorAll('canvas[data-picture]').forEach(c => drawIcon(c, c.dataset.picture, 'working', tone));
}
function openIconPicker(id, anchor) {
  const m = pickerEl(); if (!panes[id] || !m || $('dialog[open]')) return; $$('.menu:popover-open').forEach(x => x.hidePopover());
  pickerPane = id; renderIconPicker(); if (m.matches(':popover-open')) m.hidePopover(); m.showPopover();
  const a = anchor?.getBoundingClientRect?.() || $('#stage').getBoundingClientRect(), q = m.getBoundingClientRect();
  m.style.left = clamp(a.left, 6, innerWidth - q.width - 6) + 'px'; m.style.top = clamp(a.bottom + 4, 6, innerHeight - q.height - 6) + 'px';
  const focusIn = () => { if (m.matches(':popover-open') && !m.contains(document.activeElement)) (m.querySelector('[aria-checked="true"]') || m.querySelector('button'))?.focus(); };
  setTimeout(focusIn, 80); setTimeout(focusIn, 350); /* later than the closing palette, which gives the focus back to the terminal */
}
pickerEl().addEventListener('click', e => {
  const b = e.target.closest('[data-pick-icon]'); const f = panes[pickerPane]; if (!b || !f) return;
  const v = b.dataset.pickIcon, project = f.project; pickerEl().hidePopover(); chooseIcon(project, v === 'auto' ? null : v);
});
pickerEl().addEventListener('keydown', e => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault();
  const l = [...pickerEl().querySelectorAll('button')]; l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus();
});
pickerEl().addEventListener('toggle', e => { if (e.newState === 'closed' && !$('dialog[open]')) focusTerminal(active); });

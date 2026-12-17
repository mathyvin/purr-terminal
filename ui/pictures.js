'use strict';
/* Project pictures. One picture per project (Git root, otherwise the folder), the same in every window of the project, in the header, sidebar, palette and observer.
   chosen: what the user picked. auto: what the main process picked once (words in the name or instruction file, otherwise a checksum) and keeps for the project.
   Both are saved in state.json under "icons". */
const pickableIcons = () => Object.keys(PIXEL_ICONS).filter(k => k !== 'logo');
let projectIcons = { chosen: {}, auto: {}, custom: [] };
const MAX_AUTO = 300;
/* Same key for "C:/x/y" and "C:\\X\\y\\" (the shell reports the second form) */
const projectKey = p => normPath(p).replace(/[\\/]+/g, platform === 'win32' ? '\\' : '/');
/* Own pictures: the main process has checked them strictly (12 x 12, colors, name). Here once more the bare minimum, because they are drawn from numbers only. */
const MAX_OWN = 24, OWN_MIN = 56, OWN_ID = /^my-[a-z0-9]{6,12}$/;
const ownOk = o => !!o && typeof o.id === 'string' && OWN_ID.test(o.id) && typeof o.name === 'string' && o.name.length <= 30 && Array.isArray(o.rows) && o.rows.length === 12 && !!o.colors && typeof o.colors === 'object' && !Array.isArray(o.colors)
  && Object.entries(o.colors).every(([k, v]) => /^[A-Za-z0-9]$/.test(k) && /^#[0-9a-f]{6}$/.test(v)) && o.rows.every(r => typeof r === 'string' && r.length === 12 && [...r].every(ch => ch === '.' || Object.hasOwn(o.colors, ch)));
/* Gray from the brightness of the color; colors that are too dark are lifted so that nothing disappears on the dark ground */
function ownFill(colors) {
  return Object.fromEntries(Object.entries(colors).map(([k, hex]) => {
    let c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), l = .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    if (l < OWN_MIN) { const t = (OWN_MIN - l) / (255 - l); c = c.map(v => v + (255 - v) * t); l = OWN_MIN; }
    return [k, [Math.round(l), '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')]];
  }));
}
function syncOwn() { for (const k of Object.keys(CUSTOM_ICONS)) delete CUSTOM_ICONS[k]; for (const o of projectIcons.custom) CUSTOM_ICONS[o.id] = { p: o.rows, f: ownFill(o.colors) }; }
const isPickable = v => pickableIcons().includes(v) || !!CUSTOM_ICONS[v];
/* Only known pictures from the saved file, no more than a sane number of entries */
function checkIcons(o) {
  const seen = new Set(), custom = (Array.isArray(o?.custom) ? o.custom : []).filter(x => ownOk(x) && !seen.has(x.id) && seen.add(x.id)).slice(-MAX_OWN).map(x => ({ id: x.id, name: x.name, rows: [...x.rows], colors: { ...x.colors } }));
  const ok = (m, own) => Object.fromEntries(Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {}).filter(([k, v]) => typeof k === 'string' && k.length < 1000 && (pickableIcons().includes(v) || (own && seen.has(v)))).slice(-MAX_AUTO));
  return { chosen: ok(o?.chosen, true), auto: ok(o?.auto, false), custom };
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
  if (name === null) delete projectIcons.chosen[k]; else if (isPickable(name)) projectIcons.chosen[k] = name; else return;
  if (!iconOfProject(project)) ensureIcon(project);
  redrawIcons(); renderAll();
}

/* ---------- Picker ---------- */
let pickerPane = null, lastDragEnd = 0;
const pickerEl = () => $('#iconPicker');
/* Own pictures drawn on request. status: idle | running | done | failed. req counts the requests: an answer of an older one is thrown away. */
let pic = { open: false, text: '', status: 'idle', req: 0, results: [], error: '', project: '' };
const picProvider = () => TIPS_NAMES[tipsPrefs.provider] || '';
const picSent = () => tx(pic.text.trim() ? 'pic.sent.text' : 'pic.sent.project');
function picPanel() {
  if (!pic.open) return '';
  const name = picProvider();
  if (pic.status === 'running') return `<div class="draw"><p class="draw-note" role="status">${esc(tx('pic.running', { name }))}</p><div class="draw-actions"><button class="btn" data-pick-draw="cancel">${esc(tx('pic.cancel'))}</button></div></div>`;
  const msg = pic.status === 'failed' ? `<p class="draw-note" role="alert">${esc(tx(['limit', 'login', 'notfound'].includes(pic.error) ? 'pic.' + pic.error : 'pic.failed', { name }))}</p>` : '';
  const cands = pic.status === 'done' ? `<div class="cands" role="group" aria-label="${esc(tx('pic.cands'))}">${pic.results.map((c, n) => `<button class="cand" data-pick-cand="${n}" aria-label="${esc(tx('pic.cand', { n: n + 1, name: c.name }))}"><canvas class="pixel big" width="12" height="12" data-cand="${n}" aria-hidden="true"></canvas><canvas class="pixel" width="12" height="12" data-cand-real="${n}" aria-hidden="true"></canvas><span>${esc(c.name)}</span></button>`).join('')}</div><p class="draw-note">${esc(tx('pic.cands.hint'))}</p>` : '';
  return `<div class="draw"><input id="drawText" type="text" maxlength="200" autocomplete="off" spellcheck="false" value="${esc(pic.text)}" placeholder="${esc(tx('pic.placeholder'))}" aria-label="${esc(tx('pic.placeholder'))}">
    <p class="draw-note">${esc(tx('pic.empty.note'))}</p><p class="draw-note" id="drawSent">${esc(picSent())}</p>${msg}${cands}
    <div class="draw-actions"><button class="btn" data-pick-draw="go">${esc(tx(pic.status === 'done' || pic.status === 'failed' ? 'pic.again' : 'pic.draw'))}</button><span class="draw-note">${esc(name ? tx('pic.calls', { name }) : tx('pic.calls.none'))}</span></div></div>`;
}
function renderIconPicker(focus) {
  const f = panes[pickerPane], m = pickerEl(); if (!f) return;
  const chosen = projectIcons.chosen[projectKey(f.project)] || null, tone = settings.pixelIcons === 'off' ? 'mono' : settings.pixelIcons;
  const own = projectIcons.custom.length ? `<hr><h3>${esc(tx('pic.own'))}</h3><div class="avatars icon-grid" role="radiogroup" aria-label="${esc(tx('pic.own'))}">${projectIcons.custom.map(o => `<span class="own-cell"><button role="radio" data-pick-icon="${o.id}" aria-checked="${o.id === f.icon}" aria-label="${esc(o.name)}" data-tip="${esc(o.name)}"><canvas class="pixel" width="12" height="12" data-picture="${o.id}" aria-hidden="true"></canvas></button><button class="own-x" data-own-remove="${o.id}" aria-label="${esc(tx('pic.remove', { name: o.name }))}" data-tip="${esc(tx('pic.remove', { name: o.name }))}">${ic('x', 'sm')}</button></span>`).join('')}</div>` : '';
  m.innerHTML = `<h3>${esc(tx('icon.pick.title'))}<span>${esc(f.name)}</span></h3>
    <div class="avatars icon-grid" role="radiogroup" aria-label="${esc(tx('icon.pick.title'))}">${pickableIcons().map(n => `<button role="radio" data-pick-icon="${n}" aria-checked="${n === f.icon}" aria-label="${esc(tx('icon.name.' + n))}" data-tip="${esc(tx('icon.name.' + n))}"><canvas class="pixel" width="12" height="12" data-picture="${n}" aria-hidden="true"></canvas></button>`).join('')}</div>${own}
    <hr><button class="item" data-pick-icon="auto" role="radio" aria-checked="${!chosen}"><span>${esc(tx('icon.auto'))}</span>${!chosen ? ic('check') : ''}</button>
    <button class="item" data-pick-draw="open" aria-expanded="${pic.open}"><span>${esc(tx('pic.entry'))}</span>${ic('chevron-down', 'sm')}</button>${picPanel()}`;
  m.querySelectorAll('canvas[data-picture]').forEach(c => drawIcon(c, c.dataset.picture, 'working', tone));
  m.querySelectorAll('canvas[data-cand], canvas[data-cand-real]').forEach(c => { const r = pic.results[+(c.dataset.cand ?? c.dataset.candReal)]; if (r) drawPixels(c, r.rows, ownFill(r.colors), tone); });
  fitPicker(); if (focus) m.querySelector(focus)?.focus();
}
/* The picker grows when it opens: keep it inside the window */
function fitPicker() {
  const m = pickerEl(); if (!m.matches(':popover-open')) return; const q = m.getBoundingClientRect();
  m.style.left = clamp(q.left, 6, Math.max(6, innerWidth - q.width - 6)) + 'px'; m.style.top = clamp(q.top, 6, Math.max(6, innerHeight - q.height - 6)) + 'px';
}
addEventListener('resize', fitPicker);
function openIconPicker(id, anchor, keep = false) {
  const m = pickerEl(); if (!panes[id] || !m || $('dialog[open]')) return; $$('.menu:popover-open').forEach(x => x.hidePopover());
  if (!keep) { picCancel(); pic = { open: false, text: '', status: 'idle', req: pic.req + 1, results: [], error: '', project: '' }; }
  pickerPane = id; renderIconPicker(); if (m.matches(':popover-open')) m.hidePopover(); m.showPopover();
  const a = anchor?.getBoundingClientRect?.() || $('#stage').getBoundingClientRect(), q = m.getBoundingClientRect();
  m.style.left = clamp(a.left, 6, innerWidth - q.width - 6) + 'px'; m.style.top = clamp(a.bottom + 4, 6, innerHeight - q.height - 6) + 'px';
  const focusIn = () => { if (m.matches(':popover-open') && !m.contains(document.activeElement)) (m.querySelector(keep ? '#drawText' : '[aria-checked="true"]') || m.querySelector('button'))?.focus(); };
  setTimeout(focusIn, 80); setTimeout(focusIn, 350); /* later than the closing palette, which gives the focus back to the terminal */
}
/* Ends a running request: the answer that may still come is thrown away */
function picCancel() { if (pic.status !== 'running') return; pic = { ...pic, status: 'idle', req: pic.req + 1 }; bridge.picturesCancel(); }
async function picDraw() {
  if (pic.status === 'running') return; const f = panes[pickerPane]; if (!f) return;
  if (!tipsPrefs.provider) { /* the same question as for the diagnosis, the tips stay as they are */
    const id = pickerPane, text = pic.text, anchor = document.querySelector(`.pane[data-id="${id}"] .head-icon`); pickerEl().hidePopover();
    return openTipsDialog('pictures', () => { if (!panes[id] || !tipsPrefs.provider) return; pic = { ...pic, open: true, text }; openIconPicker(id, anchor, true); picDraw(); });
  }
  const req = pic.req + 1, id = pickerPane, project = f.project, provider = tipsPrefs.provider; pic = { ...pic, req, status: 'running', results: [], error: '', project }; renderIconPicker('[data-pick-draw="cancel"]');
  let r; try { r = await bridge.picturesDraw(id, pic.text.trim()); } catch { r = { status: 'error' }; }
  if (pic.req !== req || !pickerEl().matches(':popover-open') || pickerPane !== id || !panes[id] || projectKey(panes[id].project) !== projectKey(project) || tipsPrefs.provider !== provider || r?.provider !== provider) return; /* window, picker or provider changed meanwhile */
  if (r.status === 'cancelled') return;
  if (r.status === 'noprovider') { pic = { ...pic, status: 'idle' }; return renderIconPicker(); }
  pic = r.status === 'ok' ? { ...pic, status: 'done', results: r.pictures.filter(x => ownOk({ id: 'my-abcdef12', ...x })) } : { ...pic, status: 'failed', error: String(r.status) };
  if (pic.status === 'done' && !pic.results.length) pic = { ...pic, status: 'failed', error: 'bad' };
  renderIconPicker(pic.status === 'done' ? '[data-pick-cand]' : '#drawText');
}
/* A proposal becomes an own picture (the same one is not saved twice) and the picture of the project, in every window of it */
function adoptPicture(n) {
  const c = pic.results[n], f = panes[pickerPane]; if (!c || !f || projectKey(f.project) !== projectKey(pic.project)) return;
  let own = projectIcons.custom.find(o => o.rows.join() === c.rows.join() && JSON.stringify(o.colors) === JSON.stringify(c.colors));
  if (!own) {
    own = { id: 'my-' + [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join(''), name: c.name, rows: [...c.rows], colors: { ...c.colors } }; projectIcons.custom.push(own);
    while (projectIcons.custom.length > MAX_OWN) { const used = new Set(Object.values(projectIcons.chosen)), at = Math.max(0, projectIcons.custom.slice(0, -1).findIndex(o => !used.has(o.id))); dropOwn(projectIcons.custom[at].id); }
    syncOwn();
  }
  const project = f.project; pic = { ...pic, open: false, status: 'idle', results: [], req: pic.req + 1 }; pickerEl().hidePopover(); chooseIcon(project, own.id); save();
}
/* Removes an own picture; every project that used it goes back to "Automatisch" */
function dropOwn(id) {
  projectIcons.custom = projectIcons.custom.filter(o => o.id !== id); delete CUSTOM_ICONS[id];
  for (const [k, v] of Object.entries(projectIcons.chosen)) if (v === id) delete projectIcons.chosen[k];
}
function removeOwn(id) {
  dropOwn(id); for (const pid of order) if (panes[pid]) ensureIcon(panes[pid].project);
  redrawIcons(); renderAll(); save(); if (pickerEl().matches(':popover-open')) renderIconPicker('[data-pick-draw="open"]');
}
pickerEl().addEventListener('click', e => {
  const f = panes[pickerPane]; if (!f) return;
  const x = e.target.closest('[data-own-remove]'); if (x) return removeOwn(x.dataset.ownRemove);
  const d = e.target.closest('[data-pick-draw]');
  if (d) { const v = d.dataset.pickDraw; if (v === 'open') { pic = { ...pic, open: !pic.open }; return renderIconPicker(pic.open ? '#drawText' : '[data-pick-draw="open"]'); } if (v === 'go') return picDraw(); if (v === 'cancel') { picCancel(); return renderIconPicker('[data-pick-draw="go"]'); } return; }
  const c = e.target.closest('[data-pick-cand]'); if (c) return adoptPicture(+c.dataset.pickCand);
  const b = e.target.closest('[data-pick-icon]'); if (!b) return;
  const v = b.dataset.pickIcon, project = f.project; pickerEl().hidePopover(); chooseIcon(project, v === 'auto' ? null : v);
});
pickerEl().addEventListener('input', e => { if (e.target.id === 'drawText') { pic.text = e.target.value.slice(0, 200); const s = $('#drawSent'); if (s) s.textContent = picSent(); } });
pickerEl().addEventListener('keydown', e => {
  if (e.target.id === 'drawText') { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); picDraw(); } return; } /* Enter here only starts the drawing, it never reaches a terminal; arrows move the cursor in the text */
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault();
  const l = [...pickerEl().querySelectorAll('button')]; l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus();
});
pickerEl().addEventListener('toggle', e => { if (e.newState === 'closed') { picCancel(); if (!$('dialog[open]')) focusTerminal(active); } });

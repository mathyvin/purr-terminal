'use strict';
/* Assembly and start. */
function renderActive() { for (const id in el) el[id].classList.toggle('active', id === active); $$('.session').forEach(x => { x.classList.toggle('selected', x.dataset.id === active); x.toggleAttribute('aria-current', x.dataset.id === active); }); }
function renderAll() {
  document.body.classList.toggle('focus-mode', focusMode); renderObserverPane(); renderSidebar(); Object.keys(el).forEach(updatePane); renderTopbar(); renderEmpty(); arrange(); save();
}
/* One pixel of an icon always covers whole device pixels, otherwise they come out unevenly wide */
const pixelSize = size => { const d = devicePixelRatio || 1; return Math.max(1, Math.round(size * settings.ui * d / 12)) * 12 / d; };
/* The language: texts, document, the labels of the fixed dialogs, the main process. After a switch, what cannot be redrawn without loss is closed:
   open dialogs and short-lived notes (a switch is made in the settings menu, so normally none is open). Everything else is drawn again by renderAll(). */
let appliedLanguage = '';
function applyLanguage() {
  const lang = setTextLanguage(settings.lang); settings.lang = lang; if (appliedLanguage === lang) return;
  const first = !appliedLanguage; appliedLanguage = lang; document.documentElement.lang = lang;
  $$('[data-aria]').forEach(e => e.setAttribute('aria-label', tx(e.dataset.aria))); bridge.setLanguage(lang);
  if (first) return;
  for (const p of ['#tip', '#toast', '#iconPicker']) if ($(p).matches(':popover-open')) $(p).hidePopover();
  for (const d of $$('dialog[open]')) { if (d.id === 'setupDialog') continue; if (d.id === 'ask') answerDialog(false); else d.close(); }
  if (setupIsOpen()) setupRender(); /* the setup stays open and is drawn again in the new language */
}
function applySettings() {
  applyLanguage(); bridge.controlConfigure(settings.agentControl === true); const r = document.documentElement.style; r.setProperty('--s', settings.ui); r.setProperty('--fs-terminal', settings.fontSize + 'px');
  r.setProperty('--px-large', pixelSize(24) + 'px'); r.setProperty('--px-small', pixelSize(12) + 'px'); applyWidths(); measureFont();
  document.body.classList.toggle('icons-off', settings.pixelIcons === 'off'); document.body.classList.toggle('calm', settings.dimIdle); document.body.classList.toggle('mac', platform === 'darwin');
  bridge.titleBarHeight(40 * settings.ui); applyOptions(); renderAll(); refreshCodex(); if (typeof rulesSync === 'function') rulesSync(); syncAppIcon();
}
/* The time spent in a state keeps counting */
setInterval(() => { for (const id of order) { const f = panes[id]; if (quiet(f.state)) continue; const e = el[id]?.querySelector('.duration'); if (e) e.textContent = ' · ' + durationOf(f); } if (observerOpen) renderObserver(); renderSidebar(); }, 15000);
new ResizeObserver(() => arrange(true)).observe($('#stage')); addEventListener('resize', () => { renderSidebar(); fitAll(); });
document.fonts.ready.then(() => { measureFont(); applyOptions(); });

/* Closing the app window: if something is still running in terminals, the app asks */
bridge.onCloseRequest(async () => {
  bridge.closeAlive(); saveNow(); if ($('#ask').open) return; /* save right away: the check below takes time, and every change should already be on disk */
  const l = await Promise.all(order.map(id => panes[id]?.alive === false ? false : bridge.isRunning(id))), n = l.filter(x => x !== false).length; let ok = true;
  if (n) ok = await ask({ title: tx('quit.title'), text: plural(n, 'quit'), yes: tx('quit.yes'), no: tx('common.cancel') });
  if (ok) await saveNow(); bridge.closeAnswer(ok);
});

async function startOrOffer(id) {
  const f = panes[id]; if (f.kind !== 'terminal') { let o = null; try { o = await bridge.resumeOffer(id, f.kind); } catch { o = { at: 0 }; } /* no answer is not "nothing to continue": wait for a click */
    if (o && typeof o.at === 'number' && Number.isFinite(o.at) && panes[id]) { if (['claude', 'codex', 'opencode'].includes(o.kind) && o.kind !== f.kind) { f.kind = o.kind; f.state = firstState(o.kind); save(); } f.offer = { at: o.at, gone: o.gone === true, script: o.script === true }; updatePane(id); renderSidebar(); renderTopbar(); return false; } }
  return startTerm(id);
}
async function start() {
  limits = (await bridge.limits()) || {}; platform = await bridge.platform(); document.body.classList.toggle('mac', platform === 'darwin');
  const z = await bridge.loadState();
  if (z && z.v === 1) {
    settings = { ...DEFAULTS, ...z.settings }; recent = Array.isArray(z.recent) ? z.recent.filter(x => typeof x === 'string').slice(0, 8) : []; profiles = Array.isArray(z.profiles) ? z.profiles : []; projectIcons = checkIcons(z.icons); syncOwn(); if (settings.avatar === 'russ') settings.avatar = 'sumi'; /* the cat's earlier name */
    counter = Number.isInteger(z.counter) ? z.counter : 0;
    setupDone = setupFromState(z.setup); /* anything else (missing, damaged) means: show it */
    if (z.tips && typeof z.tips === 'object' && ['claude', 'codex'].includes(z.tips.provider)) tipsPrefs = { on: z.tips.on === true, provider: z.tips.provider };
    if (z.diagnosis && Array.isArray(z.diagnosis.checked)) diagPrefs = { checked: DIAG_IDS.filter(id => z.diagnosis.checked.includes(id)) };
    const ok = [...new Set(Array.isArray(z.order) ? z.order : [])].filter(id => typeof id === 'string' && /^w\d+$/.test(id) && z.panes?.[id] && typeof z.panes[id].folder === 'string' && ['claude', 'codex', 'opencode', 'terminal'].includes(z.panes[id].kind));
    ok.forEach(id => { const { folder, kind } = z.panes[id], project = typeof z.panes[id].project === 'string' ? z.panes[id].project : folder; panes[id] = { id, folder, project, kind, name: projectName(project), icon: iconOfProject(project), label: typeof z.panes[id].label === 'string' ? z.panes[id].label.slice(0, 60) : '', hiddenSince: z.panes[id].hiddenSince > 0 && Number.isFinite(z.panes[id].hiddenSince) ? z.panes[id].hiddenSince : 0, topic: '', state: firstState(kind), since: Date.now(), agents: 0, branch: '', model: '', context: null, changes: null, alive: true }; });
    counter = Math.max(counter, ...ok.map(id => +id.slice(1))); /* never hand out a number that a pane already has */
    order = ok; tree = z.tree && isValidTree(z.tree, ok) && ids(z.tree).length === ok.length ? z.tree : ok.length ? buildLayout('grid', ok, ok[0], 1200, 800) : null; layout = z.layout || null;
    active = ok.includes(z.active) && !isHidden(z.active) ? z.active : visibleIds()[0] || null;
  }
  order.forEach(buildPane); order.forEach(id => ensureIcon(panes[id].project)); applySettings(); loading = false; arrange(true); tipsStart(); refreshClosed(); if (!setupDone) openSetup();
  await nextFrame(); arrange(true);
  /* Each start is guarded on its own: a closed or faulty pane does not hold up the others */
  /* A Claude or Codex window with a remembered session does not start by itself: it waits for a click (resume.js, the main process keeps the id) */
  for (const id of [...order]) { if (!panes[id]) continue; try { if (await startOrOffer(id) && panes[id]) loadBranch(id); } catch (e) { console.error('Start of ' + id + ' failed', e); } }
  if (active && panes[active] && !$('dialog[open]')) focusTerminal(active); save();
}
start();

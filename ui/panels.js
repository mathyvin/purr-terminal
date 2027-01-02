'use strict';
/* Top bar, sidebar and observer. The observer only shows what follows from the states and never writes into a terminal. */

/* ---------- Observer cat ---------- */
const avatarClock = { state: '', since: 0, elapsed: 0, last: performance.now() };
let avatarHover = false;
const avatarCanvas = (size, which = '') => `<canvas width="24" height="24" data-avatar="${which}" data-size="${size}" aria-hidden="true"></canvas>`;
const avatarName = () => AVATARS.list.find(a => a.id === settings.avatar)?.name || tx('obs.title');
function avatarState() {
  const j = Date.now(), l = order.map(id => panes[id].state);
  if (!order.length) return 'asleep'; if (l.includes('waiting')) return 'decision'; if (successUntil > j) return 'success'; if (avatarHover) return 'hover';
  if (l.includes('error')) return 'error'; if (tipsUnread().length) return 'suggestion'; return l.includes('working') ? 'watching' : 'idle';
}
function drawAvatars() {
  const z = avatarState(), still = reducedMotion || !settings.avatarMoves; if (z !== avatarClock.state) { avatarClock.state = z; avatarClock.since = avatarClock.elapsed; }
  $$('canvas[data-avatar]').forEach(c => {
    if (!c.offsetParent) return; /* do not even draw invisible ones */
    const sig = z + settings.avatar + settings.avatarColored + settings.ui + c.dataset.avatar; if ((still || c.dataset.avatar) && c._sig === sig) return; c._sig = sig; /* still figures and previews only when something changed */
    const p = AVATARS.bestFit(+c.dataset.size * settings.ui), w = p.px + 'px'; if (c.style.width !== w) c.style.width = c.style.height = w;
    c.dataset.avatar ? AVATARS.draw(c, c.dataset.avatar, 'idle', 1000, p.n, settings.avatarColored) : AVATARS.draw(c, settings.avatar, z, still ? 1000 : avatarClock.elapsed - avatarClock.since, p.n, settings.avatarColored);
  });
}
setInterval(() => { const j = performance.now(); avatarClock.elapsed += Math.min(200, j - avatarClock.last); avatarClock.last = j; if (!document.hidden) drawAvatars(); }, 80);
addEventListener('pointerover', e => { avatarHover = !!e.target.closest?.('[data-cmd="observer"], .avatar-row'); });

/* ---------- Top bar ---------- */
function renderTopbar() { if (holdRender(renderTopbar)) return;
  const away = hiddenIds().length, r = waitingPanes().length, important = order.filter(id => ['waiting', 'error', 'done'].includes(panes[id].state)).length, countBadge = n => n ? `<span class="num">${n}</span>` : '';
  const unreadTips = tipsUnread().length, k = (b, image, text, on, n = 0, extra = '', note = '') => `<button class="icon-btn${n || extra ? ' with-count' : ''}" data-cmd="${b}" data-tip="${text}" aria-label="${text}${n ? tx('bar.open', { n }) : ''}${note}" ${on !== undefined ? `aria-pressed="${on}"` : ''}>${image}${countBadge(n)}${extra}</button>`;
  $('#topbar').innerHTML = `${k('sidebar', ic('panel-left'), tx('bar.sidebar'), settings.sidebar !== 'off' && !focusMode)}<canvas class="pixel logo" width="12" height="12" data-icon="logo" aria-hidden="true"></canvas>
    <span class="count num">${plural(order.length, 'count.terminals')}</span>${away ? `<button class="btn quiet" data-cmd="hiddenMenu" data-tip="${esc(tx('hidden.menu'))}" aria-label="${esc(tx('hidden.menu'))}: ${away}">${ic('eye-off', 'sm')}<span class="num">${away}</span><span class="away-word">${esc(tx('pane.hidden'))}</span></button>` : ''}${setupResume !== null ? `<button class="btn quiet" data-cmd="setup">${ic('settings-2', 'sm')}${esc(tx('setup.continue'))}</button>` : ''}${offerIds().filter(id => !panes[id].offer.gone).length > 1 ? `<button class="btn quiet" data-cmd="resumeAll">${ic('history', 'sm')}${esc(tx('resume.all'))}</button>` : ''}${r ? `<button class="call" data-cmd="nextCall" data-tip="${esc(tx('call.next'))}" aria-label="${esc(plural(r, 'call'))}">${glyph('waiting')}<span class="call-n num">${r}</span><span class="call-word">${plural(r, 'call')}</span></button>` : ''}<span class="spacer"></span>
    ${k('observer', avatarCanvas(24), tx('bar.observer'), observerOpen && !focusMode, important, tipsBadge(), unreadTips ? `, ${tx(unreadTips === 1 ? 'tips.count.one' : 'tips.count.many', { n: unreadTips })}` : '')}${k('new', ic('plus'), tx('bar.new'))}${k('layout', ic('layout-grid'), tx('bar.layout'))}${k('settings', ic('settings-2'), tx('bar.settings'))}`;
  $('#topbar [data-cmd="layout"]').popoverTargetElement = $('#layoutMenu'); $('#topbar [data-cmd="settings"]').popoverTargetElement = $('#settingsMenu'); if (away) $('#topbar [data-cmd="hiddenMenu"]').popoverTargetElement = $('#hiddenMenu');
  drawIcons('logo'); drawAvatars(); document.title = r ? `(${r}) Purr` : 'Purr';
}
$('#topbar').addEventListener('click', e => { const b = e.target.closest('[data-cmd]')?.dataset.cmd; if (b && !['layout', 'settings', 'hiddenMenu'].includes(b)) COMMANDS[b].run(); });

/* ---------- Sidebar ---------- */
/* The list of windows and the usage limits are in sidebar.js */
function dragEdge(where, fn) {
  where.addEventListener('pointerdown', e => { const z = e.target.closest('.resizer'); if (!z) return; e.preventDefault(); document.body.style.cursor = 'col-resize'; z.classList.add('active'); const onMove = m => { fn(m.clientX); applyWidths(); arrange(true); }; const onUp = () => { removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp); document.body.style.cursor = ''; z.classList.remove('active'); updateSettings({}); }; addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp); });
}
let sidebarBefore = 'full'; /* what applies when the sidebar is shown again: wide or narrow */
dragEdge($('#sidebar'), x => { const b = x / settings.ui; settings.sidebar = b < 24 ? 'off' : b < 140 ? 'icons' : 'full'; if (b >= 140) settings.sidebarWidth = clamp(b, 196, 420); $('#sidebar').dataset.mode = settings.sidebar; });
dragEdge($('#observer'), x => { settings.observerWidth = clamp((innerWidth - x) / settings.ui, 260, Math.min(640, innerWidth * .5 / settings.ui)); });
function applyWidths() { const r = document.documentElement.style; r.setProperty('--sidebar-wide', settings.sidebarWidth * settings.ui + 'px'); r.setProperty('--observer-wide', settings.observerWidth * settings.ui + 'px'); }

/* ---------- Observer panel ---------- */
function observerSays() {
  const r = waitingPanes().length, errorCount = order.filter(id => panes[id].state === 'error').length, doneCount = order.filter(id => panes[id].state === 'done').length;
  if (!order.length) return tx('obs.none');
  if (r) return plural(r, 'obs.call');
  if (errorCount) return plural(errorCount, 'obs.error');
  const limitCount = order.filter(id => panes[id].state === 'limit').length; if (limitCount) return plural(limitCount, 'obs.limit');
  if (tipsUnread().length) return tipsSentence();
  if (doneCount) return plural(doneCount, 'obs.done');
  return order.some(id => panes[id].state === 'working') ? tx('obs.running') : tx('obs.calm');
}
function renderObserver() { if (holdRender(renderObserver)) return;
  const groupHtml = (title, z) => { const l = order.filter(id => panes[id].state === z); return l.length ? `<section><h3>${title}</h3><ol>${l.map(id => `<li><button class="row" data-goto="${id}">${pixelIcon(id)}<span class="name">${esc(panes[id].name)}${topicOf(panes[id]) ? `<span class="topic">${esc(topicOf(panes[id]))}</span>` : ''}</span>${glyph(z)}<span class="num">${esc(durationOf(panes[id]))}</span></button></li>`).join('')}</ol></section>` : ''; };
  const keep = tipsFocusKey(), r = $('#observer'), scroll = r.querySelector('.tips')?.scrollTop || 0, content = groupHtml(esc(tx('state.waiting')), 'waiting') + groupHtml(esc(tx('state.error')), 'error') + groupHtml(esc(tx('state.limit')), 'limit') + groupHtml(esc(tx('state.done')), 'done');
  r.innerHTML = `<div class="resizer"></div><header><h2>${esc(tx('obs.title'))}</h2><span>${esc(avatarName())}</span>${iconButton('closeObserver', 'x', tx('common.close'), 'small')}</header>
    <div class="avatar-row">${avatarCanvas(48)}<p>${esc(observerSays())}</p></div>${diagTabs()}<div class="tips">${observerView === 'diagnosis' ? diagHtml() : rulesHintsHtml() + tipsSectionHtml() + (content || rulesVisible().length ? content : `<p class="empty">${esc(tx('obs.nothing'))}</p>`)}</div>`;
  const list = r.querySelector('.tips'); if (list) list.scrollTop = scroll; /* the list stays where it was */
  drawIcons(); drawAvatars(); tipsRestoreFocus(keep); diagAfterRender(keep);
}
function renderObserverPane() { const r = $('#observer'); r.hidden = !observerOpen; if (!observerOpen) tipsChosen = null; if (observerOpen) renderObserver(); }
$('#observer').addEventListener('click', e => { const h = e.target.closest('[data-goto]')?.dataset.goto; if (h) return focusPane(h); if (e.target.closest('[data-cmd="closeObserver"]')) { observerOpen = false; renderAll(); if (active) focusTerminal(active); } });
function highlightPane(id) { $$('.highlighted').forEach(x => x.classList.remove('highlighted')); if (id) $$(`.pane[data-id="${id}"], .session[data-id="${id}"]`).forEach(x => x.classList.add('highlighted')); }
$('#observer').addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented || e.target.closest('textarea, input, select') || $('dialog[open], .menu:popover-open, .picker:popover-open')) return; e.preventDefault(); observerOpen = false; renderAll(); if (active) focusTerminal(active); }); /* Esc closes the observer and the keyboard goes back to the terminal */
for (const a of ['pointerover', 'focusin']) $('#observer').addEventListener(a, e => highlightPane(e.target.closest('[data-goto]')?.dataset.goto));
for (const a of ['pointerleave', 'focusout']) $('#observer').addEventListener(a, () => highlightPane());

/* ---------- Empty state ---------- */
function renderEmpty() {
  let l = $('#empty'); const away = hiddenIds().length, isEmpty = order.length === away;
  if (!isEmpty) return l?.remove();
  if (!l) { l = document.createElement('div'); l.id = 'empty'; $('#stage').append(l); }
  const button = (cmd, icon, key, main) => `<button class="btn${main ? ' main' : ''}" data-cmd="${cmd}">${icon ? ic(icon, 'sm') : ''}${esc(tx(key))}</button>`;
  l.innerHTML = `<canvas class="pixel logo" width="12" height="12" data-icon="logo" aria-hidden="true"></canvas><h2>${esc(tx(away ? 'hidden.title' : 'empty.title'))}</h2><p>${esc(tx(away ? 'hidden.text' : 'empty.text'))}</p>${away ? `<div class="actions">${away > 1 ? button('showAllHidden', '', 'hidden.all') : ''}${button('showHidden', 'eye', away > 1 ? 'hidden.last' : 'hidden.one', true)}</div>` : button('new', 'folder', 'empty.choose', true)}`;
  l.querySelector('canvas').style.width = l.querySelector('canvas').style.height = pixelSize(48) + 'px'; drawIcons('logo');
}
$('#stage').addEventListener('click', e => { const b = e.target.closest('#empty [data-cmd]'); if (b) COMMANDS[b.dataset.cmd].run(); });

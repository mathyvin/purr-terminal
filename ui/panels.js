'use strict';
/* Top bar, sidebar and observer. The observer only shows what follows from the states and never writes into a terminal. */

/* ---------- Observer cat ---------- */
const avatarClock = { state: '', since: 0, elapsed: 0, last: performance.now() };
let avatarHover = false;
const avatarCanvas = (size, which = '') => `<canvas width="24" height="24" data-avatar="${which}" data-size="${size}" aria-hidden="true"></canvas>`;
const avatarName = () => AVATARS.list.find(a => a.id === settings.avatar)?.name || 'Beobachter';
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
function renderTopbar() {
  const r = waitingPanes().length, important = order.filter(id => ['waiting', 'error', 'done'].includes(panes[id].state)).length, countBadge = n => n ? `<span class="num">${n}</span>` : '';
  const unreadTips = tipsUnread().length, k = (b, image, text, on, n = 0, extra = '', note = '') => `<button class="icon-btn${n || extra ? ' with-count' : ''}" data-cmd="${b}" data-tip="${text}" aria-label="${text}${n ? `, ${n} offen` : ''}${note}" ${on !== undefined ? `aria-pressed="${on}"` : ''}>${image}${countBadge(n)}${extra}</button>`;
  $('#topbar').innerHTML = `${k('sidebar', ic('panel-left'), 'Seitenleiste', settings.sidebar !== 'off' && !focusMode)}<canvas class="pixel logo" width="12" height="12" data-icon="logo" aria-hidden="true"></canvas>
    <span class="count num">${plural(order.length, 'Terminal', 'Terminals')}</span>${r ? `<button class="call" data-cmd="nextCall" data-tip="Zur nächsten springen">${glyph('waiting')}<span>${r} ${r === 1 ? 'braucht' : 'brauchen'} dich</span></button>` : ''}<span class="spacer"></span>
    ${k('observer', avatarCanvas(24), 'Beobachter', observerOpen && !focusMode, important, tipsBadge(), unreadTips ? `, ${tx(unreadTips === 1 ? 'tips.count.one' : 'tips.count.many', { n: unreadTips })}` : '')}${k('new', ic('plus'), 'Neues Terminal')}${k('layout', ic('layout-grid'), 'Layout')}${k('settings', ic('settings-2'), 'Einstellungen')}`;
  $('#topbar [data-cmd="layout"]').popoverTargetElement = $('#layoutMenu'); $('#topbar [data-cmd="settings"]').popoverTargetElement = $('#settingsMenu');
  drawIcons('logo'); drawAvatars(); document.title = r ? `(${r}) Terminal` : 'Terminal';
}
$('#topbar').addEventListener('click', e => { const b = e.target.closest('[data-cmd]')?.dataset.cmd; if (b && b !== 'layout' && b !== 'settings') COMMANDS[b].run(); });

/* ---------- Sidebar ---------- */
const sidebarMode = () => settings.sidebar === 'icons' || innerWidth < 900 * settings.ui && settings.sidebar === 'full' ? 'icons' : settings.sidebar;
/* Usage limits of the account: only show what was reported. An expired window never shows the old value. */
function usageHtml() {
  const rows = [['fiveHour', 'Limit 5 h', false], ['week', 'Limit Woche', true]].map(([k, name, withDay]) => {
    const l = limits[k]; if (!l || !Number.isFinite(l.pct) || !Number.isFinite(l.resets)) return '';
    const age = ageText(l.at), resetAt = resetText(l.resets, withDay);
    if (hasExpired(l)) return `<div class="expired" data-tip="${name} hat ${esc(resetAt)} neu begonnen" data-tip2="Der letzte Wert kam ${esc(age)} und gilt nicht mehr. Der neue erscheint mit der nächsten Meldung von Claude."><span>${name}</span><i style="--w:0%"></i><span>neu begonnen</span></div>`;
    const p = Math.round(l.pct);
    return `<div data-tip="${name} beginnt ${esc(resetAt)} neu" data-tip2="Stand: ${esc(age)}. Gilt für alle Sessions zusammen. Der Kreis in den Terminals zeigt etwas anderes."><span>${name}</span><i style="--w:${p}%"></i><span>${p} %</span></div>`;
  }).join('');
  return rows ? `<div class="usage num">${rows}</div>` : '';
}
function renderSidebar() {
  const s = $('#sidebar'), kind = sidebarMode(), hadFocus = document.activeElement?.closest?.('.session')?.dataset.id; s.dataset.mode = kind;
  const row = id => { const f = panes[id], tip = `${esc(f.name)} · ${esc(stateText(f))}`; return `<button class="session s-${f.state}${id === active ? ' selected' : ''}" data-id="${id}" aria-label="${tip}" ${id === active ? 'aria-current="true"' : ''} data-tip="${tip}">${pixelIcon(id)}<span class="label"><span class="name">${esc(f.name)}</span></span><span class="brief num">${glyph(f.state)}<span>${f.state === 'ready' ? '' : esc(f.state === 'limit' && limitUntil() ? clockTime(limitUntil()) : durationText(f.since))}</span></span></button>`; };
  s.innerHTML = `<div class="sessions">${order.map(row).join('')}</div>${usageHtml()}<div class="resizer"></div>`;
  drawIcons(); if (hadFocus) s.querySelector(`[data-id="${hadFocus}"]`)?.focus();
}
$('#sidebar').addEventListener('click', e => { const id = e.target.closest('.session')?.dataset.id; if (id) focusPane(id); });
$('#sidebar').addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = $$('.session'); l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus(); });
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
  if (!order.length) return 'Noch nichts offen.';
  if (r) return r === 1 ? 'Eines wartet auf dich.' : `${r} warten auf dich.`;
  if (errorCount) return errorCount === 1 ? 'Ein Fehler ist aufgetreten.' : `${errorCount} Fehler sind aufgetreten.`;
  const limitCount = order.filter(id => panes[id].state === 'limit').length; if (limitCount) return limitCount === 1 ? 'Eines pausiert wegen des Limits.' : `${limitCount} pausieren wegen des Limits.`;
  if (tipsUnread().length) return tipsSentence();
  if (doneCount) return doneCount === 1 ? 'Eines ist fertig.' : `${doneCount} sind fertig.`;
  return order.some(id => panes[id].state === 'working') ? 'Es läuft, nichts braucht dich.' : 'Alles ruhig.';
}
function renderObserver() {
  const groupHtml = (title, z) => { const l = order.filter(id => panes[id].state === z); return l.length ? `<section><h3>${title}</h3><ol>${l.map(id => `<li><button class="row" data-goto="${id}">${pixelIcon(id)}<span class="name">${esc(panes[id].name)}</span>${glyph(z)}<span class="num">${esc(durationOf(panes[id]))}</span></button></li>`).join('')}</ol></section>` : ''; };
  const keep = tipsFocusKey(), r = $('#observer'), scroll = r.querySelector('.tips')?.scrollTop || 0, content = groupHtml('Braucht dich', 'waiting') + groupHtml('Fehler', 'error') + groupHtml('Limit', 'limit') + groupHtml('Fertig', 'done');
  r.innerHTML = `<div class="resizer"></div><header><h2>Beobachter</h2><span>${esc(avatarName())}</span>${iconButton('closeObserver', 'x', 'Schließen', 'small')}</header>
    <div class="avatar-row">${avatarCanvas(48)}<p>${esc(observerSays())}</p></div>${diagTabs()}<div class="tips">${observerView === 'diagnosis' ? diagHtml() : rulesHintsHtml() + tipsSectionHtml() + (content || rulesVisible().length ? content : '<p class="empty">Gerade gibt es nichts zu melden.</p>')}</div>`;
  const list = r.querySelector('.tips'); if (list) list.scrollTop = scroll; /* the list stays where it was */
  drawIcons(); drawAvatars(); tipsRestoreFocus(keep); diagAfterRender(keep);
}
function renderObserverPane() { const r = $('#observer'); r.hidden = !observerOpen; if (observerOpen) renderObserver(); }
$('#observer').addEventListener('click', e => { const h = e.target.closest('[data-goto]')?.dataset.goto; if (h) return focusPane(h); if (e.target.closest('[data-cmd="closeObserver"]')) { observerOpen = false; renderAll(); if (active) focusTerminal(active); } });
function highlightPane(id) { $$('.highlighted').forEach(x => x.classList.remove('highlighted')); if (id) $$(`.pane[data-id="${id}"], .session[data-id="${id}"]`).forEach(x => x.classList.add('highlighted')); }
for (const a of ['pointerover', 'focusin']) $('#observer').addEventListener(a, e => highlightPane(e.target.closest('[data-goto]')?.dataset.goto));
for (const a of ['pointerleave', 'focusout']) $('#observer').addEventListener(a, () => highlightPane());

/* ---------- Empty state ---------- */
function renderEmpty() {
  let l = $('#empty'); const isEmpty = !order.length;
  if (!isEmpty) return l?.remove();
  if (!l) { l = document.createElement('div'); l.id = 'empty'; $('#stage').append(l); }
  l.innerHTML = `<canvas class="pixel logo" width="12" height="12" data-icon="logo" aria-hidden="true"></canvas><h2>Noch kein Terminal offen</h2><p>Wähle einen Ordner, in dem Claude Code oder eine Shell starten soll.</p><button class="btn main" data-cmd="new">${ic('folder', 'sm')}Ordner wählen</button>`;
  l.querySelector('canvas').style.width = l.querySelector('canvas').style.height = pixelSize(48) + 'px'; drawIcons('logo');
}
$('#stage').addEventListener('click', e => { if (e.target.closest('#empty [data-cmd="new"]')) COMMANDS.new.run(); });

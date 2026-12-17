'use strict';
/* The setup of the first start: four short steps in one dialog (language, connections, tips, done). It comes once for everyone who has never finished or skipped it
   (`setup.done` in state.json), and again only on request (settings and palette). It never blocks the windows behind it and changes nothing by itself:
   the language takes effect at once (that is its point), the tips are only switched on by a deliberate choice, and Skip or Esc leave everything as it is.
   Everything it shows about the programs comes from the main process as one of four words. Nothing here reads or writes a terminal. */
const SETUP_STEPS = ['lang', 'conn', 'tips', 'final'], SETUP_PROGRAMS = ['claude', 'codex'], SETUP_STATES = ['missing', 'out', 'ready', 'unknown'];
let setupStep = 0, setupResume = null, setupConn = null, setupChecking = false, setupOpening = false, setupBusy = false, setupAvail = { claude: false, codex: false }, setupTipsDraft = 'off', setupTipsTouched = false, setupRun = 0;
const setupIsOpen = () => $('#setupDialog').open;
/* The saved value: only exactly { done: true } counts, anything else (missing, damaged, a foreign shape) means "show it" */
const setupFromState = v => v !== null && typeof v === 'object' && !Array.isArray(v) && v.done === true;

/* What the main process answered, checked again: one of four words per program, a folder, a count */
function setupCheckedStatus(r) {
  const state = p => r && typeof r === 'object' && SETUP_STATES.includes(r[p]) ? r[p] : 'unknown';
  return { claude: state('claude'), codex: state('codex'), home: typeof r?.home === 'string' && r.home.length < 1000 ? r.home : '', hooks: Number.isInteger(r?.hooks) && r.hooks > 0 && r.hooks < 100 ? r.hooks : 0 };
}

async function openSetup() {
  const d = $('#setupDialog'); if (d.open || setupOpening) return; setupOpening = true;
  try {
    $$('.menu:popover-open').forEach(x => x.hidePopover());
    setupStep = setupResume ?? 0; setupResume = null; renderTopbar(); setupTipsDraft = tipsOn() ? tipsPrefs.provider : 'off'; setupTipsTouched = false; setupRun++; /* what is on stays on: only a deliberate choice changes it */
    try { setupAvail = await bridge.tipsAvailable() || setupAvail; } catch {}
    if (d.open) return;
    setupRender(); d.showModal(); drawAvatars(); setupFocus();
    if (SETUP_STEPS[setupStep] === 'conn') setupCheck();
  } finally { setupOpening = false; }
}

/* ---------- Drawing ---------- */
const setupName = p => TIPS_NAMES[p] || p;
function setupConnHtml() {
  const rows = SETUP_PROGRAMS.map(p => {
    const s = setupConn ? setupConn[p] : 'checking', name = setupName(p);
    const button = s === 'missing' ? `<button class="btn" data-setup="guide" data-provider="${p}" aria-label="${esc(tx('setup.install.for', { name }))}">${esc(tx('setup.install'))}</button>`
      : s === 'out' ? `<button class="btn" data-setup="signin" data-provider="${p}" aria-label="${esc(tx('setup.signin.for', { name }))}">${esc(tx('setup.signin'))}</button>` : '';
    return `<li class="setup-row" data-program="${p}"><span class="setup-name">${esc(name)}</span><span class="setup-state${s === 'ready' ? ' ready' : ''}" data-state="${s}">${s === 'ready' ? ic('check', 'sm') : ''}${esc(tx('setup.state.' + s))}</span>${button}</li>`;
  }).join('');
  const hooks = setupConn && setupConn.codex !== 'missing' && setupConn.hooks ? `<p class="setup-note">${esc(tx('setup.codex.hooks', { n: setupConn.hooks }))}</p>` : '';
  return `<p class="setup-text">${esc(tx('setup.conn.text'))}</p><ul class="setup-rows">${rows}</ul>${hooks}
    <div class="setup-tools"><button class="btn" data-setup="recheck" ${setupChecking ? 'disabled' : ''}>${esc(tx('setup.recheck'))}</button></div><p class="fine">${esc(tx('setup.conn.fine'))}</p>`;
}
function setupTipsHtml() {
  if (setupTipsDraft !== 'off' && !setupAvail[setupTipsDraft]) setupTipsDraft = 'off';
  const option = (v, name, note, off) => `<button class="choice" role="radio" aria-checked="${setupTipsDraft === v}" tabindex="${setupTipsDraft === v ? 0 : -1}" data-setup-tips="${v}" ${off ? 'disabled' : ''}><span class="choice-name">${esc(name)}</span><span class="choice-note">${esc(note)}</span></button>`;
  return `<p class="setup-text">${esc(tx('setup.tips.text'))}</p><div class="choices stack" role="radiogroup" aria-label="${esc(tx('tips.question'))}">${option('off', tx('setup.tips.off'), tx('setup.tips.off.note'), false)}${['claude', 'codex'].map(p => option(p, TIPS_NAMES[p], setupAvail[p] ? tx('tips.uses', { name: TIPS_NAMES[p] }) : tx('tips.notInstalled.short'), !setupAvail[p])).join('')}</div>
    <p class="fine">${esc(tx('tips.fine'))}</p>`;
}
function setupFinalHtml() {
  const keyed = (key, cmd) => esc(tx(key, { keys: '\u0000' })).replace('\u0000', `<kbd>${esc(keysLabel(cmd))}</kbd>`);
  return `<ul class="setup-lines"><li><span class="setup-mark">${glyph('waiting')}</span><span>${esc(tx('setup.final.amber'))}</span></li><li><span class="setup-mark">${ic('search', 'sm')}</span><span>${keyed('setup.final.palette', 'palette')}</span></li><li><span class="setup-mark">${ic('arrow-right', 'sm')}</span><span>${keyed('setup.final.next', 'nextCall')}</span></li></ul>`;
}
const setupTitleKey = { lang: 'setup.lang.title', conn: 'setup.conn.title', tips: 'tips.name', final: 'setup.final.title' };
/* The key of the control that has the focus, so a redraw can give it back */
const setupFocusKey = () => { const e = document.activeElement; if (!e || !e.closest?.('#setupDialog')) return null; return e.dataset.setupLang ? `[data-setup-lang="${e.dataset.setupLang}"]` : e.dataset.setupTips ? `[data-setup-tips="${e.dataset.setupTips}"]` : e.dataset.setup ? `[data-setup="${e.dataset.setup}"]${e.dataset.provider ? `[data-provider="${e.dataset.provider}"]` : ''}` : null; };
function setupRender() {
  const d = $('#setupDialog'), k = SETUP_STEPS[setupStep], keep = setupFocusKey(), scroll = d.querySelector('.setup-body')?.scrollTop || 0;
  const body = k === 'lang' ? `<p class="setup-text">${esc(tx('setup.lang.text'))}</p><div class="choices" role="radiogroup" aria-label="${esc(tx('setup.lang.aria'))}">${['en', 'de'].map(l => `<button class="choice" role="radio" aria-checked="${settings.lang === l}" tabindex="${settings.lang === l ? 0 : -1}" data-setup-lang="${l}"><span class="choice-name">${esc(tx('lang.' + l))}</span></button>`).join('')}</div>`
    : k === 'conn' ? setupConnHtml() : k === 'tips' ? setupTipsHtml() : setupFinalHtml();
  const last = k === 'final', primary = last ? (order.length ? tx('setup.done') : tx('setup.openFirst')) : tx('setup.next');
  d.innerHTML = `<header class="setup-head">${avatarCanvas(24, 'sumi')}<span class="setup-count num">${esc(tx('setup.count', { n: setupStep + 1, total: SETUP_STEPS.length }))}</span><button class="btn quiet" data-setup="skip">${esc(tx('setup.skip'))}</button></header>
    <div class="setup-body" role="group" aria-labelledby="setupTitle"><h2 id="setupTitle">${esc(tx(setupTitleKey[k]))}</h2>${body}</div>
    <footer class="setup-foot"><button class="btn" data-setup="back" ${setupStep === 0 ? 'disabled' : ''}>${esc(tx('setup.back'))}</button><button class="btn main" data-setup="next">${esc(primary)}</button></footer>`;
  d.querySelector('.setup-body').scrollTop = scroll; drawAvatars();
  if (keep && d.open) d.querySelector(keep)?.focus({ focusVisible: true });
}
/* The control that Enter should find at the start of a step: the chosen option of a choice, otherwise the main button */
function setupFocus() { const d = $('#setupDialog'), k = SETUP_STEPS[setupStep], choice = k === 'lang' || k === 'tips' ? d.querySelector('[role="radio"][aria-checked="true"]') : null; (choice || d.querySelector('[data-setup="next"]'))?.focus({ focusVisible: true }); }

/* ---------- Steps ---------- */
async function setupCheck() {
  if (setupChecking) return; setupChecking = true; setupConn = null; if (setupIsOpen() && SETUP_STEPS[setupStep] === 'conn') setupRender();
  let r = null; try { r = await bridge.setupStatus(); } catch {}
  setupConn = setupCheckedStatus(r); setupChecking = false; if (setupIsOpen() && SETUP_STEPS[setupStep] === 'conn') setupRender();
}
/* Only a deliberate choice switches the tips on, and only on the way forward from their step. The same setting as in the observer. */
async function setupCommitTips() {
  if (!setupTipsTouched) return; const run = setupRun, want = setupTipsDraft, have = tipsOn() ? tipsPrefs.provider : 'off'; if (want === have) return;
  if (want === 'off') { tipsPrefs = { ...tipsPrefs, on: false }; save(); return tipsApply(); }
  const available = await bridge.tipsAvailable(); if (run !== setupRun || !setupIsOpen()) return; /* skipped, closed or gone back in the meantime: the choice no longer counts */ if (!TIPS_NAMES[want] || !available[want]) { setupTipsDraft = 'off'; return toast(tx('tips.notInstalled', { name: TIPS_NAMES[want] || want })); }
  tipsPrefs = { on: true, provider: want }; save(); return tipsApply();
}
function setupGo(step) { setupRun++; setupStep = step; setupRender(); setupFocus(); if (SETUP_STEPS[step] === 'conn') setupCheck(); }
async function setupNext() {
  if (setupBusy) return; setupBusy = true;
  try {
    const run = setupRun; if (SETUP_STEPS[setupStep] === 'tips') await setupCommitTips(); if (run !== setupRun || !setupIsOpen()) return;
    if (SETUP_STEPS[setupStep] === 'final') { const first = !order.length; setupFinish(); if (first) COMMANDS.new.run(); return; }
    setupGo(setupStep + 1);
  } finally { setupBusy = false; }
}
/* Finished, skipped or left with Esc: all the same, nothing more is changed and it does not come again by itself */
function setupFinish() { setupRun++; setupDone = true; setupResume = null; renderTopbar(); if (setupIsOpen()) $('#setupDialog').close(); saveNow(); }
/* A sign-in window: the setup steps aside (a dialog would hold the terminal back), the window starts exactly the fixed command, and "Set up again" comes back to this step */
async function setupSignIn(p) {
  if (!SETUP_PROGRAMS.includes(p) || !setupConn?.home) return;
  setupResume = SETUP_STEPS.indexOf('conn'); $('#setupDialog').close();
  const id = await openPane(setupConn.home, 'terminal', active, 'x', undefined, false, 'normal', p);
  if (!id) return openSetup(); /* no room for a window: stay in the setup */
  renderTopbar(); toast(tx('setup.signin.toast', { command: tx('setup.continue') })); /* the way back stays in the top bar until the setup is open again */
}

$('#setupDialog').addEventListener('click', e => {
  const q = s => e.target.closest(s), act = q('[data-setup]')?.dataset.setup, p = q('[data-provider]')?.dataset.provider; let x;
  if (act === 'skip') return setupFinish(); if (act === 'next') return setupNext(); if (act === 'back') return setupStep > 0 && setupGo(setupStep - 1);
  if (act === 'recheck') return setupCheck(); if (act === 'guide') return SETUP_PROGRAMS.includes(p) && bridge.setupGuide(p); if (act === 'signin') return setupSignIn(p);
  if (x = q('[data-setup-lang]')) { if (['en', 'de'].includes(x.dataset.setupLang) && x.dataset.setupLang !== settings.lang) updateSettings({ lang: x.dataset.setupLang }); return; }
  if (x = q('[data-setup-tips]')) { if (!x.disabled && ['off', ...SETUP_PROGRAMS].includes(x.dataset.setupTips)) { setupTipsDraft = x.dataset.setupTips; setupTipsTouched = true; setupRun++; setupRender(); } }
});
/* Arrow keys move through a choice and take it (like every group of radio buttons). Enter goes on to the next step and never takes a choice: a switch is only turned on by a click, a key arrow or the space bar.
   The Enter is consumed here, so that no key press reaches a terminal. */
$('#setupDialog').addEventListener('keydown', e => {
  const t = e.target, radio = t.matches?.('[role="radio"]'), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (radio && d) { e.preventDefault(); const l = [...t.parentElement.querySelectorAll('[role="radio"]:not([disabled])')], n = l[(l.indexOf(t) + d + l.length) % l.length]; n?.focus({ focusVisible: true }); n?.click(); return; }
  if (e.key === 'Enter' && !e.isComposing && t.matches?.('button, dialog, .setup-body')) { e.preventDefault(); e.stopPropagation(); if (radio || t === $('#setupDialog') || t.matches('.setup-body')) setupNext(); else t.click(); }
});
$('#setupDialog').addEventListener('cancel', e => { e.preventDefault(); setupFinish(); });
$('#setupDialog').addEventListener('close', () => setTimeout(() => { if ($('dialog[open]')) return; if (active && panes[active]) focusTerminal(active); else $('#empty button')?.focus(); }, 60));

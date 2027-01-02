'use strict';
/* Shared state of the interface and how it is saved. Only what should come back after a restart is saved. */
const DEFAULTS = { fontSize: 14, ui: 1, pixelIcons: 'mono', sidebar: 'full', dimIdle: true, avatar: 'sumi', avatarColored: false, avatarMoves: true, showBranch: true, showChanges: true, showModel: true, showContext: true, sidebarWidth: 240, observerWidth: 320, sidebarSort: 'project', limits: 'both', rulesAuto: true, lang: 'en', screenReader: false, agentControl: true };
const UI_SCALES = [.9, 1, 1.1, 1.25, 1.5];
let settings = { ...DEFAULTS };
const panes = {}, el = {};
let order = [], tree = null, active = null, maximized = null, previousLayout = null, layout = null, focusMode = false, observerOpen = false;
const DIAG_DEFAULT = ['context', 'usage', 'instructions', 'skills', 'models']; /* the free checks are ticked at first, the ones with a call are not */
let diagPrefs = { checked: [...DIAG_DEFAULT] }, diagData = null, observerView = 'tips'; /* diagnosis: the ticks are saved, the results come from the main process */
let setupDone = false; /* the setup of the first start: saved as { done: true } once it was finished or skipped */
let tipsPrefs = { on: false, provider: '' }, tipsData = null; let tipsChosen = null; const tipsOpen = new Set(); /* tips: switch and provider are saved, the data comes from the main process */
let counter = 0, recent = [], profiles = [], platform = 'win32', successUntil = 0, loading = true;
const leaf = id => ({ id }), split = (dir, a, b, r = .5) => ({ dir, r, a, b });

let saveTimer;
const snapshot = () => ({ v: 1, tree, order, active, counter, layout, settings, setup: { done: setupDone }, tips: tipsPrefs, diagnosis: diagPrefs, recent, profiles, icons: projectIcons, panes: Object.fromEntries(order.map(id => [id, { folder: panes[id].folder, project: panes[id].project, kind: panes[id].kind, ...(panes[id].label ? { label: panes[id].label } : {}), ...(panes[id].hiddenSince ? { hiddenSince: panes[id].hiddenSince } : {}) }])) });
function save() { if (loading) return; clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 300); }
function saveNow() { if (loading) return Promise.resolve(); clearTimeout(saveTimer); return bridge.saveState(snapshot()); }
function updateSettings(o) { Object.assign(settings, o); applySettings(); save(); }
function rememberFolder(o) { recent = [o, ...recent.filter(x => projectKey(x) !== projectKey(o))].slice(0, 8); } /* the same folder in two spellings counts once */

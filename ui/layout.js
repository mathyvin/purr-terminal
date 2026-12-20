'use strict';
/* Arrangement as a tree {dir, r, a, b} or {id}. It only changes when you trigger it. */
const ids = n => !n ? [] : n.id ? [n.id] : [...ids(n.a), ...ids(n.b)];
const copyTree = n => n.id ? { id: n.id } : { ...n, a: copyTree(n.a), b: copyTree(n.b) };
function replaceNode(n, id, fn) { if (!n) return n; if (n.id) return n.id === id ? fn(n) : n; n.a = replaceNode(n.a, id, fn); n.b = replaceNode(n.b, id, fn); return !n.a ? n.b : !n.b ? n.a : n; }
const evenSplit = (l, dir) => l.length === 1 ? l[0] : split(dir, l[0], evenSplit(l.slice(1), dir), 1 / l.length);
const isValidTree = (n, known) => !n ? false : n.id ? known.includes(n.id) : (n.dir === 'x' || n.dir === 'y') && typeof n.r === 'number' && isValidTree(n.a, known) && isValidTree(n.b, known);

/* Hidden panes (hiddenSince, a time) keep running and keep their leaf in the tree: the others take the room, and coming back they stand where they were. So the tree always holds every pane. */
const isHidden = id => !!panes[id]?.hiddenSince;
const visibleIds = () => order.filter(id => !isHidden(id)), hiddenIds = () => order.filter(isHidden).sort((a, b) => panes[a].hiddenSince - panes[b].hiddenSince); /* the last one hidden is the last one */
const shows = n => !!n && (n.id ? !isHidden(n.id) : shows(n.a) || shows(n.b));
const visibleTree = n => !shows(n) ? null : n.id ? { id: n.id } : !shows(n.a) ? visibleTree(n.b) : !shows(n.b) ? visibleTree(n.a) : { ...n, a: visibleTree(n.a), b: visibleTree(n.b) };
/* A new arrangement is made of the visible panes. The hidden ones get a place at its edge, about as large as one of its columns or rows. */
function keepHidden(t, dir = 'x', parts = 2) { for (const id of hiddenIds()) { parts++; t = split(dir, t, leaf(id), (parts - 1) / parts); } return t; }

/* Layouts are calculated in characters per line. The target is 80, because output is made for that. */
const TARGET_COLS = 80;
let charWidth = 8.4;
function measureFont() { const g = measureFont.g ||= document.createElement('canvas').getContext('2d'); g.font = `${settings.fontSize}px "JetBrains Mono", monospace`; charWidth = g.measureText('0'.repeat(100)).width / 100; }
const colsAt = w => Math.max(0, Math.floor((w - 28 * settings.ui) / charWidth));
const rowsAt = h => Math.max(0, Math.floor((h - 18 - 64 * settings.ui) / (settings.fontSize * 1.25)));
const stageSize = () => { const b = $('#stage'); return [b.clientWidth, b.clientHeight]; };
function areas(n, W, H, G = 6) {
  const r = {}; (function place(n, x, y, w, h) { if (n.id) { r[n.id] = { x, y, w, h }; return; } const q = n.dir === 'x', s = (q ? w : h) - G, a = Math.round(s * n.r); if (q) { place(n.a, x, y, a, h); place(n.b, x + a + G, y, s - a, h); } else { place(n.a, x, y, w, a); place(n.b, x, y + a + G, w, s - a); } })(n, 0, 0, W, H); return r;
}
const gridScore = (n, c, W, H) => { const z = Math.ceil(n / c), sp = colsAt((W - 6 * (c - 1)) / c), ze = rowsAt((H - 6 * (z - 1)) / z); return Math.min(1, sp / TARGET_COLS) ** 1.5 * Math.min(1, ze / 14) * (ze < 10 ? .5 : 1); };
function bestColumns(n, W, H) { let best = 1, g = -1; for (let c = 1; c <= Math.min(n, 6); c++) { const x = gridScore(n, c, W, H); if (x >= g) { g = x; best = c; } } return best; }
function buildLayout(kind, list, main, W, H) {
  const b = list.map(leaf);
  if (kind === 'columns') return evenSplit(b, 'x'); if (kind === 'rows') return evenSplit(b, 'y');
  if (kind === 'main') { const rest = list.filter(x => x !== main); return rest.length ? split('x', leaf(main), evenSplit(rest.map(leaf), 'y'), clamp(((TARGET_COLS + 1) * charWidth + 28 * settings.ui) / W, .58, .74)) : leaf(main); }
  const c = bestColumns(b.length, W, H), z = Math.ceil(b.length / c), sp = []; for (let i = 0; i < b.length; i += z) sp.push(evenSplit(b.slice(i, i + z), 'y')); return evenSplit(sp, 'x');
}
const sizeText = r => `${colsAt(r.w)} × ${rowsAt(r.h)}`;
function sizeTextFor(kind) { const [W, H] = stageSize(), f = areas(buildLayout(kind, visibleIds(), active, W, H), W, H); return sizeText(kind === 'main' && f[active] || Object.values(f).sort((a, b) => a.w - b.w || a.h - b.h)[0]); }
const rememberLayout = () => { previousLayout = { tree: tree && copyTree(tree), layout }; };
function setLayout(kind) { const l = visibleIds(), size = stageSize(); if (!l.length) return; rememberLayout(); maximized = null; tree = keepHidden(buildLayout(kind, l, active, ...size), kind === 'rows' ? 'y' : 'x', kind === 'grid' ? bestColumns(l.length, ...size) : kind === 'main' ? 2 : l.length); layout = kind; renderAll(); save(); }
function restoreLayout() { if (maximized) { maximized = null; return renderAll(); } if (!previousLayout || !previousLayout.tree || !isValidTree(previousLayout.tree, order) || ids(previousLayout.tree).length !== order.length) return toast(tx('layout.mismatch')); const v = previousLayout; rememberLayout(); tree = v.tree; layout = v.layout; renderAll(); save(); }

/* Own profiles: only the shape, the panes are filled in one after another */
function shapeOf(n, sequence) { return n.id ? { id: sequence.indexOf(n.id) } : { ...n, a: shapeOf(n.a, sequence), b: shapeOf(n.b, sequence) }; }
function fillShape(n, list) { return n.id !== undefined ? { id: list[n.id] } : { ...n, a: fillShape(n.a, list), b: fillShape(n.b, list) }; }
function saveProfile(name) { name = name.trim().slice(0, 40); const t = visibleTree(tree); if (!name || !t) return; profiles = [...profiles.filter(x => x.name !== name), { name, n: ids(t).length, shape: shapeOf(t, ids(t)) }]; save(); toast(tx('profile.saved', { name })); }
function loadProfile(name) {
  const p = profiles.find(x => x.name === name); if (!p) return; if (p.n !== visibleIds().length) return toast(tx('profile.mismatch', { name, count: plural(p.n, 'count.terminals') }));
  rememberLayout(); maximized = null; tree = keepHidden(fillShape(p.shape, ids(visibleTree(tree)))); layout = null; renderAll(); save();
}
const deleteProfile = name => { profiles = profiles.filter(x => x.name !== name); save(); };

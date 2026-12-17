'use strict';
/* One-time takeover of data from earlier versions: before 0.4 the app was called "terminal-app" (same files), before 0.2 the files used German names.
   The German words below are that old file format. The old folder is only read, never changed, so the old version keeps working with it. */
const fs = require('node:fs');
const path = require('node:path');

const SETTINGS = { groesse: 'fontSize', ui: 'ui', zeichen: 'pixelIcons', seite: 'sidebar', dimmen: 'dimIdle', avatar: 'avatar', avatarFarbe: 'avatarColored', avatarBewegt: 'avatarMoves',
  fZweig: 'showBranch', fAend: 'showChanges', fModell: 'showModel', fKontext: 'showContext', seiteBreit: 'sidebarWidth', beobBreit: 'observerWidth' };
const SETTING_VALUES = { pixelIcons: { farbe: 'color', matt: 'muted', aus: 'off' }, sidebar: { voll: 'full', aus: 'off' } };
const LAYOUTS = { raster: 'grid', spalten: 'columns', zeilen: 'rows', haupt: 'main' };
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);

function convertSettings(old) {
  const out = {}; if (!isObject(old)) return out;
  for (const [from, to] of Object.entries(SETTINGS)) if (old[from] !== undefined) out[to] = SETTING_VALUES[to]?.[old[from]] ?? old[from];
  return out;
}
/* zustand.json -> state.json. Null if it is not a file of the old format. */
function convertState(old) {
  if (!isObject(old) || old.v !== 1 || !Array.isArray(old.reihe) || !isObject(old.fenster)) return null;
  const panes = Object.fromEntries(Object.entries(old.fenster).filter(([, f]) => isObject(f)).map(([id, f]) => [id, { folder: f.ordner, project: f.projekt, kind: f.art }]));
  const profiles = (Array.isArray(old.profile) ? old.profile : []).filter(isObject).map(p => ({ name: p.name, n: p.n, shape: p.form }));
  return { v: 1, tree: old.baum ?? null, order: old.reihe, active: old.aktiv ?? null, counter: old.zaehler ?? 0, layout: LAYOUTS[old.layout] ?? null, settings: convertSettings(old.S), recent: Array.isArray(old.zuletzt) ? old.zuletzt : [], profiles, panes };
}
/* limits.json kept its name, only the fields changed */
function convertLimits(old) {
  if (!isObject(old)) return null; const out = {};
  for (const [from, to] of [['fuenf', 'fiveHour'], ['woche', 'week']]) if (isObject(old[from])) out[to] = { pct: old[from].pct, resets: old[from].resets, at: old[from].zeit };
  return Object.keys(out).length ? out : null;
}

/* Converts each file for which there is no new one yet. Returns the names of the files it wrote. */
function migrate(oldDir, newDir) {
  const done = [];
  for (const [from, to, convert] of [['zustand.json', 'state.json', convertState], ['limits.json', 'limits.json', convertLimits], ['fenster.json', 'window.json', o => isObject(o) ? o : null]]) {
    try {
      const target = path.join(newDir, to), source = path.join(oldDir, from); if (fs.existsSync(target) || !fs.existsSync(source)) continue;
      const data = convert(JSON.parse(fs.readFileSync(source, 'utf8'))); if (!data) continue;
      fs.mkdirSync(newDir, { recursive: true }); fs.writeFileSync(target + '.tmp', JSON.stringify(data)); fs.renameSync(target + '.tmp', target); done.push(to);
    } catch {} /* unreadable old data: start fresh */
  }
  return done;
}
/* Same format, other folder (the name of the app changed). Copies every file for which there is none yet, the old folder stays as it is. */
function takeOver(oldDir, newDir) {
  const done = [];
  for (const f of ['state.json', 'limits.json', 'window.json', 'tips.json', 'rules.json']) {
    try {
      const target = path.join(newDir, f), source = path.join(oldDir, f); if (fs.existsSync(target) || !fs.existsSync(source)) continue;
      const data = fs.readFileSync(source, 'utf8'); JSON.parse(data); fs.mkdirSync(newDir, { recursive: true }); fs.writeFileSync(target + '.tmp', data); fs.renameSync(target + '.tmp', target); done.push(f);
    } catch {} /* unreadable: start fresh */
  }
  return done;
}
module.exports = { takeOver, migrate, convertState, convertLimits };

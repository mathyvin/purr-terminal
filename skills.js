'use strict';
/* Finds the skills of the user for the tips: only name and short description from the head of each SKILL.md (8 KB at most), read only.
   Nothing is ever written here, and nothing but name and description is taken from a file. */
const fs = require('node:fs');
const path = require('node:path');
const { redact } = require('./redact');

const HEAD_BYTES = 8192, MAX_SKILLS = 400, MAX_DESCRIPTION = 400;
const NAME = /^[A-Za-z0-9][\w:.-]{0,63}$/;
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const norm = p => path.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();

/* The first 8 KB of a file as text, or null */
function readHead(file) {
  let fd; try { fd = fs.openSync(file, 'r'); const b = Buffer.alloc(HEAD_BYTES), n = fs.readSync(fd, b, 0, HEAD_BYTES, 0); return b.subarray(0, n).toString('utf8').replace(/^\uFEFF/, ''); } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}
/* name and description from the front matter. Understands plain values, quotes and the block forms (| and >). */
function parseHead(text) {
  const lines = String(text ?? '').split(/\r?\n/); if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---'); const body = end > 0 ? lines.slice(1, end) : lines.slice(1);
  const out = {}; const unquote = v => { v = v.trim(); return (v.startsWith('"') && v.endsWith('"') && v.length > 1) || (v.startsWith("'") && v.endsWith("'") && v.length > 1) ? v.slice(1, -1) : v; };
  for (let i = 0; i < body.length; i++) {
    const m = /^(name|description|user-invocable):\s*(.*)$/.exec(body[i]); if (!m) continue; let v = m[2];
    if (/^[|>][+-]?$/.test(v.trim())) { const parts = []; while (i + 1 < body.length && (/^\s+/.test(body[i + 1]) || body[i + 1] === '')) parts.push(body[++i].trim()); v = parts.join(v.trim().startsWith('|') ? '\n' : ' '); }
    else { const parts = [v]; while (i + 1 < body.length && /^\s+\S/.test(body[i + 1])) parts.push(body[++i].trim()); v = parts.join(' '); }
    out[m[1]] = unquote(v);
  }
  return out;
}
const oneLine = (t, max) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/* One folder that holds skill folders. source is where it came from, prefix names plugin skills (plugin:skill). */
function scanDir(dir, source, prefix, out) {
  let names; try { names = fs.readdirSync(dir); } catch { return; }
  for (const d of names.sort()) {
    if (out.length >= MAX_SKILLS) return; const folder = path.join(dir, d); if (!isDir(folder)) continue;
    const head = readHead(path.join(folder, 'SKILL.md')); if (head === null) continue; const meta = parseHead(head) || {}; if (/^false$/i.test(meta['user-invocable'] || '')) continue; /* only Claude may call it, /name would do nothing */
    const own = NAME.test(meta.name || '') ? meta.name : NAME.test(d) ? d : null; if (!own) continue;
    const description = redact(oneLine(meta.description, MAX_DESCRIPTION));
    out.push({ id: prefix ? `${prefix}:${own}` : own, name: own, description, source });
  }
}
/* Enabled plugins of the user: installed_plugins.json says where they are, enabledPlugins in the settings which are switched on. Only read. */
function pluginFolders(home, project) {
  const base = path.join(home, '.claude'), list = readJson(path.join(base, 'plugins', 'installed_plugins.json')), plugins = list?.plugins && typeof list.plugins === 'object' ? list.plugins : {};
  const enabled = {}; for (const f of [path.join(base, 'settings.json'), project && path.join(project, '.claude', 'settings.json'), project && path.join(project, '.claude', 'settings.local.json')]) { const s = f && readJson(f); if (s?.enabledPlugins && typeof s.enabledPlugins === 'object') Object.assign(enabled, s.enabledPlugins); }
  const root = norm(path.join(base, 'plugins')) + path.sep, out = [];
  for (const [key, entries] of Object.entries(plugins)) {
    if (enabled[key] !== true || !Array.isArray(entries)) continue; const prefix = key.split('@')[0]; if (!NAME.test(prefix)) continue;
    for (const e of entries) {
      if (!e || typeof e.installPath !== 'string') continue; if (e.scope && e.scope !== 'user' && !(e.projectPath && project && norm(e.projectPath) === norm(project))) continue;
      const folder = path.resolve(e.installPath); if (!(norm(folder) + path.sep).startsWith(root)) continue; /* only inside the plugin folder */
      out.push({ dir: path.join(folder, 'skills'), prefix });
    }
  }
  return out;
}
/* How the user calls a skill in the program of the window */
const invocation = (program, skill) => (program === 'codex' ? '$' : '/') + skill.id;
/* All skills the program of the window knows. The more specific place wins when names repeat: project, then user, then plugins. */
function findSkills({ program = 'claude', home, project = null }) {
  if (!home) return []; const found = [];
  if (program === 'claude') {
    if (project) scanDir(path.join(project, '.claude', 'skills'), 'project', '', found);
    scanDir(path.join(home, '.claude', 'skills'), 'user', '', found);
    for (const p of pluginFolders(home, project)) scanDir(p.dir, 'plugin', p.prefix, found);
  } else if (program === 'codex') {
    if (project) scanDir(path.join(project, '.agents', 'skills'), 'project', '', found);
    scanDir(path.join(home, '.codex', 'skills'), 'user', '', found); scanDir(path.join(home, '.agents', 'skills'), 'user', '', found);
  } else return [];
  const seen = new Set(), unique = []; for (const s of found) { if (seen.has(s.id)) continue; seen.add(s.id); unique.push({ ...s, invoke: invocation(program, s) }); }
  return unique.slice(0, MAX_SKILLS);
}

/* ---------- Free preselection by comparing words ---------- */
const STOP = new Set('aber auch auf aus bei das dass dein deine dem den der des die dies diese doch ein eine einen einem einer eines für ich ist mal mit nach nicht noch nur oder sich sind und vom von wenn wir wird zum zur über the and for with that this from have into your you are not can use when how what will'.split(' '));
const words = t => [...new Set(String(t ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w)))];
/* Two words belong together if they are equal or share their first five letters (so "formulieren" and "formulierung" meet) */
const same = (a, b) => a === b || (a.length >= 6 && b.length >= 6 && a.slice(0, 5) === b.slice(0, 5));
/* At most `max` skills whose name or description share words with the task. Hits in the name count double, one hit alone is not enough. */
function preselect(task, skills, max = 8) {
  const tw = words(task); if (!tw.length) return [];
  const scored = skills.map(s => { const nw = words(s.name.replace(/[-_:]/g, ' ')), dw = words(s.description); let score = 0; for (const w of tw) { if (nw.some(x => same(w, x))) score += 2; else if (dw.some(x => same(w, x))) score += 1; } return { s, score }; })
    .filter(x => x.score >= 2).sort((a, b) => b.score - a.score || a.s.id.localeCompare(b.s.id));
  return scored.slice(0, max).map(x => x.s);
}

/* What a call may choose from: the own skills first, then the library (library.js). As long as there are not too many, all own skills go along: comparing words misses a German task and an English description. */
const MAX_OFFER = 40;
const offer = (task, own, library = []) => [...(own.length <= MAX_OFFER ? own : preselect(task, own, MAX_OFFER)), ...library];

module.exports = { findSkills, preselect, offer, MAX_OFFER, parseHead, readHead, pluginFolders, invocation, words, HEAD_BYTES };

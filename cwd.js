'use strict';
/* The shell reports its folder as OSC 7777;<key>;<path in base64>. The key belongs to this shell only (not the hook token,
   not an environment variable for child processes). Without it no output that ends up in the terminal can fake the folder. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { gitRoot } = require('./changes');

const WIN = process.platform === 'win32';
/* Returns the checked folder or null: the key matches, a local, existing folder, limited length, no network path */
function checkCwd(key, data) {
  if (typeof key !== 'string' || !key || typeof data !== 'string' || data.length > 4000) return null;
  const i = data.indexOf(';'); if (i < 0) return null; const given = Buffer.from(data.slice(0, i)), expected = Buffer.from(key);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  const b64 = data.slice(i + 1); if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const p = Buffer.from(b64, 'base64').toString('utf8'); if (!p || p.length > 1000 || p.includes('\0') || /[\r\n]/.test(p)) return null;
  if (WIN ? !/^[A-Za-z]:[\\/]/.test(p) : !p.startsWith('/')) return null; /* no network path (\\server), no \\?\ */
  const o = path.resolve(p); try { if (!fs.statSync(o).isDirectory()) return null; } catch { return null; }
  return o;
}
const samePath = (a, b) => WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
/* Instruction files that mark a project (names compared without regard to case). ".claude/CLAUDE.md" is handled separately. */
const MARKERS = new Set(['claude.md', 'claude.local.md', 'agents.md', 'agent.md']);
const MAX_UP = 12;
const isNetwork = p => /^(\\\\|\/\/)/.test(p); /* \\server\share, //server/share */
const stripEnd = p => { const r = path.resolve(p), root = path.parse(r).root; return r.length > root.length ? r.replace(/[\\/]+$/, '') : r; };
/* Folders that never count as a project through their instruction files: their instructions apply to everything. Without this limit everything below the home folder would become one project. */
function isBoundary(dir, home) {
  const d = stripEnd(dir); if (path.parse(d).root === d) return true;
  const homes = [home, os.homedir()].filter(h => typeof h === 'string' && h).map(stripEnd); /* the real home folder too: a test home must not let the walk run into the real user's instructions */
  return homes.some(h => [h, path.join(h, '.claude'), path.join(h, '.codex'), path.join(h, '.agents')].some(x => samePath(x, d)));
}
async function isFileEntry(dir, e) {
  if (e.isFile()) return true; if (!e.isSymbolicLink()) return false;
  try { return (await fs.promises.stat(path.join(dir, e.name))).isFile(); } catch { return false; }
}
/* Does the folder itself hold CLAUDE.md, .claude/CLAUDE.md, CLAUDE.local.md, AGENTS.md or AGENT.md? Only looks at names, never reads a file. */
async function hasInstructions(dir) {
  let list; try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of list) {
    const n = e.name.toLowerCase();
    if (MARKERS.has(n) && await isFileEntry(dir, e)) return true;
    if (n === '.claude' && (e.isDirectory() || e.isSymbolicLink())) {
      const inner = path.join(dir, e.name); let l2; try { l2 = await fs.promises.readdir(inner, { withFileTypes: true }); } catch { continue; }
      for (const x of l2) if (x.name.toLowerCase() === 'claude.md' && await isFileEntry(inner, x)) return true;
    }
  }
  return false;
}
/* The nearest folder upwards (the folder itself first, at most 12 levels) with an instruction file. The walk ends at a boundary folder. Null if there is none. */
async function instructionRoot(folder, home) {
  if (typeof folder !== 'string' || !folder || isNetwork(folder)) return null;
  let dir = stripEnd(folder);
  for (let i = 0; i <= MAX_UP; i++) {
    if (isBoundary(dir, home)) return null;
    if (await hasInstructions(dir)) return dir;
    const up = path.dirname(dir); if (up === dir) return null; dir = up;
  }
  return null;
}
/* Project = root of the Git repository; without Git the nearest folder upwards with an instruction file; otherwise the folder itself.
   Inside a Git project the Git root stays the project, even if subfolders have an instruction file of their own. */
async function projectOf(folder, { home = os.homedir() } = {}) {
  const t = (await gitRoot(folder));
  if (!t || (isBoundary(path.resolve(t), home) && !samePath(path.resolve(t), path.resolve(folder)))) return (await instructionRoot(folder, home)) || folder; /* a home folder under Git (dotfiles) must not swallow every project in it */
  const w = path.resolve(t), rel = path.relative(w, folder); if (samePath(w, folder) || (rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))) return w; return folder; /* "..data" is a folder inside the project, only ".." itself or "..\\" leaves it */
}

/* Projects next to the known ones (the direct neighbor folders of each known project, one level, no search of the disk).
   A folder counts with a ".git" or one of the instruction files. At most 200 folders are looked at and 300 ms are spent; the most recently changed come first. Nothing is opened or read. */
async function suggestProjects(known, { home = os.homedir(), maxFolders = 200, ms = 300, max = 8 } = {}) {
  const t0 = Date.now(), found = [], seen = new Set(), parents = new Set(); let looked = 0;
  const key = p => WIN ? stripEnd(p).toLowerCase() : stripEnd(p), usable = k => typeof k === 'string' && k.length < 1000 && path.isAbsolute(k) && !isNetwork(k);
  const list = (Array.isArray(known) ? known.slice(0, 40) : []).filter(usable); for (const k of list) seen.add(key(k));
  for (const k of list) {
    const up = path.dirname(stripEnd(k)); if (path.parse(up).root === up || parents.has(key(up))) continue; parents.add(key(up));
    let names; try { names = await fs.promises.readdir(up, { withFileTypes: true }); } catch { continue; }
    for (const e of names) {
      if (looked >= maxFolders || Date.now() - t0 > ms) break; if (!e.isDirectory()) continue;
      const dir = path.join(up, e.name); looked++;
      if (seen.has(key(dir)) || isBoundary(dir, home)) continue;
      let has = false; try { has = (await fs.promises.readdir(dir)).some(n => n.toLowerCase() === '.git'); } catch { continue; }
      if (!has) has = await hasInstructions(dir);
      if (has) { seen.add(key(dir)); let m = 0; try { m = (await fs.promises.stat(dir)).mtimeMs; } catch {} found.push({ folder: dir, mtime: m }); }
    }
  }
  return found.sort((a, b) => b.mtime - a.mtime).slice(0, max).map(f => f.folder);
}
/* For the automatic picture: the first 8 KB of the project's instruction file, lower case, only handed to the word comparison in the main process, never stored or shown */
const HINT_BYTES = 8192;
async function instructionText(project) {
  for (const rel of ['CLAUDE.md', 'AGENTS.md', 'AGENT.md', '.claude/CLAUDE.md', 'CLAUDE.local.md']) {
    let list; try { list = await fs.promises.readdir(path.join(project, ...rel.split('/').slice(0, -1))); } catch { continue; }
    const name = list.find(n => n.toLowerCase() === rel.split('/').pop().toLowerCase()); if (!name) continue;
    let fh; try {
      fh = await fs.promises.open(path.join(project, ...rel.split('/').slice(0, -1), name), 'r'); const st = await fh.stat(); if (!st.isFile()) continue;
      const buf = Buffer.alloc(Math.min(HINT_BYTES, st.size)), { bytesRead } = await fh.read(buf, 0, buf.length, 0); return buf.subarray(0, bytesRead).toString('utf8').toLowerCase();
    } catch {} finally { try { await fh?.close(); } catch {} }
  }
  return '';
}
module.exports = { checkCwd, projectOf, samePath, instructionRoot, hasInstructions, isBoundary, suggestProjects, instructionText, HINT_BYTES };

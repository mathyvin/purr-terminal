'use strict';
/* The shell reports its folder as OSC 7777;<key>;<path in base64>. The key belongs to this shell only (not the hook token,
   not an environment variable for child processes). Without it no output that ends up in the terminal can fake the folder. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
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
/* Project = root of the Git repository, otherwise the folder itself */
async function projectOf(folder) {
  const t = (await gitRoot(folder)); if (!t) return folder;
  const w = path.resolve(t), rel = path.relative(w, folder); if (samePath(w, folder) || (rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))) return w; return folder; /* "..data" is a folder inside the project, only ".." itself or "..\\" leaves it */
}
module.exports = { checkCwd, projectOf, samePath };

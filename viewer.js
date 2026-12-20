'use strict';
/* The viewer for Markdown files and pictures: which names from a terminal are such files, and reading them.
   Only the main process touches the disk. Nothing is executed, only files with one of the extensions below are served. */
const fs = require('node:fs');
const path = require('node:path');

const MARKDOWN = new Set(['md', 'markdown']);
const PICTURES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif' };
const MAX_TEXT = 2 * 1024 * 1024, MAX_PICTURE = 30 * 1024 * 1024, MAX_NAME = 400;
const extOf = f => path.extname(f).slice(1).toLowerCase();
const viewable = f => MARKDOWN.has(extOf(f)) || extOf(f) in PICTURES;

/* A name as it stands in the terminal ("docs/plan.md:12", "~/x.png", "C:\a\b.md") and the folders it may be relative to. Returns the full path of an existing file, or null.
   Not served: network paths, device paths, folders, other extensions. */
function resolveName(name, bases, home) {
  if (typeof name !== 'string' || !name || name.length > MAX_NAME || /[\0\r\n]/.test(name)) return null;
  const n = name.replace(/(?::\d+){1,2}$/, ''); /* line and column, as Codex writes them */
  if (!viewable(n) || /^[\\/]{2}/.test(n)) return null;
  const list = /^~[\\/]/.test(n) ? (home ? [path.join(home, n.slice(2))] : []) : path.isAbsolute(n) ? [n] : bases.filter(b => typeof b === 'string' && path.isAbsolute(b)).map(b => path.resolve(b, n));
  for (const f of list) { if (/^[\\/]{2}/.test(f)) continue; try { if (fs.statSync(f).isFile()) return f; } catch {} }
  return null;
}
/* Is the beginning of the bytes the kind of picture the extension promises? (a file named .png that is something else is not shown) */
function pictureMatches(ext, b) {
  const at = (i, s) => b.length >= i + s.length && b.toString('latin1', i, i + s.length) === s;
  switch (ext) {
    case 'png': return at(0, '\x89PNG'); case 'jpg': case 'jpeg': return at(0, '\xff\xd8\xff'); case 'gif': return at(0, 'GIF8');
    case 'webp': return at(0, 'RIFF') && at(8, 'WEBP'); case 'bmp': return at(0, 'BM'); case 'ico': return at(0, '\0\0\x01\0'); case 'avif': return at(4, 'ftyp');
    case 'svg': return /<svg[\s>]/i.test(b.toString('utf8', 0, Math.min(b.length, 4096)));
  }
  return false;
}
/* Reads a file for the viewer: { kind: 'markdown', text } or { kind: 'picture', data } (a data address), always with path, name and time of the last change. */
function readFile(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !viewable(file) || /^[\\/]{2}/.test(file)) return null;
  let st; try { st = fs.statSync(file); } catch { return null; } if (!st.isFile()) return null;
  const ext = extOf(file), base = { path: file, name: path.basename(file), mtime: st.mtimeMs, size: st.size };
  if (MARKDOWN.has(ext)) { if (st.size > MAX_TEXT) return { ...base, kind: 'markdown', tooLarge: true }; try { return { ...base, kind: 'markdown', text: fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '') }; } catch { return null; } }
  if (st.size > MAX_PICTURE) return { ...base, kind: 'picture', tooLarge: true };
  let b; try { b = fs.readFileSync(file); } catch { return null; }
  if (!pictureMatches(ext, b)) return { ...base, kind: 'picture', broken: true };
  return { ...base, kind: 'picture', data: `data:${PICTURES[ext]};base64,${b.toString('base64')}` };
}
const stampOf = file => { if (typeof file !== 'string' || !path.isAbsolute(file) || !viewable(file)) return null; try { return fs.statSync(file).mtimeMs; } catch { return null; } };
module.exports = { resolveName, readFile, stampOf, viewable, pictureMatches };

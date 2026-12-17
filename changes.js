'use strict';
/* Uncommitted changes of a folder: count, file list and patch. Git is only read (see git.js).
   External diff, textconv and filter programs, fsmonitor, submodules and lazy fetching are switched off so that a foreign repository cannot execute anything. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { git, text } = require('./git');

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_NEW = 300, MAX_FILE = 1.5 * 1024 * 1024, MAX_LISTED = 300, MAX_PATCH = 200 * 1024, MAX_SNAPSHOTS = 20, MAX_PER_PANE = 3, MAX_CACHED_FILES = 5000;
const FAILED = Object.freeze({ error: true }), UNREADABLE = Object.freeze({ plus: 0, minus: 0, bin: false, tooBig: false, unreadable: true });

/* A repository's filters (filter.<name>.clean, .smudge, .process) would run when the working copy is compared with HEAD. For every configured filter, whatever configuration it comes from, the command is set to empty for this call (git does not run an empty command).
   Determined anew each time. If that fails (timeout, truncated, error) there is no count: { ok: false }. No match (exit code 1) is not an error. */
async function disableFilters(folder) {
  const r = await git(folder, ['config', '--get-regexp', '-z', '^filter\\..+\\.(clean|smudge|process)$'], { max: 1024 * 1024 });
  if (!r.ok && r.code !== 1) return { ok: false };
  if (!r.ok) return { ok: true, config: [] };
  const config = [];
  for (const entry of text(r.out).split('\0')) { const k = entry.split('\n')[0]; if (/^filter\..+\.(clean|smudge|process)$/i.test(k)) config.push([k, '']); }
  return { ok: true, config };
}

/* Lines and binary detection of a new, untracked file: asynchronous, at most MAX_FILE read, cached by size and modification time.
   Result: { plus, minus, bin, tooBig } or null (gone or a folder) */
const cache = new Map();
async function countFile(full) {
  let fh;
  try {
    const st = await fs.promises.lstat(full); if (st.isDirectory()) return null; if (!st.isFile()) return UNREADABLE; /* link or special file: it exists, its lines are unknown */
    const cached = cache.get(full); if (cached && cached.size === st.size && cached.mtime === st.mtimeMs) return cached.result;
    fh = await fs.promises.open(full, 'r'); const st2 = await fh.stat(); if (!st2.isFile()) return UNREADABLE;
    const head = Buffer.alloc(Math.min(8000, st2.size)), { bytesRead } = await fh.read(head, 0, head.length, 0);
    let result;
    if (head.subarray(0, bytesRead).includes(0)) result = { plus: 0, minus: 0, bin: true, tooBig: false };
    else if (st2.size > MAX_FILE) result = { plus: 0, minus: 0, bin: false, tooBig: true }; /* large text file: lines unknown, but not binary */
    else {
      let n = 0, lastByte = 10, pos = 0; const chunk = Buffer.alloc(64 * 1024);
      for (;;) { const { bytesRead: b } = await fh.read(chunk, 0, chunk.length, pos); if (!b) break; pos += b; for (let i = 0; i < b; i++) if (chunk[i] === 10) n++; lastByte = chunk[b - 1]; if (pos > MAX_FILE) break; }
      if (pos && lastByte !== 10) n++;
      result = { plus: n, minus: 0, bin: false, tooBig: false };
    }
    if (cache.size >= MAX_CACHED_FILES) cache.delete(cache.keys().next().value);
    cache.set(full, { size: st.size, mtime: st.mtimeMs, result }); return result;
  } catch (e) { return e?.code === 'ENOENT' ? null : UNREADABLE; } finally { try { await fh?.close(); } catch {} } /* gone is gone, but a file that cannot be read counts as a file with an unknown number of lines */
}

/* Result: null (no Git or nothing changed), { error: true } (could not be read) or
   { root, base, fileCount, plus, minus, files, atLeast, incomplete }. atLeast: a limit was reached, there are at least this many. incomplete: the list does not show every file. */
async function countChanges(folder) {
  const t = await git(folder, ['rev-parse', '--show-toplevel']);
  if (!t.ok) return t.aborted && !t.missing ? FAILED : null; const root = text(t.out).trim(); if (!root) return null;
  const h = await git(root, ['rev-parse', '--verify', '-q', 'HEAD']); if (!h.ok && h.code !== 1) return FAILED; /* exit code 1: no commit yet */
  const base = h.ok ? 'HEAD' : EMPTY_TREE, f = await disableFilters(root); if (!f.ok) return FAILED;
  const d = await git(root, ['diff', base, '--numstat', '-z', '-M', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty'], { config: f.config }); if (!d.ok) return FAILED;
  const files = [], parts = text(d.out).split('\0');
  for (let i = 0; i < parts.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(parts[i]); if (!m) continue;
    const e = { plus: m[1] === '-' ? 0 : +m[1], minus: m[2] === '-' ? 0 : +m[2], bin: m[1] === '-', isNew: false };
    if (m[3] === '') { e.oldPath = parts[++i]; e.path = parts[++i]; } else e.path = m[3]; /* rename: empty path, then old and new */
    if (e.path) files.push(e);
  }
  const u = await git(root, ['ls-files', '-z', '--others', '--exclude-standard']); if (!u.ok) return FAILED;
  const untracked = text(u.out).split('\0').filter(Boolean); let atLeast = untracked.length > MAX_NEW;
  for (const p of untracked.slice(0, MAX_NEW)) { const counted = await countFile(path.join(root, p)); if (counted) { files.push({ path: p, ...counted, isNew: true }); if (counted.tooBig || counted.unreadable) atLeast = true; } }
  if (!files.length && !atLeast) return null;
  const fileCount = files.length + Math.max(0, untracked.length - MAX_NEW);
  return { root, base, fileCount, plus: files.reduce((s, x) => s + x.plus, 0), minus: files.reduce((s, x) => s + x.minus, 0), files: files.slice(0, MAX_LISTED), atLeast, incomplete: fileCount > Math.min(files.length, MAX_LISTED) };
}

/* Show a new file: only a regular file, never a link, and at most MAX_PATCH bytes are read */
async function newFilePatch(full) {
  let fh;
  try {
    const st = await fs.promises.lstat(full); if (!st.isFile()) return null;
    fh = await fs.promises.open(full, 'r'); const st2 = await fh.stat(); if (!st2.isFile()) return null;
    const b = Buffer.alloc(Math.min(st2.size, MAX_PATCH)), { bytesRead } = await fh.read(b, 0, b.length, 0), counted = text(b.subarray(0, bytesRead)).split('\n'); if (counted.at(-1) === '') counted.pop();
    return { text: `@@ -0,0 +1,${counted.length} @@\n` + counted.map(x => '+' + x).join('\n'), bin: false, truncated: st2.size > MAX_PATCH };
  } catch { return null; } finally { try { await fh?.close(); } catch {} }
}
/* Patch of one listed file as text, truncated for large files */
async function patch(result, file) {
  const e = result?.files?.find(x => x.path === file); if (!e) return null;
  if (e.bin) return { text: '', bin: true, truncated: false };
  if (e.tooBig) return { text: '', bin: false, tooBig: true, truncated: false };
  if (e.unreadable) return { text: '', bin: false, unreadable: true, truncated: false };
  if (e.isNew) return newFilePatch(path.join(result.root, e.path));
  const f = await disableFilters(result.root); if (!f.ok) return null; /* determined anew before every patch, not the old list */
  const r = await git(result.root, ['diff', result.base, '-M', '-U3', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--', ...(e.oldPath ? [e.oldPath] : []), e.path], { max: MAX_PATCH * 2, config: f.config });
  if (!r.ok && !r.tooBig) return null; let t = text(r.out); const truncated = r.tooBig || t.length > MAX_PATCH; if (t.length > MAX_PATCH) t = t.slice(0, MAX_PATCH);
  return { text: t, bin: false, truncated };
}

/* At most one query runs per folder. If another comes in meanwhile, exactly one new one runs afterwards.
   The snapshots (results from which an open changes sheet takes its patches) are limited to MAX_SNAPSHOTS, per pane the newest MAX_PER_PANE stay. */
class Changes {
  constructor() { this.running = new Map(); this.snapshots = new Map(); }
  get(folder) {
    const l = this.running.get(folder); if (l) { l.again = true; return l.p; }
    const e = { again: false };
    e.p = (async () => { let r, n = 0; do { e.again = false; r = await countChanges(folder); } while (e.again && ++n < 2); return r; })().catch(() => FAILED).finally(() => this.running.delete(folder));
    this.running.set(folder, e); return e.p;
  }
  summary(r) { return r ? r.error ? { error: true } : { fileCount: r.fileCount, plus: r.plus, minus: r.minus, ...(r.atLeast ? { atLeast: true } : {}) } : null; }
  /* Keeps the result for a pane and returns the ticket for it. Patches are only handed out for this ticket. */
  remember(id, r) {
    const own = [...this.snapshots].filter(([, v]) => v.id === id); while (own.length >= MAX_PER_PANE) this.snapshots.delete(own.shift()[0]); /* a late answer does not delete a newer ticket, only the oldest ones */
    const ticket = crypto.randomBytes(12).toString('hex'); this.snapshots.set(ticket, { id, result: r });
    while (this.snapshots.size > MAX_SNAPSHOTS) this.snapshots.delete(this.snapshots.keys().next().value);
    return ticket;
  }
  forget(id) { for (const [k, v] of this.snapshots) if (v.id === id) this.snapshots.delete(k); }
  patch(id, ticket, file) { const s = typeof ticket === 'string' ? this.snapshots.get(ticket) : null; return s && s.id === id ? patch(s.result, file) : Promise.resolve(null); }
}
/* Root of a folder's repository or null */
async function gitRoot(folder) { const t = await git(folder, ['rev-parse', '--show-toplevel']); const o = t.ok ? text(t.out).trim() : ''; return o || null; }
module.exports = { Changes, countChanges, patch, gitRoot, countFile, disableFilters };

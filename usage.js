'use strict';
/* Token usage of the last days, counted from the session files of Claude Code (~/.claude/projects/**.jsonl). Main process only, read only.
   From every line only these fields are taken: id, time, model, the four token numbers, whether it was a subagent, and the working folder (of which only
   the last part is shown, as the name of the project). Nothing else of a line is kept, shown or logged: no text, no tool names. Files are read as a stream, line by line,
   and the loop gives way to the rest of the app every few milliseconds. The result per file is remembered (by size and change time). */
const fs = require('node:fs');
const path = require('node:path');
const { priceOf, weigh } = require('./prices');

const DAY = 86400000, MAX_LINE = 8 << 20, SLICE_MS = 8, MAX_FILES = 4000, MAX_DEPTH = 5;
const TOKEN_MAX = 1e9, CLOCK = 300000; /* a clock may be a few minutes ahead */
const num = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), TOKEN_MAX) : 0;
const yieldNow = () => new Promise(r => setImmediate(r));

/* One line of a session file as a small record, or null. Returns { id, t, model, sub, i, o, cw, cw1, cr, fast, cwd }. cw1 is the part of cw that the cache keeps for an hour.
   A line counts if it is an answer of the model (type "assistant") with token numbers. Synthetic answers (errors Claude Code made up itself) do not. */
function parseLine(line) {
  let o; try { o = JSON.parse(line); } catch { return { broken: true }; }
  if (!o || typeof o !== 'object' || o.type !== 'assistant' || o.isApiErrorMessage === true) return null;
  const m = o.message, u = m?.usage; if (!m || typeof m !== 'object' || !u || typeof u !== 'object') return null;
  const t = Date.parse(o.timestamp); if (!Number.isFinite(t)) return null;
  const model = typeof m.model === 'string' ? m.model.replace(/[^\w.:@-]/g, '').slice(0, 60) : ''; if (!model || model.startsWith('synthetic') || model === 'synthetic') return null;
  const i = num(u.input_tokens), out = num(u.output_tokens), cw = num(u.cache_creation_input_tokens), cr = num(u.cache_read_input_tokens); if (i + out + cw + cr === 0) return null;
  const id = typeof m.id === 'string' && m.id.length > 0 && m.id.length <= 200 ? m.id : null;
  return { id, t, model, sub: o.isSidechain === true, i, o: out, cw, cw1: Math.min(num(u.cache_creation?.ephemeral_1h_input_tokens), cw), cr, fast: u.speed === 'fast', cwd: typeof o.cwd === 'string' && o.cwd.length <= 1000 ? o.cwd : '' };
}

/* The last part of a folder path, for the name of a project. Both kinds of separators, no control characters, short. */
function baseName(p) { const t = String(p ?? '').replace(/[\\/]+$/, ''), n = t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1); return n.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60); }

/* Reads one file. cutoff: records older than this (ms) are dropped. flag.cancelled stops it. Returns { records, firstCwd, broken, longLines } or null if cancelled or unreadable. */
async function scanFile(file, cutoff, flag = {}) {
  let stream; const records = []; let firstCwd = '', broken = 0, longLines = 0, buf = '', skipping = false, last = Date.now();
  const take = (line, last = false) => {
    if (!line || !line.includes('"usage"') || !line.includes('"assistant"')) return; /* cheap test first, most lines are not answers */
    const r = parseLine(line); if (!r) return; if (r.broken) { if (!last) broken++; return; } /* the last line may still be being written */
    if (!firstCwd && r.cwd) firstCwd = r.cwd; if (r.t < cutoff) return; delete r.cwd; records.push(r);
  };
  try {
    stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
    for await (let chunk of stream) {
      if (flag.cancelled) { stream.destroy(); return null; }
      if (skipping) { const j = chunk.indexOf('\n'); if (j < 0) continue; chunk = chunk.slice(j + 1); skipping = false; }
      buf += chunk; let pos = 0, j;
      while ((j = buf.indexOf('\n', pos)) >= 0) { take(buf.slice(pos, j)); pos = j + 1; if (Date.now() - last > SLICE_MS) { await yieldNow(); last = Date.now(); if (flag.cancelled) { stream.destroy(); return null; } } }
      buf = buf.slice(pos); if (buf.length > MAX_LINE) { buf = ''; skipping = true; longLines++; } /* not read, but counted and said */
      if (Date.now() - last > SLICE_MS) { await yieldNow(); last = Date.now(); }
    }
    take(buf, true);
  } catch { try { stream?.destroy(); } catch {} return null; }
  return { records, firstCwd, broken, longLines };
}

/* All session files that changed within the window: [{ file, rel, dir, mtimeMs, size }], sorted by relative path. Subfolders (subagents) included. */
async function listFiles(root, cutoff, flag = {}) {
  const out = []; out.capped = false; const walk = async (dir, depth) => {
    let names; try { names = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      if (flag.cancelled) return; if (out.length >= MAX_FILES) { out.capped = true; return; } const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < MAX_DEPTH) await walk(p, depth + 1); continue; }
      if (!e.isFile() || !/\.jsonl$/i.test(e.name)) continue;
      let s; try { s = await fs.promises.stat(p); } catch { continue; } if (s.mtimeMs < cutoff) continue; /* nothing in it can be newer than the window */
      const rel = path.relative(root, p).split(path.sep).join('/'); out.push({ file: p, rel, dir: rel.split('/')[0], mtimeMs: s.mtimeMs, size: s.size });
    }
  };
  await walk(root, 0); return out.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
}

/* Scans the folder (using and filling `cache`, a Map). onProgress(done, total) after every file. Returns { files: [{ dir, rel, scan }], cancelled, missed }. missed: files that could not be read, or were too many. */
async function scanFolder(root, { now = Date.now(), days = 7, cache = new Map(), flag = {}, onProgress } = {}) {
  const cutoff = now - days * DAY, list = await listFiles(root, cutoff, flag), files = []; let done = 0, missed = list.capped ? 1 : 0;
  for (const f of list) {
    if (flag.cancelled) return { files, cancelled: true };
    const c = cache.get(f.file); let scan;
    if (c && c.size === f.size && c.mtimeMs === f.mtimeMs && c.cutoff <= cutoff) scan = c.scan;
    else { scan = await scanFile(f.file, cutoff, flag); if (flag.cancelled) return { files, cancelled: true }; if (scan) cache.set(f.file, { size: f.size, mtimeMs: f.mtimeMs, cutoff, scan }); }
    if (scan) files.push({ dir: f.dir, rel: f.rel, scan }); else missed++; done++; onProgress?.(done, list.length); await yieldNow();
  }
  return { files, cancelled: false, missed };
}

/* Adds up the records of the files. The same answer can stand in several lines (one per block of the answer) and in several files (a resumed or copied
   session repeats its history): every message id counts once. The first place in the order of the file paths decides project and subagent flag,
   the token numbers are the highest seen for that id (a later line of the same answer is the more complete one).
   The shares are weighted by list price (prices.js): a token read from the cache or handled by a small model weighs far less than one written by a large model. */
function aggregate(files, { now = Date.now(), days = 7, missed = 0 } = {}) {
  const cutoff = now - days * DAY, byId = new Map(), noId = []; const cwdVotes = new Map(); let broken = 0, longLines = 0;
  for (const f of files) {
    broken += f.scan.broken; longLines += f.scan.longLines;
    if (f.scan.firstCwd) { const v = cwdVotes.get(f.dir) || new Map(), n = baseName(f.scan.firstCwd); if (n) { v.set(n, (v.get(n) || 0) + 1); cwdVotes.set(f.dir, v); } }
    for (const r of f.scan.records) {
      if (r.t < cutoff || r.t > now + CLOCK) continue;
      const rec = { dir: f.dir, t: r.t, model: r.model, sub: r.sub || /(^|\/)subagents\//.test(f.rel), i: r.i, o: r.o, cw: r.cw, cw1: r.cw1, cr: r.cr, fast: r.fast };
      if (r.id === null) { noId.push(rec); continue; }
      const old = byId.get(r.id); if (!old) byId.set(r.id, rec); else { old.i = Math.max(old.i, rec.i); old.o = Math.max(old.o, rec.o); old.cw = Math.max(old.cw, rec.cw); old.cw1 = Math.max(old.cw1, rec.cw1); old.cr = Math.max(old.cr, rec.cr); }
    }
  }
  const all = [...byId.values(), ...noId], tot = r => r.i + r.o + r.cw + r.cr;
  const sum = (list, f) => list.reduce((s, r) => s + f(r), 0), total = sum(all, tot); for (const r of all) r.w = weigh(r); const weight = sum(all, r => r.w);
  const nameOf = dir => { const v = cwdVotes.get(dir); if (!v) return dir.split('-').filter(Boolean).pop() || ''; return [...v.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]; };
  const group = (key, label) => { const m = new Map(); for (const r of all) { const k = key(r); const g = m.get(k) || { tokens: 0, w: 0 }; g.tokens += tot(r); g.w += r.w; m.set(k, g); } return [...m.entries()].sort((a, b) => b[1].w - a[1].w || (a[0] < b[0] ? -1 : 1)).map(([k, g]) => ({ name: label(k), tokens: g.tokens, share: weight ? g.w / weight : 0 })); };
  const input = sum(all, r => r.i + r.cw + r.cr), reads = sum(all, r => r.cr), subs = all.filter(r => r.sub), modelName = r => r.model.replace(/-\d{8}$/, '');
  return {
    days, messages: all.length, tokens: total, input, output: sum(all, r => r.o), cacheRead: reads, cacheWrite: sum(all, r => r.cw),
    cacheShare: input ? reads / input : null, subagentTokens: sum(subs, tot), subagentShare: weight ? sum(subs, r => r.w) / weight : 0,
    unpriced: [...new Set(all.filter(r => !priceOf(r.model).known).map(modelName))], /* models without a price of their own, weighed like the newest of their family */
    byProject: group(r => r.dir, nameOf), byModel: group(modelName, k => k),
    skippedLines: broken, longLines, missed, files: files.length
  };
}

/* Everything in one go: scan and add up. */
async function countUsage(root, opts = {}) { const r = await scanFolder(root, opts); if (r.cancelled) return { cancelled: true }; return { cancelled: false, ...aggregate(r.files, { ...opts, missed: r.missed }) }; }

module.exports = { parseLine, baseName, scanFile, listFiles, scanFolder, aggregate, countUsage, DAY };

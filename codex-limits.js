'use strict';
/* Usage limits of Codex, read from the newest `rate_limits` of the session files (CODEX_HOME or ~/.codex, folder "sessions").
   Only the end of the newest files is read, and from a line only the numbers of `rate_limits`. Nothing of a conversation is taken over, kept or logged.
   config.toml and auth.json are never opened. The period of a window comes from the data (window_minutes), it is not assumed.
   Read only. The functions that read take a folder, so tests use their own invented one. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TAIL_BYTES = 512 * 1024, MAX_FILES_READ = 3, MAX_FILES_LISTED = 5000, MAX_LINE = 100 * 1024, MAX_DEPTH = 5;
const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b ? v : null;

/* One window of the report: { pct, minutes, resets } (resets in seconds since 1970) or null */
function windowOf(w, at) {
  if (!w || typeof w !== 'object') return null;
  const pct = num(w.used_percent, 0, 100), minutes = num(w.window_minutes, 1, 60 * 24 * 40);
  let resets = num(w.resets_at, 1e9, 4e9); if (resets === null && at) { const s = num(w.resets_in_seconds, 0, 60 * 86400 * 40); if (s !== null) resets = Math.floor(at / 1000 + s); }
  if (pct === null || minutes === null || resets === null) return null;
  return { pct, minutes: Math.round(minutes), resets: Math.floor(resets) };
}
/* One line of a session file -> { at, windows } or null. Only lines of type token_count with rate_limits count, the rest is not looked at. */
function parseLine(line) {
  if (typeof line !== 'string' || line.length > MAX_LINE || !line.includes('"rate_limits"')) return null;
  let o; try { o = JSON.parse(line); } catch { return null; }
  const p = o && typeof o === 'object' ? o.payload : null; if (!p || typeof p !== 'object' || p.type !== 'token_count') return null;
  const rl = p.rate_limits; if (!rl || typeof rl !== 'object' || (rl.limit_id != null && rl.limit_id !== 'codex')) return null;
  const at = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN, when = Number.isFinite(at) ? at : null;
  const windows = ['primary', 'secondary'].map(k => windowOf(rl[k], when)).filter(Boolean);
  return windows.length ? { at: when, windows } : null;
}
/* The newest report in a text (lines separated by line breaks). A newer time wins; without a time the later line wins. A broken line is skipped. */
function latestIn(text, fallbackAt = 0) {
  let best = null;
  for (const line of String(text).split('\n')) {
    const r = parseLine(line); if (!r) continue; const at = r.at ?? fallbackAt;
    if (!best || at >= best.at) best = { at, windows: r.windows };
  }
  return best;
}
/* All session files (path and change time), without following links. Bounded in depth and number. */
async function listFiles(base) {
  const out = [];
  async function walk(dir, depth) {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES_LISTED) return;
    let list; try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    list.sort((x, y) => x.name < y.name ? 1 : -1); /* the folders are named by date: the newest first, so that the limit only cuts off old ones */
    for (const e of list) {
      if (out.length >= MAX_FILES_LISTED) return; const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) { try { out.push({ file: p, mtime: (await fs.promises.stat(p)).mtimeMs }); } catch {} }
    }
  }
  await walk(base, 0); return out.sort((a, b) => b.mtime - a.mtime);
}
/* The end of a file as text (the first, probably cut line is dropped unless the whole file was read) */
async function tailOf(file) {
  let fh; try {
    fh = await fs.promises.open(file, 'r'); const st = await fh.stat(), n = Math.min(st.size, TAIL_BYTES), buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, st.size - n); let t = buf.subarray(0, bytesRead).toString('utf8');
    if (st.size > n) { const i = t.indexOf('\n'); t = i < 0 ? '' : t.slice(i + 1); } return t;
  } catch { return ''; } finally { try { await fh?.close(); } catch {} }
}
const codexHome = (home = os.homedir(), env = process.env) => env.CODEX_HOME || path.join(home, '.codex');
/* The newest report of Codex: { at, windows: [{ pct, minutes, resets }] } or null. A file without a report does not stop the search: the next newest is tried. */
async function readCodexLimits({ home, env, base } = {}) {
  const dir = base || path.join(codexHome(home, env), 'sessions'), files = await listFiles(dir); let best = null;
  for (const f of files.slice(0, MAX_FILES_READ)) {
    const r = latestIn(await tailOf(f.file), f.mtime); if (r && (!best || r.at > best.at)) best = r;
  }
  return best;
}
/* Names the period from its length: 300 minutes -> { kind: 'hours', n: 5 }, 10080 -> { kind: 'week' }, otherwise hours up to two days or days */
function windowKind(minutes) {
  if (minutes === 10080) return { kind: 'week' };
  if (minutes <= 2 * 24 * 60) return { kind: 'hours', n: Math.max(1, Math.round(minutes / 60)) };
  return { kind: 'days', n: Math.round(minutes / 1440) };
}
module.exports = { readCodexLimits, parseLine, latestIn, listFiles, tailOf, windowKind, codexHome, TAIL_BYTES };

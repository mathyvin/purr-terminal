'use strict';
/* Continuing the last session and the approval mode of a window. Main process only.
   Everything that ends up in a command line is decided here from a fixed list or a strict pattern, never taken as text from the interface, a hook or a file. */
const { PROGRAMS, PROGRAM_IDS, isProgram, modesOf } = require('./ui/programs.js');
const { BEHAVIOR, sessionId } = require('./programs');

/* The names of the modes are ours, their arguments are fixed (ui/programs.js) */
const MODES = Object.fromEntries(PROGRAM_IDS.filter(k => PROGRAMS[k].modes).map(k => [k, PROGRAMS[k].modes])), modeNames = modesOf;
/* An unknown or missing mode, or one that the kind does not have, is "normal". Never a stronger one. */
const modeKey = (kind, mode) => typeof mode === 'string' && Object.hasOwn(MODES, kind) && Object.hasOwn(MODES[kind], mode) ? mode : 'normal';
const modeArgs = (kind, mode) => [...(MODES[kind]?.[modeKey(kind, mode)] || [])];
/* The arguments that start a session: continuing (only the program and the id, no mode) or a new one (mode from the list). */
function launchArgs({ kind, mode, session }) {
  if (!isProgram(kind)) return [];
  if (session !== undefined && !sessionId(session, kind)) throw new Error('not a session id'); /* a bad id is an error, never a silent fall back to a mode */
  const id = sessionId(session, kind), args = id ? BEHAVIOR[kind].resume(id) : modeArgs(kind, mode);
  for (const a of args) if (!SAFE_ARG.test(a)) throw new Error('unsafe argument');
  return args;
}
const SAFE_ARG = /^[A-Za-z0-9_-]{1,44}$/;

/* The mode a running Claude reports in its hooks (field permission_mode). Only these words pass. */
const REAL_MODES = ['default', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'];
const realMode = v => typeof v === 'string' && REAL_MODES.includes(v) ? v : null;

/* ---------- Is the session still there? ---------- */
/* null (not known) counts as there: then the program says itself if it is gone */
const sessionExists = (kind, id, { home, env }) => isProgram(kind) && !!sessionId(id, kind) && BEHAVIOR[kind].has(sessionId(id), home, env) !== false;

/* Up to 0.5.14 a session was saved under the kind of its window, also if the other program ran there. Its file shows whose it is. The kind changes only if it is surely not there and surely here. */
function trueKind(e, { home, env }) { const id = sessionId(e.session); if (!id || !['claude', 'codex'].includes(e.kind)) return e.kind; const c = () => BEHAVIOR.claude.has(id, home, env), x = () => BEHAVIOR.codex.has(id, home, env); return e.kind === 'claude' ? c() === false && x() === true ? 'codex' : 'claude' : x() === false && c() === true ? 'claude' : 'codex'; }

/* ---------- The memory: per window the last session ---------- */
const PANE = /^w\d{1,6}$/, MAX_AGE = 30 * 86400000, MAX_ENTRIES = 60;
/* Takes a saved entry only if every field is as expected. Nothing of a prompt is in it: kind, id, folder and time. */
function checkEntry(e, now = Date.now()) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const session = isProgram(e.kind) ? sessionId(e.session, e.kind) : null, at = e.at;
  if (!session || typeof e.folder !== 'string' || !e.folder || e.folder.length > 1000 || /[\u0000-\u001f]/.test(e.folder)) return null;
  if (!Number.isFinite(at) || !Number.isInteger(at) || at < 1e12 || at > now + 60000 || now - at > MAX_AGE) return null;
  return { kind: e.kind, session, folder: e.folder, at };
}
const MAX_CLOSED = 10;
/* The own name of a window, as it is saved with a closed one. The topic is never saved, it comes from what the user wrote. */
const checkName = v => typeof v === 'string' && v.length <= 60 && !/[\u0000-\u001f\u007f]/.test(v) ? v : '';
class SessionMemory {
  constructor({ load, save, now = () => Date.now() }) {
    this.saveTo = save; this.now = now; this.panes = new Map(); this.timer = null; this.dirty = false;
    this.closed = []; this.lastKey = 0; /* windows closed on purpose, newest first. The interface only knows the key, a number of this run. */
    let raw = null; try { raw = load(); } catch {}
    if (raw && typeof raw === 'object' && raw.v === 1 && raw.panes && typeof raw.panes === 'object' && !Array.isArray(raw.panes)) {
      for (const [id, e] of Object.entries(raw.panes).slice(0, 500)) { const c = PANE.test(id) ? checkEntry(e, now()) : null; if (c) this.panes.set(id, c); }
    }
    if (raw && typeof raw === 'object' && raw.v === 1 && Array.isArray(raw.closed)) for (const e of raw.closed.slice(0, MAX_CLOSED)) { const c = checkEntry(e, now()); if (c && !this.closed.some(x => x.session === c.session)) this.closed.push({ ...c, label: checkName(e.label), topic: '', key: ++this.lastKey }); }
    this.trim();
  }
  /* Once at the start: put wrong kinds right (kindOf looks into the files) */
  repair(kindOf) { let n = 0; for (const e of [...this.panes.values(), ...this.closed]) { let k = e.kind; try { k = kindOf(e); } catch {} if (k !== e.kind && isProgram(k) && sessionId(e.session, k)) { e.kind = k; n++; } } if (n) this.flush(); return n; }
  get(id) { return this.panes.get(id) || null; }
  /* A window reported a session. The same session only refreshes the time (and the file is written later, at most every 5 s). */
  note(id, kind, session, folder) {
    const sid = isProgram(kind) ? sessionId(session, kind) : null; if (!PANE.test(id) || !sid || typeof folder !== 'string' || !folder) return;
    const old = this.panes.get(id), next = checkEntry({ kind, session: sid, folder, at: this.now() }, this.now()); if (!next) return;
    this.panes.set(id, next); this.trim(); this.closed = this.closed.filter(e => e.session !== sid); /* open again, by whatever way */
    if (!old || old.session !== sid || old.folder !== folder || old.kind !== kind) this.flush(); else this.later();
  }
  /* The window is closed on purpose: its session moves to the closed ones */
  close(id, { label, topic } = {}) {
    const e = this.panes.get(id); if (!e) return; this.panes.delete(id);
    if (![...this.panes.values()].some(x => x.session === e.session)) this.closed = [{ ...e, at: this.now(), label: checkName(label), topic: checkName(topic), key: ++this.lastKey }, ...this.closed.filter(x => x.session !== e.session)].slice(0, MAX_CLOSED);
    this.flush();
  }
  closedEntry(key) { return this.closed.find(e => e.key === key) || null; }
  /* A closed session runs in a window again */
  reopened(id, key) { const e = this.closedEntry(key); if (!e || !PANE.test(id)) return; this.closed = this.closed.filter(x => x !== e); this.panes.set(id, { kind: e.kind, session: e.session, folder: e.folder, at: this.now() }); this.trim(); this.flush(); }
  forget(id) { if (this.panes.delete(id)) this.flush(); }
  trim() { if (this.panes.size > MAX_ENTRIES) for (const [id] of [...this.panes].sort((a, b) => a[1].at - b[1].at).slice(0, this.panes.size - MAX_ENTRIES)) this.panes.delete(id); }
  later() { this.dirty = true; if (!this.timer) { this.timer = setTimeout(() => { this.timer = null; if (this.dirty) this.flush(); }, 5000); this.timer.unref?.(); } }
  flush() { clearTimeout(this.timer); this.timer = null; this.dirty = false; try { this.saveTo({ v: 1, panes: Object.fromEntries(this.panes), closed: this.closed.map(({ kind, session, folder, at, label }) => ({ kind, session, folder, at, ...(label ? { label } : {}) })) }); } catch {} }
}

module.exports = { sessionId, MODES, modeNames, modeKey, modeArgs, launchArgs, REAL_MODES, realMode, sessionExists, trueKind, checkEntry, SessionMemory, SAFE_ARG };

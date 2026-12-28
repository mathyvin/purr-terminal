'use strict';
/* What the program in a window has been doing since its task began: tool calls, failures, repetitions, the last sign of life. Main process only, fed by hooks.js, read by teamwork.js.
   It also looks when a file in the folder of the window changed last: a program can be busy for hours with ever new attempts, without one repeated call and without a result (seen in a real night).
   Kept are the names of the tools and a hash of what they were given, never the content. It only observes: nothing is stopped or written from here. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const RECENT = 30, MODEL_WAIT = 30 /* minutes: reading a long prompt is no standstill */, MAX_RUNNING = 50;
const nameOf = t => typeof t === 'string' ? t.replace(/[^\w.:-]/g, '').slice(0, 80) : '', idOf = t => typeof t === 'string' && t.length < 200 ? t : '';
const keyOf = d => { let s = ''; try { s = JSON.stringify(d.tool_input ?? null); } catch {} return nameOf(d.tool_name) + '|' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 16); };
const fresh = now => ({ since: now, last: now, calls: 0, failed: 0, row: 0, rowFrom: 0, recent: [], running: new Map(), hints: 0, waiting: 0, modelErrors: 0, modelRow: 0, modelError: '', brokeAt: 0, tokens: null, fileAt: 0, lookedAt: 0, looking: false });
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv']), MAX_FILES = 20000;
/* The time of the newest file below a folder. Only names and times are read, links are not followed. Null: too many files or unreadable, then nothing is claimed. */
async function newestFile(folder, max = MAX_FILES) {
  let best = 0, n = 0; const open = [folder];
  try {
    while (open.length) {
      const dir = open.pop(); let list; try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (dir === folder || e.code !== 'ENOENT') throw e; continue; } /* the result could be in a folder that cannot be read */
      if ((n += list.length) > max) return null; for (const e of list) if (e.isDirectory() && !SKIP.has(e.name)) open.push(path.join(dir, e.name));
      const files = list.filter(e => e.isFile()); for (let i = 0; i < files.length; i += 64) for (const t of await Promise.all(files.slice(i, i + 64).map(e => fs.promises.stat(path.join(dir, e.name)).then(s => s.mtimeMs, () => 0)))) if (t > best && t < Date.now() + 60000) best = t; /* a file with a time in the future would hide every standstill */
    }
    return best;
  } catch { return null; }
}

class Watch {
  constructor(now = () => Date.now()) { this.now = now; this.all = new Map(); }
  forget(id) { this.all.delete(id); }
  of(id) { return this.all.get(id) || null; }
  /* working: was the program working before this event? Then a text of the user or a hint is not a new task, but it does end a series: with the new information the same call can make sense again. */
  note(id, event, d = {}, working = false) {
    const now = this.now(); let w = this.all.get(id);
    if (event === 'SessionEnd') return this.forget(id); if (event === 'StatusLine') return; /* comes without any work too */
    if (event === 'UserPromptSubmit' && !working || !w) { if (event !== 'UserPromptSubmit' && !working) return; const old = w; this.all.set(id, w = fresh(now)); if (old?.brokeAt && now - old.brokeAt < 120000) Object.assign(w, { modelErrors: old.modelErrors, modelError: old.modelError, brokeAt: old.brokeAt }); /* OpenCode can go on by itself at once after an error (a background command that ended), then nobody would hear of it */ }
    w.last = now; if (event === 'UserPromptSubmit' || event === 'Inbox') { w.row = 0; w.recent = []; w.hints++; return; }
    if (event === 'Alive') { if (d.call === 'waiting') w.waiting = now; else if (d.call === 'answering') w.waiting = 0; if (Number.isInteger(d.tokens) && d.tokens >= 0 && d.tokens < 1e9) { w.tokens = d.tokens; w.modelRow = 0; } return; }
    if (event === 'ModelError') { w.modelErrors++; w.modelRow++; w.modelError = nameOf(d.kind) || 'unknown'; return; }
    if ((event === 'Stop' || event === 'StopFailure' || event === 'Interrupt') && !d.agent_id) { w.running.clear(); w.waiting = 0; if (event === 'StopFailure' && w.modelRow) w.brokeAt = now; return; }
    /* OpenCode: the plugin names the phase and sends a hash. Claude Code and Codex: the hooks before and after a tool. */
    const phase = event === 'Tool' ? d.phase : { PreToolUse: 'called', PostToolUse: 'done', PostToolUseFailure: 'failed' }[event], name = nameOf(d.tool_name); if (!phase || !name) return;
    const k = event === 'Tool' ? name + '|' + nameOf(d.key) : keyOf(d), call = idOf(d.call_id || d.tool_use_id) || k;
    if (phase === 'called') { w.calls++; const c = { k, name, since: now, failed: false, hints: w.hints }; w.recent.push(c); if (w.recent.length > RECENT) w.recent.shift(); w.running.set(call, c); if (w.running.size > MAX_RUNNING) w.running.delete(w.running.keys().next().value); return; }
    const c = w.running.get(call); if (!c) return; w.running.delete(call); /* an approval also ends with PostToolUse, without a call */
    if (phase === 'failed') { c.failed = true; w.failed++; if (c.hints === w.hints && !w.row++) w.rowFrom = w.calls; } else if (phase === 'done' && c.hints === w.hints) w.row = 0; /* a call from before the hint says nothing about what came after it */
  }
  /* When the last result was there: the newest file, or the start of the task */
  async lookForFiles(id, folder) { const w = this.of(id); if (!w || w.looking || !folder) return; w.looking = true; const t = await newestFile(folder); w.looking = false; w.lookedAt = this.now(); w.fileAt = t; }
  quietSince(w) { return Math.max(w.since, Math.min(w.fileAt || 0, this.now())); } /* a file can carry a time of tomorrow */
  /* The call that came most often lately. Not only one after the other: a loop often has two or three steps. */
  repeated(w) { const n = new Map(); let best = null; for (const c of w.recent) { const x = n.get(c.k) || { k: c.k, name: c.name, times: 0 }; x.times++; n.set(c.k, x); if (!best || x.times > best.times) best = x; } return best && best.times > 1 ? best : null; }
  /* In whole seconds, for the program that asks */
  status(id) {
    const w = this.of(id); if (!w) return null; const now = this.now(), s = t => Math.max(0, Math.round((now - t) / 1000)), r = this.repeated(w), run = [...w.running.values()].map(c => ({ tool: c.name, seconds: s(c.since) }));
    return { seconds_since_task: s(w.since), seconds_since_last_activity: s(w.last), tool_calls: w.calls, failed_calls: w.failed, failures_in_a_row: w.row, ...(w.modelErrors ? { model_errors: w.modelErrors, last_model_error: w.modelError } : {}), ...(w.waiting ? { waiting_for_model_seconds: s(w.waiting) } : {}), last_tools: w.recent.slice(-5).map(c => c.name + (c.failed ? ' (failed)' : '')), ...(run.length ? { running_tools: run.slice(0, 5) } : {}), ...(r ? { most_repeated_call: { tool: r.name, times: r.times, of_last: w.recent.length } } : {}), ...(w.fileAt ? { seconds_since_file_change: s(Math.min(w.fileAt, now)) } : {}), ...(w.tokens !== null ? { context_tokens: w.tokens } : {}) };
  }
  /* What is worth a look, or null. key: the same thing is told once, not at every call. minute: shorter in tests. */
  trouble(id, { idle, failures, repeats, checkIn, result = 0 }, told, minute = 60000) {
    const w = this.of(id); if (!w) return null; const now = this.now(), r = this.repeated(w), list = [];
    if (w.row >= failures) list.push({ event: 'failures', key: `f${w.rowFrom}:${Math.floor(w.row / failures)}` });
    if (r && r.times >= repeats) list.push({ event: 'repeating', key: `r${r.k}:${Math.floor(w.calls / RECENT)}` });
    if (w.brokeAt || w.modelRow >= 3) list.push({ event: 'model_error', key: w.brokeAt ? `m${w.brokeAt}` : `m${w.modelErrors - w.modelRow}:${Math.floor(w.modelRow / 3)}` });
    if (now - w.last >= (w.waiting ? Math.max(idle, MODEL_WAIT) : idle) * minute) list.push({ event: 'no_activity', key: `i${w.last}` });
    if (result && w.fileAt !== null) { const q = this.quietSince(w), n = Math.floor((w.lookedAt - q) / (result * minute)); if (n >= 1) list.push({ event: 'no_result', key: `n${q}:${n}` }); }
    if (checkIn && now - w.since >= checkIn * minute) list.push({ event: 'check_in', key: `c${Math.floor((now - w.since) / (checkIn * minute))}` });
    return list.find(x => !told.has(w.since + x.key)) ? (x => ({ event: x.event, key: w.since + x.key }))(list.find(x => !told.has(w.since + x.key))) : null;
  }
}
module.exports = { newestFile, Watch };

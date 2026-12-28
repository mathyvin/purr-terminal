'use strict';
/* What the program in a window has been doing since its task began: tool calls, failures, repetitions, the last sign of life. Main process only, fed by hooks.js, read by teamwork.js.
   Kept are the names of the tools and a hash of what they were given, never the content. It only observes: nothing is stopped or written from here. */
const crypto = require('node:crypto');
const RECENT = 30, MAX_RUNNING = 50;
const nameOf = t => typeof t === 'string' ? t.replace(/[^\w.:-]/g, '').slice(0, 80) : '', idOf = t => typeof t === 'string' && t.length < 200 ? t : '';
const keyOf = d => { let s = ''; try { s = JSON.stringify(d.tool_input ?? null); } catch {} return nameOf(d.tool_name) + '|' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 16); };
const fresh = now => ({ since: now, last: now, calls: 0, failed: 0, row: 0, rowFrom: 0, recent: [], running: new Map(), tokens: null });

class Watch {
  constructor(now = () => Date.now()) { this.now = now; this.all = new Map(); }
  forget(id) { this.all.delete(id); }
  of(id) { return this.all.get(id) || null; }
  /* working: was the program working before this event? Then a text of the user or a hint is not a new task, but it does end a series: with the new information the same call can make sense again. */
  note(id, event, d = {}, working = false) {
    const now = this.now(); let w = this.all.get(id);
    if (event === 'SessionEnd') return this.forget(id); if (event === 'StatusLine') return; /* comes without any work too */
    if (event === 'UserPromptSubmit' && !working || !w) { if (event !== 'UserPromptSubmit' && !working) return; this.all.set(id, w = fresh(now)); }
    w.last = now; if (event === 'UserPromptSubmit' || event === 'Inbox') { w.row = 0; w.recent = []; return; }
    if (event === 'Alive') { if (Number.isInteger(d.tokens) && d.tokens >= 0 && d.tokens < 1e9) w.tokens = d.tokens; return; }
    if ((event === 'Stop' || event === 'StopFailure' || event === 'Interrupt') && !d.agent_id) { w.running.clear(); return; }
    /* OpenCode: the plugin names the phase and sends a hash. Claude Code and Codex: the hooks before and after a tool. */
    const phase = event === 'Tool' ? d.phase : { PreToolUse: 'called', PostToolUse: 'done', PostToolUseFailure: 'failed' }[event], name = nameOf(d.tool_name); if (!phase || !name) return;
    const k = event === 'Tool' ? name + '|' + nameOf(d.key) : keyOf(d), call = idOf(d.call_id || d.tool_use_id) || k;
    if (phase === 'called') { w.calls++; const c = { k, name, since: now, failed: false }; w.recent.push(c); if (w.recent.length > RECENT) w.recent.shift(); w.running.set(call, c); if (w.running.size > MAX_RUNNING) w.running.delete(w.running.keys().next().value); return; }
    const c = w.running.get(call); if (!c) return; w.running.delete(call); /* an approval also ends with PostToolUse, without a call */
    if (phase === 'failed') { c.failed = true; w.failed++; if (!w.row++) w.rowFrom = w.calls; } else if (phase === 'done') w.row = 0;
  }
  /* The call that came most often lately. Not only one after the other: a loop often has two or three steps. */
  repeated(w) { const n = new Map(); let best = null; for (const c of w.recent) { const x = n.get(c.k) || { k: c.k, name: c.name, times: 0 }; x.times++; n.set(c.k, x); if (!best || x.times > best.times) best = x; } return best && best.times > 1 ? best : null; }
  /* In whole seconds, for the program that asks */
  status(id) {
    const w = this.of(id); if (!w) return null; const now = this.now(), s = t => Math.max(0, Math.round((now - t) / 1000)), r = this.repeated(w), run = [...w.running.values()].map(c => ({ tool: c.name, seconds: s(c.since) }));
    return { seconds_since_task: s(w.since), seconds_since_last_activity: s(w.last), tool_calls: w.calls, failed_calls: w.failed, failures_in_a_row: w.row, last_tools: w.recent.slice(-5).map(c => c.name + (c.failed ? ' (failed)' : '')), ...(run.length ? { running_tools: run.slice(0, 5) } : {}), ...(r ? { most_repeated_call: { tool: r.name, times: r.times, of_last: w.recent.length } } : {}), ...(w.tokens !== null ? { context_tokens: w.tokens } : {}) };
  }
  /* What is worth a look, or null. key: the same thing is told once, not at every call. minute: shorter in tests. */
  trouble(id, { idle, failures, repeats, checkIn }, told, minute = 60000) {
    const w = this.of(id); if (!w) return null; const now = this.now(), r = this.repeated(w), list = [];
    if (w.row >= failures) list.push({ event: 'failures', key: `f${w.rowFrom}:${Math.floor(w.row / failures)}` });
    if (r && r.times >= repeats) list.push({ event: 'repeating', key: `r${r.k}:${Math.floor(w.calls / RECENT)}` });
    if (now - w.last >= idle * minute) list.push({ event: 'no_activity', key: `i${w.last}` });
    if (checkIn && now - w.since >= checkIn * minute) list.push({ event: 'check_in', key: `c${Math.floor((now - w.since) / (checkIn * minute))}` });
    return list.find(x => !told.has(w.since + x.key)) ? (x => ({ event: x.event, key: w.since + x.key }))(list.find(x => !told.has(w.since + x.key))) : null;
  }
}
module.exports = { Watch };

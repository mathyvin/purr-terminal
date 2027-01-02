'use strict';
/* Receives the Claude Code hooks: local HTTP server, one settings file and one token per pane, state machine.
   The server always answers at once with an empty 200, so Claude never waits and never gets a decision from us. */
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { findStatusLine, gitBash } = require('./statusline');
const { sessionId, realMode } = require('./resume');
const { openCodeConfig } = require('./opencode');
const { firstState, isProgram } = require('./ui/programs.js');
const { GROK_EVENTS } = require('./grok');
const { BEHAVIOR, programNamed } = require('./programs');
const { cleanAnswer } = require('./teamwork');
const { Watch } = require('./watch');
const { claudeConfig, codexArg, ALLOW } = require('./control');

/* According to the docs SessionStart has no HTTP hooks, that is why it is missing here. */
const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'Notification',
  'Stop', 'StopFailure', 'Interrupt', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
/* Codex also reports SessionStart (only through codex-hook.js; Claude Code has no such hook for us) */
const ACCEPTED = [...EVENTS, 'SessionStart', 'Inbox', 'Tool', 'Alive', 'ModelError']; /* only from our OpenCode plugin. Inbox: it has taken a text, also while it works. Tool, Alive, ModelError: for watch.js, they change no state */
const MAX_BODY = 1024 * 1024;
const NOTIFY_CALLS = new Set(['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog']);

/* A Codex or OpenCode window starts as 'unknown': until the first report arrives we cannot know (the user may not have trusted the hooks yet), and 'ready' would be a guess. */
const initialState = (kind = 'claude') => ({ state: firstState(kind), since: Date.now(), agents: [], pending: [], mode: null }); /* mode: the approval mode the program reported last (permission_mode), null as long as none was reported */
const isText = v => typeof v === 'string' && v.length > 0 && v.length < 200;
const agentOf = d => isText(d.agent_id) ? d.agent_id : '';
/* PermissionRequest has no tool_use_id. Events that belong together are recognized by agent, tool and input. The whole input goes into the key (as a hash), not just its beginning. */
function requestKey(d) {
  let input = ''; try { input = crypto.createHash('sha256').update(JSON.stringify(d.tool_input ?? null) ?? 'null').digest('hex'); } catch {}
  return agentOf(d) + '|' + (isText(d.tool_name) ? d.tool_name : '') + '|' + input;
}

/* Pure mapping event -> state, separate from the server so it can be tested on its own.
   Pending approvals are kept in a list: only when none is left does "waiting" become "working" again. */
function transition(prev, event, data = {}, now = Date.now()) {
  const f = { ...prev, agents: [...prev.agents], pending: [...prev.pending] }, agent = agentOf(data);
  const setState = z => { if (f.state !== z) { f.state = z; f.since = now; } };
  /* An event from a subagent only clears that agent's approvals */
  const settle = z => { f.pending = agent ? f.pending.filter(o => o.agent !== agent) : []; setState(f.pending.length ? 'waiting' : z); };
  switch (event) {
    case 'UserPromptSubmit': settle('working'); break;
    case 'PreToolUse': if (!f.pending.length) setState('working'); break; /* it fires before the approval, after that it must not overwrite it */
    case 'PostToolUse': case 'PostToolUseFailure': { const i = f.pending.findIndex(o => o.k === requestKey(data)); if (i >= 0) f.pending.splice(i, 1); if (!f.pending.length) setState('working'); break; }
    case 'PermissionRequest': { /* identical parallel requests count separately, a provisional entry from Notification is replaced */
      const v = f.pending.findIndex(o => o.provisional); if (v >= 0) f.pending.splice(v, 1);
      f.pending.push({ k: requestKey(data), agent }); setState('waiting'); break; }
    case 'Notification': if (NOTIFY_CALLS.has(data.notification_type)) { if (!f.pending.length || data.each) f.pending.push({ k: 'n:' + data.notification_type + (data.each || ''), agent: '', provisional: true }); setState('waiting'); } break;
    case 'Stop': settle('done'); break;
    case 'StopFailure': settle(data.error === 'rate_limit' ? 'limit' : 'error'); break; /* usage limit reached, ends with the next UserPromptSubmit */
    case 'Interrupt': settle('ready'); break;
    case 'SubagentStart': if (isText(data.agent_id) && !f.agents.includes(data.agent_id)) f.agents.push(data.agent_id); break;
    case 'SubagentStop': { /* this agent's pending approvals are settled too */
      const i = isText(data.agent_id) ? f.agents.indexOf(data.agent_id) : -1; if (i >= 0) f.agents.splice(i, 1);
      if (agent) { const n = f.pending.length; f.pending = f.pending.filter(o => o.agent !== agent); if (n && !f.pending.length && f.state === 'waiting') setState('working'); }
      break; }
    case 'SessionEnd': f.pending = []; f.agents = []; setState('ready'); break;
    case 'SessionStart': break;
    case 'Tool': case 'Alive': case 'ModelError': return f;
  }
  if (f.state === 'unknown') setState('ready'); /* any report proves that the hooks arrive */
  return f;
}
/* Approvals that come only as notifications do not say for which tool. Each belongs to a tool that has begun and not ended, so there are never more open ones than running tools. */
function settleNotices(f, running) { /* not while a tool is missing in the count (blind) */ if (f.pending.length <= running) return; f.pending.splice(0, f.pending.length - running); if (!f.pending.length && f.state === 'waiting') { f.state = 'working'; f.since = Date.now(); } }
/* Checks the status line report. Nothing of it is passed on unchecked, nonsense becomes null. */
const intIn = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= a && v <= b ? v : null;
const percent = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
const HORIZON = { fiveHour: 12 * 3600, week: 9 * 86400 };
function checkLimit(l, kind, now) {
  if (!l || typeof l !== 'object') return null; const pct = percent(l.pct), r = typeof l.resets === 'number' && Number.isFinite(l.resets) ? Math.floor(l.resets) : null;
  const s = Math.floor(now / 1000); if (pct === null || r === null || r < s - 86400 || r > s + HORIZON[kind]) return null; return { pct, resets: r };
}
/* Cache statistics, token counts of the last call and session age for the diagnosis: only numbers and flags, everything else is dropped */
const flag = v => typeof v === 'boolean' ? v : null;
function checkCache(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const ratio = typeof c.hitRatio === 'number' && Number.isFinite(c.hitRatio) && c.hitRatio >= 0 && c.hitRatio <= 1 ? c.hitRatio : null;
  return { warm: flag(c.warm), observed: flag(c.observed), ttl: c.ttl === '5m' || c.ttl === '1h' ? c.ttl : null, expiresAt: intIn(c.expiresAt, 1e9, 4e9), requests: intIn(c.requests, 0, 1e7), misses: intIn(c.misses, 0, 1e7), expectedRebuilds: intIn(c.expectedRebuilds, 0, 1e7), hitRatio: ratio, recacheIfCold: intIn(c.recacheIfCold, 0, 1e9), lastMissAt: intIn(c.lastMissAt, 1e9, 4e9),
    lastMissCauses: Array.isArray(c.lastMissCauses) ? c.lastMissCauses.filter(x => typeof x === 'string' && /^[a-z0-9_]{1,40}$/.test(x)).slice(0, 4) : [] };
}
function checkUsage(u) {
  if (!u || typeof u !== 'object' || Array.isArray(u)) return null; const r = { input: intIn(u.input, 0, 1e9), output: intIn(u.output, 0, 1e9), cacheWrite: intIn(u.cacheWrite, 0, 1e9), cacheRead: intIn(u.cacheRead, 0, 1e9) };
  return Object.values(r).some(v => v !== null) ? r : null;
}
function checkStatus(b, now = Date.now()) {
  const o = b && typeof b === 'object' && !Array.isArray(b) ? b : {}; let model = null;
  if (typeof o.model === 'string') { const t = o.model.replace(/[\u0000-\u001f\u007f]/g, '').trim(); if (t.length >= 1 && t.length <= 40) model = t; }
  const k = o.context && typeof o.context === 'object' ? o.context : {}, pct = percent(k.pct);
  const sessionId = typeof o.sessionId === 'string' && o.sessionId.length > 0 && o.sessionId.length <= 200 ? o.sessionId : null;
  const cache = checkCache(o.cache), usage = checkUsage(o.usage), durationMs = intIn(o.durationMs, 0, 1e10);
  const sessionName = typeof o.sessionName === 'string' && o.sessionName.length > 0 && o.sessionName.length <= 300 ? o.sessionName : null; /* the name of the session (own name or the title Claude Code made up), cleaned later in topic.js */
  return { ...(sessionId ? { sessionId } : {}), ...(sessionName ? { sessionName } : {}), model, context: pct === null ? null : { pct, tokens: intIn(k.tokens, 0, 1e8), size: intIn(k.size, 1000, 1e8) }, fiveHour: checkLimit(o.fiveHour, 'fiveHour', now), week: checkLimit(o.week, 'week', now), ...(cache ? { cache } : {}), ...(usage ? { usage } : {}), ...(durationMs !== null ? { durationMs } : {}) };
}

/* Does the event call for the user's attention? Then the typing guard applies, even if an approval was already pending. */
const callsUser = (e, d) => e === 'PermissionRequest' || (e === 'Notification' && NOTIFY_CALLS.has(d.notification_type));

/* The statusLine command: electron.exe as node for this call only. On Windows Claude Code runs it with Git Bash if installed, otherwise with PowerShell. */
function statusLineCommand(exe = process.execPath) {
  const script = path.join(__dirname, 'statusline.js');
  if (process.platform === 'win32' && !gitBash()) { const q = t => "'" + t.replace(/'/g, "''") + "'"; return `$env:ELECTRON_RUN_AS_NODE='1'; & ${q(exe)} ${q(script)}`; }
  const q = t => "'" + t.replace(/\\/g, '/').replace(/'/g, "'\\''") + "'"; /* Git Bash and macOS: single quotes, forward slashes */
  return `ELECTRON_RUN_AS_NODE=1 ${q(exe)} ${q(script)}`;
}

class HookServer {
  constructor(folder, onChange) {
    this.folder = folder; this.onChange = onChange;
    this.states = new Map(); this.tokens = new Map(); this.kinds = new Map(); this.port = 0;
    this.osc = new Map(); this.values = new Map(); this.extras = new Map(); /* per pane: cache, usage and session age for the diagnosis (not shown by the interface) */ this.limits = {}; this.onEvent = null; this.onValues = null; this.onLimits = null; this.limitsSentAt = 0; /* display data from the status line */
    this.control = null; /* the window control, set by the main process */ this.onSession = null; /* a window reported a session id (only a UUID gets here) */ this.nameOf = new Map(); this.onSessionName = null; /* per pane: the session name of the status line, handed on when it changes */ this.endedSessions = new Map(); this.sessionOf = new Map(); /* per pane: sessions that are over, and the one reported last */
    this.onProgram = null; this.program = new Map(); this.watch = new Watch(); this.notices = 0; this.grokPlugin = ''; /* folder with the hooks for Grok */ this.plugin = ''; /* per pane: what is known about the program in it (see present); folder of the OpenCode plugin, empty if OpenCode is missing or too old */
    fs.mkdirSync(folder, { recursive: true });
    this.server = http.createServer((q, a) => { try { this.handle(q, a); } catch { try { a.headersSent || (a.writeHead(500, { 'Content-Length': 0 }), a.end()); } catch {} } });
    this.server.requestTimeout = 5000; this.server.headersTimeout = 5000;
  }
  start() {
    return new Promise((ok, fail) => { this.server.once('error', fail); this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; ok(); }); });
  }
  get base() { return `http://127.0.0.1:${this.port}`; }
  fileFor(id) { return path.join(this.folder, id + '.json'); }
  /* Window control (control.js): only for windows that start while it is switched on */
  controlFile(id) { return path.join(this.folder, id + '.control.json'); }
  controlArgs(id) { const on = this.control?.enabled && this.tokens.has(id), url = `${this.base}/m/${id}`; return on ? { claude: '--mcp-config=' + this.controlFile(id), codex: codexArg(url) } : { claude: '', codex: '' }; }
  /* The settings OpenCode gets in this window: the plugin that reports, and the window control if it is on. Empty: nothing of ours. */
  openCodeContent(id, own = process.env.OPENCODE_CONFIG_CONTENT) { return this.plugin && this.tokens.has(id) ? openCodeConfig({ plugin: this.plugin, control: this.control?.enabled ? `${this.base}/m/${id}` : '', own }) : null; }
  tokenOf(id) { return this.tokens.get(id); }
  kindOf(id) { return this.kinds.get(id); }
  /* Is a program there that reports? The shell names its folder at every prompt. So the program is there if it has reported after the last prompt; one that crashed is gone with the next prompt. */
  about(id) { let p = this.program.get(id); if (!p) this.program.set(id, p = { reported: 0, prompt: 0, connected: 0, turn: 0, answer: '' }); return p; }
  tick() { return this.lastTick = Math.max(Date.now(), (this.lastTick || 0) + .001); } /* two reports in the same millisecond still have an order */
  sawPrompt(id) {
    const prev = this.states.get(id); if (!prev) return; Object.assign(this.about(id), { prompt: this.tick(), connected: 0, owner: '', answer: '' }); this.setRunning(id, '');
    /* The shell is back, so the program that failed is gone. It does not always say so itself, and its error would stay for whatever runs there next. */
    if (prev.state !== 'error') return; const next = { ...prev, state: 'ready', since: Date.now(), agents: [], pending: [], mode: null };
    this.clearValues(id); this.states.set(id, next); this.onChange(id, next, { event: 'Prompt', calling: false });
  }
  /* What really runs there, by the name it gives when it connects: Codex can be started by hand in a Claude window. Empty: not known, then the kind of the window counts. */
  /* A window belongs to the program that reported there first, until the shell shows its prompt again or the session ends. What a program inside it starts (Claude Code runs opencode as a command) has the same token, but it must not change name, session or state of the window. */
  claims(id, program) { const p = this.about(id); if (!program) return !p.owner; /* all of ours say who they are */ if (p.owner && p.owner !== program) return false; p.owner = program; return true; }
  setRunning(id, name) { const k = programNamed(name), p = this.about(id); if ((p.running || '') === k) return; p.running = k; this.onProgram?.(id, k); }
  runningIn(id) { return this.program.get(id)?.running || this.kinds.get(id); }
  /* Does it tell its state (hooks, status line)? Codex does so only once the user has allowed the hooks, whatever kind of window it runs in. */
  reports(id) { const p = this.program.get(id); return !!p && p.reported > p.prompt; }
  present(id) { return this.reports(id) || this.connectedAt(id) > 0; }
  connectedAt(id) { return this.program.get(id)?.connected || 0; }
  turnOf(id) { return this.program.get(id)?.turn || 0; }
  inboxOf(id) { return this.program.get(id)?.inbox || 0; }
  answerOf(id) { return this.program.get(id)?.answer || ''; }
  noteProgram(id, event, data) {
    const p = this.about(id); if (event === 'SessionEnd') { p.reported = p.connected = 0; p.answer = ''; p.owner = ''; return; } p.reported = this.tick(); if (event === 'Inbox') p.inbox = (p.inbox || 0) + 1;
    if (!agentOf(data) && /^(UserPromptSubmit|Stop|StopFailure|Interrupt)$/.test(event)) p.blind = false; if (event === 'UserPromptSubmit') { p.turn++; p.answer = ''; } else if ((event === 'Stop' || event === 'StopFailure') && !agentOf(data)) p.answer = cleanAnswer(data.last_assistant_message);
  }
  /* Creates state, token and settings file for a pane. The file holds no token, only the name of the environment variable. */
  register(id, folder, kind = 'claude') {
    this.osc.set(id, crypto.randomBytes(16).toString('hex')); this.states.set(id, initialState(kind)); this.kinds.set(id, kind); this.tokens.set(id, crypto.randomBytes(24).toString('hex'));
    const hooks = Object.fromEntries(EVENTS.map(e => [e, [{ hooks: [{ type: 'http', url: `${this.base}/h/${id}/${e}`, timeout: 5,
      headers: { 'X-Terminal-Token': '$TERMINAL_HOOK_TOKEN', 'X-Terminal-Program': 'claude' }, allowedEnvVars: ['TERMINAL_HOOK_TOKEN'] }] }]]));
    /* The status line calls our script, which then runs the user's own. The user's padding and refreshInterval are kept. */
    const own = findStatusLine(folder), statusLine = { type: 'command', command: statusLineCommand() };
    for (const k of ['padding', 'refreshInterval']) if (typeof own?.[k] === 'number') statusLine[k] = own[k];
    const control = !!this.control?.enabled; if (control) fs.writeFileSync(this.controlFile(id), JSON.stringify(claudeConfig(`${this.base}/m/${id}`), null, 2));
    fs.writeFileSync(this.fileFor(id), JSON.stringify({ hooks, statusLine, ...(control ? { permissions: { allow: [ALLOW] } } : {}) }, null, 2)); /* only the tools of Purr itself run without a question */
    return this.fileFor(id);
  }
  oscOf(id) { return this.osc.get(id); }
  /* Each step is guarded on its own: an error in one must not keep the settings file from being removed */
  remove(id) { for (const step of [() => fs.rmSync(this.fileFor(id), { force: true }), () => fs.rmSync(this.controlFile(id), { force: true }), () => this.clearValues(id), () => this.osc.delete(id), () => this.states.delete(id), () => this.tokens.delete(id), () => this.kinds.delete(id), () => this.endedSessions.delete(id), () => this.sessionOf.delete(id), () => this.program.delete(id), () => this.watch.forget(id)]) { try { step(); } catch {} } }
  clearValues(id) { this.nameOf.delete(id); this.extras.delete(id); if (this.values.delete(id)) this.onValues?.(id, null); }
  /* Take over a status line report. The context belongs to the pane, the limits to the account: the latest value wins, except one from an older period. */
  reportStatus(id, w, now = Date.now()) {
    if (!this.states.has(id)) return;
    if (w.sessionId) { if (this.endedSessions.get(id)?.has(w.sessionId)) return; this.sessionOf.set(id, w.sessionId); this.noteSession(id, w.sessionId, 'claude'); } this.about(id).reported = this.tick(); /* late report of a session that is over: set nothing any more */
    this.extras.set(id, { cache: w.cache || null, usage: w.usage || null, durationMs: w.durationMs ?? null, sessionId: w.sessionId || null, at: now });
    const nm = w.sessionName || null; if ((this.nameOf.get(id) ?? null) !== nm) { if (nm) this.nameOf.set(id, nm); else this.nameOf.delete(id); this.onSessionName?.(id, nm); }
    const prev = this.values.get(id), next = { model: w.model ?? prev?.model ?? null, context: w.context };
    if (JSON.stringify(prev) !== JSON.stringify(next)) { this.values.set(id, next); this.onValues?.(id, next); }
    let important = false;
    for (const kind of ['fiveHour', 'week']) {
      const n = w[kind]; if (!n) continue; const a = this.limits[kind];
      if (a && n.resets + 60 < a.resets) continue; /* comes from an older period */
      if (a && n.resets === a.resets && n.pct <= a.pct) { if (n.pct === a.pct) a.at = now; continue; } /* same period: the higher value counts, otherwise an idle pane would report an older, lower one */
      important = true; this.limits[kind] = { pct: n.pct, resets: n.resets, at: now };
    }
    if (important || now - this.limitsSentAt > 20000) { if (Object.keys(this.limits).length) { this.limitsSentAt = now; this.onLimits?.(this.limits); } }
  }
  receiveStatus(id, q, reply, token) {
    let total = 0; const parts = [];
    q.on('data', d => { total += d.length; if (total <= 65536) parts.push(d); });
    q.on('error', () => reply(400));
    q.on('end', () => { if (this.tokens.get(id) !== token) return reply(403); try { if (total <= 65536 && ['', 'claude', undefined].includes(this.about(id).owner)) this.reportStatus(id, checkStatus(JSON.parse(Buffer.concat(parts).toString('utf8')))); } catch {} reply(200); });
  }
  /* The session is over: later status reports with its session_id are ignored. If the event has none, the one reported last is meant. */
  markSessionEnded(id, data) {
    const s = isText(data.session_id) ? data.session_id : this.sessionOf.get(id); if (!s) return;
    const m = this.endedSessions.get(id) || this.endedSessions.set(id, new Set()).get(id); m.add(s); if (m.size > 20) m.delete(m.values().next().value);
  }
  /* Codex names its model in every event. Only the name is taken (cleaned like the one of the status line), the context stays as it is. */
  reportModel(id, d) {
    if (this.kinds.get(id) === 'terminal' || !BEHAVIOR[this.runningIn(id)]?.modelInHooks || typeof d.model !== 'string' || this.endedSessions.get(id)?.has(d.session_id)) return;
    const t = d.model.replace(/[\u0000-\u001f\u007f]/g, '').trim(); if (t.length < 1 || t.length > 40) return;
    const prev = this.values.get(id); if (prev?.model === t) return; const next = { model: t, context: prev?.context ?? null }; this.values.set(id, next); this.onValues?.(id, next);
  }
  /* Only a real UUID of a session that is not over is handed on: the main process remembers it for continuing */
  noteSession(id, sid, program) { const s = sessionId(sid); if (s && !this.endedSessions.get(id)?.has(sid)) { try { this.onSession?.(id, s, program || this.runningIn(id)); } catch {} } } /* program: who reported it. Codex can be started by hand in a Claude window, and an id alone does not tell whose it is. */
  stateOf(id) { return this.states.get(id); }
  extrasOf(id) { return this.extras.get(id) || null; }
  /* The user answered with Enter, a digit or Esc: the oldest pending approval counts as answered. Later hooks correct this. */
  answer(id, key = '\r') {
    const prev = this.states.get(id); if (!prev || !prev.pending.length || key === '\x1b' && BEHAVIOR[this.runningIn(id)]?.escNoAnswer) return;
    const next = { ...prev, pending: prev.pending.slice(1) }; if (!next.pending.length && next.state === 'waiting') { next.state = 'working'; next.since = Date.now(); }
    this.states.set(id, next); this.onChange(id, next, { event: 'Answer', calling: false });
  }
  /* A call of the window control. The token was checked; it is checked once more after the body, the window may be closed by then. */
  receiveControl(id, q, a, token) {
    const answer = (code, o) => { if (a.headersSent) return; const b = o ? Buffer.from(JSON.stringify(o)) : null; a.writeHead(code, { 'Content-Length': b ? b.length : 0, ...(b ? { 'Content-Type': 'application/json' } : {}), Connection: 'close' }); a.end(b || undefined); };
    let total = 0; const parts = [], gone = new AbortController(); q.on('data', d => { total += d.length; if (total <= 65536) parts.push(d); }); q.on('error', () => answer(400)); a.on('close', () => gone.abort()); /* the caller has given up */
    q.on('end', async () => {
      if (this.tokens.get(id) !== token) return answer(403); if (total > 65536) return answer(413); let m; try { m = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return answer(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      if (m?.method === 'initialize' && this.states.has(id) && this.claims(id, programNamed(m.params?.clientInfo?.name))) { this.about(id).connected = this.tick(); this.setRunning(id, m.params?.clientInfo?.name); } /* a program in this window has started */
      /* A call that may take long: the answer begins at once with blanks, which JSON allows. Otherwise the HTTP client of the program gives up after some minutes of silence. */
      if (this.control.takesLong(m)) {
        a.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' }); a.write(' '); const beat = setInterval(() => a.write(' '), this.beatMs || 15000);
        try { a.end(JSON.stringify(await this.control.message(id, m, gone.signal))); } catch { a.end(JSON.stringify({ jsonrpc: '2.0', id: m.id ?? null, error: { code: -32603, message: 'Internal error' } })); } finally { clearInterval(beat); } return;
      }
      try { const r = await this.control.message(id, m); answer(r ? 200 : 202, r); } catch { answer(500); }
    });
  }
  handle(q, a) {
    const reply = code => { if (!a.headersSent) { a.writeHead(code, { 'Content-Length': 0, Connection: 'close' }); a.end(); } };
    const c = this.control ? /^\/m\/(w\d{1,6})$/.exec(q.url || '') : null, m = c || /^\/h\/(w\d{1,6})\/([A-Za-z]{3,30})(?:\?t=([0-9a-f]{48}))?$/.exec(q.url || ''); /* ?t=: only Grok, its hooks carry no header */
    if (q.method !== 'POST') { q.resume(); return reply(405); }
    const expected = m && this.tokens.get(m[1]), given = Buffer.from(String(q.headers['x-terminal-token'] || (!c && m?.[3]) || ''));
    if (!expected || given.length !== expected.length || !crypto.timingSafeEqual(given, Buffer.from(expected))) { q.resume(); return reply(403); }
    const said = q.headers['x-terminal-program'], program = !c && m[3] && !q.headers['x-terminal-token'] ? 'grok' : isProgram(said) ? said : '';
    if (c) return this.receiveControl(c[1], q, a, expected);
    if (m[2] === 'StatusLine' && this.states.has(m[1])) return this.receiveStatus(m[1], q, reply, expected);
    if (!this.states.has(m[1]) || !(ACCEPTED.includes(m[2]) || program === 'grok' && GROK_EVENTS.includes(m[2]))) { q.resume(); return reply(404); }
    let total = 0; const parts = [];
    q.on('data', d => { total += d.length; if (total <= MAX_BODY) parts.push(d); });
    q.on('error', () => reply(400));
    q.on('end', () => {
      if (this.tokens.get(m[1]) !== expected) return reply(403); /* the window was closed while the body arrived, and another one may have its number now */
      try {
        /* The event is already in the path, a body that is too large or broken does not change that */
        let data = {}, whole = false; if (total <= MAX_BODY) { try { data = JSON.parse(Buffer.concat(parts).toString('utf8')); whole = !!data && typeof data === 'object' && !Array.isArray(data); } catch {} }
        if (!whole) data = {}; if (isText(data.session_id) && this.endedSessions.get(m[1])?.has(data.session_id) && !/^(SessionStart|UserPromptSubmit|SessionEnd)$/.test(m[2])) return reply(200); /* late report of a session that is over: another program may be there by now */ if (!this.claims(m[1], program)) return reply(200);
        if (BEHAVIOR[program]?.adapt) { const r = whole && BEHAVIOR[program].adapt(m[2], data); /* without its content nobody knows whether it is about a subagent */ if (!r) { if (!whole && m[2] === 'PreToolUse') this.about(m[1]).blind = true; return reply(200); } m[2] = r.event; data = r.data; } if (program && m[2] !== 'SessionEnd') this.setRunning(m[1], program); /* not every program connects to the window control */
        /* Report the state first, then answer: this way the interface already knows when the answer gets back */
        const prev = this.states.get(m[1]), sid = isText(data.session_id) ? data.session_id : null;
        if (sid && (m[2] === 'SessionStart' || m[2] === 'UserPromptSubmit')) this.endedSessions.get(m[1])?.delete(sid); /* an ended session that was continued in the same window counts again */
        if (m[2] === 'SessionEnd' && sid) { this.markSessionEnded(m[1], data); const current = this.sessionOf.get(m[1]); if (current && current !== sid) return reply(200); } /* end of a session other than the current one: values and state stay */
        else if (sid && !this.endedSessions.get(m[1])?.has(sid)) { this.sessionOf.set(m[1], sid); this.noteSession(m[1], sid, program); } /* every event names the current session */
        if (prev) {
          this.watch.note(m[1], m[2], data, prev.state === 'working' || prev.state === 'waiting'); this.noteProgram(m[1], m[2], data); this.reportModel(m[1], data);
          const notices = BEHAVIOR[program]?.notices; if (notices) data.each = ++this.notices;
          const next = transition(prev, m[2], data); if (notices && /^PostToolUse/.test(m[2]) && !this.about(m[1]).blind) settleNotices(next, this.watch.of(m[1])?.running.size || 0);
          const calling = callsUser(m[2], data), mode = realMode(data.permission_mode); if (m[2] === 'SessionEnd') next.mode = null; else if (mode) next.mode = mode; this.states.set(m[1], next); if (m[2] === 'SessionEnd') { this.markSessionEnded(m[1], data); this.clearValues(m[1]); this.sessionOf.delete(m[1]); } this.onEvent?.(m[1], m[2], data);
          if (calling || next.state !== prev.state || next.agents.length !== prev.agents.length || next.pending.length !== prev.pending.length || next.mode !== prev.mode) this.onChange(m[1], next, { event: m[2], calling });
        }
      } catch {}
      reply(200);
    });
  }
  close() {
    for (const id of [...this.states.keys()]) this.remove(id);
    this.server.closeAllConnections?.(); this.server.close();
  }
}

module.exports = { HookServer, transition, initialState, EVENTS, checkStatus, statusLineCommand };

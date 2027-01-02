/* The plugin of Purr inside OpenCode (version 2). OpenCode loads it from a copy (opencode.js writes it), only in windows of Purr and only for that one start.
   It tells the app what the window is doing: working, waiting for an approval, done. It decides nothing, changes nothing in OpenCode and never sends what the user wrote.
   The last answer goes along when a task ends, so that a window the user allowed can read it. Everything stays on this computer (127.0.0.1). */
import { createHash } from 'node:crypto';
const url = process.env.TERMINAL_HOOK_URL || '', token = process.env.TERMINAL_HOOK_TOKEN || '';
const inPurr = !!token && /^http:\/\/127\.0\.0\.1:\d+\/h\/w\d+\/$/.test(url), MAX_ANSWER = 30000;
const hash = v => { let s = ''; try { s = JSON.stringify(v ?? null); } catch {} return createHash('sha256').update(s).digest('hex').slice(0, 16); };
let queue = Promise.resolve();
/* One after the other, in the order of the events. A report that fails or takes too long is dropped, OpenCode never waits for it. */
const report = (event, data) => { queue = queue.then(() => fetch(url + event, { method: 'POST', headers: { 'X-Terminal-Token': token, 'X-Terminal-Program': 'opencode', 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(1500) }).then(r => r.arrayBuffer())).catch(() => {}); };

/* An opencode that was started by the one in this window inherits everything, also this plugin. Only the first one speaks for the window. */
const RUN = 'TERMINAL_OPENCODE_RUN', nested = () => { const r = process.env[RUN]; if (r && r !== String(process.pid)) return true; process.env[RUN] = String(process.pid); return false; };
function setup(ctx) {
  if (!inPurr || nested()) return; const stop = new AbortController(), children = new Set(), answers = new Map(), tools = new Map(); let model, aliveAt = 0;
  /* For the watch over long work: that something is happening, at most every 10 s, and the name of a tool with a hash of what it was given. Never the content. */
  const alive = tokens => { if (tokens === undefined && Date.now() - aliveAt < 10000) return; aliveAt = Date.now(); report('Alive', tokens === undefined ? {} : { tokens }); };
  /* What the model is doing. 'waiting': it has the request and has sent nothing yet, a local model may read a long prompt for minutes. OpenCode itself says nothing in that time (measured with 2.6.7). */
  const phase = call => { aliveAt = Date.now(); report('Alive', { call }); }; /* not "model": that is the name shown in the header */
  /* A failed call of the model: only its kind. A lost connection comes as step.failed and as retry.scheduled, that is one error. Stopped by the user is none. */
  let failedStep = ''; const modelError = (d, final) => { const kind = String(d.error?.type || 'unknown').slice(0, 60); if (kind === 'aborted' || !final && failedStep === d.assistantMessageID) return; if (final) failedStep = d.assistantMessageID; report('ModelError', { kind }); };
  const toolStep = (d, phase) => { const t = tools.get(d.id); if (!t) return; if (phase !== 'called') tools.delete(d.id); report('Tool', { phase, tool_name: t.name, key: t.key, call_id: d.id }); };
  const base = id => children.has(id) ? { agent_id: id, model } : { session_id: id, model };
  const ends = { 'session.execution.succeeded': 'Stop', 'session.execution.failed': 'StopFailure', 'session.execution.interrupted': 'Interrupt' };
  const take = e => {
    const d = e.data || {}, id = d.sessionID; if (typeof id !== 'string') return;
    if (/\.(delta|progress)$/.test(e.type)) return alive();
    switch (e.type) {
      case 'session.created': if (d.parentID) children.add(id); break;
      case 'session.step.started': if (typeof d.model?.id === 'string') model = d.model.id; break;
      case 'session.inbox.enqueued': if (!children.has(id)) report('Inbox', base(id)); break; /* that a text has arrived, not what it says */
      case 'session.execution.started': answers.delete(id); report(children.has(id) ? 'SubagentStart' : 'UserPromptSubmit', base(id)); if (!children.has(id)) phase('waiting'); break;
      case 'session.step.first-token': if (!children.has(id)) phase('answering'); break;
      case 'session.step.failed': modelError(d, true); break;
      case 'session.retry.scheduled': modelError(d, false); if (!children.has(id)) phase('waiting'); break;
      case 'session.text.ended': if (typeof d.text === 'string' && d.text.trim()) answers.set(id, d.text.slice(0, MAX_ANSWER)); break;
      case 'session.step.ended': { const t = d.tokens, n = t ? t.input + t.output + (t.reasoning || 0) + (t.cache?.read || 0) + (t.cache?.write || 0) : NaN; if (!children.has(id)) { if (n > 0 && Number.isInteger(n)) alive(n); phase('waiting'); } break; }
      case 'session.tool.input.started': if (tools.size > 200) tools.delete(tools.keys().next().value); tools.set(d.id, { name: String(d.name).slice(0, 80), key: '' }); break;
      case 'session.tool.success': toolStep(d, d.metadata?.exit ? 'failed' : 'done'); break;
      case 'session.tool.failed': toolStep(d, 'failed'); break;
      case 'session.tool.called': { const t = tools.get(d.id); if (t) t.key = hash(d.input); } if (!children.has(id)) report('PreToolUse', base(id)); toolStep(d, 'called'); break;
      case 'permission.asked': report('PermissionRequest', { ...base(id), tool_name: 'permission', tool_input: { id: d.id } }); break;
      case 'permission.replied': report('PostToolUse', { ...base(id), tool_name: 'permission', tool_input: { id: d.requestID } }); break;
      case 'session.execution.succeeded': case 'session.execution.failed': case 'session.execution.interrupted':
        report(children.has(id) ? 'SubagentStop' : ends[e.type], { ...base(id), ...(children.has(id) ? {} : { last_assistant_message: answers.get(id) }) }); answers.delete(id); break;
    }
  };
  /* A question of the model (form) names its session inside the form */
  const form = e => { const f = e.data?.form || e.data || {}, id = e.data?.sessionID || f.sessionID, n = f.id || e.data?.id; if (typeof id === 'string' && typeof n === 'string') report(e.type === 'form.created' ? 'PermissionRequest' : 'PostToolUse', { ...base(id), tool_name: 'form', tool_input: { id: n } }); };
  report('SessionStart', {});
  (async () => { for await (const e of ctx.event.subscribe({ signal: stop.signal })) { try { e.type.startsWith('form.') ? form(e) : take(e); } catch {} } })().catch(() => {});
  return () => stop.abort();
}
export default { id: 'purr', setup };

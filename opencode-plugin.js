/* The plugin of Purr inside OpenCode (version 2). OpenCode loads it from a copy (opencode.js writes it), only in windows of Purr and only for that one start.
   It tells the app what the window is doing: working, waiting for an approval, done. It decides nothing, changes nothing in OpenCode and never sends what the user wrote.
   The last answer goes along when a task ends, so that a window the user allowed can read it. Everything stays on this computer (127.0.0.1). */
const url = process.env.TERMINAL_HOOK_URL || '', token = process.env.TERMINAL_HOOK_TOKEN || '';
const inPurr = !!token && /^http:\/\/127\.0\.0\.1:\d+\/h\/w\d+\/$/.test(url), MAX_ANSWER = 30000;
let queue = Promise.resolve();
/* One after the other, in the order of the events. A report that fails or takes too long is dropped, OpenCode never waits for it. */
const report = (event, data) => { queue = queue.then(() => fetch(url + event, { method: 'POST', headers: { 'X-Terminal-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(1500) }).then(r => r.arrayBuffer())).catch(() => {}); };

function setup(ctx) {
  if (!inPurr) return; const stop = new AbortController(), children = new Set(), answers = new Map(); let model;
  const base = id => children.has(id) ? { agent_id: id, model } : { session_id: id, model };
  const ends = { 'session.execution.succeeded': 'Stop', 'session.execution.failed': 'StopFailure', 'session.execution.interrupted': 'Interrupt' };
  const take = e => {
    const d = e.data || {}, id = d.sessionID; if (typeof id !== 'string') return;
    switch (e.type) {
      case 'session.created': if (d.parentID) children.add(id); break;
      case 'session.step.started': if (typeof d.model?.id === 'string') model = d.model.id; break;
      case 'session.inbox.enqueued': if (!children.has(id)) report('Inbox', base(id)); break; /* that a text has arrived, not what it says */
      case 'session.execution.started': answers.delete(id); report(children.has(id) ? 'SubagentStart' : 'UserPromptSubmit', base(id)); break;
      case 'session.text.ended': if (typeof d.text === 'string' && d.text.trim()) answers.set(id, d.text.slice(0, MAX_ANSWER)); break;
      case 'session.tool.called': if (!children.has(id)) report('PreToolUse', base(id)); break;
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

'use strict';
/* The hook command of Codex windows. Codex runs it for every hook event and feeds one JSON object on stdin.
   It reports the event and a few checked fields to the app's local server (address and token are in the pane's environment)
   and ends. It prints nothing, never makes a decision and always exits with 0, so Codex is never held up or blocked.
   Outside the app (no environment variables) it does nothing at once. Runs with electron.exe and ELECTRON_RUN_AS_NODE=1 (see codex-hook.cmd). */
const http = require('node:http');

const DEADLINE_MS = 1200, SEND_MS = 700, MAX_STDIN = 4 * 1024 * 1024, MAX_INPUT = 100000;
const EVENT = /^[A-Za-z]{3,30}$/;
const text = (v, n) => typeof v === 'string' && v.length > 0 ? v.slice(0, n) : undefined;

/* Only these fields leave the script. A prompt is cut short, a large tool input is dropped (the server only needs it to match an approval with its tool run). */
function pickFields(j) {
  const o = j && typeof j === 'object' && !Array.isArray(j) ? j : {}; let input;
  try { const s = JSON.stringify(o.tool_input ?? null); if (s && s.length <= MAX_INPUT) input = o.tool_input; } catch {}
  return {
    session_id: text(o.session_id, 200), tool_name: text(o.tool_name, 100), tool_use_id: text(o.tool_use_id, 200), model: text(o.model, 100),
    prompt: text(o.prompt, 300), last_assistant_message: text(o.last_assistant_message, 30000), /* only so that a window the user allowed can read the result */ agent_id: text(o.agent_id, 200), ...(input !== undefined ? { tool_input: input } : {})
  };
}

function send(url, token, event, body) {
  return new Promise(ok => {
    try {
      const data = JSON.stringify(body), q = http.request(url + event, { method: 'POST', timeout: SEND_MS, headers: { 'X-Terminal-Token': token, 'X-Terminal-Program': 'codex', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, r => { r.resume(); r.on('end', ok); r.on('error', ok); });
      q.on('error', () => ok()); q.on('timeout', () => { q.destroy(); ok(); }); q.end(data);
    } catch { ok(); }
  });
}

async function main() {
  const url = process.env.TERMINAL_HOOK_URL, token = process.env.TERMINAL_HOOK_TOKEN;
  if (!url || !token || !/^http:\/\/127\.0\.0\.1:\d+\/h\/w\d+\/$/.test(url)) return;
  setTimeout(() => process.exit(0), DEADLINE_MS).unref(); /* whatever happens, never later than this */
  const parts = []; let total = 0;
  for await (const d of process.stdin) { total += d.length; if (total > MAX_STDIN) return; parts.push(d); }
  let j = null; try { j = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return; }
  const event = j?.hook_event_name; if (typeof event !== 'string' || !EVENT.test(event)) return;
  await send(url, token, event, pickFields(j));
}

if (require.main === module) main().catch(() => {}).finally(() => process.exit(0));
/* The hooks every Codex window hands to Codex with -c (nothing is written to ~/.codex). The text must be the same for every window and every start:
   Codex trusts a hook by a hash of its definition, so window id, address and token are not in it (they come from the environment). No spaces and no double quotes, so it passes any shell unchanged. */
const CODEX_EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop', 'Interrupt', 'SessionStart', 'SessionEnd', 'SubagentStart', 'SubagentStop'];
const configArgs = () => CODEX_EVENTS.map(e => `hooks.${e}=[{hooks=[{type='command',command='codex-hook',command_windows='codex-hook.cmd',timeout=2}]}]`);
/* Subcommands that never start a session: they get no hooks and stay exactly as typed */
const PLAIN_COMMANDS = ['exec', 'e', 'review', 'login', 'logout', 'mcp', 'plugin', 'app-server', 'remote-control', 'app', 'completion', 'update', 'doctor', 'sandbox', 'debug', 'apply', 'a', 'queue', 'archive', 'delete', 'migrate-rollouts', 'migrate-nfs-db', 'unarchive', 'cloud', 'exec-server', 'features', 'help', 'agents'];
module.exports = { pickFields, CODEX_EVENTS, configArgs, PLAIN_COMMANDS };

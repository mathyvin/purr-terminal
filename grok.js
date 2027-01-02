'use strict';
/* Grok (Grok Build, measured with 2.0.31) in the windows of Purr. Nothing is written to ~/.grok: a folder with hooks is named at each start (--plugin-dir).
   Grok takes only hooks that way, no tools, so a Grok window can be given work but cannot direct other windows yet.
   The folder is the same for every window. Hooks over HTTP cannot carry a header there, so the token is in the address, but only by the name of its variable: Grok fills it in and, tried with an unreachable address, writes the name and not the value into its messages and files. */
const fs = require('node:fs');
const path = require('node:path');

/* Subcommands: they stay exactly as typed */
const GROK_COMMANDS = ['about', 'agent', 'agent-host', 'ah', 'automations', 'bedrock', 'clone', 'cloud', 'completions', 'dashboard', 'doctor', 'du', 'disk-usage', 'env', 'export', 'generate-rule', 'rule', 'help', 'inspect', 'leader', 'login', 'logout', 'mcp', 'memory', 'models', 'persist', 'plugin', 'sessions', 'setup', 'team', 'trace', 'update', 'usage', 'version', 'v', 'whoami', 'worker', 'worktree', 'wrap'];
const GROK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'Notification', 'Stop', 'StopFailure', 'StopCancelled', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
function writeGrokPlugin(dir) {
  const target = path.join(dir, 'grok', 'purr'); fs.mkdirSync(path.join(target, 'hooks'), { recursive: true });
  const put = (name, o) => { const f = path.join(target, name), body = JSON.stringify(o, null, 1); try { if (fs.readFileSync(f, 'utf8') === body) return; } catch {} fs.writeFileSync(f, body); };
  put('plugin.json', { name: 'purr', version: '1.0.0', description: 'Shows Purr what this window is doing' });
  put(path.join('hooks', 'hooks.json'), { hooks: Object.fromEntries(GROK_EVENTS.map(e => [e, [{ hooks: [{ type: 'http', url: '${TERMINAL_HOOK_URL}' + e + '?t=${TERMINAL_HOOK_TOKEN}', timeout: 5 }] }]])) });
  return target;
}
/* A report of Grok in the words of Claude Code, or null if it does not concern the window. A subagent reports its own prompt, tools and end with its own session: that must not become the session of the window. */
function fromGrok(event, d) {
  const child = typeof d.subagentType === 'string' && event !== 'SubagentStart'; if (event === 'StopCancelled') event = 'Interrupt'; if (!child) return { event, data: d };
  if (!/^(PreToolUse|PostToolUse|PostToolUseFailure|SubagentStop|Notification)$/.test(event)) return null;
  const { session_id, sessionId, ...data } = d; return { event, data: { ...data, agent_id: d.agent_id || session_id || sessionId } };
}
module.exports = { GROK_COMMANDS, GROK_EVENTS, writeGrokPlugin, fromGrok };

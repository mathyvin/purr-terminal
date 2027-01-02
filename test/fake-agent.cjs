/* Stand-in for claude, codex, opencode and grok in g-team: a program with an input line that reports like the real ones. Every line it gets goes into FAKE_AGENT_OUT.
   Words in a task: ASK opens an approval (Enter answers it, that is recorded), SLOW takes 4 s. FAKE_<KIND>_START=question: it shows a question at the start and reports nothing (trust, update). FAKE_OPENCODE: slow = connects at once, but shows its input only after 5 s and drops what comes earlier; never = takes no text; deaf = ignores the first Enter. ERROR in a task: it fails. LONG takes 12 s. FAILS makes five different tool calls that fail, LOOP the same two calls five times, STEP one call that works.
   While it works it behaves as measured with the real ones: a line waits; Claude Code reports it at once and takes it up after its Stop without a word, Codex reports it when it takes it up, OpenCode says Inbox. Esc stops (OpenCode: the second one), with a waiting line it goes on at once, and Claude Code puts a text it has not answered yet back into its input. STUBBORN: Esc does nothing. Esc at rest is recorded. Ctrl+C: it is gone without a word, like after a crash.
   grok (measured with 2.0.31): its reports carry the token in the address as the hooks of its plugin folder say, Ctrl+C takes out a typed text first and only then stops the work, Esc does nothing, Enter while it works waits for the end of the task, Ctrl+Enter (a line feed) goes in at once, also in the middle of a paste. Its approval is only a notification, and it is on the screen. */
const fs = require('node:fs'), kind = process.argv[2], args = process.argv.slice(3), env = process.env, id = env.TERMINAL_PANE, base = env.TERMINAL_HOOK_URL, head = { 'X-Terminal-Token': env.TERMINAL_HOOK_TOKEN, 'X-Terminal-Program': kind, 'Content-Type': 'application/json' };
const note = o => fs.appendFileSync(env.FAKE_AGENT_OUT, JSON.stringify({ id, kind, ...o }) + '\n'), grok = kind === 'grok', hooks = () => JSON.parse(fs.readFileSync(args[args.indexOf('--plugin-dir') + 1] + '/hooks/hooks.json', 'utf8')).hooks;
const post = (e, d = {}) => { const body = JSON.stringify({ session_id: 'fake-' + id, hook_event_name: e, ...d }); if (!grok) return fetch(base + e, { method: 'POST', headers: head, body }).catch(() => {}); if (e === 'Interrupt') e = 'StopCancelled'; const u = hooks()[e]?.[0].hooks[0].url.replace(/\$\{(\w+)\}/g, (_m, k) => env[k]); if (!u) { note({ unknownHook: e }); return; } return fetch(u, { method: 'POST', body }).then(r => { if (!r.ok) note({ refused: e, status: r.status }); }).catch(() => {}); };
const mcp = method => fetch(base.replace('/h/', '/m/').replace(/\/$/, ''), { method: 'POST', headers: head, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { clientInfo: { name: { codex: 'codex-mcp-client', claude: 'claude-code', opencode: 'opencode' }[kind], version: '1' } } }) }).catch(() => {});
note({ start: args, content: env.OPENCODE_CONFIG_CONTENT || '', cwd: process.cwd() });
if (/^(auth|run|exec|--version)$/.test(args[0] || '')) process.exit(0);
const question = env[`FAKE_${kind.toUpperCase()}_START`] === 'question'; const how = kind === 'opencode' ? env.FAKE_OPENCODE || '' : ''; let line = '', approval = false, takes = how !== 'slow' && how !== 'never', deaf = how === 'deaf', job = null, waiting = [], escs = 0;
const foot = t => process.stdout.write('\r\x1b[K' + t), footer = () => foot(grok ? 'Ctrl+c:cancel' : kind === 'opencode' ? 'esc interrupt' : 'esc to interrupt');
const rest = () => { job = null; escs = 0; foot('\r\nfinished\r\n' + kind + ' ready> '); };
const work = (text, ms) => { footer(); job = { text, timer: setTimeout(async () => {
  const next = waiting.shift(); if (next === undefined) { rest(); await post('Stop', { last_assistant_message: 'answer to ' + text.length }); return; }
  if (kind === 'claude') { await post('Stop', { last_assistant_message: 'first answer' }); foot(''); await new Promise(ok => setTimeout(ok, 300)); } if (kind === 'codex') await post('UserPromptSubmit', { prompt: next.slice(0, 300) });
  note({ took: next }); work(next, 1500);
}, ms) }; };
const esc = async () => {
  if (!job) { if (grok) { await post('Interrupt'); return; } note({ escAtRest: true }); return; } if (/STUBBORN/.test(job.text)) return; if (kind === 'opencode' && ++escs < 2) { foot('esc again to interrupt'); return; }
  const { text, timer, fresh } = job; clearTimeout(timer); escs = 0; note({ stopped: true }); rest(); await post('Interrupt'); const next = waiting.shift();
  if (next !== undefined) { if (kind !== 'claude') await post('UserPromptSubmit', { prompt: next.slice(0, 300) }); note({ took: next }); work(next, 6000); } else if (kind === 'claude' || fresh) { line = text; note({ restored: true }); if (grok) process.stdout.write('Enter:send'); }
};
(async () => {
  if (how === 'slow') { process.stdout.write('\x1b[2J\x1b[H\x1b[?2004h'); await post('SessionStart'); setTimeout(() => { takes = true; process.stdout.write('opencode ready> '); }, 5000); return; }
  process.stdout.write('\x1b[?2004h' + (question ? 'Install the update? ' : kind + ' ready> ')); if (question) return;
  if (kind === 'claude') await post('StatusLine', { model: 'Fake' }); if (kind === 'opencode') await post('SessionStart'); if (grok) setTimeout(() => post('SessionStart'), 800); if (kind === 'codex') await mcp('initialize');
})();
process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', async d => {
  if (!takes && d[0] !== 3) { note({ dropped: d.toString('utf8') }); return; } if ((kind === 'opencode' || grok) && /\[(Task|Hint) from/.test(d)) process.stdout.write('[Pasted ~3 lines]');
  let paste = false; for (let c of d.toString('utf8').replace(/\x1b\[200~/g, '\u0001').replace(/\x1b\[201~/g, '\u0002')) {
    if (c === '\u0001' || c === '\u0002') { paste = c === '\u0001'; continue; }
    if (grok) {
      if (paste && c === '\r') { line += '\n'; continue; }
      if (c === '\x1b') { note({ esc: true }); continue; } if (c === '\x03') { if (line) { line = ''; note({ cleared: true }); if (!job) foot('grok ready> '); } else if (job || approval) { approval = false; await esc(); } else note({ escAtRest: true }); continue; }
      if (c === '\n') { if (!line) continue; const text = line; line = ''; if (!job) { c = '\r'; line = text; } else { note({ hint: text }); clearTimeout(job.timer); await post('UserPromptSubmit', { prompt: text.slice(0, 300) }); note({ took: text }); work(text, 1500); job.fresh = true; /* not read yet: stopped now, it goes back into the input */ continue; } }
      if (c === '\r' && job) { const text = line; line = ''; waiting.push(text); note({ queued: text }); continue; }
    }
    if (c === '\x03') process.exit(0); if (c === '\x1b') { await esc(); continue; } if (c === '\x15') { if (line) note({ cleared: true }); line = ''; continue; }
    if (c !== '\r') { line += c; continue; }
    if (deaf) { deaf = false; note({ deaf: true }); continue; } const text = line; line = ''; if (question) { note({ answered: true }); continue; }
    if (approval) { approval = false; note({ approved: true }); await post('PostToolUse', { tool_name: 'x', tool_input: { n: 1 }, tool_use_id: 'ask' }); await post('Stop', { last_assistant_message: 'after approval' }); continue; }
    if (job) { waiting.push(text); note({ hint: text }); if (kind === 'claude') await post('UserPromptSubmit', { prompt: text.slice(0, 300) }); if (kind === 'opencode') await post('Inbox'); continue; }
    note({ got: text }); if (env.FAKE_CODEX_SILENT && kind === 'codex') continue; process.stdout.write('\r\nworking\r\n'); await post('UserPromptSubmit', { prompt: text.slice(0, 300) });
    if (/ASK/.test(text)) { approval = true; if (grok) { await post('PreToolUse', { tool_name: 'x', tool_input: { n: 1 }, tool_use_id: 'ask' }); process.stdout.write('\r\n  2 (x) Yes, proceed\r\n'); await new Promise(ok => setTimeout(ok, /LATE/.test(text) ? 3000 : 100)); await post('Notification', { notification_type: 'permission_prompt' }); } else await post('PermissionRequest', { tool_name: 'x', tool_input: { n: 1 } }); continue; }
    if (/ERROR/.test(text)) { await post('StopFailure', { error: 'x' }); continue; }
    const tool = async (n, failed) => { const name = 'Bash', id = 'c' + Math.random(); if (kind === 'opencode') { for (const phase of ['called', failed ? 'failed' : 'done']) await post('Tool', { phase, tool_name: name, key: 'k' + n, call_id: id }); return; } const d = { tool_name: name, tool_use_id: id, tool_input: { command: 'secret ' + n } }; await post('PreToolUse', d); await post(failed ? 'PostToolUseFailure' : 'PostToolUse', d); };
    if (/FAILS/.test(text)) for (let i = 0; i < 5; i++) await tool(i, true); if (/LOOP/.test(text)) for (let i = 0; i < 10; i++) await tool(i % 2, false); if (/STEP/.test(text)) await tool(0, false);
    work(text, /LONG|STUBBORN/.test(text) ? 12000 : /SLOW/.test(text) ? 4000 : 300);
  }
});

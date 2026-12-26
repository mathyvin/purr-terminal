/* Stand-in for claude, codex and opencode in g-team: a program with an input line that reports like the real ones. Every line it gets goes into FAKE_AGENT_OUT.
   Words in a task: ASK opens an approval (Enter answers it, that is recorded), SLOW takes 4 s. FAKE_<KIND>_START=question: it shows a question at the start and reports nothing (trust, update). Ctrl+C: it is gone without a word, like after a crash. */
const fs = require('node:fs'), kind = process.argv[2], args = process.argv.slice(3), env = process.env, id = env.TERMINAL_PANE, base = env.TERMINAL_HOOK_URL, head = { 'X-Terminal-Token': env.TERMINAL_HOOK_TOKEN, 'Content-Type': 'application/json' };
const note = o => fs.appendFileSync(env.FAKE_AGENT_OUT, JSON.stringify({ id, kind, ...o }) + '\n'), post = (e, d = {}) => fetch(base + e, { method: 'POST', headers: head, body: JSON.stringify({ session_id: 'fake-' + id, ...d }) }).catch(() => {});
const mcp = method => fetch(base.replace('/h/', '/m/').replace(/\/$/, ''), { method: 'POST', headers: head, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }) }).catch(() => {});
note({ start: args, content: env.OPENCODE_CONFIG_CONTENT || '', cwd: process.cwd() });
if (/^(auth|run|exec|--version)$/.test(args[0] || '')) process.exit(0);
const question = env[`FAKE_${kind.toUpperCase()}_START`] === 'question'; let line = '', approval = false;
(async () => {
  process.stdout.write('\x1b[?2004h' + (question ? 'Install the update? ' : kind + ' ready> ')); if (question) return;
  if (kind === 'claude') await post('StatusLine', { model: 'Fake' }); if (kind === 'opencode') await post('SessionStart'); if (kind === 'codex') await mcp('initialize');
})();
process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', async d => {
  for (const c of d.toString('utf8').replace(/\x1b\[20[01]~/g, '')) {
    if (c === '\x03') process.exit(0);
    if (c !== '\r') { line += c; continue; }
    const text = line; line = ''; if (question) { note({ answered: true }); continue; }
    if (approval) { approval = false; note({ approved: true }); await post('PostToolUse', { tool_name: 'x', tool_input: { n: 1 } }); await post('Stop', { last_assistant_message: 'after approval' }); continue; }
    note({ got: text }); if (env.FAKE_CODEX_SILENT && kind === 'codex') continue; process.stdout.write('\r\nworking\r\n'); await post('UserPromptSubmit', { prompt: text.slice(0, 300) });
    if (/ASK/.test(text)) { approval = true; await post('PermissionRequest', { tool_name: 'x', tool_input: { n: 1 } }); continue; }
    setTimeout(async () => { process.stdout.write('\r\nfinished\r\n' + kind + ' ready> '); await post('Stop', { last_assistant_message: 'answer to ' + text.length }); }, /SLOW/.test(text) ? 4000 : 300);
  }
});

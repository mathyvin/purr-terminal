/* Stand-in for the codex program in tests. Records its arguments (one JSON line per call, file in FAKE_CODEX_OUT).
   "hooktest" mimics what Codex does with a hook: it runs the Windows command of the hook through a shell, with the PATH it was given, and the event on stdin. */
const fs = require('node:fs'), { spawnSync } = require('node:child_process');
const control = process.argv.slice(2).filter(x => x.startsWith('--config=mcp_servers.purr=')), argv = process.argv.slice(2).filter(x => !control.includes(x)); /* the argument of the window control is recorded on its own */
fs.appendFileSync(process.env.FAKE_CODEX_OUT, JSON.stringify({ argv, control, pathHead: (process.env.PATH || '').split(';')[0] }) + '\n');
if (argv[argv.length - 1] === 'hooktest') {
  const hook = argv.filter(a => a.startsWith('hooks.PermissionRequest='))[0] || '', cmd = /command_windows='([^']+)'/.exec(hook)?.[1];
  const t0 = Date.now(), r = cmd ? spawnSync(cmd, { shell: true, input: JSON.stringify({ hook_event_name: 'PermissionRequest', session_id: 's-fake', tool_name: 'Bash', tool_input: { command: 'x' }, model: 'gpt-fake' }), encoding: 'utf8', timeout: 5000 }) : { status: 'nohook', stdout: '' };
  console.log(`HOOKRESULT cmd=${cmd} exit=${r.status} out=${(r.stdout || '').length} ms=${Date.now() - t0 < 1500 ? 'fast' : 'slow'}`);
}

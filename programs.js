'use strict';
/* How each program behaves: how it is started in the shell, how its sessions are named, found and continued, and what differs when another window works with it. Main process only; the plain data is in ui/programs.js.
   Everything here was measured with the real programs (docs/DEVELOPMENT.md). What is not named is the usual case: one Esc stops it, a pasted text and Enter is a task, a hint is confirmed at once. */
const fs = require('node:fs');
const path = require('node:path');
const { PROGRAM_IDS, isProgram } = require('./ui/programs.js');
const { configArgs, PLAIN_COMMANDS } = require('./codex-hook');
const { OPENCODE_COMMANDS } = require('./opencode');
const { GROK_COMMANDS, fromGrok } = require('./grok');

/* ---------- Starting: a shell function per program with the same name ---------- */
/* The function claude calls the real executable with our settings file. That way a claude typed by hand reports too. `claude auth ...` (the sign-in of the setup) goes through as typed, without the settings file. */
const PS_CLAUDE = `function claude { __tReport; $c = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_claude@@'; return }; if ($args.Count -gt 0 -and [string]$args[0] -eq 'auth') { & $c.Source @args; return }; $m = @(if ($env:TERMINAL_CONTROL_CLAUDE) { $env:TERMINAL_CONTROL_CLAUDE }); & $c.Source @m --settings $env:TERMINAL_SETTINGS @args }`;
/* codex does the same with its hooks (-c, nothing is written to ~/.codex). Subcommands such as exec or login stay as typed. The folder with codex-hook is only on the PATH of this one call.
   NoDefaultCurrentDirectoryInExePath is a security matter: without it cmd.exe looks in the current folder first, and a foreign project with a file codex-hook.cmd in it would get it executed. */
const PS_CODEX = `function codex { __tReport; $c = Get-Command codex -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_codex@@'; return }; if ($args.Count -gt 0 -and @(${PLAIN_COMMANDS.map(x => `'${x}'`).join(',')}) -contains [string]$args[0]) { & $c.Source @args; return }; $h = @(${configArgs().map(a => `'-c', "${a}"`).join(', ')}); if ($env:TERMINAL_CONTROL_CODEX) { $h += $env:TERMINAL_CONTROL_CODEX }; $p = $env:PATH; $n = $env:NoDefaultCurrentDirectoryInExePath; $env:PATH = $env:TERMINAL_HOOK_BIN + ';' + $p; $env:NoDefaultCurrentDirectoryInExePath = '1'; try { & $c.Source @h @args } finally { $env:PATH = $p; $env:NoDefaultCurrentDirectoryInExePath = $n } }`;
const SH_CODEX = `codex() { __t_report; case "$1" in ${PLAIN_COMMANDS.join('|')}) command codex "$@";; *) PATH="$TERMINAL_HOOK_BIN:$PATH" command codex ${configArgs().map(a => `-c "${a}"`).join(' ')} \${TERMINAL_CONTROL_CODEX:+"$TERMINAL_CONTROL_CODEX"} "$@";; esac; }`;

/* opencode gets its settings (opencode.js) in the environment of this one call. They are not in the environment of the window: an opencode that Claude Code or a script starts there would report as if it were the program of the window. With --standalone it runs its own server: the shared one in the background would not know the window. A subcommand stays as typed, without our settings.
   Ours hold the settings the user had when the window started (TERMINAL_OPENCODE_OWN). Set to something else since then, in the profile or by hand, the user's count alone: they may forbid something.
   __tOpenScript runs the start script the user has chosen in the settings, in the folder of the window. */
const PS_OPEN = run => `$o = $env:OPENCODE_CONFIG_CONTENT; if ($env:TERMINAL_OPENCODE_CONFIG -and [string]$o -ceq [string]$env:TERMINAL_OPENCODE_OWN) { $env:OPENCODE_CONFIG_CONTENT = $env:TERMINAL_OPENCODE_CONFIG }; try { ${run} } finally { $env:OPENCODE_CONFIG_CONTENT = $o }`;
const PS_OPENCODE = `function opencode { __tReport; $c = Get-Command opencode -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_opencode@@'; return }; if ($args.Count -gt 0 -and @(${OPENCODE_COMMANDS.map(x => `'${x}'`).join(',')}) -contains [string]$args[0]) { & $c.Source @args; return }; $s = @(if (-not ($args -contains '--standalone' -or $args -match '^--server')) { '--standalone' }); ${PS_OPEN('& $c.Source @s @args')} }; function __tOpenScript { __tReport; $f = $env:TERMINAL_OPENCODE_SCRIPT; ${PS_OPEN("if ($f -match '\\.ps1$') { & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $f } else { & $f }")} }`;
const SH_OPENCODE = `opencode() { __t_report; case "$1" in ${OPENCODE_COMMANDS.join('|')}) command opencode "$@";; *) case " $* " in *" --standalone "*|*" --server"*) ;; *) set -- --standalone "$@";; esac; if [ -n "$TERMINAL_OPENCODE_CONFIG" ] && [ "\${OPENCODE_CONFIG_CONTENT:-}" = "\${TERMINAL_OPENCODE_OWN:-}" ]; then OPENCODE_CONFIG_CONTENT="$TERMINAL_OPENCODE_CONFIG" command opencode "$@"; else command opencode "$@"; fi;; esac; }
__t_open_script() { __t_report; if [ -n "$TERMINAL_OPENCODE_CONFIG" ] && [ "\${OPENCODE_CONFIG_CONTENT:-}" = "\${TERMINAL_OPENCODE_OWN:-}" ]; then OPENCODE_CONFIG_CONTENT="$TERMINAL_OPENCODE_CONFIG" sh "$TERMINAL_OPENCODE_SCRIPT"; else sh "$TERMINAL_OPENCODE_SCRIPT"; fi; }`;
/* grok gets the folder with our hooks (grok.js). Subcommands stay as typed. */
const PS_GROK = `function grok { __tReport; $c = Get-Command grok -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_grok@@'; return }; if (-not $env:TERMINAL_GROK_PLUGIN -or ($args.Count -gt 0 -and @(${GROK_COMMANDS.map(x => `'${x}'`).join(',')}) -contains [string]$args[0])) { & $c.Source @args; return }; & $c.Source --plugin-dir $env:TERMINAL_GROK_PLUGIN @args }`;
const SH_GROK = `grok() { __t_report; case "$1" in ${GROK_COMMANDS.join('|')}) command grok "$@";; *) command grok \${TERMINAL_GROK_PLUGIN:+--plugin-dir "$TERMINAL_GROK_PLUGIN"} "$@";; esac; }`;
const SH_CLAUDE = 'claude() { __t_report; case "$1" in auth) command claude "$@";; *) command claude ${TERMINAL_CONTROL_CLAUDE:+"$TERMINAL_CONTROL_CLAUDE"} --settings "$TERMINAL_SETTINGS" "$@";; esac; }';

/* ---------- Sessions ---------- */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, OPENCODE_ID = /^ses_[A-Za-z0-9]{10,40}$/;
const uuid = v => typeof v === 'string' && v.length === 36 && UUID.test(v.toLowerCase()) ? v.toLowerCase() : null, openId = v => typeof v === 'string' && OPENCODE_ID.test(v) ? v : null;
const claudeDir = (home, env) => env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
const codexDir = (home, env) => env.CODEX_HOME || path.join(home, '.codex');
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
/* Both searches answer true, false or null: null means the limit was reached before everything was seen. Then the session is offered, the program itself says if it is gone. */
/* Claude keeps the transcript as <id>.jsonl in a folder per project: look in all of them (the folder name is Claude's business) */
function claudeHas(id, home, env) {
  const base = path.join(claudeDir(home, env), 'projects'); let dirs = []; try { dirs = fs.readdirSync(base); } catch {}
  return dirs.slice(0, 5000).some(d => isFile(path.join(base, d, id + '.jsonl'))) || (dirs.length > 5000 ? null : false);
}
/* Codex keeps it as sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl. The newest folders come first, a remembered session is at most 30 days old. */
function codexHas(id, home, env) {
  const base = path.join(codexDir(home, env), 'sessions'), end = `-${id}.jsonl`; let seen = 0, full = false;
  const walk = (dir, depth) => {
    let names = []; try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    for (const n of names.sort((a, b) => a.name < b.name ? 1 : -1)) { if (full || ++seen > 20000) { full = true; return false; } if (n.isFile() ? n.name.endsWith(end) : n.isDirectory() && depth < 4 && walk(path.join(dir, n.name), depth + 1)) return true; }
    return false;
  };
  return walk(base, 0) || (full ? null : false);
}

/* client: the name it gives when it connects to the window control. session: its form of a session id, or null. resume: the arguments that continue one. has: is the session still there (null: not known).
   drawn: it takes text only once its input is on the screen, and its screen decides. escTwice: the first Esc only asks. lateHint: it confirms a hint only when it takes it up. restores: stopped early, it puts the text back into its input; these keys take it out again. filled: how its last lines look while there is something in the input; known only for some, then the keys are pressed only if it is so. modelInHooks: it names its model in every report.
   stopKey, hintKey: other keys than Esc and Enter. lineEnd: what a line break in a pasted text has to be. works, asks: how its screen looks while it works, and while it asks something. stopClears: the stop key first takes out what the user has typed, so then it is not pressed. escNoAnswer: Esc leaves an approval open. notices: approvals come only as notifications, without saying for which tool. adapt: its reports in the words of Claude Code. */
const BEHAVIOR = {
  claude: { client: /claude/i, ps: PS_CLAUDE, sh: SH_CLAUDE, session: uuid, resume: id => ['--resume', id], has: claudeHas, restores: '\x15'.repeat(40) },
  codex: { client: /codex/i, ps: PS_CODEX, sh: SH_CODEX, session: uuid, resume: id => ['resume', id], has: codexHas, lateHint: true, modelInHooks: true },
  opencode: { client: /opencode/i, ps: PS_OPENCODE, sh: SH_OPENCODE, session: openId, resume: id => ['--session', id], has: () => null /* in a database, not looked up */, drawn: true, escTwice: true, modelInHooks: true },
  grok: { client: /grok/i, ps: PS_GROK, sh: SH_GROK, session: uuid, resume: id => ['--resume', id], has: () => null /* kept by its background service */, drawn: true, stopKey: '\x03', hintKey: '\n' /* Ctrl+Enter: with Enter it would wait for the end of the whole task */, lineEnd: '\r', works: /Ctrl\+c:cancel|\[stop\]/i, asks: /\bYes,[\s│]+proceed\b|Do[\s│]+you[\s│]+trust[\s│]+the[\s│]+contents/i /* in a narrow window it is broken into lines */, stopClears: true, restores: '\x03', filled: /\bEnter:send\b/, escNoAnswer: true, notices: true, adapt: fromGrok }
};
/* A session id in the form of this program, or of any program if none is named. Everything else is null. */
const sessionId = (v, kind) => kind === undefined ? uuid(v) || openId(v) : isProgram(kind) ? BEHAVIOR[kind].session(v) : null;
const programNamed = name => PROGRAM_IDS.find(k => BEHAVIOR[k].client.test(String(name || ''))) || '';
module.exports = { BEHAVIOR, sessionId, programNamed };

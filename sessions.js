'use strict';
/* The real terminals: one PTY per pane, shell setup, clean environment, bundled output. */
const pty = require('node-pty');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { branchOf } = require('./git');
const { configArgs, PLAIN_COMMANDS } = require('./codex-hook');
const { SAFE_ARG } = require('./resume');
const { OPENCODE_COMMANDS } = require('./opencode');
const { textIn } = require('./ui/texts.js');

const WIN = process.platform === 'win32';
/* inherited from a surrounding Claude session: must not reach the new shell */
const INHERITED = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_AGENT_SDK_.*|CLAUDE_PROJECT_DIR|CLAUDE_ENV_FILE|ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE)$/i;
/* Claude Code from WinGet or Homebrew updates itself only with this switch, otherwise it just names the command. INHERITED would drop the user's own value, so it is passed on here. Whoever has switched updates off keeps that. */
const UPDATE_SWITCH = 'CLAUDE_CODE_PACKAGE_MANAGER_AUTO_UPDATE';
const updateSwitch = env => env[UPDATE_SWITCH] !== undefined ? { [UPDATE_SWITCH]: env[UPDATE_SWITCH] } : env.DISABLE_AUTOUPDATER || env.DISABLE_UPDATES ? {} : { [UPDATE_SWITCH]: '1' };
const FLUSH_MS = 8, HIGH_WATER = 256 * 1024, LOW_WATER = 64 * 1024; /* back pressure: from HIGH_WATER unacknowledged characters on, the PTY is paused */
const GUARD_MS = 1200, LOCK_MS = 500;
const STASH = '\x13'; /* Ctrl+S, puts the draft aside in Claude Code */
/* Complete replies of the terminal: device queries, cursor position, mode, focus, OSC and DCS. Everything else is user input. */
const TERMINAL_REPLY = /^(\x1b\[(\?[\d;]*c|>[\d;]*c|\d+;\d+R|\?\d+;\d+\$y|[IO])|\x1bP[^\r\n\x1b]{0,200}\x1b\\|\x1b\][^\r\n\x07\x1b]{0,200}(\x07|\x1b\\))$/;

function findInPath(name) {
  for (const d of (process.env.PATH || '').split(path.delimiter)) { const p = path.join(d, name); try { if (fs.statSync(p).isFile()) return p; } catch {} }
  return null;
}
function windowsShell() {
  return findInPath('pwsh.exe') || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}
/* The function claude calls the real executable with our settings file. That way a claude typed by hand reports too. `claude auth ...` (the sign-in of the setup) goes through as typed, without the settings file. */
/* A program that is killed or crashes leaves its modes behind: win32 keys (every key then arrives as ESC[..._), mouse reports (no marking any more), focus reports, bracketed paste, application cursor keys, a hidden cursor and the second screen. So the shell switches them off at every prompt, in the right order with its own output.
   ?1049l also puts the cursor back where it was last saved, even if the second screen was not on. So ESC 7 saves it right before: each screen has its own saved place, a normal prompt stays where it is. */
const LEFTOVER_MODES = ['[?9001l', '[?1000l', '[?1002l', '[?1003l', '[?1006l', '[?1004l', '[?2004l', '[?1l', '[?25h', '7', '[?1049l'];
const PS_CWD = `function global:__tReset { try { [Console]::Out.Write("${LEFTOVER_MODES.map(m => '$([char]27)' + m).join('')}") } catch {} }; $global:__tk = $env:TERMINAL_OSC; Remove-Item Env:TERMINAL_OSC -ErrorAction SilentlyContinue; function global:__tReport { try { $p = $ExecutionContext.SessionState.Path.CurrentFileSystemLocation.ProviderPath; if ($p -and $global:__tk) { [Console]::Out.Write("$([char]27)]7777;$($global:__tk);$([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p)))$([char]7)") } } catch {} }; $global:__tOrig = $function:prompt; function global:prompt { $r = & $global:__tOrig; __tReset; __tReport; $r }; `;
const PS_FUNCTION = PS_CWD + `function claude { __tReport; $c = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_claude@@'; return }; if ($args.Count -gt 0 -and [string]$args[0] -eq 'auth') { & $c.Source @args; return }; $m = @(if ($env:TERMINAL_CONTROL_CLAUDE) { $env:TERMINAL_CONTROL_CLAUDE }); & $c.Source @m --settings $env:TERMINAL_SETTINGS @args }`;
/* codex does the same with its hooks (-c, nothing is written to ~/.codex). Subcommands such as exec or login stay as typed. The folder with codex-hook is only on the PATH of this one call.
   NoDefaultCurrentDirectoryInExePath is a security matter: without it cmd.exe looks in the current folder first, and a foreign project with a file codex-hook.cmd in it would get it executed. */
const PS_CODEX = `function codex { __tReport; $c = Get-Command codex -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_codex@@'; return }; if ($args.Count -gt 0 -and @(${PLAIN_COMMANDS.map(x => `'${x}'`).join(',')}) -contains [string]$args[0]) { & $c.Source @args; return }; $h = @(${configArgs().map(a => `'-c', "${a}"`).join(', ')}); if ($env:TERMINAL_CONTROL_CODEX) { $h += $env:TERMINAL_CONTROL_CODEX }; $p = $env:PATH; $n = $env:NoDefaultCurrentDirectoryInExePath; $env:PATH = $env:TERMINAL_HOOK_BIN + ';' + $p; $env:NoDefaultCurrentDirectoryInExePath = '1'; try { & $c.Source @h @args } finally { $env:PATH = $p; $env:NoDefaultCurrentDirectoryInExePath = $n } }`;
const SH_CODEX = `codex() { __t_report; case "$1" in ${PLAIN_COMMANDS.join('|')}) command codex "$@";; *) PATH="$TERMINAL_HOOK_BIN:$PATH" command codex ${configArgs().map(a => `-c "${a}"`).join(' ')} \${TERMINAL_CONTROL_CODEX:+"$TERMINAL_CONTROL_CODEX"} "$@";; esac; }`;

/* opencode gets its settings (opencode.js) in the environment of this one call. They are not in the environment of the window: an opencode that Claude Code or a script starts there would report as if it were the program of the window. With --standalone it runs its own server: the shared one in the background would not know the window. A subcommand stays as typed, without our settings.
   __tOpenScript runs the start script the user has chosen in the settings, in the folder of the window. */
const PS_OPEN = run => `$o = $env:OPENCODE_CONFIG_CONTENT; if ($env:TERMINAL_OPENCODE_CONFIG) { $env:OPENCODE_CONFIG_CONTENT = $env:TERMINAL_OPENCODE_CONFIG }; try { ${run} } finally { $env:OPENCODE_CONFIG_CONTENT = $o }`;
const PS_OPENCODE = `function opencode { __tReport; $c = Get-Command opencode -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if (-not $c) { Write-Host '@@NOT_FOUND_opencode@@'; return }; if ($args.Count -gt 0 -and @(${OPENCODE_COMMANDS.map(x => `'${x}'`).join(',')}) -contains [string]$args[0]) { & $c.Source @args; return }; $s = @(if (-not ($args -contains '--standalone' -or $args -match '^--server')) { '--standalone' }); ${PS_OPEN('& $c.Source @s @args')} }; function __tOpenScript { __tReport; $f = $env:TERMINAL_OPENCODE_SCRIPT; ${PS_OPEN("if ($f -match '\\.ps1$') { & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File $f } else { & $f }")} }`;
const SH_OPENCODE = `opencode() { __t_report; case "$1" in ${OPENCODE_COMMANDS.join('|')}) command opencode "$@";; *) case " $* " in *" --standalone "*|*" --server"*) ;; *) set -- --standalone "$@";; esac; if [ -n "$TERMINAL_OPENCODE_CONFIG" ]; then OPENCODE_CONFIG_CONTENT="$TERMINAL_OPENCODE_CONFIG" command opencode "$@"; else command opencode "$@"; fi;; esac; }
__t_open_script() { __t_report; if [ -n "$TERMINAL_OPENCODE_CONFIG" ]; then OPENCODE_CONFIG_CONTENT="$TERMINAL_OPENCODE_CONFIG" sh "$TERMINAL_OPENCODE_SCRIPT"; else sh "$TERMINAL_OPENCODE_SCRIPT"; fi; }`;

class Sessions {
  constructor(shellDir, send, onEnd) {
    this.shellDir = shellDir; this.hookBin = path.join(shellDir, 'bin'); this.send = send; this.onEnd = onEnd; this.list = new Map(); this.onAnswer = null; this.alive = new Set(); this.ending = new Set();
    /* The quiet period of the typing guard runs out even when nothing more comes in */
    setInterval(() => { for (const [id, e] of this.list) if (e.guard && Date.now() - e.lastAttempt >= GUARD_MS) this.setGuard(id, e, false); }, 100).unref();
  }
  setGuard(id, e, on) { if (e.guard !== on) { e.guard = on; if (!on) this.hint(id, e, false); } }
  hint(id, e, on) { if (e.hint !== on) { e.hint = on; this.send('guard', id, on); } }
  /* All input to the PTY goes through here. While the guard is on, only replies of the terminal itself get through.
     Keys that were held back extend the quiet period and are never sent later. Ctrl+S is held back too, but does not extend it: it is no typing and answers nothing. */
  input(id, d, byUser) {
    const e = this.list.get(id); if (!e) return false; const now = Date.now();
    if (!byUser && !TERMINAL_REPLY.test(d)) byUser = true; /* only what looks like a complete reply counts as one */
    if (e.guard && now - e.lastAttempt < GUARD_MS) { if (!byUser) { e.pty.write(d); return true; } if (d !== STASH) e.lastAttempt = now; this.hint(id, e, true); return false; }
    if (e.guard) this.setGuard(id, e, false);
    if (byUser) { e.lastInput = now; if (d.includes('\r')) e.lastEnter = now; this.noteDraft(e, d); if (/^(\r|[1-9]|\x1b)$/.test(d)) this.onAnswer?.(id); }
    e.pty.write(d); return true;
  }
  /* Roughly how much the user has typed and not sent. Too much is harmless (a task is refused), too little would send the user's half sentence along. */
  noteDraft(e, d) {
    if (/^\x1b\[200~/.test(d)) { e.draft += d.length - 12; return; } if (d.startsWith('\x1b')) return; /* arrows, mouse, function keys */
    for (const c of d) { if (c === '\r' || c === '\x03' || c === '\x15') e.draft = 0; else if (c === '\x7f' || c === '\b') e.draft = Math.max(0, e.draft - 1); else if (c >= ' ' || c === '\n') e.draft++; }
  }
  draftOf(id) { return this.list.get(id)?.draft || 0; }
  lastEnterOf(id) { return this.list.get(id)?.lastEnter || 0; }
  lastInputOf(id) { return this.list.get(id)?.lastInput || 0; }
  guarded(id) { const e = this.list.get(id); return !!e?.guard && Date.now() - e.lastAttempt < GUARD_MS; }
  /* A task from another window (teamwork.js has checked that the program is at rest). It does not count as typing of the user, and the typing guard stops it like any key. */
  agentWrite(id, d) { const e = this.list.get(id); if (!e || this.guarded(id)) return false; e.pty.write(d); return true; }
  /* An approval or question has opened. Called before the HTTP answer goes out to Claude.
     For at least LOCK_MS no user input gets through, even if nothing was typed before. */
  approval(id) {
    const e = this.list.get(id); if (!e) return; const now = Date.now();
    e.lastAttempt = Math.max(e.lastAttempt, e.lastInput, now - GUARD_MS + LOCK_MS); e.guard = true; /* never shorter than a quiet period already running, not even after keys were held back */
    if (now - e.lastInput < GUARD_MS) this.hint(id, e, true);
  }
  environment(id, hooks, settings) {
    const env = {}, control = hooks.controlArgs?.(id) || { claude: '', codex: '' }; /* one more argument for claude and codex, empty if the window control is off */
    for (const [k, v] of Object.entries(process.env)) if (!INHERITED.test(k) && v !== undefined) env[k] = v;
    const content = hooks.openCodeContent?.(id, process.env.OPENCODE_CONFIG_CONTENT || '');
    return Object.assign(env, updateSwitch(process.env), { TERMINAL_OPENCODE_CONFIG: content || '',
      TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'purr', TERM_PROGRAM_VERSION: require('./package.json').version,
      TERMINAL_PANE: id, TERMINAL_OSC: hooks.oscOf(id), TERMINAL_HOOK_TOKEN: hooks.tokenOf(id), TERMINAL_HOOK_URL: `${hooks.base}/h/${id}/`, TERMINAL_SETTINGS: settings || '', TERMINAL_CONTROL_CLAUDE: control.claude, TERMINAL_CONTROL_CODEX: control.codex, TERMINAL_HOOK_BIN: this.hookBin, TERMINAL_HOOK_APP: process.execPath, TERMINAL_HOOK_SCRIPT: path.join(__dirname, 'codex-hook.js')
    });
  }
  /* The folder with the command codex-hook (named in the hooks of Codex). Its text is the same for every window.
     Where the app lives comes from the environment of the window, never from the file: cmd.exe reads a file in the old code page of the PC, and a path like C:\Users\Müller would come out wrong.
     Always ends with 0, even if the app's script fails. Rewritten at every start of a Codex window. */
  writeHookLauncher() {
    fs.mkdirSync(this.hookBin, { recursive: true });
    const put = (name, body, mode) => { const f = path.join(this.hookBin, name); try { if (fs.readFileSync(f, 'utf8') === body) return; } catch {} fs.writeFileSync(f, body, { mode }); };
    if (WIN) put('codex-hook.cmd', '@if not defined TERMINAL_HOOK_APP exit /b 0\r\n@set ELECTRON_RUN_AS_NODE=1\r\n@"%TERMINAL_HOOK_APP%" "%TERMINAL_HOOK_SCRIPT%"\r\n@exit /b 0\r\n');
    else put('codex-hook', '#!/bin/sh\n[ -n "$TERMINAL_HOOK_APP" ] && ELECTRON_RUN_AS_NODE=1 "$TERMINAL_HOOK_APP" "$TERMINAL_HOOK_SCRIPT"\nexit 0\n', 0o755);
  }
  /* Executable and arguments of the shell. Tried on macOS with test/smoke-mac.mjs, not on Linux.
     launch: the arguments the program is started with (continuing or approval mode). They come from resume.js and are checked again here: letters, digits and hyphens only, each one in single quotes. The start goes through the same functions claude and codex, so hooks and status line apply. */
  shell(kind, launch = [], language = 'en', id = 'w0', script = '') {
    if (!Array.isArray(launch) || launch.length > 6 || !launch.every(a => typeof a === 'string' && SAFE_ARG.test(a))) throw new Error('unsafe launch arguments');
    const tail = launch.map(a => " '" + a + "'").join('');
    if (WIN) {
      /* the message "not found" is in the language of the window at its start (the text of the Codex hooks does not depend on it) */
      const notFound = name => textIn(language === 'de' ? 'de' : 'en', 'shell.notFound', { name }).replace(/'/g, "''");
      const text = (PS_FUNCTION + PS_CODEX + '; ' + PS_OPENCODE).replace('@@NOT_FOUND_opencode@@', notFound('opencode')).replace('@@NOT_FOUND_claude@@', notFound('claude')).replace('@@NOT_FOUND_codex@@', notFound('codex')) + (kind === 'claude' ? '; claude' + tail : kind === 'codex' ? '; codex' + tail : kind === 'opencode' ? (script ? '; __tOpenScript' : '; opencode' + tail) : '');
      return { file: windowsShell(), args: ['-NoLogo', '-NoExit', '-EncodedCommand', Buffer.from(text, 'utf16le').toString('base64')], env: {} };
    }
    const own = process.env.SHELL || '', sh = /\/(zsh|bash)$/.test(own) ? own : process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash', cwdHook = '__t_key="$TERMINAL_OSC"; unset TERMINAL_OSC; __t_report() { printf \'\\033]7777;%s;%s\\007\' "$__t_key" "$(printf %s "$PWD" | base64 | tr -d \'\\n\')"; }; ' + (/zsh$/.test(sh) ? 'precmd_functions+=(__t_report); ' : 'PROMPT_COMMAND="__t_report${PROMPT_COMMAND:+;$PROMPT_COMMAND}"; '), /* macOS and Linux: untested */
      /* an alias with the same name (alias claude='claude ...') would break the definition of the function, so it goes first, on a line of its own */
      fn = 'unalias claude codex opencode 2>/dev/null\n' + cwdHook + '\nclaude() { __t_report; case "$1" in auth) command claude "$@";; *) command claude ${TERMINAL_CONTROL_CLAUDE:+"$TERMINAL_CONTROL_CLAUDE"} --settings "$TERMINAL_SETTINGS" "$@";; esac; }\n' + SH_CODEX + '\n' + SH_OPENCODE, start = kind === 'claude' ? '\nclaude' + tail + '\n' : kind === 'codex' ? '\ncodex' + tail + '\n' : kind === 'opencode' ? (script ? '\n__t_open_script\n' : '\nopencode' + tail + '\n') : '\n';
    /* One folder per window: the start file names what this window starts (session, approval mode). Shared, two quick starts would get each other's. Other shells (fish) do not know these files, then zsh or bash is taken. */
    const dir = path.join(this.shellDir, 'start', String(id).replace(/[^a-z0-9]/gi, '')); fs.mkdirSync(dir, { recursive: true });
    if (/zsh$/.test(sh)) {
      /* zsh reads all its start files from ZDOTDIR. Ours pass on to the user's, in the usual order, so a PATH set in .zshenv or .zprofile (Homebrew) counts. From .zshrc on ZDOTDIR is the user's own again. */
      fs.writeFileSync(path.join(dir, '.zshenv'), '__t_dir="$ZDOTDIR"; ZDOTDIR="${TERMINAL_USER_ZDOTDIR:-$HOME}"; unset TERMINAL_USER_ZDOTDIR\n[ -f "$ZDOTDIR/.zshenv" ] && source "$ZDOTDIR/.zshenv"\n__t_user="${ZDOTDIR:-$HOME}"; ZDOTDIR="$__t_dir"\n');
      fs.writeFileSync(path.join(dir, '.zprofile'), '[ -f "$__t_user/.zprofile" ] && source "$__t_user/.zprofile"\nZDOTDIR="$__t_dir"\n');
      fs.writeFileSync(path.join(dir, '.zshrc'), `ZDOTDIR="\${__t_user:-$HOME}"; unset __t_dir __t_user\n[ -f "$ZDOTDIR/.zshrc" ] && source "$ZDOTDIR/.zshrc"\n${fn}${start}`);
      return { file: sh, args: ['-l'], env: { ZDOTDIR: dir, TERMINAL_USER_ZDOTDIR: process.env.ZDOTDIR || '' } };
    }
    const rc = path.join(dir, 'bashrc'); fs.writeFileSync(rc, (process.platform === 'darwin' /* there every terminal window is a login shell */
      ? '[ -f /etc/profile ] && source /etc/profile\nif [ -f "$HOME/.bash_profile" ]; then source "$HOME/.bash_profile"; elif [ -f "$HOME/.bash_login" ]; then source "$HOME/.bash_login"; elif [ -f "$HOME/.profile" ]; then source "$HOME/.profile"; elif [ -f "$HOME/.bashrc" ]; then source "$HOME/.bashrc"; fi\n'
      : '[ -f "$HOME/.bashrc" ] && source "$HOME/.bashrc"\n') + fn + start);
    return { file: sh, args: ['--rcfile', rc, '-i'], env: {} };
  }
  start(id, { folder, kind, cols, rows, launch, language, script = '' }, hooks, settings) {
    let st; try { st = fs.statSync(folder); } catch {}
    if (!st || !st.isDirectory()) return { ok: false, error: 'folderGone' };
    try { this.writeHookLauncher(); } catch (e) { this.onProblem?.(e); } /* for every window: codex can be typed by hand anywhere */
    let s; try { s = this.shell(kind, launch, language, id, script); } catch (e) { return { ok: false, error: 'invalid' }; }
    let p; try {
      p = pty.spawn(s.file, s.args, { name: 'xterm-256color', cols: cols, rows: rows, cwd: folder, env: { ...this.environment(id, hooks, settings), ...s.env, ...(script ? { TERMINAL_OPENCODE_SCRIPT: script } : {}) }, useConpty: true });
    } catch (e) { return { ok: false, error: 'shell', detail: String(e.message).slice(0, 300) }; }
    let markEnded; const e = { ended: new Promise(ok => { markEnded = ok; }), markEnded: () => markEnded(), done: false, pty: p, buffer: '', timer: null, closed: false, pending: 0, paused: false, lastInput: 0, lastEnter: 0, draft: 0, lastAttempt: 0, guard: false, hint: false };
    const flush = () => { e.timer = null; if (e.buffer) { const d = e.buffer; e.buffer = ''; e.pending += d.length; this.send('data', id, d); if (e.pending > HIGH_WATER && !e.paused) { e.paused = true; try { p.pause(); } catch {} } } };
    p.onData(d => { e.buffer += d; if (!e.timer) e.timer = setTimeout(flush, FLUSH_MS); });
    p.onExit(({ exitCode }) => { e.done = true; this.alive.delete(e); e.markEnded(); clearTimeout(e.timer); flush(); if (this.list.get(id) === e) { this.list.delete(id); this.onEnd(id, exitCode); } });
    this.list.set(id, e);
    return { ok: true, pid: p.pid };
  }
  /* Did the user type or click in this window a moment ago? (a program that copies with OSC 52 does it right after a mouse release or a key) */
  recentInput(id, ms) { const e = this.list.get(id); return !!e && Date.now() - e.lastInput < ms; }
  resize(id, c, r) { try { this.list.get(id)?.pty.resize(c, r); } catch {} }
  has(id) { return this.list.has(id); }
  /* The interface has processed n characters: once there is room again, the PTY continues */
  ack(id, n) { const e = this.list.get(id); if (!e) return; e.pending = Math.max(0, e.pending - n); if (e.paused && e.pending < LOW_WATER) { e.paused = false; try { e.pty.resume(); } catch {} } }
  /* Is something still running in the shell? Then a child process hangs off it. */
  isRunning(id) {
    const e = this.list.get(id); if (!e) return Promise.resolve(false);
    /* null means unknown. The interface then asks rather than ending silently. */
    return new Promise(ok => {
      if (WIN) execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${e.pty.pid}' | Measure-Object).Count`], { windowsHide: true, timeout: 8000 }, (err, out) => { const n = Number(String(out).trim()); ok(err || !Number.isInteger(n) ? null : n > 0); });
      else execFile('pgrep', ['-P', String(e.pty.pid)], { timeout: 3000 }, (err, out) => ok(err ? (err.code === 1 ? false : null) : String(out).trim().length > 0));
    });
  }
  /* End the process tree. Windows: taskkill /T, otherwise children such as claude.exe stay behind. Resolves once the shell is gone (onExit, 3 s limit). */
  end(id) { const e = this.list.get(id); if (!e) return Promise.resolve(); this.list.delete(id); clearTimeout(e.timer); return this.endGroup([e]); }
  /* When the app quits: all at once (one taskkill with all PIDs), then wait for every onExit together. node-pty 1.2.0-beta.19 copes with that, 1.1.0 crashed.
     Panes that are just being closed one by one are included: the app waits for them too. */
  endAll() { const all = [...this.list.values()]; for (const e of all) clearTimeout(e.timer); this.list.clear(); return Promise.all([this.endGroup(all), ...this.ending]); }
  endGroup(entries) {
    if (!entries.length) return Promise.resolve();
    const p = this.runEndGroup(entries); this.ending.add(p); const drop = () => this.ending.delete(p); p.then(drop, drop); return p;
  }
  async runEndGroup(entries) {
    for (const e of entries) this.alive.add(e);
    /* the whole tree first: once the shell is gone, its children (claude.exe, ping.exe) can no longer be found */
    if (WIN) await this.taskkill(entries);
    for (const e of entries) { try { e.pty.kill(); } catch {} if (!WIN) { try { process.kill(-e.pty.pid, 'SIGKILL'); } catch {} } }
    await Promise.race([Promise.all(entries.map(e => e.ended)), new Promise(ok => setTimeout(ok, 3000).unref())]);
    await this.endRest(entries);
  }
  taskkill(entries) { return new Promise(ok => { try { execFile('taskkill', [...entries.flatMap(e => ['/PID', String(e.pty.pid)]), '/T', '/F'], { windowsHide: true, timeout: 8000 }, () => ok()); } catch { ok(); } }); }
  /* Last resort: end whatever of this group is still alive after the time limit, with one shared, non-blocking call */
  async endRest(entries) {
    const rest = entries.filter(e => !e.done); if (!rest.length) return;
    if (WIN) await this.taskkill(rest);
    for (const e of rest) { try { e.pty.kill(); } catch {} }
  }
  /* Only at the very end of the process (process.on('exit')), where nothing asynchronous can run any more: the rest one after another, blocking */
  endRestSync() {
    for (const e of [...this.alive]) { if (e.done) continue; try { if (WIN) execFileSync('taskkill', ['/PID', String(e.pty.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 }); } catch {} try { e.pty.kill(); } catch {} }
  }
  ids() { return [...this.list.keys()]; }
  pids() { return [...this.list.values()].map(e => e.pty.pid); }
}

module.exports = { Sessions, branchOf, PS_CWD, PS_CODEX, SH_CODEX, PS_OPENCODE, SH_OPENCODE };

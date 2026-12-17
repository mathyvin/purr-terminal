'use strict';
/* The app's status line. Claude Code calls this script as statusLine and keeps feeding it JSON on stdin.
   1. The fields we need go to the app's local server (token and address are in the pane's environment).
   2. Then the user's own status line runs with the same stdin, its output and exit code come through unchanged.
   If the user has none, this script prints nothing. Runs with electron.exe and ELECTRON_RUN_AS_NODE=1, node is not needed. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const WIN = process.platform === 'win32';
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const configDir = (home = os.homedir()) => process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');

/* Same precedence as Claude Code: local in the project, then the project, then the user */
function findStatusLine(folder, home = os.homedir()) {
  const files = [];
  if (typeof folder === 'string' && folder) files.push(path.join(folder, '.claude', 'settings.local.json'), path.join(folder, '.claude', 'settings.json'));
  files.push(path.join(configDir(home), 'settings.json'));
  for (const d of files) {
    const s = readJson(d)?.statusLine;
    if (s && typeof s === 'object' && s.type === 'command' && typeof s.command === 'string' && s.command.trim()) return s;
  }
  return null;
}

/* The shell Claude Code runs the command with: on Windows Git Bash if installed, otherwise PowerShell */
function gitBash() {
  if (!WIN) return null;
  const candidates = [process.env.CLAUDE_CODE_GIT_BASH_PATH];
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    if (/[\\/]git[\\/](cmd|bin|mingw64[\\/]bin)$/i.test(d)) candidates.push(path.join(d, '..', 'bin', 'bash.exe'), path.join(d, '..', '..', 'bin', 'bash.exe'));
  }
  for (const programs of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) if (programs) candidates.push(path.join(programs, 'Git', 'bin', 'bash.exe'));
  for (const k of candidates) { try { if (k && fs.statSync(k).isFile()) return path.normalize(k); } catch {} }
  return null;
}
function shellFor(command) {
  if (!WIN) return { file: process.env.SHELL || '/bin/sh', args: ['-c', command] };
  const b = gitBash();
  if (b) return { file: b, args: ['-c', command] };
  return { file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoProfile', '-NonInteractive', '-Command', command] };
}

const pickCache = c => ({ warm: c.warm, observed: c.caching_observed, ttl: c.ttl, expiresAt: c.expires_at, requests: c.requests, misses: c.misses, expectedRebuilds: c.expected_rebuilds, hitRatio: c.hit_ratio, recacheIfCold: c.recache_tokens_if_cold, lastMissAt: c.last_miss_at, lastMissCauses: Array.isArray(c.last_miss_cause?.causes) ? c.last_miss_cause.causes.slice(0, 4) : null });
const pickUsage = u => ({ input: u.input_tokens, output: u.output_tokens, cacheWrite: u.cache_creation_input_tokens, cacheRead: u.cache_read_input_tokens });
/* Only these fields go to the app */
function pickFields(j) {
  const o = j && typeof j === 'object' ? j : {}, rl = o.rate_limits || {}, cw = o.context_window || {};
  return {
    sessionId: o.session_id, sessionName: typeof o.session_name === 'string' ? o.session_name.slice(0, 300) : undefined, model: o.model?.display_name, context: { pct: cw.used_percentage, tokens: cw.total_input_tokens, size: cw.context_window_size },
    fiveHour: { pct: rl.five_hour?.used_percentage, resets: rl.five_hour?.resets_at }, week: { pct: rl.seven_day?.used_percentage, resets: rl.seven_day?.resets_at },
    /* for the diagnosis: cache statistics, the token counts of the last call and the age of the session (only numbers and flags, checked again in hooks.js) */
    ...(o.prompt_cache && typeof o.prompt_cache === 'object' ? { cache: pickCache(o.prompt_cache) } : {}), ...(cw.current_usage && typeof cw.current_usage === 'object' ? { usage: pickUsage(cw.current_usage) } : {}), ...(Number.isFinite(o.cost?.total_duration_ms) ? { durationMs: o.cost.total_duration_ms } : {})
  };
}

function report(data) {
  return new Promise(ok => {
    const url = process.env.TERMINAL_HOOK_URL, token = process.env.TERMINAL_HOOK_TOKEN;
    if (!url || !token || !/^http:\/\/127\.0\.0\.1:\d+\/h\/w\d+\/$/.test(url)) return ok();
    const body = JSON.stringify(data);
    try {
      const q = require('node:http').request(url + 'StatusLine', { method: 'POST', timeout: 400, headers: { 'X-Terminal-Token': token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, a => { a.resume(); a.on('end', ok); a.on('error', ok); });
      q.on('error', () => ok()); q.on('timeout', () => { q.destroy(); ok(); }); q.end(body);
    } catch { ok(); }
  });
}

async function main() {
  const parts = []; for await (const d of process.stdin) parts.push(d);
  const raw = Buffer.concat(parts); let j = null; try { j = JSON.parse(raw.toString('utf8')); } catch {}
  const pending = report(pickFields(j));
  const sl = findStatusLine(j?.workspace?.project_dir || j?.workspace?.current_dir || j?.cwd || process.cwd());
  let code = 0;
  if (sl) {
    const s = shellFor(sl.command), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const k of Object.keys(env)) if (/^TERMINAL_(HOOK_TOKEN|HOOK_URL|SETTINGS)$/i.test(k)) delete env[k]; /* the app's token and address do not belong in the user's status line */
    code = await new Promise(ok => {
      let k; try { k = require('node:child_process').spawn(s.file, s.args, { stdio: ['pipe', 'inherit', 'inherit'], env, windowsHide: true }); } catch { return ok(1); }
      k.on('error', () => ok(1)); k.on('exit', (c, sig) => ok(c ?? (sig ? 1 : 0)));
      k.stdin.on('error', () => {}); k.stdin.end(raw);
    });
  }
  await pending; process.exit(code);
}

if (require.main === module) main().catch(() => process.exit(0));
module.exports = { findStatusLine, shellFor, gitBash, pickFields };

'use strict';
/* macOS: an app opened from the Finder gets only the system folders on its PATH, so claude and codex from Homebrew or npm would count as "not installed".
   The login shell of the user is asked once at the start, with a time limit. Nothing else of its output is used. Started from a terminal (TERM is set) the PATH is complete already. */
const { execFile } = require('node:child_process');
const path = require('node:path');

/* The folders between the two marks: only absolute ones, each once, at most 200. Anything else is "nothing found". */
function readPath(out, mark) {
  const parts = String(out).split(mark); if (parts.length < 3) return [];
  return [...new Set(parts[parts.length - 2].split(':').filter(d => path.posix.isAbsolute(d) && d.length < 1000 && !/[\u0000-\u001f]/.test(d)))].slice(0, 200);
}
const merge = (found, now) => [...new Set([...found, ...String(now || '').split(':').filter(Boolean)])].join(':');
function askShell(shell, env, timeoutMs = 4000) {
  const mark = '@@purr-path@@';
  return new Promise(ok => {
    let c; const done = l => { clearTimeout(deadline); ok(l); }, deadline = setTimeout(() => { try { c?.stdout?.destroy(); c?.stderr?.destroy(); c?.kill('SIGKILL'); } catch {} ok([]); }, timeoutMs + 500); /* a deadline of our own: a program started in the background by a start file can keep the output open for ever */
    try { c = execFile(shell, ['-lic', `printf '%s%s%s' '${mark}' "$PATH" '${mark}'`], { env, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1 << 20, encoding: 'utf8' }, (e, out) => done(readPath(out || '', mark))); c.stdin?.end(); let got = ''; c.stdout.on('data', d => { got += d; const l = readPath(got, mark); if (l.length) done(l); }); /* both marks are there: no need to wait for the end */ } catch { done([]); }
  });
}
async function completePath(env = process.env, platform = process.platform) {
  if (platform !== 'darwin' || env.TERM) return false;
  const shell = /\/(zsh|bash)$/.test(env.SHELL || '') ? env.SHELL : '/bin/zsh', found = await askShell(shell, { ...env }); if (!found.length) return false;
  env.PATH = merge(found, env.PATH); return true;
}
module.exports = { completePath, readPath, merge };

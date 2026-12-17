'use strict';
/* The only way the app calls Git: read only, at most two runs at a time across all panes, and nothing from the configuration of a foreign repository is executed.
   Settings go into the environment via GIT_CONFIG_COUNT, GIT_CONFIG_KEY_n and GIT_CONFIG_VALUE_n, not via -c: a name containing "=" would be split at the first "=" there. */
const { execFile } = require('node:child_process');

const MAX_PARALLEL = 2, MAX_OUTPUT = 8 * 1024 * 1024;
let running = 0, peak = 0; const queue = []; /* peak: the most that ever ran at the same time (for the tests) */
const acquire = () => new Promise(ok => { if (running < MAX_PARALLEL) { running++; peak = Math.max(peak, running); ok(); } else queue.push(ok); });
const release = () => { const n = queue.shift(); if (n) n(); else running--; }; /* the slot goes straight to the next one waiting */
const BASE_CONFIG = [['core.fsmonitor', 'false'], ['core.pager', 'cat'], ['core.quotepath', 'false']];

function environment(config) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_EXTERNAL_DIFF: '', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' }; /* no fetching from a partial clone: that could start a transport program */
  for (const k of Object.keys(env)) if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/i.test(k)) delete env[k];
  const all = [...BASE_CONFIG, ...config]; env.GIT_CONFIG_COUNT = String(all.length);
  all.forEach(([k, v], i) => { env['GIT_CONFIG_KEY_' + i] = k; env['GIT_CONFIG_VALUE_' + i] = v; });
  return env;
}
/* Result: ok, out (Buffer), code (exit code or null), tooBig (output over the limit), aborted (timeout, Git missing or output too big), missing (Git is not installed) */
async function git(folder, args, { max = MAX_OUTPUT, config = [], timeout = 8000 } = {}) {
  await acquire();
  return new Promise(ok => {
    const settle = (err, out) => { release(); ok({ ok: !err, out: out || Buffer.alloc(0), code: typeof err?.code === 'number' ? err.code : null, tooBig: err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', aborted: !!err && typeof err.code !== 'number', missing: err?.code === 'ENOENT' }); };
    try { execFile('git', ['--no-optional-locks', '-C', folder, ...args], { timeout: timeout, maxBuffer: max, encoding: 'buffer', windowsHide: true, env: environment(config) }, settle); } catch (e) { settle(e, null); }
  });
}
const text = b => b.toString('utf8');

function branchOf(folder) {
  return git(folder, ['branch', '--show-current'], { max: 64 * 1024, timeout: 3000 }).then(r => r.ok ? text(r.out).trim().slice(0, 100) : '');
}
module.exports = { git, text, branchOf, MAX_OUTPUT, peak: () => peak };

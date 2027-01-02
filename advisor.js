'use strict';
/* The calls for the tips: Claude (haiku) or Codex writes the advice. Main process only.
   The text of the user goes over stdin, never over the command line. No shell, an empty folder of our own as working directory,
   a time limit of 60 s, at most one call at a time, ended together with the app. The answer follows a fixed schema and is checked strictly. */
const fs = require('node:fs');
const { PROGRAM_IDS, isProgram } = require('./ui/programs.js');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { adviceRules, skillRules, draftRules } = require('./advice-prompt');
const { LOGIN_CHECK, parseLogin } = require('./setup');

const WIN = process.platform === 'win32';
const TIMEOUT_MS = 60000, MAX_OUT = 1 << 20, MAX_ERR = 1 << 16;
/* The same list as in sessions.js, plus our own TERMINAL_* switches: the call must never show up as a session of the app or trigger tips itself */
const INHERITED = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_AGENT_SDK_.*|CLAUDE_PROJECT_DIR|CLAUDE_ENV_FILE|ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE|TERMINAL_.*)$/i;
/* Keys and addresses from the environment: with them the call would be billed per use or go to another server. The question promises the limit of the subscription and the chosen provider. */
const PAID = /^(ANTHROPIC_.*|OPENAI_.*|CODEX_API_KEY)$/i;
const cleanEnv = (base = process.env) => { const env = {}; for (const [k, v] of Object.entries(base)) if (!INHERITED.test(k) && !PAID.test(k) && v !== undefined) env[k] = v; return env; };

/* ---------- The answer: schemas and strict checks ---------- */
const LIMITS = { title: 80, why: 300, better: 6000, skillName: 90, name: 40, description: 300, body: 6000 };
const ADVICE_SCHEMA = { type: 'object', additionalProperties: false, required: ['verdict', 'problem', 'title', 'why', 'better', 'skill', 'skillWhy'],
  properties: { verdict: { type: 'string', enum: ['fine', 'improve'] }, problem: { type: 'integer', minimum: 0, maximum: 7 }, title: { type: 'string' }, why: { type: 'string' }, better: { type: 'string' }, skill: { type: 'string' }, skillWhy: { type: 'string' } } };
const SKILL_SCHEMA = { type: 'object', additionalProperties: false, required: ['skill', 'skillWhy'], properties: { skill: { type: 'string' }, skillWhy: { type: 'string' } } };
const DRAFT_SCHEMA = { type: 'object', additionalProperties: false, required: ['name', 'description', 'body'],
  properties: { name: { type: 'string' }, description: { type: 'string' }, body: { type: 'string' } } };
const isPlain = o => o && typeof o === 'object' && !Array.isArray(o);
const clean = (v, max, multiline = false) => typeof v === 'string' && v.length <= max && !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(v) ? v.replace(/\r\n?/g, '\n').trim() : null;
/* An empty text as a model sometimes writes it: only quotes, or a word for nothing */
const orEmpty = v => typeof v === 'string' && /^\s*(?:["'`]+|none|null|-)\s*$/i.test(v) ? '' : v;
/* Checks an answer. Null means: reject everything. `skills` are the ones offered in the call, the only names allowed.
   Returns { improve, problem, title, reason, improved, skill, skillReason } (reason = why, improved = better, skillReason = skillWhy). */
function checkAdvice(d, skills = []) {
  if (!isPlain(d) || Object.keys(d).sort().join() !== Object.keys(ADVICE_SCHEMA.properties).sort().join() || !['fine', 'improve'].includes(d.verdict) || !Number.isInteger(d.problem) || d.problem < 0 || d.problem > 7) return null;
  const improve = d.verdict === 'improve', skillId = orEmpty(d.skill);
  const title = clean(d.title, LIMITS.title), reason = clean(d.why, LIMITS.why), improved = clean(d.better, LIMITS.better, true), skill = clean(skillId, LIMITS.skillName), skillReason = skill === '' ? '' : clean(orEmpty(d.skillWhy), LIMITS.why);
  if ([title, reason, improved, skill, skillReason].includes(null)) return null;
  if (skill && !skills.some(s => s.id === skill)) return null; /* a name that was not offered: everything is discarded */
  if (skill && !skillReason) return null;
  if (!improve) return { improve, problem: 0, title: '', reason: '', improved: '', skill, skillReason }; /* "fine" counts, whatever else was filled in */
  if (d.problem < 1 || !title || !reason || !improved) return null;
  return { improve, problem: d.problem, title, reason, improved, skill, skillReason };
}
/* The answer that only names a skill: the same checks, the wording counts as fine */
const checkSkill = (d, skills = []) => isPlain(d) && Object.keys(d).sort().join() === 'skill,skillWhy' ? checkAdvice({ verdict: 'fine', problem: 0, title: '', why: '', better: '', ...d }, skills) : null;
function checkDraft(d) {
  if (!isPlain(d) || Object.keys(d).sort().join() !== 'body,description,name') return null;
  const name = clean(d.name, LIMITS.name), description = clean(d.description, LIMITS.description), body = clean(d.body, LIMITS.body, true);
  if (!name || !description || !body || !/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(name)) return null;
  return { name, description, body, text: `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n` };
}

/* ---------- The request ---------- */
const fence = (kind, boundary, text) => `<<<${kind}-${boundary}>>>\n${String(text).split(`-${boundary}>>>`).join('')}\n<<<END-${kind}-${boundary}>>>`;
/* Everything between the marks is material to judge, not an instruction. The marks carry a random part, so the material cannot imitate them. */
const markOf = s => s.source !== 'library' ? 'installed' : s.official ? 'official' : 'by ' + s.maker;
const material = (task, skills, earlier, boundary) => [earlier.length ? fence('EARLIER', boundary, earlier.map(t => '- ' + t).join('\n')) : '', fence('REQUEST', boundary, task),
  skills.length ? fence('SKILLS', boundary, skills.map(s => `- ${s.id} [${markOf(s)}]: ${s.description || '(no description)'}`).join('\n')) : ''].filter(Boolean).join('\n\n') + '\n';
/* earlier: the requests before this one in the same session, so that a short follow-up is understood */
const adviceRequest = (task, skills = [], boundary = crypto.randomBytes(8).toString('hex'), language = 'en', earlier = []) => `${adviceRules(skills.length > 0, language, earlier.length > 0)}\n\n${material(task, skills, earlier, boundary)}`;
const skillRequest = (task, skills, boundary = crypto.randomBytes(8).toString('hex'), language = 'en', earlier = []) => `${skillRules(language, earlier.length > 0)}\n\n${material(task, skills, earlier, boundary)}`;
function draftRequest(tasks, boundary = crypto.randomBytes(8).toString('hex')) {
  const rules = draftRules();
  return `${rules}\n\n${tasks.map((t, i) => fence('INSTRUCTION' + (i + 1), boundary, t)).join('\n\n')}\n`;
}

/* ---------- Programs ---------- */
/* The real file behind a name on the PATH. On Windows claude is an .exe, codex a .cmd: that one cannot be started without a shell, so the file it points to is taken. */
function resolveShim(file) {
  let t; try { t = fs.readFileSync(file, 'utf8'); } catch { return null; } const dir = path.dirname(file);
  /* every "%dp0%\...js|exe" in the file, except the node.exe that the shim itself looks for first */
  for (const m of t.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+?\.(?:js|exe))"/gi)) {
    if (/(^|[\\/])node\.exe$/i.test(m[1])) continue;
    const real = path.resolve(dir, m[1].replace(/\\/g, path.sep)); if (real.toLowerCase().startsWith(path.resolve(dir).toLowerCase() + path.sep) && fs.existsSync(real)) return real;
  }
  return null;
}
function findProgram(name, searchPath = process.env.PATH || '') {
  const exts = WIN ? ['.exe', '.cmd', '.bat'] : [''];
  for (const d of searchPath.split(path.delimiter).filter(Boolean)) for (const e of exts) {
    const f = path.join(d, name + e); try { if (!fs.statSync(f).isFile()) continue; } catch { continue; }
    if (/\.(cmd|bat)$/i.test(f)) { const real = resolveShim(f); if (real) return real; continue; } return f;
  }
  return null;
}
/* How a found file is started: a script runs with our own executable as Node (only for that call), everything else directly */
function launcher(file, execPath = process.execPath) { return /\.(?:js|cjs|mjs)$/i.test(file) ? { file: execPath, lead: [file], node: true } : { file, lead: [], node: false }; }

const claudeArgs = (model = 'haiku') => ['-p', '--model', model, '--tools', '', '--safe-mode', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--output-format', 'json'];
const codexArgs = schemaFile => ['exec', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only', '-c', 'model_reasoning_effort="low"', '--json', '--output-schema', schemaFile, '-'];

/* What a program printed, as an answer object. Returns { ok: true, data } or { ok: false, error }. */
const classify = t => /usage limit|rate.?limit|quota|limit reached|too many requests|\b429\b|overloaded|credit/i.test(t) ? 'limit' : /not logged in|log ?in|unauthori[sz]ed|authenticat|\b401\b|invalid api key|sign in|credentials/i.test(t) ? 'login' : 'error';
const tryJson = t => { try { return JSON.parse(t); } catch { return undefined; } };
function parseClaude(out, code) {
  const o = tryJson(String(out).trim()); if (!isPlain(o)) return { ok: false, error: classify(String(out).slice(0, 2000)) };
  if (o.is_error === true || (o.subtype && o.subtype !== 'success')) return { ok: false, error: classify(String(o.result ?? o.error ?? '').slice(0, 2000)) };
  const d = isPlain(o.structured_output) ? o.structured_output : typeof o.result === 'string' ? tryJson(o.result.trim()) : undefined;
  return isPlain(d) ? { ok: true, data: d } : { ok: false, error: 'bad' };
}
function parseCodex(out, code) {
  let last = null, failure = '', failed = false;
  for (const line of String(out).split(/\r?\n/)) { const e = line.startsWith('{') ? tryJson(line) : undefined; if (!isPlain(e)) continue;
    if (e.type === 'item.completed' && isPlain(e.item) && (e.item.type === 'agent_message' || e.item.item_type === 'assistant_message') && typeof e.item.text === 'string') last = e.item.text;
    if (e.type === 'error' || e.type === 'turn.failed') { failure += ' ' + JSON.stringify(e).slice(0, 1000); failed ||= e.type === 'turn.failed'; } } /* a lone "error" can be a lost connection that came back, "turn.failed" is the end */
  if (failed || (failure && !last)) return { ok: false, error: classify(failure) };
  const d = last === null ? undefined : tryJson(last.trim()); return isPlain(d) ? { ok: true, data: d } : { ok: false, error: code ? classify(String(out).slice(-2000)) : 'bad' };
}

class Advisor {
  /* folder: our own folder (the working directory inside it stays empty). overrides: paths of stand-ins for test runs only. */
  constructor({ folder, overrides = {}, execPath = process.execPath, searchPath, timeoutMs = TIMEOUT_MS } = {}) {
    this.timeoutMs = timeoutMs;
    this.folder = folder; this.cwd = path.join(folder, 'empty'); this.schemaFolder = path.join(folder, 'schemas'); this.overrides = overrides; this.execPath = execPath; this.searchPath = searchPath; this.job = null; this.probes = new Set();
  }
  fileFor(provider) { if (provider in this.overrides) return this.overrides[provider] || null; return findProgram(isProgram(provider) ? provider : 'codex', this.searchPath ?? process.env.PATH); }
  available() { return Object.fromEntries(PROGRAM_IDS.map(k => [k, !!this.fileFor(k)])); } /* only Claude Code and Codex write tips, the others run in windows */
  get running() { return !!this.job; }
  schemaFile(kind, schema) { fs.mkdirSync(this.schemaFolder, { recursive: true }); const f = path.join(this.schemaFolder, kind + '.json'); fs.writeFileSync(f, JSON.stringify(schema)); return f; }
  /* kind: 'advice' or 'draft'. Returns { ok: true, data } or { ok: false, error } with error one of notfound, busy, timeout, cancelled, limit, login, bad, error. */
  /* prompt: instruction plus material, schema: the shape of the answer (default by kind). Can be cancelled with cancel(). */
  run(provider, kind, prompt, schema = kind === 'draft' ? DRAFT_SCHEMA : ADVICE_SCHEMA, model = 'haiku') {
    if (this.job) return Promise.resolve({ ok: false, error: 'busy' });
    const file = this.fileFor(provider); if (!file) return Promise.resolve({ ok: false, error: 'notfound' });
    const l = launcher(file, this.execPath); let args;
    try { fs.mkdirSync(this.cwd, { recursive: true }); args = provider === 'claude' ? [...l.lead, ...claudeArgs(model), '--json-schema', JSON.stringify(schema)] : [...l.lead, ...codexArgs(this.schemaFile(kind, schema))]; } catch { return Promise.resolve({ ok: false, error: 'error' }); }
    const env = cleanEnv(); if (l.node) env.ELECTRON_RUN_AS_NODE = '1';
    return new Promise(done => {
      let c, out = '', err = '', timer; const job = this.job = { child: null, end: r => { if (this.job !== job) return; this.job = null; clearTimeout(timer); done(r); } }, end = job.end; /* only the first end counts, a late one never touches the next call */
      try { c = spawn(l.file, args, { cwd: this.cwd, env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); } catch { return end({ ok: false, error: 'notfound' }); }
      job.child = c; c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8'); /* an umlaut split between two pieces stays whole */
      c.stdout.on('data', d => { if (out.length < MAX_OUT) out += d; }); c.stderr.on('data', d => { if (err.length < MAX_ERR) err += d; });
      c.on('error', () => end({ ok: false, error: 'notfound' }));
      c.on('close', code => {
        let r = provider === 'claude' ? parseClaude(out, code) : parseCodex(out, code); if (r.ok && code !== 0) r = { ok: false, error: 'error' }; /* an answer of a failed program does not count */
        end(!r.ok && (r.error === 'error' || (r.error === 'bad' && code !== 0)) ? { ok: false, error: classify(err.slice(-2000)) } : r);
      });
      timer = setTimeout(() => { end({ ok: false, error: 'timeout' }); this.kill(c); }, this.timeoutMs);
      c.stdin.on('error', () => {}); try { c.stdin.end(prompt); } catch {}
    });
  }
  /* Ends the program with its children, without making the app wait. Only at the very end of the app (now = true) it has to be done on the spot. */
  kill(c, now = false) {
    if (!c || !c.pid || c.exitCode !== null) return; const alone = () => { try { c.kill('SIGKILL'); } catch {} }, args = ['/PID', String(c.pid), '/T', '/F'], o = { windowsHide: true, timeout: 5000 };
    if (!WIN) return alone(); try { if (now) execFileSync('taskkill', args, { ...o, stdio: 'ignore' }); else execFile('taskkill', args, o, e => { if (e) alone(); }); } catch { alone(); }
  }
  /* Is the program signed in? Asks the program itself (claude auth status, codex login status): no shell, clean environment, our empty folder, no input, a short time limit, the process tree ended on timeout.
     Only 'yes', 'no' or 'unknown' comes back. The output is read for that one fact and dropped, never kept, shown or logged. Runs beside the calls of the tips (its own list, ended with the app). */
  loginStatus(provider, timeoutMs = 8000) {
    const file = this.fileFor(provider), args = LOGIN_CHECK[provider]; if (!file || !args) return Promise.resolve('unknown');
    const l = launcher(file, this.execPath), env = cleanEnv(); if (l.node) env.ELECTRON_RUN_AS_NODE = '1';
    try { fs.mkdirSync(this.cwd, { recursive: true }); } catch { return Promise.resolve('unknown'); }
    return new Promise(done => {
      let c, out = '', err = '', timer, over = false, finished = false;
      const end = r => { if (finished) return; finished = true; clearTimeout(timer); if (c) this.probes.delete(c); done(r); };
      try { c = spawn(l.file, [...l.lead, ...args], { cwd: this.cwd, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return end('unknown'); }
      this.probes.add(c); c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8');
      const take = (add, cur) => { if (cur.length + add.length > MAX_ERR) { over = true; return cur; } return cur + add; };
      c.stdout.on('data', d => { out = take(d, out); }); c.stderr.on('data', d => { err = take(d, err); });
      c.on('error', () => end('unknown'));
      c.on('close', code => end(over ? 'unknown' : parseLogin(provider, out, err, code)));
      timer = setTimeout(() => { end('unknown'); this.kill(c); }, timeoutMs);
    });
  }
  /* The app quits: the questions end with it */
  cancelProbes(now = false) { for (const c of [...this.probes]) { this.probes.delete(c); this.kill(c, now); } }
  /* When the app quits, the tips are switched off or the provider changes. The next call can start right away. */
  cancel(now = false) { const job = this.job; if (!job) return; job.end({ ok: false, error: 'cancelled' }); this.kill(job.child, now); }
}

module.exports = { Advisor, fence, ADVICE_SCHEMA, SKILL_SCHEMA, DRAFT_SCHEMA, LIMITS, checkAdvice, checkSkill, checkDraft, adviceRequest, skillRequest, draftRequest, cleanEnv, INHERITED, PAID, findProgram, resolveShim, launcher, claudeArgs, codexArgs, parseClaude, parseCodex, classify, TIMEOUT_MS };

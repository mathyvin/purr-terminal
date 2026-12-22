'use strict';
/* The free checks of the diagnosis: they only look at data on this PC and never call a model. Pure functions, no state, no interface.
   Files are only read. A check returns { status, facts, notes } and never texts for the interface: facts and notes carry a code and values,
   the words come from ui/texts.js. A note is { code, weight, params, copy }: weight orders the notes (highest first), copy is a ready request or
   command in English (gaps in square brackets) that the user can copy, or null. Nothing here changes a file. */
const fs = require('node:fs');
const path = require('node:path');
const { readHead, parseHead, pluginFolders } = require('./skills');
const { PRICES } = require('./prices');

const MAX_FILE = 256 * 1024;
const note = (code, weight, params = {}, copy = null) => ({ code, weight, params, copy });
const fact = (code, params = {}) => ({ code, params });
const done = (facts, notes) => ({ status: notes.length ? 'notes' : 'ok', facts, notes: notes.sort((a, b) => b.weight - a.weight) });
const list = (a, n = 4) => a.slice(0, n).join(', ') + (a.length > n ? ', …' : '');

/* ---------- Context and cache (values reported by the status line of one window) ---------- */
function checkContext(v, now = Date.now()) {
  const ctx = v?.values?.context || null, cache = v?.extras?.cache || null, usage = v?.extras?.usage || null, age = v?.extras?.durationMs ?? null;
  if (!ctx && !cache) return { status: 'unavailable', reason: 'nodata', facts: [], notes: [] };
  const facts = [], notes = []; const pct = ctx ? Math.round(ctx.pct) : null;
  /* The status line only reports while something happens. After a pause its "warm" is old news, so the end time decides. */
  const expired = !!cache && cache.warm === true && !!cache.expiresAt && cache.expiresAt * 1000 <= now, cold = !!cache && (cache.warm === false || expired);
  if (ctx) facts.push(fact('context', { pct, tokens: ctx.tokens ?? 0, size: ctx.size ?? 0 }));
  if (age !== null && age > 0) facts.push(fact('age', { minutes: Math.round(age / 60000) }));
  if (cache) {
    if (cache.observed === false) facts.push(fact('cacheOff'));
    else {
      if (cache.hitRatio !== null) facts.push(fact('hit', { pct: Math.round(cache.hitRatio * 100), requests: cache.requests ?? 0 }));
      if (!cold && cache.warm === true && cache.expiresAt) facts.push(fact('warm', { time: cache.expiresAt * 1000 })); else if (cold) facts.push(fact('cold'));
      if (cache.misses) facts.push(fact('misses', { misses: cache.misses, requests: cache.requests ?? 0, cause: cache.lastMissCauses?.[0] || '' }));
    }
  }
  if (usage && (usage.cacheRead !== null || usage.input !== null)) facts.push(fact('last', { fresh: (usage.input || 0) + (usage.cacheWrite || 0), cached: usage.cacheRead || 0 }));
  if (pct !== null && pct >= 80) notes.push(note('ctx.full', 80, { pct }, '/compact focus on [the goal, what is open, the important files and the next step]'));
  if (age !== null && age >= 2 * 3600000 && pct !== null && pct >= 50) notes.push(note('ctx.old', 45, { hours: Math.floor(age / 3600000), pct }, 'Write a short note about the current state: goal, what is done, what is open, important files and the next step. I will continue in a fresh session after /clear.'));
  if (cache && cache.observed !== false) {
    if (cold && (cache.requests ?? 0) >= 2) notes.push(note('cache.cold', 60, { tokens: cache.recacheIfCold ?? 0 }, 'Write a short note about the current state: goal, what is done, what is open, important files and the next step. I will continue in a fresh session after /clear.'));
    if ((cache.misses ?? 0) >= 3 && cache.requests && cache.misses / cache.requests >= 0.2) notes.push(note('cache.misses', 55, { misses: cache.misses, requests: cache.requests, cause: cache.lastMissCauses?.[0] || '' }));
    if (cache.hitRatio !== null && (cache.requests ?? 0) >= 5 && cache.hitRatio < 0.5) notes.push(note('cache.low', 50, { pct: Math.round(cache.hitRatio * 100) }));
  } else if (cache?.observed === false) notes.push(note('cache.off', 30));
  /* What a note already says does not stand above it a second time */
  const said = { 'ctx.full': 'context', 'ctx.old': 'age', 'cache.cold': 'cold', 'cache.misses': 'misses', 'cache.low': 'hit', 'cache.off': 'cacheOff' }, covered = new Set(notes.map(n => said[n.code]));
  return { ...done(facts.filter(f => !covered.has(f.code)), notes), at: now };
}

/* ---------- Usage of the last days ---------- */
const pc = x => x * 100; /* not rounded here: the display rounds once, otherwise 81.47 becomes 82 */
function checkUsageResult(u) {
  const facts = [], notes = [];
  const missing = (u?.skippedLines || 0) + (u?.longLines || 0) + (u?.missed || 0), partial = missing ? [fact('skipped', { n: missing })] : [];
  if (!u || !u.messages) return { status: 'ok', facts: [fact('none', { days: u?.days ?? 7 }), ...partial], notes: [] };
  const top = (l, n) => { const head = l.slice(0, n), rest = l.slice(n).reduce((s, x) => s + x.share, 0); return { items: head.map(x => ({ name: x.name, pct: pc(x.share) })), other: pc(rest) }; };
  facts.push(fact('total', { days: u.days, n: u.messages }), fact('share')); if (u.unpriced?.length) facts.push(fact('unpriced', { names: u.unpriced.slice(0, 3) }));
  facts.push(fact('projects', top(u.byProject, 5))); facts.push(fact('models', top(u.byModel, 4)));
  facts.push(fact('subagents', { pct: pc(u.subagentShare) })); if (u.cacheShare !== null) facts.push(fact('cache', { pct: pc(u.cacheShare) }));
  facts.push(...partial);
  if (u.tokens >= 1e6 && u.subagentShare >= 0.35) notes.push(note('use.sub', 50, { pct: Math.round(u.subagentShare * 100) }, 'For [the bulky single task: long logs, test runs or a broad search], use a subagent with a smaller model that returns only a short result. Keep everything else in this session.'));
  if (u.cacheShare !== null && u.input >= 1e6 && u.cacheShare < 0.6) notes.push(note('use.cache', 55, { pct: Math.round(u.cacheShare * 100) }));
  const big = u.byModel[0]; if (u.tokens >= 1e6 && big && /opus|fable|mythos/i.test(big.name) && big.share >= 0.8) notes.push(note('use.model', 35, { name: big.name, pct: Math.round(big.share * 100) }, '/model sonnet'));
  return done(facts, notes);
}

/* ---------- Instructions: CLAUDE.md and AGENTS.md ---------- */
const FENCE = /^\s*(```|~~~)/;
/* The lines outside code blocks, in order */
const proseLines = text => { let open = false; const out = []; for (const l of String(text).split(/\r?\n/)) { if (FENCE.test(l)) { open = !open; continue; } if (!open) out.push(l); } return out; };
const stripEnd = s => { let i = s.length; while (i > 0 && ' .,;:!?'.includes(s[i - 1])) i--; return s.slice(0, i); }; /* a loop, the pattern for it takes minutes on a long row of dots */
const normalize = s => stripEnd(s.toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ')).trim();
/* Sentences of at least 30 characters and 5 words, normalized, outside code blocks */
function sentencesOf(text) {
  const out = []; for (const l of proseLines(text)) { const t = l.replace(/^\s*(?:[-*+>]|\d{1,2}[.)]|#{1,6})\s+/, ''); for (const s of t.split(/(?<=[.!?])\s+/)) { const n = normalize(s); if (n.length >= 30 && n.split(' ').length >= 5) out.push(n); } }
  return out;
}
const SHOUT = /\b(?:NEVER|ALWAYS|MUST|IMPORTANT|CRITICAL|ABSOLUTELY|DO NOT|NIEMALS|IMMER|WICHTIG|UNBEDINGT|KEINESFALLS|VERBOTEN|NIE|MUSS)\b/;
const REASON = /\b(?:because|since|so that|otherwise|why|reason|weil|damit|sonst|denn|wegen|grund|begründung)\b|->|→|—| – /i;
/* Lines with a command in capitals and no reason in the same line or the next one */
function shoutingLines(text) {
  const l = proseLines(text); let n = 0; for (let i = 0; i < l.length; i++) if (SHOUT.test(l[i]) && !REASON.test(l[i]) && !REASON.test(l[i + 1] || '')) n++; return n;
}
/* An @name without a folder only counts as a file with an ending that instruction files really import: @anna.reist is a name on a platform, not a file */
const IMPORT_ENDING = /\.(?:md|mdx|mdc|txt|json|jsonc|ya?ml|toml)$/i;
const REF = /`([^`\s]{3,120})`/g, IMPORT = /(?:^|\s)@((?:\.{0,2}\/|~\/)?[\w.-]+(?:\/[\w.@-]+)*\.[A-Za-z0-9]{1,8})(?=$|[\s.,;:)])/gm;
const PATH_LIKE = /^(?:\.{1,2}\/|~\/)?[\w.@-]+(?:\/[\w.@-]+)+\.[A-Za-z0-9]{1,8}$/, EXAMPLE = /\b(?:e\.g\.|z\. ?b\.|for example|zum beispiel|beispiel|example|such as)\b/i;
/* Files that the text names: paths with a slash and an ending in backticks, and @imports. Lines that only give an example do not count. */
function referencedFiles(text) {
  const found = new Set(); for (const l of proseLines(text)) {
    if (EXAMPLE.test(l)) continue;
    for (const m of l.matchAll(REF)) if (found.size <= 300 && PATH_LIKE.test(m[1]) && !/^https?:/i.test(m[1])) found.add(m[1]);
    for (const m of l.matchAll(IMPORT)) if (found.size <= 300 && (m[1].includes('/') || IMPORT_ENDING.test(m[1]))) found.add(m[1]);
    if (found.size > 300) break;
  }
  return [...found];
}
/* Every file of a project as a path with slashes, for names that are written from a subfolder ("architektur/x.md" under a heading "docs/"). Bounded in number, depth and time.
   complete: false means the limit came first, then nothing may be called missing because of this list. */
const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', '.nuxt', 'dist', 'build', 'out', 'target', '.venv', 'venv', '__pycache__', '.turbo', '.cache', 'coverage', '.vercel']);
function projectFiles(root, { max = 60000, ms = 1500, now = Date.now, keepCase = false } = {}) {
  const files = [], end = now() + ms; let complete = true;
  const walk = (dir, rel, depth) => {
    let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of l) {
      if (files.length >= max || now() > end) { complete = false; return; }
      if (e.isDirectory()) { if (depth < 14 && !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), rel + e.name + '/', depth + 1); else if (depth >= 14) complete = false; }
      else files.push(keepCase ? rel + e.name : (rel + e.name).toLowerCase());
    }
  };
  walk(root, '', 0); return { files, complete };
}
const countLines = t => { const l = String(t).split(/\r?\n/); while (l.length && l[l.length - 1].trim() === '') l.pop(); return l.length; };
/* Is `file` really inside `root`, also after following links? */
const isInside = (root, file) => { const r = path.relative(root, file); return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };
function reallyInside(root, file) { try { return isInside(fs.realpathSync(root), fs.realpathSync(file)); } catch { return false; } }
function readLimited(file) {
  let fd; try { const s = fs.statSync(file); if (!s.isFile()) return null; fd = fs.openSync(file, 'r'); const b = Buffer.alloc(Math.min(s.size, MAX_FILE)), n = fs.readSync(fd, b, 0, b.length, 0); return { text: b.subarray(0, n).toString('utf8').replace(/^\uFEFF/, ''), cut: s.size > MAX_FILE }; } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}
/* The instruction files of a project and of the user (read only). */
function instructionFiles(project, home) {
  const l = []; if (project) for (const [label, rel] of [['CLAUDE.md', 'CLAUDE.md'], ['.claude/CLAUDE.md', '.claude/CLAUDE.md'], ['AGENTS.md', 'AGENTS.md']]) l.push({ label, scope: 'project', file: path.join(project, ...rel.split('/')), root: project });
  if (home) { l.push({ label: '~/.claude/CLAUDE.md', scope: 'global', file: path.join(home, '.claude', 'CLAUDE.md'), root: null }, { label: '~/.codex/AGENTS.md', scope: 'global', file: path.join(home, '.codex', 'AGENTS.md'), root: null }); }
  return l.map(f => ({ ...f, ...(readLimited(f.file) || { text: null }) })).filter(f => f.text !== null);
}
function checkInstructions({ project, home }) {
  const files = instructionFiles(project, home), facts = [], notes = [];
  if (!files.length) return { status: 'ok', facts: [fact('nofiles')], notes: [] };
  for (const f of files) facts.push(fact('file', { file: f.label, lines: countLines(f.text) }));
  let listed = null; const somewhere = (root, r) => { listed ||= projectFiles(root); const want = r.replace(/^\.\//, '').toLowerCase(); if (want.startsWith('../')) return false; return !listed.complete || listed.files.some(x => x === want || x.endsWith('/' + want)); };
  for (const f of files) {
    const n = countLines(f.text); if (n > 200) notes.push(note('inst.long', 60, { file: f.label, n }, `Go through ${f.label} and propose how to bring it under 200 lines: move rarely needed parts into separate files that are imported with @path or into skills, and remove what is outdated. Keep every rule that has a reason. Show the proposal first and change nothing yet.`));
    const missing = referencedFiles(f.text).filter(r => { if (r.startsWith('~/')) return !!home && !fs.existsSync(path.join(home, r.slice(2))); if (!f.root) return false;
      const places = [path.resolve(f.root, r), path.resolve(path.dirname(f.file), r)].filter(p => isInside(f.root, p)); return places.length > 0 && !places.some(p => fs.existsSync(p)) && !somewhere(f.root, r); }); /* from the project, from the file itself, or below any folder of the project (paths are often written from a subfolder); what lies outside is not looked at */
    if (missing.length) notes.push(note('inst.missing', 70, { file: f.label, n: missing.length, names: list(missing, 3) }, `${f.label} names files that do not exist: ${missing.slice(0, 8).join(', ')}. For each one, check whether it was renamed or removed and propose the corrected or removed reference. Change nothing yet.`));
    const seen = new Map(); for (const s of sentencesOf(f.text)) seen.set(s, (seen.get(s) || 0) + 1); const twice = [...seen.values()].filter(c => c > 1).length;
    if (twice) notes.push(note('inst.dupe', 40, { file: f.label, n: twice }, `${f.label} says some things twice. Find the repeated sentences, keep each once in the best place and show me the proposal before changing anything.`));
    const shout = shoutingLines(f.text); if (shout >= 4) notes.push(note('inst.shout', 35, { file: f.label, n: shout }, `In ${f.label}, find the rules written as capital-letter commands (NEVER, ALWAYS, MUST ...) without a reason. For each, propose a calm sentence that gives the reason, or remove it if it changes nothing. Show the proposal first.`));
  }
  const pro = files.find(f => f.scope === 'project' && f.label === 'CLAUDE.md'), glo = files.find(f => f.label === '~/.claude/CLAUDE.md');
  if (pro && glo) { const g = new Set(sentencesOf(glo.text)), n = new Set(sentencesOf(pro.text).filter(s => g.has(s))).size; if (n) notes.push(note('inst.both', 40, { n }, 'Some sentences are in both the project CLAUDE.md and the global ~/.claude/CLAUDE.md. Keep each in one place (global rules for everything, project rules only for this project) and show me the proposal first.')); }
  const a = files.find(f => f.scope === 'project' && f.label === 'CLAUDE.md'), b = files.find(f => f.scope === 'project' && f.label === 'AGENTS.md');
  if (a && b && !/@AGENTS\.md/.test(a.text) && !/@CLAUDE\.md/.test(b.text)) {
    const sa = new Set(sentencesOf(a.text)), sb = new Set(sentencesOf(b.text)), onlyA = [...sa].filter(s => !sb.has(s)).length, onlyB = [...sb].filter(s => !sa.has(s)).length;
    if (sa.size >= 5 && sb.size >= 5 && ((onlyA >= 5 && onlyA / sa.size >= 0.4) || (onlyB >= 5 && onlyB / sb.size >= 0.4))) notes.push(note('inst.split', 30, { a: onlyA, b: onlyB }, 'CLAUDE.md and AGENTS.md of this project have different rules. If both tools should follow the same rules, keep them in AGENTS.md and import them into CLAUDE.md with the line @AGENTS.md. Show me the differences first and change nothing yet.'));
  }
  return done(facts, notes);
}

/* ---------- Skills ---------- */
const NAME = /^[A-Za-z0-9][\w:.-]{0,63}$/;
const WHEN = /\b(?:use when|use this|use for|use it|when|whenever|if the user|if you|trigger|invoke|should be used|is used|wenn|sobald|bei|beim|verwende|verwenden|nutze|nutzen|benutze|einsetzen|immer wenn)\b/i;
const LONG_DESCRIPTION = 600, TOTAL_CHARS = 12000;
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
/* Every skill folder with its own name and description, duplicates included. source: project, user or plugin. */
function allSkills({ project, home }) {
  const out = [], scan = (dir, source, prefix) => {
    let names; try { names = fs.readdirSync(dir); } catch { return; }
    for (const d of names.sort()) {
      if (out.length >= 800) return; const folder = path.join(dir, d); if (!isDir(folder)) continue;
      const head = readHead(path.join(folder, 'SKILL.md')); if (head === null) continue; const meta = parseHead(head) || {};
      const own = NAME.test(meta.name || '') ? meta.name : NAME.test(d) ? d : null; if (!own) continue;
      const front = head.split(/\r?\n---\s*(?:\r?\n|$)/)[0] || '', hidden = /^disable-model-invocation:\s*true\b/im.test(front);
      out.push({ id: prefix ? `${prefix}:${own}` : own, name: own, source, folder: d, dir: folder, description: String(meta.description ?? '').replace(/\s+/g, ' ').trim(), inContext: !hidden });
    }
  };
  if (project) scan(path.join(project, '.claude', 'skills'), 'project', ''); if (home) { scan(path.join(home, '.claude', 'skills'), 'user', ''); for (const p of pluginFolders(home, project)) scan(p.dir, 'plugin', p.prefix); }
  return out;
}
function checkSkills({ project, home }) {
  const all = allSkills({ project, home }), facts = [], notes = [];
  if (!all.length) return { status: 'ok', facts: [fact('noskills')], notes: [] };
  const own = all.filter(s => s.source !== 'plugin'), count = k => all.filter(s => s.source === k).length;
  facts.push(fact('skills', { project: count('project'), user: count('user'), plugin: count('plugin') }));
  const byName = new Map(); for (const s of own) (byName.get(s.name) || byName.set(s.name, []).get(s.name)).push(s);
  const real = d => { try { return fs.realpathSync(d).toLowerCase(); } catch { return d.toLowerCase(); } }; /* a link to the same folder is the same skill, not a copy */
  const dupes = [...byName.entries()].filter(([, l]) => new Set(l.map(s => real(s.dir))).size > 1).map(([n]) => n);
  if (dupes.length) notes.push(note('skill.dupe', 55, { n: dupes.length, names: list(dupes, 4) }, `These skill names exist in more than one place: ${dupes.slice(0, 8).join(', ')}. For each, compare the copies, tell me which one is current, and propose which to keep. Change nothing yet.`));
  const none = own.filter(s => !s.description); if (none.length) notes.push(note('skill.nodesc', 65, { n: none.length, names: list(none.map(s => s.id), 4) }, `These skills have no description: ${none.slice(0, 8).map(s => s.id).join(', ')}. For each, write a description of one or two sentences that says what it does and when to use it. Show the proposals first.`));
  const long = own.filter(s => s.inContext && s.description.length > LONG_DESCRIPTION); if (long.length) notes.push(note('skill.long', 50, { n: long.length, names: list(long.map(s => s.id), 4), chars: Math.max(...long.map(s => s.description.length)) }, `These skill descriptions are very long and stand in every session: ${long.slice(0, 8).map(s => s.id).join(', ')}. For each, shorten the description to what it does and when to use it, and move details into the skill body. Show the proposals first.`));
  const nowhen = own.filter(s => s.inContext && s.description && s.description.length <= LONG_DESCRIPTION && !WHEN.test(s.description)); if (nowhen.length) notes.push(note('skill.nowhen', 25, { n: nowhen.length, names: list(nowhen.map(s => s.id), 4) }, `The descriptions of these skills do not say when to use them: ${nowhen.slice(0, 8).map(s => s.id).join(', ')}. For each, propose a description that starts with what it does and ends with "Use when [situation]". Show the proposals first.`));
  const chars = all.filter(s => s.inContext).reduce((n, s) => n + s.description.length, 0); facts.push(fact('chars', { chars, tokens: Math.round(chars / 4) }));
  if (chars > TOTAL_CHARS) notes.push(note('skill.total', 45, { chars, tokens: Math.round(chars / 4) }));
  return done(facts, notes);
}

/* ---------- Models: names of Claude models in the code of the project ---------- */
/* Code and settings only. Notes, reports and measurements (md, json) name old models on purpose. A real .env is never opened, only its example. */
const MODEL_FILE = /(?:\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|cs|php|swift|sh|zsh|ps1|ya?ml|toml)|(?:^|\/)\.env\.(?:example|sample|template))$/i;
/* claude-opus-5-5, claude-opus-4-20250514 and the old order claude-3-5-sonnet. Not inside a longer name (my-claude-opus-5). */
const MODEL_NAME = /(?<![\w-])claude-(?:(fable|mythos|opus|sonnet|haiku)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?|(\d)(?:-(\d))?-(opus|sonnet|haiku))(?![a-z]|-\d{1,2}(?!\d))/g;
const rank = v => { const [a, b = 0] = v.split('.').map(Number); return a * 100 + b; };
const newestOf = family => Object.keys(PRICES[family]).sort((a, b) => rank(b) - rank(a))[0];
const shown = (family, version) => family[0].toUpperCase() + family.slice(1) + '\u00a0' + version;
/* The models a text names, each once: { family, version } */
function modelsIn(text) {
  const found = new Map(); for (const m of String(text).matchAll(MODEL_NAME)) { const family = m[1] || m[6], version = (m[2] || m[4]) + (m[3] || m[5] ? '.' + (m[3] || m[5]) : ''); found.set(family + ' ' + version, { family, version }); }
  return [...found.values()];
}
/* Reads in small steps so that the app stays reachable. Bounded in number and time; what was left out is said. */
async function checkModels({ project, flag = {}, onProgress, max = 8000, ms = 10000, now = Date.now }) {
  const all = projectFiles(project, { keepCase: true }), files = all.files.filter(f => MODEL_FILE.test(f) && !f.startsWith('.claude/worktrees/')), end = now() + ms, found = new Map(); let complete = all.complete && files.length <= max, pause = now(), withModel = 0;
  for (const [i, rel] of files.slice(0, max).entries()) {
    if (now() - pause > 15) { onProgress?.(i, files.length); await new Promise(r => setImmediate(r)); pause = now(); if (flag.cancelled) return { status: 'unavailable', reason: 'cancelled', facts: [], notes: [] }; if (pause > end) { complete = false; break; } }
    const file = path.join(project, rel), t = reallyInside(project, file) ? readLimited(file) : null; if (!t) continue; if (t.cut) complete = false;
    const models = modelsIn(t.text); if (models.length) withModel++; for (const m of models) { const k = m.family + ' ' + m.version; (found.get(k) || found.set(k, { ...m, files: [] }).get(k)).files.push(rel); }
  }
  const models = [...found.values()].sort((a, b) => a.family.localeCompare(b.family) || rank(b.version) - rank(a.version)), facts = [], notes = [];
  facts.push(models.length ? fact('ids', { n: withModel, names: list(models.map(m => shown(m.family, m.version)), 8) }) : fact('noids')); if (!complete) facts.push(fact('partial'));
  for (const family of new Set(models.map(m => m.family))) {
    const newest = newestOf(family), old = models.filter(m => m.family === family && rank(m.version) < rank(newest)); if (!old.length) continue;
    const id = v => `claude-${family}-${v.replace('.', '-')}`, where = [...new Set(old.flatMap(m => m.files))];
    notes.push(note('model.old', 45, { names: list(old.map(m => shown(family, m.version)), 4), newest: shown(family, newest), n: where.length }, `/claude-api migrate all files of this project from ${old.map(m => m.version).map(v => shown(family, v).replace('\u00a0', ' ')).join(', ')} to ${id(newest)}. The old names are in ${where.slice(0, 8).join(', ')}${where.length > 8 ? ` and ${where.length - 8} more files` : ''}. Also adapt the request settings the new model rejects, run the tests, and leave price tables and notes about past measurements as they are.`));
  }
  return done(facts, notes);
}

module.exports = { checkModels, modelsIn, projectFiles, checkContext, checkUsageResult, checkInstructions, checkSkills, allSkills, instructionFiles, reallyInside, readLimited, referencedFiles, sentencesOf, shoutingLines, countLines, note, MAX_FILE, LONG_DESCRIPTION, TOTAL_CHARS };

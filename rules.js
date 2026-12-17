'use strict';
/* Shared rules: CLAUDE.md (Claude Code) and AGENTS.md (Codex). Target state: the shared rules are in AGENTS.md, CLAUDE.md starts with
   the line @AGENTS.md and below it holds only what is for Claude alone. Everything that reads or writes files is here, the interface
   only shows. Data loss is the worst possible error, so: every line of the old files must stand somewhere afterwards (checked before
   writing), a backup comes first, the checksum is compared right before writing, files are written as .tmp and renamed, and a failed
   second write puts the first file back from the backup. Links and files that lead out of the project are never touched. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { reallyInside } = require('./checks');

const MAX_BYTES = 1 << 20, CODEX_LIMIT = 32 * 1024, KEEP_BACKUPS = 20, CODEX_HEAD = 'Nur für Codex', CLAUDE_HEAD = 'Nur für Claude';
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const isBlank = l => l.trim() === '';
const sig = lines => lines.join('\n'); /* exact: indentation and blank lines can carry meaning (code, nested lists) */

/* ---------- Reading one file (null: missing, {locked}: must not be touched) ---------- */
function readFileSafe(file, root) {
  let st; try { st = fs.lstatSync(file); } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? { exists: false, sha: null, lines: [] } : { locked: 'unreadable' }; }
  if (st.isSymbolicLink() || !st.isFile()) return { locked: 'link' };
  if (root && !reallyInside(root, file)) return { locked: 'outside' };
  if (st.size > MAX_BYTES) return { locked: 'big' };
  let buf; try { buf = fs.readFileSync(file); } catch { return { locked: 'unreadable' }; }
  const bom = buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF, body = bom ? buf.subarray(3) : buf, text = body.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(body) || text.includes('\0')) return { locked: 'encoding' };
  let crlf = 0, lf = 0, cr = 0; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); if (c === 13) { if (text.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; } else if (c === 10) lf++; }
  if (cr || (crlf && lf)) return { locked: 'mixed' };
  const eol = crlf ? '\r\n' : '\n', lines = text === '' ? [] : text.split(eol), finalEol = lines.length > 0 && lines[lines.length - 1] === ''; if (finalEol) lines.pop();
  return { exists: true, buf, sha: sha(buf), bom, eol, finalEol, lines };
}
const render = (lines, meta) => Buffer.concat([meta.bom ? Buffer.from([0xEF, 0xBB, 0xBF]) : Buffer.alloc(0), Buffer.from(lines.length ? lines.join(meta.eol) + (meta.finalEol ? meta.eol : '') : '', 'utf8')]);

/* ---------- Sections ---------- */
/* A heading of level 1 to 6 as { level, title }, or null. Linear, no patterns, so long lines cannot hang it. */
function headingOf(line) {
  let i = 0; while (i < 3 && line[i] === ' ') i++;
  let n = 0; while (line[i + n] === '#') n++;
  if (n < 1 || n > 6) return null; const rest = line.slice(i + n); if (rest !== '' && rest[0] !== ' ' && rest[0] !== '\t') return null;
  let t = rest.trim(); let e = t.length; while (e > 0 && t[e - 1] === '#') e--; if (e < t.length && (e === 0 || t[e - 1] === ' ' || t[e - 1] === '\t')) t = t.slice(0, e).trim();
  return { level: n, title: t };
}
const titleKey = t => t.trim().toLowerCase().replace(/\s+/g, ' ');
const isBlockTitle = (t, kind) => { const k = titleKey(t); return kind === 'codex' ? k === 'nur für codex' || k === 'nur fuer codex' || k === 'codex only' : k === 'nur für claude' || k === 'nur fuer claude' || k === 'claude only'; };
function trimEdges(lines) { let a = 0, b = lines.length; while (a < b && isBlank(lines[a])) a++; while (b > a && isBlank(lines[b - 1])) b--; return lines.slice(a, b); }
/* Cut at headings of level 1 and 2 (outside code fences). A heading "Nur für Codex" / "Nur für Claude" takes everything up to the end of the file. */
function splitSections(lines, blockKind) {
  const out = []; let cur = { title: '', block: false, lines: [] }, fence = '';
  const push = () => { const l = trimEdges(cur.lines); if (l.length) out.push({ title: cur.title, block: cur.block, lines: l }); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], f = /^ {0,3}(`{3,}|~{3,})/.exec(line.slice(0, 200));
    if (fence) { cur.lines.push(line); if (f && f[1][0] === fence && !line.trim().slice(3).replace(/[`~]/g, '').trim()) fence = ''; continue; }
    if (f) { fence = f[1][0]; cur.lines.push(line); continue; }
    const h = headingOf(line);
    if (h && h.level <= 2) { push(); cur = { title: h.title, block: !!blockKind && isBlockTitle(h.title, blockKind), lines: [line] }; if (cur.block) { cur.lines = cur.lines.concat(lines.slice(i + 1)); break; } continue; }
    cur.lines.push(line);
  }
  push(); return out;
}

/* Where CLAUDE.md refers to AGENTS.md: `lines` are the numbers of lines that hold nothing but the reference, inline says whether it stands inside a sentence.
   Claude Code follows it anywhere in the file, but not in code. What stands in a code block is an example and stays content. */
function findLinks(lines, links) {
  const at = new Set(); let inline = false, fence = '';
  lines.forEach((line, i) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line.slice(0, 200)); if (fence) { if (f && f[1][0] === fence) fence = ''; return; } if (f) { fence = f[1][0]; return; }
    if (!links.some(l => line.includes(l))) return; if (links.includes(line.trim()) && !/^(?: {4}|\t)/.test(line)) { at.add(i); return; }
    const plain = line.split('`').filter((_, k) => k % 2 === 0).join(' '); if (plain.split(/\s+/).some(w => links.some(l => w.startsWith(l) && !/^[\w/-]/.test(w.slice(l.length))))) inline = true;
  });
  return { at, inline };
}
/* ---------- Analysis ---------- */
/* c, a: results of readFileSafe (not locked). links: the lines that count as the reference to AGENTS.md. */
function analyze(c, a, links) {
  const ref = findLinks(c.lines, links), hasLink = ref.at.size > 0 || ref.inline, cl = c.lines.filter((l, i) => !ref.at.has(i)); /* a line that is only the reference is no content */
  const cs = splitSections(cl, 'claude'), as = splitSections(a.lines, 'codex'), items = [];
  const aKeys = new Map(); as.forEach((s, i) => { if (!s.block) aKeys.set(sig(s.lines), i); });
  const matched = new Set();
  cs.forEach((s, i) => { const k = !s.block ? aKeys.get(sig(s.lines)) : undefined; if (k !== undefined && !matched.has(k)) { matched.add(k); items.push({ src: 'both', title: s.title, lines: s.lines, order: k }); } else items.push({ src: 'claude', title: s.title, lines: s.lines, block: s.block, order: i }); });
  as.forEach((s, i) => { if (!matched.has(i)) items.push({ src: 'agents', title: s.title, lines: s.lines, block: s.block, order: i }); });
  const aTitles = new Map(items.filter(x => x.src === 'agents' && !x.block && x.title).map(x => [titleKey(x.title), x]));
  for (const x of items) if (x.src === 'claude' && !x.block && x.title && aTitles.has(titleKey(x.title))) x.conflict = true, aTitles.get(titleKey(x.title)).conflict = true;
  const cHas = c.exists && cs.length > 0, aHas = a.exists && as.length > 0; let state;
  if (!cHas && !aHas) state = 'none'; else if (!aHas) state = 'only-claude'; else if (!cHas) state = hasLink ? 'linked' : 'only-agents';
  else if (hasLink) state = items.some(x => x.src === 'both') ? 'duplicate' : 'linked'; else state = 'both';
  const seed = state === 'only-claude' || state === 'only-agents';
  items.forEach((x, i) => { x.id = 'i' + i; x.choice = x.block ? (x.src === 'agents' ? 'codex' : 'claude') : x.src === 'claude' ? (seed ? 'both' : 'claude') : 'both'; x.bytes = x.lines.reduce((s, l) => s + Buffer.byteLength(l) + 1, 0); });
  return { state, hasLink, links, sections: { claude: cs.map(s => s.lines), agents: as.map(s => s.lines) }, items, conflict: items.some(x => x.conflict) };
}

/* Result of the choices: new lines for both files (null: file stays missing), and what changed. */
function build(an, choices, c, a, link) {
  const ch = x => choices[x.id] ?? x.choice, by = (w, o) => an.items.filter(x => ch(x) === w && (!o || o(x)));
  const aOrder = x => x.src === 'claude' ? 1e6 + x.order : x.order;
  const shared = by('both').sort((x, y) => aOrder(x) - aOrder(y)), codex = by('codex'), claude = by('claude').sort((x, y) => (x.block ? 1 : 0) - (y.block ? 1 : 0) || x.order - y.order);
  const join = parts => { let o = []; for (const p of parts) { if (o.length) o.push(''); o = o.concat(p); } return o; };
  const codexParts = codex.filter(x => x.block).map(x => x.lines).concat(codex.filter(x => !x.block).map(x => x.lines));
  if (codexParts.length && !codex.some(x => x.block)) codexParts.unshift(['## ' + CODEX_HEAD]);
  const aLines = join(shared.map(x => x.lines).concat(codex.length ? [join(codexParts)] : []));
  const cBody = join(claude.map(x => x.lines)), withLink = aLines.length > 0 && (c.exists || a.exists);
  const inBody = findLinks(cBody, an.links).inline; /* the reference stands in a sentence that stays in CLAUDE.md: no second one */
  const cLines = withLink && !inBody ? [link, ...(cBody.length ? [''].concat(cBody) : [])] : cBody;
  const meta = (f, other) => ({ bom: f.exists ? f.bom : false, eol: f.exists ? f.eol : (other.exists ? other.eol : '\n'), finalEol: f.exists && f.lines.length ? f.finalEol : true });
  const shape = lines => JSON.stringify(splitSections(lines, '').map(s => s.lines)); /* the same sections in the same order: only the gaps between them differ, that is no change */
  const out = {}, file = (f, other, lines) => { if (!f.exists && !lines.length) return null; const same = f.exists && shape(f.lines) === shape(lines); return { lines, changed: !same, buf: same ? f.buf : render(lines, meta(f, other)) }; };
  out.agents = file(a, c, aLines); out.claude = file(c, a, cLines);
  out.warnings = out.agents && out.agents.buf.length > CODEX_LIMIT ? ['big'] : [];
  return out;
}
/* The safety net: every section of the old files must stand word for word, in one piece, in what is really going to be written. */
function linesKept(an, out) {
  const now = [out.claude, out.agents].filter(Boolean).map(f => '\n' + textOf(f.buf) + '\n');
  return [...an.sections.claude, ...an.sections.agents].every(s => { const t = '\n' + s.join('\n') + '\n'; return now.some(n => n.includes(t)); });
}
const textOf = buf => buf.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/* Which sections of an already set up project may move to AGENTS.md without a click: only new ones, with a title that is not known, no conflict. */
function pendingItems(an, record) { return an.state === 'linked' && record ? an.items.filter(x => x.src === 'claude' && !x.block && !(record.known || []).includes(titleKey(x.title))) : []; }
function autoCandidates(an, record, enabled) {
  if (!enabled || !record || !Array.isArray(record.known) || an.state !== 'linked') return null;
  const p = pendingItems(an, record); return p.length && p.every(x => x.title && !x.conflict && x.lines.filter(l => !isBlank(l)).length > 1) ? p.map(x => x.id) : null;
}

/* ---------- Writing ---------- */
/* Writes next to the file under a name of its own and renames. Only a temporary file that this call created is ever removed. */
function atomicWrite(file, buf, deps) {
  const tmp = `${file}.${crypto.randomUUID()}.tmp`; let mine = false;
  try { fs.writeFileSync(tmp, buf, { flag: 'wx' }); mine = true; deps.rename(tmp, file); mine = false; } catch (e) { if (mine) try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
  if (shaOf(file) !== sha(buf)) throw Object.assign(new Error('verify'), { code: 'verify' });
}
const shaOf = f => { try { return sha(fs.readFileSync(f)); } catch { return null; } };
const unchanged = (file, want) => shaOf(file) === (want ?? null);
const backupBase = (dataDir, key) => path.join(dataDir, 'rules-backups', crypto.createHash('sha1').update(key).digest('hex').slice(0, 12));
const BACKUP_ID = /^\d{13}-\d{1,4}$/, BACKUP_NAME = { claude: 'CLAUDE.md', agents: 'AGENTS.md' };
function pruneBackups(base) { try { const l = fs.readdirSync(base).filter(x => BACKUP_ID.test(x)).sort(); for (const x of l.slice(0, Math.max(0, l.length - KEEP_BACKUPS))) fs.rmSync(path.join(base, x), { recursive: true, force: true }); } catch {} }
const readTarget = t => ({ c: readFileSafe(t.claudeFile, t.root), a: readFileSafe(t.agentsFile, t.root) });
const tokenOf = (c, a) => (c.sha || '-') + ':' + (a.sha || '-');

/* target: { key, root, claudeFile, agentsFile, links, dataDir }. expect: token from the moment the files were shown. deps: { rename, busy, beforeWrite } for tests. */
function applyPlan(target, expect, choices, deps = {}) {
  deps = { rename: fs.renameSync, ...deps }; const { c, a } = readTarget(target);
  if (c.locked || a.locked) return { ok: false, error: 'locked' };
  if (deps.busy?.()) return { ok: false, error: 'busy' };
  if (tokenOf(c, a) !== expect) return { ok: false, error: 'changed' };
  const an = analyze(c, a, target.links), clean = {}; for (const [k, v] of Object.entries(choices || {})) if (an.items.some(x => x.id === k) && ['both', 'claude', 'codex'].includes(v)) clean[k] = v;
  const out = build(an, clean, c, a, target.links[0]);
  if (!linesKept(an, out)) return { ok: false, error: 'lost' };
  const claudeKnown = out.claude ? splitSections(out.claude.lines.filter((l, i) => !(i === 0 && target.links.includes(l.trim()))), 'claude').map(s => titleKey(s.title)) : [];
  const todo = [['agents', target.agentsFile, a, out.agents], ['claude', target.claudeFile, c, out.claude]].filter(([, , , o]) => o && o.changed);
  if (!todo.length) return { ok: true, noop: true, claudeKnown };
  const base = backupBase(target.dataDir, target.key); let id, dir; for (let n = 0; ; n++) { id = Date.now() + '-' + n; dir = path.join(base, id); if (!fs.existsSync(dir)) break; }
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, , f] of todo) if (f.exists) { const b = path.join(dir, BACKUP_NAME[name]); fs.writeFileSync(b, f.buf); if (shaOf(b) !== f.sha) throw new Error('backup'); }
  } catch { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} return { ok: false, error: 'backup' }; }
  deps.beforeWrite?.();
  /* Right before every write BOTH files must be as expected: the one that is replaced, and the other one, because it holds (or will hold) what is taken out here.
     If somebody else saved in between, their version stays, and only what this call wrote itself is put back. */
  const files = { agents: target.agentsFile, claude: target.claudeFile }, want = { agents: a.sha, claude: c.sha }, done = [];
  const asExpected = () => { if (!unchanged(files.agents, want.agents) || !unchanged(files.claude, want.claude)) throw Object.assign(new Error('changed'), { code: 'changed' }); };
  try {
    asExpected();
    for (const [name, file, , o] of todo) {
      if (deps.busy?.()) throw Object.assign(new Error('busy'), { code: 'busy' }); asExpected();
      try { atomicWrite(file, o.buf, deps); } catch (e) { throw e.code === 'verify' ? Object.assign(e, { code: 'changed' }) : e; } /* other content right after our rename can only come from somebody else: it stays, the old state is in the backup */
      want[name] = sha(o.buf); done.push(name);
    }
    asExpected();
  } catch (e) {
    for (const name of done.reverse()) {
      const [, file, f] = todo.find(x => x[0] === name); if (!unchanged(file, want[name])) continue; /* somebody else's version by now: hands off */
      try { if (f.exists) atomicWrite(file, f.buf, { rename: fs.renameSync }); else fs.rmSync(file, { force: true }); } catch { return { ok: false, error: 'restore', backupId: id }; }
    }
    return { ok: false, error: e.code === 'changed' || e.code === 'busy' ? e.code : 'write', backupId: id };
  }
  const after = {}; for (const [name, , f, o] of todo) after[name] = { before: f.exists ? f.sha : null, after: sha(o.buf) };
  let undoable = true; try { fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ key: target.key, at: Date.now(), files: after })); } catch { undoable = false; } /* the files are written and the backup is there, only the button for undo is missing */
  pruneBackups(base); return { ok: true, backupId: undoable ? id : null, changed: todo.map(x => x[0]), claudeKnown };
}

/* Restore the state before a change, byte for byte. Only if the files are still exactly as that change left them. */
function undoPlan(target, backupId, deps = {}) {
  deps = { rename: fs.renameSync, ...deps }; if (typeof backupId !== 'string' || !BACKUP_ID.test(backupId)) return { ok: false, error: 'none' };
  const dir = path.join(backupBase(target.dataDir, target.key), backupId); let m; try { m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return { ok: false, error: 'none' }; }
  if (m.key !== target.key || m.undone) return { ok: false, error: 'none' };
  if (deps.busy?.()) return { ok: false, error: 'busy' };
  const files = { agents: target.agentsFile, claude: target.claudeFile }, ops = [];
  for (const name of ['claude', 'agents']) {
    const e = m.files?.[name]; if (!e) continue; const file = files[name]; let st = null; try { st = fs.lstatSync(file); } catch {} if (st && (st.isSymbolicLink() || !st.isFile())) return { ok: false, error: 'locked' };
    if (!unchanged(file, e.after)) return { ok: false, error: 'changed' };
    ops.push({ name, file, before: e.before, after: e.after, prior: st ? fs.readFileSync(file) : null, data: e.before ? fs.readFileSync(path.join(dir, BACKUP_NAME[name])) : null });
    const op = ops[ops.length - 1]; if (e.before && sha(op.data) !== e.before) return { ok: false, error: 'backup' }; if (op.prior && sha(op.prior) !== e.after) return { ok: false, error: 'changed' };
  }
  const done = [];
  try {
    for (const o of ops) { if (!ops.every(x => unchanged(x.file, done.includes(x) ? x.before : x.after))) throw Object.assign(new Error('changed'), { code: 'changed' }); if (o.data) atomicWrite(o.file, o.data, deps); else fs.rmSync(o.file, { force: true }); done.push(o); }
  } catch (e) { for (const o of done.reverse()) { try { if (!unchanged(o.file, o.before)) continue; if (o.prior) atomicWrite(o.file, o.prior, { rename: fs.renameSync }); else fs.rmSync(o.file, { force: true }); } catch {} } return { ok: false, error: e.code === 'changed' ? 'changed' : 'write' }; }
  m.undone = true; try { fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m)); } catch {}
  return { ok: true };
}
/* May this backup still be undone? (the files are as the change left them) */
function canUndo(target, backupId) {
  if (typeof backupId !== 'string' || !BACKUP_ID.test(backupId)) return false;
  try { const m = JSON.parse(fs.readFileSync(path.join(backupBase(target.dataDir, target.key), backupId, 'manifest.json'), 'utf8')); if (m.key !== target.key || m.undone) return false; const f = { agents: target.agentsFile, claude: target.claudeFile }; return Object.entries(m.files).every(([n, e]) => f[n] && unchanged(f[n], e.after)); } catch { return false; }
}

/* ---------- The part that knows the projects ---------- */
const LINK_PROJECT = ['@AGENTS.md', '@./AGENTS.md'], LINK_GLOBAL = ['@~/.codex/AGENTS.md'];
const GLOBAL = 'global';
class Rules {
  /* o: { quietMs (how long CLAUDE.md must rest before something moves by itself), codexInstalled(): bool, dataDir, home, projectsOf(): string[], busyOf(project): bool, memory: { load, save }, onChange(snapshot, event) } */
  constructor(o) { this.o = o; this.mem = this.loadMem(); this.auto = true; this.snap = null; this.timer = null; this.watchers = new Map(); this.busyRuns = false; this.closed = false; }
  loadMem() { const m = this.o.memory.load(); return m && typeof m === 'object' && m.projects && typeof m.projects === 'object' ? m : { v: 1, projects: {} }; }
  save() { try { this.o.memory.save(this.mem); } catch {} }
  rec(key) { return this.mem.projects[key] || (this.mem.projects[key] = {}); }
  targetOf(key) {
    if (key === GLOBAL) { const h = this.o.home; return h ? { key, global: true, root: null, claudeFile: path.join(h, '.claude', 'CLAUDE.md'), agentsFile: path.join(h, '.codex', 'AGENTS.md'), links: LINK_GLOBAL, dataDir: this.o.dataDir } : null; }
    if (typeof key !== 'string' || !this.o.projectsOf().includes(key)) return null;
    return { key, global: false, root: key, claudeFile: path.join(key, 'CLAUDE.md'), agentsFile: path.join(key, 'AGENTS.md'), links: LINK_PROJECT, dataDir: this.o.dataDir };
  }
  configure(o) { if (o && typeof o === 'object') { this.auto = o.auto !== false; this.touch(0); } return this.snapshot(); }
  keys() { return [...new Set(this.o.projectsOf())].concat(this.o.home ? [GLOBAL] : []); }
  evaluate(key) {
    const t = this.targetOf(key); if (!t) return null; const { c, a } = readTarget(t); if (c.locked || a.locked) return { key, state: 'locked', reason: c.locked || a.locked, name: this.nameOf(key) };
    const an = analyze(c, a, t.links), r = this.mem.projects[key], pending = pendingItems(an, r);
    return { key, global: t.global, name: this.nameOf(key), state: an.state, conflict: pending.some(x => x.conflict), pending: pending.length, muted: !!r?.muted, setUp: !!r?.known, token: tokenOf(c, a), undo: r?.last && canUndo(t, r.last.id) ? r.last.id : null, undoAt: r?.last?.at || 0, an, t, c, a, r };
  }
  nameOf(key) { return key === GLOBAL ? '' : path.basename(key) || key; }
  /* What is worth a hint: only differences that the user can do something about */
  hintKind(e) { if (!e || e.muted || e.state === 'locked' || e.state === 'none') return null; if (e.state === 'linked') return e.pending ? (e.conflict ? 'both' : 'pending') : null;
    if (e.state === 'only-claude' && this.o.codexInstalled?.() === false) return null; /* who does not use Codex needs no AGENTS.md */
    if (e.state === 'only-agents' && e.t.root && fs.existsSync(path.join(e.t.root, '.claude', 'CLAUDE.md'))) return null; /* the other place for the file of Claude */
    return e.state; }
  snapshot() { return this.snap || { auto: this.auto, hints: [] }; }
  compute() {
    const hints = [];
    for (const key of this.keys()) { const e = this.evaluate(key); const kind = this.hintKind(e); if (kind || e?.undo && Date.now() - e.undoAt < 900000) hints.push({ key, global: key === GLOBAL, name: e.name, kind, undo: e.undo || null, state: e.state }); }
    return { auto: this.auto, hints };
  }
  /* The one unambiguous case moves by itself: a new section in CLAUDE.md of a project that was set up by a click before. */
  runAuto() {
    const done = [];
    for (const key of this.keys()) {
      if (key === GLOBAL) continue; const e = this.evaluate(key); if (!e || e.state === 'locked' || this.o.busyOf(key)) continue; const ids = autoCandidates(e.an, e.r, this.auto); if (!ids) continue;
      let age = 0; try { age = Date.now() - fs.statSync(e.t.claudeFile).mtimeMs; } catch { continue; } const rest = (this.o.quietMs ?? 60000) - age; if (rest > 0) { this.again = Math.min(this.again || Infinity, rest + 100); continue; } /* somebody may still be writing: wait until the file has rested */
      const r = applyPlan(e.t, e.token, Object.fromEntries(ids.map(i => [i, 'both'])), { busy: () => this.o.busyOf(key) });
      if (r.ok && !r.noop) { this.rec(key).last = { id: r.backupId, at: Date.now(), auto: true }; this.save(); done.push({ key, name: e.name, id: r.backupId }); }
    }
    return done;
  }
  touch(delay = 400) {
    if (this.closed) return; clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), delay);
  }
  refresh() {
    if (this.closed) return; let done = []; try { done = this.runAuto(); } catch {}
    if (this.again) { const d = this.again; this.again = 0; this.touch(d); }
    const s = this.compute(), changed = JSON.stringify(s) !== JSON.stringify(this.snap); this.snap = s; this.watch();
    if (changed || done.length) this.o.onChange(s, done.length ? { auto: done } : null);
  }
  /* Watch the project folders (not recursively) for CLAUDE.md and AGENTS.md */
  watch() {
    const dirs = new Set(this.keys().map(k => k === GLOBAL ? null : k).filter(Boolean)); if (this.o.home) { dirs.add(path.join(this.o.home, '.claude')); dirs.add(path.join(this.o.home, '.codex')); }
    for (const [d, w] of this.watchers) if (!dirs.has(d)) { try { w.close(); } catch {} this.watchers.delete(d); }
    for (const d of dirs) if (!this.watchers.has(d)) { try { const w = fs.watch(d, { persistent: false }, (_e, f) => { if (!f || /^(CLAUDE|AGENTS)\.md/i.test(String(f))) this.touch(); }); w.on('error', () => { this.watchers.delete(d); }); this.watchers.set(d, w); } catch {} }
  }
  /* The sheet: what is in both files and what the default choices give */
  open(key) {
    const e = this.evaluate(key); if (!e) return null; if (e.state === 'locked') return { key, name: e.name, global: key === GLOBAL, locked: e.reason };
    return { key, name: e.name, global: e.global, state: e.state, token: e.token, setUp: e.setUp, undo: e.undo, link: e.t.links[0], items: e.an.items.map(x => ({ id: x.id, src: x.src, title: x.title, lines: x.lines, choice: x.choice, conflict: !!x.conflict, block: !!x.block })), preview: this.previewOf(e, {}) };
  }
  previewOf(e, choices) { const clean = this.cleanChoices(e.an, choices), out = build(e.an, clean, e.c, e.a, e.t.links[0]), ok = linesKept(e.an, out); return { claude: out.claude ? out.claude.lines.join('\n') : null, agents: out.agents ? out.agents.lines.join('\n') : null, changed: !!(out.claude?.changed || out.agents?.changed), warnings: out.warnings, ok, agentsBytes: out.agents ? out.agents.buf.length : 0 }; }
  cleanChoices(an, choices) { const o = {}; if (choices && typeof choices === 'object') for (const x of an.items) { const v = choices[x.id]; if (['both', 'claude', 'codex'].includes(v)) o[x.id] = v; } return o; }
  preview(key, token, choices) { const e = this.evaluate(key); if (!e || e.state === 'locked') return null; if (e.token !== token) return { stale: true }; return this.previewOf(e, choices); }
  apply(key, token, choices) {
    const e = this.evaluate(key); if (!e || e.state === 'locked') return { ok: false, error: 'locked' }; if (e.token !== token) return { ok: false, error: 'changed' };
    const clean = this.cleanChoices(e.an, choices), r = applyPlan(e.t, token, clean, { busy: () => key !== GLOBAL ? this.o.busyOf(key) : this.o.projectsOf().some(p => this.o.busyOf(p)) });
    if (r.ok) { const rec = this.rec(key); if (!r.noop) rec.last = { id: r.backupId, at: Date.now(), auto: false }; if (key !== GLOBAL) rec.known = r.claudeKnown; this.save(); } /* a click, also one that changes nothing, is the set-up */
    this.touch(0); return r;
  }
  undo(key, id) { const t = this.targetOf(key); if (!t) return { ok: false, error: 'none' }; const r = undoPlan(t, id, { busy: () => key !== GLOBAL ? this.o.busyOf(key) : false }); if (r.ok) {
      const rec = this.mem.projects[key], auto = rec?.last?.id === id && rec.last.auto; if (rec?.last?.id === id) delete rec.last;
      if (auto && Array.isArray(rec.known)) { const e = this.evaluate(key); if (e?.an) rec.known = [...new Set([...rec.known, ...e.an.items.filter(x => x.src !== 'agents').map(x => titleKey(x.title))])]; } /* taken back on purpose: it must not move again by itself */
      else if (rec && !auto) delete rec.known; /* the set-up was taken back: the next one needs a click again */
      this.save();
    } this.touch(0); return r; }
  mute(key) { if (!this.targetOf(key)) return false; this.rec(key).muted = true; this.save(); this.touch(0); return true; }
  close() { this.closed = true; clearTimeout(this.timer); for (const w of this.watchers.values()) { try { w.close(); } catch {} } this.watchers.clear(); }
}

module.exports = { Rules, GLOBAL, backupBase, analyze, build, linesKept, splitSections, headingOf, readFileSafe, applyPlan, undoPlan, canUndo, autoCandidates, pendingItems, tokenOf, titleKey, MAX_BYTES, CODEX_LIMIT, KEEP_BACKUPS, LINK_PROJECT, LINK_GLOBAL };

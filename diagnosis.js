'use strict';
/* The diagnosis: which checks run, in which order, and what can be cancelled. Main process only. The checks themselves are in usage.js and checks.js
   (free, only on this PC), the texts for the model in diagnosis-prompts.js, the strict checks of its answers in diagnosis-answers.js.
   The free checks run first, then the ones with a call, one after the other. Nothing here changes a file or writes into a terminal.
   A run belongs to the project and the provider it was started with: an answer that comes later is only taken into this run, never into another. */
const path = require('node:path');
const crypto = require('node:crypto');
const { countUsage } = require('./usage');
const C = require('./checks');
const { redact, shorten } = require('./redact');
const { adviceRequest, checkAdvice, ADVICE_SCHEMA } = require('./advisor');
const { offer } = require('./skills');
const P = require('./diagnosis-prompts');
const A = require('./diagnosis-answers');

/* The checks in the order they run: free ones first, then the ones with a call. cost: number of calls. */
const CHECKS = [
  { id: 'context', cost: 0 }, { id: 'usage', cost: 0 }, { id: 'instructions', cost: 0 }, { id: 'skills', cost: 0 }, { id: 'models', cost: 0 },
  { id: 'lastTask', cost: 1 }, { id: 'instructionsDeep', cost: 1 }, { id: 'skillDeep', cost: 1 }, { id: 'split', cost: 1 }
];
const IDS = CHECKS.map(c => c.id), costOf = id => CHECKS.find(c => c.id === id)?.cost ?? 0;
const DEFAULT_CHECKED = CHECKS.filter(c => !c.cost).map(c => c.id);
const MAX_FILE_TEXT = 30000, MAX_TEXT = 6000;
const STOP_AFTER = new Set(['limit', 'login', 'notfound']); /* the next call would fail the same way */

/* A file of any size as text for the model: cleaned in one go (in pieces half a key would get through), at most MAX_FILE_TEXT characters, the half word at the cut goes */
function cleanLong(text, userName = '') {
  const t = String(text), cut = t.length > MAX_FILE_TEXT; return redact(cut ? t.slice(0, MAX_FILE_TEXT).replace(/\S+$/, '') : t, userName, MAX_FILE_TEXT) + (cut ? '\n[… rest not sent …]' : '');
}

class Diagnosis {
  /* o: now, home, language, userName, advise(kind, { provider, prompt, schema }), cancelAdvice(now), providerOf(), countCall(provider), projectOf(paneId), valuesOf(paneId), lastTaskOf(paneId), skillsFor(project), onChange(snapshot) */
  constructor(o = {}) { this.o = o; this.now = o.now || Date.now; this.cache = new Map(); this.runs = 0; this.run = null; this.last = null; this.sentAt = 0; this.given = []; }
  get language() { return this.o.language || 'en'; }
  setLanguage(l) { this.o.language = l === 'de' ? 'de' : 'en'; }
  get home() { return this.o.home || ''; }
  emit(force = false) { const t = this.now(); if (!force && t - this.sentAt < 120) return; this.sentAt = t; try { this.o.onChange?.(this.snapshot()); } catch {} }
  /* The requests this diagnosis has suggested lately (the texts to copy). The tips do not rewrite them: they are our own words. */
  suggested() {
    const l = []; for (const r of [this.run, this.last]) for (const id of r?.order || []) { const res = r.items[id]?.result; for (const n of res?.notes || []) if (n.copy) l.push(n.copy); for (const p of res?.split?.prompts || []) if (p.text) l.push(p.text); }
    for (const t of l) if (!this.given.includes(t)) this.given.push(t); if (this.given.length > 80) this.given.splice(0, this.given.length - 80); return this.given;
  }
  /* What the interface may show: only states, results and counters, never the text that was sent */
  snapshot() {
    const r = this.run || this.last; if (!r) return { running: false, runId: 0, project: '', provider: '', order: [], items: {} };
    return { running: !!this.run, runId: r.id, paneId: r.paneId, project: r.name, provider: r.provider, startedAt: r.startedAt, finishedAt: r.finishedAt || 0, order: r.order, items: Object.fromEntries(r.order.map(id => [id, { ...r.items[id] }])) };
  }
  /* The free preparation for the list: what exists in the project of the window, so that rows that cannot run can be shown as such */
  choices(paneId) {
    const project = this.o.projectOf?.(paneId) || '', files = project ? C.instructionFiles(project, '').filter(f => f.label === 'CLAUDE.md') : [];
    const skills = C.allSkills({ project: project || null, home: this.home }).filter(s => s.source !== 'plugin').map(s => ({ id: s.id, source: s.source })).slice(0, 400);
    return { project: project ? path.basename(project) || project : '', hasClaudeMd: files.length > 0, hasTask: !!this.o.lastTaskOf?.(paneId), skills };
  }
  /* Starts a run. { ids, paneId, skill, text, from }: ids are the checked checks, skill the chosen skill, text the typed job, from 'last' or 'text'.
     Returns { status }: started, busy, none, nopane or noprovider. The run goes on by itself, the interface follows it through onChange. */
  start({ ids, paneId, skill = '', text = '', from = 'last' } = {}) {
    if (this.run) return { status: 'busy' };
    const chosen = IDS.filter(id => Array.isArray(ids) && ids.includes(id)); if (!chosen.length) return { status: 'none' };
    const project = this.o.projectOf?.(paneId) || ''; if (!paneId || !project) return { status: 'nopane' };
    const calls = chosen.filter(id => costOf(id)).length, provider = calls ? this.o.providerOf?.() || '' : ''; if (calls && !provider) return { status: 'noprovider' };
    const run = this.run = { id: ++this.runs, paneId, project, name: path.basename(project) || project, provider, startedAt: this.now(), finishedAt: 0, order: chosen, items: Object.fromEntries(chosen.map(id => [id, { state: 'waiting' }])), cancelled: false, flag: { cancelled: false },
      task: chosen.some(id => id === 'lastTask' || id === 'split') ? this.o.lastTaskOf?.(paneId) || null : null, /* the task as it was at the click, a later one is never sent */
      skill: typeof skill === 'string' ? skill.slice(0, 100) : '', text: typeof text === 'string' ? text.slice(0, MAX_TEXT) : '', from: from === 'text' ? 'text' : 'last' };
    this.emit(true); run.done = this.go(run); return { status: 'started' };
  }
  /* Resolves when the run is over (for tests and for quitting) */
  whenDone() { return this.run?.done || Promise.resolve(); }
  async go(run) {
    let stop = false;
    for (const id of run.order) {
      if (run.cancelled) break; const item = run.items[id];
      if (stop && costOf(id)) { item.state = 'skipped'; item.result = { status: 'unavailable', reason: 'stopped', facts: [], notes: [] }; this.emit(true); continue; }
      item.state = 'running'; const t0 = this.now(); this.emit(true); let res;
      try { res = await this.exec(id, run, item); } catch { res = { status: 'error', error: 'error', facts: [], notes: [] }; }
      if (run.cancelled || this.run !== run) break; /* cancelled meanwhile: what came back is not taken */
      item.ms = this.now() - t0; item.result = { ...res, at: this.now() }; item.state = 'done'; delete item.progress; if (res.status === 'error' && STOP_AFTER.has(res.error)) stop = true; this.emit(true);
    }
    if (this.run === run) { run.finishedAt = this.now(); run.task = null; this.last = run; this.run = null; } this.emit(true);
  }
  /* Ends the run: the call in progress is stopped, the scan stops, finished results stay */
  cancel(now = false) {
    const r = this.run; if (!r || r.cancelled) return { status: 'none' }; r.cancelled = true; r.flag.cancelled = true; try { this.o.cancelAdvice?.(now); } catch {}
    for (const id of r.order) { const it = r.items[id]; if (it.state === 'waiting' || it.state === 'running') { it.state = 'cancelled'; delete it.progress; } }
    r.finishedAt = this.now(); r.task = null; this.last = r; this.run = null; /* a new run can start at once, the old one only winds down */
    this.emit(true); return { status: 'cancelled' };
  }

  /* ---------- One check ---------- */
  async exec(id, run, item) {
    const project = run.project, home = this.home;
    switch (id) {
      case 'context': return C.checkContext(this.o.valuesOf?.(run.paneId) || null, this.now());
      case 'usage': {
        const u = await countUsage(path.join(home, '.claude', 'projects'), { now: this.now(), days: 7, cache: this.cache, flag: run.flag, onProgress: (done, total) => { item.progress = { done, total }; this.emit(); } });
        return u.cancelled ? { status: 'unavailable', reason: 'cancelled', facts: [], notes: [] } : C.checkUsageResult(u);
      }
      case 'instructions': return C.checkInstructions({ project, home });
      case 'skills': return C.checkSkills({ project, home });
      case 'models': return C.checkModels({ project, flag: run.flag, onProgress: (done, total) => { item.progress = { done, total }; this.emit(); } });
      case 'lastTask': return this.lastTask(run);
      case 'instructionsDeep': return this.fileCheck(run, 'instructions');
      case 'skillDeep': return this.fileCheck(run, 'skill');
      case 'split': return this.split(run);
    }
    return { status: 'unavailable', reason: 'unknown', facts: [], notes: [] };
  }
  /* The call itself: counted, then asked. Returns { ok, data } or { ok: false, error }. */
  async ask(run, kind, prompt, schema) {
    this.o.countCall?.(run.provider); const r = await this.o.advise(kind, { provider: run.provider, prompt, schema }).catch(() => ({ ok: false, error: 'error' })); return r || { ok: false, error: 'error' };
  }
  fail(r) { return { status: 'error', error: r?.error || 'error', facts: [], notes: [] }; }
  unavailable(reason) { return { status: 'unavailable', reason, facts: [], notes: [] }; }
  async lastTask(run) {
    const task = run.task; if (!task) return this.unavailable('notask');
    const own = this.o.skillsFor?.(run.project) || [], skills = offer(task, own, this.o.libraryFor?.(own) || []), r = await this.ask(run, 'advice', adviceRequest(task, skills, undefined, this.language), ADVICE_SCHEMA);
    if (run.cancelled) return this.unavailable('cancelled'); if (!r.ok) return this.fail(r);
    const a = checkAdvice(r.data, skills); if (!a) return this.fail({ error: 'bad' });
    const notes = [], same = a.improve && a.improved.replace(/\s+/g, ' ') === task.replace(/\s+/g, ' ');
    if (a.improve && !same) notes.push({ code: 'task.improve', weight: 100, params: {}, title: a.title, why: a.reason, copy: a.improved });
    const s = a.skill ? skills.find(x => x.id === a.skill) : null; if (s) notes.push(s.source === 'library' ? { code: 'task.library', weight: 60, params: { name: s.id, maker: s.maker }, why: a.skillReason, copy: s.invoke } : { code: 'task.skill', weight: 60, params: { name: s.id }, why: a.skillReason, copy: s.invoke + ' ' });
    return { status: notes.length ? 'notes' : 'ok', facts: [], notes };
  }
  /* kind: 'instructions' (CLAUDE.md of the project) or 'skill' (the chosen skill) */
  async fileCheck(run, kind) {
    let file, label = 'CLAUDE.md';
    if (kind === 'instructions') { file = C.instructionFiles(run.project, '').find(f => f.label === 'CLAUDE.md'); if (file && !C.reallyInside(run.project, file.file)) return this.unavailable('outside'); } else {
      const s = run.skill ? C.allSkills({ project: run.project, home: this.home }).find(x => x.id === run.skill && x.source !== 'plugin') : null; if (!s) return this.unavailable('noskill'); label = s.id; if (s.source === 'project' && !C.reallyInside(run.project, path.join(s.dir, 'SKILL.md'))) return this.unavailable('outside'); /* a link in a project must not send a file from elsewhere */
      const t = C.readLimited(path.join(s.dir, 'SKILL.md')); file = t ? { ...t, label } : null;
    }
    if (!file) return this.unavailable(kind === 'skill' ? 'noskill' : 'nofile');
    const boundary = crypto.randomBytes(8).toString('hex'), text = cleanLong(file.text, this.o.userName), schema = A.FINDINGS_SCHEMA;
    if (!text) return this.unavailable('empty');
    const r = await this.ask(run, kind === 'skill' ? 'diag-skill' : 'diag-instructions', (kind === 'skill' ? P.skillRequest : P.instructionsRequest)(text, boundary, this.language), schema);
    if (run.cancelled) return this.unavailable('cancelled'); if (!r.ok) return this.fail(r);
    const f = A.checkFindings(r.data, file.text); if (!f || (!f.findings.length && f.discarded)) return this.fail({ error: 'bad' }); /* nothing but invented findings is no "all good" */
    const notes = f.findings.map((x, i) => ({ code: 'find', weight: 90 - i, params: { problem: x.problem, file: label }, title: x.title, why: x.why, todo: x.fix, quote: x.quote, copy: x.order }));
    return { status: notes.length ? 'notes' : 'ok', facts: f.discarded ? [{ code: 'discarded', params: { n: f.discarded } }] : [], notes, file: label };
  }
  async split(run) {
    const raw = run.from === 'last' ? run.task : run.text; if (typeof raw !== 'string' || !raw.trim()) return this.unavailable(run.from === 'last' ? 'notask' : 'notext');
    const task = shorten(redact(raw, this.o.userName)); if (!task) return this.unavailable('notext');
    const r = await this.ask(run, 'diag-split', P.splitRequest(task, crypto.randomBytes(8).toString('hex'), this.language), A.SPLIT_SCHEMA);
    if (run.cancelled) return this.unavailable('cancelled'); if (!r.ok) return this.fail(r);
    const d = A.checkSplit(r.data); if (!d) return this.fail({ error: 'bad' });
    return { status: 'answer', facts: [], notes: [], split: d };
  }
}

module.exports = { Diagnosis, CHECKS, IDS, DEFAULT_CHECKED, costOf, cleanLong };

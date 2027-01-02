'use strict';
/* The tips of the observer: fixed rules (no model), a fitting skill, installed or from the library (one call per finished task at most), workers for a task with really separate parts (in the same call),
   a better-worded task (only on a click or after several corrections, then in the same call),
   and the hint at a new skill. Main process only, everything in memory. The prompts of the user are kept here only after cleaning,
   at most the last 20 per pane, and never written to disk. Nothing in here writes into a terminal or into a skill folder. */
const { prepareTask, slashName } = require('./redact');
const { offer } = require('./skills');
const { checkAdvice, checkSkill, checkDraft, adviceRequest, skillRequest, draftRequest, workersText, withWorkers, ADVICE_SCHEMA, SKILL_SCHEMA } = require('./advisor');

const MAX_PROMPTS = 20, MAX_TIPS = 5, MIN_TASK = 40, MIN_MANUAL = 10, MIN_WORKERS = 120 /* a shorter task hardly describes two bigger jobs: workers are not asked for */, EARLIER = 4, EARLIER_CHARS = 400, LIBRARY_DAYS = 7;
const PROVIDERS = ['claude', 'codex'];
const isId = id => typeof id === 'string' && /^w\d{1,6}$/.test(id);
const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/* ---------- Rules without a model ---------- */
const clean = t => String(t ?? '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const CORRECTION = /^(?!(?:nein danke|nee danke|no thanks|no thank you|no problem|no worries|no need)(?=\s|$))(nein|nee|nö|falsch|nochmal|nochmals|noch mal|immer noch|noch immer|wieder nicht|schon wieder|das stimmt nicht|stimmt nicht|geht nicht|klappt nicht|funktioniert nicht|das ist falsch|so nicht|nicht richtig|no|nope|wrong|that s wrong|that is wrong|that s not right|that is not right|not right|doesn t work|does not work|not working|still broken|still wrong|still not|try again|again)(?=\s|$)/;
/* A short correction: at most 30 characters and it starts with one of the usual phrases. German and English words always both count, whatever language the app shows. */
/* Is this text mostly made of texts we suggested ourselves (pasted from the diagnosis or from a tip)? Compared without case, signs and line breaks. */
function mostlyOwn(text, own, share = 0.6) {
  let rest = clean(text); const all = rest.length; if (all < 20) return false; if (all >= 150 && (own || []).some(o => clean(o).startsWith(rest))) return true; /* the hook of Codex hands on only the first 300 characters */
  for (const o of [...new Set((own || []).map(clean))].filter(x => x.length >= 20).sort((a, b) => b.length - a.length)) rest = rest.split(o).join(' ');
  return (all - rest.replace(/\s+/g, ' ').trim().length) / all >= share;
}
const isCorrection = t => { const c = clean(t); return c.length > 0 && c.length <= 30 && CORRECTION.test(c); };
/* It did not go well: two of the last four requests before this one were short corrections, all within half an hour. Only then (or on a click) the wording is looked at. */
const struggled = (before, now) => before.slice(-4).filter(x => now - x.at <= 1800000 && isCorrection(x.text)).length >= 2;
/* Similarity of two long instructions: share of common words (words of four letters and more, without filler words) */
const { words } = require('./skills');
function similarity(a, b) { const x = new Set(words(a)), y = new Set(words(b)); if (x.size < 8 || y.size < 8) return 0; let n = 0; for (const w of x) if (y.has(w)) n++; return n / (x.size + y.size - n); }
const SIMILAR = 0.5, MIN_LONG = 150;
/* The prompts that are very similar to `item` (long ones only, at least two others that are also similar to each other), or null */
function findCluster(item, others) {
  if (item.text.length < MIN_LONG) return null;
  const near = others.filter(o => o.id !== item.id && o.text.length >= MIN_LONG && similarity(item.text, o.text) >= SIMILAR);
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (similarity(near[i].text, near[j].text) >= SIMILAR) return [item, near[i], near[j]];
  return null;
}

/* What the user can copy for a rule tip: English, like every suggested request. The visible title and sentence come from the interface (ui/texts.js) by kind. */
const RULE_COPY = {
  context: 'Summarize the current state briefly: goal, what is done, what is still open, important files and the next step. Write it into a note so that nothing is lost after /compact.',
  corrections: 'This is how it should look: [example of the wanted result]. Please do it exactly in this way and tell me briefly what you changed.'
};

class Tips {
  /* o.advise(kind, payload) -> Promise<{ ok, data } | { ok: false, error }>, o.skillsFor(project, paneId) -> skills, o.libraryFor(paneId, skills) -> entries of the library, o.contextOf, o.projectOf, o.typedAt, o.limitOf(provider),
     o.memory { load(), save(obj) }, o.onChange(snapshot). Everything with a time can be set (options), tests do. */
  constructor(o = {}) {
    this.o = o; this.now = o.now || Date.now; this.opt = { language: o.language === 'de' ? 'de' : 'en', typingQuietMs: 8000, intervalMs: 600000, pauseMs: 1800000, ruleMs: 3600000, limitHold: 90, retryMs: 1000, deadlineMs: 180000, ...o.options };
    this.enabled = false; this.provider = ''; this.epoch = 0; this.n = 0; this.reset(); this.mem = this.loadMemory();
  }
  /* The language of the titles and reasons the model writes (suggested requests stay English) */
  setLanguage(l) { this.opt.language = l === 'de' ? 'de' : 'en'; }
  reset() { this.panes = new Map(); this.tips = []; this.ruleLast = new Map(); this.lastCallAt = 0; this.pausedUntil = 0; this.pauseReason = ''; this.busy = false; this.note = null; this.shownClusters = new Set(); }
  loadMemory() {
    let m = null; try { m = this.o.memory?.load(); } catch {} const today = dayOf(this.now()); m = m && typeof m === 'object' ? m : {};
    const count = v => Number.isSafeInteger(v) && v > 0 ? v : 0, usage = m.usage?.day === today ? { day: today, claude: count(m.usage.claude), codex: count(m.usage.codex) } : { day: today, claude: 0, codex: 0 };
    const suggested = {}; if (m.suggested && typeof m.suggested === 'object') for (const [k, v] of Object.entries(m.suggested)) if (v === today || k.startsWith('library|') && this.recent(v)) suggested[k] = v;
    return { usage, muted: Array.isArray(m.muted) ? m.muted.filter(x => typeof x === 'string').slice(0, 500) : [], suggested };
  }
  /* A plugin that is not installed is suggested at most once a week, in all projects together */
  recent(day) { if (typeof day !== 'string') return false; const t = Date.parse(day + 'T00:00:00'), age = this.now() - t; return Number.isFinite(t) && age >= 0 && age < LIBRARY_DAYS * 86400000; }
  saveMemory() { try { this.o.memory?.save(this.mem); } catch {} }
  bumpUsage(provider) { const today = dayOf(this.now()); if (this.mem.usage.day !== today) this.mem.usage = { day: today, claude: 0, codex: 0 }; this.mem.usage[provider]++; this.saveMemory(); }
  emit() { try { this.o.onChange?.(this.snapshot()); } catch {} }

  /* ---------- Switching on and off ---------- */
  configure({ enabled, provider } = {}) {
    const on = enabled === true && PROVIDERS.includes(provider);
    if (!on) { for (const p of this.panes.values()) clearTimeout(p.retry); this.enabled = false; this.provider = PROVIDERS.includes(provider) ? provider : ''; this.epoch++; this.reset(); this.emit(); return; }
    if (provider !== this.provider) { /* a running call is dropped, and a finished task that still waits for its call does not go to the new provider */
      this.epoch++; this.busy = false; for (const p of this.panes.values()) { clearTimeout(p.retry); if (p.task?.stopAt) p.task.advised = true; }
    }
    this.enabled = true; this.provider = provider; this.emit();
  }
  pane(id) { let p = this.panes.get(id); if (!p) this.panes.set(id, p = { prompts: [], promptSeq: 0, session: 0, sessionId: '', used: new Set(), task: null, retry: null }); return p; }
  forgetPane(id) { const p = this.panes.get(id); if (p) clearTimeout(p.retry); this.panes.delete(id); const n = this.tips.length; this.tips = this.tips.filter(t => t.paneId !== id); if (n !== this.tips.length) this.emit(); }

  /* ---------- Hooks ---------- */
  hook(id, event, data) {
    if (!this.enabled || !isId(id)) return; const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {}; const p = this.pane(id);
    if (typeof d.session_id === 'string' && d.session_id !== p.sessionId) { if (p.sessionId) this.newSession(p); p.sessionId = d.session_id.slice(0, 200); }
    if (event === 'UserPromptSubmit') return this.prompt(id, p, d);
    if (p.task && (event === 'SubagentStart' || event === 'PreToolUse' && /^(?:Agent|Task)$/i.test(d.tool_name))) { const x = p.prompts.find(x => x.id === p.task.id); if (x) x.agents = true; const n = this.tips.length, now = p.task.id; this.tips = this.tips.filter(t => !(t.kind === 'workers' && t.paneId === id && t.task === now)); if (n !== this.tips.length) this.emit(); } /* it already hands work out: no hint at workers for this task */
    if (event === 'PreToolUse' && d.tool_name === 'Skill' && typeof d.tool_input?.skill === 'string') p.used.add(d.tool_input.skill.trim().toLowerCase());
    else if (event === 'Stop' && !d.agent_id) this.stopped(id, p);
    else if (event === 'SessionEnd') { this.newSession(p); const n = this.tips.length; this.tips = this.tips.filter(t => t.paneId !== id || t.kind !== 'context'); if (n !== this.tips.length) this.emit(); }
  }
  newSession(p) { p.used = new Set(); p.session++; p.sessionId = ''; p.task = null; clearTimeout(p.retry); }
  prompt(id, p, d) {
    clearTimeout(p.retry); p.promptSeq++; p.task = null;
    const name = slashName(typeof d.prompt === 'string' ? d.prompt : '') || /^\s*\$([A-Za-z0-9][A-Za-z0-9._-]{0,63})(?:\s|$)/.exec(typeof d.prompt === 'string' ? d.prompt.slice(0, 200) : '')?.[1]; /* Codex calls a skill with $name */ if (name) { p.used.add(name.toLowerCase()); const i = name.indexOf(':'); if (i > 0) p.used.add(name.slice(i + 1).toLowerCase()); }
    const text = prepareTask(d.prompt, this.o.userName);
    if (text) {
      const item = { id: ++this.n, paneId: id, session: p.session, text, at: this.now() }; p.prompts.push(item); if (p.prompts.length > MAX_PROMPTS) p.prompts.shift(); p.task = { id: item.id, seq: p.promptSeq, text, advised: false, stopAt: 0 };
      this.rules(id, p, item); this.clusterCheck(id, item);
    }
    this.emit();
  }
  /* Rules a): each at most once an hour per rule and pane. A false alarm is worse than a missing tip. */
  rules(id, p, item) {
    const last = p.prompts.slice(-3);
    if (last.length === 3 && last.every(x => isCorrection(x.text)) && last[2].at - last[0].at <= 1800000) this.ruleTip(id, p, 'corrections');
  }
  ruleTip(id, p, rule, params = null) {
    const key = id + '|' + rule, now = this.now(); if (now - (this.ruleLast.get(key) ?? -Infinity) < this.opt.ruleMs) return; this.ruleLast.set(key, now);
    this.addTip({ paneId: id, art: 'rule', kind: rule, title: '', sentence: '', text: RULE_COPY[rule], params, stamp: p.promptSeq });
  }
  /* The context reported by the status line: from 80 % the tip, it goes again when the context is clearly smaller (after /compact) */
  values(id, w) {
    if (!this.enabled || !isId(id)) return; const pct = w?.context?.pct;
    if (typeof pct !== 'number') return; const p = this.pane(id);
    if (pct >= 80) this.ruleTip(id, p, 'context', { pct: Math.round(pct) });
    else if (pct < 60) { const n = this.tips.length; this.tips = this.tips.filter(t => !(t.paneId === id && t.kind === 'context')); if (n !== this.tips.length) this.emit(); }
  }
  /* A new skill is worth it: the third very similar long instruction in this app session */
  clusterCheck(id, item) {
    const all = [...this.panes.values()].flatMap(p => p.prompts), c = findCluster(item, all); if (!c) return;
    const key = c.map(x => x.id).sort((a, b) => a - b).join(','); if (this.shownClusters.has(key)) return;
    if ([...this.shownClusters].some(k => k.split(',').some(i => c.some(x => String(x.id) === i)))) return; /* one of them already led to a hint */
    this.shownClusters.add(key);
    this.addTip({ paneId: id, art: 'skill', kind: 'newskill', title: '', sentence: '', text: '', stamp: this.pane(id).promptSeq, sources: c.map(x => x.text), draft: { state: 'idle', text: '' } });
  }

  /* ---------- Model call: one per finished task ---------- */
  stopped(id, p) {
    const t = p.task; if (!t || t.advised || t.stopAt) return; t.stopAt = this.now(); this.auto(id);
  }
  /* Why a call must not start now: off, busy, interval, pause, limit, typing */
  gate(id) {
    const now = this.now();
    if (!this.enabled || !this.provider) return 'off'; if (this.busy) return 'busy'; if (now - this.lastCallAt < this.opt.intervalMs) return 'interval'; if (now < this.pausedUntil) return 'paused';
    const pct = this.o.limitOf?.(this.provider); if (typeof pct === 'number' && pct >= this.opt.limitHold) return 'limit';
    if (now - (this.o.typedAt?.(id) || 0) < this.opt.typingQuietMs) return 'typing'; return 'ok';
  }
  auto(id) {
    const p = this.panes.get(id), t = p?.task; if (!t || !t.stopAt || t.advised || t.seq !== p.promptSeq || t.text.length < MIN_TASK) return;
    if (mostlyOwn(t.text, [...(this.o.ownTexts?.() || []), ...this.tips.map(x => x.text), ...Object.values(RULE_COPY)])) { t.advised = true; return; } /* our own suggestion came back as a task: no call, no tip about a tip (the button still works) */
    const g = this.gate(id);
    if (g === 'typing') { if (this.now() - t.stopAt < this.opt.deadlineMs) { clearTimeout(p.retry); p.retry = setTimeout(() => this.auto(id), this.opt.retryMs); p.retry.unref?.(); } return; }
    if (g === 'ok') this.analyze(id, p, false);
  }
  /* The button: now, for the last task of the pane, regardless of the interval, typing and pause (but never two at once) */
  async analyzeNow(id) {
    if (!this.enabled || !this.provider) return { status: 'off' }; const p = this.panes.get(id), last = p?.prompts.findLast(x => x.text.length >= MIN_MANUAL); /* the last real task, not a short "nein" */
    const t = p?.task && p.task.text.length >= MIN_MANUAL ? p.task : last ? { id: last.id, text: last.text, seq: p.promptSeq } : null; if (!t) return { status: 'none' }; if (this.busy) return { status: 'busy' };
    return this.analyze(id, p, true, t);
  }
  /* What a call may offer: no skill that was muted, used in this session or suggested lately */
  offerFor(id, p, project, text) {
    const today = dayOf(this.now()), own = this.o.skillsFor?.(project, id) || [], muted = s => this.mem.muted.includes(s.id);
    const library = (this.o.libraryFor?.(id, own) || []).filter(s => !muted(s) && !this.isUsed(p, s) && !this.recent(this.mem.suggested['library|' + s.id]));
    return offer(text, own.filter(s => !muted(s) && !this.isUsed(p, s) && this.mem.suggested[project + '|' + s.id] !== today), library);
  }
  /* By itself only a skill is looked for. The wording comes along on a click or when it did not go well, both with the requests before it. */
  async analyze(id, p, manual, task = p.task) {
    const provider = this.provider, epoch = this.epoch, stamp = p.promptSeq; if (task.advised !== undefined) task.advised = true;
    const before = p.prompts.filter(x => x.session === p.session && x.id < task.id), earlier = before.slice(-EARLIER).map(x => x.text.replace(/\s+/g, ' ').slice(0, EARLIER_CHARS)), wording = manual || struggled(before, this.now());
    const project = this.o.projectOf?.(id) || ''; let skills = [], r; try { skills = this.offerFor(id, p, project, task.text); } catch {}
    if (!wording && !skills.length) return { status: 'nothing' }; /* nothing to ask, so no call */
    const workers = task.text.length >= MIN_WORKERS && !p.prompts.find(x => x.id === task.id)?.agents, schema = s => workers ? withWorkers(s) : s; /* never a reason for a call of its own */
    this.busy = true; this.lastCallAt = this.now(); this.note = null; this.bumpUsage(provider); this.emit();
    try { r = await (wording ? this.o.advise('advice', { provider, prompt: adviceRequest(task.text, skills, undefined, this.opt.language, earlier, workers), schema: schema(ADVICE_SCHEMA) }) : this.o.advise('skill', { provider, prompt: skillRequest(task.text, skills, undefined, this.opt.language, earlier, workers), schema: schema(SKILL_SCHEMA) })); } catch { r = { ok: false, error: 'error' }; }
    if (epoch !== this.epoch || !this.enabled) return { status: 'discarded' }; this.busy = false; /* in this order: a dropped call must not free the place of a newer one */
    if (this.panes.get(id) !== p) { this.emit(); return { status: 'discarded' }; } /* the pane was closed meanwhile */
    if (!r?.ok) { this.pause(r?.error); this.emit(); return { status: 'error', error: r?.error || 'error' }; }
    this.pausedUntil = 0; /* an answer came: the service works again */
    const a = (wording ? checkAdvice : checkSkill)(r.data, skills, workers); if (!a) { this.emit(); return { status: 'bad' }; }
    let shown = 0;
    if (a.improve && a.improved.replace(/\s+/g, ' ') !== task.text.replace(/\s+/g, ' ')) { this.addTip({ paneId: id, art: 'prompt', kind: 'prompt', title: a.title, sentence: a.reason, text: a.improved, stamp }); shown++; }
    const s = a.skill ? skills.find(x => x.id === a.skill) : null, library = s?.source === 'library'; /* the check in checkAdvice comes first, this is the second lock */
    if (s) {
      this.mem.suggested[(library ? 'library' : project) + '|' + s.id] = dayOf(this.now()); this.saveMemory();
      this.addTip({ paneId: id, art: 'skill', kind: library ? 'library' : 'skill', title: '', sentence: a.skillReason, text: s.invoke, skill: { id: s.id, invoke: s.invoke, ...(library ? { maker: s.maker, official: s.official, program: s.program } : {}) }, stamp }); shown++;
    }
    if (a.workers && !p.prompts.find(x => x.id === task.id)?.agents) { this.addTip({ paneId: id, art: 'workers', kind: 'workers', title: '', sentence: '', text: workersText(a.workers), params: { n: a.workers.parts.length }, workers: { parts: a.workers.parts.map(({ name, does, area }) => ({ name, does, area })), reviewer: a.workers.reviewer }, task: task.id, stamp }); shown++; }
    if (!shown && manual) this.note = { kind: 'good', paneId: id, at: this.now() };
    this.emit(); return { status: shown ? 'shown' : 'nothing' };
  }
  /* For the diagnosis: the last real task of a pane (cleaned text, as collected while the tips are on), or null. Nothing is collected while the tips are off. */
  lastTask(id) { const x = this.enabled ? this.panes.get(id)?.prompts.findLast(t => t.text.length >= MIN_MANUAL) : null; return x ? x.text : null; }
  /* The diagnosis counts its calls in the same daily counter */
  countCall(provider) { if (PROVIDERS.includes(provider)) { this.bumpUsage(provider); this.emit(); } }
  isUsed(p, s) { return p.used.has(s.id.toLowerCase()) || p.used.has(s.name.toLowerCase()); }
  pause(reason) { if (reason === 'busy' || reason === 'cancelled') return; this.pauseReason = ['limit', 'login', 'timeout', 'notfound'].includes(reason) ? reason : 'error'; this.pausedUntil = this.now() + this.opt.pauseMs; }

  /* ---------- The tip list ---------- */
  addTip(t) {
    this.tips = this.tips.filter(x => !(x.paneId === t.paneId && x.art === t.art)); this.tips.push({ id: 't' + (++this.n), at: this.now(), read: false, ...t });
    this.tips.sort((a, b) => b.at - a.at || 0); if (this.tips.length > MAX_TIPS) this.tips.length = MAX_TIPS; this.emit();
  }
  tip(id) { return this.tips.find(t => t.id === id); }
  dismiss(id) { const n = this.tips.length; this.tips = this.tips.filter(t => t.id !== id); if (n !== this.tips.length) this.emit(); }
  markRead(id) { const t = this.tip(id); if (t && !t.read) { t.read = true; this.emit(); } }
  muteSkill(name) {
    if (typeof name !== 'string' || !name || this.mem.muted.includes(name)) return; this.mem.muted.push(name); this.saveMemory();
    this.tips = this.tips.filter(t => !(t.art === 'skill' && t.skill?.id === name)); this.emit();
  }
  /* "Entwurf schreiben": only now the call for the new skill happens. The result is text, no file is written. */
  async draft(id) {
    const t = this.tip(id); if (!this.enabled || !this.provider || t?.kind !== 'newskill') return { status: 'none' }; if (this.busy) return { status: 'busy' }; if (t.draft.state === 'running') return { status: 'busy' };
    const provider = this.provider, epoch = this.epoch; this.busy = true; this.lastCallAt = this.now(); t.draft = { state: 'running', text: '' }; this.bumpUsage(provider); this.emit();
    let r; try { r = await this.o.advise('draft', { provider, prompt: draftRequest(t.sources) }); } catch { r = { ok: false, error: 'error' }; }
    if (epoch !== this.epoch || !this.enabled) { if (t.draft.state === 'running') { t.draft = { state: 'idle', text: '' }; this.emit(); } return { status: 'discarded' }; } this.busy = false;
    if (!r?.ok) { this.pause(r?.error); t.draft = { state: 'failed', text: '' }; this.emit(); return { status: 'error' }; }
    const d = checkDraft(r.data); t.draft = d ? { state: 'done', text: d.text } : { state: 'failed', text: '' }; this.emit(); return { status: d ? 'shown' : 'bad' };
  }

  /* ---------- What the interface sees ---------- */
  snapshot() {
    const now = this.now(), today = dayOf(now), u = this.mem.usage.day === today ? this.mem.usage : { day: today, claude: 0, codex: 0 }, pct = this.provider ? this.o.limitOf?.(this.provider) : null;
    return {
      enabled: this.enabled, provider: this.provider, busy: this.busy,
      tips: this.tips.map(t => ({ id: t.id, paneId: t.paneId, art: t.art, kind: t.kind, title: t.title, sentence: t.sentence, params: t.params || null, text: t.kind === 'newskill' ? t.draft.text : t.text, skill: t.skill || null, workers: t.workers || null, draft: t.draft ? t.draft.state : null, read: t.read, stale: t.kind !== 'context' && t.stamp !== this.panes.get(t.paneId)?.promptSeq, at: t.at })),
      usage: { day: u.day, claude: u.claude, codex: u.codex }, pausedUntil: now < this.pausedUntil ? this.pausedUntil : 0, pauseReason: now < this.pausedUntil ? this.pauseReason : '',
      limitHold: typeof pct === 'number' && pct >= this.opt.limitHold, note: this.note
    };
  }
}

module.exports = { Tips, mostlyOwn, isCorrection, struggled, similarity, findCluster, RULE_COPY, dayOf, MIN_TASK, MIN_WORKERS, MAX_TIPS };

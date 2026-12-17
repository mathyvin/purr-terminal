'use strict';
/* The schemas and the strict checks of the answers for the checks of the diagnosis that need a call. Pure functions.
   A finding whose quote is not literally in the file is thrown away. An answer that does not fit the schema is thrown away as a whole. */
const PROBLEMS = ['contradiction', 'outdated', 'pressure', 'filler', 'vague', 'heavy'];
const ROLES = ['agent', 'subagent', 'worker', 'reviewer'];
const L = { quote: 200, title: 90, why: 300, fix: 300, order: 3000, splitTitle: 90, splitWhy: 500, promptTitle: 80, promptText: 4000, findings: 5 };

const FINDINGS_SCHEMA = { type: 'object', additionalProperties: false, required: ['findings'], properties: { findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['quote', 'problem', 'title', 'why', 'fix', 'order'],
  properties: { quote: { type: 'string' }, problem: { type: 'string', enum: PROBLEMS }, title: { type: 'string' }, why: { type: 'string' }, fix: { type: 'string' }, order: { type: 'string' } } } } } };
const SPLIT_SCHEMA = { type: 'object', additionalProperties: false, required: ['recommendation', 'reviewer', 'title', 'why', 'prompts'], properties: { recommendation: { type: 'string', enum: ['single', 'subagent', 'workers'] }, reviewer: { type: 'boolean' }, title: { type: 'string' }, why: { type: 'string' },
  prompts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['role', 'title', 'text'], properties: { role: { type: 'string', enum: ROLES }, title: { type: 'string' }, text: { type: 'string' } } } } } };

const isPlain = o => o && typeof o === 'object' && !Array.isArray(o);
const keys = o => Object.keys(o).sort().join();
const oneLine = (v, max) => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null;
const multi = (v, max) => typeof v === 'string' && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v) ? v.replace(/\r\n?/g, '\n').trim() : null;
const squash = t => String(t).replace(/\s+/g, ' ').trim();

/* The findings of a file check. `source` is the original text of the file (not the cleaned one that was sent). Returns { findings, discarded } or null if the answer as a whole is unusable.
   discarded counts the findings thrown away: no literal quote, a field that does not fit. */
function checkFindings(d, source) {
  if (!isPlain(d) || keys(d) !== 'findings' || !Array.isArray(d.findings)) return null;
  const hay = squash(source), out = []; let discarded = 0;
  for (const f of d.findings) {
    if (!isPlain(f) || keys(f) !== 'fix,order,problem,quote,title,why' || !PROBLEMS.includes(f.problem)) { discarded++; continue; }
    const quote = oneLine(f.quote, L.quote), title = oneLine(f.title, L.title), why = oneLine(f.why, L.why), fix = oneLine(f.fix, L.fix), order = multi(f.order, L.order);
    if (!quote || quote.length < 6 || !title || !why || !fix || !order || !hay.includes(squash(quote))) { discarded++; continue; } /* an invented quote: thrown away */
    if (out.length >= L.findings) break; /* more than asked for: the rest is left out, that is no mistake worth a word */
    out.push({ quote, problem: f.problem, title, why, fix, order });
  }
  return { findings: out, discarded };
}

/* The recommendation of "split or not". Exactly the prompts the recommendation needs, nothing else. Returns the cleaned answer or null. */
function checkSplit(d) {
  if (!isPlain(d) || keys(d) !== 'prompts,recommendation,reviewer,title,why') return null;
  if (!['single', 'subagent', 'workers'].includes(d.recommendation) || typeof d.reviewer !== 'boolean' || !Array.isArray(d.prompts) || d.prompts.length > 8) return null;
  const title = oneLine(d.title, L.splitTitle), why = multi(d.why, L.splitWhy); if (!title || !why) return null;
  const prompts = []; for (const p of d.prompts) { if (!isPlain(p) || keys(p) !== 'role,text,title' || !ROLES.includes(p.role)) return null; const t = oneLine(p.title, L.promptTitle), x = multi(p.text, L.promptText); if (!t || !x) return null; prompts.push({ role: p.role, title: t, text: x }); }
  const n = r => prompts.filter(p => p.role === r).length, want = { agent: 1, subagent: d.recommendation === 'subagent' ? 1 : 0, reviewer: d.reviewer ? 1 : 0 };
  if (n('agent') !== want.agent || n('subagent') !== want.subagent || n('reviewer') !== want.reviewer) return null;
  const workers = n('worker'); if (d.recommendation === 'workers' ? workers < 2 || workers > 4 : workers !== 0) return null;
  const order = { agent: 0, subagent: 1, worker: 2, reviewer: 3 };
  return { recommendation: d.recommendation, reviewer: d.reviewer, title, why, prompts: prompts.sort((a, b) => order[a.role] - order[b.role]) };
}

module.exports = { FINDINGS_SCHEMA, SPLIT_SCHEMA, PROBLEMS, ROLES, checkFindings, checkSplit, LIMITS: L };

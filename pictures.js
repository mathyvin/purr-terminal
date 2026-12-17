'use strict';
/* Own project pictures: the strict check of what a model draws (and of what was saved earlier), and the flow of one drawing request. Main process only.
   A picture is 12 rows of 12 characters plus colors. Whatever the model wrote is only ever kept as plain data: rows of "." and single letters or digits,
   colors as #rrggbb, a name as plain text. Nothing of it is ever used as HTML, CSS or part of a command. */
const fs = require('node:fs');
const path = require('node:path');
const { redact } = require('./redact');
const { pictureRequest, SCHEMA, SIZE } = require('./picture-prompt');
const C = require('./checks');

const MODEL = 'sonnet', MAX_OWN = 24, MAX_DESCRIPTION = 200, MAX_EXCERPT = 1000, MIN_FILLED = 20, MIN_VISIBLE = 20, VISIBLE_LUM = 56, MAX_RAW = 8, KEEP = 3;
const KEY = /^[A-Za-z0-9]$/, HEX = /^#[0-9a-fA-F]{6}$/, ID = /^my-[a-z0-9]{6,12}$/;
const isPlain = o => o && typeof o === 'object' && !Array.isArray(o);
/* Brightness 0..255 as seen by the eye */
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return .2126 * r + .7152 * g + .0722 * b; };
/* The name is only text: letters, digits, spaces, hyphens; at most 30; otherwise a plain word */
const cleanName = v => { const t = typeof v === 'string' ? v.normalize('NFKC').replace(/[^\p{L}\p{N} -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30).trim() : ''; return t || 'Picture'; };

/* colors: [{key, color}] (answer) or { key: color } (saved). Returns { key: '#rrggbb' } or null. */
function colorMap(colors) {
  const pairs = Array.isArray(colors) ? colors.map(c => isPlain(c) && Object.keys(c).sort().join() === 'color,key' ? [c.key, c.color] : null) : isPlain(colors) ? Object.entries(colors) : null;
  if (!pairs || pairs.length < 2 || pairs.length > 8 || pairs.includes(null)) return null;
  const map = Object.create(null);
  for (const [k, v] of pairs) { if (typeof k !== 'string' || !KEY.test(k) || typeof v !== 'string' || !HEX.test(v) || k in map) return null; map[k] = v.toLowerCase(); }
  return { ...map };
}
/* One picture: { name, rows, colors } -> the cleaned picture or null */
function checkPicture(p) {
  if (!isPlain(p) || !Array.isArray(p.rows) || p.rows.length !== SIZE) return null;
  const colors = colorMap(p.colors); if (!colors) return null;
  let filled = 0, visible = 0;
  for (const row of p.rows) {
    if (typeof row !== 'string' || row.length !== SIZE) return null;
    for (const ch of row) { if (ch === '.') continue; if (!(ch in colors) || !Object.hasOwn(colors, ch)) return null; filled++; if (lum(colors[ch]) >= VISIBLE_LUM) visible++; }
  }
  if (filled < MIN_FILLED || visible < MIN_VISIBLE) return null;
  return { name: cleanName(p.name), rows: [...p.rows], colors };
}
/* The answer of a model: the usable pictures (at most 3), the unusable ones are dropped, the others stay. Null if the answer has the wrong shape. */
function checkAnswer(d) {
  if (!isPlain(d) || Object.keys(d).join() !== 'pictures' || !Array.isArray(d.pictures)) return null;
  return d.pictures.slice(0, MAX_RAW).map(checkPicture).filter(Boolean).slice(0, KEEP);
}
/* The saved list: the same check, plus an id of our own form, no double ids, at most MAX_OWN */
function checkStored(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const e of list.slice(-MAX_OWN * 2)) { const p = isPlain(e) && typeof e.id === 'string' && ID.test(e.id) && !seen.has(e.id) ? checkPicture(e) : null; if (p) { seen.add(e.id); out.push({ id: e.id, ...p }); } }
  return out.slice(-MAX_OWN);
}

/* What may go to the model about the project: with a description only that, otherwise the start of README.md, CLAUDE.md or AGENTS.md (cleaned first, then cut) */
const oneLine = t => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const cleanText = (t, userName, max) => { const r = oneLine(redact(oneLine(t), userName)); return r.length > max ? r.slice(0, max).replace(/\S*$/, '').trim() || r.slice(0, max) : r; }; /* cut at a word, a single endless word is cut hard */
async function readExcerpt(project, userName = '') {
  for (const want of ['readme.md', 'claude.md', 'agents.md']) {
    let names; try { names = await fs.promises.readdir(project); } catch { return ''; }
    const name = names.find(n => n.toLowerCase() === want); if (!name) continue; const file = path.join(project, name);
    if (!C.reallyInside(project, file)) continue;
    let fh; try {
      fh = await fs.promises.open(file, 'r'); if (!(await fh.stat()).isFile()) continue;
      const buf = Buffer.alloc(6000), { bytesRead } = await fh.read(buf, 0, buf.length, 0); const t = cleanText(buf.subarray(0, bytesRead).toString('utf8'), userName, MAX_EXCERPT); if (t) return t;
    } catch {} finally { try { await fh?.close(); } catch {} }
  }
  return '';
}

class PictureMaker {
  /* o: advise(provider, prompt, schema, model) -> { ok, data } | { ok: false, error }, cancelAdvice(now), countCall(provider), userName */
  constructor(o = {}) { this.o = o; this.seq = 0; this.running = false; }
  /* { project, provider, description } -> { status: 'ok', pictures } or { status: <error> }. Only one request at a time; an answer after cancel() is thrown away. */
  async draw({ project, provider, description = '' } = {}) {
    if (this.running) return { status: 'busy' };
    if (typeof project !== 'string' || !project) return { status: 'nopane' }; if (!provider) return { status: 'noprovider' };
    const seq = ++this.seq; this.running = true;
    try {
      const name = cleanText(path.basename(project) || project, this.o.userName, 80) || 'project', wish = cleanText(description, this.o.userName, MAX_DESCRIPTION);
      const asked = typeof description === 'string' && description.trim() !== '', excerpt = asked ? '' : await readExcerpt(project, this.o.userName); /* whoever wrote a description never has a file of the project sent, even if nothing is left of it */ if (seq !== this.seq) return { status: 'cancelled' };
      this.o.countCall?.(provider);
      const r = await this.o.advise(provider, pictureRequest({ name, description: wish, excerpt }), SCHEMA, MODEL).catch(() => ({ ok: false, error: 'error' }));
      if (seq !== this.seq) return { status: 'cancelled' };
      if (!r?.ok) return { status: r?.error || 'error' };
      const pictures = checkAnswer(r.data); return pictures?.length ? { status: 'ok', pictures } : { status: 'bad' };
    } finally { if (seq === this.seq) this.running = false; }
  }
  cancel(now = false) { this.seq++; this.running = false; try { this.o.cancelAdvice?.(now); } catch {} }
}
module.exports = { PictureMaker, checkPicture, checkAnswer, checkStored, readExcerpt, cleanText, cleanName, MODEL, MAX_OWN, MAX_DESCRIPTION, ID };

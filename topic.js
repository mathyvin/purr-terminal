'use strict';
/* The topic of a window: what the window is about, shown next to the project name.
   It comes from foreign hands (window title set by the terminal, start of the user's last prompt), so it is only ever treated as text:
   control and format characters go, the length is limited, and nothing here is written to a log. Pure functions, no state. */
const { prepareTask, MARK } = require('./redact');

const MAX_TOPIC = 80, MAX_LABEL = 60, MAX_PROMPT_TOPIC = 60, MAX_TITLE_IN = 400;
/* Control characters, line and paragraph separators, zero width and direction marks (they could hide or reorder text) */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u2028\u2029\ufeff]/gu;
/* Spinner and state marks Claude Code puts in front of the title: braille patterns, dingbats, geometric shapes, arrows, bullets, "*" and spaces */
const LEADING = /^[\s\u2800-\u28ff\u2700-\u27bf\u25a0-\u25ff\u2190-\u21ff\u2300-\u23ff\u2022\u00b7*]+/u;
const GENERIC = new Set(['claude', 'claude code', 'claude-code', 'terminal', 'shell', 'bash', 'zsh', 'sh', 'fish', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'windows powershell', 'command prompt', 'opencode', 'grok', 'grok build', 'git bash', 'mintty', 'node', 'node.exe', 'new session', 'untitled', 'new chat']);
const looksLikePath = t => /^(?:[A-Za-z]:[\\/]|\\\\|\/|~[\\/]?|\.{1,2}[\\/])/.test(t) || /\.exe(?:\s|$)/i.test(t) && /[\\/]/.test(t);

/* Plain text with a length limit (in characters, not bytes; an ellipsis marks a cut) */
function cleanText(text, max = MAX_TOPIC) {
  if (typeof text !== 'string') return '';
  let t = text.slice(0, MAX_TITLE_IN * 4).replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim(); const chars = [...t];
  return chars.length > max ? chars.slice(0, max - 1).join('').trimEnd() + '…' : t;
}
/* The name a user types for a window: same cleaning, shorter. Empty means "back to the automatic topic". */
const cleanLabel = text => cleanText(text, MAX_LABEL);

/* Topic from the window title. Null for a general title ("Claude Code", a path, the shell's name), for an empty one and for the project's own name. */
function topicFromTitle(title, { project = '' } = {}) {
  if (typeof title !== 'string') return null;
  const raw = title.slice(0, MAX_TITLE_IN).replace(UNSAFE, ' '), t = cleanText(raw.replace(LEADING, '').replace(/^OC \| /, '')); /* OpenCode puts its short name in front */
  if (!t) return null;
  const low = t.toLowerCase();
  if (GENERIC.has(low) || looksLikePath(t)) return null;
  if (/^claude(?: code)?\b[\s\-:·|]*(?:v?\d[\w.\-]*)?$/i.test(t)) return null; /* "Claude Code", "Claude Code v2.1" */
  if (/^(?:claude|codex|opencode)(?:\.exe|\.cmd)?\s+-/i.test(t)) return null; /* the shell shows the command line that started it */
  const name = String(project).replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  if (name && low === name.toLowerCase()) return null;
  return t;
}
/* Fallback: the beginning of the user's last prompt. Cleaned like the tips (keys and passwords go), slash commands and system texts give nothing. */
function topicFromPrompt(prompt, userName = '') {
  if (typeof prompt !== 'string') return null;
  const clean = prepareTask(prompt.slice(0, 2000), userName); if (!clean) return null;
  const first = clean.split('\n').map(l => l.replace(/^[#>*\-\s]+/, '').trim()).find(Boolean) || ''; if (!first) return null;
  const t = cleanText(first.split(MARK).join('…'), MAX_PROMPT_TOPIC); return t && t !== '…' ? t : null;
}
/* What each window shows as its automatic topic, and when that changes. Only in memory, never saved.
   Inputs: the session name of the status line, the latest window title, the start of the last prompt, and whether Claude runs in the window (the caller knows). The topic of a title stays until a new one
   comes or the session ends (Claude Code sets a general title again between tasks). Without a title topic the start of the last prompt is used. */
class Topics {
  constructor() { this.m = new Map(); }
  entry(id) { let e = this.m.get(id); if (!e) this.m.set(id, e = { raw: '', name: '', sticky: '', prompt: '', shown: '' }); return e; }
  /* Each method returns the new text to show for the window when it changed, otherwise null */
  title(id, raw, ctx) { this.entry(id).raw = ctx?.running && typeof raw === 'string' ? raw.slice(0, MAX_TITLE_IN) : ''; /* a title from before Claude runs (the shell, the start command) is not kept */ return this.compute(id, ctx); }
  /* The session name of the status line (own name or the title Claude Code made up): the best source, it is already clean */
  sessionName(id, name, ctx) { this.entry(id).name = typeof name === 'string' ? name.slice(0, MAX_TITLE_IN) : ''; return this.compute(id, ctx); }
  prompt(id, text, ctx, userName = '') { const t = topicFromPrompt(text, userName); if (t) this.entry(id).prompt = t; return this.compute(id, ctx); }
  refresh(id, ctx) { return this.m.has(id) ? this.compute(id, ctx) : null; }
  /* The session is over: nothing of it stays, also not the old title (it would come back with the next session). */
  end(id) { const e = this.m.get(id); if (!e) return null; e.sticky = ''; e.prompt = ''; e.raw = ''; e.name = ''; return this.compute(id, { running: false }); }
  forget(id) { this.m.delete(id); }
  compute(id, { running = false, project = '' } = {}) {
    const e = this.entry(id); let text = '';
    if (running) { const t = topicFromTitle(e.raw, { project }); if (t) e.sticky = t; text = topicFromTitle(e.name, { project }) || e.sticky || e.prompt; }
    if (text === e.shown) return null; e.shown = text; return text;
  }
}
module.exports = { Topics, topicFromTitle, topicFromPrompt, cleanText, cleanLabel, MAX_TOPIC, MAX_LABEL, MAX_PROMPT_TOPIC };

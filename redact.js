'use strict';
/* Cleans text before it leaves the app (for the tips): keys, tokens, passwords, e-mail addresses, long random strings,
   private keys and credentials in URLs become "[removed]" (English, because the model reads it and may carry it into its answer). Long pasted blocks are shortened, the user name in paths is replaced.
   Pure functions, no state. Whatever is not recognized here is not removed: the dialog says so honestly. */
const MARK = '[removed]', CUT = '\n[… shortened …]\n', USER = '[user]';
const MAX_TASK = 4000, HEAD = 3000, TAIL = 800, MAX_IN = 12000;

/* Names a secret is usually stored under: the value after "=", ":" or "is" goes, the name stays.
   The whole name is matched first and looked at afterwards. One pattern with the word in the middle takes minutes on long input like "token-token-token…". */
const SECRET_NAME = new RegExp('(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|auth(?:orization)?|bearer|credentials?|passwort|kennwort|schl[uü]ssel|zugangsdaten)', 'i');
const NAME = /(?<![\p{L}\p{N}_-])([\p{L}\p{N}_-]+)(?:["'`*]{0,3}\s{0,40}[:=]\s{0,40}|["'`*]{0,3}\s{1,3}(?:is|ist|lautet):?\s{1,3})/gu;
/* A value: in quotes (with \" inside) or everything up to the next space. Passwords may hold commas and brackets, a bracket too much does no harm. */
const QUOTED = `"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'`, VALUE = new RegExp(`[*\`]{0,3}\\s{0,3}(?:${QUOTED}|\\S+)`, 'y');
const FLAG = new RegExp(`(?<![\\w-])(--?[A-Za-z][\\w-]*)(\\s{1,3})(?:${QUOTED}|[^\\s-]\\S*)`, 'g'); /* --password value */
function named(t) {
  t = t.replace(FLAG, (all, flag, gap) => SECRET_NAME.test(flag) ? flag + gap + MARK : all);
  let out = '', pos = 0, m; NAME.lastIndex = 0;
  while ((m = NAME.exec(t))) { if (!SECRET_NAME.test(m[1])) continue; /* the search goes on right behind the sign, so "x = password=…" is found too */
    VALUE.lastIndex = NAME.lastIndex; if (!VALUE.test(t)) continue; out += t.slice(pos, NAME.lastIndex) + MARK; pos = NAME.lastIndex = VALUE.lastIndex; }
  return out + t.slice(pos);
}
/* Pattern, replacement and, where a pattern would search long text in vain, the sign without which it is not tried at all */
const RULES = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, MARK],
  [/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/gi, `$1${MARK}@`, '://'], /* credentials in URLs */
  [/\b((?:proxy-)?authorization["']?\s{0,9}[:=]\s{0,9}["']?)(?:[a-z][\w-]*[ \t]+)?[^\s"']+/gi, `$1${MARK}`], /* with or without Bearer, Basic, token in front */
  [/\b(bearer)\s+(?=[^\s\d]*\d)[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${MARK}`],
  [/(?<=\s)(-u|--user|--proxy-user)([ =]{0,3})(["']?)[^\s:"']+:[^\s"']+\3/g, `$1$2${MARK}`], /* curl -u name:password */
  [/\b((?:login|sshpass|mysql|mysqldump|mariadb)\b[^\n]{0,200}?\s-p[ =]{0,3})(?:"[^"\n]*"|'[^'\n]*'|[^\s"']+)/g, `$1${MARK}`], /* only there -p is a password, elsewhere mostly a port */
  [/\b(?:sk-ant-|sk-proj-|sk-|pk-|rk-)[A-Za-z0-9_-]{16,}/g, MARK],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bglpat-[A-Za-z0-9_-]{16,}/g, MARK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MARK],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, MARK],
  [/\bAIza[A-Za-z0-9_-]{30,}/g, MARK],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, MARK], /* JWT */
  [/\b(?:npm|hf|pypi|dop|sq0atp)_[A-Za-z0-9_-]{20,}/g, MARK],
  [/(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, MARK, '@'] /* e-mail addresses */
];
/* The end of a key whose beginning was cut off: the lines of the key before it go too. Line by line backwards, never over the last match. */
function keyEnds(t) {
  let out = '', pos = 0; for (const m of t.matchAll(/-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g)) {
    let start = Math.max(pos, t.lastIndexOf('\n', m.index - 1) + 1); while (start > pos) { const before = Math.max(pos, t.lastIndexOf('\n', start - 2) + 1); if (start < 2 || !/^[A-Za-z0-9+/=]+$/.test(t.slice(before, start - 1))) break; start = before; }
    out += t.slice(pos, start) + MARK; pos = m.index + m[0].length;
  }
  return out + t.slice(pos);
}
const shannon = s => { const n = new Map(); for (const c of s) n.set(c, (n.get(c) || 0) + 1); let h = 0; for (const v of n.values()) { const p = v / s.length; h -= p * Math.log2(p); } return h; };
/* Long strings that look random: hex from 32 characters, or a mix of upper case, lower case and digits with high variety */
function looksRandom(s) {
  if (/^[0-9a-f]{32,}$/i.test(s)) return true;
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/\d/.test(s)) return false;
  return shannon(s) >= (s.includes('/') || s.includes('+') ? 4.3 : 3.8);
}
const LONG = /[A-Za-z0-9_+/=-]{28,}/g;

/* Replaces the user name in paths. "name" is the name of the account the app runs under (optional). */
function hidePathUser(t, name) {
  t = t.replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"'<>|:*?]+/gi, `$1${USER}`).replace(/(\/Users\/|\/home\/)[^/\s"'<>|:*?]+/g, `$1${USER}`);
  if (name && name.length >= 3) t = t.replace(new RegExp(`(?<=[\\\\/])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\\\/\\s"'<>|:*?]|$)`, 'gi'), USER);
  return t;
}
/* maxIn: how much is looked at. Longer text loses its middle. */
function redact(text, userName = '', maxIn = MAX_IN) {
  let t = String(text ?? ''); if (t.length > maxIn) t = t.slice(0, maxIn - 3000).replace(/\S+$/, '') + CUT + t.slice(-3000).replace(/^\S+/, ''); /* the patterns below must never see megabytes. The words at the cut go too: half a key would not be recognized any more */
  t = t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  t = t.replace(/\r\n?/g, '\n');
  for (const [re, to, sign] of RULES) if (!sign || t.includes(sign)) t = t.replace(re, to);
  t = named(keyEnds(t));
  t = t.replace(LONG, m => looksRandom(m) ? MARK : m);
  t = hidePathUser(t, userName);
  return t.replace(/\n{3,}/g, '\n\n').trim();
}
/* Long pasted blocks: the beginning and the end stay, the middle goes */
function shorten(t, max = MAX_TASK) {
  if (t.length <= max) return t;
  return t.slice(0, HEAD) + CUT + t.slice(t.length - Math.min(TAIL, max - HEAD - CUT.length));
}
/* Texts Claude Code or the system put into the prompt on their own: not written by the user */
const SYSTEM_TEXT = /^(<[a-z][\w-]*[ >/]|\[Request interrupted|Caveat: The messages below|This session is being continued|\[Image|<system-reminder)/i;
/* The name after a leading slash ("/humanizer text" or "/plugin:skill"), otherwise null */
const slashName = t => { const m = /^\s*\/([A-Za-z0-9][\w:.-]{0,63})(?=\s|$)/.exec(String(t ?? '')); return m ? m[1] : null; };
/* What of a prompt may be kept and sent: cleaned and shortened text, or null for empty input, slash commands and system texts */
function prepareTask(raw, userName = '') {
  if (typeof raw !== 'string') return null; const t = raw.trim();
  if (!t || slashName(t) || SYSTEM_TEXT.test(t) || t.includes('<system-reminder>')) return null;
  const clean = shorten(redact(t, userName)); return clean && clean !== MARK ? clean : null;
}

module.exports = { redact, shorten, prepareTask, slashName, hidePathUser, looksRandom, MARK, USER, MAX_TASK };

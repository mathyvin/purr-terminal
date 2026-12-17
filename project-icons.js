'use strict';
/* The automatic picture of a project: matching words in the name first (they count a lot), then in the start of the instruction file (they count little),
   otherwise a checksum of the name that avoids pictures of other open projects. Pure functions, main process only.
   The text of the instruction file is only compared with the word list here, it is not kept, shown or sent anywhere. */
const ICON_NAMES = ['torii', 'chip', 'block', 'console', 'weather', 'music', 'book', 'map', 'receipts', 'camera', 'ring', 'bowl', 'chart', 'robot', 'rocket', 'plant'];
/* picture -> words (German and English). Short words (up to 3 letters) and those with "!" must be a whole word of the name, longer ones its beginning (not the middle: "Preise" is no "Reise", "Messenger" no "Essen"). */
const WORDS = {
  torii: ['japan', 'nihongo'], block: ['minecraft', 'blender'], console: ['terminal', 'cli'], chip: ['iot', 'sensor', 'esp'], weather: ['wetter', 'weather'],
  music: ['musik', 'audio', 'music'], receipts: ['rechnung', 'beleg', 'buchhaltung'], camera: ['foto', 'video', 'kamera', 'camera'], map: ['karte', 'reise'], book: ['docs', 'notiz', 'buch'],
  ring: ['schmuck', 'jewelry'], bowl: ['essen!', 'rezept', 'recipe'], chart: ['trading', 'kurs', 'finanz'], robot: ['bot', 'agent', 'nora', 'robot', 'roboter'], rocket: ['rakete', 'rocket', 'launch'], plant: ['pflanze', 'garten', 'plant']
};
const NAME_WEIGHT = 100, TEXT_MIN = 3;

/* Words of a name: split at everything that is not a letter or digit and at lower-to-upper changes ("JapanPfad" -> japan, pfad) */
const nameTokens = name => String(name).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const wordsOfText = text => String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/* Does a token of the name contain the word? A short word has to stand alone, a digit may follow ("esp32"). */
const bare = w => w.replace('!', '');
const inName = (token, word) => token === bare(word) || !word.endsWith('!') && token.startsWith(word) && (word.length >= 4 || /^\d+$/.test(token.slice(word.length)));

function scoreName(name) {
  const tokens = nameTokens(name), score = {};
  for (const [icon, words] of Object.entries(WORDS)) for (const w of words) if (tokens.some(t => inName(t, w))) score[icon] = Math.max(score[icon] || 0, NAME_WEIGHT + w.length);
  return score;
}
function scoreText(text) {
  const tokens = wordsOfText(text).slice(0, 4000), score = {};
  for (const t of tokens) for (const [icon, words] of Object.entries(WORDS)) if (words.some(w => t === bare(w) || (!w.endsWith('!') && w.length >= 5 && t.startsWith(w)))) score[icon] = (score[icon] || 0) + 1; /* a word counts once per picture */
  return score;
}
const hashOf = name => { let h = 0; for (const c of String(name).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const best = score => { const l = Object.entries(score).sort((a, b) => b[1] - a[1]); return l.length ? { icon: l[0][0], value: l[0][1], next: l[1]?.[1] ?? 0 } : null; };

/* { name, text, taken } -> { icon, by } with by = 'name' | 'text' | 'hash'. taken: pictures of the other open projects. */
function chooseIcon({ name = '', text = '', taken = [] } = {}) {
  const n = best(scoreName(name)); if (n) return { icon: n.icon, by: 'name' };
  const t = best(scoreText(text)); if (t && t.value >= TEXT_MIN && t.value > t.next) return { icon: t.icon, by: 'text' };
  const start = hashOf(name) % ICON_NAMES.length, used = new Set(taken);
  for (let i = 0; i < ICON_NAMES.length; i++) { const icon = ICON_NAMES[(start + i) % ICON_NAMES.length]; if (!used.has(icon)) return { icon, by: 'hash' }; }
  return { icon: ICON_NAMES[start], by: 'hash' };
}
module.exports = { ICON_NAMES, WORDS, chooseIcon, scoreName, scoreText, nameTokens };

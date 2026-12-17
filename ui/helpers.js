'use strict';
/* Small helpers and the states every pane can have. */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = (n, k = '') => `<svg class="ic ${k}" viewBox="0 0 24 24" aria-hidden="true">${LUCIDE[n]}</svg>`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/* A count with its noun: key.one or key.many in texts.js */
const plural = (n, key) => tx(`${key}.${n === 1 ? 'one' : 'many'}`, { n });
const wait = ms => new Promise(r => setTimeout(r, ms));
/* Waits for the next frame, but at most 100 ms: a hidden or minimized window gets no frames, and opening a terminal must not depend on them. */
const nextFrame = () => Promise.race([new Promise(r => requestAnimationFrame(r)), wait(100)]);

/* A part of the page that is drawn anew between pressing and releasing the mouse button loses the click, because the pressed button is gone.
   So drawing waits while a button is held and follows right after the click. Use: if (holdRender(renderX)) return; */
let pointerHeld = false; const heldRenders = new Set();
const holdRender = fn => pointerHeld && !!heldRenders.add(fn);
addEventListener('pointerdown', () => { pointerHeld = true; }, true);
addEventListener('click', () => { pointerHeld = false; }, true); /* what the click itself draws comes at once */
const releaseRenders = () => setTimeout(() => { pointerHeld = false; const l = [...heldRenders]; heldRenders.clear(); for (const f of l) f(); }, 0); /* after the click event, which follows the release */
for (const e of ['pointerup', 'pointercancel', 'dragend']) addEventListener(e, releaseRenders, true);
addEventListener('blur', e => { if (e.target === window) releaseRenders(); }); /* the app loses the focus. Not the blur of an element: pressing a button takes the focus from the terminal */

/* The states from the hooks. Every shape is readable without color. */
const STATES = Object.fromEntries(['ready', 'working', 'waiting', 'done', 'error', 'limit', 'unknown'].map(k => [k, { get word() { return tx('state.' + k); } }]));
/* ready and unknown (Codex without a report yet) show no duration */
const quiet = z => z === 'ready' || z === 'unknown';
const GLYPHS = {
  working: '<circle cx="5" cy="5" r="3.25" fill="currentColor"/>',
  waiting: '<circle cx="5" cy="5" r="2.75" fill="currentColor"/><circle cx="5" cy="5" r="4.75" fill="none" stroke="currentColor"/>',
  done: '<circle cx="5" cy="5" r="4.25" fill="currentColor"/><path d="M3.1 5.1l1.4 1.4 2.5-2.9" fill="none" stroke="#0c0c0c" stroke-width="1.2"/>',
  error: '<circle cx="5" cy="5" r="4.25" fill="currentColor"/><path d="M3.6 3.6l2.8 2.8M6.4 3.6L3.6 6.4" stroke="#0c0c0c" stroke-width="1.2"/>',
  ready: '<circle cx="5" cy="5" r="1.5" fill="currentColor"/>',
  unknown: '<circle cx="5" cy="5" r="3.75" fill="none" stroke="currentColor" stroke-dasharray="1.7 1.7"/>'
};
const glyph = z => z === 'limit' ? `<svg class="glyph clock" viewBox="0 0 24 24" aria-hidden="true">${LUCIDE.clock}</svg>` : `<svg class="glyph ${z}" viewBox="0 0 10 10" aria-hidden="true">${GLYPHS[z]}</svg>`;
/* How long in this state already */
function durationText(since) {
  const m = Math.floor((Date.now() - since) / 60000);
  return m < 1 ? '< 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
/* Usage limits of the account as the main process reports them: { fiveHour, week }, each { pct, resets (seconds), at (ms) } */
let limits = {};
const clockTime = s => new Date(s * 1000).toLocaleTimeString(textLocale(), { hour: '2-digit', minute: '2-digit' });
const dayName = s => new Date(s * 1000).toLocaleDateString(textLocale(), { weekday: 'long' });
const sameDay = s => new Date(s * 1000).toDateString() === new Date().toDateString();
const clockText = (s, withDay) => (withDay || !sameDay(s) ? dayName(s) + ' ' : '') + clockTime(s);
/* A time in the past: today only the time, in the last six days the weekday, before that the date (a weekday alone would be ambiguous) */
const pastText = s => sameDay(s) ? clockTime(s) : (Date.now() / 1000 - s < 6 * 86400 ? dayName(s) : new Date(s * 1000).toLocaleDateString(textLocale(), { day: 'numeric', month: 'long' })) + ' ' + clockTime(s);
const resetText = (s, withDay) => withDay || !sameDay(s) ? tx('time.dayAt', { day: dayName(s), time: clockTime(s) }) : tx('time.at', { time: clockTime(s) });
const hasExpired = (l, now = Date.now()) => l.resets * 1000 <= now;
function ageText(at, now = Date.now()) { const m = Math.floor((now - at) / 60000); return m < 1 ? tx('age.now') : m < 60 ? tx('age.min', { n: m }) : m < 1440 ? tx('age.hm', { h: Math.floor(m / 60), m: m % 60 }) : plural(Math.floor(m / 1440), 'age.days'); }
/* Until when does a reached limit last? Only if an exhausted window with a future end is known. */
function limitUntil(now = Date.now()) {
  const l = ['fiveHour', 'week'].map(k => limits[k]).filter(x => x && x.pct >= 100 && !hasExpired(x, now)).map(x => x.resets);
  return l.length ? Math.max(...l) : null;
}
const untilText = f => { const s = limitUntil(); return s ? tx('limit.until', { time: clockText(s) }) : ''; };
/* Duration or, for a limit, the time it ends */
const durationOf = f => (f.state === 'limit' && untilText(f)) || durationText(f.since);
const stateText = f => [STATES[f.state].word, quiet(f.state) ? '' : durationOf(f)].filter(Boolean).join(' · ');
const projectName = folder => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder;

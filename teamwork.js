'use strict';
/* Windows that work together: the program in one window gives the program in another one a task, waits for it and reads the result. Main process only; control.js checks the calls.
   The rules:
   - The user is asked once per pair and direction. The yes counts until one of the two windows is closed or control is switched off.
   - A task goes only into Claude Code, Codex or OpenCode, and only while it is provably at rest. Enter in the wrong moment would answer an approval, install an update or run the text in a shell.
   - An approval is never answered here. While one is open, nothing is written into that window.
   - What the user has typed and not sent stays untouched: then the task is refused. */
const ASK_MS = 100000, NO_MS = 120000, PASTE_MS = 400, START_MS = 10000, TYPING_MS = 3000, READY_MS = 20000, BOOT_MS = 90000, ARRIVE_MS = 5000, AGAIN_MS = 3000, MAX_TASK = 20000, MAX_ANSWER = 30000, MAX_WAIT = 240;
const REST = new Set(['ready', 'done', 'error']), HEAD = /^\[Task from the window "[^"\n]{0,80}", sent through Purr\]\s*/;
const TEAM_ERRORS = {
  self: 'This is your own window.', empty: 'The task is empty.', long: `The task is longer than ${MAX_TASK} characters. Put it in a file and name the file.`,
  denied: 'The user said no. Do not ask again on your own, go on without this window.', noAnswer: 'The user has not answered the question of Purr. Tell them, and try again when they are back.',
  noAgent: 'No Claude Code, Codex or OpenCode is ready there. It may still be starting, or it shows a question that only the user can answer. A plain terminal takes no tasks.', approval: 'An approval or question is open there. Only the user answers it.', busy: 'It is still working. Use wait_for_window.', limit: 'Its usage limit is reached.',
  silent: 'This program does not tell Purr what it is doing, so it is not safe to send something. In Codex the user has to open /hooks once and allow the entries.', typing: 'The user is typing there, or has a text there that is not sent yet.', leftover: 'The text is in the input of that window but was not sent, because something changed there. Tell the user.', closed: 'The window was closed.',
  lost: 'The text did not appear in the input of that window, so nothing was sent. Look with read_window, then try again.', booting: 'That program is still starting and takes no text yet. Nothing was sent. Try again in a minute.'
};
const wait = ms => new Promise(ok => setTimeout(ok, ms));
/* Plain text only: an escape sequence in it could press keys */
const cleanTask = t => String(t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').trim();
const cleanAnswer = t => typeof t === 'string' ? t.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').slice(0, MAX_ANSWER) : '';
/* How often a task stands on the screen: its head, or what OpenCode shows for a long text ("[Pasted ~5 lines]"). Frames and line breaks do not count. */
const marks = t => (String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').match(/taskfromthewindow|pasted\d+lines/g) || []).length;
const taskText = (name, text) => `[Task from the window "${String(name).replace(/["\n]/g, "'").slice(0, 80)}", sent through Purr]\n\n${text}`; /* the head also keeps a text that begins with / or ! from being a command */

class Teamwork {
  /* hooks, sessions: the real ones. ui(op, args, ms): asks the interface. on(): is the control switched on (it can be switched off in the middle). fail(code): makes the error of a call. */
  constructor({ hooks, sessions, ui, fail, on = () => true, times = {} }) { Object.assign(this, { hooks, sessions, ui, fail, on }); this.t = { ask: ASK_MS, no: NO_MS, paste: PASTE_MS, start: START_MS, typing: TYPING_MS, ready: READY_MS, boot: BOOT_MS, arrive: ARRIVE_MS, again: AGAIN_MS, ...times }; this.pairs = new Set(); this.denied = new Map(); this.asking = new Map(); this.line = Promise.resolve(); this.sending = new Set(); this.silent = new Set(); }
  forget(id) { for (const k of [...this.pairs]) if (k.split('>').includes(id)) this.pairs.delete(k); for (const k of [...this.denied.keys()]) if (k.split('>').includes(id)) this.denied.delete(k); this.silent.delete(id); this.sending.delete(id); }
  clear() { this.pairs.clear(); this.denied.clear(); }
  open(id) { return this.sessions().has(id); }
  /* One question at a time, and one for the same pair however often it is asked for */
  allow(from, to, task = '') {
    if (from === to) return Promise.reject(this.fail('self')); if (!this.open(to)) return Promise.reject(this.fail('window')); const k = from + '>' + to; if (this.pairs.has(k)) return Promise.resolve();
    if (Date.now() - (this.denied.get(k) ?? -Infinity) < this.t.no) return Promise.reject(this.fail('denied'));
    const old = this.asking.get(k); if (old) return old;
    const keys = [this.hooks.tokenOf(from), this.hooks.tokenOf(to)], p = this.line.then(async () => {
      let r = null; try { r = await this.ui('consent', { by: from, window: to, task: task.slice(0, 300), mode: this.hooks.stateOf(to)?.mode || '', ms: this.t.ask }, this.t.ask + 5000); } catch {}
      if (keys[0] !== this.hooks.tokenOf(from) || keys[1] !== this.hooks.tokenOf(to) || !keys[1]) throw this.fail('closed'); /* another window may have the number by now */
      if (r?.answer === 'yes') { this.pairs.add(k); return; } if (r?.answer === 'no') { this.denied.set(k, Date.now()); throw this.fail('denied'); } throw this.fail('noAnswer');
    }).finally(() => this.asking.delete(k));
    this.asking.set(k, p); this.line = p.catch(() => {}); return p;
  }
  /* Why nothing may be written there now, or null. Only what is known for sure counts as rest. */
  obstacle(id) {
    if (!this.on()) return 'off'; const s = this.hooks.stateOf(id), e = this.sessions(); if (!s || !e.has(id)) return 'closed'; if (!this.hooks.present(id)) return 'noAgent';
    if (s.pending.length || s.state === 'waiting') return 'approval'; if (this.silent.has(id)) { if (this.hooks.turnOf(id) > 0 && this.hooks.reports(id)) this.silent.delete(id); /* it does by now */ else return 'silent'; }
    /* Codex reports nothing before its first task. It has connected, which it does only after its own questions at the start, and nobody has pressed Enter since: then it is at rest. */
    const known = this.hooks.reports(id) && s.state !== 'unknown'; if (!known && !(this.hooks.connectedAt(id) > e.lastEnterOf(id))) return 'silent';
    if (s.state === 'limit') return 'limit'; if (s.state === 'working' || s.agents.length) return 'busy'; if (s.state !== 'unknown' && !REST.has(s.state)) return 'busy';
    if (e.guarded(id) || e.draftOf(id) || Date.now() - e.lastInputOf(id) < this.t.typing) return 'typing'; return null;
  }
  /* OpenCode connects long before it has an input: a slow tool server can hold up its interface for most of a minute, and text that comes earlier is gone without a trace. So here the screen decides. */
  drawn(id) { return this.hooks.runningIn(id) === 'opencode'; }
  async field(id) { try { return await this.ui('field', { window: id }) || {}; } catch { return {}; } }
  /* A window that was just opened needs a moment, and the user may just have finished typing */
  async atRest(id) { const start = Date.now(), slow = this.drawn(id) && await this.sessions().isRunning(id) === true, end = start + (slow ? this.t.boot : this.t.ready); for (;;) { let o = this.obstacle(id); if (!o && this.drawn(id)) { const f = await this.field(id); if (!f.takes || !/\S/.test(f.text || '')) o = 'booting'; } if (!o) return; if (!['noAgent', 'typing', 'booting'].includes(o) || Date.now() > end || o === 'typing' && Date.now() > start + this.t.ready || o === 'noAgent' && this.hooks.kindOf(id) === 'terminal') throw this.fail(o); await wait(250); } }
  async send(from, to, task, name) {
    const text = cleanTask(task); if (!text) throw this.fail('empty'); if (text.length > MAX_TASK) throw this.fail('long'); if (from === to) throw this.fail('self'); if (!this.open(to)) throw this.fail('window');
    if (this.sending.has(to)) throw this.fail('busy'); this.sending.add(to);
    try {
      await this.atRest(to); await this.allow(from, to, text); await this.atRest(to);
      if (await this.sessions().isRunning(to) !== true) throw this.fail('noAgent'); /* a second way to know: is there a program in that shell at all? */
      const o = this.obstacle(to); if (o) throw this.fail(o); const drawn = this.drawn(to), before = drawn ? marks((await this.field(to)).text) : 0, s = this.sessions(), turn = this.hooks.turnOf(to), typed = s.lastInputOf(to);
      if (!s.agentWrite(to, `\x1b[200~${taskText(name, text)}\x1b[201~`)) throw this.fail('typing'); await wait(this.t.paste + Math.min(1500, text.length / 10));
      if (drawn) { const until = Date.now() + this.t.arrive; let there = false; while (!(there = marks((await this.field(to)).text) > before) && Date.now() < until && this.open(to)) await wait(150); if (!there && !turn) throw this.fail(this.open(to) ? 'lost' : 'closed'); } /* later the screen is full of other text, and by then the input is known to work */
      if (this.obstacle(to) || s.lastInputOf(to) !== typed || !s.agentWrite(to, '\r')) throw this.fail(this.open(to) ? 'leftover' : 'closed');
      const end = Date.now() + this.t.start; let again = Date.now() + this.t.again; const waits = () => Date.now() < end && this.open(to) && this.hooks.turnOf(to) === turn;
      while (waits()) { await wait(100); if (drawn && Date.now() > again && waits()) { again = Infinity; if (marks((await this.field(to)).text) > before && waits() && !this.obstacle(to) && s.lastInputOf(to) === typed) s.agentWrite(to, '\r'); } } /* once more if the text still stands there: while its models load, OpenCode does not take Enter */
      if (!this.open(to)) throw this.fail('closed'); if (this.hooks.turnOf(to) !== turn) return { started: true, window: to };
      const note = 'Sent, but the program has not reported a start. Look with read_window.'; if (drawn) return { started: null, window: to, note }; this.silent.add(to); return { started: null, window: to, note: note + ' ' + TEAM_ERRORS.silent };
    } finally { this.sending.delete(to); }
  }
  result(id) {
    const s0 = this.hooks.stateOf(id), s = s0 && !this.hooks.reports(id) ? { ...s0, state: 'unknown' } : s0, finished = !!s && REST.has(s.state) && !s.agents.length, answer = finished ? this.hooks.answerOf(id) : '';
    return { window: id, state: s?.state === 'waiting' ? 'waits for the user (approval or question)' : s?.state || 'closed', finished, ...(answer ? { answer } : {}) };
  }
  async waitFor(from, to, seconds) {
    await this.allow(from, to); const end = Date.now() + Math.min(MAX_WAIT, Math.max(1, seconds)) * 1000;
    for (;;) { if (!this.on()) throw this.fail('off'); if (!this.open(to)) throw this.fail('closed'); const r = this.result(to); if (r.finished || ['limit', 'unknown'].includes(r.state) || Date.now() >= end) return r.finished ? r : { ...r, note: r.state === 'unknown' ? TEAM_ERRORS.silent : 'Not finished yet.' }; await wait(200); }
  }
  /* The last answer if the program reported one, and what is on the screen */
  async read(from, to) { await this.allow(from, to); const { text } = await this.ui('screen', { window: to }) || {}; return { ...this.result(to), screen: cleanAnswer(text), ...(/\S/.test(text || '') ? {} : { note: 'The window shows nothing yet, its program is still starting.' }) }; }
}
module.exports = { Teamwork, TEAM_ERRORS, HEAD, MAX_WAIT, marks, cleanTask, cleanAnswer, taskText };

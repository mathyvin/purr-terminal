'use strict';
/* Windows that work together: the program in one window gives the program in another one a task, waits for it and reads the result. Main process only; control.js checks the calls.
   The rules:
   - The user is asked once per pair and direction. The yes counts until one of the two windows is closed or control is switched off.
   - A task goes only into Claude Code, Codex or OpenCode, and only while it is provably at rest. Enter in the wrong moment would answer an approval, install an update or run the text in a shell.
   - A hint goes only into a program that is working, and stopping presses Esc only while it works. Both count as part of the same yes.
   - An approval is never answered here. While one is open, nothing is written into that window, not even Esc: that would be a no.
   - What the user has typed and not sent stays untouched: then the task is refused. */
const { BEHAVIOR } = require('./programs');
const ASK_MS = 100000, NO_MS = 120000, PASTE_MS = 400, START_MS = 10000, TYPING_MS = 3000, READY_MS = 20000, BOOT_MS = 90000, ARRIVE_MS = 5000, AGAIN_MS = 3000, STOP_MS = 15000, SETTLE_MS = 1500, MAX_TASK = 20000, MAX_ANSWER = 30000, MAX_WAIT = 240, MAX_MINUTES = 60;
const REST = new Set(['ready', 'done', 'error']), HEAD = /^\s*(?:<pasted_content[^>\n]{0,80}>\s*)?\[(?:Task|Hint) from the window "[^"\n]{0,80}", sent through Purr\]\s*/; /* Claude Code wraps pasted text in a tag */
const TEAM_ERRORS = {
  self: 'This is your own window.', empty: 'The task is empty.', long: `The task is longer than ${MAX_TASK} characters. Put it in a file and name the file.`,
  denied: 'The user said no. Do not ask again on your own, go on without this window.', noAnswer: 'The user has not answered the question of Purr. Tell them, and try again when they are back.',
  noAgent: 'No Claude Code, Codex, OpenCode or Grok is ready there. It may still be starting, or it shows a question that only the user can answer. A plain terminal takes no tasks.', approval: 'An approval or question is open there. Only the user answers it.', busy: 'It is still working. Use wait_for_window, send_hint for something it should know now, or stop_window.', idle: 'It is not working, so there is nothing to add to. Use send_task.', stuck: 'It is still working although Purr pressed Esc. Look with read_window and tell the user.', limit: 'Its usage limit is reached.',
  silent: 'This program does not tell Purr what it is doing, so it is not safe to send something. In Codex the user has to open /hooks once and allow the entries.', typing: 'The user is typing there, or has a text there that is not sent yet.', leftover: 'The text is in the input of that window but was not sent, because something changed there. Tell the user.', closed: 'The window was closed.',
  lost: 'The text did not appear in the input of that window, so nothing was sent. Look with read_window, then try again.', booting: 'That program is still starting and takes no text yet. Nothing was sent. Try again in a minute.'
};
const SIGNS = {
  failures: 'Several tool calls failed in a row. Look with read_window whether it finds a way out.', repeating: 'It makes the same tool call again and again. That can be a loop, or it waits for something on purpose. Look with read_window.',
  model_error: 'The model behind it failed (last_model_error), for example a timeout or a server that is gone. It may have gone on by itself. Look with read_window and check whether the model server is running.',
  no_activity: 'No sign of activity for a while. A long tool may be running (running_tools), or it hangs.', no_result: 'It is busy, but no file in its folder has changed for a while. It may be trying ever new things without getting further. Look with read_window at what it is trying, and decide: a hint, a stop, or go on. For work without files this is normal.', check_in: 'The time you asked for has passed. Check whether the result is getting better.'
};
const wait = ms => new Promise(ok => setTimeout(ok, ms));
/* Plain text only: an escape sequence in it could press keys */
const cleanTask = t => String(t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').trim();
const cleanAnswer = t => typeof t === 'string' ? t.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').slice(0, MAX_ANSWER) : '';
/* How often a task stands on the screen: its head, or what OpenCode shows for a long text ("[Pasted ~5 lines]"). Frames and line breaks do not count. */
const marks = t => (String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').match(/(?:task|hint)fromthewindow|pasted\d+lines/g) || []).length;
/* The last lines on the screen while Claude Code ("esc to interrupt"), Codex (the same) or OpenCode ("esc interrupt", "esc again to interrupt") work */
const lastLines = t => String(t || '').split('\n').filter(l => /\S/.test(l)).slice(-6).join('\n'), worksOnScreen = t => /\besc (?:again )?(?:to )?interrupt\b/i.test(lastLines(t));
const taskText = (name, text, kind = 'Task') => `[${kind} from the window "${cleanTask(name).replace(/["\n\t]/g, "'").slice(0, 80)}", sent through Purr]\n\n${text}`; /* the head also keeps a text that begins with / or ! from being a command */

class Teamwork {
  /* hooks, sessions: the real ones. ui(op, args, ms): asks the interface. on(): is the control switched on (it can be switched off in the middle). fail(code): makes the error of a call. */
  constructor({ hooks, sessions, ui, fail, on = () => true, folderOf = () => '', times = {} }) { Object.assign(this, { hooks, sessions, ui, fail, on, folderOf }); this.t = { ask: ASK_MS, no: NO_MS, paste: PASTE_MS, start: START_MS, typing: TYPING_MS, ready: READY_MS, boot: BOOT_MS, arrive: ARRIVE_MS, again: AGAIN_MS, stop: STOP_MS, settle: SETTLE_MS, minute: 60000, ...times }; this.pairs = new Set(); this.denied = new Map(); this.asking = new Map(); this.line = Promise.resolve(); this.sending = new Set(); this.silent = new Set(); this.hinted = new Set(); this.given = new Map(); this.gaveAt = new Map(); this.told = new Map(); /* windows that got a hint in this turn; the turn that came from here */ }
  forget(id) { this.hinted.delete(id); this.given.delete(id); this.gaveAt.delete(id); for (const k of [...this.pairs]) if (k.split('>').includes(id)) this.pairs.delete(k); for (const k of [...this.denied.keys()]) if (k.split('>').includes(id)) this.denied.delete(k); for (const k of [...this.told.keys()]) if (k.split('>').includes(id)) this.told.delete(k); this.silent.delete(id); this.sending.delete(id); }
  clear() { this.pairs.clear(); this.denied.clear(); this.era = (this.era || 0) + 1; } /* a question that is still open belongs to the old era */
  open(id) { return this.sessions().has(id); }
  /* The same program run in that window as now? A window that was ended and started again keeps its number but gets a new token. */
  same(id) { const k = this.hooks.tokenOf(id); return () => this.open(id) && this.hooks.tokenOf(id) === k; }
  /* The sessions for one call: it writes only into the run of the window it was allowed for, and not after the control was switched off in between */
  bound(from, to) { const era = this.era, k = [this.hooks.tokenOf(from), this.hooks.tokenOf(to)], x = this.sessions(), same = () => this.on() && era === this.era && k[0] === this.hooks.tokenOf(from) && k[1] === this.hooks.tokenOf(to); return { same, lastInputOf: id => x.lastInputOf(id), draftOf: id => x.draftOf(id), guarded: id => x.guarded(id), agentWrite: (id, d) => same() && x.agentWrite(id, d) }; }
  /* One question at a time, and one for the same pair however often it is asked for */
  allow(from, to, task = '') {
    if (from === to) return Promise.reject(this.fail('self')); if (!this.open(to)) return Promise.reject(this.fail('window')); const k = from + '>' + to; if (this.pairs.has(k)) return Promise.resolve();
    if (Date.now() - (this.denied.get(k) ?? -Infinity) < this.t.no) return Promise.reject(this.fail('denied'));
    const old = this.asking.get(k); if (old) return old;
    const era = this.era, keys = [this.hooks.tokenOf(from), this.hooks.tokenOf(to)], p = this.line.then(async () => {
      let r = null; try { r = await this.ui('consent', { by: from, window: to, task: task.slice(0, 300), mode: this.hooks.stateOf(to)?.mode || '', ms: this.t.ask }, this.t.ask + 5000); } catch {}
      if (keys[0] !== this.hooks.tokenOf(from) || keys[1] !== this.hooks.tokenOf(to) || !keys[1]) throw this.fail('closed'); /* another window may have the number by now */
      if (era !== this.era || !this.on()) throw this.fail('off'); if (r?.answer === 'yes') { this.pairs.add(k); return; } if (r?.answer === 'no') { this.denied.set(k, Date.now()); throw this.fail('denied'); } throw this.fail('noAnswer');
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
  does(id) { return BEHAVIOR[this.hooks.runningIn(id)] || {}; }
  drawn(id) { return !!this.does(id).drawn; }
  /* May the keys that take out a returned text be pressed? */
  async leftOver(id) { if (!this.does(id).filled) return true; const { text } = await this.field(id); return this.holds(id, text) && !this.asks(id, text); }
  /* Is there something in its input? Only known for some. The user may have queued a text there that came back when it was stopped: it is not counted as a draft, and a task would take it along. */
  holds(id, text) { const { filled } = this.does(id); return !!filled && filled.test(lastLines(text)); }
  /* The task or hint as it goes into the input of that program */
  paste(id, text) { const e = this.does(id).lineEnd; return `\x1b[200~${e ? text.replace(/\n/g, e) : text}\x1b[201~`; }
  /* Does the text from here still stand in the input, and no question over it? Only then the key is pressed once more. */
  stands(id, text, before) { return marks(text) > before && !this.asks(id, text); }
  /* A question on the screen that its reports have not told yet, or never tell (trust in a folder). Enter would answer it. */
  asks(id, text) { const p = this.does(id).asks; return !!p && (typeof text !== 'string' || p.test(text)); } /* a screen that cannot be read counts as a question */
  async field(id) { try { return await this.ui('field', { window: id }) || {}; } catch { return {}; } }
  /* A window that was just opened needs a moment, and the user may just have finished typing */
  async atRest(id) { const start = Date.now(), slow = this.drawn(id) && await this.sessions().isRunning(id) === true, end = start + (slow ? this.t.boot : this.t.ready); for (;;) { let o = this.obstacle(id); if (!o && this.drawn(id)) { const f = await this.field(id); if (!f.takes || !/\S/.test(f.text || '')) o = 'booting'; else if (this.asks(id, f.text)) o = 'approval'; else if (this.holds(id, f.text)) o = 'typing'; } if (!o) return; if (!['noAgent', 'typing', 'booting'].includes(o) || Date.now() > end || o === 'typing' && Date.now() > start + this.t.ready || o === 'noAgent' && this.hooks.kindOf(id) === 'terminal') throw this.fail(o); await wait(250); } }
  /* Why nothing may be added to the work there or stopped now, or null. The same protections as for a task, only that it has to work. */
  async hurdle(id, typing = true) {
    const o = this.obstacle(id); if (o && !['busy', 'typing'].includes(o)) return o; const s = this.sessions(), t = this.t.typing; if (!typing && this.does(id).stopClears) typing = true;
    if (s.guarded(id) || Date.now() - s.lastInputOf(id) < t || typing && s.draftOf(id)) return 'typing'; if (this.does(id).asks && this.asks(id, (await this.field(id)).text)) return 'approval'; return await this.working(id) ? null : 'idle';
  }
  /* Claude Code takes up a waiting hint after it has reported its end, without a word. So after a hint the screen counts too. */
  async working(id, look = this.hinted.has(id)) { const s = this.hooks.stateOf(id); return !!s && (s.state === 'working' || s.agents.length > 0) || look && await this.busyScreen(id); }
  /* A screen that cannot be read proves no rest */
  async busyScreen(id, unread = this.open(id)) { const { text } = await this.field(id); return typeof text !== 'string' ? unread : this.does(id).works ? this.does(id).works.test(lastLines(text)) : worksOnScreen(text); }
  /* After a hint: quiet for a moment, not only in the gap before it is taken up */
  async resting(id) { if (!this.hinted.has(id)) return true; const end = Date.now() + this.t.settle; do { if (await this.working(id)) return false; await wait(100); } while (Date.now() < end); return true; }
  /* A text for a program that is working. All three take it up before their next step (Claude Code and Codex after the running tool, OpenCode before the next call of the model), measured with 2.1.358, 0.180.0 and 2.6.7. */
  async hint(from, to, hint, name) {
    const text = cleanTask(hint); if (!text) throw this.fail('empty'); if (text.length > MAX_TASK) throw this.fail('long'); if (from === to) throw this.fail('self'); if (!this.open(to)) throw this.fail('window');
    if (this.sending.has(to)) throw this.fail('busy'); this.sending.add(to);
    try {
      const s = this.bound(from, to); let o = await this.hurdle(to); if (o) throw this.fail(o); await this.allow(from, to, text); if (o = await this.hurdle(to)) throw this.fail(o); if (await this.sessions().isRunning(to) !== true) throw this.fail('noAgent');
      const drawn = this.drawn(to), typed = s.lastInputOf(to), seen = (await this.field(to)).text, before = marks(seen), noted = () => this.hooks.turnOf(to) + this.hooks.inboxOf(to), count = noted(), ours = this.given.get(to) === this.hooks.turnOf(to);
      if (o = await this.hurdle(to)) throw this.fail(o); if (o = this.obstacle(to), o && o !== 'busy') throw this.fail(o); if (s.lastInputOf(to) !== typed || s.draftOf(to) || s.guarded(to)) throw this.fail('typing'); /* busy hides it */ if (!s.agentWrite(to, this.paste(to, taskText(name, text, 'Hint')))) throw this.fail(s.same() ? 'typing' : 'closed'); await wait(this.t.paste + Math.min(1500, text.length / 10));
      /* It may have finished meanwhile. Then the text starts it again, which is what the sender wants. An approval or a key of the user stops it here. */
      const key = this.does(to).hintKey || '\r'; if (this.does(to).asks && this.asks(to, (await this.field(to)).text)) throw this.fail('leftover');
      const now = this.obstacle(to); if (now && now !== 'busy' || s.lastInputOf(to) !== typed || !s.agentWrite(to, key)) throw this.fail(this.open(to) ? 'leftover' : 'closed'); this.hinted.add(to);
      const end = Date.now() + this.t.again; while (this.open(to) && noted() === count && Date.now() < end) await wait(100);
      if (drawn && noted() === count && [null, 'busy'].includes(this.obstacle(to)) && s.lastInputOf(to) === typed && this.stands(to, (await this.field(to)).text, before) && noted() === count && [null, 'busy'].includes(this.obstacle(to)) && s.lastInputOf(to) === typed) { s.agentWrite(to, key); const later = Date.now() + this.t.again; while (this.open(to) && noted() === count && Date.now() < later) await wait(100); }
      if (!this.open(to)) throw this.fail('closed'); if (ours) this.given.set(to, this.hooks.turnOf(to)); const sure = noted() !== count;
      return { sent: true, confirmed: sure, window: to, note: (sure ? '' : this.does(to).lateHint ? 'Codex confirms a hint only when it takes it up. ' : 'The program has not confirmed it, look with read_window. ') + 'It reads the hint before its next step, not in the middle of an answer. If it must not go on at all, use stop_window.' };
    } finally { this.sending.delete(to); }
  }
  /* Esc until it really rests. OpenCode wants it twice, and all three go on with a waiting hint after the first stop. Never Esc into a program at rest: there it opens other things. */
  async stop(from, to) {
    if (from === to) throw this.fail('self'); if (!this.open(to)) throw this.fail('window'); if (this.sending.has(to)) throw this.fail('busy'); this.sending.add(to);
    try {
      const s = this.bound(from, to), idle = { stopped: false, window: to, note: 'It was not working.' }; let o = await this.hurdle(to, false); if (o === 'idle') return idle; if (o) throw this.fail(o); await this.allow(from, to); if ((o = await this.hurdle(to, false)) === 'idle') return idle; if (o) throw this.fail(o);
      const typed = s.lastInputOf(to), ours = this.given.get(to) === this.hooks.turnOf(to), end = Date.now() + this.t.stop, sure = async () => this.hooks.stateOf(to)?.state === 'working' || await this.busyScreen(to, false) /* a key only if it surely works: a screen that cannot be read keeps it from counting as calm, no more */, busy = () => this.working(to, true), main = async () => this.hooks.stateOf(to)?.state === 'working' || await this.busyScreen(to);
      if (Date.now() - typed < this.t.typing) throw this.fail('typing'); /* a key that came while the screen was read */
      /* Subagents do not count here: one in the background goes on after Esc, and more Esc would not change that */
      const press = async () => { if (this.does(to).asks && this.asks(to, (await this.field(to)).text)) throw this.fail('approval'); if (!this.open(to)) throw this.fail('closed'); const x = this.obstacle(to); if (x && !['busy', 'typing'].includes(x)) throw this.fail(x); if (s.lastInputOf(to) !== typed || this.does(to).stopClears && s.draftOf(to) || !s.agentWrite(to, this.does(to).stopKey || '\x1b')) throw this.fail('typing'); };
      const until = async (ok, ms) => { const e = Date.now() + ms; while (this.open(to) && Date.now() < e) { if (await ok()) return true; await wait(80); } return false; };
      for (;;) {
        if (await sure()) { await press(); if (this.does(to).escTwice) { await until(async () => /esc again/i.test((await this.field(to)).text || ''), 700); if (await sure()) await press(); } await until(async () => !await main(), 2000); }
        const calm = !await until(main, this.t.settle); if (!this.open(to)) throw this.fail('closed'); if (calm) break; if (Date.now() > end) throw this.fail('stuck');
      }
      this.hinted.delete(to);
      /* Stopped before the first word, Claude Code puts the text back into its input, and the next task would be added to it. Ctrl+U takes out only what came from here. */
      if (ours && this.does(to).restores && !this.obstacle(to) && s.lastInputOf(to) === typed && !(this.does(to).stopClears && typed > (this.gaveAt.get(to) || 0)) && await this.leftOver(to) && !this.obstacle(to) && s.lastInputOf(to) === typed) { s.agentWrite(to, this.does(to).restores); await wait(300); } /* Grok also puts back what the user has queued: then it stays */
      const still = await busy(); return { stopped: true, window: to, ...(still ? { note: 'Its subagents may still be working in the background.' } : {}) };
    } finally { this.sending.delete(to); }
  }
  async send(from, to, task, name) {
    const text = cleanTask(task); if (!text) throw this.fail('empty'); if (text.length > MAX_TASK) throw this.fail('long'); if (from === to) throw this.fail('self'); if (!this.open(to)) throw this.fail('window');
    if (this.sending.has(to)) throw this.fail('busy'); this.sending.add(to);
    try {
      const s = this.bound(from, to), calm = async () => { if (!await this.resting(to)) throw this.fail('busy'); await this.atRest(to); };
      await calm(); await this.allow(from, to, text); await calm(); this.hinted.delete(to);
      if (await this.sessions().isRunning(to) !== true) throw this.fail('noAgent'); /* a second way to know: is there a program in that shell at all? */
      const o = this.obstacle(to); if (o) throw this.fail(o); const drawn = this.drawn(to), seen = drawn ? (await this.field(to)).text : '', before = marks(seen), turn = this.hooks.turnOf(to), typed = s.lastInputOf(to), late = this.obstacle(to) || (drawn && this.asks(to, seen) ? 'approval' : this.holds(to, seen) ? 'typing' : null); if (late) throw this.fail(late); /* reading the screen took a moment */
      if (!s.agentWrite(to, this.paste(to, taskText(name, text)))) throw this.fail(s.same() ? 'typing' : 'closed'); await wait(this.t.paste + Math.min(1500, text.length / 10));
      if (drawn) { const until = Date.now() + this.t.arrive; let there = false; while (!(there = marks((await this.field(to)).text) > before) && Date.now() < until && this.open(to)) await wait(150); if (!there && !turn) throw this.fail(this.open(to) ? 'lost' : 'closed'); } /* later the screen is full of other text, and by then the input is known to work */
      if (this.does(to).asks && this.asks(to, (await this.field(to)).text)) throw this.fail('leftover'); if (this.obstacle(to) || s.lastInputOf(to) !== typed || !s.agentWrite(to, '\r')) throw this.fail(this.open(to) ? 'leftover' : 'closed');
      const end = Date.now() + this.t.start; let again = Date.now() + this.t.again; const waits = () => Date.now() < end && this.open(to) && this.hooks.turnOf(to) === turn;
      while (waits()) { await wait(100); if (drawn && Date.now() > again && waits()) { again = Infinity; if (this.stands(to, (await this.field(to)).text, before) && waits() && !this.obstacle(to) && s.lastInputOf(to) === typed) s.agentWrite(to, '\r'); } } /* once more if the text still stands there: while its models load, OpenCode does not take Enter */
      if (!this.open(to)) throw this.fail('closed'); if (this.hooks.turnOf(to) !== turn) { this.given.set(to, this.hooks.turnOf(to)); this.gaveAt.set(to, Date.now()); return { started: true, window: to }; }
      const note = 'Sent, but the program has not reported a start. Look with read_window.'; if (drawn) return { started: null, window: to, note }; this.silent.add(to); return { started: null, window: to, note: note + ' ' + TEAM_ERRORS.silent };
    } finally { this.sending.delete(to); }
  }
  result(id) {
    const s0 = this.hooks.stateOf(id), s = s0 && !this.hooks.reports(id) ? { ...s0, state: 'unknown' } : s0, finished = !!s && REST.has(s.state) && !s.agents.length, answer = finished ? this.hooks.answerOf(id) : '';
    return { window: id, state: s?.state === 'waiting' ? 'waits for the user (approval or question)' : s?.state || 'closed', finished, ...(answer ? { answer } : {}) };
  }
  async waitFor(from, to, seconds) { await this.allow(from, to); return this.follow(to, Date.now() + Math.min(MAX_WAIT, Math.max(1, seconds)) * 1000); }
  /* look: asked again and again while it works or waits for the user; what it returns ends the waiting */
  async follow(to, end, look = () => null, signal = null) {
    let calm = 0; const same = this.same(to);
    for (;;) { if (signal?.aborted) return { window: to, finished: false }; if (!this.on()) throw this.fail('off'); if (!same()) throw this.fail('closed'); const found = look(); if (found) { const { answer, ...rest } = this.result(to); return { ...rest, finished: false, ...(rest.finished ? { state: 'working' } : {}), ...found }; } const r = this.result(to); if (!r.finished) calm = 0;
      if (r.finished && this.hinted.has(to)) { if (await this.working(to)) calm = 0; else calm ||= Date.now(); if (!same() || !this.result(to).finished) continue; /* it changed while the screen was read */ if (!calm || Date.now() - calm < this.t.settle) { if (Date.now() < end) { await wait(200); continue; } const { answer, ...rest } = r; return { ...rest, state: 'working', finished: false, note: 'Not finished yet.' }; } this.hinted.delete(to); }
      if (r.finished || ['limit', 'unknown'].includes(r.state) || Date.now() >= end) return r.finished ? r : { ...r, note: r.state === 'unknown' ? TEAM_ERRORS.silent : 'Not finished yet.' }; await wait(200); }
  }
  /* Longer than waitFor, and it comes back when the user is asked something there or the work seems to go nowhere (watch.js). It only tells: what to do about it is up to the program that asked. */
  async supervise(from, to, { minutes = 30, idle_minutes: idle = 15, max_failures: failures = 4, max_repeats: repeats = 6, no_result_minutes: result = 60, check_in_minutes: checkIn = 0 } = {}, signal = null) {
    await this.allow(from, to); const pair = from + '>' + to, told = this.told.get(pair) || this.told.set(pair, new Set()).get(pair), min = this.t.minute; if (told.size > 500) told.clear();
    const look = () => {
      const s = this.hooks.stateOf(to); if (!s) return null;
      if (s.state === 'waiting') { const k = 'q' + s.since; if (told.has(k)) return null; told.add(k); return { event: 'question', note: 'Only the user can answer it. Tell them.' }; }
      if (s.state !== 'working' && !s.agents.length && !this.hinted.has(to)) return null;
      const w = this.hooks.watch.of(to), now = Date.now(); if (w && now - this.hooks.watch.quietSince(w) >= result * min && now - w.lookedAt >= min) this.hooks.watch.lookForFiles(to, this.folderOf(to)); /* only when it matters, at most once a minute */
      const x = this.hooks.watch.trouble(to, { idle, failures, repeats, checkIn, result }, told, min); if (!x) return null; told.add(x.key); return { event: x.event, note: SIGNS[x.event] };
    };
    const r = await this.follow(to, Date.now() + Math.min(MAX_MINUTES, minutes) * min, look, signal), waits = this.hooks.stateOf(to)?.state === 'waiting';
    const event = r.event || (r.finished ? { done: 'done', error: 'failed', ready: 'stopped' }[r.state] : { limit: 'limit', unknown: 'unknown' }[r.state]) || (waits ? 'question' : 'nothing_new'); /* done with subagents still at work is not done */
    return { ...r, event, ...(event === 'question' ? { note: 'Only the user can answer it. Tell them.' } : event === 'nothing_new' ? { note: 'It is still working. Call supervise_window again.' } : {}), activity: this.hooks.watch.status(to) };
  }
  async status(from, to) {
    await this.allow(from, to); const s = this.bound(from, to); await this.hooks.watch.lookForFiles(to, this.folderOf(to)); const r = this.result(to), v = this.hooks.values?.get(to); if (r.finished && !await this.resting(to)) Object.assign(r, { finished: false, state: 'working' }); delete r.answer; this.still(s);
    return { ...r, program: this.hooks.runningIn(to), ...(v?.model ? { model: v.model } : {}), ...(v?.context ? { context_percent: v.context.pct } : {}), activity: this.hooks.watch.status(to) };
  }
  /* Reading takes a moment too: nothing is handed out once the control was switched off or a window closed */
  still(s) { if (!s.same()) throw this.fail(this.on() ? 'closed' : 'off'); }
  /* The last answer if the program reported one, and what is on the screen */
  async read(from, to) { await this.allow(from, to); const s = this.bound(from, to); const { text } = await this.ui('screen', { window: to }) || {}, r = this.result(to); if (r.finished && !await this.resting(to)) { r.finished = false; r.state = 'working'; delete r.answer; } this.still(s); return { ...r, screen: cleanAnswer(text), ...(/\S/.test(text || '') ? {} : { note: 'The window shows nothing yet, its program is still starting.' }) }; }
}
module.exports = { worksOnScreen, Teamwork, TEAM_ERRORS, HEAD, MAX_WAIT, MAX_MINUTES, marks, cleanTask, cleanAnswer, taskText };

'use strict';
/* What Claude Code, Codex and OpenCode may do with the windows when the user asks them to (control.js in the main process checks every call first).
   The keyboard stays where the user is: a new window opens beside, and the focus moves only on request and never while the user types. Otherwise the next key would land in a window nobody looked at. */
const TYPING_MS = 3000; let lastKeyAt = 0;
addEventListener('keydown', () => { lastKeyAt = Date.now(); }, true);
const agentName = id => { const f = panes[id]; return f ? topicOf(f) || f.name : ''; };
const refuse = error => ({ error }), done = (value = { done: true }) => ({ ok: true, value });
const AGENT_OPS = {
  list: ({ by }) => done(order.map(id => { const f = panes[id]; return { id, name: agentName(id), project: f.name, folder: f.folder, kind: f.running || f.kind, state: f.alive === false ? 'ended' : f.offer ? 'waits for the user to continue' : f.kind === 'terminal' && f.state === 'ready' ? 'open' : f.state, ...(id === by ? { you: true } : {}), ...(id === active ? { focused: true } : {}), ...(isHidden(id) ? { hidden: true } : {}) }; })),
  async open({ by, folder, kind, beside, place, label, max }) {
    if (!panes[beside]) return refuse('window'); if (order.length >= max) return refuse('tooMany');
    const dir = place ? (place === 'right' || place === 'left' ? 'x' : 'y') : null, id = await openPane(folder, kind, beside, dir, undefined, place === 'left' || place === 'above', 'normal', '', null, { label });
    if (!id) return refuse('noRoom'); toast(tx('agent.opened', { name: agentName(by) })); return done({ window: id, folder, kind });
  },
  focus({ by, window: id }) {
    if (!panes[id]) return refuse('window'); if (id !== active && (Date.now() - lastKeyAt < TYPING_MS || dialogOpen())) return refuse('typing');
    const moved = id !== active; focusPane(id); if (moved) toast(tx('agent.focused', { name: agentName(by) })); return done();
  },
  rename({ by, window: id, label }) { if (!panes[id]) return refuse('window'); setLabel(id, label); toast(tx('agent.renamed', { name: agentName(by) })); return done(); },
  arrange({ by, layout: kind }) { if (!visibleIds().length) return refuse('none'); setLayout(kind); toast(tx('agent.arranged', { name: agentName(by) })); return done(); },
  name: ({ window: id }) => panes[id] ? done({ name: agentName(id) }) : refuse('window'),
  tasked({ by, window: id }) { if (panes[by] && panes[id]) toast(tx('agent.tasked', { name: agentName(by), other: agentName(id) })); return done(); },
  hinted({ by, window: id }) { if (panes[by] && panes[id]) toast(tx('agent.hinted', { name: agentName(by), other: agentName(id) })); return done(); },
  stopped({ by, window: id }) { if (panes[by] && panes[id]) toast(tx('agent.stopped', { name: agentName(by), other: agentName(id) })); return done(); },
  /* The end of what the terminal shows */
  screen({ window: id }) {
    const b = TERM[id]?.term.buffer.active; if (!b) return refuse('window'); const l = []; for (let i = Math.max(0, b.length - 200); i < b.length; i++) { const z = b.getLine(i); if (!z) continue; const s = z.translateToString(true); if (z.isWrapped && l.length) l[l.length - 1] += s; else l.push(s); }
    return done({ text: l.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(-8000) });
  },
  /* What is visible now, and whether the program takes pasted text */
  field({ window: id }) { const t = TERM[id]?.term; if (!t) return refuse('window'); const b = t.buffer.active; let text = ''; for (let i = 0; i < t.rows; i++) text += (b.getLine(b.baseY + i)?.translateToString(true) || '') + '\n'; return done({ text, takes: t.modes.bracketedPasteMode }); },
  /* May these two work together? It waits until the user is not typing, and the focus is on "no": a key on its way allows nothing. No answer in time is not a no. */
  async consent({ by, window: id, task, mode, ms }) {
    const end = Date.now() + ms; while (dialogOpen() || Date.now() - lastKeyAt < 1500) { if (Date.now() > end) return done({ answer: '' }); await new Promise(ok => setTimeout(ok, 200)); }
    if (!panes[by] || !panes[id]) return refuse('window'); const label = x => `${agentName(x)} (${tx('kind.' + (panes[x].running || panes[x].kind))})`; let late = false; const timer = setTimeout(() => { late = true; answerDialog(false); }, Math.max(1000, end - Date.now()));
    const yes = await ask({ title: tx('team.title', { a: label(by), b: label(id) }), text: [tx('team.text', { a: agentName(by), b: agentName(id) }), ...(task ? [tx('team.first', { task: task.length >= 300 ? task + '…' : task })] : []), ...(['auto', 'dontAsk', 'bypassPermissions'].includes(mode) ? [tx('team.free', { b: agentName(id) })] : [])], yes: tx('team.yes'), no: tx('team.no') });
    clearTimeout(timer); focusTerminal(active); return done({ answer: late ? '' : yes ? 'yes' : 'no' });
  }
};
/* One after the other: two windows opened at the same moment would look for the same place */
let agentQueue = Promise.resolve();
const agentRun = async (n, op, args) => { let r; try { r = await AGENT_OPS[op](args); } catch (e) { console.error('Window control: ' + e.message); r = refuse('failed'); } bridge.agentAnswer(n, r); };
bridge.onAgent((n, op, args) => { if (op === 'consent') agentRun(n, op, args); /* waits for the user, the others go on meanwhile */ else agentQueue = agentQueue.then(() => agentRun(n, op, args)); });

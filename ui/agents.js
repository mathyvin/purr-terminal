'use strict';
/* What Claude Code and Codex may do with the windows when the user asks them to (control.js in the main process checks every call first).
   The keyboard stays where the user is: a new window opens beside, and the focus moves only on request and never while the user types. Otherwise the next key would land in a window nobody looked at. */
const TYPING_MS = 3000; let lastKeyAt = 0;
addEventListener('keydown', () => { lastKeyAt = Date.now(); }, true);
const agentName = id => { const f = panes[id]; return f ? topicOf(f) || f.name : ''; };
const refuse = error => ({ error }), done = (value = { done: true }) => ({ ok: true, value });
const AGENT_OPS = {
  list: ({ by }) => done(order.map(id => { const f = panes[id]; return { id, name: agentName(id), project: f.name, folder: f.folder, kind: f.kind, state: f.alive === false ? 'ended' : f.offer ? 'waits for the user to continue' : f.kind === 'terminal' && f.state === 'ready' ? 'open' : f.state, ...(id === by ? { you: true } : {}), ...(id === active ? { focused: true } : {}), ...(isHidden(id) ? { hidden: true } : {}) }; })),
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
  arrange({ by, layout: kind }) { if (!visibleIds().length) return refuse('none'); setLayout(kind); toast(tx('agent.arranged', { name: agentName(by) })); return done(); }
};
/* One after the other: two windows opened at the same moment would look for the same place */
let agentQueue = Promise.resolve();
bridge.onAgent((n, op, args) => { agentQueue = agentQueue.then(async () => { let r; try { r = await AGENT_OPS[op](args); } catch (e) { console.error('Window control: ' + e.message); r = refuse('failed'); } bridge.agentAnswer(n, r); }); });

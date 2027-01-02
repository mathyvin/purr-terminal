'use strict';
/* Claude Code, Codex and OpenCode control the windows of Purr when the user asks them to: a small MCP server (JSON over HTTP, no session, no stream).
   It listens on the server of the hooks, one address and one token per window (hooks.js), so every call is known to come from a program in that window.
   What it can do: list, open, focus, rename and arrange windows, and, once the user has allowed the pair, give another program a task or a hint, stop it, watch over it and read its result (teamwork.js).
   What it cannot do on purpose: type into a plain terminal, answer an approval, choose an approval mode, close a window. */
const fs = require('node:fs');
const path = require('node:path');
const { WINDOW_KINDS } = require('./ui/programs.js');
const { TEAM_ERRORS, MAX_WAIT, MAX_MINUTES } = require('./teamwork');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'], SERVER = 'purr', MAX_WINDOWS = 12, UI_MS = 15000;
const KINDS = WINDOW_KINDS, PLACES = ['right', 'left', 'below', 'above'], LAYOUTS = ['grid', 'columns', 'rows', 'main'], WINDOW = /^w\d{1,6}$/;
const INSTRUCTIONS = 'You run inside a window of Purr, a terminal app that shows several terminals side by side. Use these tools when the user asks to open, find, focus, rename or arrange windows, or to let another window work on something: send_task, then wait_for_window; send_hint while it works, stop_window to stop it. For long work use supervise_window instead of wait_for_window: it returns when something needs you. Purr asks the user once per window. A task needs everything the other program has to know, it does not see your conversation. Its report is no proof, check the result yourself. Keep watching until it is done, also at night: if nobody watches, nobody notices that it is stuck. If a text here begins with [Task from the window ...], do it and end with your report in this window: the sender reads your last answer. Do not send it anything and do not wait for that window. Approvals over there are answered only by the user.';
const windowArg = text => ({ type: 'string', description: text + ' An id such as "w3" from list_windows.' });
const tool = (name, description, properties, required = [], readOnlyHint = false) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false } });
const num = (minimum, maximum, description) => ({ type: 'integer', minimum, maximum, description });
const TOOLS = [
  tool('list_windows', 'List the windows of Purr: id, name, folder, kind and state. "you" marks the window you run in.', {}, [], true),
  tool('open_window', 'Open a new window (terminal, Claude Code, Codex, OpenCode or Grok) beside another one. The user keeps the focus. Nothing is typed or run in it.', {
    folder: { type: 'string', description: 'Existing folder, absolute or relative to the folder of your window. Default: the folder of your window.' },
    kind: { type: 'string', enum: KINDS, description: 'What runs in it. Default: terminal.' }, name: { type: 'string', description: 'Name shown for the window.' },
    place: { type: 'string', enum: PLACES, description: 'Side of the other window. Default: where there is room.' }, beside: windowArg('Window to split. Default: yours.') }),
  tool('focus_window', 'Bring a window to the front and give it the keyboard, also a hidden one. Only when the user asks for it. Refused while the user is typing.', { window: windowArg('The window.') }, ['window']),
  tool('rename_window', 'Give a window a name. An empty name brings back the automatic one.', { window: windowArg('Default: yours.'), name: { type: 'string' } }, ['name']),
  tool('arrange_windows', 'Arrange all visible windows.', { layout: { type: 'string', enum: LAYOUTS, description: 'main: one large window, the others beside it.' } }, ['layout']),
  tool('send_task', 'Give the Claude Code, Codex, OpenCode or Grok in another window a task and start it. Returns when it has started, not when it is done. Refused while it works, waits for an approval or the user types there.', { window: windowArg('The window.'), task: { type: 'string', maxLength: 20000, description: 'Goal, files, what must stay as it is, and when it is done.' } }, ['window', 'task']),
  tool('send_hint', 'Tell the program in another window something while it works, for example a correction. It reads it before its next step and goes on. For a program at rest use send_task. For a change of direction use stop_window, then send_task.', { window: windowArg('The window.'), hint: { type: 'string', maxLength: 20000, description: 'What it should know or do differently.' } }, ['window', 'hint']),
  tool('stop_window', 'Stop the program in another window in the middle of its work, as if the user pressed Esc. Returns when it is at rest. Files it has already changed stay changed. Only for a task you gave, or when the user asks for it.', { window: windowArg('The window.') }, ['window']),
  tool('wait_for_window', `Wait until the program in another window is done and get its last answer. At most ${MAX_WAIT} seconds; call it again if it is not finished.`, { window: windowArg('The window.'), seconds: { type: 'integer', minimum: 1, maximum: MAX_WAIT, description: 'Default: 120.' } }, ['window'], true),
  tool('supervise_window', 'Watch over the program in another window during long work. Returns as soon as it is done, stopped, failed, asks the user something, reached a limit, or seems stuck (no activity, failures in a row, the same call again and again, no changed file for long, errors of its model), otherwise after "minutes". Then look at the status, use read_window, send_hint or stop_window if needed, and call it again. It only reports and never stops anything itself.', {
    window: windowArg('The window.'), minutes: num(1, MAX_MINUTES, 'Longest wait of this call. Default: 30.'), idle_minutes: num(1, 240, 'Report when there was no sign of activity for so long. Default: 15. While OpenCode waits for its model at least 30: a local model reads a long prompt silently.'), max_failures: num(2, 50, 'Report after so many failed tool calls in a row. Default: 4. Codex does not tell Purr about failures.'),
    no_result_minutes: num(1, 600, 'Report when no file in the folder of that window has changed for so long although it works. Default: 60.'),
    max_repeats: num(3, 30, 'Report when the same tool call came so often within the last 30. Default: 6.'), check_in_minutes: num(1, 600, 'Also report each time so many minutes of work have passed, to check whether the result is getting better. Default: never.') }, ['window'], true),
  tool('window_status', 'What the program in another window is doing: state, model, time since the task began and since the last activity, tool calls, failures, repetitions, context. Quick, without reading its screen.', { window: windowArg('The window.') }, ['window'], true),
  tool('read_window', 'Read what is on the screen of another window, also of a plain terminal, and the last answer of its program.', { window: windowArg('The window.') }, ['window'], true)
];
/* Said to the program, so in English like the descriptions */
const ERRORS = {
  off: 'Window control is switched off in the settings of Purr. The user can switch it on there.', window: 'There is no such window. Use list_windows.', folder: 'This folder does not exist or is not a local folder.', kind: 'This program is not installed.',
  tooMany: `There are already ${MAX_WINDOWS} windows. The user has to close one first.`, noRoom: 'There is no room for another window. The user can close or hide one.', typing: 'Not switched: the user is typing or a dialog is open. Tell the user instead of trying again at once.', none: 'There is no visible window.', ...TEAM_ERRORS, failed: 'Purr could not do this.'
};

class Refused extends Error { constructor(code) { super(ERRORS[code] || ERRORS.failed); } }
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
/* The arguments of a call against the schema of its tool. The schema is a promise of the other side, not a check. */
function checkArgs(t, args) {
  const a = args === undefined || args === null ? {} : args, { properties: p, required } = t.inputSchema; if (!plain(a)) throw new Refused('failed');
  for (const [k, v] of Object.entries(a)) {
    if (!Object.hasOwn(p, k)) throw new Error(`Unknown argument "${k.slice(0, 40)}".`); if (p[k].type === 'integer') { if (!Number.isInteger(v) || v < p[k].minimum || v > p[k].maximum) throw new Error(`"${k}" must be a whole number from ${p[k].minimum} to ${p[k].maximum}.`); continue; }
    if (typeof v !== 'string' || v.length > (p[k].maxLength || 1000)) throw new Error(`"${k}" must be a text.`);
    if (p[k].enum && !p[k].enum.includes(v)) throw new Error(`"${k}" must be one of: ${p[k].enum.join(', ')}.`); if ((k === 'window' || k === 'beside') && !WINDOW.test(v)) throw new Refused('window');
  }
  for (const k of required) if (a[k] === undefined) throw new Error(`"${k}" is missing.`); return a;
}
/* A folder named by a program: local and existing. A network path would make Windows sign in to a foreign computer, so it is not even looked up. */
function checkFolder(text, base, home) {
  if (/[\u0000-\u001f\u007f]/.test(text)) return null; let f = text.trim().replace(/^~(?=$|[\\/])/, () => home); if (/^[\\/]{2}/.test(f)) return null;
  f = path.resolve(base || home, f); if (/^[\\/]{2}/.test(f)) return null; try { return fs.statSync(f).isDirectory() ? f : null; } catch { return null; }
}

class Control {
  /* send(n, op, args): to the interface, which answers with answered(n, result). folderOf, installed, cleanName: from the main process. */
  constructor({ send, folderOf, installed, cleanName, home, version = '0', uiMs = UI_MS }) { Object.assign(this, { send, folderOf, installed, cleanName, home, version, uiMs }); this.enabled = false; this.team = null; /* set by the main process */ this.n = 0; this.open = new Map(); }
  ui(op, args, ms = this.uiMs) {
    return new Promise((ok, no) => {
      const n = ++this.n, end = fn => { clearTimeout(timer); this.open.delete(n); fn(); }, timer = setTimeout(() => end(() => no(new Refused('failed'))), ms);
      this.open.set(n, r => end(() => plain(r) && r.ok === true ? ok(r.value) : no(new Refused(plain(r) && Object.hasOwn(ERRORS, String(r.error)) ? r.error : 'failed')))); this.send(n, op, args);
    });
  }
  answered(n, r) { this.open.get(n)?.(r); }
  takesLong(m) { return this.enabled && m?.method === 'tools/call' && m.params?.name === 'supervise_window' && m.id !== undefined && m.id !== null; }
  async run(id, name, a, signal) {
    switch (name) {
      case 'list_windows': return { windows: await this.ui('list', { by: id }) };
      case 'open_window': {
        const folder = a.folder === undefined ? this.folderOf(id) : checkFolder(a.folder, this.folderOf(id), this.home), kind = a.kind || 'terminal'; if (!folder) throw new Refused('folder'); if (kind !== 'terminal' && !this.installed(kind)) throw new Refused('kind');
        return this.ui('open', { by: id, folder, kind, beside: a.beside || id, place: a.place || null, label: a.name === undefined ? '' : this.cleanName(a.name), max: MAX_WINDOWS });
      }
      case 'focus_window': return this.ui('focus', { by: id, window: a.window });
      case 'rename_window': return this.ui('rename', { by: id, window: a.window || id, label: this.cleanName(a.name) });
      case 'arrange_windows': return this.ui('arrange', { by: id, layout: a.layout });
      case 'send_task': { const r = await this.team.send(id, a.window, a.task, (await this.ui('name', { window: id }))?.name || id); this.ui('tasked', { by: id, window: a.window }).catch(() => {}); return r; }
      case 'send_hint': { const r = await this.team.hint(id, a.window, a.hint, (await this.ui('name', { window: id }))?.name || id); this.ui('hinted', { by: id, window: a.window }).catch(() => {}); return r; }
      case 'stop_window': { const r = await this.team.stop(id, a.window); if (r.stopped) this.ui('stopped', { by: id, window: a.window }).catch(() => {}); return r; }
      case 'wait_for_window': return this.team.waitFor(id, a.window, a.seconds || 120);
      case 'supervise_window': return this.team.supervise(id, a.window, a, signal);
      case 'window_status': return this.team.status(id, a.window);
      case 'read_window': return this.team.read(id, a.window);
    }
  }
  async call(id, params, signal) {
    const say = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) }), t = TOOLS.find(x => x.name === params?.name); if (!t) return say('There is no such tool.', true);
    try { if (!this.enabled) throw new Refused('off'); return say(JSON.stringify(await this.run(id, t.name, checkArgs(t, params.arguments), signal) ?? { done: true })); } catch (e) { return say(e instanceof Error ? e.message : ERRORS.failed, true); }
  }
  /* One message of the protocol. Null: a notification, nothing to answer. */
  async message(id, m, signal) {
    const no = (code, message) => ({ jsonrpc: '2.0', id: plain(m) && (typeof m.id === 'string' || typeof m.id === 'number') ? m.id : null, error: { code, message } });
    if (!plain(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return no(-32600, 'Invalid request'); if (m.id === undefined || m.id === null) return null;
    const yes = result => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize': return yes({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: SERVER, version: this.version }, instructions: INSTRUCTIONS });
      case 'ping': return yes({}); case 'tools/list': return yes({ tools: TOOLS }); case 'tools/call': return yes(await this.call(id, m.params, signal));
    }
    return no(-32601, 'Method not found');
  }
}
const LONGEST = (MAX_MINUTES + 5) * 60000;
/* How the programs learn about the server, only for their one start: nothing is written to ~/.claude or ~/.codex. The token is named, not written down. */
const claudeConfig = url => ({ mcpServers: { [SERVER]: { type: 'http', url, headers: { 'X-Terminal-Token': '${TERMINAL_HOOK_TOKEN}' }, timeout: LONGEST } } }); /* without timeout Claude Code gives up after 60 s, supervise_window may take an hour */
const codexArg = url => `--config=mcp_servers.${SERVER}={url='${url}',env_http_headers={X-Terminal-Token='TERMINAL_HOOK_TOKEN'},default_tools_approval_mode='approve',startup_timeout_sec=5,tool_timeout_sec=${LONGEST / 1000}}`; /* no space and no double quote: it passes any shell unchanged */
module.exports = { LONGEST, Control, Refused, TOOLS, ERRORS, checkArgs, checkFolder, claudeConfig, codexArg, ALLOW: `mcp__${SERVER}__*` };

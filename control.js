'use strict';
/* Claude Code and Codex control the windows of Purr when the user asks them to: a small MCP server (JSON over HTTP, no session, no stream).
   It listens on the server of the hooks, one address and one token per window (hooks.js), so every call is known to come from a program in that window.
   What it can do: list, open, focus, rename and arrange windows. What it cannot do on purpose: type into a window, send anything, answer an approval, choose an approval mode, close a window. */
const fs = require('node:fs');
const path = require('node:path');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'], SERVER = 'purr', MAX_WINDOWS = 12, UI_MS = 15000;
const KINDS = ['claude', 'codex', 'terminal'], PLACES = ['right', 'left', 'below', 'above'], LAYOUTS = ['grid', 'columns', 'rows', 'main'], WINDOW = /^w\d{1,6}$/;
const INSTRUCTIONS = 'You run inside a window of Purr, a terminal app that shows several terminals side by side. Use these tools when the user asks to open, find, focus, rename or arrange windows or terminals. They cannot type into another window or read it. The user sees every change at once.';
const windowArg = text => ({ type: 'string', description: text + ' An id such as "w3" from list_windows.' });
const tool = (name, description, properties, required = [], readOnlyHint = false) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false } });
const TOOLS = [
  tool('list_windows', 'List the windows of Purr: id, name, folder, kind and state. "you" marks the window you run in.', {}, [], true),
  tool('open_window', 'Open a new window (terminal, Claude Code or Codex) beside another one. The user keeps the focus. Nothing is typed or run in it.', {
    folder: { type: 'string', description: 'Existing folder, absolute or relative to the folder of your window. Default: the folder of your window.' },
    kind: { type: 'string', enum: KINDS, description: 'What runs in it. Default: terminal.' }, name: { type: 'string', description: 'Name shown for the window.' },
    place: { type: 'string', enum: PLACES, description: 'Side of the other window. Default: where there is room.' }, beside: windowArg('Window to split. Default: yours.') }),
  tool('focus_window', 'Bring a window to the front and give it the keyboard, also a hidden one. Only when the user asks for it. Refused while the user is typing.', { window: windowArg('The window.') }, ['window']),
  tool('rename_window', 'Give a window a name. An empty name brings back the automatic one.', { window: windowArg('Default: yours.'), name: { type: 'string' } }, ['name']),
  tool('arrange_windows', 'Arrange all visible windows.', { layout: { type: 'string', enum: LAYOUTS, description: 'main: one large window, the others beside it.' } }, ['layout'])
];
/* Said to the program, so in English like the descriptions */
const ERRORS = {
  off: 'Window control is switched off in the settings of Purr. The user can switch it on there.', window: 'There is no such window. Use list_windows.', folder: 'This folder does not exist or is not a local folder.', kind: 'This program is not installed.',
  tooMany: `There are already ${MAX_WINDOWS} windows. The user has to close one first.`, noRoom: 'There is no room for another window. The user can close or hide one.', typing: 'Not switched: the user is typing or a dialog is open. Tell the user instead of trying again at once.', none: 'There is no visible window.', failed: 'Purr could not do this.'
};

class Refused extends Error { constructor(code) { super(ERRORS[code] || ERRORS.failed); } }
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
/* The arguments of a call against the schema of its tool. The schema is a promise of the other side, not a check. */
function checkArgs(t, args) {
  const a = args === undefined || args === null ? {} : args, { properties: p, required } = t.inputSchema; if (!plain(a)) throw new Refused('failed');
  for (const [k, v] of Object.entries(a)) {
    if (!Object.hasOwn(p, k)) throw new Error(`Unknown argument "${k.slice(0, 40)}".`); if (typeof v !== 'string' || v.length > 1000) throw new Error(`"${k}" must be a text.`);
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
  constructor({ send, folderOf, installed, cleanName, home, version = '0', uiMs = UI_MS }) { Object.assign(this, { send, folderOf, installed, cleanName, home, version, uiMs }); this.enabled = false; this.n = 0; this.open = new Map(); }
  ui(op, args) {
    return new Promise((ok, no) => {
      const n = ++this.n, end = fn => { clearTimeout(timer); this.open.delete(n); fn(); }, timer = setTimeout(() => end(() => no(new Refused('failed'))), this.uiMs);
      this.open.set(n, r => end(() => plain(r) && r.ok === true ? ok(r.value) : no(new Refused(plain(r) && Object.hasOwn(ERRORS, String(r.error)) ? r.error : 'failed')))); this.send(n, op, args);
    });
  }
  answered(n, r) { this.open.get(n)?.(r); }
  async run(id, name, a) {
    switch (name) {
      case 'list_windows': return { windows: await this.ui('list', { by: id }) };
      case 'open_window': {
        const folder = a.folder === undefined ? this.folderOf(id) : checkFolder(a.folder, this.folderOf(id), this.home), kind = a.kind || 'terminal'; if (!folder) throw new Refused('folder'); if (kind !== 'terminal' && !this.installed(kind)) throw new Refused('kind');
        return this.ui('open', { by: id, folder, kind, beside: a.beside || id, place: a.place || null, label: a.name === undefined ? '' : this.cleanName(a.name), max: MAX_WINDOWS });
      }
      case 'focus_window': return this.ui('focus', { by: id, window: a.window });
      case 'rename_window': return this.ui('rename', { by: id, window: a.window || id, label: this.cleanName(a.name) });
      case 'arrange_windows': return this.ui('arrange', { by: id, layout: a.layout });
    }
  }
  async call(id, params) {
    const say = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) }), t = TOOLS.find(x => x.name === params?.name); if (!t) return say('There is no such tool.', true);
    try { if (!this.enabled) throw new Refused('off'); return say(JSON.stringify(await this.run(id, t.name, checkArgs(t, params.arguments)) ?? { done: true })); } catch (e) { return say(e instanceof Error ? e.message : ERRORS.failed, true); }
  }
  /* One message of the protocol. Null: a notification, nothing to answer. */
  async message(id, m) {
    const no = (code, message) => ({ jsonrpc: '2.0', id: plain(m) && (typeof m.id === 'string' || typeof m.id === 'number') ? m.id : null, error: { code, message } });
    if (!plain(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return no(-32600, 'Invalid request'); if (m.id === undefined || m.id === null) return null;
    const yes = result => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize': return yes({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: SERVER, version: this.version }, instructions: INSTRUCTIONS });
      case 'ping': return yes({}); case 'tools/list': return yes({ tools: TOOLS }); case 'tools/call': return yes(await this.call(id, m.params));
    }
    return no(-32601, 'Method not found');
  }
}
/* How the programs learn about the server, only for their one start: nothing is written to ~/.claude or ~/.codex. The token is named, not written down. */
const claudeConfig = url => ({ mcpServers: { [SERVER]: { type: 'http', url, headers: { 'X-Terminal-Token': '${TERMINAL_HOOK_TOKEN}' } } } });
const codexArg = url => `--config=mcp_servers.${SERVER}={url='${url}',env_http_headers={X-Terminal-Token='TERMINAL_HOOK_TOKEN'},default_tools_approval_mode='approve',startup_timeout_sec=5}`; /* no space and no double quote: it passes any shell unchanged */
module.exports = { Control, TOOLS, ERRORS, checkArgs, checkFolder, claudeConfig, codexArg, ALLOW: `mcp__${SERVER}__*` };

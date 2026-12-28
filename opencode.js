'use strict';
/* OpenCode (version 2) in the windows of Purr. Nothing is written to its settings: everything comes through OPENCODE_CONFIG_CONTENT, which OpenCode lays over the user's own files for this one start.
   Lists such as plugins and permissions are added to the user's, never put in their place, so what the user has forbidden stays forbidden. Checked with OpenCode 2.6.7. */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const plain = o => !!o && typeof o === 'object' && !Array.isArray(o), list = v => Array.isArray(v) ? v : [];
/* Subcommands: they stay exactly as typed and get nothing of ours. Some of them start or use the shared background server, which must not end up belonging to one window. */
const OPENCODE_COMMANDS = ['upgrade', 'update', 'uninstall', 'acp', 'api', 'debug', 'auth', 'mcp', 'plugin', 'models', 'stats', 'mini', 'run', 'session', 'service', 'reload', 'machine', 'pair', 'serve'];

/* The plugin as a folder of its own (OpenCode reads no archive and wants a folder) */
function writePlugin(dir) {
  const target = path.join(dir, 'opencode', 'purr'); fs.mkdirSync(target, { recursive: true });
  const put = (name, body) => { const f = path.join(target, name); try { if (fs.readFileSync(f, 'utf8') === body) return; } catch {} fs.writeFileSync(f, body); };
  put('index.mjs', fs.readFileSync(path.join(__dirname, 'opencode-plugin.js'), 'utf8'));
  put('package.json', JSON.stringify({ name: 'purr', version: '1.0.0', private: true, type: 'module', main: './index.mjs', exports: { '.': './index.mjs' } }));
  return target;
}
/* The settings for one window. control: address of the window control, or empty. own: what the user has in the variable already; if that cannot be read, it stays and Purr adds nothing (null). */
function openCodeConfig({ plugin, control, own }) {
  let o = {}; if (own) { try { o = JSON.parse(own); } catch { return null; } if (!plain(o)) return null; }
  const url = pathToFileURL(plugin).href, plugins = list(o.plugins).filter(p => !(typeof p === 'string' && /\/opencode\/purr\/?$/.test(p))); /* one of an outer Purr */
  const r = { ...o, plugins: [...plugins, url] }; if (!control) return JSON.stringify(r);
  r.mcp = { ...(plain(o.mcp) ? o.mcp : {}), servers: { ...(plain(o.mcp?.servers) ? o.mcp.servers : {}), purr: { type: 'remote', url: control, oauth: false, codemode: false, headers: { 'X-Terminal-Token': '{env:TERMINAL_HOOK_TOKEN}' }, timeout: { startup: 10000, execution: 3900000 /* control.js, LONGEST */ } } } };
  r.permissions = [...list(o.permissions), { action: 'purr_*', resource: '*', effect: 'allow' }]; /* only the tools of Purr itself */
  return JSON.stringify(r);
}
/* Version 1 knows neither these settings nor this kind of plugin and would refuse to start with them. So the program is asked once. */
function openCodeWorks(file, ms = 5000) {
  if (!file) return Promise.resolve(false);
  return new Promise(ok => {
    const cmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(file), done = (e, out) => ok(!e && +(/v?(\d+)\.\d+\.\d+/.exec(String(out))?.[1] || 0) >= 2);
    try { if (cmd) execFile(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}" --version"`], { windowsHide: true, timeout: ms, windowsVerbatimArguments: true }, done); else execFile(file, ['--version'], { windowsHide: true, timeout: ms }, done); } catch { ok(false); }
  });
}
/* A start script of the user (a local model, own settings): chosen in the file dialog of the system, never typed by a program */
const SCRIPT = process.platform === 'win32' ? /\.(bat|cmd|ps1)$/i : /\.(sh|command)$/i;
const checkScript = f => { try { return typeof f === 'string' && f.length < 1000 && path.isAbsolute(f) && !/^[\\/]{2}/.test(f) && SCRIPT.test(f) && !/[\u0000-\u001f"%]/.test(f) && fs.statSync(f).isFile() ? f : ''; } catch { return ''; } };
module.exports = { OPENCODE_COMMANDS, writePlugin, openCodeConfig, openCodeWorks, checkScript };

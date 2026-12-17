'use strict';
/* Which links from the terminal may be opened. Pure computation, so it can be tested on its own. */
const fs = require('node:fs');
const { fileURLToPath } = require('node:url');

/* Returns { kind: 'external', target } for http and https, { kind: 'reveal', target } for local files, otherwise null.
   Nothing is executed: files are only shown in Explorer. */
function checkLink(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 2000) return null;
  let u; try { u = new URL(text); } catch { return null; }
  if (u.protocol === 'http:' || u.protocol === 'https:') return u.username || u.password || !u.hostname ? null : { kind: 'external', target: u.href };
  if (u.protocol === 'file:') {
    if (u.hostname && u.hostname !== 'localhost') return null; /* foreign host, so a network path */
    let file; try { file = fileURLToPath(new URL(u.href.replace(/^file:\/\/localhost/i, 'file://'))); } catch { return null; }
    if (/^[\\/]{2}/.test(file) || /^[\\/]{2}/.test(u.pathname)) return null; /* UNC */
    try { if (!fs.existsSync(file)) return null; } catch { return null; }
    return { kind: 'reveal', target: file };
  }
  return null;
}
module.exports = { checkLink };

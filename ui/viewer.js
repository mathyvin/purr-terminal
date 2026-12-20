'use strict';
/* Viewer for Markdown files and pictures. A name like "docs/plan.md" or "shot.png" in a terminal becomes a link once the main process has found the file (viewer.js there).
   A click opens it here, on top of the terminals. Everything from the file is put in as text: Markdown is turned into elements by this file, never taken as HTML. */

/* ---------- Names in a terminal line ---------- */
const VIEW_NAME = /(?<![\w.\/\\:~@%-])(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/]|[\\/])?(?:[\w.@+\-\u00c0-\u024f]+[\\/])*[\w.@+\-\u00c0-\u024f]*\w\.(?:md|markdown|png|jpe?g|gif|webp|svg|bmp|ico|avif)(?::\d+){0,2}(?!\.?[\w\/\\-])/gi;
/* The text of a line and for every character the column it stands in (wide characters take two) */
function lineCells(line, cols) {
  let s = '', at = []; for (let x = 0; x < cols; x++) { const c = line.getCell(x); if (!c) break; const ch = c.getChars(); if (!ch && c.getWidth() === 0) continue; const t = ch || ' '; for (let k = 0; k < t.length; k++) at.push(x); s += t; }
  return { s, at };
}
const viewCache = new Map(); /* folder and name -> found path or null, for a few seconds: the main process is not asked on every move of the mouse */
function fileLinkProvider(id) {
  return {
    provideLinks(y, done) {
      const t = TERM[id], f = panes[id], line = t?.term.buffer.active.getLine(y - 1); if (!line || !f) return done(undefined);
      const { s, at } = lineCells(line, t.term.cols), found = [...s.matchAll(VIEW_NAME)].slice(0, 20); if (!found.length) return done(undefined);
      const key = n => f.folder + '|' + n, now = Date.now(), ask = [...new Set(found.map(m => m[0]).filter(n => !(viewCache.get(key(n))?.until > now)))];
      const finish = () => { const links = found.map(m => ({ m, file: viewCache.get(key(m[0]))?.file })).filter(x => x.file).map(({ m, file }) => ({
        range: { start: { x: at[m.index] + 1, y }, end: { x: at[m.index + m[0].length - 1] + 1, y } }, text: m[0], decorations: { underline: true, pointerCursor: true },
        activate: () => { if (!TERM[id]?.focusOnly) openViewer({ path: file }); }, hover: (e) => fileLinkTip(e, file), leave: () => hideTip() }));
        done(links.length ? links : undefined); };
      if (!ask.length) return finish();
      bridge.viewFind(id, ask).then(r => { ask.forEach((n, i) => viewCache.set(key(n), { file: Array.isArray(r) && typeof r[i] === 'string' ? r[i] : null, until: Date.now() + 8000 })); finish(); }, () => done(undefined));
    }
  };
}
/* The path of a file link, for the hint: file:///C:/a/b.md or vscode://file/C:/a/b.md:3 -> C:/a/b.md:3 */
const linkPathText = t => { let p = String(t).replace(/^[a-z-]+:\/\/(?:file\/|localhost\/|\/)?/i, ''); try { p = decodeURIComponent(p); } catch {} return p.replace(/^\/(?=[a-z]:)/i, ''); };
function fileLinkTip(e, file) {
  const t = $('#tip'); t.classList.remove('long'); t.innerHTML = `<div><span>${esc(file.length > 60 ? '…' + file.slice(-58) : file)}</span><kbd>${esc(tx('view.click'))}</kbd></div>`; t.showPopover();
  const q = t.getBoundingClientRect(); t.style.left = clamp(e.clientX + 8, 6, innerWidth - q.width - 6) + 'px'; t.style.top = (e.clientY + 22 + q.height > innerHeight ? e.clientY - q.height - 10 : e.clientY + 22) + 'px';
}

/* ---------- Markdown to elements ---------- */
const safeDecode = u => { try { return decodeURI(u); } catch { return u; } };
const safeHref = u => { u = String(u).trim(); return /^(javascript|data|vbscript):/i.test(u) ? '' : u; };
/* Inline: code spans first, then everything is escaped, then emphasis, links and pictures are built on the escaped text */
function mdInline(src) {
  const keep = []; const hold = h => `\u0000${keep.push(h) - 1}\u0000`;
  let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, c) => hold(`<code>${esc(c.trim() || c)}</code>`));
  s = mdFromHtml(s.replace(/<(https?:\/\/[^\s<>]+)>/g, (_, u) => hold(`<a data-href="${esc(u)}">${esc(u)}</a>`)));
  s = esc(s).replace(/\\([\\`*_{}\[\]()#+\-.!|~])/g, (_, c) => hold(c));
  s = s.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\s*\)/g, (_, a, u) => { const [alt, w] = a.split('|'); return hold(`<span class="md-pic" data-src="${u}" data-alt="${alt}"${/^\d+$/.test(w || '') ? ` style="--w:${w}px"` : ''}>${alt ? `<span>${alt}</span>` : ''}</span>`); });
  s = s.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\s*\)/g, (_, t, u) => { const h = safeHref(u); return h ? hold(`<a data-href="${h}">`) + t + hold('</a>') : t; });
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>&]+[^\s<>&.,;:!?)])/g, (_, a, u) => `${a}${hold(`<a data-href="${u}">${u}</a>`)}`);
  s = s.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '<strong>$2</strong>').replace(/(^|[^\w*])([*_])(?=\S)([\s\S]*?\S)\2(?![\w*])/g, '$1<em>$3</em>').replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
  s = s.replace(/ {2,}\n|\\\n/g, '<br>').replace(/\n/g, ' ');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}
/* Raw HTML in a Markdown file is not taken over: pictures and links are turned into Markdown, other tags are dropped, their text stays */
function mdFromHtml(s) {
  return s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<img\b[^>]*>/gi, t => { const src = /\bsrc=["']([^"']+)["']/i.exec(t)?.[1], alt = /\balt=["']([^"']*)["']/i.exec(t)?.[1] || '', w = /\bwidth=["']?(\d{1,4})["'\s>]/i.exec(t)?.[1]; return src ? `![${alt.replace(/[\[\]|]/g, '')}${w ? '|' + w : ''}](${src.replace(/[()\s]/g, '')})` : ''; })
    .replace(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => `[${t}](${u.replace(/[()\s]/g, '')})`).replace(/<br\s*\/?>/gi, '  \n')
    .replace(/<\/?(?:p|div|span|a|b|i|u|s|em|strong|small|big|sub|sup|center|font|picture|source|details|summary|kbd|h[1-6]|table|thead|tbody|tr|td|th|ul|ol|li|hr|br|img|video)(?:\s[^<>]*)?\/?>/gi, '');
}
const isTableRule = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const tableCells = l => { const t = l.trim().replace(/^\|/, '').replace(/\|$/, ''); const out = []; let cur = '', code = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (c === '`') code = !code; if (c === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; } if (c === '|' && !code) { out.push(cur.trim()); cur = ''; } else cur += c; } out.push(cur.trim()); return out; };
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
function mdBlocks(lines) {
  let out = '', para = [];
  const flush = () => { if (para.length) { const t = para.join('\n').trim(); if (t) out += `<p>${mdInline(t)}</p>`; para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; let m;
    if (m = /^(\s{0,3})(`{3,}|~{3,})\s*([\w+-]*)/.exec(l)) { flush(); const fence = m[2], body = []; for (i++; i < lines.length && !lines[i].trimStart().startsWith(fence); i++) body.push(lines[i].slice(Math.min(m[1].length, lines[i].length - lines[i].trimStart().length))); out += `<pre class="md-code"><code>${esc(body.join('\n'))}</code></pre>`; continue; }
    if (!l.trim()) { flush(); continue; }
    if (m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l)) { flush(); const n = m[1].length; const h = 'h' + Math.min(n + 1, 6); out += `<${h} class="${['md-h1', 'md-h2', 'md-h3'][Math.min(n, 3) - 1]}">${mdInline(m[2])}</${h}>`; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out += '<hr>'; continue; }
    if (l.includes('|') && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      flush(); const head = tableCells(l), align = tableCells(lines[i + 1]).map(c => c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : ''), rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(tableCells(lines[i])); i--;
      const cell = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${mdInline(c)}</${tag}>`;
      out += `<div class="md-table"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => cell('td', r[k] || '', k)).join('')}</tr>`).join('')}</tbody></table></div>`; continue;
    }
    if (/^\s{0,3}>/.test(l)) { flush(); const q = []; for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i--; out += `<blockquote>${mdBlocks(q)}</blockquote>`; continue; }
    if (m = LIST_ITEM.exec(l)) { flush(); const r = mdList(lines, i); out += r.html; i = r.next - 1; continue; }
    para.push(l);
  }
  flush(); return out;
}
/* A list and its nested lists: lines indented deeper than an item belong to it */
function mdList(lines, start) {
  const first = LIST_ITEM.exec(lines[start]), indent = first[1].length, ordered = /\d/.test(first[2]), items = []; let i = start;
  while (i < lines.length) {
    const m = LIST_ITEM.exec(lines[i]); if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break;
    const body = [m[3]]; i++;
    for (; i < lines.length; i++) { const l = lines[i]; if (!l.trim()) { const n = lines.slice(i + 1).find(x => x.trim()); if (n !== undefined && (n.length - n.trimStart().length) > indent) { body.push(''); continue; } break; } const d = l.length - l.trimStart().length; if (d <= indent && (LIST_ITEM.test(l) || !body.length)) break; if (d <= indent && /^\s*(#|>|```|~~~|\|)/.test(l)) break; body.push(l.slice(Math.min(d, indent + 2))); }
    items.push(body);
  }
  const html = items.map(b => { let check = ''; const t = /^\[([ xX])\]\s+/.exec(b[0]); if (t) { check = `<span class="md-check${t[1] === ' ' ? '' : ' on'}" role="img" aria-label="${esc(tx(t[1] === ' ' ? 'view.open' : 'view.done'))}">${t[1] === ' ' ? '' : ic('check', 'sm')}</span>`; b[0] = b[0].slice(t[0].length); }
    const inner = mdBlocks(b), simple = /^<p>([\s\S]*)<\/p>$/.exec(inner); return `<li${check ? ' class="task"' : ''}>${check}${simple && !simple[1].includes('<p>') ? simple[1] : inner}</li>`; }).join('');
  const n = ordered ? parseInt(first[2], 10) : 1; return { html: ordered ? `<ol${n !== 1 ? ` start="${n}"` : ''}>${html}</ol>` : `<ul>${html}</ul>`, next: i };
}
function markdownHtml(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'); let front = '';
  if (lines[0] === '---') { const end = lines.indexOf('---', 1); if (end > 0) { front = `<pre class="md-code md-front"><code>${esc(lines.slice(1, end).join('\n'))}</code></pre>`; lines.splice(0, end + 1); } } /* the head of a skill or a document: shown as it is */
  return front + mdBlocks(lines);
}

/* ---------- The viewer ---------- */
let viewing = null, viewHistory = [], viewRaw = false, viewTimer = 0, viewSeq = 0;
async function openViewer(where, { back = false, keep = false } = {}) {
  const n = ++viewSeq, r = await bridge.viewOpen(where).catch(() => null); if (n !== viewSeq) return;
  if (!r) return toast(tx('view.gone'));
  const d = $('#viewer'); if (!d.open && $('dialog[open]')) return; /* another dialog is open: nothing jumps over it */
  if (!back && viewing && d.open && viewing.path !== r.path) viewHistory.push(viewing.path); if (!d.open) viewHistory = [];
  const scroll = keep ? d.querySelector('.inner')?.scrollTop || 0 : 0; if (!keep) viewRaw = false; viewing = r; const pictures = renderViewer();
  if (!d.open) { $$('.menu:popover-open, .picker:popover-open').forEach(x => x.hidePopover()); hideTip(); d.showModal(); }
  const inner = d.querySelector('.inner'); inner.scrollTop = scroll; if (!keep) inner.focus({ focusVisible: false });
  if (keep) pictures.then(() => { if (viewing === r && inner.isConnected) inner.scrollTop = scroll; }); /* the pictures came later and made the page longer */
  clearInterval(viewTimer); viewTimer = setInterval(watchViewed, 1500);
}
/* A file that changes while it is open (Claude is writing it) is shown anew, at the same place */
async function watchViewed() { const v = viewing; if (!v || !$('#viewer').open) return clearInterval(viewTimer); const t = await bridge.viewStamp(v.path).catch(() => null); if (viewing === v && t !== null && t !== v.mtime) openViewer({ path: v.path }, { back: true, keep: true }); }
function renderViewer() {
  const d = $('#viewer'), v = viewing, md = v.kind === 'markdown', dir = v.path.slice(0, v.path.length - v.name.length).replace(/[\\/]$/, '');
  const body = v.tooLarge ? `<p class="view-note">${esc(tx('view.tooLarge'))}</p>` : v.broken ? `<p class="view-note">${esc(tx('view.broken'))}</p>`
    : md ? (viewRaw ? `<pre class="md-source">${esc(v.text)}</pre>` : `<article class="md">${markdownHtml(v.text) || `<p class="view-note">${esc(tx('view.empty'))}</p>`}</article>`)
    : `<div class="view-pic"><img alt="${esc(v.name)}" src="${v.data}"></div>`;
  d.innerHTML = `<header>${viewHistory.length ? iconButton('viewBack', 'chevron-left', tx('view.back'), 'small') : ''}${ic(md ? 'file-text' : 'image')}<h2>${esc(v.name)}</h2><span class="view-where" data-tip="${esc(v.path)}">${esc(dir.length > 70 ? '…' + dir.slice(-68) : dir)}</span><span class="view-size num"></span>
    ${md && !v.tooLarge ? `<div class="seg" role="group" aria-label="${esc(tx('view.mode'))}"><button data-view-raw="0" aria-pressed="${!viewRaw}">${esc(tx('view.rendered'))}</button><button data-view-raw="1" aria-pressed="${viewRaw}">${esc(tx('view.source'))}</button></div>` : ''}
    ${iconButton('viewReveal', 'folder', tx('view.reveal'), 'small')}${iconButton('viewApp', 'arrow-up-right', tx('view.app'), 'small')}${iconButton('close', 'x', tx('common.close'), 'small')}</header>
    <div class="inner" tabindex="0" role="document" aria-label="${esc(v.name)}">${body}</div>`;
  const img = d.querySelector('.view-pic img'); if (img) { const size = () => { if (img.naturalWidth) d.querySelector('.view-size').textContent = `${img.naturalWidth} × ${img.naturalHeight}`; }; img.complete ? size() : img.addEventListener('load', size); }
  return md && !viewRaw ? loadMdPictures(d, v) : Promise.resolve();
}
/* Pictures inside a Markdown file: only local ones, next to the file. Purr makes no requests to the network, so a picture from the web shows its description. */
async function loadMdPictures(d, v) {
  for (const p of [...d.querySelectorAll('.md-pic')].slice(0, 30)) {
    const src = p.dataset.src; if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[a-z]:[\\/]/i.test(src)) { p.classList.add('remote'); if (!p.textContent) p.textContent = src; continue; }
    const r = await bridge.viewOpen({ from: v.path, name: safeDecode(src.split('#')[0]) }).catch(() => null); if (viewing !== v || !p.isConnected) return;
    if (r?.kind === 'picture' && r.data) { const i = document.createElement('img'); i.src = r.data; i.alt = p.dataset.alt || r.name; p.replaceChildren(i); p.classList.add('loaded'); await i.decode().catch(() => {}); } else if (!p.textContent) p.textContent = src;
  }
}
$('#viewer').addEventListener('click', e => {
  const d = $('#viewer'), q = s => e.target.closest(s); let x;
  if (e.target === d || q('[data-cmd="close"]')) return d.close();
  if (x = q('[data-view-raw]')) { viewRaw = x.dataset.viewRaw === '1'; renderViewer(); return d.querySelector(`[data-view-raw="${x.dataset.viewRaw}"]`).focus(); }
  if (q('[data-cmd="viewBack"]')) { const p = viewHistory.pop(); if (p) openViewer({ path: p }, { back: true }); return; }
  if (q('[data-cmd="viewReveal"]')) return bridge.viewOutside('reveal', viewing.path);
  if (q('[data-cmd="viewApp"]')) return bridge.viewOutside('app', viewing.path);
  if (x = q('.view-pic img')) return x.parentElement.classList.toggle('actual'); /* fitted or at its real size */
  if (x = q('a[data-href]')) {
    e.preventDefault(); const h = x.dataset.href; if (h.startsWith('#')) return d.querySelector('.inner').scrollTo({ top: 0 });
    if (/^https?:\/\//i.test(h)) return bridge.openLink(h); /* the main process checks it and opens the browser */
    openViewer({ from: viewing.path, name: safeDecode(h.split('#')[0]) }); /* another Markdown file or picture next to this one */
  }
});
$('#viewer').addEventListener('close', () => { clearInterval(viewTimer); viewing = null; viewHistory = []; viewSeq++; $('#viewer').innerHTML = ''; setTimeout(() => { if (!$('dialog[open]')) focusTerminal(active); }, 60); });

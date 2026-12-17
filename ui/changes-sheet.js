'use strict';
/* Changes sheet: only real data from Git. Everything that comes from files enters the page as text only (textContent), never as HTML. */
const MAX_PATCH_LINES = 3000;
const plusMinus = x => `+${x.plus}${x.minus ? ` −${x.minus}` : ''}`;
function patchLines(t) {
  const out = []; let a = 0, n = 0;
  for (const z of t.split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(z);
    if (h) { a = +h[1]; n = +h[2]; out.push({ type: 'h', text: z }); continue; }
    if (!out.length) continue; /* header lines before the first hunk */
    if (z.startsWith('+')) out.push({ type: '+', newNo: n++, text: z.slice(1) }); else if (z.startsWith('-')) out.push({ type: '-', oldNo: a++, text: z.slice(1) });
    else if (z.startsWith('\\')) out.push({ type: 'h', text: z }); else out.push({ type: ' ', oldNo: a++, newNo: n++, text: z.slice(1) });
  }
  return out;
}
function renderPatch(target, p) {
  target.textContent = '';
  if (!p) { target.textContent = tx('chg.patch.fail'); return; }
  if (p.bin) { target.textContent = tx('chg.bin'); return; }
  if (p.unreadable) { target.textContent = tx('chg.unreadable'); return; }
  if (p.tooBig) { target.textContent = tx('chg.big'); return; }
  const z = patchLines(p.text), fragment = document.createDocumentFragment();
  for (const x of z.slice(0, MAX_PATCH_LINES)) {
    const r = document.createElement('div'), num = document.createElement('span'), textEl = document.createElement('span');
    r.className = 'line ' + ({ '+': 'p', '-': 'm', h: 'h', ' ': '' }[x.type]); num.className = 'no'; num.textContent = x.type === 'h' ? '' : String(x.newNo ?? x.oldNo); textEl.textContent = (x.type === ' ' || x.type === 'h' ? '' : x.type + ' ') + x.text;
    r.append(num, textEl); fragment.append(r);
  }
  target.append(fragment);
  if (p.truncated || z.length > MAX_PATCH_LINES) { const k = document.createElement('p'); k.className = 'truncated'; k.textContent = tx('chg.cut'); target.append(k); }
}
/* The sheet stays with the pane, name and snapshot it was opened with (b._source). A folder change in the terminal does not alter it. */
function renderSheet(source, d) {
  const b = $('#sheet'), atLeast = !!d?.atLeast, files = d && !d.error ? d.files : [];
  const rowsHtml = files.map((x, i) => `<details data-index="${i}"><summary>${ic('chevron-right', 'sm')}<span><code>${esc(x.path)}</code>${x.oldPath ? `<small>${esc(tx('chg.renamed', { path: x.oldPath }))}</small>` : x.isNew ? `<small>${esc(tx('chg.new'))}</small>` : ''}</span><span class="pm">${x.bin ? esc(tx('chg.pm.bin')) : x.tooBig ? esc(tx('chg.pm.big')) : x.unreadable ? esc(tx('chg.pm.unreadable')) : plusMinus(x)}</span></summary><div class="patch" role="region" aria-label="${esc(tx('chg.patch.of', { path: x.path }))}"></div></details>`).join('');
  const content = !d ? `<p class="summary">${esc(tx('chg.none'))}</p>` : d.error ? `<p class="summary">${esc(tx('chg.error'))}</p>`
    : `<p class="summary num">${esc(tx(atLeast ? 'chg.summary.atLeast' : 'chg.summary', { files: plural(d.fileCount, 'count.files'), pm: plusMinus(d) }))}</p>${d.incomplete ? `<p class="truncated">${esc(tx(atLeast ? 'chg.incomplete.atLeast' : 'chg.incomplete', { shown: files.length, total: d.fileCount }))}</p>` : ''}<div class="files">${rowsHtml}</div>`;
  b.innerHTML = `<header><h2>${esc(tx('chg.title'))}</h2><span>${esc(source.name)}</span>${iconButton('close', 'x', tx('common.close'), 'small')}</header><div class="inner" tabindex="-1">${content}</div>`;
  b._files = files; b._source = { ...source, ticket: d?.ticket };
}
let sheetNo = 0; /* every opening has its own number: an old answer does not overwrite a newly opened sheet */
async function openSheet(id = active) {
  const f = panes[id]; if (!f) return; const b = $('#sheet'), ownNo = ++sheetNo; b.dataset.id = id; $$('.menu:popover-open').forEach(x => x.hidePopover());
  if (!b.open) { b.innerHTML = `<header><h2>${esc(tx('chg.title'))}</h2><span>${esc(f.name)}</span>${iconButton('close', 'x', tx('common.close'), 'small')}</header><div class="inner"><p class="summary">${esc(tx('chg.reading'))}</p></div>`; b._files = []; b._source = null; b.showModal(); }
  /* If the pane changes its folder while reading, a dropped answer comes back: then once more, three times at most */
  let d = { stale: true }; for (let i = 0; i < 3 && d?.stale; i++) { d = await bridge.changeList(id); if (ownNo !== sheetNo || !b.open || b.dataset.id !== id || !panes[id]) return; }
  if (d?.stale) d = { error: true, project: panes[id].project };
  /* The name comes from the same answer as the list, not from the moment of opening */
  const source = { id, name: projectName(d.project || panes[id].project) }; if (d.nothing) d = null;
  renderSheet(source, d); b.querySelector('.inner')?.focus({ focusVisible: false });
}
$('#sheet').addEventListener('click', e => { if (e.target === $('#sheet') || e.target.closest('[data-cmd="close"]')) $('#sheet').close(); });
$('#sheet').addEventListener('close', () => focusTerminal(active));
/* The patch is only loaded when its entry is unfolded */
$('#sheet').addEventListener('toggle', async e => {
  const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.open || d.dataset.loaded) return; d.dataset.loaded = '1';
  const b = $('#sheet'), source = b._source, x = b._files[+d.dataset.index], target = d.querySelector('.patch'); if (!x || !source?.ticket) return; target.textContent = tx('chg.loading');
  const p = await bridge.patch(source.id, source.ticket, x.path); if (b._source !== source) return; /* the sheet has been redrawn in the meantime */
  renderPatch(target, p);
}, true);

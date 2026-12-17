/* Contrast measurement for the accessibility group (g-access) and its pictures. The page code is one string: it reads the real computed styles,
   composites every semi-transparent background and every opacity of the parents over what lies behind (own background first, then the group opacity),
   and returns the texts, icons and field borders that are too weak. The content of the terminal (.xterm) is left out, ANSI colors are the program's choice. */
export const CONTRAST = `(opts => {
  const parse = s => { const m = String(s).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (f, b) => { const a = f[3]; return [f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a), 1]; };
  const mix = (inside, outside, o) => [inside[0] * o + outside[0] * (1 - o), inside[1] * o + outside[1] * (1 - o), inside[2] * o + outside[2] * (1 - o), 1];
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  /* colors of a text or an icon over what is behind it: [foreground, background] after all groups. fgOf: the color of the element itself, given the style. */
  const pair = (e, fg) => {
    const chain = []; for (let n = e; n && n.nodeType === 1; n = n.parentElement) chain.unshift(n);
    let c = [0, 0, 0, 1]; const stack = [];
    for (const n of chain) { const s = getComputedStyle(n), o = +s.opacity; stack.push([c, o]); const b = parse(s.backgroundColor); if (b && b[3] > 0) c = over(b, c); }
    let f = over(fg, c), bg = c;
    for (let i = stack.length - 1; i >= 0; i--) { const [outside, o] = stack[i]; if (o < 1) { f = mix(f, outside, o); bg = mix(bg, outside, o); } }
    return [f, bg];
  };
  const shown = e => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < .05) return false; } return true; };
  const root = opts.root ? document.querySelector(opts.root) : document.body, out = [], seen = { text: 0, icon: 0, border: 0 };
  const name = e => (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : e.tagName.toLowerCase());
  const off = e => !!e.closest('[disabled], [aria-disabled="true"]') || +getComputedStyle(e).opacity < 1 && !!e.closest('.diag-check[aria-disabled], .choice:disabled');
  const push = (kind, e, fgc, bgc, need, what) => { const r = ratio(fgc, bgc); seen[kind]++; if (r < need - 0.005) out.push({ kind, el: name(e), what: String(what).slice(0, 40), ratio: +r.toFixed(2), need, fg: hex(fgc), bg: hex(bgc) }); };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let e = walker.currentNode; e; e = walker.nextNode()) {
    if (e.closest('.xterm, canvas, #empty canvas') && !e.matches('.xterm-helper-textarea') ) continue;
    if (e.closest('[inert]')) continue;
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own && !e.closest('svg') && shown(e)) { const s = getComputedStyle(e), [f, b] = pair(e, parse(s.color)); push('text', e, f, b, off(e) ? 3 : 4.5, e.textContent.trim()); }
    if (e.matches('svg.ic, svg.glyph') && shown(e)) { const s = getComputedStyle(e), col = e.classList.contains('glyph') && !e.classList.contains('clock') ? parse(s.color) : parse(s.color); const [f, b] = pair(e, col); push('icon', e, f, b, off(e) ? 3 : 3, e.parentElement.getAttribute('aria-label') || e.parentElement.className); }
    if (e.matches('svg.ring') && shown(e)) { const c = e.querySelectorAll('circle')[1], [f, b] = pair(e, parse(getComputedStyle(c).stroke)); push('icon', e, f, b, 3, 'ring'); }
    if (e.matches('input:not([type=hidden]), textarea, select, .check-box') && shown(e)) { const s = getComputedStyle(e), [f, b] = pair(e.parentElement || e, parse(s.borderTopColor)); push('border', e, f, b, 3, e.placeholder || e.className); if (e.matches('input, textarea') && e.placeholder) { const ph = getComputedStyle(e, '::placeholder'); const [pf, pb] = pair(e, parse(ph.color)); push('text', e, pf, pb, 4.5, 'placeholder: ' + e.placeholder); } }
  }
  return { out, seen };
})`;

/* Controls that are cut off: a visible button, field or select of which less than 95 % can be seen (clipped by a parent that hides its overflow, or outside the window
   with nothing around it that scrolls), or whose own text is wider than the control. A parent that scrolls (overflow auto) counts as a way to reach the control. */
export const CUT = `(opts => {
  const out = [], root = opts.root ? document.querySelector(opts.root) : document.body, W = innerWidth, H = innerHeight;
  const name = e => (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : e.tagName.toLowerCase()) + ':' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24);
  let seen = 0;
  for (const e of root.querySelectorAll('button, input, select, textarea, [tabindex="0"]')) {
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || e.closest('.xterm, [hidden], [inert]')) continue;
    let visible = true, o; for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < .05) { visible = false; break; } }
    if (!visible) continue; seen++;
    let x0 = r.left, x1 = r.right, y0 = r.top, y1 = r.bottom, scrolls = false, area = r.width * r.height;
    for (let n = e.parentElement; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (n === document.body || n === document.documentElement) break;
      const ox = s.overflowX, oy = s.overflowY; if (ox === 'auto' || ox === 'scroll' || oy === 'auto' || oy === 'scroll') { if (!scrolls) { const q = n.getBoundingClientRect(); x0 = q.left; x1 = q.right; y0 = q.top; y1 = q.bottom; area = Math.max(1, q.width * q.height); } scrolls = true; continue; } /* a control inside a scrolling parent is reached by scrolling: from there on the box of that parent is what has to be seen */
      if (ox !== 'visible' || oy !== 'visible') { const q = n.getBoundingClientRect(); if (ox !== 'visible') { x0 = Math.max(x0, q.left); x1 = Math.min(x1, q.right); } if (oy !== 'visible') { y0 = Math.max(y0, q.top); y1 = Math.min(y1, q.bottom); } } }
    x0 = Math.max(x0, 0); x1 = Math.min(x1, W); y0 = Math.max(y0, 0); y1 = Math.min(y1, H);
    const shown = Math.max(0, x1 - x0) * Math.max(0, y1 - y0), all = scrolls ? area : r.width * r.height;
    if (shown < all * .95) out.push({ el: name(e), why: 'clipped ' + Math.round(100 * shown / all) + ' %' });
    else if (e.matches('button, select') && e.scrollWidth > e.clientWidth + 1) out.push({ el: name(e), why: 'text wider than the control ' + e.scrollWidth + ' > ' + e.clientWidth });
  }
  return { out, seen };
})`;

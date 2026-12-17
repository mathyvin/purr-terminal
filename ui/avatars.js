'use strict';
/* Avatar concepts for the observer. Each figure is drawn by hand as a pixel grid, twice:
   24 x 24 for 24, 48 and 96 px, plus a simplified drawing of its own in 16 x 16.
   Half grids are mirrored. Letters are tones, L and M are lighter on the left than on the right (light from the top left).
   Amber appears nowhere, in the app it belongs to the case "you are needed" alone. */
(() => {
  const AVATAR_STATES = [
    ['idle', 'Ruhe', 'Blinzelt gelegentlich'], ['working', 'Analysiert', 'Wertet gerade aus'], ['watching', 'Beobachtet', 'Schaut über die Terminals'],
    ['suggestion', 'Empfehlung', 'Hat etwas Wichtiges'], ['decision', 'Wartet auf dich', 'Braucht eine Entscheidung'], ['success', 'Geschafft', 'Aufgabe abgeschlossen'],
    ['error', 'Fehler', 'Etwas ist schiefgegangen'], ['asleep', 'Schläft', 'Abgeschaltet'], ['hover', 'Hover', 'Maus ist darüber']
  ];
  const BASE_COLORS = { a: [38, '#262626'], b: [74, '#4a4a4a'], c: [114, '#727272'], d: [160, '#a0a0a0'], e: [206, '#cecece'], f: [242, '#f2f2f2'], k: [13, '#0d0d0d'], m: [242, '#f2f2f2'], G: [198, '#93bb98'], R: [186, '#cb837d'] };

  /* ---------- Canvas ---------- */
  class Sprite {
    constructor(n) { this.n = n; this.d = new Array(n * n).fill(''); this.still(); }
    still() { this.dx = this.dy = this.lean = 0; this.foot = this.n - 1; return this; }
    pose(dx = 0, dy = 0, lean = 0, foot = this.n - 2) { this.dx = dx; this.dy = dy; this.lean = lean; this.foot = foot; return this; }
    p(x, y, c) { const s = Math.round((this.foot - y) * this.lean); x += this.dx + s; y += this.dy; if (x >= 0 && y >= 0 && x < this.n && y < this.n) this.d[y * this.n + x] = c === '.' ? '' : c; return this; }
    box(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.p(x + i, y + j, c); return this; }
    dots(l, c) { l.forEach(([x, y, f]) => this.p(x, y, f || c)); return this; }
    blit(r, x = 0, y = 0, fn) { r.forEach((z, j) => [...z].forEach((c, i) => { if (c !== '.' && c !== ' ') { const f = fn ? fn(c, x + i, y + j) : c; if (f) this.p(x + i, y + j, f); } })); return this; }
  }
  const mirror = (r, n) => r.map(z => { const l = z.padEnd(n / 2, '.').slice(0, n / 2), a = [...l]; return a.map(c => c === 'L' ? 'e' : c === 'M' ? 'd' : c).join('') + [...a].reverse().map(c => c === 'L' ? 'c' : c === 'M' ? 'b' : c).join(''); });
  const padTop = (y, r) => [...Array(y).fill(''), ...r];

  /* ---------- Time and expression ---------- */
  const beat = (t, ms) => Math.floor(t / ms), wave = (t, ms) => Math.sin(t / ms * Math.PI * 2), sequence = (t, l) => { const g = l.reduce((s, x) => s + x[0], 0); let r = t % g; for (const [d, w] of l) { if (r < d) return w; r -= d; } };
  const blinks = (t, s) => { const p = 3600 + s * 430, r = (t + s * 700) % p; return r > p - 130 || (s % 3 === 0 && r > p - 420 && r < p - 290); };
  /* form: open, closed, happy, worried, wide. dx and dy: viewing direction. */
  function expression(z, t, s) {
    const blink = blinks(t, s);
    switch (z) {
      case 'working': return { form: blink ? 'closed' : 'open', dx: sequence(t, [[700, -1], [700, 0], [700, 1], [300, 0]]), dy: 1 };
      case 'watching': return { form: blink ? 'closed' : 'open', dx: sequence(t, [[1500, -2], [350, 0], [1500, 2], [350, 0]]), dy: 0 };
      case 'suggestion': return { form: blink ? 'closed' : 'wide', dx: 0, dy: 0 };
      case 'decision': return { form: blink ? 'closed' : 'open', dx: 0, dy: -1 };
      case 'success': return { form: 'happy', dx: 0, dy: 0 };
      case 'error': return { form: 'worried', dx: 0, dy: 0 };
      case 'asleep': return { form: 'closed', dx: 0, dy: 0 };
      case 'hover': return { form: 'wide', dx: 0, dy: 0 };
    }
    return { form: blink ? 'closed' : 'open', dx: sequence(t + s * 900, [[4200, 0], [900, 1], [3600, 0], [900, -1]]), dy: 0 };
  }
  const hop = (t, pause = 3800, h = 2) => { const r = t % pause; return r < 90 ? -1 : r < 230 ? -h : r < 330 ? -1 : r < 450 ? 0 : r < 560 ? -1 : 0; };
  const tremble = t => { const r = t % 3600; return r < 420 ? [1, -1, 1, -1, 0][beat(r, 84)] || 0 : 0; };
  /* One eye as a block. All forms stay readable even at two pixels wide. */
  function eye(b, [x, y], w, h, m, c, o = {}) {
    const left = o.left, G = b.n, reach = o.reach ?? (G === 24 ? 1 : .5); x += Math.trunc(m.dx * reach); y += m.dy > 0 ? (G === 24 ? 1 : 0) : m.dy < 0 ? -1 : 0;
    if (m.form === 'closed') return b.box(x - (w < 2 ? (left ? 1 : 0) : 0), y + h - (h > 2 ? 2 : 1), Math.max(2, w), 1, c);
    if (m.form === 'happy') return b.box(x, y, w, 1, c).p(x - 1, y + 1, c).p(x + w, y + 1, c);
    if (m.form === 'worried') { b.box(x, y + 1, w, h - 1, c); return G === 24 ? b.dots(left ? [[x - 1, y], [x, y - 1], [x + 1, y - 1]] : [[x + w, y], [x + w - 1, y - 1], [x + w - 2, y - 1]], o.brow || c) : b; }
    const g = m.form === 'wide' ? 1 : 0; b.box(x, y - g, w, h + g, c); if (o.shine && w > 1 && h > 1) b.p(x, y - g, o.shine); return b;
  }
  const pair = (b, l, r, w, h, m, c, o = {}) => { eye(b, l, w, h, m, c, { ...o, left: true }); eye(b, r, w, h, m, c, o); };
  /* Small signs next to the head */
  const BADGES = {
    24: { '!': ['mm', 'mm', 'mm', '..', 'mm'], '?': ['.mm.', 'm..m', '..m.', '.m..', '....', '.m..'], z: ['mmmm', '..m.', '.m..', 'mmmm'], ok: ['....G', '...G.', 'G.G..', '.G...'], x: ['R.R', '.R.', 'R.R'] },
    16: { '!': ['m', 'm', '.', 'm'], '?': ['mm.', '..m', '.m.', '...', '.m.'], z: ['mm.', '.m.', '.mm'], ok: ['...G', 'G.G.', '.G..'], x: ['R.R', '.R.', 'R.R'] }
  };
  function badge(b, z, t, [x, y]) {
    const s = { suggestion: '!', decision: '?', success: 'ok', error: 'x', asleep: 'z' }[z]; if (!s) return; b.still(); const r = BADGES[b.n][s];
    if (s === 'z') { const p = beat(t, 900) % 4; if (p < 3) b.blit(r, x + (p === 1 ? 1 : 0), y + 2 - p); return; }
    const up = t < 120 ? 1 : 0; b.blit(r, x, y + up);
  }

  /* ================= The figures ================= */
  const L = [];
  const add = a => { a.s = L.length + 1; for (const n of [24, 16]) { const r = a.form?.[n]; if (r) a.form[n] = r.full ? r.full : mirror(r, n); } L.push(a); };

  /* 1 Robot */
  add({ id: 'nib', name: 'Nib', kind: 'Roboter', motto: 'Gewissenhaft und ein bisschen schief: Er merkt sich alles und hebt erst die Hand, wenn er sicher ist.', similar: 'Roboter stehen inzwischen für fast jeden KI-Assistenten.',
    colors: { c: [114, '#6a7480'], d: [164, '#98a3af'], e: [210, '#cbd3db'], b: [74, '#474e57'], y: [236, '#cfe6f2'], x: [200, '#8fb4c9'] },
    form: { 24: padTop(3, ['......eeeeee', '.....edddddd', '....Lddddddd', '....Ldkkkkkk', '....Lkkkkkkk', '....Lkkkkkkk', '....Lkkkkkkk', '....Ldkkkkkk', '....Mccccccc', '.....bbbbbbb', '..........bb', '.......Ldddd', '......Lddddd', '......Mdcccc', '......Mccccc', '.......bbbbb', '........cc..', '.......ccc..']), 16: padTop(2, ['...eeeee', '..Lddddd', '..Lkkkkk', '..Lkkkkk', '..Lkkkkk', '..Mccccc', '...bbbbb', '.......b', '....Lddd', '....Mccc', '....bbbb', '.....c..']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 1), lift = z === 'suggestion' || z === 'hover' ? hop(t) : 0; b.pose(z === 'error' ? tremble(t) : 0, lift); b.blit(this.form[b.n]);
      const on = z === 'working' ? beat(t, 360) % 2 : z !== 'asleep', bent = z === 'error' || z === 'asleep';
      g ? (bent ? b.dots([[15, 2], [16, 1], [17, 1]], 'd').p(18, 2, 'b') : b.dots([[15, 2], [15, 1]], 'd').p(15, 0, on ? 'y' : 'b')) : (bent ? b.p(10, 1, 'd').p(11, 1, 'b') : b.p(10, 1, 'd').p(10, 0, on ? 'y' : 'b'));
      const arm = z === 'suggestion' ? -5 : z === 'hover' ? -4 - beat(t, 260) % 2 : z === 'success' ? -5 : 0;
      g ? b.box(3, 15, 2, 2, 'd').box(19, 15 + arm, 2, 2, 'd') : b.p(2, 11, 'd').p(13, 11 + Math.round(arm * .6), 'd');
      if (z === 'success') g ? b.box(3, 15, 2, 2, '.').box(3, 10, 2, 2, 'd') : b.p(2, 11, '.').p(2, 8, 'd');
      g ? pair(b, [8, 7], [14, 7], 2, 3, m, 'y') : pair(b, [4, 4], [10, 4], 2, 2, m, 'y');
      if (z === 'working' && g) b.box(6 + beat(t, 120) % 12, 10, 1, 1, 'x');
      badge(b, z, t, g ? [19, z === 'suggestion' || z === 'success' ? 2 : 1] : [12, 0]);
    } });

  /* 2 Ghost */
  add({ id: 'hauch', name: 'Hauch', kind: 'Geist', motto: 'Leise und taktvoll: Ist da, wenn es klemmt, und löst sich sonst fast in Luft auf.', similar: 'Das Terminal Ghostty hat schon einen Geist als Logo.',
    colors: { c: [108, '#6f6b80'], d: [158, '#a09bb3'], e: [206, '#cbc7d8'], f: [240, '#efedf5'] },
    form: {
      24: { full: padTop(1, ['..............ee', '............eefe', '..........eeffee', '........eefffffee', '.......effffffffee', '......efffffffffeed', '.....effffffffffeed', '.....effffffffffeedd', '.....effffffffffeedd', '.....eefffffffffeedd', '.....eeffffffffeeedd', '......eefffffeeeedd', '......deeeeeeeeeddd', '.......deeeeeeeddd', '........ddeeeedddc', '..........dddddddc', '............dddddc', '.............dddcc', '..............dcc', '.............dcc', '...........dcc', '.........cc']) },
      16: { full: padTop(1, ['.........ee', '.......eefe', '.....eefffe', '....efffffed', '...effffffed', '...effffffedd', '...effffffedd', '...eeffffeedd', '....deeeeedd', '.....ddeeddc', '.......dddc', '........dcc', '.......dcc', '.....cc']) } },
    paint(b, z, t) {
      const g = b.n === 24, n = b.n, m = expression(z, t, 2), drop = z === 'asleep' ? (g ? 2 : 1) : 0, sway = z === 'suggestion' || z === 'hover' ? hop(t) : Math.round(wave(t, 4200) * .7), shake = z === 'error' ? tremble(t) : 0;
      const waist = g ? 15 : 10, thin = z === 'asleep' || (z === 'error' && t % 3600 > 450 && t % 3600 < 560);
      this.form[n].forEach((r, y) => { const s = y > waist ? Math.round(wave(t + y * 130, z === 'working' ? 1100 : 3000) * (y - waist) / (g ? 4 : 3)) : 0; [...r].forEach((c, x) => { if (c === '.') return; if ((thin || y > waist + (g ? 5 : 3)) && (x + y) % 2) return; b.p(x + s + shake, y + sway + drop, c); }); });
      b.pose(shake, sway + drop); g ? pair(b, [8, 8], [13, 8], 2, 3, m, 'k') : pair(b, [5, 6], [8, 6], 1, 2, m, 'k');
      if (g && (z === 'suggestion' || z === 'hover')) b.box(11, 13, 1, 1, 'k'); if (g && z === 'error') b.box(10, 13, 3, 1, 'c');
      if (z === 'working') { const r = beat(t, 220) % 6; b.still().dots((g ? [[3, 4], [2, 7], [3, 10], [20, 12], [21, 9], [20, 6]] : [[2, 3], [1, 5], [2, 8], [14, 9], [14, 6], [13, 4]]).filter((_, i) => i === r), 'e'); }
      badge(b, z, t, g ? [20, 1] : [12, 0]);
    } });

  /* 3 Cat */
  add({ id: 'sumi', name: 'Sumi', kind: 'Katze', motto: 'Unabhängig und hellwach: Tut so, als schliefe sie, und hat den Fehler längst gesehen.', similar: 'Das Terminal kitty trägt eine Katze im Logo, GitHub ebenfalls.',
    colors: { a: [36, '#232631'], b: [100, '#585e72'], c: [126, '#6b728b'], e: [172, '#969eb8'], y: [232, '#d3e6cd'], n: [120, '#8d7680'] },
    form: { 24: padTop(2, ['....L.......', '....LL......', '....LaL.....', '....LaaLLLLL', '....Laaaaaaa', '...Laaaaaaaa', '...Laaaaaaaa', '...Laaaaaaaa', '...Laaaaaaaa', '....Laaaaaaa', '.....LLaaaaa', '.......Laaaa', '......Laaaaa', '......Laaaaa', '.....Laaaaaa', '.....Laaaaaa', '.....Laaaaaa', '.....Laaabaa', '.....Laaabaa', '......LLLLLL']), 16: padTop(1, ['..L.....', '..LL....', '..LaLLLL', '..Laaaaa', '.Laaaaaa', '.Laaaaaa', '.Laaaaaa', '..Laaaaa', '...LLaaa', '....Laaa', '...Laaaa', '...Laaaa', '...Laaaa', '....LLLL']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 3), lift = z === 'suggestion' ? hop(t, 3800, 1) : 0, drop = z === 'asleep' ? 1 : 0;
      const w = z === 'error' ? 2 : z === 'suggestion' || z === 'hover' || z === 'success' ? 3 : z === 'asleep' ? 4 : beat(t, z === 'working' ? 420 : 1300) % 2;
      const S24 = [[[18, 20], [19, 20], [20, 19], [21, 18], [21, 17], [21, 16], [20, 15], [20, 14]], [[18, 20], [19, 20], [20, 19], [21, 18], [21, 17], [21, 16], [22, 15], [22, 14]], [[18, 20], [19, 20], [20, 20], [21, 20], [22, 19], [22, 20]], [[18, 20], [19, 19], [20, 18], [20, 17], [20, 16], [20, 15], [20, 14], [20, 13], [21, 12]], [[18, 21], [17, 22], [16, 22], [15, 22], [14, 22], [13, 22], [12, 22], [11, 22]]];
      const S16 = [[[12, 13], [13, 13], [14, 12], [14, 11], [13, 10]], [[12, 13], [13, 13], [14, 12], [14, 11], [15, 10]], [[12, 14], [13, 14], [14, 14], [15, 13]], [[12, 13], [13, 12], [13, 11], [13, 10], [13, 9], [14, 8]], [[12, 14], [11, 15], [10, 15], [9, 15], [8, 15]]];
      b.still(); (g ? S24 : S16)[w].forEach(([x, y], i, l) => { b.p(x, y, i > l.length - 3 ? 'e' : 'c'); if (g && w !== 4) b.p(x + (i < 3 ? 0 : -1), y + (i < 3 ? 1 : 0), 'b'); });
      const head = g ? 13 : 10, tilt = z === 'decision' ? 1 : 0; b.blit(this.form[b.n], 0, 0, (c, x, y) => y >= head ? c : ''); b.pose(tilt, lift + drop + (z === 'working' ? beat(t, 700) % 2 : 0)); b.blit(this.form[b.n], 0, 0, (c, x, y) => y < head ? c : '');
      if (z === 'hover' && beat(t, 240) % 4 === 1) g ? b.p(19, 2, '.').p(19, 3, '.').p(20, 4, 'c') : b.p(13, 1, '.');
      if (g) {
        if (m.form === 'closed') b.box(6, 10, 3, 1, 'e').box(15, 10, 3, 1, 'c'); else if (m.form === 'happy') pair(b, [6, 8], [15, 8], 3, 3, m, 'y');
        else if (m.form === 'wide') { b.blit(['.yy.', 'ykky', 'ykky', '.yy.'], 6, 7).blit(['.yy.', 'ykky', 'ykky', '.yy.'], 14, 7); }
        else { const v = Math.sign(m.dx), o = m.dy < 0 ? -1 : 0, A = m.form === 'worried' ? [['.yy', 'yyk', 'yy.'], ['yy.', 'kyy', '.yy']] : [['yy..', 'yyyy', '.yyy'], ['..yy', 'yyyy', 'yyy.']]; b.blit(A[0], 6, 8 + o).blit(A[1], m.form === 'worried' ? 15 : 14, 8 + o); if (m.form !== 'worried') { b.box(8 + Math.min(0, v) + (v > 0 ? 1 : 0), 9 + o, 1, 2, 'k').box(15 + Math.max(0, v) - (v < 0 ? 1 : 0), 9 + o, 1, 2, 'k'); } }
        b.box(11, 11, 2, 1, 'n');
      } else pair(b, [4, 5], [10, 5], 2, 2, m, 'y');
      if (z === 'decision') b.still(), g ? b.box(7, 16, 2, 2, 'c').box(7, 18, 2, 1, 'b') : b.p(5, 11, 'c').p(5, 12, 'c');
      badge(b, z, t, g ? [z === 'decision' ? 20 : 21, 0] : [13, 0]);
    } });

  /* 4 Forest spirit */
  add({ id: 'moku', name: 'Moku', kind: 'Waldgeist', motto: 'Geduldig und geerdet: Denkt in Jahresringen und lässt gute Ideen langsam austreiben.', similar: 'Kaum belegt. Der Spross trägt die Stimmung, das ist eigen.',
    colors: { a: [52, '#40362e'], b: [88, '#66574a'], d: [166, '#b3a38b'], e: [210, '#d6cab3'], c: [120, '#8a7a67'], x: [146, '#718f6b'], y: [196, '#a3be99'], w: [244, '#f3efe2'], r: [214, '#d9b8bd'] },
    form: { 24: padTop(6, ['......dddddd', '.....deeeeee', '.....dedddde', '.....ddeeeee', '.....bdddddd', '.....babbbbb', '.....babbbbb', '.....bbbbbbb', '.....bbbbbbb', '.....abbbbab', '.....abbbbab', '.....babbbbb', '.....babbbab', '....bbbabbab', '....bbbabbbb', '...bba.bba.b', '...aa..aa...']), 16: padTop(4, ['...ddddd', '...deeee', '...ddddd', '...bbbbb', '...babbb', '...bbbbb', '...bbbba', '...abbbb', '...babbb', '..bbbabb', '..bb.bb.']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 4), lift = z === 'suggestion' ? hop(t, 4200, 1) : 0, n = z === 'decision' ? .07 : 0; b.pose(z === 'error' ? tremble(t) : 0, lift, n); b.blit(this.form[b.n]);
      g ? pair(b, [8, 13], [14, 13], 2, 3, m, 'w', { brow: 'd' }) : pair(b, [5, 8], [9, 8], 2, 2, m, 'w');
      const wind = beat(t, z === 'working' ? 380 : 1600) % 2;
      const SP = g ? {
        up: [[12, 5, 'x'], [12, 4, 'x'], [12, 3, 'x'], [13, 2 - wind, 'y'], [14, 1, 'y'], [15, 1, 'y'], [15, 2, 'x'], [14, 2, 'y'], [16, 1, 'x'], [11, 2, 'y'], [10, 1 + wind, 'y'], [9, 1, 'y'], [9, 2, 'x'], [10, 2, 'y'], [8, 1, 'x']],
        down: [[12, 5, 'x'], [12, 4, 'x'], [13, 3, 'x'], [14, 4, 'x'], [15, 4, 'x'], [15, 5, 'x'], [16, 6, 'x'], [11, 3, 'x'], [10, 4, 'x'], [9, 5, 'x']],
        closed: [[12, 5, 'x'], [12, 4, 'x'], [12, 3, 'y'], [11, 3, 'x'], [12, 2, 'x']],
        blossom: [[12, 5, 'x'], [12, 4, 'x'], [12, 3, 'w'], [11, 3, 'r'], [13, 3, 'r'], [12, 2, 'r'], [11, 2, 'r'], [13, 2, 'r'], [11, 1, 'r'], [13, 1, 'r'], [12, 1, 'w'], [12, 0, 'r'], [10, 2, 'r'], [14, 2, 'r'], [10, 5, 'y'], [9, 4, 'y'], [14, 5, 'y'], [15, 4, 'y']],
        lift: [[12, 5, 'x'], [12, 4, 'x'], [12, 3, 'x'], [12, 2, 'x'], [13, 1, 'y'], [14, 0, 'y'], [15, 0, 'y'], [14, 1, 'y'], [11, 1, 'y'], [10, 0, 'y'], [9, 0, 'y'], [10, 1, 'y']] } : {
        up: [[8, 3, 'x'], [8, 2, 'x'], [9, 1, 'y'], [10, 1 - wind, 'y'], [10, 1, 'y'], [7, 1, 'y'], [6, 1, 'y'], [6, wind, 'y']], down: [[8, 3, 'x'], [8, 2, 'x'], [9, 2, 'x'], [10, 3, 'x'], [7, 2, 'x'], [6, 3, 'x']], closed: [[8, 3, 'x'], [8, 2, 'y']],
        blossom: [[8, 3, 'x'], [8, 2, 'r'], [7, 1, 'r'], [9, 1, 'r'], [8, 0, 'r'], [8, 1, 'w']], lift: [[8, 3, 'x'], [8, 2, 'x'], [9, 1, 'y'], [10, 0, 'y'], [7, 1, 'y'], [6, 0, 'y']] };
      b.dots(SP[{ error: 'down', asleep: 'closed', success: 'blossom', suggestion: 'lift', hover: 'lift' }[z] || 'up']);
      if (z !== 'success') badge(b, z, t, g ? [19, 3] : [12, 1]);
    } });

  /* 5 Terminal companion */
  add({ id: 'echo', name: 'Echo', kind: 'Terminal-Begleiter', motto: 'Trocken und auf den Punkt: Spricht nur in Zeichen, die in eine Eingabezeile passen.', similar: 'Sehr passend, wirkt aber eher wie ein Symbol als wie ein Wesen.',
    colors: { k: [20, '#121618'], e: [204, '#c3ccd0'], c: [110, '#667075'], d: [156, '#939da2'], b: [78, '#474f53'], y: [236, '#bfe3dd'], x: [128, '#6d8f8b'] },
    form: { 24: padTop(3, ['...eeeeeeeee', ...Array(11).fill('..Lkkkkkkkkk'), '..Mkkkkkkkkk', '...bbbbbbbbb']), 16: padTop(2, ['..eeeeee', ...Array(7).fill('.Lkkkkkk'), '.Mkkkkkk', '..bbbbbb']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 5), lift = (z === 'suggestion' || z === 'hover' ? hop(t) : z === 'asleep' ? 1 : Math.round(wave(t, 4600) * .6)), shake = z === 'error' ? tremble(t) : 0; b.pose(shake, lift);
      const w = z === 'success' || z === 'hover' ? 2 : beat(t, z === 'working' ? 300 : 1500) % 2;
      (g ? [[[22, 13], [23, 14], [23, 15], [22, 16], [21, 17], [20, 18], [19, 18], [18, 19]], [[22, 13], [23, 14], [23, 15], [23, 16], [22, 17], [21, 18], [20, 19], [19, 19]], [[22, 13], [23, 12], [23, 11], [23, 10]]][w] : [[[14, 8], [15, 9], [15, 10], [14, 11], [13, 12]], [[14, 8], [15, 9], [15, 10], [15, 11], [14, 12]], [[14, 8], [15, 7], [15, 6]]][w]).forEach(([x, y]) => b.p(x, y, 'c'));
      g ? (w === 2 ? 0 : b.box(w ? 16 : 15, 19 + w, 3, 2, 'd').p(w ? 15 : 14, 19 + w, 'b').p(w ? 15 : 14, 20 + w, 'b')) : (w === 2 ? 0 : b.box(11 + w, 12 + w, 2, 2, 'd'));
      b.blit(this.form[b.n]); if (g) b.p(5, 5, 'c').p(7, 5, 'c').p(9, 5, 'b');
      const Z = g ? { '>': ['yy..', '.yy.', '..yy', '.yy.', 'yy..'], '_': ['....', '....', '....', '....', 'yyyy'], x: ['y..y', '.yy.', '.yy.', 'y..y'], '^': ['.yy.', 'y..y'], '!': ['yy', 'yy', 'yy', '..', 'yy'], '?': ['yyy.', '...y', '.yy.', '....', '.y..'] } : { '>': ['y..', '.y.', 'y..'], '_': ['...', '...', 'yyy'], x: ['y.y', '.y.', 'y.y'], '^': ['.y.', 'y.y'], '!': ['y', 'y', '.', 'y'], '?': ['yy.', '..y', '.y.', '...', '.y.'] };
      const put = (l, r) => { b.blit(Z[l], g ? 6 : 4, g ? 7 : 4); b.blit(Z[r], g ? 14 : 9, g ? 7 : 4); };
      if (z === 'hover') put('>', '_'); else if (z === 'success') put('^', '^'); else if (z === 'error') put('x', 'x'); else if (z === 'asleep') g ? b.box(6, 11, 4, 1, 'x').box(14, 11, 4, 1, 'x') : b.box(4, 7, 3, 1, 'x').box(9, 7, 3, 1, 'x');
      else if (z === 'working') { const n = beat(t, 110) % (g ? 30 : 24); for (let i = 0; i < 3; i++) { const l = g ? [12, 8, 10][i] : [8, 5, 7][i], there = Math.max(0, Math.min(l, n - i * (g ? 9 : 7))); b.box(g ? 6 : 4, (g ? 7 : 4) + i * 2, there, 1, i === 1 ? 'x' : 'y'); } }
      else if (z === 'suggestion') { g ? b.box(10, 6, 3, 5, 'y').box(10, 12, 3, 2, 'y') : b.blit(Z['!'], 7, 4).blit(Z['!'], 8, 4); }
      else if (z === 'decision') { g ? b.blit(['.yyyy.', 'yy..yy', '...yy.', '..yy..', '......', '..yy..'], 9, 7) : b.blit(Z['?'], 7, 4); if (g && beat(t, 600) % 2) b.box(17, 12, 2, 1, 'x'); }
      else { const closed = m.form === 'closed', dx = Math.trunc(m.dx * (g ? 1 : .5)); g ? (closed ? b.box(7 + dx, 11, 3, 1, 'y').box(14 + dx, 11, 3, 1, 'y') : b.box(7 + dx, 7, 3, 5, 'y').box(14 + dx, 7, 3, 5, 'y')) : (closed ? b.box(4 + dx, 7, 2, 1, 'y').box(10 + dx, 7, 2, 1, 'y') : b.box(4 + dx, 4, 2, 4, 'y').box(10 + dx, 4, 2, 4, 'y')); }
    } });

  /* 6 Cube */
  add({ id: 'kubo', name: 'Kubo', kind: 'Würfel', motto: 'Aufgeräumt und neugierig: Klappt den Deckel auf, sobald ihm ein Licht aufgeht.', similar: 'Würfel sind als Technik-Symbol verbreitet, mit Augen und Deckel bleibt er eigen.',
    colors: { e: [214, '#d3d8d6'], d: [166, '#a3aeab'], c: [126, '#7f8b89'], b: [92, '#5c6766'], a: [58, '#3b4443'], y: [248, '#e4f3ec'], x: [196, '#a9cbbd'] },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 6), l0 = g ? 2 : 1, hb = g ? 10 : 7, H = g ? 9 : 6, top0 = g ? 2 : 1;
      const open = z === 'suggestion' ? 2 : z === 'hover' ? 1 : 0, dy = (z === 'success' ? hop(t, 2600) : z === 'asleep' ? 1 : Math.round(wave(t, 4400) * .7)), shake = z === 'error' ? tremble(t) : 0; b.pose(shake, dy + (open ? 1 : 0));
      const depth = x => Math.floor((x < l0 + hb ? l0 + hb - 1 - x : x - l0 - hb) / 2), floor = g ? 11 : 7;
      for (let x = l0; x < l0 + hb * 2; x++) { const d = depth(x), left = x < l0 + hb, u = floor - d; for (let y = u + 1; y <= u + H; y++) b.p(x, y, left ? (x === l0 ? 'e' : 'd') : 'b'); b.p(x, u + H, left ? 'c' : 'a'); if (open) { for (let y = top0 + d; y <= u; y++) b.p(x, y, (y === top0 + d || y === u) ? 'c' : 'y'); } }
      for (let x = l0; x < l0 + hb * 2; x++) { const d = depth(x); for (let y = top0 + d; y <= floor - d; y++) { let c = 'e'; if (z === 'working') { const q = (x < l0 + hb ? 0 : 1) + (y < (top0 + floor) / 2 ? 0 : 2), on = [0, 1, 3, 2][beat(t, 380) % 4]; c = q === on ? 'y' : 'd'; } if (!open || y - open * (g ? 2 : 1) < top0 + (floor - top0) / 2 - 1) b.p(x, y - open * (g ? 1 : 1) , open && y > floor - d - (g ? 3 : 2) ? 'y' : c); } if (!open) b.p(x, floor - d, 'e'); }
      const A = g ? [[6, 7], [16, 17]] : [[4], [11]], y0 = x => floor - depth(x) + (g ? 4 : 2) + (m.dy < 0 ? -1 : 0), v = Math.sign(m.dx);
      A.forEach((s, i) => s.forEach((x, j) => { const xx = x + v, y = y0(xx), h = g ? 3 : 2; if (m.form === 'closed') b.p(xx, y + h - 1, 'k'); else if (m.form === 'happy') { b.p(xx, y, 'k'); if (j === 0) b.p(xx - 1, y0(xx - 1) + 1, 'k'); if (j === s.length - 1) b.p(xx + 1, y0(xx + 1) + 1, 'k'); } else b.box(xx, y + (m.form === 'worried' ? 1 : 0) - (m.form === 'wide' ? 1 : 0), 1, h - (m.form === 'worried' ? 1 : 0) + (m.form === 'wide' ? 1 : 0), 'k'); }));
      if (g && m.form !== 'closed' && m.form !== 'happy') b.p(6 + v, y0(6 + v) - (m.form === 'wide' ? 1 : 0) + (m.form === 'worried' ? 1 : 0), 'y').p(16 + v, y0(16 + v) - (m.form === 'wide' ? 1 : 0) + (m.form === 'worried' ? 1 : 0), 'y');
      badge(b, z, t, g ? [19, 0] : [12, 0]);
    } });

  /* 7 Alien */
  add({ id: 'zett', name: 'Zett', kind: 'Alien', motto: 'Höflich verwundert: Findet Menschen rätselhaft und Protokolle wunderschön.', similar: 'Reddit nutzt ein Alien. Die drei Augen als Ladeanzeige sind neu.',
    colors: { b: [78, '#4a5a5e'], c: [118, '#6c8388'], d: [166, '#98b0b3'], e: [212, '#c6d8d9'], y: [248, '#eef7f6'] },
    form: { 24: padTop(4, ['......eeeeee', '....eedddddd', '...edddddddd', '..Lddddddddd', '..Lddddddddd', '..Lddddddddd', '..Mddddddddd', '...cdddddddd', '....cccccccc', '.........ccc', '..........dd', '........cddd', '.......c.ddd', '......c..ddd', '......c..ccc', '.....cc..c..', '.........c..', '........bb..']), 16: padTop(3, ['....eeee', '..eedddd', '.Ldddddd', '.Ldddddd', '.Mdddddd', '..cccccc', '.......c', '.....cdd', '....c.dd', '....c.cc', '......c.', '.....bb.']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 7), lift = z === 'suggestion' || z === 'success' ? hop(t, 3600, 1) : 0; b.pose(z === 'error' ? tremble(t) : 0, lift, z === 'decision' ? .08 : 0); b.blit(this.form[b.n]);
      if (z === 'suggestion' || z === 'hover') g ? b.box(17, 16, 2, 4, '.').p(16, 16, '.').dots([[17, 15, 'c'], [18, 14, 'c'], [19, 13 - (z === 'hover' ? beat(t, 260) % 2 : 0), 'c'], [20, 12 - (z === 'hover' ? beat(t, 260) % 2 : 0), 'd']]) : b.p(11, 11, '.').p(11, 12, '.').p(12, 10, 'c').p(13, 9, 'c');
      const X = g ? [5, 11, 17] : [3, 7, 11], on = beat(t, 300) % 4;
      X.forEach((x, i) => { const n = { ...m }; if (z === 'working') { n.form = i === on ? 'wide' : 'open'; n.dx = 0; n.dy = 0; if (i !== on) { b.box(x, g ? 8 : 6, 2, 1, 'k'); return; } } if (z === 'idle' && m.form === 'closed') n.form = beat(t, 43) % 3 === i ? 'closed' : 'open'; eye(b, [x, g ? 7 : 5], 2, g ? 3 : 2, n, 'k', { shine: g ? 'y' : 0, left: i === 0, brow: 'c', reach: g ? 1 : .5 }); });
      badge(b, z, t, g ? [z === 'suggestion' ? 21 : 20, 0] : [12, 0]);
    } });

  /* 8 Penguin */
  add({ id: 'frack', name: 'Frack', kind: 'Pinguin', motto: 'Diskret wie ein guter Butler: Reicht dir die Notiz und tritt wieder zurück.', similar: 'Pinguin plus Terminal heißt für viele sofort Linux.',
    colors: { a: [34, '#22252c'], b: [80, '#4b505c'], c: [100, '#5a606e'], e: [150, '#878e9d'], f: [238, '#ece9e2'], d: [186, '#bdb9b0'], x: [156, '#ab9a7c'], y: [176, '#b0696c'], k: [13, '#0d0d0d'] },
    form: { 24: padTop(1, ['........LLLL', '......LLaaaa', '.....Laaaaaa', '.....Lafffaa', '.....Lfffffa', '.....Lfffffa', '.....Lffffff', '.....Lffffff', '......Laffff', '.......Laaaa', '......Laaaaa', '.....Laaaaaa', '....Laaaffff', '....Laafffff', '...LaLafffff', '...LaLafffff', '...LaLafffff', '....LLaaffff', '......Laafff', '.......LLLLL', '.......xxx..']), 16: padTop(1, ['....LLLL', '...Laaaa', '...Lfffa', '...Lfffa', '...Lffff', '....Laaa', '...Laaaa', '..Laafff', '..Laffff', '.LLaffff', '.L.affff', '...Laaff', '....LLLL', '....xx..']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 8), peek = z === 'hover' ? (t % 2600 < 900 ? 1 : 0) : 0; b.pose(z === 'error' ? tremble(t) : 0, z === 'success' ? hop(t, 3000) : peek, z === 'working' ? (beat(t, 520) % 2 ? .06 : -.06) : z === 'decision' ? .07 : 0); b.blit(this.form[b.n]);
      g ? b.box(11, 8, 2, 1, 'x').box(11, 9, 2, 1, 'c').dots([[8, 10], [8, 11], [8, 12], [9, 11], [10, 11], [9, 10], [9, 12], [15, 10], [15, 11], [15, 12], [14, 11], [13, 11], [14, 10], [14, 12]], 'y').box(11, 11, 2, 1, 'f') : b.box(7, 5, 2, 1, 'x').dots([[5, 7], [6, 7], [9, 7], [10, 7]], 'y').box(7, 7, 2, 1, 'd');
      g ? pair(b, [7, 5], [15, 5], 2, 2, m, 'k', { reach: .5 }) : pair(b, [5, 3], [10, 3], 1, 2, m, 'k');
      if (z === 'suggestion') { const h = hop(t, 4200, 1); b.still(); g ? b.box(18, 15, 3, 5, '.').dots([[18, 14, 'c'], [19, 13, 'c'], [20, 12, 'c']]).box(19, 5 + h, 5, 6, 'f').box(20, 6 + h, 3, 1, 'c').box(20, 8 + h, 3, 1, 'c').p(20, 10 + h, 'c') : b.p(14, 10, '.').p(14, 11, '.').p(13, 9, 'c').box(12, 3 + h, 4, 5, 'f').box(13, 4 + h, 2, 1, 'c').box(13, 6 + h, 2, 1, 'c'); }
      else badge(b, z, t, g ? [19, 2] : [12, 1]);
    } });

  /* 9 Abstract. Eleven crumbs that regroup depending on the state. */
  const KR = {
    figure: [[1, 1], [2, 1], [3, 1], [1, 2, 1], [2, 2], [3, 2, 1], [1, 3], [2, 3], [3, 3], [1, 4], [3, 4]],
    '!': [[2, 0, 1], [2, 1, 1], [2, 2, 1], [2, 4, 1], [2, 0, 1], [2, 1, 1], [2, 2, 1], [2, 4, 1], [2, 0, 1], [2, 1, 1], [2, 2, 1]],
    '?': [[1, 0, 1], [2, 0, 1], [3, 0, 1], [3, 1, 1], [2, 2, 1], [2, 4, 1], [1, 0, 1], [2, 0, 1], [3, 0, 1], [3, 1, 1], [2, 2, 1]],
    ok: [[4, 0, 2], [3, 1, 2], [2, 2, 2], [1, 3, 2], [0, 2, 2], [4, 0, 2], [3, 1, 2], [2, 2, 2], [1, 3, 2], [0, 2, 2], [1, 3, 2]],
    x: [[0, 0, 3], [1, 1, 3], [2, 2, 3], [3, 3, 3], [4, 4, 3], [4, 0, 3], [3, 1, 3], [1, 3, 3], [0, 4, 3], [2, 2, 3], [2, 2, 3]],
    pile: [[1, 3], [2, 3], [3, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [2, 3], [1, 4], [3, 4]]
  };
  add({ id: 'kruemel', name: 'Krümel', kind: 'Abstrakt', motto: 'Wortkarg und wandelbar: Elf Pixel, die sich zu dem zusammensetzen, was gerade zu sagen ist.', similar: 'Nicht belegt. Wird selbst zum Zeichen, deshalb auch winzig lesbar.',
    colors: { c: [120, '#7c7f93'], d: [150, '#989bb0'], y: [244, '#eceaf6'] },
    paint(b, z, t) {
      const g = b.n === 24, s = g ? 4 : 2, st = s + 1, r0 = g ? 0 : 1, m = expression(z, t, 9), ring = [[1, 0], [2, 0], [3, 0], [4, 1], [4, 2], [4, 3], [3, 4], [2, 4], [1, 4], [0, 3], [0, 2], [0, 1]];
      const goal = z === 'working' ? Array.from({ length: 11 }, (_, i) => { const q = (i + beat(t, 190)) % 12; return [...ring[q], i > 8 ? 1 : 0]; }) : z === 'suggestion' ? (t % 5200 < 3400 ? KR['!'] : KR.figure) : z === 'decision' ? (t % 5200 < 3400 ? KR['?'] : KR.figure) : z === 'success' ? KR.ok : z === 'error' ? KR.x : z === 'asleep' ? KR.pile : KR.figure;
      const from = z === 'working' || t > 360 ? goal : KR.figure, k = Math.min(1, t / 360), w = z === 'suggestion' || z === 'decision' ? t % 5200 : 9999, mix = w > 3400 && w < 3760 ? (w - 3400) / 360 : null;
      const previous = z === 'suggestion' ? KR['!'] : KR['?'];
      goal.forEach(([tx, ty, h], i) => {
        let [x, y] = from[i]; if (t <= 360 && z !== 'working') { x += (tx - x) * k; y += (ty - y) * k; } else { x = tx; y = ty; } if (mix !== null) { x = previous[i][0] + (tx - previous[i][0]) * mix; y = previous[i][1] + (ty - previous[i][1]) * mix; }
        const figure = goal === KR.figure, eyeHere = figure && h === 1; let X = Math.round(x * st) + r0, Y = Math.round(y * st) + r0;
        if (figure && z === 'hover') Y += (i < 3 ? -(g ? 1 : 0) : 0) + (i > 8 && beat(t, 260) % 2 === i % 2 ? -1 : 0); if (figure && z === 'idle' && i > 8 && t % 6100 < 160) Y -= 1;
        const c = z === 'asleep' ? 'c' : h === 2 ? 'G' : h === 3 ? 'R' : h === 1 ? 'y' : i < 3 ? 'd' : 'c';
        if (eyeHere) { b.box(X, Y, s, s, 'c'); const dx = Math.sign(m.dx) * (g ? 1 : 0); if (m.form === 'closed') b.box(X, Y + s - (g ? 2 : 1), s, 1, 'y'); else b.box(X + (g ? Math.max(0, Math.min(1, 0 + dx)) : 0), Y, g && m.dx ? 3 : s, s, 'y'); } else b.box(X, Y, s, s, c);
      });
      if (['idle', 'watching', 'hover'].includes(z)) { const x = z === 'watching' ? 2 + Math.sign(m.dx) : sequence(t, [[2600, 1], [2600, 2], [2600, 3], [2600, 2]]); b.box(x * st + r0, r0, s, s, 'd'); }
    } });

  /* 10 Mechanical companion */
  add({ id: 'tuk', name: 'Tuk', kind: 'Mechanisch', motto: 'Stur und treu: Läuft auf Federwerk, tickt leise und gibt nie auf, bevor es abgelaufen ist.', similar: 'Fernseher mit Beinen gab es schon öfter. Der Aufziehschlüssel macht ihn eigen.',
    colors: { b: [78, '#4d4a44'], c: [118, '#7b766c'], d: [164, '#a9a294'], e: [210, '#d4cec0'], k: [18, '#131614'], y: [226, '#b9d3b6'], x: [120, '#6d8a6d'] },
    form: { 24: padTop(3, ['....eeeeeeee', '...Ldddddddd', '...Ldkkkkkkk', ...Array(6).fill('...Lkkkkkkkk'), '...Ldkkkkkkk', '...Mdddddddd', '....cccccccc', '.....bbbbbbb']), 16: padTop(2, ['..eeeeee', '.Ldddddd', '.Ldkkkkk', '.Lkkkkkk', '.Lkkkkkk', '.Ldkkkkk', '.Mdddddd', '..bbbbbb']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 10), walking = z === 'working' || z === 'hover', s = walking ? beat(t, 260) % 2 : 0, lift = z === 'suggestion' || z === 'success' ? hop(t) : z === 'asleep' ? (g ? 3 : 1) : 0; b.pose(z === 'error' ? tremble(t) : 0, lift);
      const f = z === 'asleep' ? 0 : walking ? beat(t, 180) % 4 : z === 'suggestion' ? beat(t, 420) % 4 : 0;
      g ? (f % 2 ? b.p(21, 8, 'c').box(22, 6, 1, 5, 'e') : b.p(21, 8, 'c').dots([[22, 6], [23, 6], [22, 7], [23, 7], [22, 9], [23, 9], [22, 10], [23, 10], [22, 8]], 'e').p(23, 6, 'd').p(23, 10, 'd')) : b.p(15, 5, 'e').p(15, f % 2 ? 6 : 4, 'e').p(15, f % 2 ? 4 : 6, f % 2 ? '.' : 'e');
      const droopy = z === 'error' || z === 'asleep'; g ? (droopy ? b.dots([[9, 2], [8, 2], [7, 2], [14, 2], [15, 2], [16, 2]], 'c') : b.dots([[9, 2], [8, 1], [7, 0, 'e'], [14, 2], [15, 1], [16, 0, 'e']], 'c')) : (droopy ? b.p(5, 1, 'c').p(4, 1, 'c').p(10, 1, 'c').p(11, 1, 'c') : b.p(5, 1, 'c').p(4, 0, 'e').p(10, 1, 'c').p(11, 0, 'e'));
      b.blit(this.form[b.n]);
      if (z !== 'asleep') { const B = g ? [5, 9, 14, 18] : [4, 11]; B.forEach((x, i) => { const h = s === i % 2 && walking ? -1 : 0, a = i < B.length / 2 ? -1 : 1; g ? b.p(x, 16, 'c').p(x + (i % 3 ? 0 : a), 17, 'c').p(x + (i % 3 ? 0 : a), 18 + h, 'c').box(x + (i % 3 ? 0 : a) - (a < 0 ? 1 : 0), 19 + h, 2, 1, 'd') : b.p(x, 10, 'c').p(x, 11 + h, 'c').box(x - (a < 0 ? 1 : 0), 12 + h, 2, 1, 'd'); }); }
      if (z === 'asleep') g ? b.box(11, 8, 2, 1, 'x') : b.box(7, 6, 2, 1, 'x');
      else if (z === 'suggestion' && t % 3200 < 1900) g ? b.blit(['yy', 'yy', 'yy', '..', 'yy'], 11, 6) : b.box(7, 4, 2, 2, 'y').box(7, 7, 2, 1, 'y');
      else { g ? pair(b, [7, 6], [15, 6], 2, 2, m, 'y') : pair(b, [4, 5], [10, 5], 2, 2, m, 'y'); if (g) { if (z === 'working') for (let x = 0; x < 10; x++) b.p(7 + x, 10 + Math.round(Math.sin((x + beat(t, 90)) * 1.1)), 'x'); else if (z === 'success') b.box(11, 10, 2, 1, 'y').p(10, 9, 'y').p(13, 9, 'y'); else if (z === 'error') b.box(11, 9, 2, 1, 'y').p(10, 10, 'y').p(13, 10, 'y'); else b.box(11, 10, 2, 1, 'x'); } }
      if (z === 'decision' || z === 'error') badge(b, z, t, g ? [20, 0] : [13, 0]);
    } });

  /* 11 Fox */
  add({ id: 'kiri', name: 'Kiri', kind: 'Japanischer Fuchs', motto: 'Klug und verschmitzt: Hält die Augen halb geschlossen und kennt die Antwort meistens schon.', similar: 'Beim Fuchs denken viele an Firefox. Die Schweife als Fortschritt sind japanisch und neu.',
    colors: { L: [122, '#8d6b5c'], d: [198, '#d0b29d'], e: [210, '#dcc6b5'], f: [242, '#f3ece3'], c: [134, '#a07f6c'], x: [120, '#a4564c'], k: [16, '#191214'] },
    form: {
      24: { full: padTop(1, ['...L.........L', '...LL.......LL', '...LxL.....LxL', '...LxxLLLLLxxL', '...LdddddddddL', '..LdddddddddddL', '..LdddddddddddL', '..LdddddddddddL', '..LffdddddddffL', '..LfffdddddfffL', '...LfffffffffL', '....LLfffffLL', '......LLLLL', '.....LdfffdL', '.....LdfffdL', '....LddfffddL', '....LddfffddL', '....LdddfdddL', '....LdddddddL', '....LddLdLddL', '....LffLdLffL', '.....LL...LL']) },
      16: { full: padTop(1, ['..L....L', '..LL..LL', '..LxLLxL', '..LddddL', '.LddddddL', '.LddddddL', '.LffddffL', '..LffffL', '...LLLL', '..LdffdL', '..LdffdL', '..LddddL', '..LdLLdL', '...L..L']) } },
    tail: { 24: ['.....ff', '....ffff', '...efffff', '...eefffe', '...eeefee', '...deeeee', '...ddeeed', '....ddedd', '....dddd', '...dddd', '..dddd', '.dddd', 'ddddc', 'dddc', 'ddc', 'dc'], 16: ['...ff', '..efff', '..eeff', '..deee', '...ddd', '...ddd', '..ddd', '.ddc', 'ddc', 'dc'] },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 11), lift = z === 'suggestion' ? hop(t, 4200, 1) : 0, closed = ['idle', 'working', 'asleep', 'success'].includes(z);
      const swing = z === 'asleep' ? 0 : wave(t, z === 'working' ? 1300 : 4600) * 1.5, N = z === 'success' ? (t < 300 ? 1 : t < 600 ? 2 : 3) : 1, S = this.tail[b.n], x0 = g ? 13 : 8, y0 = g ? (['asleep', 'suggestion', 'decision', 'error'].includes(z) ? 7 : 2) : (['asleep', 'suggestion', 'decision', 'error'].includes(z) ? 5 : 3);
      for (let i = N - 1; i >= 0; i--) S.forEach((r, j) => { const s = Math.round((swing * .9 + (N > 1 ? (i - 1) * 2.4 : 0)) * (S.length - j) / S.length); [...r].forEach((c, x) => { if (c !== '.' && y0 + j < b.n) b.p(x0 + x + s - (N > 1 ? 1 : 0), y0 + j - (i === 1 && N > 1 ? 1 : 0), i % 2 ? 'c' : c); }); });
      b.pose(z === 'error' ? tremble(t) : 0, lift + (z === 'asleep' ? 1 : 0), z === 'decision' ? -.06 : 0); b.blit(this.form[b.n]);
      if (g) {
        b.p(8, 5, 'x').p(8, 6, 'x').p(8, 11, 'k').p(8, 12, 'L');
        const o = z === 'success' ? -1 : 0;
        if (closed && z !== 'asleep') { b.dots([[5, 8 + o], [6, 7 + o], [7, 8 + o], [9, 8 + o], [10, 7 + o], [11, 8 + o]], 'k'); if ((z === 'working' && beat(t, 1400) % 3 === 1) || (z === 'idle' && t % 7200 > 6100)) b.box(9, 7, 3, 2, 'd').box(10, 7, 2, 2, 'k').p(10, 7, 'f'); }
        else if (z === 'asleep') b.dots([[5, 7], [6, 8], [7, 8], [9, 8], [10, 8], [11, 7]], 'k');
        else if (m.form === 'closed') b.box(5, 8, 2, 1, 'k').box(10, 8, 2, 1, 'k'); else { const v = Math.sign(m.dx), w = m.form === 'wide' ? 1 : 0, h = m.dy < 0 ? -1 : 0; b.box(5 + v, 7 - w + h, 2, 2 + w, 'k').box(10 + v, 7 - w + h, 2, 2 + w, 'k').p(5 + v, 7 - w + h, 'f').p(10 + v, 7 - w + h, 'f'); if (m.form === 'worried') b.p(4, 6, 'L').p(5, 5, 'L').p(12, 6, 'L').p(11, 5, 'L'); }
      } else { const l = y => b.box(2, y, 2, 1, 'k').box(6, y, 2, 1, 'k'); if (z === 'success') b.dots([[2, 6], [3, 5], [6, 5], [7, 6]], 'k'); else if (closed || m.form === 'closed') l(6); else b.box(3, 5, 1, 2, 'k').box(6, 5, 1, 2, 'k'); }
      if (z !== 'success') badge(b, z, t, g ? [17, 0] : [11, 0]);
    } });

  /* 12 Lantern: our own idea */
  add({ id: 'glim', name: 'Glim', kind: 'Eigene Idee: Nachtwächter', motto: 'Wacht, während du arbeitest: Ein kleines Licht in einer Laterne, das heller wird, wenn es etwas zu zeigen gibt.', similar: 'Nicht belegt. Helligkeit ist hier die Nachricht, genau wie in der App.',
    colors: { a: [27, '#1a1e24'], b: [80, '#4b5260'], c: [116, '#6d7687'], d: [166, '#9fa8b8'], e: [212, '#cbd6e6'], f: [246, '#f2f6fc'], g: [170, '#93a8c4'], h: [52, '#2b3442'] },
    form: { 24: ['.........ddd', '........d...', '........d...', '.......ccccc', '......eddddd', '.....Mcccccc', ...Array(11).fill('......Maaaaa'), '.....Mcccccc', '......eddddd', '.......bbbbb', '.......b....'], 16: ['......dd', '.....d..', '....cccc', '...edddd', ...Array(8).fill('...Maaaa'), '...edddd', '....cccc', '....b...'] },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 12), pend = z === 'error' ? tremble(t) : 0, lift = z === 'suggestion' || z === 'hover' ? hop(t, 4000, 1) : 0; b.pose(pend, lift); b.blit(this.form[b.n]);
      const brightness = { suggestion: 2, hover: 1, success: 2, asleep: -2, error: -1 }[z] || 0, flicker = beat(t, { error: 110, working: 170, suggestion: 380, success: 380 }[z] || 1700) % 2, H = (g ? 9 : 6) + (g ? (brightness > 0 ? 1 : brightness) : Math.sign(brightness)) + (z === 'working' ? beat(t, 340) % 2 : 0), yb = g ? 16 : 11, cx = g ? 11.5 : 7.5;
      if (brightness > 0) { const r = g ? 11 + brightness : 7; for (let y = 0; y < b.n; y++) for (let x = 0; x < b.n; x++) { const d = Math.hypot(x - cx, (y - (g ? 11 : 8)) * 1.05); if (d < r && d > (g ? 6 : 4) && (x + y * 2) % 4 === 0 && !b.d[y * b.n + x]) b.d[y * b.n + x] = 'h'; } }
      if (z === 'asleep') { g ? b.box(10, 15, 4, 2, 'b').box(11, 15, 2, 1, beat(t, 1400) % 2 ? 'c' : 'g') : b.box(7, 11, 2, 1, beat(t, 1400) % 2 ? 'c' : 'g'); }
      else {
        for (let j = 0; j < H; j++) { const y = yb - j, v = j / (H - 1 || 1), br = g ? [3, 4, 4, 4, 4, 3, 3, 2, 1, 1][Math.min(9, Math.round(v * 9))] : [2, 3, 3, 2, 1][Math.min(4, Math.round(v * 4))], tilt = v > .65 ? (flicker ? 1 : 0) - (v > .85 && !flicker ? 1 : 0) : 0; for (let x = -br; x < br; x++) { const edge = x === -br || x === br - 1; b.p(Math.ceil(cx) + x + tilt, y, j === 0 ? 'g' : edge ? (x < 0 ? 'e' : 'g') : 'f'); } }
        const a = { ...m, dx: Math.sign(m.dx), dy: 0 }; g ? pair(b, [10, 13], [13, 13], 1, 2, a, 'k', { reach: 1 }) : pair(b, [6, 9], [9, 9], 1, 2, { ...a, form: a.form === 'happy' ? 'happy' : a.form === 'closed' ? 'closed' : 'open' }, 'k', { reach: 0 });
      }
      if (z === 'working') { const r = beat(t, 200) % 5; g ? b.p(9 + (r * 3) % 6, 9 - r % 3, 'e') : 0; }
      if (z !== 'asleep') badge(b, z, t, g ? [19, 2] : [12, 1]); else badge(b, z, t, g ? [19, 3] : [12, 2]);
    } });

  /* 13 Peeker */
  add({ id: 'luks', name: 'Luks', kind: 'Der über die Kante schaut', motto: 'Schüchtern, aber aufmerksam: Lugt über den Rand und taucht nur ganz auf, wenn es sich lohnt.', similar: 'Das Über-die-Mauer-Schauen kennt man als Kritzelei. Als App-Symbol schwächer, in der Leiste stark.',
    colors: { b: [84, '#505a50'], c: [122, '#77857a'], d: [164, '#9dac9f'], e: [208, '#c9d4c9'], w: [246, '#f4f5ef'], k: [14, '#101210'] },
    form: { 24: padTop(0, ['........eeee', '......eedddd', '.....edddddd', '....eddddddd', ...Array(14).fill('....Lddddddd')]), 16: padTop(0, ['.....eee', '...edddd', '..eddddd', ...Array(10).fill('..Lddddd')]) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 13), K = g ? 18 : 12, idle = g ? 7 : 5, up = { idle: 0, working: 0, watching: 1, suggestion: g ? 4 : 2, decision: g ? 2 : 1, success: g ? 4 : 2, error: g ? -3 : -2, asleep: g ? -8 : -5, hover: g ? 3 : 2 }[z];
      const k = Math.min(1, t / 260), drop = z === 'idle' && t % 9000 > 7600 ? (g ? -2 : -1) : 0, y0 = Math.round(idle - up * k - drop + (z === 'suggestion' || z === 'success' ? -hop(t, 3600, 1) * .5 : 0)), tx = z === 'watching' ? Math.sign(m.dx) * (g ? 2 : 1) : 0;
      const put = (x, y, c) => { if (y < K) b.p(x, y, c); };
      this.form[b.n].forEach((r, j) => [...r].forEach((c, x) => { if (c !== '.') put(x + tx, y0 + j, c); }));
      (g ? [[11, -1], [12, -2], [13, -3], [12, -1], [10, -1], [9, -2]] : [[7, -1], [8, -2], [9, -2]]).forEach(([x, y]) => put(x + tx, y0 + y, 'd'));
      const A = g ? [6, 14] : [4, 9], s = g ? 4 : 3, ya = y0 + (g ? 4 : 3);
      A.forEach((x, i) => { x += tx; if (m.form === 'closed' || z === 'asleep') for (let q = 0; q < s; q++) put(x + q, ya + s - 2, 'b'); else if (m.form === 'happy') (g ? [[0, 2], [0, 1], [1, 0], [2, 0], [3, 1], [3, 2]] : [[0, 1], [1, 0], [2, 1]]).forEach(([q, w]) => put(x + q, ya + w, 'k')); else { for (let j = 0; j < s; j++) for (let q = 0; q < s; q++) if (!(g && (q === 0 || q === s - 1) && (j === 0 || j === s - 1))) put(x + q, ya + j, 'w'); const p = g ? 2 : 1, gx = g ? 1 + Math.sign(m.dx) : 1 + Math.sign(m.dx), gy = g ? (m.dy > 0 ? 2 : m.dy < 0 ? 0 : 1) : (m.dy < 0 ? 0 : 1); for (let j = 0; j < p; j++) for (let q = 0; q < p; q++) put(x + gx + q, ya + gy + j, 'k'); } });
      b.box(0, K, b.n, 1, 'c'); if (g) b.box(0, K + 1, b.n, 1, 'b');
      const hand = (x, h) => g ? b.box(x, K - 1 + h, 1, 3, 'e').box(x + 2, K - 1 + h, 1, 3, 'e').box(x, K - 2 + h, 3, 1, 'd') : b.box(x, K - 1 + h, 2, 2, 'e');
      if (z !== 'asleep') { hand(g ? 1 : 0, 0); if (z === 'hover' || z === 'suggestion') { const w = beat(t, 260) % 2; g ? b.dots([[19, 13], [20, 12], [20, 11], [21, 10]], 'd').box(20 + w, 8, 2, 2, 'e') : b.box(14, 5 - w, 2, 2, 'e').box(14, 7 - w, 1, 5 + w, 'd'); } else hand(g ? 20 : 14, 0); }
      if (z !== 'hover') badge(b, z, t, g ? [z === 'suggestion' ? 20 : 19, z === 'suggestion' ? 1 : 3] : [13, 0]);
    } });

  /* 14 Moth */
  add({ id: 'motte', name: 'Motte', kind: 'Nachtfalter', motto: 'Still und hartnäckig: Findet im Dunkeln jeden Fehler, so wie 1947 der erste echte Bug eine Motte war.', similar: 'Nicht belegt, und jeder Entwickler kennt die Geschichte. Starke Form für ein App-Symbol.',
    colors: { b: [86, '#5d5563'], c: [124, '#857a8a'], d: [172, '#b3a8b5'], e: [216, '#ddd5da'], f: [244, '#f3eff0'], k: [14, '#131014'] },
    form: { 24: padTop(4, ['.dd.......ee', '.dcdd....dee', '.dcccdd.dcee', '.dcccccdccee', '.dccccccccee', '..dcccccccee', '..dcccccccde', '...dcccccbde', '....ddcccbde', '....dbbbbbde', '...dbbbbbbde', '...dbbbbb.dd', '...dbbbb..dd', '....dbb...cd', '....dd.....c']), 16: padTop(3, ['.dd....e', '.dcdd.de', '.dccccce', '.dccccce', '..dcccce', '..ddccde', '..dbbbde', '..dbbb.d', '...dbb.d', '...dd..c']) },
    paint(b, z, t) {
      const g = b.n === 24, n = b.n, m = expression(z, t, 14), mi = n / 2, flicker = z === 'working' ? [1, .8, .55, .8][beat(t, 130) % 4] : z === 'suggestion' || z === 'success' || z === 'hover' ? (t % 2600 < 620 ? [1, .7, .5, .7, 1][beat(t % 2600, 124)] : 1) : z === 'asleep' ? .42 : z === 'error' ? .8 : t % 5200 < 200 ? .85 : 1;
      const lift = z === 'working' ? Math.round(wave(t, 1600)) : z === 'suggestion' ? hop(t, 2600, 2) : 0; b.pose(z === 'error' ? tremble(t) : 0, lift);
      this.form[n].forEach((r, y) => { for (let x = 0; x < mi; x++) { const reach = mi - 1 - x, core = g ? 2 : 1, q = reach < core ? reach : core + Math.round((reach - core) / flicker), c = r[mi - 1 - q], rr = r[mi + q]; if (c && c !== '.') b.p(x, y + (flicker < .6 && reach > core ? 1 : 0), c); if (rr && rr !== '.') b.p(n - 1 - x, y + (flicker < .6 && reach > core ? 1 : 0), reach < core ? rr : c); } });
      const droop = z === 'asleep' || z === 'error' ? 1 : 0; g ? b.dots(droop ? [[10, 3], [9, 3], [8, 4], [13, 3], [14, 3], [15, 4]] : [[10, 3], [9, 2], [8, 1], [7, 1], [6, 0], [9, 1], [13, 3], [14, 2], [15, 1], [16, 1], [17, 0], [14, 1]], 'd') : b.dots(droop ? [[6, 2], [5, 2], [9, 2], [10, 2]] : [[6, 2], [5, 1], [4, 0], [9, 2], [10, 1], [11, 0]], 'd');
      g ? b.p(10, 5, 'k').p(13, 5, 'k') : 0;
      if (flicker > .75) { const X = g ? [4, 16] : [3, 11], y = g ? 7 : 5; X.forEach((x, i) => { x += flicker < 1 ? (i ? -1 : 1) : 0; const s = g ? 4 : 2; if (m.form === 'closed') return b.box(x, y + (g ? 2 : 1), s, 1, 'f'); if (m.form === 'happy') return g ? b.dots([[x, y + 2], [x, y + 1], [x + 1, y], [x + 2, y], [x + 3, y + 1], [x + 3, y + 2]], 'f') : b.box(x, y, 2, 1, 'f'); g ? b.box(x + 1, y, 2, 4, 'f').box(x, y + 1, 4, 2, 'f') : b.box(x, y, 2, 2, 'f'); const wide = m.form === 'wide' && g; if (g) { const dx = Math.sign(m.dx), dy = m.dy < 0 ? -1 : 0; wide ? b.box(x + 1, y + 1, 2, 2, 'k').p(x + 1, y + 1, 'f') : m.form === 'worried' ? b.box(x + 1, y + 2, 2, 1, 'k').box(x, y, 4, 1, 'c') : b.box(x + 1 + dx, y + 1 + dy, 2, 2, 'k'); } else b.p(x + (m.dx > 0 ? 1 : m.dx < 0 ? 0 : i ? 0 : 1), y + 1, 'k'); }); }
      badge(b, z, t, g ? [z === 'asleep' ? 18 : 20, z === 'asleep' ? 2 : 0] : [12, 0]);
    } });

  /* 15 Daruma */
  add({ id: 'daru', name: 'Daru', kind: 'Daruma', motto: 'Unbeirrbar: Fällt er um, steht er wieder auf, und das zweite Auge bekommt er erst, wenn das Ziel erreicht ist.', similar: 'Daruma ist ein altes japanisches Motiv ohne Markenbindung. In Entwickler-Werkzeugen selten.',
    colors: { b: [72, '#5c332f'], c: [126, '#9c564f'], d: [158, '#b3736a'], e: [188, '#c98f85'], f: [236, '#ebe2d3'], g: [196, '#cbbfab'], k: [16, '#1a1414'], x: [178, '#c0b48f'] },
    form: { 24: padTop(2, ['........eeee', '......eecccc', '.....ecccccc', '....eccccccc', '...Lcccccccc', '...Lcccccccc', '..Lcccffffff', '..Lccfffffff', '..Lcffffffff', '..Lcffffffff', '..Lccfffffff', '..Lccfffffff', '..Lcccffffff', '..Lccccccfff', '..Lccccccccc', '...Lcccccccc', '...Mcccccccc', '....bccccccc', '.....bbccccc', '.......bbbbb']), 16: padTop(1, ['.....eee', '...eeccc', '..eccccc', '.Lccffff', '.Lcfffff', '.Lcfffff', '.Lcfffff', '.Lccffff', '.Lcccccc', '.Lcccccc', '..Mccccc', '..bccccc', '...bbccc', '.....bbb']) },
    paint(b, z, t) {
      const g = b.n === 24, m = expression(z, t, 15), r = t % 4600, n = z === 'suggestion' ? (r < 1100 ? [.16, .06, -.12, -.05, .07, 0][beat(r, 184)] : 0) : z === 'hover' ? (t < 900 ? [.1, 0, -.1, 0, .05][beat(t, 180)] : 0) : z === 'working' ? wave(t, 2400) * .09 : z === 'error' ? (t < 260 ? .12 : .24) : z === 'decision' ? -.09 : 0, lift = z === 'success' ? hop(t, 3200, 1) : 0;
      b.pose(0, lift, n, g ? 21 : 14); b.blit(this.form[b.n]);
      if (g) b.dots([[11, 17], [12, 17], [11, 18], [12, 18], [11, 19], [12, 19], [8, 17], [8, 18], [15, 17], [15, 18], [9, 19], [14, 19]], 'x'); else b.dots([[7, 11], [8, 11], [7, 12], [8, 12]], 'x');
      const second = z === 'success' && t > 420, eyes = g ? [[6, 9], [14, 9]] : [[4, 5], [10, 5]];
      if (g) { const s = z === 'error' ? 1 : 0; b.dots(s ? [[5, 8], [6, 7], [7, 7], [8, 6], [9, 6], [18, 8], [17, 7], [16, 7], [15, 6], [14, 6]] : [[5, 7], [6, 6], [7, 6], [8, 6], [9, 7], [6, 7], [7, 7], [8, 7], [18, 7], [17, 6], [16, 6], [15, 6], [14, 7], [17, 7], [16, 7], [15, 7]], 'k'); }
      eyes.forEach(([x, y], i) => {
        const full = i === 1 || second;
        if (g) { if (m.form === 'closed') return b.box(x, y + 2, 4, 1, 'k'); if (m.form === 'happy') return b.dots([[x, y + 2], [x, y + 1], [x + 1, y], [x + 2, y], [x + 3, y + 1], [x + 3, y + 2]], 'k'); b.box(x + 1, y, 2, 4, 'g').box(x, y + 1, 4, 2, 'g').box(x + 1, y + 1, 2, 2, 'f'); if (full) { const dx = Math.sign(m.dx), dy = m.dy < 0 ? -1 : m.dy > 0 ? 1 : 0; b.box(x + 1 + dx, y + 1 + dy, 2, 2, 'k'); if (m.form === 'wide') b.box(x + 1, y, 2, 4, 'k').box(x, y + 1, 4, 2, 'k').p(x + 1, y + 1, 'f'); } }
        else { if (m.form === 'closed' || m.form === 'happy') return b.box(x, y + (m.form === 'closed' ? 1 : 0), 2, 1, 'k'); full ? b.box(x + (z === 'watching' ? Math.sign(m.dx) : 0), y, 2, 2, 'k') : b.box(x, y, 2, 2, 'g'); }
      });
      if (z === 'success') { if (t <= 420 && g) b.box(8, 10, 1, 1, 'k'); if (g && t > 420) { b.box(6, 10, 4, 2, 'k').box(7, 9, 2, 4, 'k').p(7, 10, 'f').box(14, 10, 4, 2, 'k').box(15, 9, 2, 4, 'k').p(15, 10, 'f'); } else if (!g) b.box(4, 5, 2, 2, t > 420 ? 'k' : 'g').box(10, 5, 2, 2, 'k'); }
      if (g) { b.box(11, 12, 2, 1, 'g'); z === 'error' ? b.box(10, 14, 4, 1, 'k').p(9, 15, 'f') : z === 'success' || z === 'hover' ? b.box(11, 14, 2, 1, 'k').p(10, 13, 'k').p(13, 13, 'k') : b.box(10, 14, 4, 1, 'k'); }
      badge(b, z, t, g ? [20, 0] : [13, 0]);
    } });

  /* ---------- Output ---------- */
  const rgb = (w, colored) => colored ? [1, 3, 5].map(i => parseInt(w[1].slice(i, i + 2), 16)) : [w[0], w[0], w[0]];
  function render(id, z, t, n) { const a = L.find(x => x.id === id), b = new Sprite(n); a.paint(b, z, Math.max(0, t)); return b; }
  function draw(cv, id, z, t, n, colored) {
    const a = L.find(x => x.id === id), b = render(id, z, t, n), f = { ...BASE_COLORS, ...a.colors }, brightness = z === 'asleep' ? .72 : 1; if (cv.width !== n) cv.width = cv.height = n;
    const key = b.d.join('') + colored + z + n + id; if (cv._k === key) return; cv._k = key; const g = cv.getContext('2d'), im = g.createImageData(n, n);
    b.d.forEach((c, i) => { if (!c) return; const w = f[c]; if (!w) throw new Error(`${id}: Farbe ${c} fehlt`); im.data.set([...rgb(w, colored).map(v => v * brightness), 255], i * 4); }); g.putImageData(im, 0, 0);
  }
  /* Picks the drawing and an integer magnification so that every pixel hits whole device pixels */
  function bestFit(size, dpr = devicePixelRatio || 1) {
    let best; for (const n of [24, 16]) for (let k = 1; k < 17; k++) { const px = n * k / dpr, f = Math.abs(px - size) + (size === 16 && n === 24 ? .5 : 0) + (size > 16 && n === 16 ? .25 : 0) + (size > 40 && n === 16 ? 99 : 0); if (!best || f < best.f) best = { n, px, f }; } return best;
  }
  window.AVATARS = { list: L, states: AVATAR_STATES, draw, render, bestFit };
})();

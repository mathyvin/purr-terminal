'use strict';
/* Pixel icons, 12 x 12. f: gray value and color per letter. a: frames of the short motion as [x, y, letter].
   There is motion only when a state changes and on hover. After that everything is still. */
const PIXEL_ICONS = {
  logo: { p: ['............', '............', '.ww.........', '..ww........', '...ww.......', '....ww......', '...ww.......', '..ww........', '.ww...wwwww.', '......wwwww.', '............', '............'], f: { w: [229, '#e5e5e5'] } },
  torii: { p: ['T..........T', 'TTTTTTTTTTTT', '.tttttttttt.', '..T......T..', '..T......T..', '.TTTTTTTTTT.', '..t......t..', '..t..oo..t..', '..t..oo..t..', '..t......t..', '..t......t..', '.kkk....kkk.'],
    f: { T: [236, '#d9604e'], t: [182, '#b94d3e'], o: [120, '#d8a25a'], k: [104, '#666666'], O: [250, '#f0c070'] },
    a: [[[5, 7, '.'], [6, 7, '.'], [5, 8, '.'], [6, 8, '.'], [5, 10, 'o'], [6, 10, 'o']], [[5, 7, '.'], [6, 7, '.'], [5, 9, 'o'], [6, 9, 'o']], [[5, 9, 'o'], [6, 9, 'o']], [[5, 7, 'O'], [6, 7, 'O'], [5, 8, 'O'], [6, 8, 'O']], [[5, 7, 'O'], [6, 7, 'O'], [5, 8, 'O'], [6, 8, 'O']]] },
  chip: { p: ['...p.pp.p...', '..cccccccc..', '.cddddddddc.', 'pcd......dcp', '.cd.yyyy.dc.', 'pcd.y..y.dcp', 'pcd.y..y.dcp', '.cd.yyyy.dc.', 'pcd......dcp', '.cddddddddc.', '..cccccccc..', '...p.pp.p...'],
    f: { p: [132, '#a8965a'], c: [188, '#459783'], d: [66, '#1f4038'], y: [242, '#a5e8d5'] },
    a: [[[5, 5, 'y']], [[5, 5, 'y'], [6, 5, 'y']], [[5, 5, 'y'], [6, 5, 'y'], [6, 6, 'y']], [[5, 5, 'y'], [6, 5, 'y'], [6, 6, 'y'], [5, 6, 'y']], [[5, 5, 'y'], [6, 5, 'y'], [6, 6, 'y'], [5, 6, 'y']]] },
  block: { p: ['.....gg.....', '...gggggg...', '.gggggggggg.', 'GggggggggggH', 'GGGggggggHHH', 'lGGGGggHHHHr', 'lllGGGHHHrrr', 'llmllGHrrrrr', 'llllllrrnrrr', '.llmllrrrrr.', '...lllrrr...', '.....lr.....'],
    f: { g: [232, '#8cbd67'], G: [176, '#67994e'], H: [142, '#527d3e'], l: [122, '#8a6845'], m: [156, '#a37e56'], r: [82, '#5f4632'], n: [112, '#7a5a44'], w: [255, '#c4e6a4'] },
    a: [[[5, 0, 'w'], [4, 1, 'w'], [3, 1, 'w'], [2, 2, 'w']], [[6, 1, 'w'], [5, 2, 'w'], [4, 3, 'w'], [3, 3, 'w']], [[8, 2, 'w'], [7, 3, 'w'], [6, 4, 'w'], [5, 4, 'w']], [[10, 3, 'w'], [8, 4, 'w'], [9, 3, 'w']]] },
  console: { p: ['ffffffffffff', 'fdfdffffffff', 'ffffffffffff', 'fddddddddddf', 'fdwwdddddddf', 'fddwwddddddf', 'fdddwwdddddf', 'fddwwddddddf', 'fdwwdwwwwddf', 'fddddddddddf', 'fddddddddddf', 'ffffffffffff'],
    f: { f: [150, '#7d8d99'], d: [38, '#1d252b'], w: [242, '#a9d7f2'] },
    a: [[[5, 8, 'd'], [6, 8, 'd'], [7, 8, 'd'], [8, 8, 'd']], [[6, 8, 'd'], [7, 8, 'd'], [8, 8, 'd']], [[7, 8, 'd'], [8, 8, 'd']], [[8, 8, 'd']], []] },
  weather: { p: ['............', '....wwww....', '...wwwwww...', '.wwwwwwwwww.', 'wwwwwwwwwwww', 'wwwwwwwwwwww', '.ssssssssss.', '............', '..r..r..r...', '.r..r..r....', '....r..r..r.', '...r..r..r..'],
    f: { w: [228, '#d6e2ea'], s: [160, '#9aafbd'], r: [140, '#6ba3cf'] },
    a: [[[2, 8, '.'], [5, 8, '.'], [8, 8, '.'], [1, 9, '.'], [4, 9, '.'], [7, 9, '.']], [[4, 10, '.'], [7, 10, '.'], [10, 10, '.'], [3, 11, '.'], [6, 11, '.'], [9, 11, '.']], [[2, 8, '.'], [5, 8, '.'], [8, 8, '.'], [1, 9, '.'], [4, 9, '.'], [7, 9, '.']], []] },
  music: { p: ['....mmmmmmm.', '....mmmmmmm.', '....n.....n.', '....n.....n.', '....n.....n.', '....n.....n.', '....n.....n.', '..mmn...mmn.', '.mmmn..mmmn.', '.mmmm..mmmm.', '..mm....mm..', '............'],
    f: { m: [232, '#dba269'], n: [168, '#b07d4c'] }, a: 'hop' },
  book: { p: ['............', 'nnnnn..nnnnn', 'neeeenneeeen', 'nettennetten', 'neeeenneeeen', 'nettennetten', 'neeeenneeeen', 'nettennetten', 'neeeenneeeen', 'nnnnnnnnnnnn', '.....nn.....', '............'],
    f: { n: [140, '#a2614d'], e: [238, '#f0e7d3'], t: [150, '#b0a284'] }, a: [[[8, 3, 'n'], [9, 3, 'n']], [[8, 5, 'n'], [9, 5, 'n']], [[8, 7, 'n'], [9, 7, 'n']], []] },
  map: { p: ['....wwww....', '...wwwwww...', '..ww....ww..', '..ww....ww..', '..ww....ww..', '...wwwwww...', '....wwww....', '.....ww.....', '..s..ww..s..', '.ss......ss.', '.ssssssssss.', '..ssssssss..'],
    f: { w: [238, '#e07a68'], s: [124, '#6d8f66'] }, a: 'hop' },
  receipts: { p: ['.eeeeeeeeee.', '.eeeeeeeeee.', '.ettttteeee.', '.eeeeeeeeee.', '.etttteette.', '.eeeeeeeeee.', '.etttteette.', '.eeeeeeeeee.', '.eeeeeettte.', '.eeeeeeeeee.', '.ee.ee.ee.e.', '............'],
    f: { e: [226, '#ece6d8'], t: [92, '#6f6a5e'] }, a: [[[2, 4, 'e'], [3, 4, 'e'], [4, 4, 'e'], [5, 4, 'e'], [8, 4, 'e'], [9, 4, 'e'], [2, 6, 'e'], [3, 6, 'e'], [4, 6, 'e'], [5, 6, 'e'], [8, 6, 'e'], [9, 6, 'e'], [7, 8, 'e'], [8, 8, 'e'], [9, 8, 'e']], [[2, 6, 'e'], [3, 6, 'e'], [4, 6, 'e'], [5, 6, 'e'], [8, 6, 'e'], [9, 6, 'e'], [7, 8, 'e'], [8, 8, 'e'], [9, 8, 'e']], [[7, 8, 'e'], [8, 8, 'e'], [9, 8, 'e']], []] },
  camera: { p: ['............', 'cccccccc....', 'cddddddc..cc', 'cd.rr.dc.ccc', 'cdrrrrdccccc', 'cdrrrrdccccc', 'cd.rr.dc.ccc', 'cddddddc..cc', 'cccccccc....', '..ss.ss.....', '.ss...ss....', '............'],
    f: { c: [192, '#8f9aa6'], d: [58, '#2a3036'], r: [150, '#b85c55'], R: [248, '#ff8d82'], s: [116, '#6d747c'] },
    a: [[[3, 4, 'R'], [4, 4, 'R'], [3, 5, 'R'], [4, 5, 'R']], [], [[3, 4, 'R'], [4, 4, 'R'], [3, 5, 'R'], [4, 5, 'R']], []] },
  ring: { p: ['....wwww....', '...wWWWWw...', '....wWWw....', '.....ww.....', '...gggggg...', '..gg....GG..', '.gg......GG.', '.g........G.', '.g........G.', '.gg......GG.', '..gg....GG..', '...gGGGGG...'],
    f: { w: [244, '#bfe9f5'], W: [196, '#7fc4dc'], g: [228, '#e8c25a'], G: [158, '#b8903a'] }, a: 'hop' },
  bowl: { p: ['..s...s.....', '...s...s....', '..s...s..s..', '..yyggyyyy..', '.yygyyyggyy.', 'wwwwwwwwwwww', '.bbbbbbbbbb.', '.bbbbbbbbbd.', '.bbbbbbbbdd.', '..bbbbbbdd..', '...bbbddd...', '....dddd....'],
    f: { s: [150, '#cfd8dc'], y: [226, '#e8c26a'], g: [176, '#7ab36a'], w: [236, '#ece6d8'], b: [146, '#c26a4a'], d: [96, '#9a4f37'] }, a: 'hop' },
  chart: { p: ['............', '.a..........', '.a.......gg.', '.a.......gg.', '.a.......gg.', '.a....hh.gg.', '.a....hh.gg.', '.a.bb.hh.gg.', '.a.bb.hh.gg.', '.a.bb.hh.gg.', '.aaaaaaaaaa.', '............'],
    f: { a: [120, '#8a8a8a'], b: [140, '#4f8f5c'], h: [186, '#6ab07a'], g: [236, '#8fe0a0'] }, a: 'hop' },
  robot: { p: ['.....rr.....', '.....dd.....', '..cccccccc..', '..cwwccwwc..', '..cwwccwwc..', '..cccccccc..', '..cddddddc..', '..cccccccc..', '....dddd....', '.cccccccccc.', 'c.cccccccc.c', '..cc....cc..'],
    f: { c: [190, '#8fa3b8'], d: [72, '#34414f'], w: [246, '#bfe8ff'], r: [150, '#d9604e'] }, a: 'hop' },
  rocket: { p: ['.....ww.....', '....wwww....', '...wwwwww...', '...wwbbww...', '...wwbbww...', '...wwwwww...', '..rwwwwwwr..', '.rrwwwwwwrr.', '.rr.wwww.rr.', '....oooo....', '....oyyo....', '.....yy.....'],
    f: { w: [236, '#e6e6ea'], b: [128, '#4f8fd0'], r: [150, '#d9604e'], o: [196, '#f0a850'], y: [246, '#ffe08a'] }, a: 'hop' },
  plant: { p: ['............', '..gg....gg..', '.gGGg..gGGg.', '.gGGGggGGGg.', '..gGGGGGGg..', '...ggGGgg...', '.....GG.....', '.....GG.....', '..pppppppp..', '...pppppp...', '...pPPPPp...', '....pppp....'],
    f: { g: [198, '#6bbf5a'], G: [140, '#3f8f3b'], p: [122, '#b0693f'], P: [88, '#8a4f2e'] }, a: 'hop' }
};

/* Own pictures (drawn by a model, checked in the main process), filled from projectIcons.custom: id -> { p: rows, f: letter -> [gray, color] } */
const CUSTOM_ICONS = {};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function toneOf(f, tone) {
  const c = [1, 3, 5].map(i => parseInt(f[1].slice(i, i + 2), 16));
  return tone === 'color' ? c : tone === 'muted' ? c.map(k => k * .4 + f[0] * .6) : [f[0], f[0], f[0]];
}
function drawPixels(cv, grid, colors, tone, opt = {}) {
  if (cv.width !== 12) cv.width = cv.height = 12;
  const g = cv.getContext('2d'), im = g.createImageData(12, 12); let n = 0;
  grid.forEach((row, y) => {
    for (let x = 0; x < 12; x++) {
      const f = colors[row[x]]; if (!f) continue;
      if (opt.upTo !== undefined && n++ >= opt.upTo) continue;
      const shift = opt.shift && (y === 5 || y === 6) ? opt.shift : 0, tx = x + shift, ty = y - (opt.lift || 0);
      if (tx < 0 || tx > 11 || ty < 0) continue;
      const shine = opt.shine !== undefined && Math.abs(x + y * .5 - opt.shine) < 1.3 ? 1.45 : 1;
      im.data.set([...toneOf(f, tone).map(k => Math.min(255, k * shine * (opt.light ?? 1))), 255], (ty * 12 + tx) * 4);
    }
  });
  g.putImageData(im, 0, 0);
}
/* Resting image per state: dimmed means asleep, shifted means error */
const RESTING = { limit: { light: .58 }, paused: { light: .58 }, ready: { light: .58 }, error: { shift: 1 } };
function drawIcon(cv, icon, z, tone, opt = {}) {
  const b = PIXEL_ICONS[icon] || CUSTOM_ICONS[icon]; if (!b) { cv.getContext('2d').clearRect(0, 0, 12, 12); return; }
  let r = b.p;
  if (opt.pixels && Array.isArray(opt.pixels)) { r = r.map(x => [...x]); opt.pixels.forEach(([x, y, c]) => r[y][x] = c); }
  drawPixels(cv, r, b.f, icon === 'logo' ? 'mono' : tone, { ...RESTING[z], ...opt });
}
/* Sequence of frames for a state */
function motionFrames(icon, z, building) {
  if (building) return Array.from({ length: 24 }, (_, i) => ({ upTo: i * 6, ms: 24 }));
  if (z === 'done') return Array.from({ length: 18 }, (_, i) => ({ shine: i, ms: 22 }));
  if (z === 'error') return [1, -1, 2, -1, 1].map(shift => ({ shift, ms: 70 }));
  if (z === 'limit' || z === 'paused') return [1, .88, .76, .66].map(light => ({ light, ms: 90 }));
  const a = (PIXEL_ICONS[icon] || CUSTOM_ICONS[icon])?.a, f = a === 'hop' || !a ? [{ lift: 0 }, { lift: 1 }, { lift: 0 }, { lift: 1 }] : a.map(b => ({ pixels: b }));
  return [...f, ...(z === 'waiting' && a !== 'hop' ? [{ lift: 1 }, { lift: 0 }] : [])].map(o => ({ ...o, ms: 110 }));
}

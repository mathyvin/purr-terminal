/* Test group: usable for as many people as possible (package 8). Runs alone with: npm test -- access
   What is checked: contrast of every text, icon and field border in every view (semi-transparent surfaces and the opacity of parents counted in, checked against read-back pixels),
   the keyboard (real Tab through the main view and every dialog, a visible mark on every stop, Esc closes and the focus goes back, a way out of the terminal),
   screen readers (the setting, one calm announcement per call, names for every control and area), Windows high contrast (forced-colors), 150 % and the narrowest window.
   Each check has a counter-test: a color made too dark, a focus mark removed, a name removed, a control pushed out of the window. */
import { say, useLanguage, launch, mkdirSync, writeFileSync, T, test, equal, check, makeState, quitApp, text, ready, command, focusPane, until, fillScreen, finish } from './shared.mjs';
import { CONTRAST, CUT } from './access-measure.mjs';
import { fileURLToPath } from 'node:url';
const here = p => fileURLToPath(new URL(p, import.meta.url)), ROOT = T + '/access', FAKE = ROOT + '/fake'; mkdirSync(FAKE, { recursive: true }); mkdirSync(ROOT + '/other', { recursive: true });
writeFileSync(FAKE + '/mode.json', JSON.stringify({ codex: { state: 'no' } })); /* Codex is there but not signed in, Claude is "not installed": the setup shows both kinds of button */
const ids = ['w1', 'w2', 'w3'], STATE = makeState(ids, { dir: 'x', r: .5, a: { id: 'w1' }, b: { dir: 'y', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } });
const a = await launch({ dataDir: ROOT + '/ud', state: STATE, env: { TERMINAL_TEST_CLAUDE: 'none', TERMINAL_TEST_CODEX: here('./fake-login.cjs'), FAKE_LOGIN_DIR: FAKE } }); await a.wait(2500); for (const id of ids) await ready(a, id);

/* ---------- Tools ---------- */
/* Pictures read back as pixels in the page (a PNG of the real screen, not a computed value) */
await a.js(`window.__img = async b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const bm = await createImageBitmap(new Blob([u], { type: 'image/png' })), c = new OffscreenCanvas(bm.width, bm.height), x = c.getContext('2d'); x.drawImage(bm, 0, 0); return { w: bm.width, h: bm.height, d: x.getImageData(0, 0, bm.width, bm.height).data }; };
  window.__diff = async (p, q, min) => { const A = await __img(p), B = await __img(q); if (A.w !== B.w || A.h !== B.h) return -1; let n = 0; for (let i = 0; i < A.d.length; i += 4) if (Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2])) >= min) n++; return n; };
  window.__stats = async p => { const A = await __img(p); let best = 0, hi = [0, 0, 0]; for (let i = 0; i < A.d.length; i += 4) { const s = A.d[i] + A.d[i + 1] + A.d[i + 2]; if (s > best) { best = s; hi = [A.d[i], A.d[i + 1], A.d[i + 2]]; } } return { corner: [A.d[0], A.d[1], A.d[2]], hi }; }; 0`);
const clipOf = (r, m = 3) => ({ x: Math.max(0, r.x - m), y: Math.max(0, r.y - m), width: r.w + 2 * m, height: r.h + 2 * m, scale: 1 });
const shot = async clip => (await a.send('Page.captureScreenshot', { format: 'png', clip })).result.data;
const rectOf = sel => a.js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
const diffOf = (p, q, min = 30) => a.js(`__diff(${JSON.stringify(p)}, ${JSON.stringify(q)}, ${min})`);
const parkMouse = () => a.mouse('mouseMoved', 3, 3, { button: 'none' });
const closeAll = () => a.js(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.querySelectorAll('[popover]:popover-open').forEach(p => p.hidePopover()); 0`);
const measure = async (root = null, extra = {}) => a.js(`(${CONTRAST})(${JSON.stringify({ root, ...extra })})`);
const cut = async root => a.js(`(${CUT})(${JSON.stringify({ root })})`);
const focusInfo = `(() => { const e = document.activeElement; if (!e || e === document.body) return null; const r = e.getBoundingClientRect(); return { label: (e.getAttribute('aria-label') || e.textContent || e.id || e.className || '').trim().slice(0, 28), tag: e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''), term: e.classList.contains('xterm-helper-textarea'), dialog: e.closest('dialog[open]')?.id || '', panel: e.closest('#observer, #settingsMenu, #layoutMenu, #iconPicker') ? 1 : 0, x: r.x, y: r.y, w: r.width, h: r.height, inside: r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight }; })()`;
/* Real Tab through a view. Every stop is looked at with the focus mark and again without it (the same picture region): fewer than MARK pixels that differ means no visible mark.
   After the second picture the stop gets the focus back with focus(), only to go on; the way there was the real key. */
const MARK = 20, STOPS = 'button, input, select, textarea, [tabindex], a[href], summary';
async function sweep({ start = null, first = false, max = 40, stopAtTerminal = true, stayIn = null, shift = false }) {
  await parkMouse(); if (start) await a.click(start); await parkMouse(); const stops = [];
  for (let i = 0; i < max; i++) {
    if (!(i === 0 && first)) await a.press('Tab', shift ? 'S' : '', 60); await a.wait(260);
    const f = await a.js(focusInfo); if (!f) { stops.push({ label: '(focus lost)', lost: true }); break; }
    if (f.term) { stops.push({ ...f, label: 'terminal' }); if (stopAtTerminal) break; }
    const A = await shot(clipOf(f)); await a.js(`window.__f = document.activeElement; window.__i = [...document.querySelectorAll(${JSON.stringify(STOPS)})].indexOf(__f); document.activeElement.blur(); 0`); await a.wait(260); const B = await shot(clipOf(f));
    f.mark = await diffOf(A, B); await a.js(`(__f.isConnected ? __f : [...document.querySelectorAll(${JSON.stringify(STOPS)})][__i]).focus({ focusVisible: true }); 0`); await a.wait(120); stops.push(f); /* a redraw during the second picture replaces the element: it is found again by its place in the order */
    if (stayIn && f.dialog !== stayIn && f.panel !== stayIn) break;
    if (stops.slice(0, -1).some(s => s.label === f.label && s.x === f.x && s.y === f.y)) break; /* round trip */
  }
  return stops;
}
const weakStops = s => s.filter(x => !x.term && (x.lost || x.mark < MARK || !x.inside)).map(x => `${x.label} (${x.tag || ''}) mark=${x.mark} inside=${x.inside}`);
const settle = () => a.wait(350);

/* The views that are looked at. open: what the user does to get there. */
const SETUP_AT = n => `openSetup().then(() => { setupGo(${n}); })`;
const VIEWS = [
  ['main view', null, 'null', ''], ['observer tips', '#observer', `observerOpen = true; observerView = 'tips'; renderAll()`, `observerOpen = false; renderAll()`], ['observer diagnosis', '#observer', `observerOpen = true; observerView = 'diagnosis'; renderAll()`, `observerOpen = false; observerView = 'tips'; renderAll()`],
  ['settings', '#settingsMenu', `document.querySelector('#settingsMenu').showPopover()`, ''], ['layout menu', '#layoutMenu', `document.querySelector('#layoutMenu').showPopover()`, ''], ['palette', '#palette', `openPalette()`, ''],
  ['new terminal', '#newDialog', `openNewDialog('w1', 'x')`, ''], ['question', '#ask', `void ask({ title: 'T', text: 'Text', yes: 'Yes', no: 'No' })`, ''], ['rename', '#renameDialog', `openRename('w1')`, ''],
  ['picture picker', '#iconPicker', `openIconPicker('w1', document.querySelector('.pane[data-id="w1"] .head-icon'))`, ''],
  ...[0, 1, 2, 3].map(n => ['setup step ' + (n + 1), '#setupDialog', SETUP_AT(n), ''])];
async function inView(v, fn) { const [, root, open] = v; await closeAll(); await a.js(`(async () => { ${open}; })()`); await settle(); if (v[0].startsWith('setup')) await a.wait(1200); try { await a.js('document.activeElement && document.activeElement.matches("input") && document.activeElement.blur(); 0'); return await fn(root); } finally { await a.js(v[3] || '0'); await closeAll(); } }
/* The same invented data as the pictures of the languages; a calm window with a card, an ended window, a window that is never asked */
const prepare = async () => { await a.js(fillScreen(ROOT + '/other')); await a.js(`panes.w2.offer = { at: Date.now() - 3e5 }; observerOpen = false; renderAll(); 0`); await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w1"] .head h2')), { button: 'none' }); await a.wait(500); };

/* ---------- Screen readers ---------- */
let URL_, TOKEN;
await test('The hook address of the first window is known (the real way a call comes in)', async () => {
  await command(a, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"');
  const m = (await text(a, 'w1')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); URL_ = m[1]; TOKEN = m[2]; check(/^http:\/\/127\.0\.0\.1:\d+\/h\/w1\/$/.test(URL_), 'shape ' + URL_);
});
const post = (e, body = {}) => fetch(URL_ + e, { method: 'POST', headers: { 'X-Terminal-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const BASH = c => ({ tool_name: 'Bash', tool_input: { command: c } });
await test('A call is announced once, calmly: its own polite region, no duration, again only for the next call, in the language of the interface', async () => {
  const r = await a.js(`(() => { const e = document.querySelector('#announce'), b = e.getBoundingClientRect(); return { live: e.getAttribute('aria-live'), role: e.getAttribute('role'), label: e.getAttribute('aria-label'), w: b.width, h: b.height, text: e.textContent, atomic: e.getAttribute('aria-atomic') }; })()`);
  equal([r.live, r.role, r.atomic, r.text], ['polite', 'status', 'true', ''], 'a calm status region, empty at first'); check(r.w <= 1 && r.h <= 1, 'not shown on the screen'); equal(r.label, say('aria.announce'), 'it has a name');
  await a.js(`window.SAID = []; new MutationObserver(() => { const t = document.querySelector('#announce').textContent; if (t) SAID.push(t); }).observe(document.querySelector('#announce'), { childList: true, characterData: true, subtree: true }); 0`);
  await post('UserPromptSubmit'); await a.wait(300); equal(await a.js('SAID.length'), 0, 'nothing is said while it works');
  await post('PermissionRequest', BASH('one')); await until(a, async () => (await a.js('SAID.length')) === 1); await a.wait(300);
  const name = await a.js('panes.w1.name'); equal(await a.js('SAID'), [say('aria.call', { name })], 'the call is said once, with the name');
  check(!/\d|min|\bh\b/.test((await a.js('SAID'))[0]), 'no duration and no progress in it');
  await post('PermissionRequest', BASH('two')); await post('PreToolUse', BASH('two')); await a.wait(2000); equal(await a.js('SAID.length'), 1, 'a second request in the same call says nothing more');
  await post('PostToolUse', BASH('one')); await post('PostToolUse', BASH('two')); await a.wait(300); equal(await a.js('panes.w1.state'), 'working', 'back to work');
  await useLanguage(a, 'de'); await post('PermissionRequest', BASH('three')); await until(a, async () => (await a.js('SAID.length')) === 2); equal((await a.js('SAID'))[1], say('aria.call', { name }, 'de'), 'the next call is said again, in German');
  await post('Interrupt'); await useLanguage(a, 'en'); await a.wait(300);
});
await test('Two windows that call at the same moment are both announced', async () => {
  equal(await a.js(`(async () => { const l = order.slice(0, 2), old = l.map(id => panes[id].state); l.forEach(id => { panes[id].state = 'waiting'; announceCall(id); }); await new Promise(r => setTimeout(r, 200)); const t = document.querySelector('#announce').textContent; l.forEach((id, i) => { panes[id].state = old[i]; }); return l.every(id => t.includes(panes[id].name)) && t.split(${JSON.stringify(say('aria.call', { name: '' }).trim())}).length === 3; })()`), true, 'both are in the text');
});
await test('Counter-test: a duration that would be announced every few seconds is not in any live region', async () => {
  const live = await a.js(`[...document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')].filter(e => e.id !== 'announce').map(e => e.id || e.className)`);
  check(live.length >= 1, 'control: the other live regions are found: ' + JSON.stringify(live));
  equal(await a.js(`[...document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')].filter(e => e.querySelector('.duration, .num') || e.closest('.state, .session, .topbar')).map(e => e.id || e.className)`), [], 'no time or counter lives in an announcing region');
});
await test('The setting "For screen readers" is off at first, switches the screen reader mode of xterm in every terminal, and is saved', async () => {
  equal(await a.js('settings.screenReader'), false, 'off at first'); equal(await a.js('Object.values(TERM).map(t => t.term.options.screenReaderMode)'), [false, false, false], 'terminals: off'); equal(await a.js('document.querySelectorAll(".xterm-accessibility").length'), 0, 'no reading layer');
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); const item = '#settingsMenu [data-toggle="screenReader"]';
  equal(await a.js(`document.querySelector(${JSON.stringify(item)}).innerText.trim()`), say('set.reader'), 'the menu has the item'); equal(await a.js(`document.querySelector(${JSON.stringify(item)}).getAttribute('aria-checked')`), 'false', 'unchecked');
  await a.js(`document.querySelector(${JSON.stringify(item)}).scrollIntoView({ block: 'center' })`); await a.wait(150); await a.click(item); await a.wait(400);
  equal(await a.js('settings.screenReader'), true, 'on'); equal(await a.js('Object.values(TERM).map(t => t.term.options.screenReaderMode)'), [true, true, true], 'terminals: on'); check((await a.js('document.querySelectorAll(".xterm-accessibility").length')) >= 3, 'every terminal has its reading layer');
  equal(await a.js(`document.querySelector(${JSON.stringify(item)}).getAttribute('aria-checked')`), 'true', 'checked'); await a.js('saveNow()'); equal((await a.js('bridge.loadState()')).settings.screenReader, true, 'saved');
  await a.click('#settingsMenu [data-toggle="screenReader"]'); await a.wait(400); equal(await a.js('Object.values(TERM).map(t => t.term.options.screenReaderMode)'), [false, false, false], 'off again'); await closeAll();
});
await test('The text field of every terminal has its own name, in the language of the interface', async () => {
  const names = () => a.js(`Object.keys(TERM).map(id => [el[id].querySelector('.xterm-helper-textarea').getAttribute('aria-label'), panes[id].name])`);
  for (const [label, name] of await names()) equal(label, say('aria.terminal', { name }), 'English'); await useLanguage(a, 'de'); for (const [label, name] of await names()) equal(label, say('aria.terminal', { name }, 'de'), 'German'); await useLanguage(a, 'en');
});

/* ---------- Names of controls and areas ---------- */
const NAMES = `(() => {
  const missing = [], text = e => [...e.childNodes].map(n => n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !n.matches('svg, canvas, [aria-hidden="true"]') ? text(n) : '').join('').trim();
  const nameOf = e => e.getAttribute('aria-label')?.trim() || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.trim()) || (e.labels && e.labels.length && e.labels[0].textContent.trim()) || text(e) || e.getAttribute('title') || '';
  let seen = 0; for (const e of document.querySelectorAll('button, [role="button"], [role="radio"], [role="menuitemcheckbox"], [role="separator"][tabindex], input:not([type="hidden"]), select, textarea, dialog[open], nav, main, aside:not([hidden]), section.pane, [role="img"]')) {
    const r = e.getBoundingClientRect(); if ((r.width < 1 && !e.matches('input')) || e.closest('[hidden], .xterm, .gone')) continue; if (e.matches('input, textarea') && e.closest('.xterm')) continue;
    seen++; if (!nameOf(e)) missing.push((e.id ? '#' + e.id : '') + e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] + ' ' + (e.dataset.cmd || e.dataset.setup || e.dataset.tipsProvider || ''));
  } return { missing, seen };
})()`;
await test('Every control and area has a name that a screen reader can say, in every view, English and German (a removed name is found)', async () => {
  await prepare(); let total = 0;
  for (const lang of ['en', 'de']) { await useLanguage(a, lang); await prepare();
    for (const v of VIEWS) await inView(v, async () => { const r = await a.js(NAMES); total += r.seen; equal(r.missing, [], `${lang} ${v[0]}: controls without a name`); }); }
  check(total > 250, 'control: many controls were looked at: ' + total);
  await closeAll(); await a.js(`document.querySelector('#topbar [data-cmd="new"]').removeAttribute('aria-label'); document.querySelector('#topbar [data-cmd="new"]').removeAttribute('data-tip'); 0`); const bad = await a.js(NAMES); check(bad.missing.some(x => x.includes('new')), 'counter-test: an icon button without its name is found: ' + JSON.stringify(bad.missing)); await a.js('renderTopbar(); 0'); equal((await a.js(NAMES)).missing, [], 'counter-test: drawn again, it is fine');
  await useLanguage(a, 'en');
});

/* ---------- Contrast ---------- */
await test('Contrast: every text 4.5:1 (locked ones 3:1), every icon and field border 3:1, in every view, English and German', async () => {
  let texts = 0, icons = 0, borders = 0;
  for (const lang of ['en', 'de']) { await useLanguage(a, lang); await prepare();
    for (const v of VIEWS) await inView(v, async root => { const r = await measure(root); texts += r.seen.text; icons += r.seen.icon; borders += r.seen.border; equal(r.out, [], `${lang} ${v[0]}`); }); }
  check(texts > 600 && icons > 150 && borders >= 4, `control: much was measured (${texts} texts, ${icons} icons, ${borders} borders)`); await useLanguage(a, 'en');
});
await test('Contrast counter-tests: a text color made too dark, a field border made too weak and a hidden placeholder are all found', async () => {
  await prepare();
  const dark = async (token, value, view, expectKind) => { await a.js(`document.documentElement.style.setProperty(${JSON.stringify(token)}, ${JSON.stringify(value)}); 0`); await a.wait(200); const r = await inView(view, r_ => measure(r_)); await a.js(`document.documentElement.style.removeProperty(${JSON.stringify(token)}); 0`); check(r.out.some(x => x.kind === expectKind), `${token} = ${value} should be found (${expectKind}): ${JSON.stringify(r.out.slice(0, 2))}`); return r.out.length; };
  check(await dark('--text-2', '#4a4a4a', VIEWS[0], 'text') > 10, 'the secondary text is used a lot');
  await dark('--line-focus', '#3a3a3a', VIEWS[2], 'border'); await dark('--text-2', '#4a4a4a', VIEWS[8], 'text'); await dark('--s-waiting', '#3a2a10', VIEWS[0], 'icon');
  equal((await inView(VIEWS[0], r => measure(r))).out, [], 'after the counter-tests the tokens are back and the view is fine');
});
/* Real pixels against the computed values: a number that nobody looks at is checked on a second way (the picture of the screen) */
await test('Contrast, second way: dimmed windows and locked rows are read back from real pixels, and the computed values agree', async () => {
  await prepare(); const expectPixel = async (sel, what) => {
    await a.js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' }); 0`); await a.wait(300); /* the pixel must be on the screen */
    const probe = await a.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), r = e.getBoundingClientRect(); const walk = []; for (let n = e; n && n.nodeType === 1; n = n.parentElement) walk.push(+getComputedStyle(n).opacity); return { x: r.x, y: r.y, w: r.width, h: r.height, color: getComputedStyle(e).color, opacity: walk.reduce((p, q) => p * q, 1) }; })()`);
    const bg = await a.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); let c = 'rgb(0,0,0)'; for (let n = e; n; n = n.parentElement) { const b = getComputedStyle(n).backgroundColor; if (!/, 0\\)|rgba\\(0, 0, 0, 0\\)/.test(b)) { c = b; break; } } return c; })()`);
    const num = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), fg = num(probe.color), back = num(bg), mixed = fg.map((v, i) => v * probe.opacity + back[i] * (1 - probe.opacity));
    const s = await a.js(`__stats(${JSON.stringify(await shot({ x: probe.x, y: probe.y, width: probe.w, height: probe.h, scale: 1 }))})`);
    for (let i = 0; i < 3; i++) { check(s.hi[i] <= mixed[i] + 3, `${what}: the brightest pixel (${s.hi}) is brighter than computed (${mixed.map(Math.round)})`); check(s.hi[i] >= mixed[i] - 70, `${what}: the brightest pixel (${s.hi}) is far darker than computed (${mixed.map(Math.round)})`); }
    return { probe, s };
  };
  const calm = await expectPixel('.pane[data-id="w2"] .offer-text', 'dimmed card (calm, .88)'); check(calm.probe.opacity < .9 && calm.probe.opacity > .8, 'control: the card is dimmed, opacity ' + calm.probe.opacity);
  await a.js(`observerOpen = true; observerView = 'diagnosis'; renderAll(); 0`); await a.wait(400);
  const locked = await expectPixel('.diag-check[aria-disabled="true"] .diag-sentence', 'locked row'); check(locked.probe.opacity < .8, 'control: the row is locked, opacity ' + locked.probe.opacity);
  await a.js(`observerOpen = false; renderAll(); 0`);
  /* the standard text of the terminal in an ended window (.7): the pixel of the real terminal against the computed value */
  await a.js(`panes.w3.alive = false; panes.w3.state = 'ready'; updatePane('w3'); TERM.w3.term.write('\\r\\n\\x1b[0mStandard text for the pixel test'); 0`); await a.wait(600);
  const term = await a.js(`(() => { const e = document.querySelector('.pane[data-id="w3"] .term'), r = e.getBoundingClientRect(), c = getComputedStyle(document.documentElement).getPropertyValue('--t-text').trim(), o = +getComputedStyle(document.querySelector('.pane[data-id="w3"] .body')).opacity; return { x: r.x, y: r.y, w: r.width, h: r.height, c, o }; })()`);
  const t = await a.js(`__stats(${JSON.stringify(await shot({ x: term.x, y: term.y, width: term.w, height: term.h, scale: 1 }))})`), want = [1, 3, 5].map(i => parseInt(term.c.slice(i, i + 2), 16) * term.o + 12 * (1 - term.o));
  check(term.o === .7, 'control: the window is ended, opacity ' + term.o); for (let i = 0; i < 3; i++) check(t.hi[i] <= want[i] + 3 && t.hi[i] >= want[i] - 40, `ended terminal: standard text pixel ${t.hi} against computed ${want.map(Math.round)}`);
  const ratio = (x, y) => { const l = c => c.map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0); const p = l(x), q = l(y); return (Math.max(p, q) + .05) / (Math.min(p, q) + .05); };
  check(ratio(want, [12, 12, 12]) >= 4.5, 'the standard text of an ended terminal is 4.5:1 or better: ' + ratio(want, [12, 12, 12]).toFixed(2));
});
await test('Contrast: the calm blinking of a running check stays readable at its dimmest point', async () => {
  await a.js(`observerOpen = true; observerView = 'diagnosis'; diagData.items.context = { state: 'running', progress: { n: 1, total: 3 } }; diagData.running = true; renderAll(); 0`); await a.wait(500);
  const n = await a.js(`(() => { const e = document.querySelector('.diag-state.running'); if (!e) return -1; const an = e.getAnimations()[0]; if (!an) return -2; an.pause(); an.currentTime = 900; return +getComputedStyle(e).opacity; })()`); check(n > 0, 'control: the running line was found and paused: ' + n);
  const r = await a.js(`(${CONTRAST})({ root: '#observer' })`); equal(r.out, [], 'running line at the dimmest point (opacity ' + n + ')'); check(n >= .75, 'the dimmest point is no darker than .75: ' + n);
  await a.js(`diagData.running = false; diagData.items.context = { state: 'waiting' }; observerOpen = false; renderAll(); 0`);
});

/* ---------- Keyboard ---------- */
const isInTerminal = () => a.js(`document.activeElement.classList.contains('xterm-helper-textarea') && document.activeElement.closest('.pane').dataset.id === active`);
await test('Keyboard: real Tab through the top bar, the list of windows and the header of a window, every stop has a visible mark, the order follows the screen', async () => {
  await prepare(); await a.js(`observerOpen = false; renderAll(); 0`); await a.wait(300);
  const s = await sweep({ start: '#topbar .count', max: 40 }); const bad = weakStops(s); equal(bad, [], 'stops without a visible mark'); check(s.length >= 6, 'control: many stops: ' + s.length);
  check(s.at(-1).term, 'the sweep ends in the terminal, where Tab belongs to the shell: ' + s.map(x => x.label + (x.mark !== undefined ? ':' + x.mark : '')).join(' | ')); const go = s.filter(x => !x.term); check(go[0].y < 60 && go.some(x => x.x < 80 && x.y > 60), 'the first stop is in the top bar and the list of windows comes after it');
  const second = await sweep({ start: '.pane[data-id="w2"] .head h2', max: 12 }); equal(weakStops(second), [], 'header of the second window'); check(second.some(x => /Split|Close|Maximize|teilen|Schlie|maxim/i.test(x.label)) , 'its buttons are reached: ' + second.map(x => x.label).join(' | '));
});
await test('Keyboard counter-test: with the focus mark removed every stop is reported', async () => {
  await a.js(`window.__nofocus = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '*:focus-visible, *:focus { outline: none !important; box-shadow: none !important; } *:hover { background: none !important }' })); 0`);
  const s = await sweep({ start: '#topbar .count', max: 6 }); const bad = weakStops(s); await a.js('window.__nofocus.remove(); 0'); check(s.filter(x => !x.term).length >= 4 && bad.length >= s.filter(x => !x.term).length - 1, 'without the mark the stops are reported: ' + bad.length + ' of ' + s.length);
  equal(weakStops(await sweep({ start: '#topbar .count', max: 6 })), [], 'and with the mark back, none');
});
await test('Keyboard: Ctrl+, opens the settings with the focus inside, Tab and arrows move, Enter switches, every stop has a mark, Esc closes and the focus returns to the terminal', async () => {
  await focusPane(a, 'w1'); check(await isInTerminal(), 'start in the terminal'); await a.press(',', 'C'); await a.wait(400);
  equal(await a.js('document.querySelector("#settingsMenu").matches(":popover-open")'), true, 'open'); equal(await a.js('document.activeElement.closest("#settingsMenu") !== null'), true, 'the focus is in the menu');
  const s = await sweep({ first: true, max: 45, stopAtTerminal: false, stayIn: 1 }); equal(weakStops(s.filter(x => x.panel)), [], 'stops of the menu'); check(s.filter(x => x.panel).length >= 25, 'control: the whole menu was walked: ' + s.length);
  await a.js(`document.querySelector('#settingsMenu [data-toggle="dimIdle"]').focus({ focusVisible: true }); 0`); const before = await a.js('settings.dimIdle'); await a.press('Enter'); await a.wait(300); equal(await a.js('settings.dimIdle'), !before, 'Enter switches the focused item'); await a.js(`updateSettings({ dimIdle: ${before} }); 0`);
  await a.press('Escape'); await a.wait(400); equal(await a.js('document.querySelector("#settingsMenu").matches(":popover-open")'), false, 'closed with Esc'); check(await isInTerminal(), 'the focus is back in the terminal');
});
await test('Keyboard: Ctrl+Shift+P (commands) and Ctrl+Shift+S (new terminal) take the keyboard out of the terminal, Esc closes and returns, the chosen entry is marked', async () => {
  await focusPane(a, 'w1'); await a.press('p', 'CS'); await a.wait(400); equal(await a.js('document.activeElement.id'), 'search', 'the palette has the focus'); const r0 = await rectOf('#hits [data-index="0"]'); const A = await shot(clipOf(r0)); await a.press('ArrowDown'); await a.wait(200); const B = await shot(clipOf(r0));
  check((await diffOf(A, B)) >= MARK, 'the entry that Enter takes is marked on the screen, not only in the markup'); await a.press('Escape'); await a.wait(400); check(await isInTerminal(), 'Esc from the palette: back in the terminal');
  await focusPane(a, 'w1'); await a.press('s', 'CS'); await a.wait(500); equal(await a.js('document.querySelector("#newDialog").open'), true, 'new terminal question open'); equal(await a.js('document.activeElement.closest("#newDialog") !== null'), true, 'the focus is inside');
  const s = await sweep({ first: true, max: 14, stopAtTerminal: false }); equal(weakStops(s), [], 'stops of the question'); check(s.every(x => x.dialog === 'newDialog'), 'Tab never leaves the open question: ' + s.map(x => x.dialog).join()); await a.press('Escape'); await a.wait(500); check(await isInTerminal(), 'Esc from the question: back in the terminal');
});
await test('Keyboard: Ctrl+Shift+L opens the observer with the keyboard inside, its stops are marked, Esc closes it and returns to the terminal', async () => {
  await prepare(); await focusPane(a, 'w1'); await a.press('l', 'CS'); await a.wait(500); equal(await a.js('observerOpen'), true, 'open'); equal(await a.js('document.activeElement.closest("#observer") !== null'), true, 'the focus is in the observer');
  const s = await sweep({ first: true, max: 14, stopAtTerminal: false, stayIn: 1 }); equal(weakStops(s.filter(x => x.panel)), [], 'stops of the observer'); check(s.filter(x => x.panel).length >= 3, 'control: it has several stops: ' + s.map(x => x.label + '/' + x.panel).join(' | '));
  await a.js(`document.querySelector('#observer button').focus(); 0`); await a.press('Escape'); await a.wait(500); equal(await a.js('observerOpen'), false, 'closed with Esc'); check(await isInTerminal(), 'back in the terminal');
});
await test('Keyboard: the setup, a question and the rename window close with Esc and give the focus back; Tab stays inside; radio groups are one stop', async () => {
  await a.js(`void openSetup(); 0`); await a.wait(1500); equal(await a.js('setupIsOpen()'), true, 'setup open'); const s = await sweep({ first: true, max: 14, stopAtTerminal: false }); equal(weakStops(s), [], 'stops of step 1'); check(s.every(x => x.dialog === 'setupDialog'), 'Tab stays inside the setup');
  check(new Set(s.filter(x => /English|Deutsch/.test(x.label)).map(x => x.label)).size <= 1, 'the two languages are one stop (arrows move inside): ' + s.map(x => x.label).join(' | '));
  await a.press('Escape'); await a.wait(600); equal(await a.js('setupIsOpen()'), false, 'Esc closes the setup'); check(await isInTerminal(), 'back in the terminal');
  await a.js(`void ask({ title: 'T', text: 'Text', yes: 'Yes', no: 'No' }); 0`); await a.wait(300); equal(await a.js('document.activeElement.dataset.answer'), 'no', 'a question starts on the safe answer'); await a.press('Escape'); await a.wait(300); equal(await a.js('document.querySelector("#ask").open'), false, 'Esc answers no');
  await focusPane(a, 'w1'); await a.js(`openRename('w1'); 0`); await a.wait(400); equal(await a.js('document.activeElement.tagName'), 'INPUT', 'the field has the focus'); await a.press('Escape'); await a.wait(500); check(await isInTerminal(), 'rename: back in the terminal');
});
await test('Keyboard: no way into the terminal is a trap: Tab in the terminal belongs to the shell, and the shortcuts out are in the command list', async () => {
  await focusPane(a, 'w1'); await a.type('echo TABTEST', 5); await a.press('Tab'); await a.wait(200); check(await isInTerminal(), 'Tab inside the terminal does not leave it (it goes to the shell)');
  await a.press('c', 'C'); await a.wait(200);
  const out = await a.js(`(() => { const keys = ['palette', 'settings', 'new', 'observer', 'nextCall'].map(c => [c, keysLabel(c)]); return keys; })()`); for (const [c, k] of out) check(k.length > 0, 'a shortcut for ' + c);
  await a.js(`platform = 'win32'; 0`); equal(await a.js(`['palette', 'settings', 'observer'].map(c => keysLabel(c))`), ['Ctrl Shift P', 'Ctrl ,', 'Ctrl Shift L'], 'the labels that the README names');
  equal(await a.js(`(() => { const taken = []; for (const [k, b] of Object.entries(COMMANDS)) for (const s of keysFor(b)) { const p = s.split(' '); if (!(p.includes('C') && (p.includes('S') || p.includes('A') || p.length === 2))) taken.push(k + ':' + s); } return taken; })()`), [], 'every shortcut needs Ctrl with Shift or Alt (or one of the font keys): nothing a shell or Claude Code uses on its own');
  await a.js(`window.__sc = ['C d', 'C c', 'C z', 'C r', 'C l', 'C a', 'C e', 'C k', 'C u', 'C w']; 0`);
  equal(await a.js(`Object.values(COMMANDS).flatMap(b => keysFor(b)).filter(s => __sc.includes(s))`), [], 'no plain Ctrl+letter is taken (Ctrl+D, C, Z, R, L, A, E, K, U, W are for the shell and Claude Code)');
});

/* ---------- Windows high contrast ---------- */
const forced = on => a.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: on ? 'active' : 'none' }] });
await test('Forced colors: the emulation really switches (control), then states, selection, focus and check marks stay visible without their colors', async () => {
  await prepare(); await forced(true); await a.wait(500);
  try {
    equal(await a.js(`matchMedia('(forced-colors: active)').matches`), true, 'control: forced colors are on'); const changed = await a.js(`getComputedStyle(document.body).backgroundColor !== 'rgb(8, 8, 8)'`); check(changed, 'control: the colors of the page really were replaced');
    /* a state that is shown by two looks: the same control pressed and not pressed, checked and not, selected and not, at the real pixels */
    const pair = async (sel, on, off, what) => { const r = await rectOf(sel); await a.js(`(${on})(document.querySelector(${JSON.stringify(sel)})); 0`); await a.wait(250); const A = await shot(clipOf(r)); await a.js(`(${off})(document.querySelector(${JSON.stringify(sel)})); 0`); await a.wait(250); const B = await shot(clipOf(r)); const n = await diffOf(A, B, 30); check(n >= 15, `${what}: on and off differ in only ${n} pixels in forced colors`); };
    await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); await a.wait(400);
    await pair('#settingsMenu [data-setting="sidebar"][data-value="full"]', "e => e.setAttribute('aria-pressed', 'true')", "e => e.setAttribute('aria-pressed', 'false')", 'segment pressed');
    await pair('#settingsMenu [data-toggle="showBranch"]', "e => { e.setAttribute('aria-checked', 'true'); e.querySelector('.ic') || (e.innerHTML += '<svg class=\"ic\" viewBox=\"0 0 24 24\"><path d=\"M4 12l5 5L20 6\"/></svg>'); }", "e => { e.setAttribute('aria-checked', 'false'); e.querySelector('.ic')?.remove(); }", 'check item');
    await pair('#settingsMenu [data-pick-avatar]', "e => e.setAttribute('aria-checked', 'true')", "e => e.setAttribute('aria-checked', 'false')", 'avatar choice');
    await closeAll(); await a.js(`openPalette(); 0`); await a.wait(300); await pair('#hits [data-index="1"]', "e => e.setAttribute('aria-selected', 'true')", "e => e.setAttribute('aria-selected', 'false')", 'palette entry'); await closeAll();
    await pair('.session[data-id="w2"]', "e => e.classList.add('selected')", "e => e.classList.remove('selected')", 'selected window in the list');
    await a.js(`openSetup(); 0`); await a.wait(1200); await pair('#setupDialog [data-setup-lang="de"]', "e => e.setAttribute('aria-checked', 'true')", "e => e.setAttribute('aria-checked', 'false')", 'setup language choice'); await closeAll();
    /* the five state signs have five different shapes even when every color is the same */
    const shapes = []; for (const st of ['working', 'waiting', 'done', 'error', 'ready']) { await a.js(`(() => { const e = document.querySelector('.pane[data-id="w1"] .state'); e.innerHTML = glyph(${JSON.stringify(st)}); e.style.margin = '0 20px'; })()`); await a.wait(120); const r = await rectOf('.pane[data-id="w1"] .state .glyph'); shapes.push(await shot({ x: r.x - 2, y: r.y - 2, width: 16, height: 16, scale: 1 })); }
    for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) check((await diffOf(shapes[i], shapes[j], 30)) >= 3, `state signs ${i} and ${j} look the same in forced colors`);
    const doneIcon = await a.js(`(() => { document.querySelector('.pane[data-id="w1"] .state').innerHTML = glyph('done'); const p = document.querySelector('.pane[data-id="w1"] .state .glyph path'); return [getComputedStyle(p).stroke, getComputedStyle(p.closest('svg')).color]; })()`); check(doneIcon[0] !== doneIcon[1], 'the check mark inside the done sign has another color than the disc: ' + doneIcon);
    const s = await (async () => { await a.js(`document.querySelector('#settingsMenu').showPopover(); document.querySelector('#settingsMenu button').focus(); 0`); await a.wait(300); return sweep({ first: true, max: 8, stopAtTerminal: false, stayIn: 1 }); })(); equal(weakStops(s.filter(x => x.panel)), [], 'focus marks in forced colors'); await closeAll();
  } finally { await forced(false); await a.wait(300); await a.js('renderAll(); 0'); }
});

/* ---------- Sizes ---------- */
await test('Sizes: at 150 % and the narrowest window no control is cut off, in every view, English and German (a control pushed out is found)', async () => {
  await a.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 760, deviceScaleFactor: 1, mobile: false }); await a.wait(400);
  try {
    for (const scale of [1, 1.5]) { await a.js(`updateSettings({ ui: ${scale} }); 0`); await a.wait(500);
      for (const lang of ['en', 'de']) { await useLanguage(a, lang); await prepare(); let seen = 0;
        for (const v of VIEWS) await inView(v, async root => { const r = await cut(root); seen += r.seen; equal(r.out, [], `${scale * 100} % ${lang} ${v[0]}`); }); check(seen > 150, 'control: many controls were looked at: ' + seen); } }
    await a.js(`document.querySelector('#topbar [data-cmd="settings"]').style.marginLeft = '900px'; 0`); const bad = await cut('#topbar'); check(bad.out.length >= 1, 'counter-test: a control pushed out of the window is found: ' + JSON.stringify(bad)); await a.js('renderTopbar(); 0');
    equal((await cut('#topbar')).out, [], 'counter-test: drawn again, nothing is cut');
  } finally { await a.js(`updateSettings({ ui: 1 }); 0`); await useLanguage(a, 'en'); await a.send('Emulation.clearDeviceMetricsOverride'); await a.wait(400); }
});
await test('Access: no script errors', async () => equal([a.errors, a.mainErrors, a.dialogs], [[], [], []], 'errors'));
await quitApp(a);
finish();

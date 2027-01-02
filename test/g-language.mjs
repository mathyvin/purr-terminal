/* Test group: the two languages of the interface (English is the default, German can be switched on). Runs alone with: npm test -- language
   What is checked: every key has both languages, no visible text is fixed in the code, a switch takes effect at once in every view without a restart
   and without touching the terminals, the language is remembered, the formats follow the language, and the main process knows the language. */
import { say, textIn, TEXTS, useLanguage, fillScreen, launch, mkdirSync, readFileSync, createRequire, T, test, equal, check, makeState, quitApp, text, ready, until, finish } from './shared.mjs';
import { readdirSync } from 'node:fs';
const rq = createRequire(import.meta.url);

/* ---------- Texts: both languages everywhere ---------- */
const keys = Object.keys(TEXTS), placeholders = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
/* Keys that miss a language, are empty in one, or use other {values} in the two */
const brokenKeys = list => Object.entries(list).filter(([, v]) => !v || typeof v.en !== 'string' || typeof v.de !== 'string' || !v.en.trim() || !v.de.trim() || placeholders(v.en) !== placeholders(v.de)).map(([k]) => k);
await test('The sentence about what the tips read names both programs, in both languages (Codex windows are read too)', () => {
  for (const l of ['en', 'de']) check(/Claude (or|oder) Codex/.test(say('tips.fine', {}, l)), l + ': ' + say('tips.fine', {}, l));
});
await test('Every key has an English and a German text, not empty, with the same {values} in both', async () => {
  equal(brokenKeys(TEXTS), [], 'broken keys'); check(keys.length > 500, 'control: the keys of all parts are found (texts.js and rules-texts.js): ' + keys.length);
  equal(brokenKeys({ a: { de: 'nur deutsch' } }).length + brokenKeys({ a: { en: 'x', de: ' ' } }).length + brokenKeys({ a: { en: '{n} x', de: 'x' } }).length, 3, 'control: the check finds a missing language, an empty one and different values');
  check(keys.every(k => !/ [–—] /.test(TEXTS[k].en) && !/ [–—-] /.test(TEXTS[k].de)), 'no dash as a connector in a text');
  check(keys.every(k => !/\bfree\b|kostenlos/i.test(TEXTS[k].en + ' ' + TEXTS[k].de)), 'no text says free or kostenlos (it is "without token cost")');
  check(keys.every(k => !/[äöüÄÖÜß]/.test(TEXTS[k].en.replace(/"Nur für (Codex|Claude)"/g, ''))), 'no umlaut in an English text (the headings of the shared rules are file content)');
});

/* ---------- Code: no visible text is fixed ---------- */
const UI = new URL('../ui/', import.meta.url), ROOTJS = new URL('../', import.meta.url);
/* Proper names such as "Krümel" (a figure) are no German text */
const GERMAN = /[äöüÄÖÜß]|\b(?:nicht|und|oder|der|die|das|ein|eine|einen|mit|für|auf|wird|werden|noch|nur|bei|zum|zur|von|dem|den|dich|dein|deine|Fenster|Ordner|Beobachter|Schließen|Abbrechen|Einstellungen|Seitenleiste|Sitzung|Datei|Dateien|Änderungen|Tipps?|Bereit|Arbeitet|Fertig|Fehler|Zeilen|wählen|Wähle|Neues)\b/;
/* The string literals of a source, without comments (a rough but sufficient reading: quotes, double quotes and template texts) */
function literals(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1'), out = [];
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) out.push((m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, ' '));
  return out;
}
const germanLiterals = src => literals(src).filter(s => GERMAN.test(s.replace(/<[^>]*>/g, ' ').replace(/Krümel/g, 'Kruemel')) && /[A-Za-zäöüÄÖÜß]{3}/.test(s));
const SCANNED = [...readdirSync(UI).filter(f => /\.(js|html)$/.test(f) && !['texts.js', 'rules-texts.js', 'icons.js', 'pixel-icons.js'].includes(f)).map(f => new URL(f, UI)), ...['main.js', 'sessions.js', 'preload.js', 'hooks.js'].map(f => new URL(f, ROOTJS))];
await test('No visible text is fixed in the code: no German literal in the interface files, main.js and sessions.js (the words are in texts.js and rules-texts.js)', async () => {
  const found = []; for (const f of SCANNED) for (const s of germanLiterals(readFileSync(f, 'utf8'))) found.push(f.pathname.split('/').pop() + ': ' + s.slice(0, 70));
  equal(found, [], 'German text fixed in the code'); check(SCANNED.length > 18, 'control: the files are found: ' + SCANNED.length);
  equal(germanLiterals("const a = 'Neues Terminal'; // Kommentar mit der Sprache\n").length + germanLiterals('x = `Datei ${n} nicht gefunden`;').length + germanLiterals('<button aria-label="Schließen">').length, 3, 'control: the scan finds fixed German text in all three kinds of quotes');
  equal(germanLiterals("const b = 'Close'; /* Das ist ein Kommentar */ const c = `${n} files`;").length, 0, 'control: English text and comments are not reported');
});
await test('Every key used in the code exists (tx and keys built from a prefix)', async () => {
  const code = SCANNED.filter(f => f.pathname.endsWith('.js')).map(f => readFileSync(f, 'utf8')).join('\n'), used = new Set(), prefixes = new Set();
  for (const m of code.matchAll(/\b(?:tx|diagTx|textIn)\(\s*(?:[a-zA-Z.]+,\s*)?(?:'([\w.]+)'|`([\w.]+)\$\{)/g)) { if (m[1] && !m[1].endsWith('.')) used.add(m[1]); else prefixes.add(m[1] || m[2]); }
  for (const m of readFileSync(new URL('index.html', UI), 'utf8').matchAll(/data-aria="([\w.]+)"/g)) used.add(m[1]);
  equal([...used].filter(k => !TEXTS[k]), [], 'used keys that do not exist'); equal([...prefixes].filter(p => !keys.some(k => k.startsWith(p))), [], 'prefixes without a key'); check(used.size > 100, 'control: the keys are found: ' + used.size);
});

/* ---------- Main process: the language reaches it ---------- */
await test('Main process: errors of the start are codes (the interface says them in its language), the message "not found" of the shell is in the language of the window, the hook text of Codex does not depend on it', async () => {
  const { Sessions } = rq('../sessions.js'), { configArgs } = rq('../codex-hook.js'), s = new Sessions(T + '/lang-shell', () => {}, () => {});
  const script = lang => Buffer.from(s.shell('claude', [], lang).args.at(-1), 'base64').toString('utf16le');
  const en = script('en'), de = script('de'), none = script(undefined), odd = script("x'; evil");
  check(en.includes(textIn('en', 'shell.notFound', { name: 'claude' })) && en.includes(textIn('en', 'shell.notFound', { name: 'codex' })), 'English'); check(de.includes(textIn('de', 'shell.notFound', { name: 'claude' })) && de.includes(textIn('de', 'shell.notFound', { name: 'codex' })), 'German');
  check(none === en && odd === en, 'without a language or with an unknown one: English'); check(!en.includes('@@') && !de.includes('@@'), 'no placeholder is left');
  const strip = t => t.replace(/Write-Host '[^']*'/g, 'Write-Host X'); equal(strip(en), strip(de), 'only the message differs between the two languages'); equal(configArgs().join('|') === configArgs().join('|') && en.includes(configArgs()[0]) && de.includes(configArgs()[0]), true, 'the hook arguments of Codex are in both, unchanged');
  for (const code of ['invalid', 'running', 'sessionGone', 'folderGone', 'shell']) check(TEXTS['err.' + code], 'the error code has a text: ' + code);
  const r = s.start('w9', { folder: T + '/does-not-exist', kind: 'terminal', cols: 80, rows: 24, launch: [] }, {}, ''); equal(r, { ok: false, error: 'folderGone' }, 'a missing folder is a code, not a sentence');
  const { Tips } = rq('../tips.js'), { Diagnosis } = rq('../diagnosis.js'), t = new Tips({ language: 'de' }), d = new Diagnosis({ language: 'de' });
  equal([t.opt.language, d.language], ['de', 'de'], 'start language'); t.setLanguage('en'); d.setLanguage('en'); equal([t.opt.language, d.language], ['en', 'en'], 'switched'); t.setLanguage('xx'); d.setLanguage(null); equal([t.opt.language, d.language], ['en', 'en'], 'anything else is English');
});

/* ---------- The app in both languages ---------- */
const ids = ['w1', 'w2', 'w3'], ROOT = T + '/language';
const STATE = makeState(ids, { dir: 'x', r: .5, a: { id: 'w1' }, b: { dir: 'y', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } });
mkdirSync(ROOT, { recursive: true });
const a = await launch({ dataDir: T + '/ud-language', state: STATE }); await a.wait(2500); for (const id of ids) await ready(a, id);
await a.js('window.__before = { term: TERM.w1.term }; 0');

/* What is on the screen: the text of everything visible, and the attributes people read (labels, tooltips, placeholders) */
const VISIBLE = `(() => { const out = [], shown = e => { for (let n = e; n; n = n.parentElement) { if (n.hasAttribute('hidden')) return false; const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
  for (const e of document.querySelectorAll('body, body *')) { if (e.closest('.xterm, canvas, svg, pre[data-r], .advice-text, .patch') || e.closest('dialog:not([open])') || !shown(e)) continue;
    for (const k of ['aria-label', 'data-tip', 'data-tip2', 'title', 'placeholder', 'alt']) { const v = e.getAttribute(k); if (v) out.push(v); }
    for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) out.push(n.textContent.trim()); }
  return out.concat(document.title, '[lang=' + document.documentElement.lang + ']'); })()`;
/* Pieces of the other language's texts that must not be on the screen: fixed pieces of at least five characters that the own language does not contain itself */
const fragments = lang => { const own = keys.map(k => TEXTS[k][lang] ?? '').join('\n').toLowerCase(), other = lang === 'en' ? 'de' : 'en', r = new Set();
  for (const k of keys) { if (TEXTS[k].en === TEXTS[k].de) continue; for (const p of String(TEXTS[k][other] ?? '').split(/\{\w+\}/)) { const f = p.trim().toLowerCase(); if (f.length >= 5 && !own.includes(f)) r.add(f); } } return [...r]; };
const FOREIGN = { en: fragments('en'), de: fragments('de') };
const wrongWords = (lang, list) => { const t = list.join('\n').replace(/Krümel/g, 'Kruemel').toLowerCase(); return [...FOREIGN[lang].filter(f => t.includes(f)), ...(lang === 'en' ? (t.match(/[äöüÄÖÜß]\w*/g) || []) : [])]; };
const seen = async (lang, view) => { const l = await a.js(VISIBLE); const wrong = wrongWords(lang, l); if (wrong.length) throw new Error(`${lang} / ${view}: words of the other language: ${wrong.slice(0, 5).join(' | ')}`); return l; };
check(FOREIGN.en.length > 300 && FOREIGN.de.length > 300, 'control: the lists of foreign words are filled: ' + FOREIGN.en.length + ' / ' + FOREIGN.de.length);
check(wrongWords('en', ['BEOBACHTER']).length > 0 && wrongWords('de', ['Settings']).length > 0 && wrongWords('en', ['Observer', 'Settings']).length === 0, 'control: the check finds foreign words and lets the own ones pass');

mkdirSync(ROOT + '/other', { recursive: true });
const closeAll = () => a.js(`(() => { document.querySelectorAll('dialog[open]').forEach(d => d.id === 'ask' ? answerDialog(false) : d.close()); document.querySelectorAll('[popover]:popover-open').forEach(p => p.hidePopover()); 0; })()`);
/* Every view in turn: [name, open, optional close] */
const VIEWS = [
  ['main view (top bar, sidebar, windows, footers, limits)', async () => { await a.js(fillScreen(ROOT + '/other')); }, ['bar.settings','state.waiting','foot.guard','foot.ended','codex.hint.hooks','limits.window.week']],
  ['observer: tips and rules', async () => { await a.js(`observerOpen = true; observerView = 'tips'; tipsChosen = null; renderAll(); 0`); }, ['obs.title','tips.name','tips.more','tips.copyWorkers','tip.workers.task','rules.view','rules.mute','rules.undo']],
  ...[['t5', 'tips.copyCall'], ['t7', 'tips.copyInstall'], ['t1', 'tips.showText'], ['t6', 'tips.draftFailed']].map(([id, key]) => ['observer: tip ' + id + ' in front', async () => { await a.js(`observerOpen = true; observerView = 'tips'; tipsChosen = '${id}'; renderAll(); 0`); }, [key]]),
  ['observer: diagnosis', async () => { await a.js(`observerOpen = true; observerView = 'diagnosis'; renderAll(); 0`); }, ['diag.check.context','diag.group.free','diag.group.call','diag.tab.diagnosis','diag.ok']],
  ['settings menu', async () => { await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); }, ['lang.label','set.sidebar','set.footer','set.avatar','tips.writer']],
  ['layout menu', async () => { await a.js(`document.querySelector('#layoutMenu').showPopover(); 0`); }, ['lay.title','lay.save','lay.profiles']],
  ['new window dialog', async () => { await a.js(`openNewDialog('w1', 'x'); 0`); await a.wait(400); }, ['new.title','new.other','mode.title','new.choose']],
  ['palette', async () => { await a.js(`openPalette(); 0`); await a.wait(200); }, ['palette.commands','cmd.new','palette.terminals','palette.profiles']],
  ['palette with a search that finds nothing', async () => { await a.js(`openPalette(); document.querySelector('#search').value = 'zzzz'; document.querySelector('#search').dispatchEvent(new Event('input')); 0`); await a.wait(200); }, ['palette.none']],
  ['changes sheet', async () => { await a.js(`document.querySelector('#sheet').showModal(); renderSheet({ id: 'w1', name: 'project-a' }, { fileCount: 305, plus: 400, minus: 2, atLeast: true, incomplete: true, files: [{ path: 'a.txt', oldPath: 'b.txt', plus: 1, minus: 0 }, { path: 'g.txt', oldPath: '', plus: 0, minus: 0, tooBig: true, isNew: true }, { path: 'b.dat', oldPath: '', plus: 0, minus: 0, bin: true }, { path: 'c.txt', plus: 0, minus: 0, unreadable: true }] }); 0`); }, ['chg.title','chg.pm.big','chg.pm.bin','chg.new','chg.pm.unreadable']],
  ['changes sheet: error and nothing', async () => { await a.js(`document.querySelector('#sheet').showModal(); renderSheet({ id: 'w1', name: 'project-a' }, { error: true }); 0`); }, ['chg.title','chg.error']],
  ['rules sheet', async () => { await a.js(`document.querySelector('#rulesSheet').showModal(); rulesRenderSheet({ key: 'k1', name: 'project-a', state: 'both', items: [{ id: 'i0', src: 'claude', title: 'Build', choice: 'both', lines: ['a', 'b'], conflict: true }, { id: 'i1', src: 'both', title: '', choice: 'both', lines: ['x'] }], preview: { ok: true, changed: true, claude: 'x', agents: 'y', warnings: ['big'] } }); 0`); }, ['rules.sheet.title','rules.group.claude','rules.backup.note']],
  ['question about who writes the tips', async () => { await a.js(`openTipsDialog('tips'); 0`); await a.wait(400); }, ['tips.question','tips.fine','tips.cancel']],
  ['question about who runs the checks', async () => { await a.js(`openTipsDialog('diagnosis'); 0`); await a.wait(400); }, ['diag.question','diag.fine']],
  ['name dialog', async () => { await a.js(`openRename('w1'); 0`); }, ['rename.title','rename.save','rename.hint']],
  ['question when closing a window', async () => { await a.js(`void ask({ title: tx('pane.close.title', { name: 'project-a' }), text: tx('pane.close.claude'), yes: tx('common.close'), no: tx('common.cancel') }); 0`); }, ['pane.close.claude','common.cancel']],
  ['question when quitting', async () => { await a.js(`void ask({ title: tx('quit.title'), text: plural(2, 'quit'), yes: tx('quit.yes'), no: tx('common.cancel') }); 0`); }, ['quit.title','quit.yes']],
  ['picture choice', async () => { await a.js(`openIconPicker('w1', document.querySelector('.pane[data-id="w1"] .head-icon')); 0`); await a.wait(300); }, ['icon.auto','pic.entry']],
  ['picture choice: draw', async () => { await a.js(`openIconPicker('w1', document.querySelector('.pane[data-id="w1"] .head-icon')); 0`); await a.wait(200); await a.js(`document.querySelector('#iconPicker [data-pick-draw="open"]')?.click(); 0`); await a.wait(200); }, ['pic.draw','pic.empty.note']],
  ['notes: toast and tooltip', async () => { await a.js(`(() => { toast(tx('layout.mismatch')); const t = document.querySelector('#tip'); t.innerHTML = '<div><span>' + tx('link.none') + '</span><kbd>' + tx('link.click.win') + '</kbd></div>'; t.showPopover(); return 0; })()`); await a.wait(100); }, ['layout.mismatch','link.none']],
  ['window states: resume card and ended session', async () => { await a.js(`panes.w3.offer = { at: Date.now() - 3600000, gone: false }; panes.w2.offer = { at: 0, gone: true }; updatePane('w3'); updatePane('w2'); 0`); }, ['resume.go','resume.fresh','resume.gone']],
  ['empty state', async () => { await a.js(`window.__keep = { order: order.slice(), tree }; order.slice().forEach(id => { el[id].hidden = true; }); document.querySelector('#stage').insertAdjacentHTML('beforeend', '<div id="emptyProbe"></div>'); 0`); await a.js(`(() => { const o = order; order = []; renderEmpty(); order = o; return 0; })()`); }, ['empty.title','empty.text','empty.choose']],
];
const reset = async () => { await closeAll(); await a.js(`document.querySelector('#emptyProbe')?.remove(); document.querySelector('#empty')?.remove(); order.forEach(id => { el[id].hidden = false; }); for (const id of order) { panes[id].offer = null; } observerOpen = false; $('#tip').matches(':popover-open') && $('#tip').hidePopover(); $('#toast').matches(':popover-open') && $('#toast').hidePopover(); renderAll(); 0`); await a.wait(150); };
for (const lang of ['en', 'de']) await test(`Every view in ${lang === 'en' ? 'English' : 'German'}: nothing of the other language is on the screen`, async () => {
  await useLanguage(a, lang); await reset(); const problems = [];
  for (const [name, open, expected] of VIEWS) { try { await reset(); await open(); const l = await seen(lang, name), all = l.join('\n'); check(l.includes('[lang=' + lang + ']'), 'the lang of the document'); const missing = expected.filter(k => !all.toLowerCase().includes(say(k, {}, lang).toLowerCase())); check(!missing.length, 'texts of this view are not on the screen: ' + missing.join(', ')); } catch (e) { problems.push(e.message); } }
  await reset(); equal(problems, [], 'views with words of the other language');
  const aria = await a.js(`[...document.querySelectorAll('[data-aria]:not(#tipsDialog)')].map(e => [e.getAttribute('aria-label'), tx(e.dataset.aria)])`); check(aria.length >= 8 && aria.every(([x, y]) => x === y), 'the labels of the fixed dialogs follow the language: ' + JSON.stringify(aria.filter(([x, y]) => x !== y)));
});

/* ---------- The switch ---------- */
await test('The setting "Language / Sprache": English is the default, the switch takes effect at once in an open observer, the sidebar and the windows (a real click), and the setting is marked', async () => {
  await useLanguage(a, 'en'); await reset(); await a.js(fillScreen(ROOT + '/other')); await a.js(`panes.w3.offer = { at: Date.now() - 3600000, gone: false }; updatePane('w3'); observerOpen = true; observerView = 'tips'; renderAll(); 0`); await a.wait(200); /* a card that stays on the screen across the switch: it is only drawn again if it notices the language */
  equal(await a.js('[document.documentElement.lang, settings.lang, DEFAULTS.lang]'), ['en', 'en', 'en'], 'English first'); const en = await seen('en', 'before the switch');
  check(en.includes(say('obs.title')) && en.includes(say('state.waiting')), 'English on the screen');
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); const label = await a.js(`document.querySelector('#settingsMenu [data-setting="lang"]').closest('.item').innerText`); check(label.includes(say('lang.label')) && label.includes('English') && label.includes('Deutsch'), 'the row names both languages: ' + label);
  equal(await a.js(`[...document.querySelectorAll('#settingsMenu [data-setting="lang"]')].map(b => [b.dataset.value, b.getAttribute('aria-pressed')])`), [['en', 'true'], ['de', 'false']], 'English is marked');
  await a.click('#settingsMenu [data-setting="lang"][data-value="de"]'); await a.wait(300);
  equal(await a.js('[document.documentElement.lang, settings.lang]'), ['de', 'de'], 'lang of the document and the setting'); equal(await a.js(`document.querySelector('#settingsMenu [data-setting="lang"][data-value="de"]').getAttribute('aria-pressed')`), 'true', 'German is marked at once');
  const menu = await a.js(`document.querySelector('#settingsMenu').innerText`); check(menu.includes(say('set.sidebar', {}, 'de')) && !menu.includes(say('set.sidebar', {}, 'en') + '\n'), 'the open menu is German at once: ' + menu.slice(0, 80));
  await a.js(`document.querySelector('#settingsMenu').hidePopover(); 0`); await a.wait(150); const de = await seen('de', 'after the switch (observer open)');
  check(de.includes(say('obs.title', {}, 'de')) && de.includes(say('state.waiting', {}, 'de')) && !de.includes(say('obs.title', {}, 'en')), 'German on the screen: observer, state words');
  const ob = await a.js(`document.querySelector('#observer').innerText`), sb = await a.js(`[...document.querySelectorAll('#sidebar .session')].map(e => e.getAttribute('aria-label')).join(' | ')`), hd = await a.js(`document.querySelector('.pane[data-id="w1"]').innerText`), lim = await a.js(`document.querySelector('#sidebar .usage')?.innerText || ''`);
  check(ob.includes(say('tips.name', {}, 'de')) && ob.includes(say('tip.context.title', { pct: 85 }, 'de')), 'the tips in the observer: ' + ob.slice(0, 120)); check(sb.includes(say('state.waiting', {}, 'de')) && lim.includes(say('limits.window.week', {}, 'de')), 'the sidebar and the limits'); check(hd.includes(say('foot.guard', {}, 'de')) && hd.includes(say('state.waiting', {}, 'de')), 'the window: ' + hd.slice(0, 120)); const card = await a.js(`document.querySelector('.pane[data-id="w3"] .offer').innerText`); check(card.includes(say('resume.go', {}, 'de')) && card.includes(say('resume.note', {}, 'de')) && !card.includes(say('resume.go', {}, 'en')), 'the card of a window that waits for a restart: ' + card.slice(0, 80));
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); await a.click('#settingsMenu [data-setting="lang"][data-value="en"]'); await a.wait(300); await a.js(`document.querySelector('#settingsMenu').hidePopover(); 0`);
  const back = await seen('en', 'back to English'); check(back.includes(say('obs.title')) && !back.includes(say('obs.title', {}, 'de')), 'and back');
});
await test('A switch leaves the terminals alone: the same terminal, the typed text, the focus, the process, the observer stays open, and nothing is sent to a terminal', async () => {
  await reset(); await useLanguage(a, 'en'); await a.js(`__written = []; __toPty = toPty; toPty = (id, d) => { if (!TERMINAL_REPLY.test(d)) __written.push(d); return __toPty(id, d); }; observerOpen = false; renderAll(); focusPane('w1'); 0`); await a.wait(200);
  await a.type('echo behalten'); await a.wait(300); const sent = await a.js('__written.length'), buffer = await text(a, 'w1'), focus = await a.js(`document.activeElement.className + '|' + (document.activeElement.closest('.pane')?.dataset.id || '')`), pid = await a.js(`bridge.isRunning('w1')`);
  await a.js(`updateSettings({ lang: 'de' }); 0`); await a.wait(400);
  equal(await a.js('TERM.w1.term === __before.term'), true, 'the same terminal object'); equal(await text(a, 'w1'), buffer, 'the screen of the terminal, with the typed line'); check((await text(a, 'w1')).includes('echo behalten'), 'the typed text is still there');
  equal(await a.js(`document.activeElement.className + '|' + (document.activeElement.closest('.pane')?.dataset.id || '')`), focus, 'the focus stays in the terminal'); equal([await a.js(`bridge.isRunning('w1')`), await a.js('__written.length')], [pid, sent], 'process running, nothing more was sent');
  equal(await a.js('[panes.w1.alive, panes.w2.alive, order.length]'), [true, true, 3], 'no window ended or restarted'); await a.press('c', 'C'); await a.wait(200); await useLanguage(a, 'en'); await a.wait(200);
  equal(await a.js('TERM.w1.term === __before.term'), true, 'and back: still the same terminal');
});
await test('The language is remembered: after a restart it comes back, and a saved state without a language is English', async () => {
  await useLanguage(a, 'de'); await a.js('saveNow(); 0'); await a.wait(600);
  const saved = JSON.parse(readFileSync(T + '/ud-language/state.json', 'utf8')); equal(saved.settings.lang, 'de', 'saved');
  await quitApp(a); const b = await launch({ dataDir: T + '/ud-language', clean: false }); await b.wait(2500);
  try { equal(await b.js('[document.documentElement.lang, settings.lang]'), ['de', 'de'], 'German after the restart'); check((await b.js('document.querySelector("#topbar").innerText + document.querySelector("#topbar").innerHTML')).includes(say('bar.new', {}, 'de')), 'the top bar is German'); await b.js(`updateSettings({ lang: 'en' }); saveNow(); 0`); await b.wait(500); } finally { await quitApp(b); }
  const old = { ...STATE, settings: { sidebar: 'full' } }; const c = await launch({ dataDir: T + '/ud-language-old', state: old }); await c.wait(2500);
  try { equal(await c.js('[document.documentElement.lang, settings.lang]'), ['en', 'en'], 'a state from before the setting: English'); equal(await c.js('document.querySelector("#topbar [data-cmd=new]").getAttribute("aria-label")'), say('bar.new'), 'English labels'); } finally { await quitApp(c); }
});
await test('Formats follow the language: 24-hour clock, weekday, date, numbers, and one or several', async () => {
  const d = await launch({ dataDir: T + '/ud-language-fmt', state: STATE }); await d.wait(2000);
  try {
    const probe = `(() => { const t = new Date(2026, 11, 14, 15, 5).getTime() / 1000, today = new Date().setHours(15, 5, 0, 0) / 1000, past = new Date(Date.now() - 20 * 86400000); past.setHours(0, 0, 5, 0);
      return { clock: clockTime(t), day: dayName(t), at: resetText(today, false), day2: resetText(t, true), until: tx('limit.until', { time: clockTime(t) }), num: formatNumber(142000), terminals: [plural(1, 'count.terminals'), plural(2, 'count.terminals')], files: [plural(1, 'count.files'), plural(3, 'count.files')], call: [plural(1, 'call'), plural(3, 'call')], ago: [ageText(Date.now() - 20000), ageText(Date.now() - 5 * 60000), ageText(Date.now() - 3 * 3600000 - 120000), ageText(Date.now() - 86400000), ageText(Date.now() - 3 * 86400000)], date: pastText(past.getTime() / 1000) }; })()`;
    await useLanguage(d, 'en'); const en = await d.js(probe), pd = new Date(Date.now() - 20 * 86400000);
    equal([en.clock, en.day, en.num], ['15:05', 'Monday', '142,000'], 'English: 24-hour clock, weekday, number'); equal(en.terminals, ['1 terminal', '2 terminals'], 'English: plural'); equal([en.call, en.files], [['1 needs you', '3 need you'], ['1 file', '3 files']], 'English: the verb follows the count');
    equal(en.ago, ['just now', '5 min ago', '3 h 2 min ago', '1 day ago', '3 days ago'], 'English: age'); check(en.at === 'at 15:05' && en.until === 'until 15:05', 'English: time words: ' + en.at); check(en.date === `${pd.getDate()} ${pd.toLocaleDateString('en-GB', { month: 'long' })} 00:00`, 'English: day before month: ' + en.date);
    await useLanguage(d, 'de'); const de = await d.js(probe);
    equal([de.clock, de.day, de.num], ['15:05', 'Montag', '142.000'], 'German: clock, weekday, number'); equal(de.terminals, ['1 Terminal', '2 Terminals'], 'German: plural'); equal([de.call, de.files], [['1 braucht dich', '3 brauchen dich'], ['1 Datei', '3 Dateien']], 'German: the verb follows the count');
    equal(de.ago, ['gerade eben', 'vor 5 min', 'vor 3 h 2 min', 'vor 1 Tag', 'vor 3 Tagen'], 'German: age'); check(de.at === 'um 15:05' && de.until === 'bis 15:05', 'German: time words: ' + de.at); check(de.date === `${pd.getDate()}. ${pd.toLocaleDateString('de-DE', { month: 'long' })} 00:00`, 'German: date: ' + de.date);
  } finally { await quitApp(d); }
});
await test('Language: no script errors, nothing in the error log', async () => {
  const e = await (async () => { const f = await launch({ dataDir: T + '/ud-language-err', state: STATE }); await f.wait(1500); for (let i = 0; i < 4; i++) { await f.js(`updateSettings({ lang: '${i % 2 ? 'en' : 'de'}' }); 0`); await f.wait(150); } const r = [f.errors, f.mainErrors]; await quitApp(f); return r; })(); equal(e, [[], []], 'errors');
});
finish();

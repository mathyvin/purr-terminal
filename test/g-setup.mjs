/* Test group: the setup of the first start (language, connections, tips, done). Runs alone with: npm test -- setup
   What is checked: it comes once and never again (also after a hard end, for an existing user, with a damaged value), Skip and Esc count as done and change nothing, every state of both programs
   (ready, not signed in, not installed, hanging, junk, an e-mail in the output that must appear nowhere), the sign-in window starts exactly the fixed command, the tips are only switched on by a deliberate choice
   (Enter alone never does), a language switch in the middle keeps it open, both languages, the narrowest window.
   The programs are stand-ins (fake-login.cjs answers the questions, fake-claude.cjs and fake-codex.cjs are what a sign-in window starts). The real ones are never started. */
import { say, useLanguage, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, text, ready, until, alive, FONT_SIZES, finish } from './shared.mjs';
import { rmSync, readdirSync, statSync } from 'node:fs'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process';
const rq = createRequire(import.meta.url), S = rq('../setup.js'), AD = rq('../advisor.js');
const ROOT = T + '/setup', FAKE = ROOT + '/fake', HOME = ROOT + '/home', CLAUDE_OUT = FAKE + '/claude.jsonl', CODEX_OUT = FAKE + '/codex.jsonl', OPEN = FAKE + '/open.log', CALLS = FAKE + '/calls.jsonl';
rmSync(ROOT, { recursive: true, force: true }); for (const d of [FAKE, HOME]) mkdirSync(d, { recursive: true });
const here = p => fileURLToPath(new URL(p, import.meta.url)), LOGIN = here('./fake-login.cjs');
writeFileSync(FAKE + '/claude.cmd', `@"${process.execPath}" "${here('./fake-claude.cjs')}" %*\r\n`); writeFileSync(FAKE + '/codex.cmd', `@"${process.execPath}" "${here('./fake-codex.cjs')}" %*\r\n`);
for (const f of [CLAUDE_OUT, CODEX_OUT, OPEN, CALLS]) writeFileSync(f, '');
const lines = f => existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return l; } }) : [];
const setMode = o => writeFileSync(FAKE + '/mode.json', JSON.stringify(o));
const ENV = (extra = {}) => ({ TERMINAL_TEST_SETUP_DONE: '0', PATH: FAKE.replace(/\//g, '\\') + ';' + process.env.PATH, FAKE_CLAUDE_OUT: CLAUDE_OUT, FAKE_CODEX_OUT: CODEX_OUT, FAKE_LOGIN_DIR: FAKE, TERMINAL_TEST_CLAUDE: LOGIN, TERMINAL_TEST_CODEX: LOGIN, TERMINAL_TEST_SKILLS_HOME: HOME, TERMINAL_TEST_OPEN_LOG: OPEN, TERMINAL_TEST_SETUP_MS: '2500', ...extra });
const EMAIL = 'anna.beispiel@example.org', KEY = 'sk-ant-api03-GEHEIMGEHEIMGEHEIM', KEY2 = 'sk-proj-GEHEIMGEHEIMGEHEIM';
const urlOpen = a => until(a, () => a.js('setupIsOpen()'), 15000);
const view = a => a.js(`(()=>{const d=document.querySelector('#setupDialog');return {open:d.open,count:d.querySelector('.setup-count')?.textContent||'',title:d.querySelector('h2')?.textContent||'',text:d.innerText,step:setupStep}})()`);
const asked = a => until(a, () => a.js('!setupChecking && !!setupConn'), 15000);
const rowOf = (a, p) => a.js(`(()=>{const r=document.querySelector('#setupDialog [data-program="${p}"]');return r&&{state:r.querySelector('.setup-state').dataset.state,text:r.querySelector('.setup-state').textContent.trim(),buttons:[...r.querySelectorAll('button')].map(b=>b.dataset.setup)}})()`);
const count = (n, lang = 'en') => say('setup.count', { n, total: 4 }, lang);
/* the bytes of every file in a folder, searched for texts in both encodings */
const found = (dir, needles) => { const hits = [], bufs = needles.flatMap(s => [Buffer.from(s, 'utf8'), Buffer.from(s, 'utf16le')]); const walk = d => { let l; try { l = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const p = join(d, e.name); if (e.isDirectory()) { if (!/^(Cache|Code Cache|GPUCache|DawnCache|Crashpad|blob_storage|Network|Session Storage|Local Storage|Shared Dictionary|shell)$/.test(e.name)) walk(p); } else { let b; try { if (statSync(p).size > 20e6) continue; b = readFileSync(p); } catch { continue; } if (bufs.some(n => b.includes(n))) hits.push(p); } } }; walk(dir); return hits; };

/* ---------- Pure parts ---------- */
await test('The answers of the programs: only an exact "signed in" or "not signed in" counts, junk and surprises are "unknown"', () => {
  const c = (o, code = 0) => S.parseLogin('claude', typeof o === 'string' ? o : JSON.stringify(o), '', code), x = (out, err, code) => S.parseLogin('codex', out, err, code);
  equal([c({ loggedIn: true, email: EMAIL }), c({ loggedIn: false }, 1), c({ loggedIn: false }, 0)], ['yes', 'no', 'no'], 'claude');
  equal([c({ loggedIn: true }, 1), c({ loggedIn: 'true' }), c({ loggedIn: 1 }), c({}), c('[]'), c('null'), c('<html>'), c(''), c('Logged in', 0)], ['unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown'], 'claude: surprises');
  equal(c('Not logged in', 1), 'no', 'claude: plain text of a program that does not print JSON');
  equal([x('', 'Logged in using ChatGPT\n', 0), x('Logged in using an API key', '', 0), x('', 'Not logged in\n', 1)], ['yes', 'yes', 'no'], 'codex');
  equal([x('', 'Logged in', 1), x('', 'Not logged in', 0), x('', '', 0), x('', 'Unexpected ' + EMAIL, 0), x('', 'Unexpected ' + EMAIL, 1), x('Welcome\nLogged in', '', 0)], ['unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown'], 'codex: surprises');
  for (const r of [c({ loggedIn: true, email: EMAIL }), x('', `Logged in as ${EMAIL}`, 0), x('', 'x ' + EMAIL, 1)]) check(['yes', 'no', 'unknown'].includes(r) && !r.includes('@'), 'only the word comes back');
  equal([S.connectionOf(false, 'yes'), S.connectionOf(true, 'yes'), S.connectionOf(true, 'no'), S.connectionOf(true, 'unknown'), S.connectionOf(false, 'no')], ['missing', 'ready', 'out', 'unknown', 'missing'], 'the four states');
});
await test('The sign-in command is a fixed list: exactly "auth login" and "login", never anything else', () => {
  equal([S.signInArgs('claude'), S.signInArgs('codex')], [['auth', 'login'], ['login']], 'fixed');
  for (const bad of ['Claude', 'claude ', 'claude;calc', 'terminal', '__proto__', 'constructor', 'toString', '', null, undefined, 5, {}, ['claude']]) { let threw = false; try { S.signInArgs(bad); } catch { threw = true; } check(threw, 'refused: ' + JSON.stringify(bad)); }
  const r = S.signInArgs('claude'); r.push('--evil'); equal(S.signInArgs('claude'), ['auth', 'login'], 'a changed copy does not change the list');
  equal([S.LOGIN_CHECK.claude, S.LOGIN_CHECK.codex], [['auth', 'status'], ['login', 'status']], 'the questions');
  equal(Object.values(S.DOCS).every(u => /^https:\/\/[a-z.]+\/[\w/-]+$/.test(u)), true, 'the guide addresses are plain https links');
});
setMode({ claude: { state: 'yes' }, codex: { state: 'no' } });
const adv = (extra = {}) => new AD.Advisor({ folder: ROOT + '/adv', overrides: { claude: LOGIN, codex: LOGIN }, timeoutMs: 5000, ...extra });
await test('Asking a program: the four answers, a clean environment, our empty folder, exactly the fixed arguments, and only a word comes back', async () => {
  process.env.ANTHROPIC_API_KEY = 'sk-test-should-not-pass'; process.env.TERMINAL_HOOK_TOKEN = 'secret-token'; process.env.CLAUDECODE = '1'; process.env.FAKE_LOGIN_DIR = FAKE;
  try {
    const ad = adv(); equal([await ad.loginStatus('claude'), await ad.loginStatus('codex')], ['yes', 'no'], 'yes and no');
    setMode({ claude: { state: 'junk' }, codex: { state: 'junk' } }); equal([await ad.loginStatus('claude'), await ad.loginStatus('codex')], ['unknown', 'unknown'], 'junk, with an e-mail in it');
    setMode({ claude: { state: 'noisy' }, codex: { state: 'noisy', exit: 3 } }); equal([await ad.loginStatus('claude'), await ad.loginStatus('codex')], ['yes', 'unknown'], 'a surprising exit code is unknown');
    equal(await ad.loginStatus('terminal'), 'unknown', 'not a program'); equal(await adv({ overrides: { claude: false, codex: false } }).loginStatus('claude'), 'unknown', 'not installed');
    const calls = lines(CALLS); check(calls.length >= 6, 'the stand-in was asked'); const first = calls[0];
    equal(calls.map(k => k.argv.join(' ')).slice(0, 2), ['auth status', 'login status'], 'exactly the fixed questions'); check(first.cwd.replace(/\\/g, '/').endsWith('/adv/empty'), 'our empty folder: ' + first.cwd);
    check(!first.envNames.some(n => /^(ANTHROPIC_.*|OPENAI_.*|TERMINAL_.*|CLAUDECODE|CLAUDE_CODE_.*)$/i.test(n)), 'clean environment: ' + first.envNames.filter(n => /^(ANTHROPIC|OPENAI|TERMINAL|CLAUDE)/i.test(n)).join(','));
  } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.TERMINAL_HOOK_TOKEN; delete process.env.CLAUDECODE; }
});
await test('Asking a program that hangs: it is unknown after the time limit and the process is gone', async () => {
  setMode({ claude: { state: 'hang' }, codex: { state: 'hang' } }); const before = lines(CALLS).length, t0 = Date.now(), ad = adv(); process.env.FAKE_LOGIN_DIR = FAKE;
  const r = await ad.loginStatus('claude', 1200); const took = Date.now() - t0; equal(r, 'unknown', 'unknown'); check(took >= 1100 && took < 6000, 'after the limit, not before and not much later: ' + took);
  const pid = lines(CALLS).slice(before).at(-1).pid; check(await until({ wait: ms => new Promise(o => setTimeout(o, ms)) }, () => !alive(pid), 8000), 'the hanging process was ended'); equal(ad.probes.size, 0, 'nothing is kept');
  const p = ad.loginStatus('codex', 30000); await new Promise(o => setTimeout(o, 700)); ad.cancelProbes(true); equal(await Promise.race([p, new Promise(o => setTimeout(() => o('late'), 6000))]), 'unknown', 'the app quitting ends a question');
});
await test('Both connections at once: a failing question is "unknown", a missing program "missing", and nothing but the four words goes back', async () => {
  const fake = { available: () => ({ claude: true, codex: false }), loginStatus: async () => { throw new Error('boom ' + EMAIL); } };
  const r = await S.connections(fake, 100); equal(r, { claude: 'unknown', codex: 'missing' }, 'states'); check(!JSON.stringify(r).includes('@'), 'no text of the error');
  const ok = await S.connections({ available: () => ({ claude: true, codex: true }), loginStatus: async p => p === 'claude' ? 'yes' : 'no' }, 100); equal(ok, { claude: 'ready', codex: 'out' }, 'ready and out');
});

/* ---------- The app: first start ---------- */
setMode({ claude: { state: 'yes' }, codex: { state: 'no' } });
let a = await launch({ dataDir: T + '/ud-setup', env: ENV() }); await a.wait(1500);
await test('A first start shows the setup: step 1 of 4, English chosen, the focus inside, Back is there but off', async () => {
  check(await urlOpen(a), 'the setup opens by itself'); const v = await view(a);
  equal([v.count, v.title, v.step], [count(1), say('setup.lang.title'), 0], 'step 1');
  equal(await a.js(`[...document.querySelectorAll('#setupDialog [role=radio]')].map(r => r.dataset.setupLang + ':' + r.getAttribute('aria-checked'))`), ['en:true', 'de:false'], 'English is chosen'); equal(await a.js(`document.querySelector('#setupDialog').contains(document.activeElement)`), true, 'the focus is inside');
  equal(await a.js(`document.querySelector('#setupDialog [data-setup=back]').disabled`), true, 'Back is off on step 1'); equal(await a.js('setupDone'), false, 'not done yet'); equal(await a.js('document.documentElement.lang'), 'en', 'English');
});
await test('Step 1: a click on Deutsch switches at once, the setup stays open on the same step and speaks German, and so back', async () => {
  await a.click('#setupDialog [data-setup-lang="de"]'); await a.wait(300); let v = await view(a);
  equal([v.open, v.count, v.title, v.step], [true, count(1, 'de'), say('setup.lang.title', {}, 'de'), 0], 'German, same step'); check(v.text.includes(say('setup.skip', {}, 'de')) && v.text.includes(say('setup.next', {}, 'de')), 'the buttons too');
  equal(await a.js(`document.querySelector('#setupDialog').getAttribute('aria-label')`), say('setup.aria', {}, 'de'), 'the label of the dialog'); equal(await a.js('document.documentElement.lang + settings.lang'), 'dede', 'the app follows');
  equal(await a.js(`document.querySelector('#setupDialog').contains(document.activeElement)`), true, 'the focus stays inside');
  await a.click('#setupDialog [data-setup-lang="en"]'); await a.wait(300); v = await view(a); equal([v.open, v.count, await a.js('settings.lang')], [true, count(1), 'en'], 'English again');
});
await test('Step 2: the real state of both programs (Claude ready, Codex not signed in), asked once each with the fixed question, and the Codex hint', async () => {
  const before = lines(CALLS).length; await a.click('#setupDialog [data-setup=next]'); await asked(a); const v = await view(a); equal([v.count, v.title], [count(2), say('setup.conn.title')], 'step 2');
  equal([await rowOf(a, 'claude'), await rowOf(a, 'codex')], [{ state: 'ready', text: say('setup.state.ready'), buttons: [] }, { state: 'out', text: say('setup.state.out'), buttons: ['signin'] }], 'rows');
  check(v.text.includes(say('setup.codex.hooks', { n: 10 })), 'the hint with the 10 entries'); check(v.text.includes(say('setup.conn.fine')), 'what the app does and does not do');
  const calls = lines(CALLS).slice(before); equal(calls.map(k => k.argv.join(' ')).sort(), ['auth status', 'login status'], 'one question each'); check(calls.every(k => !k.envNames.some(n => /^(ANTHROPIC_|OPENAI_|TERMINAL_|CLAUDECODE)/i.test(n))), 'clean environment');
  equal(await a.js(`document.querySelector('#setupDialog [data-setup=next]').disabled`), false, 'Next is always possible');
});
await test('A switch of the language in the middle keeps the setup open on the same step, redrawn in the new language, with the states kept', async () => {
  await useLanguage(a, 'de'); let v = await view(a); equal([v.open, v.count, v.title, v.step], [true, count(2, 'de'), say('setup.conn.title', {}, 'de'), 1], 'German, step 2');
  equal([(await rowOf(a, 'claude')).text, (await rowOf(a, 'codex')).text], [say('setup.state.ready', {}, 'de'), say('setup.state.out', {}, 'de')], 'states in German'); check(v.text.includes(say('setup.codex.hooks', { n: 10 }, 'de')), 'the hint in German');
  await useLanguage(a, 'en'); v = await view(a); equal([v.open, v.count], [true, count(2)], 'and back');
});
await test('Check again asks both programs again and shows the new state (Claude signed out in the meantime)', async () => {
  const before = lines(CALLS).length; setMode({ claude: { state: 'no' }, codex: { state: 'no' } }); await a.click('#setupDialog [data-setup=recheck]'); await asked(a); await a.wait(200);
  equal((await rowOf(a, 'claude')).buttons, ['signin'], 'now Claude can sign in'); equal(lines(CALLS).length - before, 2, 'two questions');
});
await test('Sign in starts a normal terminal window with exactly "codex login" and then exactly "claude auth login", the setup steps aside and "Continue setup" in the top bar returns to step 2', async () => {
  await a.click('#setupDialog [data-setup=signin][data-provider="codex"]'); check(await until(a, () => lines(CODEX_OUT).length >= 1, 20000), 'the stand-in was started');
  equal(await a.js('setupIsOpen()'), false, 'the setup stepped aside'); equal(lines(CODEX_OUT).map(k => k.argv), [['login']], 'exactly "login", nothing else'); equal(await a.js('setupDone'), false, 'not done by this');
  equal(await a.js(`order.map(id => [panes[id].kind, panes[id].folder.replace(/\\\\/g, '/')])`), [['terminal', HOME.replace(/\\/g, '/')]], 'a terminal window in the home folder'); check((await a.js(`document.querySelector('#toast').textContent`)).includes(say('setup.continue')), 'the toast says how to come back'); equal(await a.js(`document.querySelector('#topbar [data-cmd="setup"]')?.innerText.trim()`), say('setup.continue'), 'the way back is in the top bar');
  await a.click('#topbar [data-cmd="setup"]'); check(await urlOpen(a), 'the setup is back'); equal(await a.js(`document.querySelector('#topbar [data-cmd="setup"]') === null`), true, 'the button is gone again'); await asked(a); let v = await view(a); equal([v.count, v.step], [count(2), 1], 'at step 2');
  await a.click('#setupDialog [data-setup=signin][data-provider="claude"]'); check(await until(a, () => lines(CLAUDE_OUT).length >= 1, 20000), 'the Claude stand-in was started');
  equal(lines(CLAUDE_OUT).map(k => k.argv), [['auth', 'login']], 'exactly "auth login": the settings file of the app does not get in the way'); equal(lines(CODEX_OUT).length, 1, 'Codex was not started again');
  equal(await a.js('order.length'), 2, 'two windows'); equal(await a.js(`order.map(id => panes[id].kind)`), ['terminal', 'terminal'], 'both plain terminals, they come back as plain terminals');
  await ready(a, 'w1'); await ready(a, 'w2');
});
await test('A sign-in window cannot be asked for in any other way: another kind, another name, an injected word', async () => {
  const ask = o => a.js(`bridge.start(${JSON.stringify({ id: 'w9', folder: HOME.replace(/\\/g, '/'), cols: 80, rows: 24, ...o })})`);
  for (const bad of [{ kind: 'claude', signIn: 'claude' }, { kind: 'codex', signIn: 'codex' }, { kind: 'terminal', signIn: 'claude; calc' }, { kind: 'terminal', signIn: 'terminal' }, { kind: 'terminal', signIn: '' }, { kind: 'terminal', signIn: ['claude'] }, { kind: 'terminal', signIn: null }, { kind: 'terminal', signIn: '__proto__' }]) equal((await ask(bad)).error, 'invalid', 'refused ' + JSON.stringify(bad));
  equal(lines(CLAUDE_OUT).length + lines(CODEX_OUT).length, 2, 'nothing was started by these');
});
await test('The palette cannot be opened over the setup, and the setup is in the palette and in the settings', async () => {
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); await a.press('p', 'CS'); await a.wait(300); equal(await a.js(`document.querySelector('#palette').open`), false, 'no palette over the setup');
  await a.press('Escape'); await a.wait(300); equal(await a.js('setupIsOpen()'), false, 'Esc closes it');
  await a.press('p', 'CS'); await a.wait(300); await a.type('again'); await a.wait(300); check((await a.js(`document.querySelector('#hits').innerText`)).includes(say('setup.command')), 'in the palette: ' + say('setup.command'));
  await a.press('Enter'); check(await urlOpen(a), 'Enter in the palette opens it'); equal((await view(a)).step, 0, 'at step 1'); await a.press('Escape'); await a.wait(300);
  await a.click('#topbar [data-cmd="settings"]'); await a.wait(300); check((await a.js(`document.querySelector('#settingsMenu').innerText`)).includes(say('setup.command')), 'in the settings'); await a.js(`document.querySelector('#settingsMenu [data-cmd="setup"]').scrollIntoView({ block: 'center' }); 0`); await a.wait(200); await a.click('#settingsMenu [data-cmd="setup"]'); check(await urlOpen(a), 'a click opens it');
  await a.press('Escape'); await a.wait(300);
});
await test('Esc counts as done and changes nothing: tips stay off even after a choice, and the language stays as it was set', async () => {
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]'); equal((await view(a)).count, count(3), 'step 3');
  await a.click('#setupDialog [data-setup-tips="claude"]'); equal(await a.js(`document.querySelector('#setupDialog [data-setup-tips="claude"]').getAttribute('aria-checked')`), 'true', 'Claude chosen in the dialog');
  await a.press('Escape'); await a.wait(400); equal(await a.js('[setupIsOpen(), setupDone, tipsPrefs.on, tipsOn()]'), [false, true, false, false], 'closed, done, tips off');
  const saved = JSON.parse(readFileSync(T + '/ud-setup/state.json', 'utf8')); equal([saved.setup, saved.tips.on], [{ done: true }, false], 'saved: done, tips off');
});
await test('Skip counts as done and changes nothing, in every step', async () => {
  for (let step = 0; step < 4; step++) {
    await a.js('setupDone = false; COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); for (let i = 0; i < step; i++) await a.click('#setupDialog [data-setup=next]'); equal((await view(a)).count, count(step + 1), 'step ' + (step + 1));
    if (step === 2) await a.click('#setupDialog [data-setup-tips="claude"]'); await a.click('#setupDialog [data-setup=skip]'); await a.wait(300); equal(await a.js('[setupIsOpen(), setupDone, tipsPrefs.on, settings.lang]'), [false, true, false, 'en'], 'skipped in step ' + (step + 1));
  }
});
await test('Tips: a deliberate choice switches them on, only on the way forward, with the same setting as the observer; Back keeps the choice; the last step says Done when a window is open', async () => {
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]'); await asked(a).catch(() => {});
  const v = await view(a); equal([v.title, v.count], [say('tips.name'), count(3)], 'step 3'); check(v.text.includes(say('tips.fine')) && v.text.includes(say('tips.uses', { name: 'Claude' })) && v.text.includes(say('tips.uses', { name: 'Codex' })), 'the honest text of the question');
  equal(await a.js(`[...document.querySelectorAll('#setupDialog [data-setup-tips]')].map(r => r.dataset.setupTips + ':' + r.getAttribute('aria-checked') + ':' + r.disabled)`), ['off:true:false', 'claude:false:false', 'codex:false:false'], 'Off is chosen, both installed ones can be chosen');
  await a.press('ArrowDown'); equal(await a.js(`document.activeElement.dataset.setupTips + ':' + document.activeElement.getAttribute('aria-checked')`), 'claude:true', 'the arrow key chooses Claude'); equal(await a.js('tipsPrefs.on'), false, 'nothing is on yet');
  await a.click('#setupDialog [data-setup=next]'); await a.wait(500); equal((await view(a)).count, count(4), 'step 4'); equal(await a.js('[tipsPrefs.on, tipsPrefs.provider, tipsOn()]'), [true, 'claude', true], 'on, written by Claude: the same setting');
  equal(await a.js(`document.querySelector('#setupDialog [data-setup=next]').textContent.trim()`), say('setup.done'), 'Done, because a window is open'); await a.click('#setupDialog [data-setup=back]'); equal(await a.js(`document.querySelector('#setupDialog [data-setup-tips="claude"]').getAttribute('aria-checked')`), 'true', 'Back shows the choice');
  await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]'); await a.wait(400); equal(await a.js('[setupIsOpen(), setupDone]'), [false, true], 'Done closes it');
  const saved = JSON.parse(readFileSync(T + '/ud-setup/state.json', 'utf8')); equal([saved.tips, saved.setup], [{ on: true, provider: 'claude' }, { done: true }], 'saved like the observer saves it');
  equal(await a.js('tipsOn()'), true, 'the observer sees the same');
});
await test('Tips: with tips on, the step starts on the current writer, and a click on Off switches them off on the way forward', async () => {
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]');
  equal(await a.js(`[...document.querySelectorAll('#setupDialog [data-setup-tips]')].filter(r => r.getAttribute('aria-checked') === 'true').map(r => r.dataset.setupTips)`), ['claude'], 'what is on stays chosen: Enter does not turn it off');
  await a.press('Enter'); await a.wait(400); equal((await view(a)).count, count(4), 'Enter goes on'); equal(await a.js('tipsOn()'), true, 'and changes nothing');
  await a.click('#setupDialog [data-setup=back]'); await a.click('#setupDialog [data-setup-tips="off"]'); await a.click('#setupDialog [data-setup=next]'); await a.wait(400); equal(await a.js('[tipsPrefs.on, tipsOn()]'), [false, false], 'off');
  await a.click('#setupDialog [data-setup=skip]'); await a.wait(300);
});
await test('Both languages and the narrowest width: Back and Next never move, the height does not jump, nothing is cut off, only three font sizes', async () => {
  const geometry = () => a.js(`(()=>{const d=document.querySelector('#setupDialog'),r=d.getBoundingClientRect(),b=d.querySelector('[data-setup=back]').getBoundingClientRect(),n=d.querySelector('[data-setup=next]').getBoundingClientRect(),s=d.querySelector('.setup-body'),k=d.querySelector('[data-setup=skip]').getBoundingClientRect();
    return { h: Math.round(r.height), top: Math.round(r.top), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, back: [Math.round(b.left), Math.round(b.top)], next: [Math.round(n.right), Math.round(n.top)], skip: [Math.round(k.right), Math.round(k.top)], cut: s.scrollHeight - s.clientHeight, wide: d.scrollWidth - d.clientWidth }})()`);
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); const sizes = new Set();
  for (const [w, h] of [[1000, 700], [640, 640]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await a.wait(400);
    for (const lang of ['en', 'de']) { await useLanguage(a, lang); const all = [];
      for (let step = 0; step < 4; step++) { await a.js(`setupGo(${step}); 0`); await asked(a).catch(() => {}); await a.wait(250); const g = await geometry(); all.push(g); equal([g.inside, g.cut <= 1, g.wide <= 0], [true, true, true], `${w} ${lang} step ${step + 1}: inside the window, nothing cut off, no sideways scroll: ${JSON.stringify(g)}`); (await a.js(FONT_SIZES)).forEach(x => sizes.add(x)); }
      equal([...new Set(all.map(g => g.h))].length + [...new Set(all.map(g => g.top))].length, 2, `${w} ${lang}: the height does not jump`); equal([...new Set(all.map(g => g.back.join()))].length + [...new Set(all.map(g => g.next.join()))].length + [...new Set(all.map(g => g.skip.join()))].length, 3, `${w} ${lang}: Back, Next and Skip stay where they are`); }
  }
  await a.send('Emulation.clearDeviceMetricsOverride'); await useLanguage(a, 'en'); check([...sizes].every(x => ['12px', '13px', '16px'].includes(x)), 'font sizes: ' + [...sizes].join(' '));
  await a.press('Escape'); await a.wait(200);
});
await test('Keyboard only: Tab stays inside the setup (focus trapped), and the focus returns to the window afterwards', async () => {
  await a.js('COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open');
  const seen = new Set(); for (let i = 0; i < 14; i++) { await a.press('Tab'); seen.add(await a.js('document.activeElement.outerHTML.slice(0, 60)')); check(await a.js(`document.querySelector('#setupDialog').contains(document.activeElement)`), 'the focus left the setup at Tab ' + (i + 1)); }
  for (let i = 0; i < 6; i++) { await a.press('Tab', 'S'); check(await a.js(`document.querySelector('#setupDialog').contains(document.activeElement)`), 'the focus left the setup at Shift+Tab ' + (i + 1)); }
  check(seen.size >= 3, 'Tab really moves the focus: ' + seen.size); await a.press('Escape'); await a.wait(400); check(await until(a, () => a.js(`!!document.activeElement.closest('.pane')`), 3000), 'the focus is in a terminal again: ' + await a.js('document.activeElement.tagName + "." + document.activeElement.className'));
});
await test('Setup of the first start: no script errors, the stand-ins were only asked, never the real programs', async () => { equal([a.errors, a.mainErrors], [[], []], 'errors'); });
await quitApp(a);

/* ---------- Not installed, hanging, and the guide ---------- */
writeFileSync(CALLS, ''); setMode({ codex: { state: 'hang' } }); const SIGN0 = [lines(CLAUDE_OUT).length, lines(CODEX_OUT).length];
a = await launch({ dataDir: T + '/ud-setup-b', env: ENV({ TERMINAL_TEST_CLAUDE: 'none', TERMINAL_TEST_SETUP_MS: '1500' }) }); await a.wait(1500);
await test('Not installed: "Not installed" and the guide button; a hanging program is "could not be checked" after the time limit, and gets ended', async () => {
  check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await until(a, () => a.js('setupChecking')); equal((await rowOf(a, 'claude')).state, 'checking', 'while waiting: checking'); equal(await a.js(`document.querySelector('#setupDialog [data-setup=recheck]').disabled`), true, 'Check again waits');
  const t0 = Date.now(); await asked(a); const took = Date.now() - t0; check(took < 6000, 'the wait is limited: ' + took);
  equal([await rowOf(a, 'claude'), await rowOf(a, 'codex')], [{ state: 'missing', text: say('setup.state.missing'), buttons: ['guide'] }, { state: 'unknown', text: say('setup.state.unknown'), buttons: [] }], 'rows');
  const calls = lines(CALLS); equal(calls.map(k => k.provider), ['codex'], 'only the installed program was asked'); check(await until({ wait: ms => new Promise(o => setTimeout(o, ms)) }, () => !alive(calls[0].pid), 8000), 'the hanging process is gone');
  check((await view(a)).text.includes(say('setup.codex.hooks', { n: 10 })), 'Codex is there: the hint is shown');
});
await test('The guide button opens the fixed official address (the test run writes it to a file instead of the browser), and the app installs nothing', async () => {
  await a.click('#setupDialog [data-setup=guide][data-provider="claude"]'); await a.wait(400); equal(lines(OPEN), [S.DOCS.claude], 'the address'); equal(await a.js('setupIsOpen()'), true, 'the setup stays');
  equal(await a.js(`Promise.all([true, 'x', 'codex ', null, '__proto__', 'constructor'].map(p => bridge.setupGuide(p)))`), [false, false, false, false, false, false], 'nothing else opens'); equal(lines(OPEN).length, 1, 'still one address');
  equal([lines(CLAUDE_OUT).length, lines(CODEX_OUT).length], SIGN0, 'nothing was started');
});
await test('Check again after the program answers: the state changes, and a missing program offers no sign-in', async () => {
  setMode({ codex: { state: 'yes' } }); await a.click('#setupDialog [data-setup=recheck]'); await asked(a); await a.wait(200); equal((await rowOf(a, 'codex')).state, 'ready', 'ready'); equal((await rowOf(a, 'claude')).buttons, ['guide'], 'Claude: no sign-in button while it is missing');
  await a.click('#setupDialog [data-setup=next]'); equal(await a.js(`[...document.querySelectorAll('#setupDialog [data-setup-tips]')].map(r => r.dataset.setupTips + ':' + r.disabled)`), ['off:false', 'claude:true', 'codex:false'], 'tips: only what is installed can be chosen');
  const note = await a.js(`document.querySelector('#setupDialog [data-setup-tips="claude"]').innerText`); check(note.includes(say('tips.notInstalled.short')), 'it says why');
  await a.click('#setupDialog [data-setup-tips="claude"]'); equal(await a.js('setupTipsDraft'), 'off', 'a click on a missing one changes nothing');
  await a.press('Escape'); await a.wait(300);
});
await test('Missing, hanging: no script errors', async () => equal([a.errors, a.mainErrors], [[], []], 'errors'));
await quitApp(a);

/* ---------- An e-mail in the output must appear nowhere; Enter through all steps leaves the tips off ---------- */
writeFileSync(CALLS, ''); setMode({ claude: { state: 'junk', email: EMAIL }, codex: { state: 'noisy', email: EMAIL } });
const DATA_C = T + '/ud-setup-c'; a = await launch({ dataDir: DATA_C, env: ENV() }); await a.wait(1500);
await test('Junk and a surprising answer, with an e-mail address and keys in the output: the states are plain words, and nothing of the output is on the screen', async () => {
  check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await asked(a); await a.wait(200);
  equal([(await rowOf(a, 'claude')).state, (await rowOf(a, 'codex')).state], ['unknown', 'ready'], 'junk is unknown, the noisy but clear answer is ready'); equal((await rowOf(a, 'claude')).text, say('setup.state.unknown'), 'plain words');
  const everything = await a.js(`document.documentElement.outerHTML + '\\n' + document.body.innerText + '\\n' + JSON.stringify([setupConn, tipsData, tipsPrefs, settings])`); for (const n of [EMAIL, 'anna', 'GEHEIM', 'example.org', 'Beispiel GmbH', 'sk-ant', 'sk-proj']) check(!everything.includes(n), 'the interface shows ' + n);
  check(lines(CALLS).length === 2, 'the programs were asked: ' + lines(CALLS).length);
});
await test('Enter through all four steps leaves the tips off (Enter alone never switches them on) and ends the setup with the language unchanged', async () => {
  await a.js('setupGo(0); 0'); await a.wait(200); equal((await view(a)).count, count(1), 'step 1');
  for (const n of [2, 3, 4]) { await a.press('Enter'); await a.wait(350); equal((await view(a)).count, count(n), 'Enter goes to step ' + n); }
  equal(await a.js(`document.querySelector('#setupDialog [data-setup=next]').textContent.trim()`), say('setup.openFirst'), 'no window is open: the button opens the first one');
  await a.press('Enter'); await a.wait(500); equal(await a.js('[setupIsOpen(), setupDone, tipsPrefs.on, tipsOn(), settings.lang]'), [false, true, false, false, 'en'], 'done, tips off');
  equal(await a.js(`document.querySelector('#newDialog').open`), true, 'the question for the first terminal opened'); await a.press('Escape'); await a.wait(300);
  equal(lines(CALLS).filter(k => !/^(auth|login) status$/.test(k.argv.join(' '))).length, 0, 'the program was never called for tips');
  equal(await a.js('order.length'), 0, 'and no terminal was opened by the app');
});
await test('Enter on a choice goes on and never takes it: with Claude focused but Off chosen, Enter leaves it off', async () => {
  await a.js('setupDone = false; COMMANDS.setup.run(); 0'); check(await urlOpen(a), 'open'); await a.js('setupGo(2); 0'); await a.wait(300); await a.js(`document.querySelector('#setupDialog [data-setup-tips="claude"]').focus(); 0`);
  await a.press('Enter'); await a.wait(400); equal([(await view(a)).count, await a.js('[tipsPrefs.on, setupTipsDraft]')], [count(4), [false, 'off']], 'on to step 4, Off still chosen'); await a.press('Escape'); await a.wait(300);
});
await test('Nothing of the output is anywhere: not in the files of the app, not in the log of the main process', async () => {
  await quitApp(a); const hits = found(DATA_C, [EMAIL, 'GEHEIMGEHEIM', 'Beispiel GmbH']); equal(hits, [], 'files that contain it'); check(!a.log.includes('anna.beispiel') && !a.log.includes('GEHEIM'), 'the log of the main process');
  const state = JSON.parse(readFileSync(DATA_C + '/state.json', 'utf8')); equal(state.setup, { done: true }, 'only the fact "done" was saved');
});

/* ---------- Once and never again, a hard end, a damaged value ---------- */
setMode({ claude: { state: 'yes' }, codex: { state: 'yes' } });
const DATA_D = T + '/ud-setup-d';
a = await launch({ dataDir: DATA_D, env: ENV() }); await a.wait(1200);
await test('A hard end in the middle: it comes again at the next start', async () => {
  check(await urlOpen(a), 'open'); await a.click('#setupDialog [data-setup=next]'); await asked(a); equal(await a.js('setupDone'), false, 'not done');
  execFileSync('taskkill', ['/PID', String(a.proc.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000 }); await a.wait(1500); await a.disconnect();
  a = await launch({ dataDir: DATA_D, clean: false, env: ENV() }); await a.wait(1200); check(await urlOpen(a), 'it comes again'); equal((await view(a)).step, 0, 'from the start');
});
await test('Finished once, it never comes again by itself: not after a restart, not with panes, and only on request', async () => {
  await a.click('#setupDialog [data-setup=skip]'); await a.wait(400); equal(await a.js('setupDone'), true, 'done'); await quitApp(a);
  equal(JSON.parse(readFileSync(DATA_D + '/state.json', 'utf8')).setup, { done: true }, 'saved');
  for (let i = 0; i < 2; i++) { a = await launch({ dataDir: DATA_D, clean: false, env: ENV() }); await a.wait(2500); equal(await a.js('[setupIsOpen(), setupDone]'), [false, true], 'not again, start ' + (i + 1)); if (i === 0) await quitApp(a); }
});
await test('A damaged value counts as not done (any shape but { done: true }), checked in the loader', async () => {
  const f = o => a.js(`setupFromState(${JSON.stringify(o)})`), r = [];
  for (const v of [{ done: true }, { done: true, extra: 1 }]) r.push(await f(v)); equal(r, [true, true], 'good');
  for (const v of ['yes', 'true', 1, 5, true, [], [true], { done: 'true' }, { done: 1 }, { done: false }, { done: null }, {}, { Done: true }, null]) equal(await f(v), false, 'damaged: ' + JSON.stringify(v)); equal(await a.js('setupFromState(undefined)'), false, 'missing');
  await quitApp(a);
  for (const [name, o] of [['a text', { v: 1, setup: 'yes', order: [], panes: {} }], ['a wrong flag', { v: 1, setup: { done: 'true' }, order: [], panes: {} }]]) {
    a = await launch({ dataDir: T + '/ud-setup-damaged', state: o, env: ENV() }); await a.wait(1200); check(await urlOpen(a), name + ': it comes'); await a.press('Escape'); await a.wait(300); equal(await a.js('setupDone'), true, name + ': and ends'); await quitApp(a);
  }
  a = await launch({ dataDir: T + '/ud-setup-damaged', prepare: d => writeFileSync(d + '/state.json', '{"v":1,"setup":{"done":tr'), env: ENV() }); await a.wait(1200); check(await urlOpen(a), 'a broken state.json: it comes'); await a.press('Escape'); await a.wait(300); await quitApp(a);
});

/* ---------- An existing user after the update: the windows stay as they are ---------- */
const U = '66666666-6666-4666-8666-666666666666', cFile = HOME + '/.claude/projects/proj/' + U + '.jsonl'; mkdirSync(HOME + '/.claude/projects/proj', { recursive: true }); writeFileSync(cFile, '{}\n');
const EX = makeState(['w1', 'w2'], { dir: 'x', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }); EX.panes.w1.kind = 'claude'; EX.settings = { fontSize: 15 }; EX.active = 'w1';
writeFileSync(CLAUDE_OUT, '');
a = await launch({ dataDir: T + '/ud-setup-e', state: EX, env: ENV(), prepare: d => writeFileSync(d + '/resume.json', JSON.stringify({ v: 1, panes: { w1: { kind: 'claude', session: U, folder: FOLDER, at: Date.now() - 60000 } } })) }); await a.wait(2000);
await test('An existing user (state without the setup value) sees it once, and it blocks nothing: the shell behind it starts, the waiting window keeps waiting', async () => {
  check(await urlOpen(a), 'the setup comes'); await ready(a, 'w2'); equal(await a.js('[panes.w1.offer && !panes.w1.offer.gone, order.length, settings.fontSize]'), [true, 2, 15], 'the waiting window waits, the other windows and settings are as they were');
  await a.wait(800); equal(lines(CLAUDE_OUT).length, 0, 'nothing was started for the waiting window'); await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]'); await a.click('#setupDialog [data-setup=next]');
  equal(await a.js(`document.querySelector('#setupDialog [data-setup=next]').textContent.trim()`), say('setup.done'), 'Done'); await a.click('#setupDialog [data-setup=next]'); await a.wait(500);
  equal(await a.js('[setupIsOpen(), document.querySelector("#newDialog").open, !!panes.w1.offer, setupDone]'), [false, false, true, true], 'closed, no new question, still waiting'); equal(lines(CLAUDE_OUT).length, 0, 'still nothing started');
  check(await until(a, () => a.js(`!!document.activeElement.closest('.pane[data-id="w1"] .offer')`), 3000), 'the focus goes to the waiting window\'s button: ' + await a.js('document.activeElement.tagName + "." + document.activeElement.className'));
  equal([a.errors, a.mainErrors], [[], []], 'errors');
});
await quitApp(a);
finish();

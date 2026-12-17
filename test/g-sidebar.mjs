/* Test group: sidebar by project, topics, project pictures, Codex limits, automatic project detection. Runs alone with: npm test -- sidebar
   Part 1 are pure functions on invented folders and files (no app). Part 2 drives the real app. Nothing here reads the real ~/.claude or ~/.codex:
   the "home folder" is a test folder, the Codex session files are invented. */
import { say, launch, mkdirSync, writeFileSync, readFileSync, createRequire, execFileSync, T, test, equal, check, quitApp, text, ready, command, until, FONT_SIZES, finish } from './shared.mjs';
import { rmSync, utimesSync, appendFileSync } from 'node:fs'; import { join } from 'node:path'; import { userInfo } from 'node:os';
const rq = createRequire(import.meta.url), CW = rq('../cwd.js'), TP = rq('../topic.js'), CL = rq('../codex-limits.js'), PI = rq('../project-icons.js');
const ROOT = T + '/sidebar'; rmSync(ROOT, { recursive: true, force: true });
const put = (file, content = 'x') => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, content); };
const N = p => p.replace(/\//g, '\\').replace(/[\\]+$/, '').toLowerCase();

/* ---------- Part 1a: project detection (E) ---------- */
const HOME = ROOT + '/home', P = ROOT + '/home/work';
await test('Project detection: only a CLAUDE.md makes its folder the project, also for subfolders of it', async () => {
  put(P + '/one/CLAUDE.md'); mkdirSync(P + '/one/src/deep', { recursive: true });
  equal(N(await CW.projectOf(P + '/one', { home: HOME })), N(P + '/one'), 'the folder itself'); equal(N(await CW.projectOf(P + '/one/src/deep', { home: HOME })), N(P + '/one'), 'a subfolder');
});
await test('Project detection: only an AGENTS.md, AGENT.md, CLAUDE.local.md or .claude/CLAUDE.md does too, the name may be written in any case', async () => {
  for (const [dir, file] of [['two', 'AGENTS.md'], ['three', 'agent.MD'], ['four', 'claude.local.md'], ['five', '.claude/CLAUDE.md'], ['six', 'Claude.md']]) {
    put(`${P}/${dir}/${file}`); mkdirSync(`${P}/${dir}/sub`, { recursive: true }); equal(N(await CW.projectOf(`${P}/${dir}/sub`, { home: HOME })), N(`${P}/${dir}`), file);
  }
  mkdirSync(P + '/seven/CLAUDE.md', { recursive: true }); mkdirSync(P + '/seven/sub', { recursive: true }); equal(N(await CW.projectOf(P + '/seven/sub', { home: HOME })), N(P + '/seven/sub'), 'a folder that is called CLAUDE.md is no instruction file');
  put(P + '/eight/notes.md'); equal(N(await CW.projectOf(P + '/eight', { home: HOME })), N(P + '/eight'), 'another md file changes nothing');
});
await test('Project detection: inside a Git project the Git root stays the project, even with a CLAUDE.md in a subfolder', async () => {
  const g = P + '/gitproj'; mkdirSync(g + '/pkg/inner', { recursive: true }); execFileSync('git', ['-C', g, 'init', '-q']); put(g + '/pkg/CLAUDE.md');
  equal(N(await CW.projectOf(g + '/pkg/inner', { home: HOME })), N(g), 'the Git root, not the subfolder with the file');
});
await test('Project detection: a CLAUDE.md in the home folder makes nothing a project (also .claude/CLAUDE.md, ~/.claude, ~/.codex, ~/.agents, a drive root)', async () => {
  put(HOME + '/CLAUDE.md'); put(HOME + '/.claude/CLAUDE.md'); put(HOME + '/.claude/skills/x/AGENTS.md'); put(HOME + '/.codex/AGENTS.md'); put(HOME + '/.agents/AGENTS.md'); mkdirSync(HOME + '/other/deep', { recursive: true }); mkdirSync(HOME + '/.codex/sub', { recursive: true });
  for (const d of [HOME + '/other/deep', HOME + '/other', HOME + '/.codex/sub', HOME]) equal(N(await CW.projectOf(d, { home: HOME })), N(d), 'the folder itself: ' + d.slice(HOME.length));
  for (const d of [HOME, HOME + '/.claude', HOME + '/.codex', HOME + '/.agents', 'C:\\']) check(CW.isBoundary(d, HOME), 'a boundary: ' + d);
  check(!CW.isBoundary(HOME + '/other', HOME), 'an ordinary folder is none'); equal(await CW.instructionRoot('C:\\', HOME), null, 'a drive root is never a project');
});
await test('Project detection: at most 12 levels up, no network path', async () => {
  const base = P + '/levels'; put(base + '/CLAUDE.md'); let d = base; for (let i = 0; i < 13; i++) d += '/l' + i; mkdirSync(d, { recursive: true });
  const near = base + '/l0/l1/l2/l3/l4/l5/l6/l7/l8/l9/l10/l11'; equal(N(await CW.projectOf(near, { home: HOME })), N(base), 'twelve levels up is still found');
  equal(N(await CW.projectOf(near + '/l12', { home: HOME })), N(near + '/l12'), 'thirteen levels up is not'); equal(await CW.instructionRoot('\\\\server\\share\\proj', HOME), null, 'network path'); equal(await CW.instructionRoot('//server/share/proj', HOME), null, 'network path with slashes');
});
await test('Neighbor projects: only direct neighbors with .git or an instruction file, known ones and boundaries left out, at most 200 folders', async () => {
  const n = ROOT + '/neighbors'; for (const d of ['known', 'withgit/.git', 'withagents', 'plain', 'empty']) mkdirSync(`${n}/${d}`, { recursive: true }); put(n + '/withagents/AGENTS.md'); put(n + '/plain/readme.md'); put(n + '/file.txt'); mkdirSync(n + '/plain/deep/.git', { recursive: true });
  const r = (await CW.suggestProjects([n + '/known'], { home: HOME })).map(N).sort(); equal(r, [N(n + '/withagents'), N(n + '/withgit')], 'with and without the mark');
  equal(await CW.suggestProjects([n + '/known', n + '/withgit'], { home: HOME }).then(l => l.map(N)), [N(n + '/withagents')], 'a known project is not suggested again'); equal(await CW.suggestProjects(['relative', '\\\\srv\\x\\y', 5, null], { home: HOME }), [], 'rubbish and network paths');
  const m = ROOT + '/many'; for (let i = 0; i < 260; i++) mkdirSync(`${m}/d${String(i).padStart(3, '0')}`, { recursive: true }); for (const i of ['010', '250']) mkdirSync(`${m}/d${i}/.git`, { recursive: true }); mkdirSync(m + '/known', { recursive: true });
  const big = (await CW.suggestProjects([m + '/known'], { home: HOME, maxFolders: 200, ms: 5000 })).map(x => x.slice(-4)); check(big.includes('d010') && !big.includes('d250'), 'only 200 folders are looked at: ' + big);
});
await test('Instruction text for the picture: only the first 8 KB, never more', async () => {
  put(P + '/hint/CLAUDE.md', 'Wetter ' + 'x'.repeat(9000) + ' ZEBRAENDE'); const t = await CW.instructionText(P + '/hint'); check(t.startsWith('wetter') && t.length <= CW.HINT_BYTES && !t.includes('zebraende'), 'length ' + t.length); equal(await CW.instructionText(P + '/none'), '', 'no file, no text');
});

/* ---------- Part 1b: topic from title and prompt ---------- */
await test('Topic: the spinner and state marks in front go, general titles, paths and shell names are no topic', () => {
  const t = x => TP.topicFromTitle(x, { project: 'C:\\dev\\mein-projekt' });
  equal([t('⠂ Fix login bug'), t('✳ Antwort mit ok'), t('◐ Claude Code'), t('* Refactor the parser')], ['Fix login bug', 'Antwort mit ok', null, 'Refactor the parser'], 'spinner and marks');
  for (const g of ['Claude Code', '✳ Claude Code', 'claude', 'Claude Code v2.1.5', 'Windows PowerShell', 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '/usr/bin/zsh', '~/dev', 'cmd.exe', 'mein-projekt', 'claude --model haiku', '', '   ', '⠂ ']) equal(t(g), null, 'general: ' + g);
  equal([t(undefined), t(5), t(null)], [null, null, null], 'not a string');
});
await test('Topic: control, direction and zero width characters go, long titles are cut, HTML stays text', () => {
  equal(TP.topicFromTitle('ab\u0007c\u202Edef\u200Bg\nh'), 'ab c def g h', 'control and direction characters'); const long = TP.topicFromTitle('x'.repeat(500)); check(long.length === TP.MAX_TOPIC && long.endsWith('…'), 'length ' + long.length);
  equal(TP.topicFromTitle('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>', 'the text is left as it is, the interface shows it as text'); equal(TP.cleanLabel('  Mein \u202Ename\n  hier  '), 'Mein name hier', 'own name'); equal(TP.cleanLabel('y'.repeat(100)).length, TP.MAX_LABEL, 'own name is limited');
  const t0 = Date.now(); TP.topicFromTitle('a'.repeat(50000) + '\u200b'.repeat(50000)); TP.topicFromPrompt('token-'.repeat(20000)); check(Date.now() - t0 < 1500, 'long input does not hang: ' + (Date.now() - t0) + ' ms');
});
await test('Topic from the prompt: first line, secrets removed, slash commands and system texts give nothing', () => {
  equal(TP.topicFromPrompt('Bitte fixe den Login\nund dann den Rest'), 'Bitte fixe den Login', 'first line'); const s = TP.topicFromPrompt('Nutze api_key=sk-ant-abcdefghijklmnop1234567890 jetzt'); check(!s.includes('sk-ant') && !s.includes('abcdefghijklmnop'), 'secret: ' + s);
  equal([TP.topicFromPrompt('/clear'), TP.topicFromPrompt('<system-reminder>x'), TP.topicFromPrompt(''), TP.topicFromPrompt(7)], [null, null, null, null], 'nothing'); equal(TP.topicFromPrompt(`Datei C:\\Users\\${userInfo().username}\\x lesen`).includes(userInfo().username), false, 'user name in paths'); check([...TP.topicFromPrompt('w'.repeat(300))].length <= TP.MAX_PROMPT_TOPIC, 'limited');
});
await test('Topics per window: title, session name and prompt in order, only while Claude runs, nothing stays after the session', () => {
  const T1 = new TP.Topics(), run = { running: true, project: 'C:\\x\\p' }, idle = { running: false, project: 'C:\\x\\p' };
  equal(T1.title('w1', '⠂ Old shell title', idle), null, 'a title before Claude runs shows nothing'); equal(T1.refresh('w1', run), null, 'and is not kept for later'); equal(T1.title('w1', '⠂ Fix login', run), 'Fix login', 'a title while Claude runs counts'); equal(T1.title('w1', '✳ Claude Code', run), null, 'a general title between tasks keeps the topic');
  equal(T1.prompt('w1', 'Ganz anderer Auftrag', run), null, 'the prompt is only the fallback'); equal(T1.sessionName('w1', 'Eigener Name', run), 'Eigener Name', 'the session name goes first'); equal(T1.sessionName('w1', '', run), 'Fix login', 'without it the title again');
  equal(T1.end('w1'), '', 'the session is over: nothing stays'); equal(T1.refresh('w1', run), null, 'the old title does not come back with the next session'); equal(T1.prompt('w2', 'Nur ein Auftrag', run), 'Nur ein Auftrag', 'prompt fallback when there is no title'); T1.forget('w2'); equal(T1.refresh('w2', run), null, 'forgotten window');
});

await test('Project: a home folder under Git (dotfiles) does not swallow the projects in it', async () => {
  const h = T + '/githome', p = h + '/code/app'; rq('node:fs').rmSync(h, { recursive: true, force: true }); mkdirSync(p + '/src', { recursive: true }); rq('node:child_process').execFileSync('git', ['init', '-q'], { cwd: h }); rq('node:fs').writeFileSync(p + '/AGENTS.md', 'x');
  equal(N(await CW.projectOf(p + '/src', { home: h })), N(p), 'the folder with AGENTS.md'); mkdirSync(h + '/lose', { recursive: true }); equal(N(await CW.projectOf(h + '/lose', { home: h })), N(h + '/lose'), 'a folder without anything stays itself'); equal(N(await CW.projectOf(p + '/src', { home: T + '/anders' })), N(h), 'control: elsewhere the Git root counts');
});
await test('Codex: with very many session files the newest folders are looked at first', async () => {
  const b = T + '/many/sessions'; rq('node:fs').rmSync(T + '/many', { recursive: true, force: true }); for (const d of ['2025/01/01', '2026/12/17', '2026/02/03']) { mkdirSync(b + '/' + d, { recursive: true }); rq('node:fs').writeFileSync(b + '/' + d + '/r.jsonl', '{}'); }
  const seen = [], real = rq('node:fs').promises.stat; rq('node:fs').promises.stat = p => { seen.push(String(p).replace(/\\/g, '/').slice(b.length + 1, b.length + 11)); return real(p); }; try { await rq('../codex-limits.js').listFiles(b); } finally { rq('node:fs').promises.stat = real; } equal(seen, ['2026/12/17', '2026/02/03', '2025/01/01'], 'order');
});
/* ---------- Part 1c: pictures ---------- */
await test('Picture: words in the name first, then the start of the instruction file, otherwise a checksum that avoids pictures of other projects', () => {
  const by = (name, text, taken) => PI.chooseIcon({ name, text, taken });
  for (const n of ['Preise', 'Messenger', 'Essentials', 'Planung']) equal([n, by(n).by], [n, 'hash'], 'a word only in the middle or by chance is no match'); equal([by('Essen-Planer').icon, by('reiseblog').icon, by('esp32-haus').icon], ['bowl', 'map', 'chip'], 'real matches');
  equal([by('JapanPfad').icon, by('nihongo-app').icon, by('minecraft-render').icon, by('Blender-Tools').icon, by('terminal-entwurf').icon, by('esp32-sensor').icon, by('wetterstation').icon, by('Musik-Player').icon, by('Buchhaltung').icon, by('rechnungen').icon, by('fotos').icon, by('Reise-Karte').icon, by('docs').icon],
    ['torii', 'torii', 'block', 'block', 'console', 'chip', 'weather', 'music', 'receipts', 'receipts', 'camera', 'map', 'book'], 'words of the first ten pictures');
  equal([by('Schmuck-Shop').icon, by('rezepte').icon, by('kurs-tracker').icon, by('trading-bot').icon, by('nora').icon, by('agent-x').icon, by('raketen-rakete').icon, by('garten').icon], ['ring', 'bowl', 'chart', 'chart', 'robot', 'robot', 'rocket', 'plant'], 'words of the six new pictures');
  equal(by('stringify').by, 'hash', 'a short word must stand alone ("bot" in "robotics" does not count, "ring" is no word)'); equal(by('xyz', 'Dieses Projekt sammelt Wetter Wetterdaten wetter und Wetterkarten').icon, 'weather', 'text with several hits'); equal(by('xyz', 'Einmal Wetter').by, 'hash', 'one hit in the text is not enough');
  equal(by('japan', 'wetter wetter wetter wetter').icon, 'torii', 'the name counts more than the text'); const h = by('zzz-unknown').icon; check(PI.ICON_NAMES.includes(h), 'a checksum picture'); equal(by('zzz-unknown').icon, h, 'always the same');
  const free = by('zzz-unknown', '', [h]).icon; check(free !== h, 'avoids the picture of another project'); equal(by('zzz-unknown', '', PI.ICON_NAMES).icon, h, 'all taken: the checksum picture');
  const t0 = Date.now(); PI.chooseIcon({ name: 'x', text: 'wetter '.repeat(100000) }); check(Date.now() - t0 < 1500, 'a long text does not hang');
});

/* ---------- Part 1d: Codex limits (D) ---------- */
const CODEX = ROOT + '/codex/sessions', ts = s => new Date(s * 1000).toISOString();
const tokenLine = (at, p, s, extra = {}) => JSON.stringify({ timestamp: ts(at), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 5 } }, rate_limits: { limit_id: 'codex', primary: { used_percent: p, window_minutes: 300, resets_at: at + 7200 }, secondary: { used_percent: s, window_minutes: 10080, resets_at: at + 4 * 86400 }, plan_type: 'plus', ...extra } } });
const msgLine = t => JSON.stringify({ timestamp: ts(1), type: 'response_item', payload: { type: 'message', content: [{ type: 'output_text', text: t }] } });
const SECRET_TALK = 'GEHEIMES-GESPRAECH-4711', now = Math.floor(Date.now() / 1000);
const codexFile = (name, lines, ageMin = 0) => { const f = `${CODEX}/2026/12/17/${name}.jsonl`; put(f, lines.join('\n') + '\n'); const t = new Date(Date.now() - ageMin * 60000); utimesSync(f, t, t); return f; };
await test('Codex limits: the newest value wins (by time, across files), a broken line does not disturb, the period comes from the data', async () => {
  rmSync(ROOT + '/codex', { recursive: true, force: true });
  codexFile('old', [tokenLine(now - 3000, 90, 70), msgLine(SECRET_TALK)], 50); codexFile('new', [tokenLine(now - 600, 20, 8), '{"timestamp": broken', msgLine(SECRET_TALK), tokenLine(now - 300, 26, 9), '{"payload":{"type":"token_count","rate_limits":{"primary":"x"}}}', '{"timestamp":"' + ts(now - 100) + '","payload":{"type":"token_count","rate_limits":'], 5);
  const r = await CL.readCodexLimits({ base: CODEX }); equal(r.windows.map(w => [w.pct, w.minutes]), [[26, 300], [9, 10080]], 'the newest line of the newest file, not the older 90 %'); equal(r.at, (now - 300) * 1000, 'time of the report');
  check(!JSON.stringify(r).includes(SECRET_TALK) && Object.keys(r).sort().join() === 'at,windows' && Object.keys(r.windows[0]).sort().join() === 'minutes,pct,resets', 'only the numbers of rate_limits are taken over');
  codexFile('older-file-newer-line', [tokenLine(now - 60, 41, 12)], 400); equal((await CL.readCodexLimits({ base: CODEX })).windows[0].pct, 41, 'a newer line wins even in a file with an older change time'); rmSync(CODEX + '/2026/12/17/older-file-newer-line.jsonl');
  equal(CL.windowKind(300), { kind: 'hours', n: 5 }, '5 h'); equal(CL.windowKind(10080), { kind: 'week' }, 'week'); equal(CL.windowKind(1440), { kind: 'hours', n: 24 }, 'a day'); equal(CL.windowKind(60 * 24 * 14), { kind: 'days', n: 14 }, 'two weeks');
});
await test('Codex limits: only the end of a file is read, lines of other kinds and other limit ids do not count, no folder gives null', async () => {
  const f = codexFile('tail', [tokenLine(now - 5000, 77, 55), ...Array.from({ length: 6000 }, (_, i) => msgLine('zeile ' + i + ' ' + 'y'.repeat(120))), tokenLine(now - 200, 30, 10), JSON.stringify({ timestamp: ts(now - 100), payload: { type: 'agent_message', rate_limits: { primary: { used_percent: 99, window_minutes: 300, resets_at: now + 100 } } } }), tokenLine(now - 90, 98, 98, { limit_id: 'codex_other' })], 1);
  check(readFileSync(f).length > CL.TAIL_BYTES, 'control: the file is larger than the part that is read'); const r = await CL.readCodexLimits({ base: CODEX }); equal(r.windows.map(w => w.pct), [30, 10], 'the old value beyond the end is not needed, other kinds and ids are ignored');
  equal(await CL.readCodexLimits({ base: ROOT + '/nothing-here' }), null, 'no folder'); rmSync(f); codexFile('plain', [msgLine('nur Text')], 0); equal((await CL.readCodexLimits({ base: CODEX }))?.windows.map(w => w.pct), [26, 9], 'a newest file without a report does not stop the search');
  const e = CL.parseLine(tokenLine(now, 101, -2)); equal(e, null, 'percent out of range'); equal(CL.parseLine('{"payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":5,"window_minutes":300,"resets_in_seconds":600}}},"timestamp":"' + ts(now) + '"}').windows[0].resets, now + 600, 'relative reset time');
});

/* ---------- Part 2: the app ---------- */
const A = ROOT + '/proj-alpha', B = ROOT + '/proj-beta', NB = ROOT + '/neighbors'; for (const d of [A, B]) mkdirSync(d, { recursive: true }); mkdirSync(A + '/api', { recursive: true });
const FAKE_HOME = ROOT + '/fakehome'; mkdirSync(FAKE_HOME, { recursive: true });
const PANES = (alpha, beta) => Object.fromEntries([...alpha.map(id => [id, { folder: A, kind: 'terminal' }]), ...beta.map(id => [id, { folder: B, kind: 'terminal' }])]);
const stateOf = (alpha, beta) => ({ v: 1, tree: null, order: [...alpha, ...beta], active: alpha[0], counter: alpha.length + beta.length, settings: {}, recent: [A, B, NB + '/known'], profiles: [], panes: PANES(alpha, beta) });
const ENV = { TERMINAL_TEST_SKILLS_HOME: FAKE_HOME };
async function tokens(c, ids) {
  const U = {}, TK = {};
  for (const id of ids) { await ready(c, id); await command(c, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(c, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; TK[id] = m[2]; await command(c, id, 'cls', 200); }
  const post = (id, e, body = {}) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': TK[id], 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: 's1', ...body }) });
  return { post, status: (id, body) => post(id, 'StatusLine', { model: 'Haiku 4.5', context: { pct: 10, tokens: 20000, size: 200000 }, ...body }) };
}
const title = (c, id, t) => c.js(`TERM.${id}.term.write('\\x1b]2;' + ${JSON.stringify(t)} + '\\x07'); 0`);
const rowTexts = (c, sel = '#sidebar .session') => c.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => [e.dataset.id, e.innerText.replace(/\\n+/g, ' | ')])`);
const ids = c => c.js(`[...document.querySelectorAll('#sidebar .session')].map(e => e.dataset.id)`);

const S = await launch({ dataDir: T + '/ud-sidebar', state: stateOf(['w1', 'w2', 'w3'], ['w4']), env: ENV }); await S.wait(2500);
const H = await tokens(S, ['w1', 'w2', 'w3', 'w4']);
await S.js('window.__written = []; window.__toPty = toPty; toPty = (id, d) => { if (!TERMINAL_REPLY.test(d)) window.__written.push([id, d]); return window.__toPty(id, d); }; 0');

await test('Sidebar by project: the heading shows picture, name and count, a project with one window is one entry without a doubled line', async () => {
  const h = await S.js(`[...document.querySelectorAll('#sidebar .proj')].map(p => [!!p.querySelector('.proj-head'), p.querySelector('.name').innerText, p.querySelectorAll('.session').length, !!p.querySelector('canvas[data-icon]')])`);
  equal(h, [[true, 'proj-alpha', 3, true], [false, 'proj-beta', 1, true]], 'two projects: one with a heading and three rows, one single entry'); equal(await S.js(`document.querySelector('#sidebar .proj-head .sum').innerText`), '3', 'count');
  equal(await S.js(`document.querySelectorAll('#sidebar .session.single .name').length`), 1, 'the single entry has its name once'); equal(await S.js('settings.sidebarSort'), 'project', 'default order');
  equal(await S.js(`document.querySelectorAll('#sidebar .session.single .step').length`), 0, 'no second line without a topic');
});
await test('Windows of one project can be told apart: title, session name, prompt, own name and subfolder all show up (A)', async () => {
  await H.post('w1', 'UserPromptSubmit', { prompt: 'Bitte baue die Suche um und prüfe alles' }); await H.status('w1', {}); await H.status('w2', { sessionName: 'Login reparieren' }); await H.post('w2', 'UserPromptSubmit', { prompt: 'x' });
  await H.post('w3', 'UserPromptSubmit', { prompt: 'unwichtig' }); await H.status('w3', {}); await title(S, 'w3', '⠂ Rechnungen sortieren'); await S.wait(500);
  const r = Object.fromEntries(await rowTexts(S)); check(r.w1.includes('Bitte baue die Suche um und prüfe alles'), 'prompt fallback: ' + r.w1); check(r.w2.includes('Login reparieren'), 'session name: ' + r.w2); check(r.w3.includes('Rechnungen sortieren') && !r.w3.includes('⠂'), 'title without the spinner: ' + r.w3);
  equal(new Set([r.w1, r.w2, r.w3]).size, 3, 'three different rows'); equal(await S.js(`panes.w1.topic`), 'Bitte baue die Suche um und prüfe alles', 'the interface holds the finished text');
  check(/Rechnungen sortieren/.test(await S.js(`document.querySelector('.pane[data-id="w3"] .topic').textContent`)), 'also in the pane header after the project name');
  await title(S, 'w3', '✳ Claude Code'); await S.wait(300); equal(await S.js('panes.w3.topic'), 'Rechnungen sortieren', 'a general title between tasks keeps the topic');
});
await test('Own name: double click opens the dialog, Enter saves and reaches no terminal, the name wins and is in sidebar, header and palette', async () => {
  await S.js('window.__written.length = 0'); await S.mouse('mouseMoved', ...(await S.center('#sidebar .session[data-id="w1"]')), { button: 'none' }); await S.mouse('mousePressed', ...(await S.center('#sidebar .session[data-id="w1"]')), { buttons: 1, n: 1 }); await S.mouse('mouseReleased', ...(await S.center('#sidebar .session[data-id="w1"]')), { n: 1 });
  await S.mouse('mousePressed', ...(await S.center('#sidebar .session[data-id="w1"]')), { buttons: 1, n: 2 }); await S.mouse('mouseReleased', ...(await S.center('#sidebar .session[data-id="w1"]')), { n: 2 }); await S.wait(300);
  equal(await S.js(`document.querySelector('#renameDialog').open`), true, 'the dialog opens'); equal(await S.js('document.activeElement.id'), 'renameInput', 'the input has the focus');
  await S.type('Mein Fenster eins'); await S.press('Enter'); await S.wait(500); equal(await S.js(`document.querySelector('#renameDialog').open`), false, 'closed');
  equal(await S.js('panes.w1.label'), 'Mein Fenster eins', 'saved'); check((await rowTexts(S)).find(r => r[0] === 'w1')[1].includes('Mein Fenster eins'), 'sidebar'); equal(await S.js(`document.querySelector('.pane[data-id="w1"] .topic').textContent`), 'Mein Fenster eins', 'header');
  await S.js('openPalette()'); await S.wait(200); await S.type('fenster eins'); await S.wait(200); check((await S.js('document.querySelector("#hits").innerText')).includes('Mein Fenster eins'), 'the palette finds it by the name'); await S.press('Escape'); await S.wait(200);
  equal(await S.js('window.__written'), [], 'the Enter and the typed letters reached no terminal');
  await S.js(`openRename('w1')`); await S.wait(200); await S.js(`document.querySelector('#renameInput').value = ''`); await S.press('Enter'); await S.wait(500); equal(await S.js('panes.w1.label'), '', 'empty'); check((await rowTexts(S)).find(r => r[0] === 'w1')[1].includes('Bitte baue die Suche um'), 'the automatic topic is back');
  await S.js(`openRename('w1')`); await S.wait(200); await S.js(`document.querySelector('#renameInput').value = 'Wieder ein Name'`); await S.press('Enter'); await S.wait(400);
});
await test('Own name by command: "Name window" in the palette, Escape cancels without a change', async () => {
  await S.js('openPalette()'); await S.wait(200); await S.type(say('rename.command')); await S.wait(200); await S.press('Enter'); await S.wait(300); equal(await S.js(`document.querySelector('#renameDialog').open`), true, 'the command opens the dialog');
  await S.type('zusatz'); await S.press('Escape'); await S.wait(300); equal([await S.js(`document.querySelector('#renameDialog').open`), await S.js('panes.w1.label')], [false, 'Wieder ein Name'], 'Escape changes nothing');
});
await test('A title with HTML stays text everywhere, no element and no script comes out of it', async () => {
  const evil = '<img src=x onerror="window.__pwn=1"><b>fett</b>'; await title(S, 'w2', evil); await H.status('w2', { sessionName: '' }); await S.wait(500);
  const r = Object.fromEntries(await rowTexts(S)); check(r.w2.includes(evil), 'shown as text: ' + r.w2); equal(await S.js(`document.querySelectorAll('#sidebar img, #sidebar b, .pane .head img, .pane .head b').length`), 0, 'no element made from it');
  await S.js('openPalette()'); await S.wait(200); equal(await S.js(`document.querySelectorAll('#hits img, #hits b').length`), 0, 'not in the palette either'); await S.press('Escape'); await S.wait(100); equal(await S.js('window.__pwn'), undefined, 'no script ran');
  await title(S, 'w2', '⠂ ' + 'sehr lang '.repeat(60)); await S.wait(400); check((await S.js('panes.w2.topic')).length <= 80, 'long titles are cut');
});
await test('The topic is only shown while Claude runs in the window and is gone after the session ends', async () => {
  await title(S, 'w4', '⠂ Etwas ganz anderes'); await S.wait(400); equal(await S.js('[panes.w4.topic, claudeActive(panes.w4)]'), ['', false], 'a shell title without Claude is no topic');
  check((await rowTexts(S)).find(r => r[0] === 'w3')[1].includes('Rechnungen'), 'control: w3 shows its topic'); await H.post('w3', 'SessionEnd'); await S.wait(500);
  equal(await S.js('panes.w3.topic'), '', 'the topic of the ended session is gone'); equal(await S.js(`!!document.querySelector('#sidebar .session[data-id="w3"]')?.innerText.includes('Rechnungen')`), false, 'also from the sidebar'); await H.status('w3', {}); await S.wait(300); equal(await S.js('panes.w3.topic'), '', 'it does not come back with the next report');
});
await test('Collapsed group: heading with count and most important state, a call stays visible', async () => {
  await H.post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'x' } }); await S.wait(400);
  await S.click('#sidebar .proj-head'); await S.wait(300); equal(await S.js(`document.querySelector('#sidebar .proj-head').getAttribute('aria-expanded')`), 'false', 'collapsed'); equal(await ids(S), ['w2', 'w4'], 'only the call is left of the group');
  equal(await S.js(`[document.querySelector('#sidebar .proj-head .sum').innerText, !!document.querySelector('#sidebar .proj-head .sum .glyph.waiting')]`), ['3', true], 'count and the state of the call in the heading');
  await H.post('w2', 'Interrupt'); await S.wait(300); equal(await ids(S), ['w4'], 'without a call the group is closed'); await S.click('#sidebar .proj-head'); await S.wait(300); equal(await ids(S), ['w1', 'w2', 'w3', 'w4'], 'expanded again');
});
await test('Order by project does not jump when states change', async () => {
  const before = await ids(S); await H.post('w3', 'UserPromptSubmit', { prompt: 'a' }); await H.post('w4', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'y' } }); await S.wait(300); equal(await ids(S), before, 'same order with a call and a working window');
  await H.post('w4', 'Interrupt'); await H.post('w3', 'Interrupt'); await S.wait(200);
});
await test('Order by importance: needs you, error, done, limit, working, ready; not while the pointer is over the list or an entry has the focus', async () => {
  await S.js(`updateSettings({sidebarSort:'importance'}); 0`); await S.wait(300); await S.mouse('mouseMoved', 600, 600, { button: 'none' }); await S.wait(200);
  await H.post('w1', 'UserPromptSubmit', { prompt: 'b' }); await H.post('w3', 'Stop'); await H.post('w4', 'StopFailure', { error: 'other' }); await H.post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'z' } }); await S.wait(500);
  equal(await ids(S), ['w2', 'w4', 'w3', 'w1'], 'call, error, done, working');
  const [x, y] = await S.center('#sidebar .session[data-id="w1"]'); await S.mouse('mouseMoved', x, y, { button: 'none' }); await S.wait(200); const frozen = await ids(S);
  await H.post('w1', 'Stop'); await H.post('w3', 'UserPromptSubmit', { prompt: 'c' }); await H.post('w2', 'Interrupt'); await S.wait(500); equal(await ids(S), frozen, 'the order holds still under the pointer'); check((await rowTexts(S)).find(r => r[0] === 'w3')[1].length > 0, 'the states still update');
  await S.mouse('mouseMoved', 900, 700, { button: 'none' }); await S.wait(400); equal(await ids(S), ['w4', 'w1', 'w3', 'w2'], 'it catches up when the pointer leaves');
  await S.js(`document.querySelector('#sidebar .session[data-id="w2"]').focus()`); await S.wait(100); const held = await ids(S); await H.post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'q' } }); await H.post('w1', 'StopFailure', { error: 'other' }); await S.wait(500); equal(await ids(S), held, 'the order holds still while an entry has the keyboard focus');
  await S.js('focusTerminal(active)'); await S.wait(400); equal((await ids(S))[0], 'w2', 'it catches up when the focus leaves'); await H.post('w2', 'Interrupt'); await H.post('w1', 'Interrupt'); await H.post('w4', 'Interrupt'); await H.post('w3', 'Interrupt'); await S.js(`updateSettings({sidebarSort:'project'}); 0`); await S.wait(300);
});
await test('Pictures: the list of the main process and the drawn pictures are the same, sixteen of them, each 12 x 12', async () => {
  equal(await S.js(`Object.keys(PIXEL_ICONS).filter(k => k !== 'logo')`), PI.ICON_NAMES, 'names'); equal(await S.js(`Object.values(PIXEL_ICONS).every(b => b.p.length === 12 && b.p.every(r => r.length === 12))`), true, 'size');
  check(await until(S, async () => await S.js('order.every(id => !!panes[id].icon)')), 'every window got a picture'); equal(await S.js(`new Set(order.map(id => panes[id].icon)).size`) >= 2, true, 'the two projects have different pictures');
});
await test('Picture choice: a click on the picture opens the choice, the pick is for the project and changes both windows at once, "Automatisch" takes it back', async () => {
  const key = await S.js(`projectKey(panes.w1.project)`), tipText = await S.js(`document.querySelector('.pane[data-id="w1"] .head-icon').dataset.tip`); equal(tipText, say('icon.change'), 'tooltip');
  await S.click('.pane[data-id="w1"] .head-icon'); await S.wait(300); equal(await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), true, 'the choice opens');
  equal(await S.js(`[document.querySelectorAll('#iconPicker [data-pick-icon]:not([data-pick-icon="auto"])').length, !!document.querySelector('#iconPicker [data-pick-icon="logo"]'), document.querySelector('#iconPicker [role="radio"][aria-checked="true"][data-pick-icon]:not([data-pick-icon="auto"])').dataset.pickIcon === panes.w1.icon]`), [16, false, true], 'sixteen motifs without the logo, the current one marked');
  await S.click('#iconPicker [data-pick-icon="rocket"]'); await S.wait(400);
  equal(await S.js('[panes.w1.icon, panes.w2.icon, panes.w3.icon, panes.w4.icon !== "rocket"]'), ['rocket', 'rocket', 'rocket', true], 'all windows of the project, not the other project'); equal(await S.js(`projectIcons.chosen[${JSON.stringify(key)}]`), 'rocket', 'stored for the project');
  equal(await S.js(`(() => { const ref = document.createElement('canvas'); ref.width = ref.height = 12; const same = id => { drawIcon(ref, 'rocket', panes[id].state, settings.pixelIcons); return [...document.querySelectorAll('canvas[data-icon="' + id + '"]')].every(c => c.toDataURL() === ref.toDataURL()); }; return ['w1', 'w2', 'w3'].map(same) })()`), [true, true, true], 'drawn in the header and the sidebar of every window');
  await S.js('saveNow()'); const st = await S.js('bridge.loadState()'); equal([st.icons.chosen[key], Object.values(st.panes).some(p => 'icon' in p)], ['rocket', false], 'saved once per project, not per window');
  await S.click('.pane[data-id="w2"] .head-icon'); await S.wait(300); await S.click('#iconPicker [data-pick-icon="auto"]'); await S.wait(400); equal(await S.js(`[projectIcons.chosen[${JSON.stringify(key)}], PIXEL_ICONS[panes.w3.icon] !== undefined, panes.w1.icon === panes.w3.icon]`), [undefined, true, true], 'automatic again: the pick is gone, all windows share the picture');
});
await test('Picture choice by keyboard and palette: "Change picture" opens it, arrows move, Enter picks, Escape closes', async () => {
  await S.js('openPalette()'); await S.wait(200); await S.type(say('icon.change')); await S.wait(200); await S.press('Enter'); await S.wait(500); equal(await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), true, 'opened by the command');
  equal(await S.js(`document.activeElement.closest('#iconPicker') !== null`), true, 'the focus is in the choice'); const first = await S.js('document.activeElement.dataset.pickIcon'); await S.press('ArrowRight'); await S.wait(100); check(first !== await S.js('document.activeElement.dataset.pickIcon'), 'the arrow key moves');
  const target = await S.js('document.activeElement.dataset.pickIcon'); await S.press('Enter'); await S.wait(400); equal([await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), await S.js('panes.w1.icon')], [false, target === 'auto' ? await S.js('panes.w1.icon') : target], 'Enter picks and closes');
  await S.click('.pane[data-id="w3"] .head-icon'); await S.wait(300); await S.press('Escape'); await S.wait(300); equal(await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), false, 'Escape closes');
  await S.js('openPalette()'); await S.wait(200); await S.type(say('icon.change')); await S.press('Enter'); await S.wait(500); await S.click('#iconPicker [data-pick-icon="plant"]'); await S.wait(300); equal(await S.js('panes.w2.icon'), 'plant', 'plant for the next tests');
});
await test('Dragging at the picture moves the pane and opens no choice', async () => {
  const before = await S.js('JSON.stringify(tree)'), from = await S.center('.pane[data-id="w1"] .head-icon'), to = await S.center('.pane[data-id="w4"] .term'); await S.drag(from, to); await S.wait(400);
  equal(await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), false, 'no choice after the drag'); check(before !== await S.js('JSON.stringify(tree)'), 'control: the pane was moved'); await S.press('Escape');
  await S.click('.pane[data-id="w1"] .head-icon'); await S.wait(300); equal(await S.js(`document.querySelector('#iconPicker').matches(':popover-open')`), true, 'control: a plain click still opens it'); await S.press('Escape'); await S.wait(200);
});
await test('New terminal: suggests projects next to the known ones, only with a mark, and opens nothing by itself', async () => {
  for (const d of ['known', 'withgit/.git', 'withagents', 'plain', 'empty']) mkdirSync(`${NB}/${d}`, { recursive: true }); put(NB + '/withagents/AGENTS.md'); put(NB + '/plain/readme.md');
  const n = await S.js('order.length'); await S.js('openNewDialog()'); check(await until(S, () => S.js(`!!document.querySelector('#newDialog .suggested [data-folder]')`)), 'suggestions arrived');
  const l = (await S.js(`[...document.querySelectorAll('#newDialog .suggested [data-folder]')].map(e => e.dataset.folder.replace(/\\\\/g, '/'))`)).filter(x => x.includes('/neighbors/')).map(x => x.split('/').pop()).sort(); equal(l, ['withagents', 'withgit'], 'the neighbors with a mark, not "plain", "empty" or the known one');
  equal(await S.js('order.length'), n, 'nothing was opened'); await S.js('document.querySelector("#newDialog").close()'); await S.wait(200);
});
await test('Close question names the topic of the window', async () => {
  await H.post('w4', 'UserPromptSubmit', { prompt: 'Alles aufräumen' }); await H.status('w4', {}); await S.wait(300); await command(S, 'w4', 'ping -t 127.0.0.1', 600);
  await S.js(`closePane('w4'); 0`); check(await until(S, () => S.js('document.querySelector("#ask").open')), 'the question appears: ' + JSON.stringify(await S.js('[!!panes.w4, order]')) + (await text(S, 'w4')).slice(-300)); check((await S.js(`document.querySelector('#ask h2').innerText`)).includes('(Alles aufräumen)'), 'topic in the question: ' + await S.js(`document.querySelector('#ask h2').innerText`));
  await S.click('#ask [data-answer="no"]'); await S.wait(300); await focusKeys(S);
});
async function focusKeys(c) { await c.js(`focusTerminal('w4')`); await c.press('c', 'C'); await c.wait(500); }
await test('Palette finds a window by its topic', async () => {
  await S.js('openPalette()'); await S.wait(200); await S.type('aufräumen'); await S.wait(200); const t = await S.js('document.querySelector("#hits").innerText'); check(t.includes('Alles aufräumen') && t.includes('proj-beta'), 'found: ' + t); await S.press('Escape'); await S.wait(200);
});
await test('Narrow sidebar: pictures as before, projects divided by a fine line, the topic in the tooltip', async () => {
  await S.js(`updateSettings({sidebar:'icons'}); 0`); await S.wait(400); try {
  equal(await S.js(`(() => { const p = [...document.querySelectorAll('#sidebar .proj')]; return [p.length, parseFloat(getComputedStyle(p[1]).borderTopWidth) > 0, parseFloat(getComputedStyle(p[0]).borderTopWidth) > 0, document.querySelectorAll('#sidebar .proj-head, #sidebar .side-top .seg').length, document.querySelectorAll('#sidebar .session').length] })()`), [2, true, false, 0, 4], 'two groups, a line between them, no headings');
  const [x, y] = await S.center('#sidebar .session[data-id="w1"]'); await S.mouse('mouseMoved', x, y, { button: 'none' }); check(await until(S, () => S.js(`document.querySelector('#tip').matches(':popover-open')`), 3000), 'tooltip');
  const tip = await S.js(`document.querySelector('#tip').innerText`); check(tip.includes('proj-alpha') && tip.includes('Wieder ein Name'), 'name and topic in the tooltip: ' + tip); } finally { await S.js(`updateSettings({sidebar:'full'}); 0`); await S.wait(300); }
});
await test('Only three font sizes outside the terminal, also with the new parts', async () => {
  const out = new Set(); await S.js('updateSettings({ui:1})'); await S.wait(300); const add = async () => (await S.js(FONT_SIZES)).forEach(x => out.add(x));
  await add(); await S.js(`openRename('w1')`); await S.wait(200); await add(); await S.js(`document.querySelector('#renameDialog').close()`); await S.click('.pane[data-id="w2"] .head-icon'); await S.wait(200); await add(); await S.press('Escape');
  await S.js(`updateSettings({sidebarSort:'importance'})`); await S.wait(300); await add(); await S.js(`updateSettings({sidebarSort:'project'})`); await S.wait(200);
  check([...out].every(x => ['12px', '13px', '16px'].includes(x)), 'font sizes: ' + [...out].join(', '));
});
/* ---------- Codex limits in the interface (D) ---------- */
const FAKE_SESS = FAKE_HOME + '/.codex/sessions/2026/12/17';
const writeCodex = (lines, name = 'a') => { rmSync(FAKE_HOME + '/.codex', { recursive: true, force: true }); put(`${FAKE_SESS}/${name}.jsonl`, lines.join('\n') + '\n'); };
const usageText = () => S.js(`document.querySelector('#sidebar .usage')?.innerText || ''`);
const refresh = async () => { await S.js('refreshCodex(true)'); await S.wait(500); };
await test('Limits: Codex shows with values only, a heading per provider with "5 h" and "Week", a click on the area switches', async () => {
  rmSync(FAKE_HOME + '/.codex', { recursive: true, force: true }); await refresh(); equal(await usageText(), '', 'without values there is nothing');
  writeCodex([tokenLine(now - 300, 26, 9)]); await refresh(); let t = await usageText(); check(/Codex/.test(t) && /5 h/.test(t) && /26 %/.test(t) && t.includes(say('limits.window.week')) && /9 %/.test(t) && !/Claude/.test(t), 'only Codex: ' + t.replace(/\n/g, '|'));
  const tips = await S.js(`[...document.querySelectorAll('#sidebar .usage > div')].map(e => [e.dataset.tip, e.dataset.tip2])`); check(tips[0][0].startsWith(say('limits.tip.name.codex', { window: '5 h' })) && tips[0][1].startsWith(say('limits.detail.codex', { age: '@@' }).split('@@')[0]), 'hover: next start and age: ' + tips[0].join(' / '));
  await H.status('w1', { fiveHour: { pct: 61, resets: now + 5000 }, week: { pct: 20, resets: now + 3 * 86400 } }); await S.wait(500); t = await usageText(); check(/Claude/.test(t) && /Codex/.test(t) && /61 %/.test(t) && /26 %/.test(t), 'both: ' + t.replace(/\n/g, '|'));
  await S.click('#sidebar .usage'); await S.wait(300); t = await usageText(); equal([await S.js('settings.limits'), /Claude/.test(t), /Codex/.test(t)], ['claude', true, false], 'a click: only Claude');
  await S.click('#sidebar .usage'); await S.wait(300); t = await usageText(); equal([await S.js('settings.limits'), /Claude/.test(t), /Codex/.test(t)], ['codex', false, true], 'a click: only Codex'); await S.click('#sidebar .usage'); await S.wait(300); equal(await S.js('settings.limits'), 'both', 'a click: both');
  await S.js(`updateSettings({limits:'off'})`); await S.wait(300); equal(await usageText(), '', 'off'); await S.js(`updateSettings({limits:'codex'})`); await S.wait(300); rmSync(FAKE_HOME + '/.codex', { recursive: true, force: true }); await refresh(); check((await usageText()).includes(say('limits.none')), 'only Codex without values says so'); await S.js(`updateSettings({limits:'both'})`);
});
await test('Limits: Codex takes the newest value, a broken line does not disturb, an expired period shows no percent', async () => {
  writeCodex([tokenLine(now - 900, 80, 70), '{broken', tokenLine(now - 300, 26, 9), '{"timestamp":"x"'], 'a'); await refresh(); let t = await usageText(); check(/26 %/.test(t) && !/80 %/.test(t), 'the newer value, not the older 80 %: ' + t.replace(/\n/g, '|'));
  const past = now - 3 * 3600;
  writeCodex([JSON.stringify({ timestamp: ts(past), payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: 88, window_minutes: 300, resets_at: now - 600 }, secondary: { used_percent: 41, window_minutes: 10080, resets_at: now + 86400 } } } })], 'a'); await refresh(); t = await usageText();
  check(t.includes(say('limits.restarted')) && !/88/.test(t) && /41 %/.test(t), 'expired: restarted, no old percent, the week stays: ' + t.replace(/\n/g, '|'));
  const e = await S.js(`(() => { const x = document.querySelector('#sidebar .usage .expired'); return [x.dataset.tip, x.dataset.tip2] })()`); check(e[0].startsWith(say('limits.tip.name.codex', { window: '5 h' })) && e[0].includes(say('limits.began', { time: '@@' }).split('@@')[0].trim()) && e[1].startsWith(say('limits.expired.detail.codex', { age: '@@' }).split('@@')[0]), 'hover names the start and the age: ' + e.join(' / '));
  rmSync(FAKE_HOME + '/.codex', { recursive: true, force: true }); await refresh();
});
await test('Limits: an answer that arrives after another choice is dropped', async () => {
  writeCodex([tokenLine(now - 300, 26, 9)]); await S.js(`updateSettings({limits:'both'}); codexLimits = null; 0`); await S.js(`(async () => { const p = refreshCodex(true); updateSettings({limits:'claude'}); await p; })()`); await S.wait(600);
  equal([await S.js('codexLimits'), /Codex/.test(await usageText())], [null, false], 'an answer for "Codex" after switching to "Claude" is not kept'); await S.js(`updateSettings({limits:'both'})`); rmSync(FAKE_HOME + '/.codex', { recursive: true, force: true });
});
/* ---------- Everything survives a restart ---------- */
await test('Own name, picture choice and the choices of the sidebar survive closing windows and a restart', async () => {
  await S.js(`openRename('w3')`); await S.wait(200); await S.js(`document.querySelector('#renameInput').value = 'Bleibt nach Neustart'`); await S.press('Enter'); await S.wait(400);
  await S.js(`updateSettings({sidebarSort:'importance', limits:'codex'})`); const key = await S.js(`projectKey(panes.w1.project)`); await S.js('saveNow()');
  for (const id of ['w1', 'w2']) { await S.js(`closePane('${id}', true)`); await S.wait(500); } equal(await S.js(`order.filter(id => panes[id].project === ${JSON.stringify(await S.js('panes.w3.project'))}).length`), 1, 'one window of the project is left');
  await S.js(`openPane(${JSON.stringify(A)}, 'terminal')`); await S.wait(1500); const fresh = await S.js('order.at(-1)'); equal(await S.js(`panes.${fresh}.icon`), 'plant', 'a new window of the project has the chosen picture');
  await S.js(`closePane('w3', true)`); await S.wait(300); await S.js(`closePane('${fresh}', true)`); await S.wait(500); await S.js(`openPane(${JSON.stringify(A)}, 'terminal')`); await S.wait(1500); equal(await S.js(`panes.${await S.js('order.at(-1)')}.icon`), 'plant', 'the choice stays when every window of the project was closed');
  await S.js(`openRename(order.at(-1))`); await S.wait(200); await S.js(`document.querySelector('#renameInput').value = 'Auch nach Neustart'`); await S.press('Enter'); await S.wait(400); await S.js('saveNow()'); const last = await S.js('order.at(-1)'); await quitApp(S);
  const R = await launch({ dataDir: T + '/ud-sidebar', clean: false, env: ENV }); await R.wait(2500); await ready(R, last);
  equal(await R.js(`[panes.${last}.label, settings.sidebarSort, settings.limits, panes.${last}.icon, projectIcons.chosen[${JSON.stringify(key)}]]`), ['Auch nach Neustart', 'importance', 'codex', 'plant', 'plant'], 'name, order, limits and picture are back');
  check((await R.js(`document.querySelector('#sidebar .session[data-id="${last}"]').innerText`)).includes('Auch nach Neustart'), 'the name shows in the sidebar'); equal([R.errors, R.mainErrors], [[], []], 'no errors'); await quitApp(R);
});
/* ---------- Eight windows in two projects, 1080 px high ---------- */
const E8 = ['w1', 'w2', 'w3', 'w4', 'w5'], E3 = ['w6', 'w7', 'w8'];
const E = await launch({ dataDir: T + '/ud-sidebar-8', state: stateOf(E8, E3), env: ENV }); await E.wait(3000);
const HE = await tokens(E, [...E8, ...E3]);
await test('Eight windows in two projects fit into 1080 px with the limits and without scrolling; when it gets tight the list scrolls and the limits stay', async () => {
  writeCodex([tokenLine(now - 300, 26, 9)]); const topics = ['Suche umbauen', 'Login reparieren', 'Rechnungen sortieren', 'Tests schreiben', 'Dokumentation aufräumen', 'Wetterdaten laden', 'Sensor kalibrieren', 'Kamera testen'];
  for (const [i, id] of [...E8, ...E3].entries()) { await HE.post(id, 'UserPromptSubmit', { prompt: topics[i] }); await HE.status(id, { sessionName: topics[i], fiveHour: { pct: 61, resets: now + 5000 }, week: { pct: 20, resets: now + 3 * 86400 } }); }
  await HE.post('w2', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'x' } }); await HE.post('w4', 'Stop'); await HE.post('w7', 'StopFailure', { error: 'other' }); await E.js('refreshCodex(true)'); await E.wait(600);
  await E.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1080, deviceScaleFactor: 1, mobile: false }); await E.wait(500);
  for (const sort of ['project', 'importance']) {
    await E.js(`updateSettings({sidebarSort:'${sort}'})`); await E.wait(400); const m = await E.js(`(() => { const s = document.querySelector('#sidebar .sessions'), u = document.querySelector('#sidebar .usage').getBoundingClientRect(); return [s.scrollHeight <= s.clientHeight + 1, u.bottom <= innerHeight + .5, u.top >= s.getBoundingClientRect().bottom - .5, document.querySelectorAll('#sidebar .session').length] })()`);
    equal(m, [true, true, true, 8], `${sort}: no scrolling, the limits are in sight, 8 entries`);
  }
  await E.js(`updateSettings({sidebarSort:'project'})`); const h0 = await E.js(`document.querySelector('#sidebar .usage').getBoundingClientRect().height`);
  await E.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 520, deviceScaleFactor: 1, mobile: false }); await E.wait(500);
  const tightCheck = () => E.js(`(() => { const s = document.querySelector('#sidebar .sessions'), u = document.querySelector('#sidebar .usage').getBoundingClientRect(); return [s.scrollHeight > s.clientHeight + 1, u.bottom <= innerHeight + .5, Math.abs(u.height - ${h0}) < .5] })()`); await until(E, async () => (await tightCheck())[0], 6000); const tight = await tightCheck(); equal(tight, [true, true, true], 'tight: the list scrolls, the limits keep their place and size ' + await E.js(`(() => { const s = document.querySelector('#sidebar .sessions'); return JSON.stringify({ list: [s.scrollHeight, s.clientHeight], window: [innerWidth, innerHeight], entries: document.querySelectorAll('#sidebar .session').length, usage: document.querySelector('#sidebar .usage').getBoundingClientRect().height }) })()`));
  await E.js(`document.querySelector('#sidebar .sessions').scrollTop = 80`); const pos = await E.js(`document.querySelector('#sidebar .sessions').scrollTop`); check(pos > 10, 'control: the list is scrolled: ' + pos); await E.js('renderSidebar()'); equal(await E.js(`document.querySelector('#sidebar .sessions').scrollTop`), pos, 'a new rendering keeps the scroll position');
  await E.send('Emulation.clearDeviceMetricsOverride');
});
await test('A click counts even if the bars are drawn anew while the mouse button is held down (sidebar, top bar, observer), and the drawing follows afterwards', async () => {
  const slow = async sel => { const [x, y] = await E.center(sel); await E.mouse('mouseMoved', x, y, { button: 'none' }); await E.mouse('mousePressed', x, y, { buttons: 1 }); await E.js('renderSidebar(); renderTopbar(); if (observerOpen) renderObserver(); 0'); await E.wait(120); await E.js('renderSidebar(); renderTopbar(); if (observerOpen) renderObserver(); 0'); await E.mouse('mouseReleased', x, y, {}); await E.wait(250); };
  await E.js('focusPane("w1"); 0'); await E.wait(200); await slow('#sidebar .session[data-id="w6"]'); equal(await E.js('active'), 'w6', 'sidebar'); const was = await E.js('observerOpen'); await slow('#topbar [data-cmd="observer"]'); equal(await E.js('observerOpen'), !was, 'top bar'); if (was) await slow('#topbar [data-cmd="observer"]');
  await slow('#observer [data-view="diagnosis"]'); equal(await E.js('observerView'), 'diagnosis', 'observer');
  const [x, y] = await E.center('#sidebar .session[data-id="w7"]'); await E.mouse('mouseMoved', x, y, { button: 'none' }); await E.mouse('mousePressed', x, y, { buttons: 1 }); await E.js('panes.w7.label = "Nachgezogen"; renderSidebar(); 0'); const during = (await E.js('document.querySelector("#sidebar").innerText')).includes('Nachgezogen'); await E.mouse('mouseReleased', 700, 12, {}); await E.wait(200);
  equal([during, (await E.js('document.querySelector("#sidebar").innerText')).includes('Nachgezogen'), await E.js('active')], [false, true, 'w6'], 'released somewhere else: no click, but the new text is there');
});
await quitApp(E);
finish();

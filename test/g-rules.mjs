/* Test group: shared rules for Claude and Codex (CLAUDE.md and AGENTS.md). Runs alone with: npm test -- rules
   Everything runs on our own test folders. The user's real CLAUDE.md and AGENTS.md (project or global) are never opened: the folder of the
   global files is redirected with TERMINAL_TEST_SKILLS_HOME. Content must never get lost: the lines of the old files are counted
   independently of the code under test (a plain set of trimmed lines). */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, until, finish } from './shared.mjs';
import { rmSync, readdirSync, symlinkSync, utimesSync } from 'node:fs'; import { join } from 'node:path';
const rq = createRequire(import.meta.url), R = rq('../rules.js');
const ROOT = T + '/rules', DATA = ROOT + '/data', HOME = ROOT + '/home';
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true }); mkdirSync(HOME, { recursive: true });
const put = (file, content) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, content); };
const get = file => existsSync(file) ? readFileSync(file) : null;
const same = (a, b) => (a === null && b === null) || (a !== null && b !== null && a.equals(b));
const lineSet = text => new Set(String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(l => l && l !== '@AGENTS.md'));
const tg = (dir, key = dir) => ({ key, root: dir, claudeFile: dir + '/CLAUDE.md', agentsFile: dir + '/AGENTS.md', links: R.LINK_PROJECT, dataDir: DATA });
const proj = (name, files) => { const d = ROOT + '/' + name; rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); for (const [f, c] of Object.entries(files)) put(d + '/' + f, c); return d; };
const token = t => { const { c, a } = { c: R.readFileSafe(t.claudeFile, t.root), a: R.readFileSafe(t.agentsFile, t.root) }; return R.tokenOf(c, a); };
const state = t => { const c = R.readFileSafe(t.claudeFile, t.root), a = R.readFileSafe(t.agentsFile, t.root); return R.analyze(c, a, t.links); };
const sync = (t, choices = {}, deps = {}) => R.applyPlan(t, token(t), choices, deps);
const backups = t => { try { return readdirSync(R.backupBase(DATA, t.key)); } catch { return []; } };
const leftovers = dir => readdirSync(dir).filter(f => f.endsWith('.tmp'));

const CL = '# Projekt Japan\n\nAllgemeine Einleitung für beide.\n\n## Stil\nKurze Sätze, Größe prüfen, äöü.\n\n## Nur Claude Dinge\nNutze den Plan-Modus.\n\n## Tests\nImmer npm test.\n';
const AG = '# Projekt Japan\n\nAllgemeine Einleitung für beide.\n\n## Stil\nKurze Sätze, Größe prüfen, äöü.\n\n## Build\nnpm run build\n\n## Tests\nImmer pytest.\n';
const LINKED = '@AGENTS.md\n\n## Nur Claude Dinge\nNutze den Plan-Modus.\n';

/* ---------- States ---------- */
await test('The five states (and none) are told apart', async () => {
  const S = d => state(tg(d)).state;
  equal(S(proj('s-none', {})), 'none', 'no files');
  equal(S(proj('s-claude', { 'CLAUDE.md': CL })), 'only-claude', 'only CLAUDE.md');
  equal(S(proj('s-agents', { 'AGENTS.md': AG })), 'only-agents', 'only AGENTS.md');
  equal(S(proj('s-both', { 'CLAUDE.md': CL, 'AGENTS.md': AG })), 'both', 'both without reference');
  equal(S(proj('s-linked', { 'CLAUDE.md': LINKED, 'AGENTS.md': AG })), 'linked', 'reference there, nothing twice');
  equal(S(proj('s-dupe', { 'CLAUDE.md': '@AGENTS.md\n\n## Build\nnpm run build\n', 'AGENTS.md': AG })), 'duplicate', 'reference there, but shared things twice');
});
/* ---------- Content never gets lost ---------- */
await test('Every state: every line of the old files stands in one of the new ones (counted independently), a second sync changes nothing', async () => {
  for (const [name, files] of [['only-claude', { 'CLAUDE.md': CL }], ['only-agents', { 'AGENTS.md': AG }], ['both', { 'CLAUDE.md': CL, 'AGENTS.md': AG }], ['duplicate', { 'CLAUDE.md': '@AGENTS.md\n\n## Build\nnpm run build\n\n## Extra\nx\n', 'AGENTS.md': AG }]]) {
    const d = proj('keep-' + name, files), t = tg(d), before = new Set([...lineSet(files['CLAUDE.md']), ...lineSet(files['AGENTS.md'])]);
    const r = sync(t); check(r.ok && !r.noop, name + ': ' + JSON.stringify(r));
    const after = new Set([...lineSet(get(t.claudeFile)?.toString()), ...lineSet(get(t.agentsFile)?.toString())]); for (const l of before) check(after.has(l), `${name}: line lost: ${l}`);
    check(get(t.claudeFile).toString().startsWith('@AGENTS.md'), name + ': CLAUDE.md starts with the reference'); equal(state(t).state, 'linked', name + ' is linked now');
    const c1 = get(t.claudeFile), a1 = get(t.agentsFile), n = backups(t).length, r2 = sync(t); check(r2.ok && r2.noop, name + ' second: ' + JSON.stringify(r2)); check(same(c1, get(t.claudeFile)) && same(a1, get(t.agentsFile)) && backups(t).length === n, name + ': second sync touched something');
  }
});
await test('Choices: for both, only Claude, only Codex ("Nur für Codex" in AGENTS.md); conflicting sections are kept side by side', async () => {
  const d = proj('choices', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), an = state(t), id = title => an.items.find(x => x.title === title && x.src !== 'agents')?.id, idA = title => an.items.find(x => x.title === title && x.src === 'agents')?.id;
  check(an.items.find(x => x.title === 'Tests').conflict, 'the Tests sections are marked as conflicting'); equal(an.items.find(x => x.title === 'Stil').src, 'both', 'identical section is shared');
  const r = sync(t, { [id('Nur Claude Dinge')]: 'codex', [idA('Build')]: 'claude' }); check(r.ok, JSON.stringify(r));
  const c = get(t.claudeFile).toString(), a = get(t.agentsFile).toString();
  check(a.includes('## Nur für Codex\n') && a.indexOf('## Nur für Codex') < a.indexOf('Nutze den Plan-Modus.'), 'Codex-only text stands under its heading in AGENTS.md'); check(!c.includes('Nutze den Plan-Modus.'), 'it left CLAUDE.md');
  check(c.includes('npm run build') && !a.includes('npm run build'), 'a section of AGENTS.md went to CLAUDE.md'); check(c.includes('Immer npm test.') && a.includes('Immer pytest.'), 'both Tests versions are still there');
  check((c.match(/Allgemeine Einleitung/g) || []).length === 0 && (a.match(/Allgemeine Einleitung/g) || []).length === 1, 'the shared section stands once, in AGENTS.md');
  equal(state(t).state, 'linked', 'linked afterwards'); equal(state(t).items.find(x => x.title === 'Nur für Codex')?.choice, 'codex', 'the Codex block is recognised as Codex-only next time');
});
await test('Random files and choices: nothing is ever lost and a second sync is a no-op (60 cases)', async () => {
  let seed = 12345; const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const pool = ['Immer testen.', 'Keine Gedankenstriche.', 'Größe prüfen äöü', 'Kurz antworten', 'npm run build', 'x = 1', '- Punkt eins', '- Punkt zwei', '> Zitat', '```', '    eingerückt'], titles = ['Stil', 'Build', 'Tests', 'Git', 'Nur für Claude', 'Nur für Codex', 'Sicherheit'];
  const file = () => { const parts = []; if (rnd(3) === 0) parts.push(pool[rnd(pool.length)]); for (let i = rnd(5); i > 0; i--) { parts.push(`${rnd(4) === 0 ? '#' : '##'} ${titles[rnd(titles.length)]}`); for (let j = 1 + rnd(3); j > 0; j--) parts.push(pool[rnd(pool.length)]); parts.push(''); } return parts.join(rnd(2) ? '\n' : '\r\n'); };
  for (let k = 0; k < 60; k++) {
    const files = {}; if (rnd(5)) files['CLAUDE.md'] = (rnd(3) === 0 ? '@AGENTS.md\n' : '') + file(); if (rnd(5)) files['AGENTS.md'] = file();
    for (const f of Object.keys(files)) if (/\r\n/.test(files[f]) && /[^\r]\n/.test(files[f])) files[f] = files[f].replace(/\r\n/g, '\n');
    const d = proj('fuzz', files), t = tg(d), before = new Set([...lineSet(files['CLAUDE.md']), ...lineSet(files['AGENTS.md'])]), an = state(t), ids = an.items.map(x => x.id), choices = Object.fromEntries(ids.map(i => [i, ['both', 'claude', 'codex'][rnd(3)]]));
    const r = sync(t, rnd(2) ? choices : {}); check(r.ok, `case ${k}: ${JSON.stringify(r)} ${JSON.stringify(files)}`);
    const after = new Set([...lineSet(get(t.claudeFile)?.toString()), ...lineSet(get(t.agentsFile)?.toString())]); for (const l of before) check(after.has(l), `case ${k}: line lost: ${l}`);
    check(leftovers(d).length === 0, 'no temporary files left');
  }
});
await test('CRLF, BOM and umlauts stay; a new file takes the line ending of the other', async () => {
  const bom = '\uFEFF', d = proj('crlf', { 'CLAUDE.md': bom + '# Titel\r\n\r\n## Größe\r\nÄpfel müssen grün sein\r\n' }), t = tg(d); const r = sync(t); check(r.ok, JSON.stringify(r));
  const c = get(t.claudeFile), a = get(t.agentsFile); check(c.subarray(0, 3).equals(Buffer.from([0xEF, 0xBB, 0xBF])), 'BOM of CLAUDE.md kept'); check(!/[^\r]\n/.test(c.toString('utf8')) && !/[^\r]\n/.test(a.toString('utf8')), 'no bare LF in either file');
  check(a.toString('utf8').includes('Äpfel müssen grün sein\r\n') && !a.toString('utf8').startsWith('\uFEFF'), 'umlauts intact, new file without BOM, with CRLF');
  const d2 = proj('crlf2', { 'CLAUDE.md': '## A\r\nx\r\n', 'AGENTS.md': '## B\ny' }), t2 = tg(d2); check(sync(t2).ok, 'sync'); const a2 = get(t2.agentsFile).toString(), c2 = get(t2.claudeFile).toString();
  check(/\r\n/.test(c2) && !/[^\r]\n/.test(c2), 'CLAUDE.md stays CRLF'); check(!/\r/.test(a2) && a2.includes('## B\ny'), 'AGENTS.md stays LF');
});
await test('Files that cannot be touched safely stay as they are: mixed line endings, invalid UTF-8, too big, links', async () => {
  const cases = { mixed: 'a\r\nb\nc\r\n', binary: Buffer.from([0x23, 0x20, 0xFF, 0xFE, 0x0A]), big: 'x'.repeat(R.MAX_BYTES + 5) };
  for (const [name, content] of Object.entries(cases)) { const d = proj('lock-' + name, { 'CLAUDE.md': content, 'AGENTS.md': AG }), t = tg(d), before = [get(t.claudeFile), get(t.agentsFile)], r = R.applyPlan(t, 'x', {}); equal([r.ok, r.error], [false, 'locked'], name); check(same(before[0], get(t.claudeFile)) && same(before[1], get(t.agentsFile)) && backups(t).length === 0, name + ' touched'); }
  { const d = proj('lock-dir', { 'AGENTS.md': AG }); mkdirSync(d + '/CLAUDE.md'); const r = R.applyPlan(tg(d), 'x', {}); equal([r.ok, r.error], [false, 'locked'], 'something that is not a plain file'); }
  const d = proj('lock-link', { 'AGENTS.md': AG }); put(ROOT + '/outside.md', '# draußen\nGeheim\n'); let linked = true; try { symlinkSync(ROOT + '/outside.md', d + '/CLAUDE.md'); } catch { linked = false; }
  if (linked) { const t = tg(d), r = R.applyPlan(t, 'x', {}); equal([r.ok, r.error], [false, 'locked'], 'link'); equal(readFileSync(ROOT + '/outside.md', 'utf8'), '# draußen\nGeheim\n', 'target of the link untouched'); } else console.log('  note  file links could not be created here (no permission), link case not run');
});
/* ---------- Backup and undo ---------- */
await test('A backup of the old files is made first, byte for byte, and only the last 20 per project are kept', async () => {
  const d = proj('backup', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), c0 = get(t.claudeFile), a0 = get(t.agentsFile), r = sync(t); check(r.ok, JSON.stringify(r));
  const baseDir = R.backupBase(DATA, t.key), dir = baseDir + '/' + r.backupId; check(r.changed.length > 0 && r.changed.every(n => same(get(dir + '/' + (n === 'claude' ? 'CLAUDE.md' : 'AGENTS.md')), n === 'claude' ? c0 : a0)), 'copies of every changed file are identical to the old files');
  for (let i = 0; i < 25; i++) { put(t.agentsFile, get(t.agentsFile).toString() + `\n## Neu ${i}\nzeile ${i}\n`); const q = sync(t, {}); check(q.ok, 'sync ' + i); put(t.claudeFile, get(t.claudeFile).toString() + `\n## Auch ${i}\nz ${i}\n`); check(sync(t, Object.fromEntries(state(t).items.filter(x => x.src === 'claude' && !x.block).map(x => [x.id, 'both']))).ok, 'again ' + i); }
  const n = readdirSync(baseDir).length; check(n === 20, 'exactly 20 kept, found ' + n);
});
await test('Undo restores both files byte for byte (a created file disappears again); not after a later change', async () => {
  const d = proj('undo', { 'CLAUDE.md': '\uFEFF' + CL.replace(/\n/g, '\r\n') }), t = tg(d), c0 = get(t.claudeFile), r = sync(t); check(r.ok && existsSync(t.agentsFile), 'synced, AGENTS.md created');
  const u = R.undoPlan(t, r.backupId); check(u.ok, JSON.stringify(u)); check(same(c0, get(t.claudeFile)), 'CLAUDE.md is byte-identical'); check(!existsSync(t.agentsFile), 'the created AGENTS.md is gone again'); equal(R.undoPlan(t, r.backupId).error, 'none', 'cannot be undone twice');
  const r2 = sync(t); check(r2.ok, 'sync again'); put(t.claudeFile, get(t.claudeFile).toString() + '\nspäter ergänzt\n'); const after = get(t.claudeFile); equal(R.undoPlan(t, r2.backupId).error, 'changed', 'changed afterwards'); check(same(after, get(t.claudeFile)), 'then nothing is written');
  const d2 = proj('undo2', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t2 = tg(d2), before = [get(t2.claudeFile), get(t2.agentsFile)], r3 = sync(t2); check(R.undoPlan(t2, r3.backupId).ok, 'undo'); check(same(before[0], get(t2.claudeFile)) && same(before[1], get(t2.agentsFile)), 'both files byte-identical after undo');
});
/* ---------- Safety ---------- */
await test('Checksum: a change between showing and writing prevents the write (also right before the write)', async () => {
  const d = proj('sum', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), shown = token(t); put(t.agentsFile, AG + '\n## Zwischendurch\nneu\n'); const mid = [get(t.claudeFile), get(t.agentsFile)];
  const r = R.applyPlan(t, shown, {}); equal([r.ok, r.error], [false, 'changed'], 'changed since shown'); check(same(mid[0], get(t.claudeFile)) && same(mid[1], get(t.agentsFile)), 'nothing written');
  const d2 = proj('sum2', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t2 = tg(d2); let mine; const r2 = R.applyPlan(t2, token(t2), {}, { beforeWrite: () => { put(t2.agentsFile, AG + '\nMitten im Schreiben\n'); mine = get(t2.agentsFile); } });
  equal([r2.ok, r2.error], [false, 'changed'], 'changed right before writing'); check(same(mine, get(t2.agentsFile)), 'the change of the user is still there'); check(leftovers(d2).length === 0, 'no temporary files');
});
await test('While an agent works in the project nothing is written and no backup is made', async () => {
  const d = proj('busy', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), before = [get(t.claudeFile), get(t.agentsFile)], n = backups(t).length; const r = sync(t, {}, { busy: () => true });
  equal([r.ok, r.error], [false, 'busy'], 'busy'); check(same(before[0], get(t.claudeFile)) && same(before[1], get(t.agentsFile)) && backups(t).length === n, 'untouched');
  let calls = 0; const r2 = sync(t, {}, { busy: () => ++calls > 1 }); equal([r2.ok, r2.error], [false, 'busy'], 'an agent that starts in the middle'); check(same(before[0], get(t.claudeFile)) && same(before[1], get(t.agentsFile)), 'put back or never written');
});
await test('Somebody else saves in the middle: their version always stays, what was written by us is put back, and a section never disappears', async () => {
  const mv = (file, then) => (a, b) => { rq('node:fs').renameSync(a, b); if (b.endsWith(file)) then(); }, all = an => Object.fromEntries(an.items.map(x => [x.id, 'both']));
  const d = proj('middle', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), theirs = CL + '\n## Von jemand anderem\nwichtig\n'; const r = sync(t, all(state(t)), { rename: mv('AGENTS.md', () => put(t.claudeFile, theirs)) });
  equal([r.ok, r.error, get(t.claudeFile).toString() === theirs, get(t.agentsFile).toString() === AG], [false, 'changed', true, true], 'CLAUDE.md changed between the two writes');
  const d2 = proj('middle2', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t2 = tg(d2), old = AG + '\nvon aussen\n'; const r2 = sync(t2, all(state(t2)), { rename: mv('AGENTS.md', () => put(t2.agentsFile, old)) });
  equal([r2.ok, r2.error, get(t2.agentsFile).toString() === old, get(t2.claudeFile).toString() === CL], [false, 'changed', true, true], 'AGENTS.md overwritten after our write: CLAUDE.md keeps its sections');
  const d3 = proj('middle3', { 'CLAUDE.md': CL }), t3 = tg(d3), ok = sync(t3); check(ok.ok, 'synced'); const mine = '# Neu von mir\n'; const u = R.undoPlan(t3, ok.backupId, { rename: mv('CLAUDE.md', () => put(t3.agentsFile, mine)) }); equal([u.ok, get(t3.agentsFile).toString()], [false, mine], 'undo does not delete what was saved meanwhile');
  const d5 = proj('middle5', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t5 = tg(d5); const r5 = sync(t5, all(state(t5)), { rename: (a, b) => { if (b.endsWith('CLAUDE.md')) { put(t5.agentsFile, 'spaeter von aussen\n'); throw new Error('disk full (invented)'); } rq('node:fs').renameSync(a, b); } });
  equal([r5.ok, get(t5.agentsFile).toString(), get(t5.claudeFile).toString() === CL], [false, 'spaeter von aussen\n', true], 'putting back does not touch a file that somebody else saved after us');
  const d6 = proj('middle6', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t6 = tg(d6); let wrote = false; const r6 = sync(t6, all(state(t6)), { rename: (a, b) => { rq('node:fs').renameSync(a, b); wrote = true; }, busy: () => { if (wrote) put(t6.agentsFile, 'ohne den Abschnitt\n'); return false; } });
  equal([r6.ok, r6.error, get(t6.agentsFile).toString(), get(t6.claudeFile).toString() === CL], [false, 'changed', 'ohne den Abschnitt\n', true], 'AGENTS.md loses the section again before CLAUDE.md is written: it stays in CLAUDE.md');
  const d4 = proj('middle4', { 'CLAUDE.md': CL, 'CLAUDE.md.rules-tmp': 'Notiz', 'AGENTS.md.tmp': 'Notiz 2' }), t4 = tg(d4); check(sync(t4).ok, 'synced'); equal([get(d4 + '/CLAUDE.md.rules-tmp').toString(), get(d4 + '/AGENTS.md.tmp').toString()], ['Notiz', 'Notiz 2'], 'files of the user with similar names stay');
});
await test('The reference counts anywhere in CLAUDE.md, but an example in a code block is content, and indentation makes a difference', async () => {
  const S = cl => state(tg(proj('ref', { 'CLAUDE.md': cl, 'AGENTS.md': AG }))).state;
  equal([S('# Titel\n\n@AGENTS.md\n\n## Nur hier\nx\n'), S('# Titel\nSiehe @AGENTS.md für alles Weitere.\n'), S('# Titel\nNicht `@AGENTS.md` verwenden.\n'), S('# Titel\n```\n@AGENTS.md\n```\n'), S('# Titel\n@AGENTS.mdx\n')], ['linked', 'linked', 'both', 'both', 'both'], 'where it counts');
  const code = '# Beispiel\n\n```text\n@AGENTS.md\n```\n', d = proj('ref-code', { 'CLAUDE.md': code }), t = tg(d); check(sync(t).ok, 'synced'); check(get(t.agentsFile).toString().includes('```text\n@AGENTS.md\n```'), 'the example is complete: ' + get(t.agentsFile));
  const d2 = proj('ref-inline', { 'CLAUDE.md': '# Titel\nSiehe @AGENTS.md für alles.\n\n## Neu\nText\n', 'AGENTS.md': AG }), t2 = tg(d2), an = state(t2); check(sync(t2, { [an.items.find(x => x.title === 'Neu').id]: 'both' }).ok, 'synced'); equal(get(t2.claudeFile).toString(), '# Titel\nSiehe @AGENTS.md für alles.\n', 'no second reference');
  const d3 = proj('indent', { 'CLAUDE.md': '# Ablauf\nNie automatisch.\n', 'AGENTS.md': '# Ablauf\n    Nie automatisch.\n' }), t3 = tg(d3); check(state(t3).items.every(x => x.src !== 'both'), 'not the same section'); check(sync(t3).ok, 'synced'); check(get(t3.claudeFile).toString().includes('\nNie automatisch.') && get(t3.agentsFile).toString().includes('\n    Nie automatisch.'), 'both versions are still there');
});
await test('Hints only where they help: no Codex installed, the other place for CLAUDE.md, and nothing moves while somebody may still be writing', async () => {
  const one = (files, opt = {}) => { const d = proj('help', files), x = rulesFor(d); Object.assign(x.r.o, opt); x.r.refresh(); return x.r.snapshot().hints.map(h => h.kind); };
  equal([one({ 'CLAUDE.md': CL }, { codexInstalled: () => false }), one({ 'CLAUDE.md': CL }, { codexInstalled: () => true }), one({ 'CLAUDE.md': CL, 'AGENTS.md': AG }, { codexInstalled: () => false })], [[], ['only-claude'], ['both']], 'without Codex only if both files are there'); equal(one({ 'AGENTS.md': AG, '.claude/CLAUDE.md': 'x' }), [], 'CLAUDE.md lies in .claude');
  const d = proj('quiet', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), { r } = rulesFor(d); check(r.apply(d, r.open(d).token, {}).ok, 'set-up'); r.o.quietMs = 700; put(t.claudeFile, get(t.claudeFile).toString() + '\n## Halb fertig\nText\n'); r.refresh(); check(get(t.claudeFile).toString().includes('Halb fertig'), 'not at once');
  for (let i = 0; i < 40 && get(t.claudeFile).toString().includes('Halb fertig'); i++) await new Promise(o => setTimeout(o, 100)); check(get(t.agentsFile).toString().includes('## Halb fertig'), 'it follows by itself once the file has rested'); r.close();
});
await test('If the second file cannot be written, the first one is put back from the backup', async () => {
  const failOn = name => (a, b) => { if (b.endsWith(name)) throw new Error('disk full (invented)'); return rq('node:fs').renameSync(a, b); };
  const d = proj('rollback', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), before = [get(t.claudeFile), get(t.agentsFile)], an = state(t), both = { [an.items.find(x => x.title === 'Nur Claude Dinge').id]: 'both', [an.items.find(x => x.title === 'Build').id]: 'claude' }; const r = sync(t, both, { rename: failOn('CLAUDE.md') });
  equal([r.ok, r.error], [false, 'write'], 'reported'); const ctl = proj('rollback-ctl', { 'CLAUDE.md': CL, 'AGENTS.md': AG }); check(sync(tg(ctl), both).changed?.length === 2, 'control: the same choices write both files'); check(same(before[0], get(t.claudeFile)), 'CLAUDE.md as before'); check(same(before[1], get(t.agentsFile)), 'AGENTS.md put back byte for byte'); check(leftovers(d).length === 0, 'no temporary files');
  const d2 = proj('rollback2', { 'CLAUDE.md': CL }), t2 = tg(d2), c2 = get(t2.claudeFile); const r2 = sync(t2, {}, { rename: failOn('CLAUDE.md') }); equal([r2.ok, r2.error], [false, 'write'], 'reported (new file)'); check(!existsSync(t2.agentsFile), 'the newly created AGENTS.md is removed again'); check(same(c2, get(t2.claudeFile)), 'CLAUDE.md as before');
  const d3 = proj('rollback3', { 'CLAUDE.md': CL }), t3 = tg(d3), b3 = [get(t3.claudeFile), get(t3.agentsFile)]; const r3 = sync(t3, {}, { rename: failOn('AGENTS.md') }); equal([r3.ok, r3.error], [false, 'write'], 'first write fails'); check(same(b3[0], get(t3.claudeFile)) && same(b3[1], get(t3.agentsFile)), 'nothing changed');
});
await test('The safety net refuses a result that would lose a line', async () => {
  const c = R.readFileSafe(proj('net', { 'CLAUDE.md': CL }) + '/CLAUDE.md'), a = { exists: false, lines: [] }; const an = R.analyze(c, a, R.LINK_PROJECT), good = R.build(an, {}, c, a, '@AGENTS.md'); check(R.linesKept(an, good), 'a good result passes');
  const but = f => ({ claude: { buf: Buffer.from(f(good.claude.buf.toString())) }, agents: { buf: Buffer.from(f(good.agents.buf.toString())) } }); check(!R.linesKept(an, but(x => x.replace('Nutze den Plan-Modus.\n', ''))), 'a result without one line is refused'); check(!R.linesKept(an, but(x => x.replace('Nutze den', '    Nutze den'))), 'also one with another indentation');
});
await test('Search patterns do not hang on long text (250,000 equal characters, every case under one second)', async () => {
  const N = 250000, long = [['#'.repeat(N)], ['# ' + ' '.repeat(N) + 'x'], ['#' + ' #'.repeat(N / 2)], ['a'.repeat(N)], ['```'.repeat(N / 3)], ['## ' + '#'.repeat(N)], ['\t'.repeat(N)], Array(N).fill('#')];
  for (const [i, lines] of long.entries()) { const t0 = Date.now(), f = { exists: true, lines, eol: '\n', bom: false, finalEol: true }; R.splitSections(lines, 'codex'); R.analyze(f, { exists: false, lines: [] }, R.LINK_PROJECT); check(Date.now() - t0 < 1000, `case ${i} took ${Date.now() - t0} ms`); }
  const t0 = Date.now(); R.headingOf('#'.repeat(N) + ' x'); R.headingOf(' '.repeat(N) + '# x'); R.headingOf('# x' + ' #'.repeat(N)); check(Date.now() - t0 < 1000, 'headingOf');
});
/* ---------- Automatic part ---------- */
function rulesFor(dir, { busy = () => false, auto = true } = {}) {
  const events = [], mem = { v: 1, projects: {} }; const r = new R.Rules({ quietMs: 0, dataDir: DATA, home: null, projectsOf: () => [dir], busyOf: busy, memory: { load: () => null, save: o => Object.assign(mem, JSON.parse(JSON.stringify(o))) }, onChange: (s, ev) => events.push([s, ev]) });
  r.auto = auto; return { r, events, mem };
}
await test('The first set-up of a project always needs a click, even with "Always keep in sync" on', async () => {
  const d = proj('auto-first', { 'CLAUDE.md': LINKED + '\n## Neu von Hand\nEtwas Neues.\n', 'AGENTS.md': AG }), t = tg(d), before = [get(t.claudeFile), get(t.agentsFile)], { r, events } = rulesFor(d);
  r.refresh(); check(same(before[0], get(t.claudeFile)) && same(before[1], get(t.agentsFile)), 'nothing was moved without a click'); equal(events.at(-1)?.[1] ?? null, null, 'no automatic event'); equal(R.autoCandidates(state(t), null, true), null, 'no candidates without a record');
  /* the click: the sheet writes, and from then on the project is known */
  const o = r.open(d); check(o.items.some(x => x.title === 'Neu von Hand'), 'the sheet shows the section'); const a = r.apply(d, o.token, {}); check(a.ok, JSON.stringify(a)); check(r.mem.projects[d].known.includes('nur claude dinge'), 'the project is known now');
});
await test('After the set-up a new unmarked section in CLAUDE.md moves to AGENTS.md by itself, with undo; known sections stay', async () => {
  const d = proj('auto-on', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), t = tg(d), { r, events } = rulesFor(d), o = r.open(d); check(r.apply(d, o.token, {}).ok, 'set-up click');
  put(t.claudeFile, get(t.claudeFile).toString() + '\n## Neuer Abschnitt\nDas gilt für beide, äöü.\n'); r.refresh();
  check(get(t.agentsFile).toString().includes('Das gilt für beide, äöü.') && !get(t.claudeFile).toString().includes('Das gilt für beide'), 'moved to AGENTS.md'); check(get(t.claudeFile).toString().includes('Nutze den Plan-Modus.'), 'the Claude-only section stayed');
  const ev = events.find(e => e[1]?.auto); check(ev && ev[1].auto[0].id, 'an event with the undo id'); const cNow = get(t.claudeFile), aNow = get(t.agentsFile), u = r.undo(d, ev[1].auto[0].id); check(u.ok, JSON.stringify(u)); check(get(t.claudeFile).toString().includes('## Neuer Abschnitt') && !get(t.agentsFile).toString().includes('Das gilt für beide'), 'undo put the section back'); check(!same(cNow, get(t.claudeFile)) && !same(aNow, get(t.agentsFile)), 'both files differ from the synced state again');
  const n = backups(t).length; r.refresh(); r.refresh(); equal(backups(t).length, n, 'what was taken back does not move again by itself'); check(get(t.claudeFile).toString().includes('## Neuer Abschnitt'), 'and it still stands in CLAUDE.md');
});
await test('Never automatic: same heading with other content, "Always keep in sync" off, an agent at work (then it follows)', async () => {
  const mk = name => { const d = proj(name, { 'CLAUDE.md': CL, 'AGENTS.md': AG }), x = rulesFor(d); x.d = d; x.t = tg(d); check(x.r.apply(d, x.r.open(d).token, {}).ok, 'set-up'); return x; };
  { const x = mk('auto-conflict'); put(x.t.claudeFile, get(x.t.claudeFile).toString() + '\n## Build\nanderer Inhalt\n'); const b = get(x.t.claudeFile); x.r.refresh(); check(same(b, get(x.t.claudeFile)), 'conflict: not moved'); check(x.r.snapshot().hints.some(h => h.kind === 'both'), 'conflict: a hint comes'); }
  { const x = mk('auto-off'); x.r.auto = false; put(x.t.claudeFile, get(x.t.claudeFile).toString() + '\n## Neu\nText\n'); const b = get(x.t.claudeFile); x.r.refresh(); check(same(b, get(x.t.claudeFile)), 'off: not moved'); check(x.r.snapshot().hints.some(h => h.kind === 'pending'), 'off: a hint comes'); }
  { let busy = true; const d = proj('auto-busy', { 'CLAUDE.md': CL, 'AGENTS.md': AG }), x = rulesFor(d, { busy: () => busy }), t = tg(d); check(x.r.apply(d, x.r.open(d).token, {}).error === 'busy', 'a click does not write while an agent works'); busy = false; check(x.r.apply(d, x.r.open(d).token, {}).ok, 'set-up when free'); busy = true;
    put(t.claudeFile, get(t.claudeFile).toString() + '\n## Neu\nText\n'); const b = get(t.claudeFile); x.r.refresh(); check(same(b, get(t.claudeFile)), 'busy: not moved'); busy = false; x.r.refresh(); check(get(t.agentsFile).toString().includes('## Neu'), 'after the agent is done it is moved'); }
  { const x = mk('auto-delete'); put(x.t.claudeFile, get(x.t.claudeFile).toString().replace('## Nur Claude Dinge\nNutze den Plan-Modus.\n', '')); const b = get(x.t.claudeFile), a = get(x.t.agentsFile); x.r.refresh(); check(same(b, get(x.t.claudeFile)) && same(a, get(x.t.agentsFile)), 'a deletion is never followed'); }
  { const x = mk('auto-muted'); x.r.mute(x.d); put(x.t.claudeFile, get(x.t.claudeFile).toString().replace('@AGENTS.md', '')); x.r.refresh(); check(!x.r.snapshot().hints.some(h => h.kind), 'muted: no hint'); }
});
await test('Global files (redirected test folder): compared and shown, written only through the sheet, with their own reference', async () => {
  put(HOME + '/.claude/CLAUDE.md', '## Global Claude\nSei kurz.\n'); put(HOME + '/.codex/AGENTS.md', '## Global Codex\nSei genau.\n'); const events = [];
  const r = new R.Rules({ quietMs: 0, dataDir: DATA, home: HOME, projectsOf: () => [], busyOf: () => false, memory: { load: () => null, save: () => {} }, onChange: (s, ev) => events.push([s, ev]) });
  r.refresh(); equal(r.snapshot().hints.map(h => [h.key, h.kind]), [['global', 'both']], 'a hint for the global files, nothing written by itself');
  check(!get(HOME + '/.claude/CLAUDE.md').toString().includes('@'), 'not written by the check'); const o = r.open('global'); equal(o.link, '@~/.codex/AGENTS.md', 'own reference'); const a = r.apply('global', o.token, {}); check(a.ok, JSON.stringify(a));
  check(get(HOME + '/.claude/CLAUDE.md').toString().startsWith('@~/.codex/AGENTS.md'), 'reference in the global CLAUDE.md'); check(get(HOME + '/.claude/CLAUDE.md').toString().includes('Sei kurz.') && get(HOME + '/.codex/AGENTS.md').toString().includes('Sei genau.'), 'both contents still there, each where it was'); r.close();
});
await test('Codex limit: AGENTS.md above 32 KiB gives a warning in the preview', async () => {
  const d = proj('big', { 'CLAUDE.md': '## Groß\n' + 'eine Zeile mit Inhalt\n'.repeat(1700) }), t = tg(d), { r } = rulesFor(d), o = r.open(d); check(o.preview.warnings.includes('big'), 'warning there'); const small = proj('small', { 'CLAUDE.md': CL }), { r: r2 } = rulesFor(small); check(!r2.open(small).preview.warnings.length, 'no warning for a small file');
});

/* ---------- In the app ---------- */
const APPDIR = FOLDER, part = (key, i = 0) => say(key, { name: '@@' }).split('@@')[i].trim(), hasHint = async c => (await c.js('document.querySelector("#observer").innerText')).includes(part('rules.hint.both'));
rmSync(HOME, { recursive: true, force: true }); put(HOME + '/.claude/CLAUDE.md', '## Global\nSei kurz.\n'); put(HOME + '/.codex/AGENTS.md', '## Global\nSei kurz.\n');
mkdirSync(APPDIR, { recursive: true }); put(APPDIR + '/CLAUDE.md', CL); put(APPDIR + '/AGENTS.md', AG); const C0 = get(APPDIR + '/CLAUDE.md'), A0 = get(APPDIR + '/AGENTS.md');
const STATE = makeState(['w1'], { id: 'w1' });
const c = await launch({ dataDir: T + '/ud-rules', state: STATE, env: { TERMINAL_TEST_SKILLS_HOME: HOME, TERMINAL_TEST_RULES_QUIET: '0' } }); await c.wait(2500);
const observerOpen = async () => { if (!(await c.js('observerOpen'))) await c.click('#topbar [data-cmd="observer"]'); await c.wait(300); };
await test('Hint in the observer, one per project, with the view and the mute button; nothing is written by looking', async () => {
  await observerOpen(); check(await until(c, () => hasHint(c), 10000), 'hint text missing: ' + (await c.js('document.querySelector("#observer").innerText')).slice(0, 300));
  equal(await c.js('document.querySelectorAll("#observer [data-rules-hint]").length'), 2, 'one hint for the project and one for the global files'); check((await c.js('document.querySelector("#observer").innerText')).includes(say('rules.view')) && (await c.js('document.querySelector("#observer").innerText')).includes(say('rules.mute')), 'both buttons');
  check(same(C0, get(APPDIR + '/CLAUDE.md')) && same(A0, get(APPDIR + '/AGENTS.md')), 'files untouched');
});
await test('The sheet shows the sections and the finished preview; a choice changes the preview; sync writes; undo restores byte for byte', async () => {
  await c.click('#observer [data-rules="open"]'); check(await until(c, () => c.js('document.querySelector("#rulesSheet").open && document.querySelectorAll("#rulesSheet [data-r=item]").length > 0')), 'sheet with items'); await c.wait(300);
  const txt = await c.js('document.querySelector("#rulesSheet").innerText'); check(txt.includes(say('rules.group.claude')) && txt.includes(say('rules.group.agents')) && txt.includes(say('rules.group.both')) && txt.includes(say('rules.preview.claude')) && txt.includes(say('rules.preview.agents')), 'groups and preview there: ' + txt.slice(0, 200));
  check(await c.js('!document.querySelector("#rulesSheet [data-rules=apply]").disabled'), 'sync possible');
  await c.js('document.querySelector("#rulesSheet [data-item=\'i0\'] ")'); const id = await c.js('[...document.querySelectorAll("#rulesSheet [data-item]")].find(e=>e.innerText.includes("Nur Claude Dinge")).dataset.item');
  await c.click(`#rulesSheet [data-rules=choice][data-id="${id}"][data-value=codex]`); check(await until(c, () => c.js('document.querySelector("#rulesSheet pre[data-r=agents]").textContent.includes("Nur für Codex")')), 'preview shows the Codex heading'); check(same(C0, get(APPDIR + '/CLAUDE.md')), 'still nothing written');
  await c.click('#rulesSheet [data-rules=apply]'); check(await until(c, () => !same(A0, get(APPDIR + '/AGENTS.md'))), 'AGENTS.md was written'); check(await until(c, () => c.js('!document.querySelector("#rulesSheet").open')), 'sheet closed');
  check(get(APPDIR + '/AGENTS.md').toString().includes('## Nur für Codex') && get(APPDIR + '/CLAUDE.md').toString().startsWith('@AGENTS.md'), 'result on disk'); check(await until(c, () => c.js('document.querySelector("#toast").innerText.includes("' + say('rules.undo') + '")')), 'toast with undo');
  await c.click('#toast [data-rules-undo]'); check(await until(c, () => same(C0, get(APPDIR + '/CLAUDE.md')) && same(A0, get(APPDIR + '/AGENTS.md'))), 'both files byte-identical to before');
});
await test('"Always keep in sync" is on by default; after the set-up click a new section moves by itself and the toast offers undo', async () => {
  equal(await c.js('settings.rulesAuto'), true, 'on by default'); await observerOpen(); await c.click('#observer [data-rules="open"]'); check(await until(c, () => c.js('document.querySelectorAll("#rulesSheet [data-r=item]").length > 0')), 'sheet'); await c.wait(200); await c.click('#rulesSheet [data-rules=apply]'); check(await until(c, () => c.js('!document.querySelector("#rulesSheet").open')), 'set-up done');
  writeFileSync(APPDIR + '/CLAUDE.md', get(APPDIR + '/CLAUDE.md').toString() + '\n## Von Hand ergänzt\nGilt für beide.\n'); check(await until(c, () => get(APPDIR + '/AGENTS.md').toString().includes('Gilt für beide.'), 15000), 'moved to AGENTS.md by itself'); check(!get(APPDIR + '/CLAUDE.md').toString().includes('Gilt für beide.'), 'and gone from CLAUDE.md');
  check(await until(c, () => c.js('document.querySelector("#toast").innerText.includes("' + part('rules.done.auto') + '") && !!document.querySelector("#toast [data-rules-undo]")')), 'toast about it with undo'); await c.click('#toast [data-rules-undo]'); check(await until(c, () => get(APPDIR + '/CLAUDE.md').toString().includes('Gilt für beide.')), 'undo puts it back');
});
await test('The setting is in the settings menu; off: a new section only gives a hint', async () => {
  await c.js('updateSettings({ rulesAuto: false })'); await c.wait(500); writeFileSync(APPDIR + '/CLAUDE.md', get(APPDIR + '/CLAUDE.md').toString() + '\n## Noch eins\nNur ein Hinweis.\n'); await c.wait(1500);
  check(get(APPDIR + '/CLAUDE.md').toString().includes('Nur ein Hinweis.') && !get(APPDIR + '/AGENTS.md').toString().includes('Nur ein Hinweis.'), 'not moved'); await observerOpen(); check(await until(c, () => c.js('document.querySelector("#observer").innerText.includes("' + part('rules.hint.pending', 1) + '")')), 'hint about something new');
  await c.js('document.querySelector("#topbar [data-cmd=settings]").click()'); await c.wait(400); check(await c.js('document.querySelector("#settingsMenu").innerText.includes("' + say('rules.auto') + '")'), 'menu entry'); await c.js('document.querySelector("#settingsMenu").hidePopover()');
});
await test('Rules: no script errors', async () => equal([c.errors, c.mainErrors], [[], []], 'errors'));
await quitApp(c);
finish();

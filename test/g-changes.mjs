/* Test group: uncommitted changes. Runs alone with: npm test -- changes */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, execFileSync, createRequire, T, test, equal, check, quitApp, text, ready, command, FONT_SIZES, finish } from './shared.mjs';
/* ---------- Group 6: uncommitted changes ---------- */
{
  const rq = createRequire(import.meta.url), { countChanges, patch, disableFilters } = rq('../changes.js'), { rmSync, readdirSync } = await import('node:fs');
  const g = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' });
  const linesText = (n, p = 'z') => Array.from({ length: n }, (_, i) => `${p}${i + 1}`).join('\n') + '\n';
  const REPO = T + '/repo-changes'; rmSync(REPO, { recursive: true, force: true }); mkdirSync(REPO, { recursive: true });
  g(REPO, 'init', '-q'); const w = (p, t) => writeFileSync(REPO + '/' + p, t);
  w('a.txt', linesText(10)); w('b.txt', linesText(5)); w('ä ö.txt', linesText(3)); w('c.txt', linesText(4)); writeFileSync(REPO + '/bin.dat', Buffer.from([1, 2, 0, 3, 4])); g(REPO, 'add', '-A'); g(REPO, 'commit', '-q', '-m', 'start');
  w('a.txt', linesText(10) + 'x1\nx2\nx3\n'); g(REPO, 'add', 'a.txt'); /* staged, +3 */
  w('b.txt', linesText(3)); /* unstaged, -2 */
  w('ä ö.txt', 'z1\nGEÄNDERT\nz3\n'); /* +1 -1, umlaut and spaces */
  g(REPO, 'mv', 'c.txt', 'c2.txt'); /* renamed */
  writeFileSync(REPO + '/bin.dat', Buffer.from([9, 9, 0, 9])); /* binary changed */
  w('neu.txt', linesText(7)); w('neu ü.txt', '<img src=x onerror="window.PWNED=1">\nzweite & <b>Zeile</b>\n'); w('.gitignore', '*.log\n'); w('ignoriert.log', linesText(50)); /* new, untracked (.gitignore counts too), ignored */
  const EXPECTED = { fileCount: 8, plus: 14, minus: 3 }, w2 = (p, t) => writeFileSync(T + '/repo-changes2/' + p, t);
  /* Second, independent count: git status for the files, shortstat for lines of tracked files, our own count of the new files */
  const independentCount = () => {
    const status = g(REPO, 'status', '--porcelain=v1', '-z', '--untracked-files=all').split('\0').filter(Boolean); let n = 0, untracked = [];
    for (let i = 0; i < status.length; i++) { const s = status[i]; n++; if (s.startsWith('R')) i++; if (s.startsWith('??')) untracked.push(s.slice(3)); }
    const shortstat = g(REPO, 'diff', 'HEAD', '--shortstat'), p = +(/(\d+) insertion/.exec(shortstat)?.[1] || 0), m = +(/(\d+) deletion/.exec(shortstat)?.[1] || 0);
    const nl = untracked.reduce((s, f) => s + readFileSync(REPO + '/' + f, 'utf8').split('\n').filter((x, i, a) => x !== '' || i < a.length - 1).length, 0);
    return { fileCount: n, plus: p + nl, minus: m };
  };
  await test('Changes: the count matches a second, independent count (staged, unstaged, new, renamed, binary, umlaut, ignored file does not count)', async () => {
    const r = await countChanges(REPO); equal({ fileCount: r.fileCount, plus: r.plus, minus: r.minus }, EXPECTED, 'count'); equal(independentCount(), EXPECTED, 'control: the second count has to say the same');
    const pf = r.files.map(x => x.path).sort(); equal(pf, ['.gitignore', 'a.txt', 'b.txt', 'bin.dat', 'c2.txt', 'neu ü.txt', 'neu.txt', 'ä ö.txt'].sort(), 'file names'); check(r.files.find(x => x.path === 'bin.dat').bin && r.files.find(x => x.path === 'c2.txt').oldPath === 'c.txt', 'binary and renamed recognized');
    const p = await patch(r, 'ä ö.txt'); check(/-z2/.test(p.text) && /\+GEÄNDERT/.test(p.text), 'patch: ' + p.text); equal(await patch(r, '../../etc/passwd'), null, 'foreign path'); equal((await patch(r, 'bin.dat')).bin, true, 'binary patch');
  });
  await test('Changes: repository without a first commit, without Git, without changes, files with spaces', async () => {
    const R2 = T + '/repo-empty'; rmSync(R2, { recursive: true, force: true }); mkdirSync(R2, { recursive: true }); g(R2, 'init', '-q'); equal(await countChanges(R2), null, 'empty repository'); writeFileSync(R2 + '/v m.txt', linesText(4)); g(R2, 'add', 'v m.txt'); writeFileSync(R2 + '/n.txt', linesText(2));
    const r = await countChanges(R2); equal([r.fileCount, r.plus, r.minus], [2, 6, 0], 'without a first commit'); g(R2, 'commit', '-q', '-m', 'x'); const r2 = await countChanges(R2); equal([r2.fileCount, r2.plus], [1, 2], 'after the first commit the new file remains');
    const R3 = T + '/no-git'; mkdirSync(R3, { recursive: true }); equal(await countChanges(R3), null, 'not a Git folder'); equal(await countChanges(T + '/does-not-exist'), null, 'folder missing');
  });
  await test('Changes: a foreign repository cannot execute anything (fsmonitor, external diff, textconv)', async () => {
    const R4 = T + '/repo-foreign'; rmSync(R4, { recursive: true, force: true }); mkdirSync(R4, { recursive: true }); g(R4, 'init', '-q'); writeFileSync(R4 + '/t.txt', 'a\n'); writeFileSync(R4 + '/.gitattributes', '*.txt diff=boese filter=boese2\n'); g(R4, 'add', '-A'); g(R4, 'commit', '-q', '-m', 'x');
    const markerPath = (R4 + '/MARKER').replace(/\\/g, '/'); for (const [k, v] of [['core.fsmonitor', `sh -c "echo fs > ${markerPath}1"`], ['diff.external', `sh -c "echo ex > ${markerPath}2"`], ['diff.boese.textconv', `sh -c "echo tc > ${markerPath}3; cat"`], ['filter.boese2.clean', `sh -c "echo cl > ${markerPath}4; cat"`]]) g(R4, 'config', k, v);
    writeFileSync(R4 + '/t.txt', 'b\n'); const r = await countChanges(R4); equal([r.fileCount, r.plus, r.minus], [1, 1, 1], 'counted'); await patch(r, 't.txt');
    equal(readdirSync(R4).filter(x => x.startsWith('MARKER')), [], 'control through the back door');
    const control = g(R4, 'diff', '--ext-diff'); check(readdirSync(R4).some(x => x.startsWith('MARKER')), 'control: without our switches the repository would execute something ' + control.slice(0, 40));
  });
  /* A repository whose filter would create a marker file when comparing. The control shows that the filter really runs without our switches. */
  const markerPath = (R, n) => (R + '/MARKER' + n).replace(/\\/g, '/'), hasMarker = (R, n) => existsSync(R + '/MARKER' + n), clearMarker = (R, n) => rmSync(R + '/MARKER' + n, { force: true });
  const filterRepo = (R, attr, key, n) => { rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/t.txt', 'aaaa\n'); writeFileSync(R + '/.gitattributes', `*.txt filter=${attr}\n`); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x'); g(R, 'config', key, `sh -c "echo cl > ${markerPath(R, n)}; cat"`); writeFileSync(R + '/t.txt', 'bbbbbb\n'); };
  await test('Changes: a filter name containing "=" is switched off, the filter does not run (A3)', async () => {
    const R = T + '/repo-equals-sign'; filterRepo(R, 'a=b', 'filter.a=b.clean', 5);
    g(R, 'diff', 'HEAD', '--numstat'); check(hasMarker(R, 5), 'control: without our switches the filter runs'); clearMarker(R, 5);
    const r = await countChanges(R); equal([r.fileCount, r.plus, r.minus], [1, 1, 1], 'counted'); await patch(r, 't.txt'); equal(hasMarker(R, 5), false, 'the filter with "=" in its name did not run');
  });
  await test('Changes: a submodule does not start its own status run with its filters (A3)', async () => {
    const SUB = T + '/repo-sub-source', R = T + '/repo-with-sub'; for (const d of [SUB, R]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); g(d, 'init', '-q'); }
    writeFileSync(SUB + '/s.txt', 'aaaa\n'); writeFileSync(SUB + '/.gitattributes', '*.txt filter=sf\n'); g(SUB, 'add', '-A'); g(SUB, 'commit', '-q', '-m', 's');
    g(R, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', SUB.replace(/\\/g, '/'), 'sub'); g(R, 'commit', '-q', '-m', 'with submodule');
    g(R + '/sub', 'config', 'filter.sf.clean', `sh -c "echo cl > ${markerPath(R, 6)}; cat"`); writeFileSync(R + '/sub/s.txt', 'bbbb\n'); /* same size, different time: git has to compare the content */
    g(R, 'diff', 'HEAD', '--numstat'); check(hasMarker(R, 6), 'control: without our switches the filter of the submodule runs'); clearMarker(R, 6);
    await countChanges(R); equal(hasMarker(R, 6), false, 'the filter of the submodule did not run');
  });
  await test('Changes: if determining the filters fails (too long, truncated) there is no count and no comparison, and filters are determined anew before every patch (A3, B6)', async () => {
    const R = T + '/repo-filter-list'; filterRepo(R, 'letzter', 'filter.zzletzter.clean', 7);
    const many = Array.from({ length: 30000 }, (_, i) => `[filter "f${i}"]\n\tclean = xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n`).join(''); /* more than 1 MB of output, the real filter is at the very end */
    const cfg = readFileSync(R + '/.git/config', 'utf8'); writeFileSync(R + '/.git/config', many + cfg); g(R, 'config', 'filter.letzter.clean', `sh -c "echo cl > ${markerPath(R, 7)}; cat"`);
    const f = await disableFilters(R); equal(f.ok, false, 'a truncated list is an error'); const r = await countChanges(R); equal(r, { error: true }, 'no count'); equal(hasMarker(R, 7), false, 'nothing was compared');
    equal((await disableFilters(T + '/does-not-exist')).ok, false, 'folder missing: error'); const emptyCfg = T + '/empty-git-config'; writeFileSync(emptyCfg, ''); const prev = [process.env.GIT_CONFIG_GLOBAL, process.env.GIT_CONFIG_NOSYSTEM]; process.env.GIT_CONFIG_GLOBAL = emptyCfg; process.env.GIT_CONFIG_NOSYSTEM = '1'; /* this PC's settings (Git LFS) should not count */
    let without; try { without = await disableFilters(REPO); } finally { for (const [k, v] of [['GIT_CONFIG_GLOBAL', prev[0]], ['GIT_CONFIG_NOSYSTEM', prev[1]]]) v === undefined ? delete process.env[k] : process.env[k] = v; } equal([without.ok, without.config], [true, []], '"no match" (exit code 1) is not an error');
    const R2 = T + '/repo-patch-new'; filterRepo(R2, 'p', 'filter.p.clean', 8); clearMarker(R2, 8); const r2 = await countChanges(R2); equal(hasMarker(R2, 8), false, 'counting executes nothing'); const e = await patch(r2, 't.txt'); check(e && /\+bbbbbb/.test(e.text), 'the patch arrives');
    g(R2, 'config', '--add', 'filter.nachher.clean', `sh -c "echo cl > ${markerPath(R2, 8)}; cat"`); r2.extra = []; await patch(r2, 't.txt'); equal(hasMarker(R2, 8), false, 'a filter configured after counting does not run for the patch (determined anew, not the old list)');
  });
  await test('Changes: a repository with a broken index is "not readable", not "nothing changed" (B6)', async () => {
    const R = T + '/repo-broken'; rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/t.txt', 'a\n'); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x'); writeFileSync(R + '/.git/index', 'not an index'); writeFileSync(R + '/t.txt', 'b\n');
    const r = await countChanges(R); equal(r, { error: true }, 'error instead of null'); equal(new (rq('../changes.js').Changes)().summary(r), { error: true }, 'summary');
  });
  await test('Changes: limits are stated: more than 300 new files and large text files ("at least"), a large text file is called "too big" and not "binary", the list says when it is incomplete (B6)', async () => {
    const R = T + '/repo-limits'; rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/start.txt', 'a\n'); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x');
    for (let i = 0; i < 305; i++) writeFileSync(`${R}/n${String(i).padStart(3, '0')}.txt`, 'eins\n'); writeFileSync(R + '/riesig.txt', 'zeile\n'.repeat(400000)); writeFileSync(R + '/bin.dat', Buffer.concat([Buffer.from([1, 0, 2]), Buffer.alloc(2 * 1024 * 1024)]));
    const r = await countChanges(R); equal([r.atLeast, r.incomplete, r.files.length, r.fileCount], [true, true, 300, 307], 'limit, list, files');
    const big = r.files.find(x => x.path === 'riesig.txt'), bin = r.files.find(x => x.path === 'bin.dat'); if (big) equal([big.tooBig, big.bin], [true, false], 'large text file: too big, not binary'); if (bin) equal([bin.tooBig, bin.bin], [false, true], 'large binary file: binary');
    const pg = big && await patch(r, 'riesig.txt'); if (big) equal([pg.tooBig, pg.bin], [true, false], 'patch: too big'); equal(new (rq('../changes.js').Changes)().summary(r).atLeast, true, 'the summary says at least');
    const R2 = T + '/repo-no-limit'; rmSync(R2, { recursive: true, force: true }); mkdirSync(R2, { recursive: true }); g(R2, 'init', '-q'); writeFileSync(R2 + '/a.txt', 'a\n'); equal(new (rq('../changes.js').Changes)().summary(await countChanges(R2)), { fileCount: 1, plus: 1, minus: 0 }, 'without a limit there is no "at least"');
  });
  await test('Changes: new files are checked with lstat before they are shown (no link, only regular files, otherwise not even opened) and never loaded whole, at most the allowed amount is read (A4)', async () => {
    const R = T + '/repo-link'; rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/start.txt', 'a\n'); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x');
    writeFileSync(R + '/neu.txt', 'harmlos\n'); writeFileSync(R + '/gross.txt', 'zeile\n'.repeat(60000)); const r = await countChanges(R);
    /* Real links cannot be created on Windows without administrator rights, so lstat is faked and we watch whether anything is opened afterwards */
    const fsm = rq('node:fs'), P = fsm.promises, orig = { open: P.open, lstat: P.lstat, rfs: fsm.readFileSync }; let readBytes = 0, opened = [], wholeReads = 0;
    P.open = async (p, ...a) => { opened.push(String(p)); const h = await orig.open(p, ...a), read = h.read.bind(h); h.read = (b, o, l, pos) => { readBytes += l; return read(b, o, l, pos); }; return h; }; fsm.readFileSync = (...a) => { wholeReads++; return orig.rfs(...a); };
    try {
      const p0 = await patch(r, 'gross.txt'); equal([p0.truncated, p0.text.split('\n').length < 40000], [true, true], 'large file truncated (60000 lines, at most the first 200 KB shown)'); check(readBytes > 0 && readBytes <= 200 * 1024, 'read at most 200 KB, was ' + readBytes); equal(wholeReads, 0, 'never loaded whole (readFileSync)');
      P.lstat = async (p, ...a) => /neu\.txt$/.test(String(p)) ? { isFile: () => false, isSymbolicLink: () => true, size: 8, mtimeMs: 1 } : orig.lstat(p, ...a); opened = [];
      equal(await patch(r, 'neu.txt'), null, 'recognized as a link: no patch'); equal(opened.filter(x => /neu\.txt$/.test(x)), [], 'a link is not even opened');
    } finally { P.open = orig.open; P.lstat = orig.lstat; fsm.readFileSync = orig.rfs; }
    equal((await patch(r, 'neu.txt')).text.includes('harmlos'), true, 'control: without the faked link the file is shown');
  });
  await test('Changes: Git runs at most twice at a time, even spread over several calls; counted files are cached by size and time (B5)', async () => {
    const { git, peak } = rq('../git.js'), { countFile } = rq('../changes.js');
    await Promise.all(Array.from({ length: 10 }, () => git(REPO, ['rev-parse', '--show-toplevel']))); await Promise.all([countChanges(REPO), countChanges(REPO), countChanges(T + '/repo-empty')]); equal(peak(), 2, 'simultaneous Git runs, at most');
    const d = T + '/count-cache.txt'; writeFileSync(d, 'a\nb\n'); const t0 = new Date(Date.now() - 60000); (await import('node:fs')).utimesSync(d, t0, t0); equal((await countFile(d)).plus, 2, 'first count');
    writeFileSync(d, 'abc\n'); (await import('node:fs')).utimesSync(d, t0, t0); /* same size, same time */ equal((await countFile(d)).plus, 2, 'cached: same size and time are not read again');
    const t1 = new Date(Date.now() - 30000); (await import('node:fs')).utimesSync(d, t1, t1); equal((await countFile(d)).plus, 1, 'different time: read again'); check(countFile(d) instanceof Promise, 'asynchronous');
  });
  await test('Changes: file names that look like patterns are taken literally, the patch of "[ab].txt" does not show "a.txt"', async () => {
    const R = T + '/repo-literal'; rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/[ab].txt', 'one\n'); writeFileSync(R + '/a.txt', 'one\n'); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x');
    writeFileSync(R + '/[ab].txt', 'BRACKET\n'); writeFileSync(R + '/a.txt', 'PLAIN\n'); const r = await countChanges(R); equal(r.fileCount, 2, 'files'); const p = await patch(r, '[ab].txt');
    check(/BRACKET/.test(p.text) && !/PLAIN/.test(p.text), 'patch: ' + p.text); check(/PLAIN/.test(g(R, 'diff', 'HEAD', '--', '[ab].txt')), 'control: without our switch Git reads the name as a pattern');
  });
  await test('Changes: a new file that cannot be read counts as a file with an unknown number of lines, it does not disappear', async () => {
    const R = T + '/repo-unreadable'; rmSync(R, { recursive: true, force: true }); mkdirSync(R, { recursive: true }); g(R, 'init', '-q'); writeFileSync(R + '/start.txt', 'a\n'); g(R, 'add', '-A'); g(R, 'commit', '-q', '-m', 'x'); writeFileSync(R + '/locked.txt', 'x\n'); writeFileSync(R + '/fine.txt', 'a\nb\n');
    const P = rq('node:fs').promises, open = P.open; let r; P.open = async (p, ...a) => { if (/locked\.txt$/.test(String(p))) throw Object.assign(new Error('locked'), { code: 'EBUSY' }); return open(p, ...a); }; try { r = await countChanges(R); } finally { P.open = open; }
    equal([r.fileCount, r.plus, r.atLeast], [2, 2, true], 'both files count, "at least" is stated'); equal(r.files.find(x => x.path === 'locked.txt').unreadable, true, 'marked as unreadable'); equal((await patch(r, 'locked.txt')).unreadable, true, 'patch says unreadable');
  });
  await test('Changes: the snapshot cache holds at most 20 folders and the three newest per pane (C3)', async () => {
    const { Changes } = rq('../changes.js'), a = new Changes(); const tickets = []; for (let i = 0; i < 30; i++) tickets.push(a.remember('w' + i, { files: [], topEl: REPO })); equal(a.snapshots.size, 20, 'at most 20');
    const ms = [1, 2, 3, 4].map(() => a.remember('w99', { files: [] })), m2 = ms[3]; equal(ms.map(m => a.snapshots.has(m)), [false, true, true, true], 'the three newest per pane'); equal(await a.patch('w0', tickets[0], 'x'), null, 'evicted snapshot'); equal(await a.patch('w1', m2, 'x'), null, 'the ticket of another pane is not valid');
  });
  const STATE = { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [], profiles: [], panes: { w1: { folder: REPO, kind: 'terminal' } } };
  const c = await launch({ dataDir: T + '/ud-changes', state: STATE }); await c.wait(2500); await ready(c, 'w1');
  await command(c, 'w1', '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const mm = (await text(c, 'w1')).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/);
  const ps = (e, body = {}) => fetch(mm[1] + e, { method: 'POST', headers: { 'X-Terminal-Token': mm[2], 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await test('Changes: the footer shows the count only with Claude data, hover text is right, can be switched off', async () => {
    equal(await c.js(`document.querySelector('.changes').hidden`), true, 'nothing without Claude data'); for (let i = 0; i < 40 && !(await c.js('panes.w1.branch')); i++) await c.wait(250); check(await c.js(`!document.querySelector('.pane .head .branch').hidden && document.querySelector('.pane .foot').hidden`), 'branch in the header even without Claude data, no footer');
    await ps('StatusLine', { model: 'Haiku 5.5', context: { pct: 10 } }); await c.wait(2000);
    equal(await c.js(`document.querySelector('.changes').innerText`), '+14 −3', 'count'); equal(await c.js(`[document.querySelector('.changes').dataset.tip, document.querySelector('.changes').dataset.tip2]`), [say('foot.changes.tip', { files: say('count.files.many', { n: 8 }) }), say('foot.changes.own')], 'hover');
    equal(await c.js(`[...document.querySelectorAll('.pane .foot > *:not([hidden])')].map(e => ['branch', 'changes', 'model', 'context'].find(k => e.classList.contains(k)) || 'spacer')`), ['spacer', 'changes', 'model', 'context'], 'footer: changes, model, context');
    check((await c.js(`document.querySelector('.pane .head .branch').innerText`)).length > 0, 'the branch is in the header');
    await c.js('updateSettings({showChanges:false}); 0'); equal(await c.js(`document.querySelector('.changes').hidden`), true, 'switched off'); await c.js('updateSettings({showChanges:true}); 0');
  });
  await test('Changes: refresh after PostToolUse is bundled, never two queries per folder at a time', async () => {
    writeFileSync(REPO + '/spaeter.txt', 'eins\n'); for (let i = 0; i < 5; i++) await ps('PostToolUse', { tool_name: 'Write', tool_input: { i } }); await c.wait(2500);
    equal(await c.js(`document.querySelector('.changes').innerText`), '+15 −3', 'the new file appears'); rmSync(REPO + '/spaeter.txt');
    const { Changes } = rq('../changes.js'), a = new Changes(); const [p1, p2, p3] = [a.get(REPO), a.get(REPO), a.get(REPO)]; await Promise.all([p1, p2, p3]); equal(a.running.size, 0, 'nothing in progress afterwards'); check(p1 === p2 && p2 === p3, 'simultaneous calls share one query');
  });
  await test('Changes sheet: a click opens it with the file list, the patch loads on unfolding, file content stays text (no HTML)', async () => {
    await c.click('.changes'); await c.wait(1500); equal(await c.js('document.querySelector("#sheet").open'), true, 'open'); const t = await c.js('document.querySelector("#sheet").innerText'); check(t.includes(say('chg.title')) && t.includes(say('count.files.many', { n: 8 })) && t.includes('+14 −3'), 'header: ' + t.slice(0, 120));
    equal(await c.js(`document.querySelectorAll('#sheet details').length`), 8, 'file list'); equal(await c.js(`document.querySelectorAll('#sheet .patch .line').length`), 0, 'patch only on unfolding');
    check(!/Erkl|Vorteil|Risiko|Freigeben|Ja\b/.test(t), 'no explanation, no buttons: ' + t); equal(await c.js(`document.querySelectorAll('#sheet button:not([data-cmd="close"])').length`), 0, 'no buttons to approve');
    const i = await c.js(`[...document.querySelectorAll('#sheet details')].findIndex(d => d.innerText.includes('neu ü.txt'))`); await c.js(`document.querySelectorAll('#sheet details')[${i}].open = true`); await c.wait(1200);
    const raw = await c.js(`document.querySelectorAll('#sheet details')[${i}].querySelector('.patch').innerText`); check(raw.includes('<img src=x onerror="window.PWNED=1">') && raw.includes('<b>Zeile</b>'), 'text stays text: ' + raw);
    equal(await c.js(`[document.querySelectorAll('#sheet img, #sheet b').length, window.PWNED === undefined]`), [0, true], 'no HTML was created'); equal(await c.js(`[...document.querySelectorAll('#sheet details')[${i}].querySelectorAll('.no')].map(e=>e.innerText).join(',')`), ',1,2', 'line numbers (hunk header without)');
    const j = await c.js(`[...document.querySelectorAll('#sheet details')].findIndex(d => d.innerText.includes('ä ö.txt'))`); await c.js(`document.querySelectorAll('#sheet details')[${j}].open = true`); await c.wait(1000); const p2 = await c.js(`document.querySelectorAll('#sheet details')[${j}].querySelector('.patch').innerText`); check(/GEÄNDERT/.test(p2) && /z2/.test(p2), 'patch with umlaut: ' + p2);
    await c.press('Escape'); await c.wait(300); equal(await c.js('document.querySelector("#sheet").open'), false, 'Esc closes');
  });
  await test('Changes sheet: it stays with the project and snapshot it was opened with, even if the pane is somewhere else in the main process by now (B1)', async () => {
    const R2 = T + '/repo-changes2'; rmSync(R2, { recursive: true, force: true }); mkdirSync(R2, { recursive: true }); g(R2, 'init', '-q'); w2('a.txt', 'z1\n'); g(R2, 'add', '-A'); g(R2, 'commit', '-q', '-m', 'x'); w2('a.txt', 'FREMDER INHALT\n');
    const ps1 = p => `'${p.replace(/\//g, '\\')}'`, N = p => p.replace(/\//g, '\\').toLowerCase();
    await c.js(`window.OSC_SEEN = {}; window.ORIG_REPORT = onFolderReport; window.onFolderReport = (id, d) => { OSC_SEEN[id] = d; return ORIG_REPORT(id, d) }; 0`);
    await command(c, 'w1', `Set-Location -LiteralPath ${ps1(R2)}`, 900); for (let i = 0; i < 20 && N(await c.js('panes.w1.folder')) !== N(R2); i++) await c.wait(150); const osc2 = await c.js('OSC_SEEN.w1'); check(typeof osc2 === 'string' && osc2.length > 10, 'recorded a valid report for the second project');
    await command(c, 'w1', `Set-Location -LiteralPath ${ps1(REPO)}`, 900); for (let i = 0; i < 20 && N(await c.js('panes.w1.folder')) !== N(REPO); i++) await c.wait(150); await c.js('window.onFolderReport = ORIG_REPORT; 0'); await c.wait(1500);
    await c.click('.changes'); await c.wait(1500); equal(await c.js('document.querySelector("#sheet").open'), true, 'open');
    const r = await c.js(`bridge.reportFolder('w1', ${JSON.stringify(osc2)})`); equal(N(r.folder), N(R2), 'in the main process the pane is now in the second project');
    const i = await c.js(`[...document.querySelectorAll('#sheet details')].findIndex(d => d.innerText.includes('a.txt') && !d.innerText.includes('new'))`); await c.js(`document.querySelectorAll('#sheet details')[${i}].open = true`); await c.wait(1200);
    const patchText = await c.js(`document.querySelectorAll('#sheet details')[${i}].querySelector('.patch').innerText`); check(/x1/.test(patchText) && !/FREMDER/.test(patchText), 'the patch comes from the project and snapshot of the opened sheet: ' + patchText.slice(0, 120));
    await c.press('Escape'); await c.wait(300); await command(c, 'w1', `Set-Location -LiteralPath ${ps1(REPO)}`, 900); await c.wait(1500);
  });
  await test('Changes sheet: a late answer does not overwrite a newly opened sheet, and the name comes from the same answer as the list', async () => {
    const seen = await c.js(`(async () => {
      const keep = [panes.w1.name, panes.w1.project], real = renderSheet, drawn = []; window.renderSheet = (s, d) => { drawn.push([s.name, d && d.fileCount]); return real(s, d); };
      try { panes.w1.name = 'WRONG'; panes.w1.project = 'C:/x/WRONG'; const first = openSheet('w1'); $('#sheet').close(); const second = openSheet('w1'); await first; await second; $('#sheet').close(); } finally { window.renderSheet = real; [panes.w1.name, panes.w1.project] = keep; }
      return drawn; })()`); equal(seen, [['repo-changes', 8]], 'drawn exactly once, with the name from the answer');
  });
  await test('Display: "could not be read" instead of "nothing changed", "at least" when a limit is reached, the list says when it is incomplete, a large text file is called "too large" (B6)', async () => {
    const chg = () => c.js(`[document.querySelector('.changes').innerText, document.querySelector('.changes').dataset.tip]`);
    await c.js(`panes.w1.changes = { error: true }; updatePane('w1'); 0`); const f = await chg(); equal(f[0], '?', 'footer on error'); check(f[1].includes(say('foot.changes.err')), 'hover: ' + f[1]);
    await c.js(`panes.w1.changes = { fileCount: 305, plus: 400, minus: 2, atLeast: true }; updatePane('w1'); 0`); const m = await chg(); equal(m[0], say('foot.atLeast') + '+400 −2', 'footer with limit'); equal(m[1], say('foot.changes.tip.atLeast', { files: say('count.files.many', { n: 305 }) }), 'hover with limit');
    await c.js(`renderSheet({ id: 'w1', name: 'x' }, { fileCount: 305, plus: 400, minus: 2, atLeast: true, incomplete: true, files: [{ path: 'g.txt', oldPath: '', plus: 0, minus: 0, bin: false, tooBig: true, isNew: true }, { path: 'b.dat', oldPath: '', plus: 0, minus: 0, bin: true, tooBig: false, isNew: true }] }); 0`);
    const t = await c.js('document.querySelector("#sheet").innerText'); check(t.includes(say('chg.summary.atLeast', { files: say('count.files.many', { n: 305 }), pm: '+400 −2' })) && t.includes(say('chg.incomplete.atLeast', { shown: 2, total: 305 })), 'header and note: ' + t.replace(/\n/g, '|')); check(t.includes(say('chg.pm.big')) && t.includes(say('chg.pm.bin')), 'a large text file is called "too large", a binary file "binary"');
    await c.js(`renderSheet({ id: 'w1', name: 'x' }, { error: true }); 0`); check((await c.js('document.querySelector("#sheet").innerText')).includes(say('chg.error')) && !(await c.js('document.querySelector("#sheet").innerText')).includes(say('chg.none')), 'sheet on error');
    await c.js(`panes.w1.changes = null; loadChanges('w1'); 0`); await c.wait(2000); equal((await chg())[0], '+14 −3', 'the real count again');
  });
  await test('Changes: no errors and only three font sizes with the sheet', async () => {
    await c.click('.changes'); await c.wait(1200); await c.js(`document.querySelectorAll('#sheet details').forEach(d => d.open = true)`); await c.wait(1200); const gr = await c.js(FONT_SIZES); check(gr.length <= 3, 'sizes: ' + gr.join(',')); await c.press('Escape');
    equal([c.errors, c.mainErrors, c.dialogs], [[], [], []], 'errors');
  });
  await ps('PostToolUse', { tool_name: 'Write', tool_input: {} }); /* The bundled changes query is still running when the app already closes: that must not cause an error in the main process */
  await quitApp(c);
}

finish();

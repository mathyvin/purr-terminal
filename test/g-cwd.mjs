/* Test group: folder of the shell, question for a new terminal. Runs alone with: npm test -- cwd */
import { say, launch, mkdirSync, execFileSync, createRequire, T, test, equal, check, quitApp, text, ready, command, until, finish } from './shared.mjs';
/* ---------- Group 7: folder of the shell, question for a new terminal ---------- */
{
  const rq = createRequire(import.meta.url), { PS_CWD } = rq('../sessions.js'), { rmSync } = await import('node:fs'), { spawnSync } = await import('node:child_process');
  const ROOT = T + '/cwd'; rmSync(ROOT, { recursive: true, force: true });
  const SPECIAL = ROOT + `/Pr;oj 'ä' [x] (1)`, SUB = SPECIAL + '/src', PLAIN = ROOT + '/zweites projekt', START = ROOT + '/start';
  const NAMED = ROOT + '/Mein Projekt ä'; for (const d of [SUB, PLAIN, START, NAMED]) mkdirSync(d, { recursive: true });
  execFileSync('git', ['-C', SPECIAL, 'init', '-q']); const N = p => p.replace(/\//g, '\\').replace(/[\\]+$/, '').toLowerCase(), ps1 = p => `'${p.replace(/\//g, '\\').replace(/'/g, "''")}'`;
  const STATE = { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [PLAIN], profiles: [], panes: { w1: { folder: START, kind: 'terminal' } } };
  const o = await launch({ dataDir: T + '/ud-cwd', state: STATE }); await o.wait(2500); await ready(o, 'w1');
  const cd = async (id, p) => { await command(o, id, `Set-Location -LiteralPath ${ps1(p)}`, 600); for (let i = 0; i < 20; i++) { if (N(await o.js(`panes.${id}.folder`)) === N(p)) return; await o.wait(150); } };
  await test('Folder: the prompt wrapper leaves the prompt of the user, $? and $LASTEXITCODE unchanged and reports the folder', async () => {
    const run = extra => spawnSync('powershell.exe', ['-NoProfile', '-Command', `function prompt { 'MEIN ' + $? + ' ' + $LASTEXITCODE + '> ' }; $env:TERMINAL_OSC='k1'; ${extra}; cmd /c exit 3; $x = prompt; $x; "ENDE $LASTEXITCODE $?"`], { encoding: 'utf8', cwd: PLAIN }).stdout;
    const without = run(''), withHook = run(PS_CWD); const cleaned = withHook.replace(/\x1b\]7777;k1;[^\x07]*\x07/g, '').replace(/\x1b(\[\?\d+[hl]|7)/g, ''); equal(cleaned, without, 'output with and without the wrapper'); check(/MEIN False 3> /.test(without), 'control: ' + without);
    const m = /\x1b\]7777;k1;([^\x07]*)\x07/.exec(withHook); check(m && Buffer.from(m[1], 'base64').toString('utf8').toLowerCase() === PLAIN.replace(/\//g, '\\').toLowerCase(), 'report: ' + (m && m[1])); check(!/TERMINAL_OSC/.test(spawnSync('powershell.exe', ['-NoProfile', '-Command', `$env:TERMINAL_OSC='k1'; ${PS_CWD}; (cmd /c set) -join ';'`], { encoding: 'utf8' }).stdout), 'the key does not stay in the environment for child processes');
  });
  await test('Folder: cd into another project changes header, sidebar, palette, recent folders, saved state and branch (umlaut, spaces, brackets, semicolon, apostrophe)', async () => {
    equal(await o.js('panes.w1.name'), 'start', 'before'); await cd('w1', SPECIAL); const name = `Pr;oj 'ä' [x] (1)`;
    equal([N(await o.js('panes.w1.project')), await o.js('panes.w1.name'), await o.js(`document.querySelector('.pane[data-id="w1"] h2').textContent`)], [N(SPECIAL), name, name], 'project and header'); equal(await o.js(`document.querySelector('.pane[data-id="w1"] h2').dataset.tip.toLowerCase()`), SPECIAL.replace(/\//g, '\\').toLowerCase(), 'hover shows the full path');
    check((await o.js(`document.querySelector('#sidebar .session[data-id="w1"]').innerText`)).includes(name), 'sidebar'); await o.js('openPalette()'); await o.wait(200); check((await o.js('document.querySelector("#hits").innerText')).includes(name), 'palette'); await o.press('Escape');
    equal(N(await o.js('recent[0]')), N(SPECIAL), 'recent folders'); await o.js('saveNow()'); const z = await o.js('bridge.loadState()'); equal([N(z.panes.w1.folder), N(z.panes.w1.project)], [N(SPECIAL), N(SPECIAL)], 'saved state');
    for (let i = 0; i < 20 && !(await o.js('panes.w1.branch')); i++) await o.wait(200); check(await o.js('panes.w1.branch'), 'branch of the new project');
    check(await until(o, async () => !!(await o.js('panes.w1.icon'))), 'the project gets a picture'); equal(await o.js('panes.w1.icon'), await o.js('iconOfProject(panes.w1.project)'), 'the picture follows the project');
  });
  await test('Folder: cd into a subfolder of the same repository does not change the name, the exact place is remembered', async () => {
    const name = await o.js('panes.w1.name'); await cd('w1', SUB); equal([await o.js('panes.w1.name'), N(await o.js('panes.w1.project')), N(await o.js('panes.w1.folder'))], [name, N(SPECIAL), N(SUB)], 'subfolder');
    equal(await o.js(`document.querySelector('.pane[data-id="w1"] h2').dataset.tip.toLowerCase()`), SUB.replace(/\//g, '\\').toLowerCase(), 'hover shows the full path after cd inside the repository too (C5)');
  });
  await test('Folder: a forged OSC sequence without the right random value has no effect', async () => {
    const before = await o.js('[panes.w1.folder, panes.w1.project, panes.w1.name]'); const b64 = Buffer.from(PLAIN.replace(/\//g, '\\'), 'utf8').toString('base64');
    await command(o, 'w1', `[Console]::Out.Write("$([char]27)]7777;falscherSchluessel;${b64}$([char]7)")`, 800); await o.js(`TERM.w1.term.write('\\x1b]7777;;${b64}\\x07\\x1b]7777;x;${b64}\\x07\\x1b]7777;${b64}\\x07'); 0`); await o.wait(500);
    for (const d of ['x', ';', 'k;!!!', 'k;' + Buffer.from('relativ').toString('base64'), 'k;' + Buffer.from('\\\\server\\share').toString('base64'), 'k;' + Buffer.from('C:\\gibt\\es\\nicht\\wirklich').toString('base64')]) equal(await o.js(`bridge.reportFolder('w1', ${JSON.stringify(d)})`), null, 'rejected: ' + d.slice(0, 20));
    equal(await o.js('[panes.w1.folder, panes.w1.project, panes.w1.name]'), before, 'unchanged');
  });
  await test('Folder: cd into a folder without Git clears branch and changes at once', async () => {
    await cd('w1', PLAIN); equal([await o.js('panes.w1.name'), await o.js('panes.w1.branch'), await o.js('panes.w1.changes')], ['zweites projekt', '', null], 'project without Git');
  });
  await test('Folder: late answers about an earlier folder are dropped (branch, changes, folder), the new one counts (B1)', async () => {
    await o.js(`window.OSC_SEEN = {}; window.ORIG_REPORT = onFolderReport; window.onFolderReport = (id, d) => { OSC_SEEN[id] = d; return ORIG_REPORT(id, d) }; 0`); await cd('w1', SPECIAL); const oscS = await o.js('OSC_SEEN.w1'); await cd('w1', PLAIN); await o.js('window.onFolderReport = ORIG_REPORT; 0'); check(typeof oscS === 'string' && oscS.length > 10, 'report recorded');
    equal([await o.js(`bridge.branch('w1')`), await o.js(`bridge.changes('w1')`)], ['', null], 'control: without a folder change the answers arrive');
    /* The queries are already running in the main process when the report of another folder arrives */
    const [z, a, r] = await o.js(`Promise.all([bridge.branch('w1'), bridge.changes('w1'), bridge.reportFolder('w1', ${JSON.stringify(oscS)})])`);
    equal([z, a], [null, { stale: true }], 'answers about the old folder are dropped'); equal(N(r?.folder || ''), N(SPECIAL), 'the report of the new folder counts'); equal(await o.js(`bridge.branch('w1')`) !== null, true, 'after that an answer counts again (new folder)');
    await cd('w1', PLAIN); await o.wait(800); equal(await o.js('panes.w1.name'), 'zweites projekt', 'the interface is back in its initial state');
  });
  await test('Folder: a folder like "..daten" inside the project belongs to the project, only ".." itself leaves it (C1)', async () => {
    const { projectOf } = rq('../cwd.js'), dd = SPECIAL + '/..daten'; mkdirSync(dd, { recursive: true });
    equal(N(await projectOf(dd)), N(SPECIAL), 'subfolder "..daten"'); equal(N(await projectOf(SPECIAL)), N(SPECIAL), 'the root itself'); equal(N(await projectOf(ROOT)), N(ROOT), 'a folder above the project does not belong to it');
  });
  await test('Folder: after a restart the pane opens in the folder used last', async () => {
    await o.js('saveNow()'); await quitApp(o); const n = await launch({ dataDir: T + '/ud-cwd', clean: false }); await n.wait(2500); await ready(n, 'w1');
    equal([N(await n.js('panes.w1.folder')), await n.js('panes.w1.name')], [N(PLAIN), 'zweites projekt'], 'restored'); await command(n, 'w1', '"CWD=[" + (Get-Location).Path + "]"', 700); check(N((await text(n, 'w1')).match(/CWD=\[(.*)\]/g).at(-1).slice(5, -1)) === N(PLAIN), 'the shell starts in the folder'); await quitApp(n);
  });
  const p = await launch({ dataDir: T + '/ud-cwd2', state: { ...STATE, recent: [PLAIN, SPECIAL], panes: { w1: { folder: NAMED, kind: 'terminal' } } } }); await p.wait(2500); await ready(p, 'w1');
  const head = id => p.mouse('mouseMoved', ...[0, 0], { button: 'none' }).then(() => p.center(`.pane[data-id="${id}"] .head h2`)).then(pt => p.mouse('mouseMoved', ...pt, { button: 'none' }));
  const rectOf = id => p.js(`rects.${id}`);
  await test('Splitting a new terminal: question with "Same project" preselected, Enter takes it, the Enter reaches no terminal, the pane lands on the right', async () => {
    await p.js(`window.RECORDED=[]; window.ORIG_PTY=toPty; window.toPty=(i,d)=>{RECORDED.push([i,d]); return ORIG_PTY(i,d)}; 0`); await head('w1'); await p.click('.pane[data-id="w1"] [data-cmd="splitRight"]'); await p.wait(400);
    equal(await p.js('document.querySelector("#newDialog").open'), true, 'dialog'); check((await p.js('document.querySelector("#newDialog").innerText')).toLowerCase().includes(say('new.same').toLowerCase()) && (await p.js('document.querySelector("#newDialog").innerText')).toLowerCase().includes(say('new.other').toLowerCase()), 'sections');
    equal(await p.js(`document.activeElement.hasAttribute('data-same')`), true, 'preselected'); check((await p.js('document.querySelector("#newDialog [data-same]").innerText')).includes('Mein Projekt ä'), 'name in the entry'); equal(await p.js(`document.querySelectorAll('#newDialog [data-folder]').length`), 3, 'same project plus two recent ones');
    await p.press('Enter'); await p.wait(2500); equal(await p.js('order'), ['w1', 'w2'], 'new pane'); await ready(p, 'w2'); equal(N(await p.js('panes.w2.folder')), N(NAMED), 'same folder'); const [a, b] = [await rectOf('w1'), await rectOf('w2')]; check(b.x > a.x && Math.abs(b.y - a.y) < 2, 'to the right of it');
    const passed = await p.js(`RECORDED.filter(x => /[\\r\\n]/.test(x[1]) && !/^\\x1b/.test(x[1])).length`); equal(passed, 0, 'Enter reached the terminal'); await p.js('window.toPty=ORIG_PTY; 0');
  });
  await test('Splitting a new terminal: "Other project" by arrow key, direction down, Esc cancels, the target stays the pane that was split', async () => {
    await head('w1'); await p.click('.pane[data-id="w1"] [data-cmd="splitDown"]'); await p.wait(400); await p.press('Escape'); await p.wait(300); equal([await p.js('document.querySelector("#newDialog").open'), await p.js('order.length')], [false, 2], 'Esc');
    await p.js(`openNewDialog('w1', 'y'); 0`); await p.wait(300); await p.js(`active = 'w2'; 0`); await p.press('ArrowDown'); equal(await p.js(`document.activeElement.dataset.folder`), PLAIN, 'the arrow selects the first other folder'); await p.press('Enter'); await p.wait(2500);
    equal(await p.js('order'), ['w1', 'w2', 'w3'], 'third pane'); await ready(p, 'w3'); equal(N(await p.js('panes.w3.folder')), N(PLAIN), 'other folder'); const [a, c3] = [await rectOf('w1'), await rectOf('w3')]; check(c3.y > a.y && Math.abs(c3.x - a.x) < 2, 'below the split pane w1: ' + JSON.stringify([a, c3]));
  });
  await test('New terminal: arrow up without a selection jumps to the last entry, not the second to last (C5)', async () => {
    await p.js(`openNewDialog('w1', 'y'); 0`); await p.wait(300); await p.click('#newDialog [data-kind="terminal"]'); await p.wait(200); equal(await p.js(`document.activeElement.dataset.kind`), 'terminal', 'focus on the kind, not in the list');
    await p.press('ArrowUp'); equal(await p.js(`document.activeElement.dataset.cmd`), 'choose', 'last entry'); await p.press('Escape'); await p.wait(300);
  });
  await test('Folder: a query from the gap while the project is being looked up is dropped, it would carry the old project', async () => {
    const q = await launch({ dataDir: T + '/ud-cwd-gap', state: STATE, env: { TERMINAL_TEST_CWD_DELAY: '1' } }); await q.wait(2500); await ready(q, 'w1'); await q.wait(2000);
    const move = async p => { await command(q, 'w1', `Set-Location -LiteralPath ${ps1(p)}`, 600); for (let i = 0; i < 40 && N(await q.js('panes.w1.folder')) !== N(p); i++) await q.wait(150); await q.wait(300); };
    await q.js(`window.OSC_SEEN = {}; window.ORIG_REPORT = onFolderReport; window.onFolderReport = (id, d) => { OSC_SEEN[id] = d; return ORIG_REPORT(id, d) }; 0`); await move(PLAIN); const osc = await q.js('OSC_SEEN.w1'); await move(SPECIAL); const back = await q.js('OSC_SEEN.w1'); await q.js('window.onFolderReport = ORIG_REPORT; 0');
    /* The pane is in SPECIAL (Git). The report for PLAIN is accepted, its project is known 1.5 s later. Counting SPECIAL takes several Git calls, so queries sent all the time are still running when the project changes. */
    const [folder, late] = await q.js(`(async () => { let folder; const late = [];
      for (let round = 0; round < 8 && !late.length; round++) { /* until at least one query was really running during the change */
        if (round) await bridge.reportFolder('w1', ${JSON.stringify(back)}); let there = false; const all = []; const r = bridge.reportFolder('w1', ${JSON.stringify(osc)}).then(x => { there = true; folder = x.folder; });
        while (!there) { all.push(bridge.changes('w1').then(v => { if (there) late.push(v); })); await wait(15); } await r; await Promise.all(all); }
      return [folder, late]; })()`);
    equal(N(folder), N(PLAIN), 'the report counts'); check(late.length > 0, 'no query was running during the change'); equal(late.filter(v => !v?.stale), [], 'answers that began before the change are dropped'); equal(await q.js("bridge.changes('w1')"), null, 'control: afterwards the new project answers (no Git)'); await quitApp(q);
  });
  await test('Folder: two panes, no script error, no main process error', async () => equal([p.errors, p.mainErrors, p.dialogs, o.errors, o.mainErrors], [[], [], [], [], []], 'errors'));
  await quitApp(p);
}

finish();

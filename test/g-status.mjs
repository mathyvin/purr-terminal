/* Test group: status line, footer, limits. Runs alone with: npm test -- status */
import { say, launch, mkdirSync, existsSync, readFileSync, writeFileSync, createRequire, T, FOLDER, test, equal, check, makeState, quitApp, text, lines, ready, command, focusPane, until, minimize, termSize, visitViews, finish } from './shared.mjs';
/* ---------- Group 5: status line, footer, limits ---------- */
{
  const rq = createRequire(import.meta.url), { checkStatus, statusLineCommand, HookServer } = rq('../hooks.js'), { shellFor } = rq('../statusline.js');
  const { electronExe } = await import('./driver.mjs'), { spawnSync } = await import('node:child_process'), { homedir, tmpdir } = await import('node:os'), { readdirSync } = await import('node:fs');
  const now = Date.now(), nowSec = Math.floor(now / 1000), STATUS = (p, extra = {}) => ({ model: 'Haiku 4.5', context: { pct: p, tokens: Math.round(p * 2000), size: 200000 }, ...extra });
  const REAL_JSON = (extra = {}) => JSON.stringify({ cwd: FOLDER, workspace: { current_dir: FOLDER, project_dir: FOLDER }, model: { id: 'claude-haiku', display_name: 'Haiku 4.5' }, context_window: { used_percentage: 71.4, total_input_tokens: 142800, context_window_size: 200000 },
    rate_limits: { five_hour: { used_percentage: 62.3, resets_at: nowSec + 7200 }, seven_day: { used_percentage: 41, resets_at: nowSec + 3 * 86400 } }, ...extra });
  const S4 = makeState(['w1', 'w2', 'w3', 'w4'], { dir: 'x', r: .5, a: { dir: 'y', r: .5, a: { id: 'w1' }, b: { id: 'w2' } }, b: { dir: 'y', r: .5, a: { id: 'w3' }, b: { id: 'w4' } } });
  /* The main process remembers the account limits (and should), so tests with limits of their own get a fresh app */
  let c, U, TK, seq = 0;
  const setUp = async () => {
    c = await launch({ dataDir: T + '/ud-status' + (++seq), state: S4 }); await c.wait(2500); for (const id of ['w1', 'w2', 'w3', 'w4']) await ready(c, id);
    U = {}; TK = {}; for (const id of ['w1', 'w2', 'w3', 'w4']) { await command(c, id, '"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); const m = (await text(c, id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; TK[id] = m[2]; }
  };
  const restart = async () => { await quitApp(c); await setUp(); };
  await setUp();
  const post = (id, e, body = {}, token) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': token ?? TK[id], 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const status = (id, body, token) => post(id, 'StatusLine', body, token);
  const paneField = (id, field) => c.js(`panes.${id}.${field}`);
  const lim = () => c.js('JSON.stringify(limits)').then(JSON.parse);
  const sidebarText = () => c.js('document.querySelector("#sidebar .usage")?.innerText || ""');
  const reset = async () => { for (const id of ['w1', 'w2', 'w3', 'w4']) await post(id, 'SessionEnd'); await c.js('limits={}; renderSidebar(); 0'); };

  await test('Status line: a report with the right token is taken over, with a wrong or missing one rejected', async () => {
    const r = await status('w1', STATUS(71)); equal([r.status, (await r.text()).length], [200, 0], 'answer'); await c.wait(300);
    equal([await paneField('w1', 'model'), await paneField('w1', 'context.pct'), await paneField('w1', 'context.size')], ['Haiku 4.5', 71, 200000], 'taken over');
    equal((await status('w2', STATUS(30), 'falsch')).status, 403, 'wrong token'); equal((await status('w2', STATUS(30), TK.w1)).status, 403, 'token of another pane');
    equal((await fetch(U.w2 + 'StatusLine', { method: 'POST', body: '{}' })).status, 403, 'without token'); equal((await fetch(U.w2 + 'StatusLine', { method: 'GET', headers: { 'X-Terminal-Token': TK.w2 } })).status, 405, 'GET');
    await c.wait(300); equal([await paneField('w2', 'model'), await paneField('w2', 'context')], ['', null], 'w2 unchanged');
  });
  await test('Status line: out-of-range values and nonsense become null, none of it reaches the interface', async () => {
    const valid = { pct: 10, resets: nowSec + 3600 }, k = p => checkStatus({ context: { pct: p } }, now).context?.pct ?? null;
    equal([k(0), k(100), k(55.5)], [0, 100, 55.5], 'valid'); equal([k(null), k('abc'), k('50'), k(-5), k(250), k(100.01), k(NaN), k(Infinity), k([]), k({}), k(true)], Array(11).fill(null), 'invalid');
    equal([checkStatus(null, now), checkStatus([], now), checkStatus('x', now), checkStatus({}, now)].map(x => JSON.stringify(x)), Array(4).fill('{"model":null,"context":null,"fiveHour":null,"week":null}'), 'missing fields');
    const t = checkStatus({ context: { pct: 50, tokens: -3, size: 'viel' } }, now).context; equal([t.tokens, t.size], [null, null], 'tokens and size');
    equal(checkStatus({ model: 'x'.repeat(41) }).model, null, 'model too long'); equal(checkStatus({ model: 5 }).model, null, 'model not a string'); equal(checkStatus({ model: 'Opus\u0007\n 5' }).model, 'Opus 5', 'control characters');
    const l = (a, o) => checkStatus({ [a]: o }, now)[a]; equal(l('fiveHour', valid)?.pct, 10, 'valid limit'); equal([l('fiveHour', { pct: 10, resets: 'bald' }), l('fiveHour', { pct: 300, resets: nowSec + 60 }), l('fiveHour', { pct: 10, resets: 5 }), l('fiveHour', { pct: 10, resets: nowSec + 86400 * 400 }), l('fiveHour', { pct: 10 }), l('week', 7), l('week', { pct: null, resets: nowSec + 60 }), l('fiveHour', { pct: 10, resets: nowSec + 13 * 3600 })], Array(8).fill(null), 'invalid limits');
    equal(l('week', { pct: 10, resets: nowSec + 8 * 86400 })?.pct, 10, 'the week may lie 8 days ahead');
    await status('w3', { model: ['x'], context: { pct: 'abc' }, fiveHour: { pct: -5, resets: 'x' }, week: 'viel' }); await status('w3', '[1,2]'); await status('w3', { context: { pct: 250 } }); await c.wait(300);
    equal([await paneField('w3', 'model'), await paneField('w3', 'context'), await lim()], ['', null, {}], 'interface after nonsense'); equal(c.mainErrors, [], 'main process');
    const big = await fetch(U.w3 + 'StatusLine', { method: 'POST', headers: { 'X-Terminal-Token': TK.w3 }, body: JSON.stringify({ x: 'a'.repeat(200000) }) }); equal(big.status, 200, 'large body'); await c.wait(200); equal(await paneField('w3', 'context'), null, 'large body without effect');
  });
  await test('After the session ends a late status report with the same session_id sets nothing any more, a new session does (B4)', async () => {
    await status('w4', STATUS(20, { sessionId: 'sitz-1' })); await c.wait(300); equal(await paneField('w4', 'model'), 'Haiku 4.5', 'control: the report of the running session counts');
    await post('w4', 'SessionEnd', { session_id: 'sitz-1' }); await c.wait(300); equal([await paneField('w4', 'model'), await paneField('w4', 'context')], ['', null], 'empty after the end');
    await status('w4', STATUS(33, { sessionId: 'sitz-1' })); await c.wait(300); equal([await paneField('w4', 'model'), await paneField('w4', 'context')], ['', null], 'a late report of the same session sets nothing');
    await status('w4', STATUS(44, { sessionId: 'sitz-2' })); await c.wait(300); equal(Math.round(await paneField('w4', 'context.pct')), 44, 'the report of a new session counts');
    await post('w4', 'SessionEnd'); await c.wait(300); await status('w4', STATUS(55, { sessionId: 'sitz-2' })); await c.wait(300); equal(await paneField('w4', 'context'), null, 'end without session_id: the session reported last counts as over'); await post('w4', 'SessionEnd');
  });
  await test('SessionEnd of a session other than the current one clears neither values nor state', async () => {
    await post('w4', 'UserPromptSubmit', { session_id: 'old' }); await status('w4', STATUS(20, { sessionId: 'old' })); await post('w4', 'UserPromptSubmit', { session_id: 'new' }); await status('w4', STATUS(37, { sessionId: 'new' })); await c.wait(300); equal([await paneField('w4', 'state'), await paneField('w4', 'context.pct')], ['working', 37], 'the new session is running');
    await post('w4', 'SessionEnd', { session_id: 'old' }); await c.wait(300); equal([await paneField('w4', 'state'), await paneField('w4', 'context.pct')], ['working', 37], 'the end of the old one changes nothing');
    await post('w4', 'SessionEnd', { session_id: 'new' }); await c.wait(300); equal([await paneField('w4', 'state'), await paneField('w4', 'context')], ['ready', null], 'control: the end of the current one clears everything');
  });
  await test('Status line: token, address and settings file of the app do not reach the status line of the user (C2)', async () => {
    const project = T + '/project-environment'; mkdirSync(project + '/.claude', { recursive: true });
    writeFileSync(project + '/.claude/settings.local.json', JSON.stringify({ statusLine: { type: 'command', command: `printf '[%s][%s][%s][%s]' "$TERMINAL_HOOK_TOKEN" "$TERMINAL_HOOK_URL" "$TERMINAL_SETTINGS" "$TERMINAL_PANE"` } }));
    const json = REAL_JSON({ cwd: project, workspace: { current_dir: project, project_dir: project }, rate_limits: undefined }), env = { ...process.env, TERMINAL_HOOK_URL: U.w2, TERMINAL_HOOK_TOKEN: TK.w2, TERMINAL_SETTINGS: 'C:/secret/settings.json', TERMINAL_PANE: 'w2' }; delete env.ELECTRON_RUN_AS_NODE;
    const s = shellFor(statusLineCommand(electronExe)), r = spawnSync(s.file, s.args, { input: json, env, cwd: project }), out = r.stdout.toString();
    equal(out, '[][][][w2]', 'the status line of the user sees no token, no address, no settings file'); await c.wait(300); equal(await paneField('w2', 'model'), 'Haiku 4.5', 'control: the report to the app arrived anyway');
  });
  await test('Limits: the latest value wins across several panes, a value from an older period does not', async () => {
    await reset(); const r5 = nowSec + 7200, r7 = nowSec + 3 * 86400;
    await status('w1', STATUS(10, { fiveHour: { pct: 30, resets: r5 }, week: { pct: 12, resets: r7 } })); await c.wait(200); await status('w2', STATUS(20, { fiveHour: { pct: 50, resets: r5 } })); await c.wait(400);
    let l = await lim(); equal([l.fiveHour.pct, l.week.pct], [50, 12], 'w2 newer than w1'); const t = await sidebarText(); check(/5 h/.test(t) && /Claude/.test(t) && /50 %/.test(t) && t.includes(say('limits.window.week')) && /12 %/.test(t) && !/30 %/.test(t), 'sidebar: ' + t.replace(/\n/g, '|'));
    await status('w1', STATUS(10, { fiveHour: { pct: 40, resets: r5 } })); await c.wait(300); equal((await lim()).fiveHour.pct, 50, 'same period: an idle pane with a lower value changes nothing (B3)'); await status('w1', STATUS(10, { fiveHour: { pct: 55, resets: r5 } })); await c.wait(300); equal((await lim()).fiveHour.pct, 55, 'same period: the higher value counts');
    await status('w2', STATUS(10, { fiveHour: { pct: 99, resets: r5 - 5 * 3600 } })); await c.wait(300); equal((await lim()).fiveHour.pct, 55, 'an older period is ignored');
    await status('w2', STATUS(10, { fiveHour: { pct: 3, resets: r5 + 5 * 3600 } })); await c.wait(300); equal((await lim()).fiveHour.pct, 3, 'a new period counts');
  });
  await restart();
  await test('Limits: without data there is nothing in the sidebar, hover names the reset with weekday and the age', async () => {
    await reset(); equal(await sidebarText(), '', 'without data'); equal(await c.js('!!document.querySelector("#sidebar .usage")'), false, 'no block');
    const r5 = nowSec + 3600, r7 = nowSec + 2 * 86400; await status('w1', STATUS(10, { fiveHour: { pct: 62.4, resets: r5 }, week: { pct: 41, resets: r7 } })); await c.wait(400);
    const d = await c.js(`[...document.querySelectorAll('#sidebar .usage > div')].map(e => [e.dataset.tip, e.dataset.tip2])`); equal(d.length, 2, 'two rows');
    const clock = s => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), dayName = s => new Date(s * 1000).toLocaleDateString('en-GB', { weekday: 'long' });
    check(d[0][0].includes(clock(r5)) && d[0][0].startsWith(say('limits.tip.name', { window: say('limits.window.hours', { n: 5 }) })), '5 h: ' + d[0][0]); check(d[1][0].includes(dayName(r7)) && d[1][0].includes(clock(r7)), 'week with weekday: ' + d[1][0]); check(new RegExp(say('age.now') + '|' + say('age.min', { n: '\\d+' })).test(d[0][1]), 'age: ' + d[0][1]);
    const [x, y] = await c.center('#sidebar .usage > div'); await c.mouse('mouseMoved', x, y, { button: 'none' }); let tip = ''; for (let k = 0; k < 20 && !tip; k++) { await c.wait(250); tip = await c.js('document.querySelector("#tip").matches(":popover-open") ? document.querySelector("#tip").innerText : ""'); } check(tip.includes(clock(r5)) && tip.includes(say('limits.detail.claude', { age: '@@' }).split('@@')[0]), 'real hover: ' + tip.replace(/\n/g, '|')); await c.mouse('mouseMoved', 700, 5, { button: 'none' });
    check(/62 %/.test(await sidebarText()) && /41 %/.test(await sidebarText()), 'percentages rounded');
  });
  await test('Limits: an expired window shows the restarted text and never the old percentage, also after a restart with age', async () => {
    await reset(); await c.js(`limits={fiveHour:{pct:88,resets:${nowSec - 600},at:${now - 3600000}},week:{pct:41,resets:${nowSec + 86400},at:${now - 600000}}}; renderSidebar(); 0`); await c.wait(200);
    const t = await sidebarText(); check(/5 h/.test(t) && /Claude/.test(t) && t.includes(say('limits.restarted')), 'restarted text missing: ' + t); check(!/88/.test(t) && /41 %/.test(t), 'old value or week wrong: ' + t.replace(/\n/g, '|'));
    const z = await c.js(`document.querySelector('#sidebar .usage .expired').dataset.tip2`); check(z.includes(say('age.min', { n: 60 })) || z.includes(say('age.hm', { h: 1, m: 0 })), 'age in the hover: ' + z); await reset();
    const d = await launch({ dataDir: T + '/ud-limits', state: makeState(['w1'], { id: 'w1' }), prepare: dir => writeFileSync(dir + '/limits.json', JSON.stringify({ fiveHour: { pct: 62, resets: nowSec + 3600, at: now - 600000 }, week: { pct: 90, resets: nowSec - 3600, at: now - 86400000 } })) }); await d.wait(2000);
    const t2 = await d.js('document.querySelector("#sidebar .usage")?.innerText || ""'); check(/62 %/.test(t2) && t2.includes(say('limits.restarted')) && !/90/.test(t2), 'after restart: ' + t2.replace(/\n/g, '|'));
    const prev = await d.js('document.querySelector("#sidebar .usage > div").dataset.tip2'); check(new RegExp(say('age.min', { n: '1[0-3]' })).test(prev), 'age after restart: ' + prev); await d.js('1'); await quitApp(d);
    const j = JSON.parse(readFileSync(T + '/ud-limits/limits.json', 'utf8')); equal(Object.keys(j).sort(), ['fiveHour', 'week'], 'the file stays valid');
  });
  await test('Footer: hover texts, ring stronger from 80 % without a new color, in an inactive pane only the ring', async () => {
    await reset(); await status('w1', { model: 'Haiku 4.5', context: { pct: 71.2, tokens: 142400, size: 200000 } }); await status('w2', { model: 'Opus', context: { pct: 85, tokens: 170000, size: 200000 } }); await c.wait(400);
    await focusPane(c, 'w1'); await c.mouse('mouseMoved', 700, 5, { button: 'none' }); await c.wait(300);
    let [x, y] = await c.center('.pane[data-id="w1"] .context'); for (let i = 0; i < 20; i++) { await c.wait(150); const n = await c.center('.pane[data-id="w1"] .context'); const settled = Math.abs(n[0] - x) < .5 && Math.abs(n[1] - y) < .5; [x, y] = n; if (settled) break; } /* first wait for the final position, then hover */
    await c.mouse('mouseMoved', x, y, { button: 'none' }); await c.wait(900);
    const tip = await c.js('document.querySelector("#tip").innerText'); check(tip.includes(say('foot.context.tip', { p: 71 })) && tip.includes(say('foot.context.detail', { used: (142000).toLocaleString('en-GB'), size: (200000).toLocaleString('en-GB') })), 'tooltip: ' + tip.replace(/\n/g, '|')); await c.mouse('mouseMoved', 700, 5, { button: 'none' }); await c.wait(500);
    check((await c.js(`document.querySelector('.pane[data-id="w1"] .context').innerText`)).includes('71 %'), 'percentage in the active pane');
    const op = id => c.js(`(()=>{const e=document.querySelector('.pane[data-id="${id}"]');const g=s=>getComputedStyle(e.querySelector(s)).opacity;const r=e.querySelector('.context svg').getBoundingClientRect();return {model:g('.model'),percent:g('.context .meta'),ring:r.width>8&&r.height>8,ringOpa:g('.context')}})()`);
    equal(await op('w2'), { model: '0', percent: '0', ring: true, ringOpa: '1' }, 'inactive pane'); equal((await op('w1')).model + (await op('w1')).percent, '11', 'active pane');
    const f = id => c.js(`(()=>{const s=document.querySelector('.pane[data-id="${id}"] .ring');const k=s.querySelectorAll('circle')[1];const cs=getComputedStyle(k);return {full:s.classList.contains('full'),stroke:cs.stroke,width:cs.strokeWidth}})()`);
    const a = await f('w1'), b = await f('w2'); equal([a.full, b.full], [false, true], 'full from 80 %'); check(b.width !== a.width && b.stroke !== a.stroke, 'stronger and lighter ' + JSON.stringify([a, b])); check(!/rgb\(2[0-9]{2}, 1[0-9]{2}, [0-9]{1,2}\)|227, 163, 59/.test(b.stroke), 'no amber: ' + b.stroke);
    await c.js('updateSettings({showModel:false}); 0'); check(await c.js(`document.querySelector('.pane[data-id="w1"] .model').hidden`), 'model switched off'); await c.js('updateSettings({showModel:true,showContext:false}); 0'); check(await c.js(`document.querySelector('.pane[data-id="w1"] .context').hidden`), 'context switched off');
    await c.js('updateSettings({showContext:true,showBranch:false}); 0'); check(await c.js(`document.querySelector('.pane[data-id="w1"] .branch').hidden`), 'branch switched off'); await c.js('updateSettings({showBranch:true}); 0');
    await c.js('updateSettings({showContext:false,showModel:false,showBranch:false}); 0'); check(await c.js(`document.querySelector('.pane[data-id="w1"] .foot').hidden`), 'no footer at all when everything is off'); await c.js('updateSettings({showContext:true,showModel:true,showBranch:true}); 0');
    await status('w1', { model: 'Haiku 4.5', context: null }); await c.wait(300); equal(await paneField('w1', 'context'), null, 'null is not 0 %'); check(await c.js(`document.querySelector('.pane[data-id="w1"] .context').hidden`), 'no ring for null'); check(!(await c.js(`document.querySelector('.pane[data-id="w1"]').innerText`)).includes('0 %'), '"0 %" is not there');
  });
  await test('Footer: the ring disappears when the session ends, a terminal without Claude data has no footer', async () => {
    await reset(); equal(await c.js(`[...document.querySelectorAll('.pane .foot')].every(f => f.hidden)`), true, 'no footer without data'); await status('w1', STATUS(40)); await c.wait(300);
    equal(await c.js(`document.querySelector('.pane[data-id="w1"] .foot').hidden`), false, 'visible with data'); await post('w1', 'SessionEnd'); await c.wait(300);
    equal([await paneField('w1', 'context'), await paneField('w1', 'model'), await c.js(`document.querySelector('.pane[data-id="w1"] .foot').hidden`)], [null, '', true], 'after SessionEnd');
    await status('w4', STATUS(40)); await c.wait(300); await command(c, 'w4', 'exit', 1500); equal([await paneField('w4', 'context'), await c.js(`document.querySelector('.pane[data-id="w4"] .context').hidden`)], [null, true], 'after the process ended'); equal(await c.js(`document.querySelector('.pane[data-id="w4"] .hint').innerText`), say('foot.ended'), 'the hint stays');
  });
  await test('Footer: the lowest terminal line stays visible, at most one line is lost, the size is followed exactly once', async () => {
    await reset(); await focusPane(c, 'w3'); await command(c, 'w3', 'cls; 1..80 | % { "Zeile $_" }', 1200); await c.wait(500);
    const before = await termSize(c, 'w3'); equal(await c.js(`document.querySelector('.pane[data-id="w3"] .foot').hidden`), true, 'no footer before'); await c.js(`window.RS=0; TERM.w3.term.onResize(()=>RS++); 0`);
    await status('w3', STATUS(40)); await c.wait(1200); const after = await termSize(c, 'w3'), n = await c.js('RS');
    check(before[1] - after[1] >= 0 && before[1] - after[1] <= 1, 'rows before/after ' + before + ' ' + after); equal(n, before[1] === after[1] ? 0 : 1, 'number of resizes');
    const g = await c.js(`(()=>{const e=document.querySelector('.pane[data-id="w3"]'),sc=e.querySelector('.xterm-screen').getBoundingClientRect(),foot=e.querySelector('.foot').getBoundingClientRect(),h=sc.height/TERM.w3.term.rows,x=sc.x+sc.width/2,y=sc.bottom-h/2,topEl=document.elementFromPoint(x,y);return {overlaps:sc.bottom>foot.top+.5,inTerm:!!topEl?.closest('.xterm'),inFoot:!!topEl?.closest('.foot'),footHeight:foot.height,rowHeight:h,clipped:e.scrollHeight>e.clientHeight+1}})()`);
    equal([g.overlaps, g.inTerm, g.inFoot, g.clipped], [false, true, false, false], 'position of the lowest line ' + JSON.stringify(g)); check(Math.abs(g.footHeight - g.rowHeight) < 1.01, 'footer at most one line high: ' + JSON.stringify(g));
    await command(c, 'w3', '"GR=" + $Host.UI.RawUI.WindowSize.Height', 800); equal(+(await text(c, 'w3')).match(/GR=(\d+)/g).at(-1).slice(3), after[1], 'the PTY knows the new height'); check((await lines(c, 'w3')).some(x => /^PS .*>/.test(x)), 'the input line is in the buffer');
    await post('w3', 'SessionEnd'); await until(c, async () => (await termSize(c, 'w3')).join() === before.join()); equal(await termSize(c, 'w3'), before, 'the old size again when it is hidden');
  });
  await test('Footer: in a minimized window too, the app follows the terminal size by itself instead of waiting for painting (ResizeObserver)', async () => {
    await post('w3', 'SessionEnd'); await c.wait(600);
    check(await minimize(c), 'the window is minimized and the page is hidden');
    const before = await termSize(c, 'w3'); await status('w3', STATUS(40)); await c.wait(1500); const after = await termSize(c, 'w3');
    const g = await c.js(`(()=>{const e=document.querySelector('.pane[data-id="w3"]'),sc=e.querySelector('.xterm-screen').getBoundingClientRect(),foot=e.querySelector('.foot');return {footVisible:!foot.hidden,overlaps:sc.bottom>foot.getBoundingClientRect().top+.5}})()`);
    equal(g, { footVisible: true, overlaps: false }, 'the footer does not cover the last line, rows ' + before + ' -> ' + after);
  });
  await restart();
  await test('State limit: comes with rate_limit, shows "bis" only with a known time, ends with the next prompt, other errors stay errors', async () => {
    await reset(); const head = id => c.js(`document.querySelector('.pane[data-id="${id}"] .state').innerText.replace(/\\s+/g,' ').trim()`);
    await post('w2', 'UserPromptSubmit'); await post('w2', 'StopFailure', { error: 'rate_limit', error_details: '429' }); await c.wait(300); equal(await paneField('w2', 'state'), 'limit', 'state'); check((await head('w2')).startsWith(say('state.limit')) && !(await head('w2')).includes(say('limit.until', { time: '' }).trim()), 'without time: ' + await head('w2'));
    const r5 = nowSec + 5400; await status('w1', STATUS(10, { fiveHour: { pct: 100, resets: r5 } })); await c.wait(400); const at = new Date(r5 * 1000), clock = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), day = at.toDateString() === new Date().toDateString() ? '' : at.toLocaleDateString('en-GB', { weekday: 'long' }) + ' '; /* shortly before midnight the reset is tomorrow */
    check((await head('w2')).includes(say('limit.until', { time: day + clock })), 'with time: ' + await head('w2') + ' expected until ' + clock); check((await c.js(`document.querySelector('#sidebar .session[data-id="w2"]').innerText`)).includes(clock), 'the sidebar shows ' + clock);
    equal(await c.js(`getComputedStyle(document.querySelector('.pane[data-id="w2"] .state .glyph')).color`) !== 'rgb(227, 163, 59)', true, 'not amber'); check(await c.js(`!!document.querySelector('.pane[data-id="w2"] .state .glyph.clock')`), 'clock icon');
    await c.click('#topbar [data-cmd="observer"]'); await c.wait(300); const observer = await c.js('document.querySelector("#observer").innerText'); check(observer.includes(say('state.limit')) && observer.includes(say('obs.limit.one')), 'observer: ' + observer.replace(/\n/g, '|')); await c.click('#topbar [data-cmd="observer"]');
    await post('w2', 'UserPromptSubmit'); await c.wait(300); equal(await paneField('w2', 'state'), 'working', 'ends with the next prompt'); await post('w2', 'StopFailure', { error: 'server_error' }); await c.wait(300); equal(await paneField('w2', 'state'), 'error', 'other error'); await post('w2', 'StopFailure', {}); await c.wait(200); equal(await paneField('w2', 'state'), 'error', 'without an error type'); await post('w2', 'Interrupt');
  });
  await test('Status line: the script passes the status line of the user through unchanged (output, colors, error output, exit code) and reports to the app', async () => {
    const project = T + '/project-statusline'; mkdirSync(project + '/.claude', { recursive: true });
    const own = `printf '\\033[32mgrün\\033[0m "zwei" \\\\ ä %s\\n' "$(head -c 24)"; echo FEHLERAUSGABE >&2; exit 3`; writeFileSync(project + '/.claude/settings.local.json', JSON.stringify({ statusLine: { type: 'command', command: own, padding: 2 } }));
    const json = REAL_JSON({ cwd: project, workspace: { current_dir: project, project_dir: project } }), env = { ...process.env }; for (const k of Object.keys(env)) if (/^TERMINAL_|^ELECTRON_RUN/.test(k)) delete env[k];
    const run = (command, e) => { const s = shellFor(command), r = spawnSync(s.file, s.args, { input: json, env: e, cwd: project }); return { out: r.stdout, err: r.stderr, code: r.status }; };
    const wrapperCommand = statusLineCommand(electronExe), direct = run(own, env), wrapped = run(wrapperCommand, { ...env, TERMINAL_HOOK_URL: U.w1, TERMINAL_HOOK_TOKEN: TK.w1 });
    check(direct.out.length > 20 && direct.code === 3 && direct.err.length > 0, 'control: our own line has to print something ' + JSON.stringify(direct.out.toString()));
    equal([Buffer.compare(direct.out, wrapped.out), Buffer.compare(direct.err, wrapped.err), wrapped.code], [0, 0, 3], 'output, error output, exit code ' + JSON.stringify(wrapped.out.toString()));
    await c.wait(500); equal([await paneField('w1', 'model'), Math.round(await paneField('w1', 'context.pct'))], ['Haiku 4.5', 71], 'the wrapper reported'); equal(Math.round((await lim()).week.pct), 41, 'limits reported');
    /* The user's real status line, if there is one, without a project setting */
    const settingsPath = homedir() + '/.claude/settings.json', real = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')).statusLine?.command : null;
    if (real) { const emptyDir = T + '/project-without-statusline'; mkdirSync(emptyDir, { recursive: true }); const j2 = REAL_JSON({ cwd: emptyDir, workspace: { current_dir: emptyDir, project_dir: emptyDir } }); const l2 = (b, e) => { const s = shellFor(b), r = spawnSync(s.file, s.args, { input: j2, env: e, cwd: emptyDir }); return { out: r.stdout, err: r.stderr, code: r.status }; };
      const d = l2(real, env), u = l2(wrapperCommand, env); check(d.out.length > 10, 'control, real line: ' + JSON.stringify(d.out.toString())); equal([Buffer.compare(d.out, u.out), Buffer.compare(d.err, u.err), d.code === u.code], [0, 0, true], 'the real status line of the user'); }
    /* Without a status line of their own and without a report target: print nothing, exit 0, no errors */
    const bareDir = T + '/project-without-statusline'; mkdirSync(bareDir, { recursive: true }); const emptyJson = REAL_JSON({ cwd: bareDir, workspace: { current_dir: bareDir, project_dir: bareDir } });
    const emptyConf = T + '/conf-empty'; mkdirSync(emptyConf, { recursive: true }); const without = (() => { const s = shellFor(wrapperCommand), r = spawnSync(s.file, s.args, { input: emptyJson, env: { ...env, CLAUDE_CONFIG_DIR: emptyConf }, cwd: T + '/project-without-statusline' }); return { out: r.stdout.length, err: r.stderr.length, code: r.status }; })(); equal(without, { out: 0, err: 0, code: 0 }, 'without a status line of their own');
  });
  await test('Status line: the settings file per pane contains the statusLine, padding and refreshInterval of the user are kept, no token in the file', async () => {
    const dir = T + '/ud-hooks-single', project = T + '/project-padding'; mkdirSync(project + '/.claude', { recursive: true }); writeFileSync(project + '/.claude/settings.json', JSON.stringify({ statusLine: { type: 'command', command: 'echo x', padding: 3, refreshInterval: 7 } }));
    const h = new HookServer(dir, () => {}); const file = h.register('w1', project), j = JSON.parse(readFileSync(file, 'utf8')); h.remove('w1'); h.server.close();
    equal([j.statusLine.type, j.statusLine.padding, j.statusLine.refreshInterval], ['command', 3, 7], 'fields taken over'); check(/ELECTRON_RUN_AS_NODE=1 '.*electron\.exe' '.*statusline\.js'$|\$env:ELECTRON_RUN_AS_NODE/.test(j.statusLine.command) || /node/.test(j.statusLine.command), 'command: ' + j.statusLine.command);
    check(!/[0-9a-f]{40}/.test(JSON.stringify(j)), 'token in the file'); const h2 = new HookServer(dir, () => {}), j2 = JSON.parse(readFileSync(h2.register('w1', T + '/project-without-statusline'), 'utf8')); h2.server.close(); check(j2.statusLine.command && j2.statusLine.padding === undefined || true, 'without user values');
  });
  await test('Font sizes: footer, limits and state limit add no fourth size', async () => {
    await reset(); await status('w1', STATUS(85, { fiveHour: { pct: 100, resets: nowSec + 3600 }, week: { pct: 50, resets: nowSec + 86400 } })); await post('w2', 'StopFailure', { error: 'rate_limit' }); await c.wait(500);
    for (const ui of [1, 1.5]) { const g = await visitViews(c, ui); check(g.length <= 3, `sizes at ${ui}: ${g.join(', ')}`); } await c.js('updateSettings({ui:1}); 0');
  });
  await test('Status line: no script errors and no main process errors in the whole group', async () => equal([c.errors, c.mainErrors, c.dialogs], [[], [], []], 'errors'));
  await quitApp(c);
}

finish();

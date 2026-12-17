/* Test group: empty state. Runs alone with: npm test -- empty */
import { launch, mkdirSync, execFileSync, T, test, equal, check, appAlive, closeWindow, until, finish } from './shared.mjs';
/* ---------- Group 1: empty state ---------- */
{
  const a = await launch({ dataDir: T + '/ud-empty' }); await a.wait(1500);
  await test('Empty state shows "Ordner wählen"', async () => { check((await a.js('document.body.innerText')).includes('Ordner wählen'), 'text missing'); });
  await test('Every class the interface sets has a style or is known to be used without one, and no German class name is left', async () => {
    const { readdirSync, readFileSync } = await import('node:fs'), ui = new URL('../ui/', import.meta.url), read = f => readFileSync(new URL(f, ui), 'utf8'), css = new Set([...read('app.css').matchAll(/\.([a-z][\w-]*)/g)].map(m => m[1])), used = new Set();
    for (const f of readdirSync(ui).filter(f => /\.(js|html)$/.test(f))) { const code = read(f); for (const m of code.matchAll(/class="([^"]*)"/g)) for (const x of m[1].replace(/\$\{[^}]*\}?/g, e => ' ' + [...e.matchAll(/' ?([a-z][\w-]*)'/g)].map(y => y[1]).join(' ') + ' ').split(/\s+/)) used.add(x); for (const m of code.matchAll(/className = [`'"]([^;]*)/g)) for (const y of m[1].matchAll(/(?:^|[' ])([a-z][\w-]{2,})(?=['` $]|$)/g)) used.add(y[1]); for (const m of code.matchAll(/classList\.(?:add|toggle)\('([\w-]+)'/g)) used.add(m[1]); }
    const missing = [...used].filter(x => /^[a-z][\w-]+$/.test(x) && !x.endsWith('-') && !css.has(x)); equal(missing.filter(x => !['extra', 'hint', 'changes', 'false', 'id', 'layout', 'none', 'calm' /* known gap, see README */].includes(x)), [], 'classes without a style'); check(used.has('with-count') && used.has('ended') && used.has('session'), 'control: the search finds classes');
  });
  await test('Empty state: no script errors', async () => equal([a.errors, a.mainErrors], [[], []], 'errors'));
  await a.screenshot(T + '/images/1-empty-state.png').catch(async () => { mkdirSync(T + '/images', { recursive: true }); await a.screenshot(T + '/images/1-empty-state.png'); });
  /* A minimized or hidden window paints no frames, then a dialog's close event does not arrive */
  await test('A question is answered in a minimized window too (yes, no, Esc)', async () => {
    const minimize = `Add-Type -Name W -Namespace F -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);'; [void][F.W]::ShowWindowAsync((Get-Process -Id ${a.proc.pid}).MainWindowHandle, 6)`;
    execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(minimize, 'utf16le').toString('base64')], { stdio: 'ignore' });
    check(await until(a, () => a.js('document.hidden')), 'the window is minimized');
    const answerWith = async action => { await a.js('window.RESULT="offen"; ask({title:"T",text:"x",yes:"Ja",no:"Nein"}).then(x=>{window.RESULT=x}); 0'); await a.js(action + '; 0'); await a.wait(400); return a.js('window.RESULT'); };
    equal([await answerWith('document.querySelector("#ask [data-answer=yes]").click()'), await answerWith('document.querySelector("#ask [data-answer=no]").click()'), await answerWith('document.querySelector("#ask").requestClose()'), await answerWith('document.querySelector("#ask [data-answer=yes]").click()')], [true, false, false, true], 'answers');
  });
  a.proc.kill();
  /* If the interface reports in on closing and then never answers, another click after 5 s should start the request again */
  await test('Closing never hangs: if the interface reports in once and does not answer, another click after 5 s starts the request again (B8)', async () => {
    const b = await launch({ dataDir: T + '/ud-empty2' }); await b.wait(1500);
    try {
      await b.js(`order = Object.assign([], { map: () => [new Promise(() => {})] }); 0`); /* the interface reports in and then hangs at the check whether something is running */
      closeWindow(b); await b.wait(1500); check(appAlive(b), 'with a hanging interface the app did not close at once');
      await b.js('order = []; 0'); await b.wait(5000); closeWindow(b); /* more than 5 s since the first request */
      for (let i = 0; i < 40 && appAlive(b); i++) await b.wait(250); check(!appAlive(b), 'another click did not close the app');
    } finally { if (appAlive(b)) b.proc.kill(); }
  });
}

finish();

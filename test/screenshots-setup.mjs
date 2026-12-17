/* Pictures of the setup of the first start: the four steps in English, steps 2 and 3 in German, and the narrowest window width (640 px).
   Stand-ins only (never the real programs): Claude is "not installed", Codex is installed but not signed in, so both buttons and the Codex hint show. Usage: node test/screenshots-setup.mjs [folder] */
import { launch, mkdirSync, writeFileSync, T, useLanguage } from './shared.mjs';
import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const OUT = process.argv[2] || T + '/setup-shots', ROOT = T + '/setup-shots-data', FAKE = ROOT + '/fake'; mkdirSync(OUT, { recursive: true }); mkdirSync(FAKE, { recursive: true });
writeFileSync(FAKE + '/mode.json', JSON.stringify({ codex: { state: 'no' } }));
const LOGIN = fileURLToPath(new URL('./fake-login.cjs', import.meta.url));
const a = await launch({ dataDir: ROOT + '/ud', env: { TERMINAL_TEST_SETUP_DONE: '0', TERMINAL_TEST_CLAUDE: 'none', TERMINAL_TEST_CODEX: LOGIN, FAKE_LOGIN_DIR: FAKE } }); await a.wait(2000);
const shot = async n => { await a.wait(500); await a.screenshot(join(OUT, n + '.png')); console.log(n); };
const step = async n => { await a.js(`setupGo(${n}); 0`); await a.wait(1500); };
for (const [width, height, tag, list] of [[1000, 700, 'wide', [['en', [0, 1, 2, 3]], ['de', [1, 2]]]], [640, 640, 'narrow', [['en', [1, 2]], ['de', [1, 2, 3]]]]]) {
  await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await a.wait(400);
  for (const [lang, steps] of list) { await useLanguage(a, lang); for (const n of steps) { await step(n); await shot(`${tag}-${lang}-${n + 1}`); } }
}
console.log('errors', a.errors, a.mainErrors); a.proc.kill(); process.exit(0);

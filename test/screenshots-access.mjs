/* Pictures for the accessibility package: main view, settings, setup step 2, diagnosis, the main view and the settings in Windows high contrast (forced-colors),
   and the main view and the settings at 150 % in the narrowest window (640 px). Invented data only, stand-ins for the programs. Usage: node test/screenshots-access.mjs [folder] */
import { launch, mkdirSync, writeFileSync, T, makeState, ready, fillScreen } from './shared.mjs';
import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const OUT = process.argv[2] || T + '/access-shots', ROOT = T + '/access-shots-data', FAKE = ROOT + '/fake'; mkdirSync(OUT, { recursive: true }); mkdirSync(FAKE, { recursive: true }); mkdirSync(ROOT + '/other', { recursive: true });
writeFileSync(FAKE + '/mode.json', JSON.stringify({ codex: { state: 'no' } }));
const ids = ['w1', 'w2', 'w3'], STATE = makeState(ids, { dir: 'x', r: .5, a: { id: 'w1' }, b: { dir: 'y', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } });
const a = await launch({ dataDir: ROOT + '/ud', state: STATE, env: { TERMINAL_TEST_CLAUDE: 'none', TERMINAL_TEST_CODEX: fileURLToPath(new URL('./fake-login.cjs', import.meta.url)), FAKE_LOGIN_DIR: FAKE } }); await a.wait(2500); for (const id of ids) await ready(a, id);
const snap = async n => { await a.wait(500); await a.screenshot(join(OUT, n + '.png')); console.log(n); };
const close = () => a.js(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.querySelectorAll('[popover]:popover-open').forEach(p => p.hidePopover()); 0`);
const fill = async () => { await a.js(fillScreen(ROOT + '/other')); await a.js(`panes.w2.offer = { at: Date.now() - 3e5 }; observerOpen = false; renderAll(); 0`); await a.mouse('mouseMoved', ...(await a.center('.pane[data-id="w1"] .head h2')), { button: 'none' }); };
const forced = on => a.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: on ? 'active' : 'none' }] });
await a.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await a.wait(400); await fill();
await snap('1-main'); await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); await snap('2-settings'); await close();
await a.js(`openSetup().then(() => setupGo(1)); 0`); await a.wait(1800); await snap('3-setup-step-2'); await close();
await a.js(`observerOpen = true; observerView = 'diagnosis'; renderAll(); 0`); await snap('4-diagnosis'); await a.js(`observerOpen = false; renderAll(); 0`);
await forced(true); await a.wait(400); await fill(); await snap('5-forced-main'); await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); await snap('6-forced-settings'); await close(); await forced(false);
await a.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 760, deviceScaleFactor: 1, mobile: false }); await a.js(`updateSettings({ ui: 1.5 }); 0`); await a.wait(600); await fill();
await snap('7-150-narrow-main'); await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); await snap('8-150-narrow-settings');
console.log('errors', a.errors, a.mainErrors); a.proc.kill(); process.exit(0);

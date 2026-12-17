/* Pictures of the interface in both languages: main view, new window, settings and observer, each in English and German, and the same at the narrowest
   window width (640 px, German is often longer). Invented data only. Usage: node test/screenshots-language.mjs [folder] */
import { launch, mkdirSync, T, TWO, makeState, ready, useLanguage, fillScreen } from './shared.mjs';
import { join } from 'node:path';
const OUT = process.argv[2] || T + '/language-shots', ROOT = T + '/language-shots-data'; mkdirSync(OUT, { recursive: true }); mkdirSync(ROOT + '/other', { recursive: true });
const ids = ['w1', 'w2', 'w3'], STATE = makeState(ids, { dir: 'x', r: .5, a: { id: 'w1' }, b: { dir: 'y', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } });
const a = await launch({ dataDir: ROOT + '/ud', state: STATE }); await a.wait(2500); for (const id of ids) await ready(a, id);
const shot = async (n) => { await a.wait(450); await a.screenshot(join(OUT, n + '.png')); console.log(n); };
const close = () => a.js(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.querySelectorAll('[popover]:popover-open').forEach(p => p.hidePopover()); 0`);
for (const [width, height, tag] of [[1500, 900, 'wide'], [640, 760, 'narrow']]) {
  await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await a.wait(500);
  for (const lang of ['en', 'de']) {
    await useLanguage(a, lang); await close(); await a.js(fillScreen(ROOT + '/other')); await a.js(`observerOpen = false; renderAll(); 0`);
    await shot(`${tag}-${lang}-1-main`);
    await a.js(`openNewDialog('w1', 'x'); 0`); await shot(`${tag}-${lang}-2-new`); await close();
    await a.js(`document.querySelector('#settingsMenu').showPopover(); 0`); await shot(`${tag}-${lang}-3-settings`); await close();
    await a.js(`observerOpen = true; observerView = 'tips'; renderAll(); 0`); await shot(`${tag}-${lang}-4-observer`);
    await a.js(`observerView = 'diagnosis'; renderAll(); 0`); await shot(`${tag}-${lang}-5-diagnosis`);
  }
}
console.log('errors', a.errors, a.mainErrors); a.proc.kill(); process.exit(0);

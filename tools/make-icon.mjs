/* Makes assets/purr.ico from the drawing of Sumi: the app itself draws every size, so nothing is scaled blurrily. Run again after changing the cat: node tools/make-icon.mjs */
import { tmpdir } from 'node:os'; import { writeFileSync, mkdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
import { launch } from '../test/driver.mjs';
const out = fileURLToPath(new URL('../assets/', import.meta.url)), SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]; mkdirSync(out, { recursive: true });
const a = await launch({ dataDir: tmpdir().replace(/\\/g, '/') + '/purr-test/ud-icon', state: null, env: {} }); await a.wait(2000);
const png = []; for (const s of SIZES) png.push(Buffer.from((await a.js(`appIconCanvas(${s}, 'sumi').toDataURL('image/png')`)).split(',')[1], 'base64')); const big = Buffer.from((await a.js(`appIconCanvas(1024, 'sumi').toDataURL('image/png')`)).split(',')[1], 'base64'); /* macOS wants 1024 */ a.proc.kill();
const head = Buffer.alloc(6 + 16 * SIZES.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(SIZES.length, 4); let at = head.length;
SIZES.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(png[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += png[i].length; });
writeFileSync(out + 'purr.ico', Buffer.concat([head, ...png])); writeFileSync(out + 'purr.png', big); console.log('assets/purr.ico', SIZES.join(' ')); process.exit(0);

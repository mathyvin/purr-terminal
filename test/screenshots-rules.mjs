/* Screenshots for the shared rules: the hint in the observer, the sheet with the defaults, the sheet after a choice.
   Only invented project files and an invented global folder. Start: node test/screenshots-rules.mjs [folder for the images] */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/terminal-app-test', B = process.argv[2] || T + '/images', R = T + '/rules-shots'; mkdirSync(B, { recursive: true }); rmSync(R, { recursive: true, force: true });
const put = (f, c) => { mkdirSync(f.replace(/[\\/][^\\/]*$/, ''), { recursive: true }); writeFileSync(f, c); };
const HOME = R + '/home', P = R + '/proj/japan-lernen'; put(HOME + '/.claude/CLAUDE.md', '## Allgemein\nAntworte kurz.\n'); put(HOME + '/.codex/AGENTS.md', '## Allgemein\nAntworte kurz.\n');
put(P + '/CLAUDE.md', '# Japan lernen\n\nEin Projekt zum Üben von Vokabeln.\n\n## Stil\nKurze Sätze, keine Emojis.\n\n## Nur Claude Dinge\nNutze den Plan-Modus bei größeren Änderungen.\n\n## Tests\nImmer npm test starten.\n');
put(P + '/AGENTS.md', '# Japan lernen\n\nEin Projekt zum Üben von Vokabeln.\n\n## Stil\nKurze Sätze, keine Emojis.\n\n## Build\nnpm run build ausführen.\n\n## Tests\nImmer pytest starten.\n');
const state = { v: 1, tree: { id: 'w1' }, order: ['w1'], active: 'w1', counter: 1, settings: {}, recent: [], profiles: [], panes: { w1: { folder: P, kind: 'terminal' } } };
const a = await launch({ dataDir: T + '/ud-rules-shots', state, env: { TERMINAL_TEST_SKILLS_HOME: HOME } }); await a.wait(3000);
await a.click('#topbar [data-cmd="observer"]'); await a.wait(800); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.screenshot(B + '/rules-1-hint.png');
await a.click('#observer [data-rules="open"]'); await a.wait(1200); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.screenshot(B + '/rules-2-sheet.png');
const id = await a.js('[...document.querySelectorAll("#rulesSheet [data-item]")].find(e=>e.innerText.includes("Nur Claude Dinge")).dataset.item');
await a.click(`#rulesSheet [data-rules=choice][data-id="${id}"][data-value=codex]`); await a.wait(800); await a.js('document.querySelector("#rulesSheet [data-r=body]").scrollTop = 99999'); await a.wait(300); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.screenshot(B + '/rules-3-preview.png');
await a.js('document.querySelector("#rulesSheet").close()'); await a.wait(300);
await a.disconnect?.(); try { a.proc.kill(); } catch {} process.exit(0);

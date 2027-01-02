/* Screenshots for the tips: the question when switching on, the observer with one tip of each kind, unfolded, and at its narrowest width.
   The programs are stand-ins and the skills are invented, nothing real is called or read. Start: node test/screenshots-tips.mjs [folder for the images] */
import { tmpdir } from 'node:os';
import { launch } from './driver.mjs'; import { mkdirSync, writeFileSync, rmSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const T = process.env.APP_TEST_DIR || tmpdir().replace(/\\/g, '/') + '/purr-test', B = process.argv[2] || T + '/images', R = T + '/tips-shots'; mkdirSync(B, { recursive: true }); rmSync(R, { recursive: true, force: true });
const FAKE = R + '/fake', HOME = R + '/home', put = (f, c) => { mkdirSync(f.replace(/[\\/][^\\/]*$/, ''), { recursive: true }); writeFileSync(f, c); };
mkdirSync(FAKE, { recursive: true });
put(HOME + '/.claude/skills/formulierungs-helfer/SKILL.md', '---\nname: formulierungs-helfer\ndescription: Formuliert einen Auftrag klarer mit Ziel, Kontext und gewünschtem Ergebnis.\n---\n');
put(HOME + '/.claude/skills/bildausschnitt/SKILL.md', '---\nname: bildausschnitt\ndescription: Schneidet Bilder zu und ändert die Größe.\n---\n'); put(HOME + '/.claude/skills/rechnungs-pruefer/SKILL.md', '---\nname: rechnungs-pruefer\ndescription: Prüft Rechnungen auf Summenfehler.\n---\n');
const names = ['japan-lernen', 'wetter-station', 'rechnungen'], folders = names.map(n => { mkdirSync(`${R}/proj/${n}`, { recursive: true }); return `${R}/proj/${n}`; });
const tree = { dir: 'x', r: .34, a: { id: 'w1' }, b: { dir: 'x', r: .5, a: { id: 'w2' }, b: { id: 'w3' } } };
const state = { v: 1, tree, order: ['w1', 'w2', 'w3'], active: 'w1', counter: 3, settings: {}, recent: [], profiles: [], panes: Object.fromEntries([1, 2, 3].map(i => ['w' + i, { folder: folders[i - 1], kind: 'terminal' }])) };
const fakeJs = fileURLToPath(new URL('./fake-ai.cjs', import.meta.url)), setMode = m => writeFileSync(FAKE + '/mode.json', JSON.stringify(m));
const a = await launch({ dataDir: T + '/ud-tips-shots', state, env: { TERMINAL_TEST_CLAUDE: fakeJs, TERMINAL_TEST_CODEX: 'none', TERMINAL_TEST_SKILLS_HOME: HOME, FAKE_AI_DIR: FAKE } }); await a.wait(3500);
const click = a.click; a.click = async (s, mod) => { if (typeof s === 'string') await a.js(`document.querySelector(${JSON.stringify(s)})?.scrollIntoView({ block: 'nearest' }); 0`); return click(s, mod); }; /* the list of tips can be longer than the panel */
const text = id => a.js(`(()=>{const t=TERM.${id}.term.buffer.active;let s='';for(let i=0;i<t.length;i++){const l=t.getLine(i);s+=(l.isWrapped?'':'\\n')+l.translateToString(!t.getLine(i+1)?.isWrapped)}return s})()`);
const U = {}, TK = {};
for (const id of ['w1', 'w2', 'w3']) { for (let k = 0; k < 60 && !/PS .*>/.test(await text(id)); k++) await a.wait(250); await a.click(`.pane[data-id="${id}"] .term`); await a.type('"U=[" + $env:TERMINAL_HOOK_URL + "] T=[" + $env:TERMINAL_HOOK_TOKEN + "]"'); await a.press('Enter'); await a.wait(900); const m = (await text(id)).match(/U=\[(\S+)\] T=\[(\w+)\]/g).at(-1).match(/U=\[(\S+)\] T=\[(\w+)\]/); U[id] = m[1]; TK[id] = m[2]; }
const post = (id, e, body = {}) => fetch(U[id] + e, { method: 'POST', headers: { 'X-Terminal-Token': TK[id] }, body: JSON.stringify({ session_id: 's' + id, ...body }) });
await a.click('#topbar [data-cmd="observer"]'); await a.wait(300); await a.mouse('mouseMoved', 700, 5, { button: 'none' });
/* 1 the question */
await a.click('#observer [data-tips="toggle"]'); await a.wait(600); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.screenshot(B + '/tips-1-question.png');
await a.click('#tipsDialog [data-provider="claude"]'); await a.wait(600);
/* tips of every kind: rule (w2), better task and skill of the library (w1), new skill (w3) */
for (let i = 0; i < 3; i++) await post('w2', 'UserPromptSubmit', { prompt: ['nein', 'immer noch', 'falsch'][i] });
const SIMILAR = ['Prüfe den deutschen Text auf typische KI-Formulierungen, schreibe ihn natürlicher um, behalte Überschriften und Formatierung bei und liste am Ende alle geänderten Stellen als Aufzählung auf.', 'Prüfe diesen deutschen Text auf KI-typische Formulierungen, schreibe ihn natürlicher um, behalte Überschriften und die Formatierung bei und liste am Ende alle geänderten Stellen auf.', 'Bitte prüfe den deutschen Text auf typische KI-Formulierungen und schreibe ihn natürlicher um. Überschriften und Formatierung bleiben gleich, am Ende eine Liste der geänderten Stellen.'];
for (const t of SIMILAR) await post('w3', 'UserPromptSubmit', { prompt: t });
setMode({ answer: { skill: "frontend-design", skillWhy: "Der Skill gestaltet Webseiten eigenständiger, damit die Startseite nicht nach Vorlage aussieht." } });
const count = n => a.js("bridge.tipsState().then(s => s.tips.length)").then(x => x >= n), reach = async n => { for (let k = 0; k < 60 && !(await count(n)); k++) await a.wait(250); };
await post("w1", "UserPromptSubmit", { prompt: "Mach bitte die Startseite von japan-lernen schöner, sie sieht noch zu sehr nach Vorlage aus." }); await post("w1", "Stop"); await reach(3);
/* the better wording only comes on a click */
setMode({ answer: { verdict: "improve", problem: 2, title: "Sag, woran man sieht, dass es fertig ist", why: "Mit einer Prüfung am Ende muss niemand nachfragen.", better: "Redesign the start page of japan-lernen so that it no longer looks like a template. Keep the text. It is done when [check, for example a screenshot at 390 px and 1280 px].", skill: "", skillWhy: "" } });
await a.js("bridge.tipsAction('analyze', 'w1')"); setMode({ draft: { name: "ki-deutsch-glaetten", description: "Use this when a German text sounds like AI.", body: "Rewrite the text naturally.\nKeep headings and formatting.\nList all changed places at the end." } });
await reach(4);
await a.click('.pane[data-id="w1"] .term'); await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.wait(800); await a.screenshot(B + '/tips-2-bar-collapsed.png');
/* unfolded: the better task, the rule, the draft of the new skill */
await a.js(`document.querySelector('#observer [data-tips="open"]')?.click(); document.querySelector('#observer [data-fk="row:' + tipsList().find(t => t.kind === 'newskill').id + '"]').click(); 0`); await a.wait(200);
const draftButton = '#observer [data-tips="draft"]'; await a.click(draftButton); for (let k = 0; k < 60 && !(await a.js('document.querySelector("#observer .advice-text") && [...document.querySelectorAll("#observer .advice-text")].some(x => x.textContent.startsWith("---"))')); k++) await a.wait(250);
await a.mouse('mouseMoved', 700, 5, { button: 'none' }); await a.wait(500); await a.screenshot(B + '/tips-3-bar-unfolded.png');
await a.js('updateSettings({observerWidth: 260}); 0'); await a.wait(700); await a.screenshot(B + '/tips-4-bar-narrowest.png');
await a.js('document.querySelector("#observer .tips").scrollTop = 1e6; 0'); await a.wait(400); await a.screenshot(B + '/tips-5-narrowest-scrolled.png');
await a.js('updateSettings({observerWidth: 320}); document.querySelector("#observer .tips").scrollTop = 0; 0'); await post('w1', 'UserPromptSubmit', { prompt: 'Danke, jetzt noch die Unterseite.' }); await a.wait(800); await a.screenshot(B + '/tips-6-older-tip.png');
await a.js('(()=>{const o=document.querySelector("#observer"); return o.scrollWidth <= o.clientWidth})()').then(ok => console.log('observer without sideways scroll:', ok));
console.log('screenshots in', B, a.errors, a.mainErrors); a.proc.kill();

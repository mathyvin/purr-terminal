'use strict';
/* Stand-in for the claude and codex programs in test runs (TERMINAL_TEST_CLAUDE / TERMINAL_TEST_CODEX point to this file).
   It writes down what it gets (arguments, input, working folder, environment names) and answers as mode.json in FAKE_AI_DIR says.
   mode.json: { holdFile, answer, workers, byMarker, draft, raw, delayMs, exit, stderr, claudeError, split, failed }. failed: codex reports turn.failed after the answer. split: the output comes in two pieces, cut in the middle of the last umlaut (the answer the app reads comes last). */
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.FAKE_AI_DIR;
const readJson = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return {}; } };
let input = '';
process.stdin.setEncoding('utf8'); process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  const mode = readJson('mode.json'), provider = process.argv.includes('exec') ? 'codex' : 'claude';
  let cwdContent = []; try { cwdContent = fs.readdirSync(process.cwd()); } catch {}
  fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ provider, at: Date.now(), argv: process.argv.slice(2), stdin: input, cwd: process.cwd(), cwdContent, envNames: Object.keys(process.env), pid: process.pid }) + '\n');
  const marker = mode.byMarker && Object.keys(mode.byMarker).find(k => input.includes(k)); /* byMarker: { text that stands in the request: answer }, for runs that mix several kinds of calls */
  const picked = marker ? mode.byMarker[marker] : input.includes('INSTRUCTION1') ? (mode.draft ?? mode.answer) : mode.answer;
  /* The automatic call only asks for a skill (the schema has no verdict): of a full answer only these two fields are given */
  const half = input.includes('Do not judge how the request is worded') && picked?.verdict ? { skill: picked.skill, skillWhy: picked.skillWhy } : picked;
  /* Asked for workers too: those of the mode (`workers`), otherwise none */
  const answer = half && input.includes('"reviewerTask"') ? { ...half, ...(mode.workers ?? { parts: [], reviewer: '', reviewerTask: '' }) } : half;
  const respond = () => {
    if (mode.stderr) process.stderr.write(mode.stderr + '\n');
    const text = mode.raw !== undefined ? mode.raw : JSON.stringify(answer ?? {});
    if (provider === 'claude') {
      if (mode.claudeError) process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: mode.claudeError }));
      else {
        const all = Buffer.from(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, ...(mode.raw === undefined && answer ? { structured_output: answer } : {}) })), cut = mode.split ? all.findLastIndex(b => b > 127) : 0;
        if (cut) { process.stdout.write(all.subarray(0, cut)); return setTimeout(() => process.stdout.write(all.subarray(cut), () => process.exit(0)), 150); }
        process.stdout.write(all);
      }
    } else {
      process.stdout.write(JSON.stringify({ type: 'thread.started', thread_id: 'x' }) + '\n' + JSON.stringify({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text } }) + '\n' + JSON.stringify(mode.failed ? { type: 'turn.failed', error: { message: 'usage limit reached' } } : { type: 'turn.completed', usage: {} }) + '\n');
    }
    process.exit(mode.exit ?? 0);
  };
  if (mode.holdFile) { const t0 = Date.now(), poll = () => fs.existsSync(mode.holdFile) || Date.now() - t0 > 60000 ? respond() : setTimeout(poll, 50); poll(); } /* holdFile: answers only when this file exists (a test decides when) */
  else mode.delayMs ? setTimeout(respond, mode.delayMs) : respond();
});

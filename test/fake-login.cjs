'use strict';
/* Stand-in for claude and codex in the setup tests (TERMINAL_TEST_CLAUDE / TERMINAL_TEST_CODEX point to this file).
   It answers "claude auth status" and "codex login status" as mode.json in FAKE_LOGIN_DIR says, and writes down every call (arguments, working folder, environment names, no values).
   mode.json: { claude: {...}, codex: {...} }, each with: state ('yes' | 'no' | 'junk' | 'hang' | 'noisy'), email (a text that is put into the output), exit (override), delayMs.
   Never talks to anything. The real programs are never started by a test. */
const fs = require('node:fs'), path = require('node:path');
const dir = process.env.FAKE_LOGIN_DIR, argv = process.argv.slice(2), provider = argv[0] === 'auth' ? 'claude' : 'codex';
const mode = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'mode.json'), 'utf8'))[provider] || {}; } catch { return {}; } })();
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ provider, argv, cwd: process.cwd(), envNames: Object.keys(process.env), pid: process.pid, at: Date.now() }) + '\n');
const email = mode.email || 'anna.beispiel@example.org';
const respond = () => {
  const s = mode.state || 'yes'; let code = 0;
  if (s === 'hang') return setInterval(() => {}, 1000);
  if (provider === 'claude') {
    if (s === 'junk') process.stdout.write('<<< not json at all >>> ' + email + '\n');
    else if (s === 'noisy') process.stdout.write(JSON.stringify({ loggedIn: true, email, orgName: 'Beispiel GmbH', subscriptionType: 'max', apiKey: 'sk-ant-api03-GEHEIMGEHEIMGEHEIM' }));
    else { process.stdout.write(JSON.stringify({ loggedIn: s === 'yes', authMethod: 'claude.ai', email, orgName: 'Beispiel GmbH' }) + '\n'); code = s === 'yes' ? 0 : 1; }
  } else {
    if (s === 'junk') { process.stderr.write('??? ' + email + '\n'); code = 0; }
    else if (s === 'noisy') { process.stderr.write(`Logged in using ChatGPT as ${email} key sk-proj-GEHEIMGEHEIMGEHEIM\n`); }
    else if (s === 'yes') process.stderr.write(`Logged in using ChatGPT (${email})\n`); else { process.stderr.write('Not logged in\n'); code = 1; }
  }
  process.exit(mode.exit ?? code);
};
mode.delayMs ? setTimeout(respond, mode.delayMs) : respond();

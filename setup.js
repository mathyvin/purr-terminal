'use strict';
/* The first-start setup, main process part: which programs are there and signed in, the fixed sign-in commands, the guide addresses.
   Nothing here reads a file with login data. A program is only asked ("claude auth status", "codex login status"), the output is read for one fact
   (yes, no, unknown) and dropped: no e-mail, account, plan or key leaves this file, is saved or is logged. Pure parts first, so they can be tested alone. */
const { SAFE_ARG } = require('./resume');

/* The questions to the programs, fixed */
const LOGIN_CHECK = { claude: ['auth', 'status'], codex: ['login', 'status'] };
/* What a click on "Sign in" starts in a terminal window, fixed (the interface only names the program) */
const SIGN_IN = { claude: ['auth', 'login'], codex: ['login'] };
/* The official guides, opened in the browser when a program is missing. The app installs nothing. */
const DOCS = { claude: 'https://code.claude.com/docs/en/quickstart', codex: 'https://developers.openai.com/codex/cli' };
const PROVIDERS = Object.keys(LOGIN_CHECK);
const isProvider = p => typeof p === 'string' && Object.hasOwn(LOGIN_CHECK, p);

/* The arguments of a sign-in window. Anything but the two names is an error, never a guess. */
function signInArgs(provider) {
  if (!isProvider(provider)) throw new Error('not a program');
  const args = [...SIGN_IN[provider]]; for (const a of args) if (!SAFE_ARG.test(a)) throw new Error('unsafe argument');
  return args;
}

const tryJson = t => { try { return JSON.parse(t); } catch { return undefined; } };
/* What a program printed, as 'yes', 'no' or 'unknown'. Strict: junk, a different shape or a surprising exit code is "unknown", never a guess.
   Claude prints a JSON object with a boolean "loggedIn" (exit 0 when signed in). Codex prints one line, "Logged in ..." with exit 0 or "Not logged in" with another code. */
function parseLogin(provider, out, err, code) {
  const text = (String(out) + '\n' + String(err)).trim();
  if (provider === 'claude') {
    const j = tryJson(String(out).trim());
    if (j && typeof j === 'object' && !Array.isArray(j) && typeof j.loggedIn === 'boolean') return j.loggedIn ? (code === 0 ? 'yes' : 'unknown') : 'no';
    return code !== 0 && /^not logged in\b/i.test(text) ? 'no' : 'unknown';
  }
  if (provider === 'codex') {
    if (code === 0 && /^logged in\b/i.test(text)) return 'yes';
    if (code !== 0 && /^not logged in\b/i.test(text)) return 'no';
  }
  return 'unknown';
}

/* The state of one connection as the interface shows it: missing, out (installed, not signed in), ready, unknown (could not be checked) */
const connectionOf = (installed, login) => !installed ? 'missing' : login === 'yes' ? 'ready' : login === 'no' ? 'out' : 'unknown';

/* Both connections. `advisor` finds the programs (available) and asks them (loginStatus). Only the four words and nothing else go back. */
async function connections(advisor, timeoutMs) {
  const there = advisor.available(), asked = await Promise.all(PROVIDERS.map(p => there[p] ? advisor.loginStatus(p, timeoutMs).catch(() => 'unknown') : 'no'));
  return Object.fromEntries(PROVIDERS.map((p, i) => [p, connectionOf(!!there[p], asked[i])]));
}

module.exports = { LOGIN_CHECK, SIGN_IN, DOCS, PROVIDERS, isProvider, signInArgs, parseLogin, connectionOf, connections };

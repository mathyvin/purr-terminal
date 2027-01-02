'use strict';
/* The programs a window can run, as data. Read by the interface and by the main process (programs.js adds how each of them behaves).
   A new program needs an entry here, one in programs.js, its texts (kind.<id>, <close>, mode.hint.<id>.<mode>) and a run with the real program: each of them differs in small things.
   always: offered even if it was not found. first: the state before its first report. hint: what to do while it reports nothing.
   modes: the approval modes offered for a new window with their fixed arguments, the same names for all. */
const PROGRAMS = {
  /* checked against `claude --help` */
  claude: { always: true, first: 'ready', close: 'pane.close.claude', modes: { normal: [], edits: ['--permission-mode', 'acceptEdits'], auto: ['--permission-mode', 'auto'], free: ['--permission-mode', 'bypassPermissions'] } },
  /* checked against `codex --help`: no step that means "edits allowed" and none that is safe to offer for "free" (its only switch for that also turns the sandbox off). --approve-for-me: approvals go through an automatic review in the workspace-write sandbox. */
  codex: { first: 'unknown', close: 'codex.close', hint: 'codex.hint.hooks', modes: { normal: [], auto: ['--approve-for-me'] } },
  opencode: { first: 'unknown', close: 'opencode.close', modes: null },
  /* checked against `grok --help` */
  grok: { first: 'unknown', close: 'grok.close', modes: { normal: [], edits: ['--permission-mode', 'acceptEdits'], auto: ['--permission-mode', 'auto'], free: ['--permission-mode', 'bypassPermissions'] } }
};
const PROGRAM_IDS = Object.keys(PROGRAMS), isProgram = k => typeof k === 'string' && Object.hasOwn(PROGRAMS, k), WINDOW_KINDS = [...PROGRAM_IDS, 'terminal'];
const firstState = kind => isProgram(kind) ? PROGRAMS[kind].first : 'ready';
const modesOf = kind => isProgram(kind) && PROGRAMS[kind].modes ? Object.keys(PROGRAMS[kind].modes) : [];
if (typeof module !== 'undefined') module.exports = { PROGRAMS, PROGRAM_IDS, WINDOW_KINDS, isProgram, firstState, modesOf };

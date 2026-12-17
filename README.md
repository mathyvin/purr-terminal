# Terminal for Claude Code

> Work in progress. "terminal-app" is a placeholder name. This is a private side project and not affiliated with or endorsed by Anthropic.

A desktop app of our own: several real terminals side by side, a state color per pane taken from real Claude Code hooks, safe approvals. Tested on Windows 11, macOS is planned and untested.

The code, the comments and this file are in English. The interface itself is German.

## Start

- double-click `Start Terminal.cmd`, or
- run `npm start` in this folder.

Always start `main.js`, not `electron .`: if the parent folder contains an `app.js`, Node finds that one first.

Install once (only needed if `node_modules` is missing): `npm install`, then `node node_modules/electron/install.js`.

## Tests

- `npm test` runs all groups, `npm test -- cwd status` only the named ones.
- `TEST_ONLY=<regex>` picks single tests, `TEST_PARALLEL` sets how many groups run at the same time (default 4), `TEST_TIMEOUT_MIN` the limit per group (default 12).
- `APP_TEST_DIR` sets the folder for test data (default: `terminal-app-test` in the temp folder).
- Screenshots for visual inspection: `node test/screenshots.mjs`, `node test/screenshots-status.mjs`. With a real, short Claude session: `node test/claude-live.mjs`, `node test/claude-status.mjs`.

## Files

| File | Task |
|---|---|
| `main.js` | window, security (sandbox, CSP, no navigation), bridge, single instance |
| `preload.js` | narrow bridge `window.bridge` |
| `sessions.js` | one PTY per pane (node-pty), shell, clean environment, bundled output, ending processes, typing guard |
| `hooks.js` | HTTP server on 127.0.0.1 only, with a random port and tokens, settings file per pane, state machine |
| `statusline.js` | Called by Claude Code as `statusLine` (electron.exe with `ELECTRON_RUN_AS_NODE=1`, no node needed): reports model, context and limits to the app, then runs the user's own status line unchanged (same shell as Claude Code: Git Bash, otherwise PowerShell) |
| `git.js` | The only Git call of the app: read only, at most two runs at a time across all panes, settings via `GIT_CONFIG_COUNT/KEY/VALUE` (not `-c`), no fetching from partial clones, paths taken literally |
| `changes.js` | Uncommitted changes per folder (without external diff, textconv, filter and fsmonitor programs, submodules only as pointers), patch of one file, snapshots of the open changes sheets (20 at most, three per pane) |
| `cwd.js` | Checks the OSC report of the shell (a random value per pane, a local existing folder) and finds the Git root |
| `links.js` | Decides which links from the terminal may be opened |
| `migrate.js` | One-time takeover of data from versions with German file and field names. Only reads the old folder |
| `ui/` | Interface without a bundler, global scripts in the order of `index.html` |
| `test/` | Test runner `run.mjs`, shared helpers `shared.mjs`, app driver `driver.mjs`, one file per group `g-<name>.mjs` |

In `ui/`: `state.js` (shared state and saving), `helpers.js`, `layout.js` (arrangement as a tree), `panes.js` (panes on the stage, splitting, footer), `terminal.js` (xterm, protective rules), `panels.js` (top bar, sidebar, observer), `menus.js` (commands, shortcuts, dialogs, palette), `changes-sheet.js`, `avatars.js`, `pixel-icons.js`, `icons.js` (Lucide), `app.js` (start). Colors and sizes are only in `tokens.css`.

## Words used in the code

| Word | Meaning | In the interface |
|---|---|---|
| pane | one terminal on the stage | Fenster |
| observer | the panel on the right with the avatar | Beobachter |
| call | a pane is waiting for the user | "braucht dich" |
| approval | Claude asks for permission | Freigabe |
| typing guard | holds input back while an approval opens | "Eingabe kurz angehalten" |
| changes sheet | list of uncommitted changes with patches | "Noch nicht committet" |
| ticket | token with which a sheet gets patches for its snapshot | |

States: `ready`, `working`, `waiting`, `done`, `error`, `limit` (StopFailure with `rate_limit`, ends with the next UserPromptSubmit; shows "bis HH:MM" only if an exhausted limit with a future end was reported). The mapping is in `transition()` in `hooks.js`.

The hooks come from one settings file per pane in the app's data folder. A shell function `claude` calls the real executable with `--settings`, also for a `claude` typed by hand. Global settings are not touched.

Data folder: `%APPDATA%\terminal-app` with `state.json`, `limits.json`, `window.json` and `error.log`. Earlier versions used `%APPDATA%\eigenes-terminal`. On the first start its data is converted, the old folder stays as it is.

## Data from Claude Code

- The settings file per pane also contains a `statusLine`. Padding and refreshInterval of the user's status line are kept. It is looked up in `.claude/settings.local.json` and `.claude/settings.json` of the project, then in `~/.claude/settings.json`. If there is none, our script prints nothing.
- Footer per Claude pane (only with Claude data, at most one terminal line high): branch, changes (`+18 −6`, everything uncommitted including new files), model, context ring. Each can be switched off in the settings. In an inactive pane only the ring is shown.
- Bottom of the sidebar: limit for 5 h and week for the account, latest value from all panes, remembered across restarts (`limits.json`). An expired window shows "neu begonnen" without a percentage. A report from an older period is ignored.
- Changes sheet (click on the count): file list, patch only on unfolding, everything as text only. The sheet stays with the project and snapshot it was opened with (patches are only handed out for that snapshot's ticket), and its name comes from the same answer as the list. If the count cannot be read (error, timeout) it says "?" or "Konnte nicht gelesen werden", never "Nichts geändert". When a limit is reached (more than 300 new files, text file over 1.5 MB, unreadable new file) it says "mind." or "mindestens", large text files are called "Zu groß", unreadable ones "Nicht lesbar", and the sheet says when not all files are listed.
- The shell reports its folder with every prompt (OSC 7777 with a random value known only to the shell, not passed on as an environment variable). Name, icon, branch and changes follow the Git root (project), the exact place is remembered for splitting and restarting. zsh and bash are written but untested.
- "Neues Terminal" and splitting in all four directions ask: same or other project.
- Shortcuts: Ctrl + / Ctrl - / Ctrl 0 (Mac: Cmd) for the terminal font. Splitting: Ctrl+Alt+arrow (all four directions), Ctrl+Shift+D/E (right), Ctrl+Shift+O (down). Mac like iTerm2 (Cmd+D, Cmd+Shift+D, Cmd+Ctrl+arrow, Cmd+Option+arrow, Cmd+[ ], Cmd+T, Cmd+W), only checked via a set platform, not on a real Mac. Ctrl+D and Ctrl+Shift+- stay with the shell.

## Notes for further work

- Typing guard (security relevant, do not rebuild): after an approval request `sessions.js` holds user input back for at least 500 ms, and until 1200 ms of quiet if keys were typed, and never sends it later. Only complete terminal replies (regex `TERMINAL_REPLY`) get through. The app never sends Enter and never approves anything. Key repeat: after a key that operated a dialog or menu, its repeats go nowhere until keyup, and while an approval is pending in a pane, repeats of Enter, digits and Esc never reach the PTY there (both in `terminal.js`). A second approval never shortens a running quiet period. The tests for this are time-critical and live in `g-guard.mjs`.
- Git is only read. Clean filters, textconv, external diff, fsmonitor and submodule status are switched off. Filters are determined anew for every count and every patch; if that fails there is no count.
- Late answers: the main process counts a number per pane (folder change, session end, close), answers about folder, branch and changes with an older number are dropped, the interface does the same per pane (`pane.seq`). At most one branch and one changes query run per pane.
- All scripts in `ui/` share one global namespace. Two top-level `const` with the same name in different files keep the second file from loading.
- Exactly three font sizes outside the terminal (`--fs-small`, `--fs-text`, `--fs-title`). Amber only for "the user is needed".
- New test group = new file that imports `shared.mjs` and ends with `finish()`. Every group needs its own state (own data folder per `launch()`). Time-critical tests belong in `g-guard.mjs`.
- node-pty is 1.2.0-beta.19 (1.1.0 crashed when several shells ended at the same time). Errors of the main process are in `error.log` in the data folder, the tests check it on every quit.
- Planned: sidebar by project with topics, project icons per folder, limits for Codex, continuing sessions, approval mode on start.

## Known gaps

- Tips and drafts: no real source, therefore not shown.
- When counting changes, clean filters, external diff programs, textconv and fsmonitor are off. In repositories with such filters (Git LFS, for example) the number therefore differs.
- If Claude Code's status line is suppressed by a management policy (`allowManagedHooksOnly`), context, model and limits stay empty.
- SessionStart: Claude Code does not allow HTTP hooks for it.
- macOS and Linux: shell branch written, not tested.
- Claude sessions are not continued after a restart (Claude starts fresh).
- "Is something running" recognizes child processes of the shell. A long command that only runs inside PowerShell itself (such as `Start-Sleep`) does not count.
- macOS: child processes do not run in their own process group (ending via `kill(-pid)` unchecked), and the generated `.zshrc` is shared by all panes.
- macOS: quitting via the app menu (Cmd+Q) does not ask, even if something is still running in terminals.
- On purpose: a digit or Enter still counts as the answer to the oldest pending approval (the user is sitting in front of the pane), and when a subfolder is opened, the name of the starting folder is shown until the first prompt.
- The setting "Ruhende Terminals abdunkeln" (`dimIdle`, class `calm` on the body) has no effect yet: the stylesheet has no rule for it.
- No installer, no signing.

## Third-party parts

- [xterm.js](https://github.com/xtermjs/xterm.js), [node-pty](https://github.com/microsoft/node-pty) and [Electron](https://www.electronjs.org): MIT
- Icons from [Lucide](https://lucide.dev): ISC, text in `ui/icons-LICENSE.txt`
- Fonts Geist and JetBrains Mono: SIL Open Font License, texts in `ui/fonts/`

The avatars and pixel icons are drawn for this project.

## License

Copyright (C) 2026 mathyvin

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It comes without any warranty. The full text is in `LICENSE`.

In short: you may use, change and pass it on, but whoever passes it on, also in a changed form, has to provide the source code under the same license. The third-party parts above keep their own licenses.

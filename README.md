# Purr

A quiet terminal for Claude Code and Codex. It purrs along while your agents work and calls when one of them needs you. Sumi, the cat, keeps watch.

> Work in progress. A private side project, not affiliated with or endorsed by Anthropic or OpenAI.

Several real terminals side by side, a state per pane taken from real Claude Code hooks, safe approvals. Tested on Windows 11, macOS is planned and untested.

The code, the comments and this file are in English. The interface is English by default and can be switched to German (Settings, "Language / Sprache"). The words in quotation marks in this file are the German interface words, the English ones are in `ui/texts.js`.

## Start

- double-click `Start Purr.cmd`, or
- run `npm start` in this folder.

Always start `main.js`, not `electron .`: if the parent folder contains an `app.js`, Node finds that one first.

Install once (only needed if `node_modules` is missing): `npm install`, then `node node_modules/electron/install.js`.

## Tests

- `test/shared.mjs` reads `ui/texts.js` and `ui/rules-texts.js`: a test compares with `say(key)` (English, what a fresh window shows) or `say(key, values, 'de')`, not with a word. `useLanguage(app, 'de')` switches a test app. Sentences that protect the meaning of an approval (`mode.hint.*`) are still checked word for word, in both languages.
- `npm test` runs all groups (the full run is made once when all work is done), `npm test -- cwd status` only the named ones.
- `TEST_ONLY=<regex>` picks single tests, `TEST_PARALLEL` sets how many groups run at the same time (default 4), `TEST_TIMEOUT_MIN` the limit per group (default 12).
- `APP_TEST_DIR` sets the folder for test data (default: `purr-test` in the temp folder).
- Screenshots for visual inspection: `node test/screenshots-sidebar.mjs [folder]`, `node test/screenshots-tips.mjs [folder]`, `node test/screenshots-language.mjs [folder]` (main view, new window, settings and observer in both languages, also at the narrowest width), `node test/screenshots-diagnosis.mjs [folder]`, `node test/screenshots-pictures.mjs [folder]`, `node test/screenshots.mjs`, `node test/screenshots-status.mjs`. With a real, short Claude session: `node test/claude-live.mjs`, `node test/claude-status.mjs`.

## Files

| File | Task |
|---|---|
| `main.js` | window, security (sandbox, CSP, no navigation), bridge, single instance |
| `preload.js` | narrow bridge `window.bridge` |
| `sessions.js` | one PTY per pane (node-pty), shell, clean environment, bundled output, ending processes, typing guard |
| `hooks.js` | HTTP server on 127.0.0.1 only, with a random port and tokens, settings file per pane, state machine |
| `statusline.js` | Called by Claude Code as `statusLine` (electron.exe with `ELECTRON_RUN_AS_NODE=1`, no node needed): reports model, context and limits to the app, then runs the user's own status line unchanged (same shell as Claude Code: Git Bash, otherwise PowerShell) |
| `codex-hook.js` | The hook command of Codex windows (electron.exe with `ELECTRON_RUN_AS_NODE=1`, started through `codex-hook.cmd` that `sessions.js` writes into the data folder): reads the event from stdin, reports a few checked fields to the local server, prints nothing, never decides, always exits with 0 (1.2 s at most, also if the server is gone). Also the text of the hooks (`configArgs`) and the subcommands that get none |
| `git.js` | The only Git call of the app: read only, at most two runs at a time across all panes, settings via `GIT_CONFIG_COUNT/KEY/VALUE` (not `-c`), no fetching from partial clones, paths taken literally |
| `changes.js` | Uncommitted changes per folder (without external diff, textconv, filter and fsmonitor programs, submodules only as pointers), patch of one file, snapshots of the open changes sheets (20 at most, three per pane) |
| `cwd.js` | Checks the OSC report of the shell (a random value per pane, a local existing folder) and finds the project: Git root, otherwise the nearest folder upwards with CLAUDE.md, .claude/CLAUDE.md, CLAUDE.local.md, AGENTS.md or AGENT.md (never the home folder, ~/.claude, ~/.codex, ~/.agents or a drive root; 12 levels at most; no network paths), otherwise the folder itself. Also the neighbor projects for "Neues Terminal" and the first 8 KB of the instruction file for the picture words |
| `topic.js` | The topic of a window: cleaning of window title, session name and prompt start (control and direction characters out, length limited, general titles and paths are no topic), and the per-window memory `Topics`. Pure, nothing logged |
| `project-icons.js` | The automatic picture of a project: word list (name counts 100, instruction text 1 per hit, at least 3 and clearly ahead), otherwise a checksum that avoids pictures of other open projects |
| `picture-prompt.js` | The request for own project pictures: instruction, schema, example and the material (name, description, start of a file) between marks with a random part |
| `pictures.js` | Own project pictures: the strict check of a drawn or saved picture (12 x 12, 2 to 8 colors as `#rrggbb`, single-character keys, at least 20 pixels, not almost invisible on `#101010`, name as plain text) and the flow of one drawing request (`PictureMaker`: one at a time, late answers dropped, call counted, model `sonnet`) |
| `resume.js` | Continuing the last session and the approval mode: strict checks (session id only as UUID, modes from a fixed list), the arguments of the start, the check that a session file still exists, the per-window memory (`resume.json`). Main process only |
| `codex-limits.js` | Codex limits: the newest `rate_limits` from the end of the newest session files of Codex, only numbers, the period from `window_minutes`. Read only |
| `links.js` | Decides which links from the terminal may be opened |
| `tips.js` | The tips of the observer: fixed rules, limits and pauses, the list of tips, the daily counter. Main process only, everything in memory |
| `redact.js` | Cleaning before anything leaves the app: keys, tokens, passwords, e-mail addresses, random strings, credentials in URLs, user name in paths, shortening |
| `skills.js` | Finds skills (name and description from the first 8 KB of each `SKILL.md`, read only) and does the free preselection by comparing words |
| `advice-prompt.js` | The instruction text for the model (how it judges a task, how it drafts a skill), on its own |
| `advisor.js` | The calls to Claude (haiku) or Codex for the tips, strict schema and checks of the answer |
| `usage.js` | Token usage of the last 7 days from the session files of Claude Code: reads line by line with pauses, keeps only time, model, token numbers, subagent flag and project, counts every message id once, remembers the result per file. Read only |
| `prices.js` | List prices per model as weights for the usage shares, with source and date. New model: add a line |
| `checks.js` | The diagnosis checks with no token cost: context and cache of a window, usage result, instruction files (CLAUDE.md, AGENTS.md), skills. Pure functions, only read, return codes and numbers, never visible text |
| `diagnosis-prompts.js` | The instruction texts for the diagnosis checks with a call (instruction file, one skill, split or not) and the builders of the request |
| `diagnosis-answers.js` | Schemas and strict checks of those answers (a quote that is not literally in the file is thrown away, the prompts must fit the recommendation) |
| `diagnosis.js` | The flow of a diagnosis run: which checks, in which order (no token cost first, then one call after the other), progress, cancel, counting of calls. Main process only |
| `rules.js` | Shared rules for Claude and Codex: state of CLAUDE.md and AGENTS.md of a project, sections, preview, writing with backup (checksum, .tmp then rename, put back on failure), undo, the automatic case. Main process only |
| `ui/rules.js`, `ui/rules.css`, `ui/rules-texts.js` | Hint in the observer, sheet to compare and sync, toast with undo, texts (English and German) |
| `assets/`, `tools/make-icon.mjs` | Picture of the app (Sumi) and the script that makes it from the drawing. While the app runs, the window shows the chosen figure (`ui/app-icon.js`) |
| `migrate.js` | One-time takeover of data from versions with German file and field names. Only reads the old folder |
| `ui/texts.js` | Every visible text, each key in English and German, `tx(key, values)` for the current language, `textIn(lang, key, values)`, the language and its formats (`textLocale()`). The main process reads it too for the texts the operating system needs (folder dialog, "not found" in the shell) |
| `ui/` | Interface without a bundler, global scripts in the order of `index.html` |
| `test/` | Test runner `run.mjs`, shared helpers `shared.mjs`, app driver `driver.mjs`, one file per group `g-<name>.mjs` |

In `ui/`: `state.js` (shared state and saving), `helpers.js`, `layout.js` (arrangement as a tree), `panes.js` (panes on the stage, splitting, footer), `terminal.js` (xterm, protective rules), `panels.js` (top bar, observer), `sidebar.js` (list of windows by project or importance, limits of Claude and Codex), `pictures.js` (project pictures and their choice), `topics.js` (topic, own name, window title to the main process), `menus.js` (commands, shortcuts, dialogs, palette), `changes-sheet.js`, `tips.js` (switch, question, list of tips), `diagnosis.js` (list of checks, progress, results), `avatars.js`, `pixel-icons.js`, `icons.js` (Lucide), `app.js` (start). Colors and sizes are only in `tokens.css`.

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
| tip | advice of the observer (rule, better task, skill, new skill) | Tipp |
| advisor | the program that writes the tips, Claude or Codex | "Wer schreibt die Tipps?" |
| diagnosis | the second view of the observer: checks to tick and start | Diagnose |
| check | one entry of the diagnosis (no token cost: context and cache, usage, instructions, skills; with a call: last task, instructions in detail, one skill in detail, split or not) | Prüfung |
| note | one finding of a check: what, why, what to do, optional copy | Hinweis |
| call | one request to Claude or Codex, counted in the daily counter | Aufruf |
| topic | what a window is about (title Claude Code sets, session name, start of the last prompt) | Thema |
| label | the name the user gave a window, wins over the topic | eigener Name |
| picture (icon) | the pixel image of a project, one per project, not per window | Bild |
| boundary folder | home folder, ~/.claude, ~/.codex, ~/.agents, drive root: never a project through instruction files | |

States: `unknown` (Codex window before its first report), `ready`, `working`, `waiting`, `done`, `error`, `limit` (StopFailure with `rate_limit`, ends with the next UserPromptSubmit; shows "bis HH:MM" only if an exhausted limit with a future end was reported). The mapping is in `transition()` in `hooks.js`.

The hooks come from one settings file per pane in the app's data folder. A shell function `claude` calls the real executable with `--settings`, also for a `claude` typed by hand. Global settings are not touched.

Data folder: `%APPDATA%\Purr` with `state.json`, `limits.json`, `window.json`, `tips.json` and `error.log` (and `tips-run` for the calls of the tips). Earlier versions used `%APPDATA%\terminal-app` and `%APPDATA%\eigenes-terminal`. On the first start their data is taken over, the old folders stay as they are.

## Data from Claude Code

- The settings file per pane also contains a `statusLine`. Padding and refreshInterval of the user's status line are kept. It is looked up in `.claude/settings.local.json` and `.claude/settings.json` of the project, then in `~/.claude/settings.json`. If there is none, our script prints nothing.
- Footer per Claude pane (only with Claude data, at most one terminal line high): branch, changes (`+18 −6`, everything uncommitted including new files), model, context ring. Each can be switched off in the settings. In an inactive pane only the ring is shown.
- Bottom of the sidebar: limit for 5 h and week for the account, latest value from all panes, remembered across restarts (`limits.json`). An expired window shows "neu begonnen" without a percentage. A report from an older period is ignored.
- Changes sheet (click on the count): file list, patch only on unfolding, everything as text only. The sheet stays with the project and snapshot it was opened with (patches are only handed out for that snapshot's ticket), and its name comes from the same answer as the list. If the count cannot be read (error, timeout) it says "?" or "Konnte nicht gelesen werden", never "Nichts geändert". When a limit is reached (more than 300 new files, text file over 1.5 MB, unreadable new file) it says "mind." or "mindestens", large text files are called "Zu groß", unreadable ones "Nicht lesbar", and the sheet says when not all files are listed.
- The shell reports its folder with every prompt (OSC 7777 with a random value known only to the shell, not passed on as an environment variable). Name, icon, branch and changes follow the Git root (project), the exact place is remembered for splitting and restarting. zsh and bash are written but untested.
- "Neues Terminal" and splitting in all four directions ask: same or other project.
- Shortcuts: Ctrl + / Ctrl - / Ctrl 0 (Mac: Cmd) for the terminal font. Splitting: Ctrl+Alt+arrow (all four directions), Ctrl+Shift+D/E (right), Ctrl+Shift+O (down). Mac like iTerm2 (Cmd+D, Cmd+Shift+D, Cmd+Ctrl+arrow, Cmd+Option+arrow, Cmd+[ ], Cmd+T, Cmd+W), only checked via a set platform, not on a real Mac. Ctrl+D and Ctrl+Shift+- stay with the shell.

## Codex windows

A third kind of window next to Claude and Terminal (choice in "Neues Terminal", splitting, restart; grayed out with a hint if Codex is not installed). The head carries the word "Codex"; Claude windows say "Claude" only while a Codex window is open. No logo, no new color.

- Hooks per window, without touching `~/.codex`: the shell function `codex` in the window (like `claude`, also for a `codex` typed by hand) calls the real program with ten `-c 'hooks.<Event>=[...]'` arguments (source `sessionFlags`). Subcommands that start no session (`exec`, `login`, `mcp`, `update`, `doctor` and the like, list `PLAIN_COMMANDS`) and everything after the first argument go through exactly as typed. Only for that one call the folder `shell/bin` of the data folder is first on the PATH; it holds `codex-hook.cmd` (macOS: `codex-hook`).
- The hook text is the same for every window and start (`command='codex-hook'`, `command_windows='codex-hook.cmd'`, `timeout=2`); window id, address and token come from the environment of the window (`TERMINAL_HOOK_URL`, `TERMINAL_HOOK_TOKEN`). Codex trusts a hook by a hash of its definition and keeps that in its own `config.toml` (`hooks.state`), so the user does it once with `/hooks`. `--dangerously-bypass-hook-trust` is never used.
- States: the same mapping as for Claude (`UserPromptSubmit` working, `PermissionRequest` waiting, `PostToolUse` working again, `Stop` done, `Interrupt` ready). A new Codex window is `unknown` ("Zustand unbekannt", dashed ring, hint "In Codex /hooks öffnen und erlauben" in the footer) until the first report arrives; it is never "Bereit" before. The model name comes from the `model` field of the events, there is no context for Codex.
- Foreign projects: `cmd.exe` looks into the current folder before the PATH, so a project with its own `codex-hook.cmd` could get it run. While `codex` runs, `NoDefaultCurrentDirectoryInExePath=1` is set for it, afterwards the old value is back (test with a planted file, and a control without the protection).
- Typing guard: unchanged. `PermissionRequest` reaches the server through the hook script, which waits for the (empty) answer, so the lock is on before the hook ends. The script never prints a decision, never approves, never sends Enter, ends with 0 and is gone after 1.2 s at the latest, whatever the server does.
- Tests: `npm test -- codex` (stand-in `test/fake-codex.cjs`, a real hook script run per event, guard 10 times, server gone or silent, arguments of subcommands, dialog). Images: `node test/screenshots-codex.mjs [folder]` (stand-in too, never the real `codex`).

## Continuing and approval mode

- **Memory**: the main process notes per window the session id (only a UUID, from the hooks or the status line; after `/clear` the new one counts), the folder the program was started in and the time. `resume.json` in the data folder holds nothing else, no prompt, no mode. Every value is checked again on loading. The topic is not saved (only the own name of a window is, in `state.json`), so the card shows that name or only the time. A window that is closed on purpose forgets its session.
- **After a restart** a Claude or Codex window with a remembered session starts nothing: it shows "Letzte Sitzung fortsetzen" (focused, with the time) and "Neu beginnen". With two or more waiting windows the top bar also has "Alle fortsetzen" (also in the palette). A session whose file is gone says so and offers only "Neu beginnen". The interface never sees the id: it says "resume", the main process takes id and folder from its memory, looks for the transcript (`~/.claude/projects/*/<id>.jsonl`, `~/.codex/sessions/**/*-<id>.jsonl`) and starts `claude --resume <id>` or `codex resume <id>` through the same shell functions, so hooks and status line apply. No prompt is sent, no mode is passed (Claude itself does not bring `bypassPermissions` back on a resume).
- **Approval mode** (row "Freigaben" in "Neues Terminal", also when splitting): Claude Normal, Änderungen erlaubt (`--permission-mode acceptEdits`), Automatisch geprüft (`auto`), Ohne Nachfragen (`bypassPermissions`). Codex only Normal and Automatisch geprüft (`--approve-for-me`): Codex has no step for "edits allowed", and its only switch for "no questions" also turns the sandbox off, so it is not offered. Normal passes no switch, so the user's own settings decide (that can be auto), and the sentence below it says exactly that. Normal is selected every time the question opens or the kind changes; nothing is remembered, not even for a split, and Enter on the fresh question opens a normal window. The names are checked against the fixed list in `resume.js`, anything else is Normal.
- **Display**: the head shows the mode a Claude reported in its hooks (`permission_mode`, checked against six words) when it is not the normal one. "Ohne Nachfragen" is a quiet bordered sign with text in head and sidebar, neutral, no amber, for as long as it is reported (it ends with the session). Before the first report nothing is shown. Codex reports no mode.
- Tests: `npm test -- resume` (stand-ins `test/fake-claude.cjs` and `test/fake-codex.cjs`, a real restart of the app, a hand-made foreign `resume.json`).

## Sidebar, topics, pictures, limits

- **Order** (switch at the top of the sidebar and in the settings, saved as `sidebarSort`): by project (default; heading with picture, name, branch and count, one row per window, collapsible; a project with one window is a single entry with the topic below the name; a window that needs the user stays visible when collapsed; the order is the order of opening and never jumps) or by importance (needs you, error, done, limit, working, ready; it holds still while the pointer is over the list or an entry has the keyboard focus and catches up afterwards). Narrow bar: pictures, projects divided by a fine line, topic in the tooltip. The list scrolls, the limits block does not.
- **Topic**: session name of the status line (`session_name`), otherwise the window title (Claude Code sets a short title like "Antwort mit ok" within seconds; before that it shows "Claude Code" and a spinner mark, which are removed), otherwise the start of the last prompt (60 characters, cleaned by `redact.js`). Only while Claude runs in the window, only in memory, never saved or logged. A title from before Claude runs is dropped. Shown in the sidebar, the pane header after the project name, the palette (searchable), the observer and the question when closing.
- **Own name**: double click on an entry or the command "Fenster benennen". Saved per window as `label` in `state.json`; empty brings the automatic topic back. Enter stays in the dialog.
- **Pictures**: click on the picture in the pane header (or the command "Bild ändern") opens the choice with all 16 pictures and "Automatisch". Saved per project (Git root or project folder, path written in one form) in `state.json` under `icons` (`chosen` by the user, `auto` picked once by the main process). The 6 new pictures: ring, bowl, chart, robot, rocket, plant.
- **Own pictures** (picker, entry "Eigenes Bild zeichnen lassen" under "Automatisch"): a text field (200 characters at most, Enter starts the drawing and never reaches a terminal), "Zeichnen" and the honest line "1 Aufruf über Claude" (or Codex). Without a chosen provider the same question as for the diagnosis comes first (the tips stay off). One call asks Claude with `sonnet` (Codex as before) for three pictures. With a description only that and the project name go out; without one the project name and the first 1000 characters of `README.md`, otherwise `CLAUDE.md` or `AGENTS.md`, after `redact()`. Every answer is checked in the main process (`pictures.js`); an unusable picture drops out, the others stay, none usable gives "Das hat nicht geklappt, versuch es nochmal". A click takes a proposal for the project (all its windows at once); it is then kept under "Eigene" (24 at most, usable for every project, removable one by one; removing a used one sends its projects back to "Automatisch"). Saved in `state.json` under `icons.custom` (`id`, `name`, `rows`, `colors`), checked again when `state.json` is loaded. The gray of mono and muted is computed from the color, colors darker than 56 (of 255) are lifted. Closing the picker, changing the provider or "Abbrechen" ends the call and drops a late answer. The drawing is drawn on a canvas from numbers only, nothing of it is ever used as HTML or CSS.
- **Limits** (setting "Limits": Claude, Codex, Beide, Aus, also a click on the area): per provider a heading with "5 h" and "Woche" (for Codex the label comes from `window_minutes`). Codex only with values. Expired period: "neu begonnen" without percent, the hover names the start and the age. Codex is read every 60 s, only while the window is visible, from the newest `rate_limits` in `~/.codex/sessions` (or `CODEX_HOME`); compared with `agent-delegate.sh --check-quota` the numbers were identical.
- **Projects found by name**: "Neues Terminal" lists direct neighbor folders of the known projects that have `.git` or an instruction file (200 folders and 300 ms at most, newest first), searched only when the question opens.

## Tips for prompts and skills

Off by default (checkbox in the observer and in the settings, the switch and the writer are saved in `state.json` as `tips`). Off means: nothing is collected for tips, nothing is called. (The topic of a window, shown in the sidebar, may come from the first 60 characters of your last prompt. That is independent of the tips, stays in memory and is never sent.) Switching on the first time asks who writes the tips (Claude or Codex, only installed ones), cancelling leaves it off. Switching off throws away everything collected.

- Source: the hook `UserPromptSubmit` (field `prompt`), only in the main process and only in memory, cleaned by `redact.js` first, the last 20 per pane. Never on disk, never in `error.log`. Slash commands and system texts are left out. Only counters (`tips.json`: calls of the day, skills muted by the user, skills suggested today) are saved.
- Rules without a model: context from 80 % (goes away below 60 %), three short corrections in a row, a very short first task (at most two words), very many topics. At most once an hour per rule and pane, and a tip becomes "older" when the pane goes on with a new task.
- One call per finished task (hook `Stop`) at most, only for tasks from 40 characters, not while the user types (8 s), at most one every 10 minutes overall, not at 90 % of the account limit (Claude), 30 minutes pause after an error (limit, not logged in, no answer). The button "Letzten Auftrag ansehen" asks at once (not during a call). The answer holds the better task and at most one skill from the free preselection of 8; a name that was not offered, broken JSON or too long fields discard everything. The instruction and all marks are English, the better task is always English, title and reason follow the language of the app.
- Skills: `~/.claude/skills`, `.claude/skills` of the project and enabled plugins (Codex: `~/.codex/skills`, `~/.agents/skills`, `.agents/skills`), only read. Skills with `user-invocable: false` are left out, `/name` would do nothing for them. A skill used in this session (PreToolUse `Skill` or `/name`), muted ("Nicht mehr vorschlagen") or already suggested today in this project is not offered. "New skill": three very similar long instructions (at least 150 characters, 0.5 of common words), the draft is only written on a click, shown as text, and the app never writes a file into a skill folder.
- The call: `claude -p --model haiku --tools "" --safe-mode ... --json-schema` or `codex exec --ephemeral --ignore-user-config ... --output-schema`, text over stdin, no shell, an empty working folder of our own (`tips-run/empty`), environment cleaned like in `sessions.js` plus `TERMINAL_*`, `ANTHROPIC_*`, `OPENAI_*` and `CODEX_API_KEY` (so a call always uses the subscription, never a key that is billed per use, and never another server), 60 s limit, one at a time, ended with the app. A `.cmd` (codex) is not started through a shell: the file it points to is found and run with the app's own Node.
- Switches for test runs only: `TERMINAL_TEST_CLAUDE` / `TERMINAL_TEST_CODEX` (a stand-in script, `none` means not installed, see `test/fake-ai.cjs`), `TERMINAL_TEST_SKILLS_HOME` (replaces the home folder for the skill search), `TERMINAL_TEST_TIPS_OPTIONS` (JSON with times). Tests never read the real skill folders.

## Shared rules (CLAUDE.md and AGENTS.md)
Target per project: shared rules in `AGENTS.md`, `CLAUDE.md` starts with `@AGENTS.md` and below it only what is for Claude. Only projects with an open window are checked, only the two files in the project root, at start, on a folder change and when a file changes (no token cost). States: nothing to do, only CLAUDE.md, only AGENTS.md, both without reference, reference there but shared things twice. No hint for a project with only CLAUDE.md if Codex is not installed. The reference counts anywhere in CLAUDE.md except in code. A hint in the observer (or the palette command "Regeln von Claude und Codex vergleichen") leads to the sheet: per section "Für beide", "Nur Claude" or "Nur Codex" (default: identical = for both, otherwise where it stands; with only one file everything starts as "for both"), with the finished preview of both files. Only sections that are the same line for line count as the same (no fuzzy matching). What is "Nur Codex" goes to the end of AGENTS.md under `## Nur für Codex`, everything from that heading on counts as Codex-only. A heading `Nur für Claude` in CLAUDE.md works the same way.
Writing (`rules.js`): never while an agent works or waits in a window of the project; before it a backup in the data folder (`rules-backups`, last 20 per project, byte copies), checksum compared at the start and right before each file, `.tmp` then rename, read back; if the second file fails, the first is put back from the backup. Before writing, every section of the old files must stand word for word in what is going to be written, otherwise nothing is written. Right before each write both files must be as expected. If somebody else saved in between, their version stays and only what the app wrote itself is put back. Line endings (CRLF or LF) and BOM are kept. Files that are links, lead out of the project, have mixed line endings, are not valid UTF-8 or are bigger than 1 MiB are not touched. Never committed.
"Immer angleichen" (setting, on by default): the first set-up of a project always needs a click in the sheet. After that, only one case runs by itself: a new section with a new heading in CLAUDE.md that AGENTS.md does not have moves to AGENTS.md, followed by a toast with "Rückgängig". Conflicts, deletions and everything unclear only give a hint. Global files (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, reference `@~/.codex/AGENTS.md`) are compared and shown, written only through the sheet. In tests the home folder is redirected with `TERMINAL_TEST_SKILLS_HOME`. Tests: `npm test -- rules`, images: `node test/screenshots-rules.mjs [folder]`.
Automatic moves wait until CLAUDE.md has rested for a minute (somebody may still be writing), skip headings without content, and never repeat what was taken back with undo. Claude reads the part "Nur für Codex" of AGENTS.md too, only the heading says that it is not meant for it.

## Diagnosis

A second view of the observer (switch "Tipps | Diagnose" above the list, and the palette command "Diagnose öffnen"). It works with the tips off. The window checked is the active one, its project name is shown. The ticks are saved (`state.json`, field `diagnosis`), at first the four checks with no token cost are ticked and the four with a call are not. Rows that cannot run (no remembered task, no CLAUDE.md, no skill) say why and cannot be ticked. The row says "1 Aufruf" where a call is made, the heading says "Ohne Tokenkosten, nur auf diesem PC" for the others. Each note is one line and unfolds to why, what to do and the ready request. The footer stays in sight and shows the sum ("2 Aufrufe über Claude"), "Starten" or "Abbrechen". The app never changes a file, not even CLAUDE.md or a skill: a note can only be copied as a ready request or command (English, gaps in square brackets).

- No token cost (only on this PC, `usage.js`, `checks.js`): **context and cache** (fields `context_window`, `prompt_cache`, `current_usage` and `cost.total_duration_ms` of the status line, checked in `hooks.js`, kept apart from what the interface shows; rules: context from 80 %, session over 2 h and half full, cold cache, three misses and a fifth of the requests, hit rate under 50 % over 5 requests, no cache numbers), **usage of 7 days** (shares of all processed tokens per project, per model, subagents, input from the cache; notes only from 1 million tokens), **instructions** (over 200 lines, named files that do not exist, the same sentence twice, capital commands without a reason from 4 lines, project and global file repeat each other, CLAUDE.md and AGENTS.md differ a lot and neither imports the other), **skills** (same name in project and user folder, no description, over 600 characters, no hint when to use it, sum of all descriptions over 12,000 characters; plugin skills only count for the sum).
- With a call (one each, the list names what is sent, keys and passwords are removed first by `redact.js`): **last task** (the checklist of the tips; needs the tips on, because only then a task is remembered), **instructions in detail** (CLAUDE.md of the project, at most 5 findings), **one skill in detail** (chosen from the list of your own and the project's skills, same format), **split or not** (the last task or a written job; exactly one recommendation: one agent, a subagent for a bulky part, or orchestrator with 2 to 4 workers, optionally a reviewer; the interface always adds that several agents need 3 to 10 times the tokens).
- Usage count: from each line only time, model, the four token numbers, subagent flag and project folder; read as a stream with pauses (the loop stays free), lines over 8 MB are skipped unread, broken lines are counted and skipped, a file is read again only when size or change time differ. A message id counts once (the first place in path order decides project and subagent flag, the numbers are the highest seen). Compared with an independent Python count on the real folder: same totals and shares.
- Run: free checks first, then the calls one after the other. The task is the one from the click on "Starten", a later one is never sent. A file of a project that is a link leading outside is not sent. If every finding is invented, the check says the answer was not usable. "Abbrechen" ends the call (and its child processes) and the count at once, finished results stay. A run keeps the project and provider it was started with; a late answer is dropped. After a limit, login or not-found error the remaining calls are not tried. The provider is the one of the tips; if none is chosen the same question comes (without switching the tips on) and the start goes on. Calls are counted in the tips' daily counter. The calls use their own runner (`diagnosis-run` in the data folder), never the one of the tips.
- Findings with a quote: the quote must stand literally in the file (spaces and line breaks ignored), otherwise the finding is dropped and the result says how many were dropped. If all are dropped the result is "In Ordnung" with that line.
- Test switch: the same as for the tips (`TERMINAL_TEST_SKILLS_HOME` replaces the home folder, so also the folder of the session files), `test/fake-ai.cjs` knows `byMarker` for answers per kind of call.

## Notes for further work

- Typing guard (security relevant, do not rebuild): after an approval request `sessions.js` holds user input back for at least 500 ms, and until 1200 ms of quiet if keys were typed, and never sends it later. Only complete terminal replies (regex `TERMINAL_REPLY`) get through. The app never sends Enter and never approves anything. Key repeat: after a key that operated a dialog or menu, its repeats go nowhere until keyup, and while an approval is pending in a pane, repeats of Enter, digits and Esc never reach the PTY there (both in `terminal.js`). A second approval never shortens a running quiet period. The tests for this are time-critical and live in `g-guard.mjs`.
- Git is only read. Clean filters, textconv, external diff, fsmonitor and submodule status are switched off. Filters are determined anew for every count and every patch; if that fails there is no count.
- Late answers: the main process counts a number per pane (folder change, session end, close), answers about folder, branch and changes with an older number are dropped, the interface does the same per pane (`pane.seq`). At most one branch and one changes query run per pane.
- All scripts in `ui/` share one global namespace. Two top-level `const` with the same name in different files keep the second file from loading.
- Exactly three font sizes outside the terminal (`--fs-small`, `--fs-text`, `--fs-title`). Amber only for "the user is needed".
- New test group = new file that imports `shared.mjs` and ends with `finish()`. Every group needs its own state (own data folder per `launch()`). Time-critical tests belong in `g-guard.mjs`.
- node-pty is 1.2.0-beta.19 (1.1.0 crashed when several shells ended at the same time). Errors of the main process are in `error.log` in the data folder, the tests check it on every quit.
- Planned: continuing from the palette while the shell stands at the prompt (needs the app to type a command, so not done).

## Known gaps

- Sidebar: the topic also reads the start of the prompt when the tips are off (only 60 characters, in memory, cleaned). A shell title that looks like a topic while Claude runs can be shown until Claude sets its own title. A `.git`-less project whose `CLAUDE.md` lies in a subfolder is that subfolder. Codex limits are not read while the window is hidden; they are not shown at all if the sessions folder has no `rate_limits` yet. Pictures chosen for a project that was moved keep the old path. `session_name` and the title carry the same text in the test session, which of them comes first was not measured separately.
- Own pictures: only Claude with `sonnet` has been tried for real, Codex uses its default model and has the same check. The proposals are not saved until one is taken (a closed picker loses them). There is no way yet to rename an own picture. Pictures do not animate beyond the lifting (no own motion frames). The check cannot judge whether a picture looks good, only whether it is safe and visible.

- Diagnosis: the usage count reads only `~/.claude/projects`; Codex sessions are not counted. The names of projects come from the working folder of the first answer of each file. Percentages are shares of the usage weighted by list price (`prices.js`), not of the limit: how the limit of a subscription is counted is not published. A model without a price is weighed like the newest of its family, and the result says so. The rule values (200 lines, 600 characters, thresholds of the cache) are ours and may produce a note that does not matter to you.
- Diagnosis: instructions and skills are looked up only in the places named above (project, `~/.claude`, `~/.codex`, enabled plugins). The check of named files looks at paths with a slash in backticks and at `@imports` and ignores lines with "for example". The last task is only available while the tips are on.
- Diagnosis: the text sent for a call is named in the list, but not shown in full before the start. A model answer in German or English depends on the model.

- Drafts: no real source, therefore not shown. Tips come only from the rules and calls above.
- Tips: in a Codex window the tips use the skill folders of Codex and `$name` (`skillsFor` in `main.js`, the `$name` of a prompt counts as used); the call for the tips is Codex or Claude as chosen. `$name` is taken from the Codex sources, not tried in a Codex session. The diagnosis still looks at the skills of Claude only. Removing secrets is by patterns, something unusual can get through (the question says so).
- Tips: whoever uses Claude or Codex only with an API key, without a subscription login, gets "nicht angemeldet".
- Tips: the usage counter counts calls of this app, not what the provider reports. The limit of Codex is not known to the app, so only Claude's account limit holds automatic calls back.
- When counting changes, clean filters, external diff programs, textconv and fsmonitor are off. In repositories with such filters (Git LFS, for example) the number therefore differs.
- If Claude Code's status line is suppressed by a management policy (`allowManagedHooksOnly`), context, model and limits stay empty.
- SessionStart: Claude Code does not allow HTTP hooks for it (Codex windows do get it, through `codex-hook.js`).
- Codex: the hooks must be trusted once with `/hooks` in Codex (10 entries, nothing is written to `~/.codex` by the app). Until then the window says "Zustand unbekannt". Trust is bound to the hook text: it changes only if the list of events or the timeout in `codex-hook.js` changes, then Codex asks again. A hook reaches Codex only if `codex-hook` is found on the PATH (Windows: `codex-hook.cmd`); if Codex runs hooks with a shell that does not search the PATH or if `hooks` is switched off in its config, the window stays "Zustand unbekannt".
- Codex: tried for real only without login (a test `CODEX_HOME`, `app-server`, `hooks/list` and a started turn: `SessionStart` and `UserPromptSubmit` arrived through the whole chain). Not tried: `PermissionRequest`, `PreToolUse`, `PostToolUse`, `Stop` of a real Codex session, and whether Codex shows its approval only after the hook has ended (the lock is set before the hook ends either way, the minimum of 500 ms is the one of Claude). No context and no rate limit per window (the model name comes from the `model` field of the events). macOS and Linux: `codex()` and the `codex-hook` launcher written, not tested.
- macOS and Linux: shell branch written, not tested.
- "Is something running" recognizes child processes of the shell. A long command that only runs inside PowerShell itself (such as `Start-Sleep`) does not count.
- macOS: child processes do not run in their own process group (ending via `kill(-pid)` unchecked), and the generated `.zshrc` is shared by all panes.
- macOS: quitting via the app menu (Cmd+Q) does not ask, even if something is still running in terminals.
- On purpose: a digit or Enter still counts as the answer to the oldest pending approval (the user is sitting in front of the pane), and when a subfolder is opened, the name of the starting folder is shown until the first prompt.
- No installer, no signing.

## Third-party parts

- [xterm.js](https://github.com/xtermjs/xterm.js), [node-pty](https://github.com/microsoft/node-pty) and [Electron](https://www.electronjs.org): MIT
- Icons from [Lucide](https://lucide.dev): ISC, text in `ui/icons-LICENSE.txt`
- Fonts Geist and JetBrains Mono: SIL Open Font License, texts in `ui/fonts/`

- The rules for splitting in `diagnosis-prompts.js` follow, in our own words, the advice at claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them and the cost advice at code.claude.com/docs/en/costs. The idea of counting usage from the session files is taken from the plugin `session-report` in [anthropics/claude-plugins-official](https://github.com/anthropics/claude-plugins-official), no code was copied.
- The checklist in `advice-prompt.js` is a short version, in our own words, of `skills/claude-api/shared/prompt-audit.md` in [anthropics/skills](https://github.com/anthropics/skills) (Apache 2.0) and of the cost advice at code.claude.com/docs/en/costs.

The avatars and pixel icons are drawn for this project.

## License

Copyright (C) 2026 mathyvin

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It comes without any warranty. The full text is in `LICENSE`.

In short: you may use, change and pass it on, but whoever passes it on, also in a changed form, has to provide the source code under the same license. The third-party parts above keep their own licenses.

## Language

- Setting "Language / Sprache" (English, Deutsch), `settings.lang` in `state.json`. English is the default, also for a `state.json` from before the setting. The switch works at once without a restart: `applyLanguage()` in `ui/app.js` sets `lang` of the document, the labels of the fixed dialogs (`data-aria` in `index.html`) and tells the main process (`bridge.setLanguage`); then `renderAll()` draws everything again. Open dialogs and short notes (question, sheet, toast, tooltip) are closed by a switch, as they cannot be redrawn without loss; terminals, typed text, processes and the focus are not touched. Lines already written into a terminal (such as "[Session ended]") stay as they were.
- Every visible text is a key in `ui/texts.js` (rules: `ui/rules-texts.js`). Shown with `tx('key', { name })`, counts with `plural(n, 'key')` (keys `key.one` and `key.many`), clock, weekday, date and numbers with `textLocale()` (`en-GB`, so a 24-hour clock, and `de-DE`). Commands and states are getters, so they follow the language. Nothing visible is fixed in the code (`g-language` scans for it).
- Main process: the interface sends its language at the start and on every switch. It decides the language of titles and reasons of the tips and the diagnosis (`Tips.setLanguage`, `Diagnosis.setLanguage`); the suggested requests stay English. The start of a window passes the language for the one text of the shell (`claude was not found.`). Errors of the start are codes (`folderGone`, `invalid`, `running`, `sessionGone`, `shell`), the interface says them in its language. The text of the Codex hooks does not depend on the language.
- The rules of the tips (`tips.js`: short corrections, filler words, greetings) know German and English words at the same time, whatever language the app shows.
- Not translated: names of own pictures (the model writes them in English), the headings "Nur für Codex" and "Nur für Claude" that `rules.js` writes into the user's `AGENTS.md` (file content, existing files use them), text of the user (window names, topics, file names).

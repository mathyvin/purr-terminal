<h1 align="center">
  <img src="assets/purr.png" alt="Sumi, the cat of Purr" width="128">
  <br>
  Purr
</h1>

<p align="center">
  <b>A quiet terminal for Claude Code, Codex, OpenCode and Grok that calls you when it needs you.</b>
  <br>
  <a href="#what-it-does">What it does</a> ·
  <a href="#which-programs">Programs</a> ·
  <a href="#meet-sumi-and-friends">Sumi and friends</a> ·
  <a href="#install">Install</a> ·
  <a href="#shortcuts">Shortcuts</a> ·
  <a href="#what-purr-reads-and-sends">Privacy</a> ·
  <a href="#status">Status</a>
</p>

<p align="center">
  <img alt="License: GPL-3.0-or-later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-3b3b3b?style=flat-square">
  <img alt="Windows and macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-3b3b3b?style=flat-square">
  <img alt="Work in progress" src="https://img.shields.io/badge/status-work%20in%20progress-e3a33b?style=flat-square">
</p>

<p align="center">
  <img src="docs/images/demo.gif" alt="Four terminals work quietly. One turns amber and says it needs you, the cat in the corner reports it, and after the answer everything is calm again." width="900">
</p>

## Why

Running three or four coding agents side by side is fast, until you notice that one of them has been waiting for a yes for ten minutes. So you start checking tabs, and the checking eats the time the agents saved.

Purr turns that around. While the agents work, the whole window stays almost black and nothing asks for your attention. The moment one of them needs you, that window turns amber and your eye lands on it. Amber means exactly one thing in Purr: **you are needed**.

It is a real terminal, not a wrapper around a chat. Claude Code, Codex, OpenCode and Grok run in it as they do anywhere else, next to plain shells. Purr listens to what they report, and it can let them work together if you want that.

## What it does

### See at a glance who needs you

Every window shows its state in words and with its own shape, not only with a color: ready, working, needs you, done, error, or paused by a usage limit. The sidebar sorts the windows by project, or puts the ones that need you first.

![Four terminals in two columns. One has an amber frame and says "Needs you", the sidebar lists the windows by project with their topics and the usage limits](docs/images/main.png)

The topic of each window ("Fix the sensor parser") comes from the session itself, so eight windows of the same project can still be told apart. The footer shows the model, how full the context is and how much is not committed yet.

### Approvals stay yours

Purr never answers an approval for you. The only text it ever sends to an agent is a task or a hint from one window to another, and only after you have said yes to that pair. It goes one step further: when an approval question appears while you are typing, your keys are held back for a moment, so a stray Enter cannot answer a question you have not read.

When you open a window you choose how much the agent may do (OpenCode keeps its own settings), and the window says so the whole time if it runs without questions.

<p align="center"><img src="docs/images/new-terminal.png" alt="The dialog for a new terminal: Claude, Codex, OpenCode, Grok or a plain terminal, and four approval modes with a sentence about each" width="520"></p>

### Let windows work together

Tell one window, in plain words, what another one should do: "give the OpenCode next door the tests, watch it and check the result". Then the program in your window can

- **hand over a task** and read the answer when it is done,
- **give a hint** while the other one is still working, or **stop** it,
- **watch over long work.** It is told when the other window is done or has a question for you, and also when it seems stuck, repeats the same step, fails several times in a row, changes no file for a long time, or when its model fails.

Purr asks you once per pair of windows, and the yes ends when one of them closes. Approvals are always answered by you. No task or hint is written while you type there or while a question is open. Purr itself stops nothing, it only reports.

They can also open and arrange windows: "open a terminal in the api folder next to this one". All of this can be switched off in the settings.

### An observer that keeps out of the way

The observer is a small panel with a pixel animal in it. It tells you in one sentence what is going on, and if you switch the tips on, it reads the tasks you write and suggests a skill that fits: one you already have, or one from the official directories of Anthropic and OpenAI. Purr shows the command, you decide whether to install it. If a task holds several big jobs that do not depend on each other, a small sketch shows which worker could do what, which files each one may change and who checks the result, with a request to copy. A better wording comes when you ask for it, or after you had to correct several times.

![The observer panel next to the terminals: Sumi says one window is waiting, below it a tip that splits a task between two workers and a reviewer, and two more tips as lines](docs/images/observer.png)

Tips are off until you choose who writes them, Claude or Codex, and they use your own limit. They look at tasks in Claude Code and Codex windows. Suggested tasks are always in English, and parts in [square brackets] are questions back to you.

### A diagnosis you start yourself

Pick a window, tick what you want to know, press Start. Five checks run only on your computer and cost no tokens:

| Check | What it tells you |
| --- | --- |
| Context and cache | How full the context is and whether the cache is still warm |
| Usage, 7 days | What your usage of the last week went into, weighted by price |
| Instructions | `CLAUDE.md` and `AGENTS.md`: length, dead references, repeats |
| Skills | Duplicate names, descriptions that are missing or too long |
| Models in the code | Older Claude models in your project, with a ready `/claude-api migrate` request |

The first two read what Claude Code reports, so they say nothing about the other programs. Four more ask a model once each and say beforehand exactly what is sent: the last task, the instructions in detail, one skill in detail, and whether a job is better split between several agents.

Everything that was found can be copied at once or put into the input of the window. You send it yourself.

<p align="center"><img src="docs/images/diagnosis.png" alt="The diagnosis: a list to choose the window, the checks with ticks, results with a text to copy, and the buttons Copy all and Insert into window" width="360"></p>

### Pick up where you left off

After a restart nothing starts by itself. Each window comes back with the program that ran in it last and offers to continue that session or to start fresh.

Closed a window too early? `Ctrl` `Shift` `T` brings the chat back, like a tab in a browser. The last ones are also listed when you open a new terminal.

<p align="center"><img src="docs/images/continue.png" alt="A window after a restart with the buttons Continue the last session and Start fresh" width="620"></p>

### See what changed

One click shows everything that is not committed yet, file by file, without leaving the terminal.

![A sheet over the terminals with three changed files and the diff of the first one](docs/images/changes.png)

### And a few more things

- **One set of rules for Claude and Codex.** Purr notices when `CLAUDE.md` and `AGENTS.md` drift apart and offers to keep the shared part in one file. Every change is backed up, and you can take it back right after.
- **Pictures per project.** Each project gets a small pixel icon. You can pick another one or have one drawn.
- **Split, move, maximize.** Windows are split with a key, dragged to a new place and laid out as a grid, in columns, in rows, or with one large window.
- **Drag files in.** Drop a picture or any other file on a terminal, and its path is in the input. You send it yourself.
- **Read Markdown and look at pictures.** When an agent names a file like `docs/plan.md` or `shot.png`, click it. Purr shows the Markdown formatted, or the picture, next to your terminals. It follows the file while it is still being written.
- **Hide and bring back.** A window can leave the stage while its agent keeps working. The list still shows it, it still calls when it needs you, and it comes back to the same place.
- **English and German.** The language switches at once, running terminals stay untouched.
- **Usable by more people.** Measured contrast, every function by keyboard, an option for screen readers, and Windows high contrast.

## Which programs

| | Claude Code | Codex | OpenCode | Grok |
| --- | --- | --- | --- | --- |
| State and typing guard | yes | yes | yes | yes |
| Approval modes to choose from | four | two | as set in OpenCode | four |
| Continue the last session | yes | yes | yes | yes |
| Take tasks and hints, be stopped and watched | yes | yes | yes | yes |
| Direct other windows | yes | yes | yes | no |
| Tips and usage limits | yes | yes | no | no |

- **Codex:** open `/hooks` in a Codex window once and allow the ten entries. Until then Purr cannot see what Codex is doing and says "State unknown". Codex does not report failed tool calls, so Purr cannot count them.
- **OpenCode:** version 2. If you start it with your own script, for example with a local model, choose that script once. Purr sees nothing of a script that you type by hand.
- **Grok:** it asks once per folder whether you trust it, and at each start it mentions that only the hooks of Purr are loaded. Both are expected.

## Meet Sumi and friends

Sumi is the cat on the icon. She sits in the corner and changes with what happens in your windows.

![Sumi in eight moods: idle, working, watching, with a suggestion, waiting for a decision, pleased, with an error, and asleep](docs/images/sumi-states.png)

If you are not a cat person, there are fourteen others. All of them are drawn pixel by pixel, are gray by default, and can be switched to a little color or to standing still.

![Fifteen pixel figures: Nib the robot, Hauch the ghost, Sumi the cat, Moku the forest spirit, Echo, Kubo the cube, Zett the alien, Frack the penguin, Krümel, Tuk, Kiri the fox, Glim, Luks, Motte the moth and Daru the daruma](docs/images/avatars.png)

## Install

**Windows:** download `Purr-Setup-<version>.exe` from the [releases](https://github.com/mathyvin/purr-terminal/releases) and start it. It is a preview, installs for your user only and needs no administrator rights.

**macOS:** there is no download yet. You build the installer yourself, which takes a few minutes and works for Windows too:

```sh
git clone https://github.com/mathyvin/purr-terminal.git
cd purr-terminal
npm ci
npm run dist:win    # Windows: dist/Purr-Setup-<version>.exe
npm run dist:mac    # macOS: dist/Purr-<version>-arm64.dmg and -x64.dmg (only on a Mac)
```

Or run it straight from the folder with `npm start`.

The installers are not signed yet, so both systems warn once:

- **Windows:** "More info", then "Run anyway".
- **macOS:** open System Settings, Privacy & Security, and allow Purr there.

You need at least one of [Claude Code](https://code.claude.com/docs/en/quickstart), [Codex](https://developers.openai.com/codex/cli), OpenCode or Grok, installed and signed in as usual. Purr does not install them and does not sign in for you.

### First start

A short setup comes once: language, whether Claude Code and Codex are found and signed in, and whether you want tips. You can skip it.

<p align="center"><img src="docs/images/setup.png" alt="Step two of the setup: Claude is ready, Codex is installed but not signed in, with a button to sign in" width="520"></p>

For Codex there is one thing to do by hand: allow the hooks, see [Which programs](#which-programs). OpenCode and Grok are not part of the setup, you pick them when you open a new terminal.

## Shortcuts

On macOS use Cmd in place of Ctrl.

| Keys | What happens |
| --- | --- |
| `Ctrl` `Shift` `A` | Go to the next terminal that needs you |
| `Ctrl` `Shift` `P` | Commands and terminals |
| `Ctrl` `Shift` `S` | New terminal |
| `Ctrl` `Alt` `←` `→` `↑` `↓` | Split in that direction |
| `Ctrl` `Shift` `Enter` | Maximize or restore |
| `Ctrl` `Shift` `H` | Hide terminal, it keeps running |
| `Ctrl` `Shift` `U` | Show the last hidden terminal |
| `Ctrl` `Shift` `X` | Close terminal |
| `Ctrl` `Shift` `T` | Reopen the last closed chat |
| `Ctrl` `Shift` `L` | Observer |
| `Ctrl` `Shift` `B` | Show or hide the sidebar |
| `Ctrl` `Shift` `F` | Focus mode |
| `Ctrl` `+` `-` `0` | Terminal font larger, smaller, back to 14 px |
| `Ctrl` `,` | Settings |

## What Purr reads and sends

- **States** come from the hooks of Claude Code, Codex and Grok, and from a small plugin for OpenCode. They report to a small server inside Purr that only listens on your own computer, with a secret per window.
- **Your settings stay yours.** The hooks are passed along per window when a program starts, nothing is written into the settings of Claude Code, Codex, OpenCode or Grok. The only files of yours that Purr can change are `CLAUDE.md` and `AGENTS.md`, if you let it keep them in step.
- **Purr itself makes no network requests.** There is no telemetry and no update check.
- **Tips and the checks with a call** are off until you switch them on. They go through your own `claude` or `codex`, with your account and your limit. Before a text is sent, keys and passwords that are recognized are removed. The output of the agents and your code are never sent. A check that sends a file (your `CLAUDE.md` or one skill) says so before you start it.
- **Windows that work together** see of each other what you allowed: the task, the last answer and what is on the screen. The program that asked sends it to its own model, like everything else it reads. To notice a standstill, Purr looks at names and times of files in the folder, not at what is in them.
- **Your tasks are not written to disk.** Purr remembers which session a window had, not what you wrote.

## Status

Purr is young. It is built and tested on Windows first. Where it stands:

| | |
| --- | --- |
| Windows 11 | Tested, more than 600 automatic tests, installer tried |
| macOS, Apple silicon | A smoke test of the packaged app passes. Not yet used day to day |
| macOS, Intel | Built, not tried |
| Linux | Not tested |
| Codex | Tried with the real program, also directing Claude Code. Less used than Claude Code |
| OpenCode | Version 2, tried on Windows only |
| Grok | New in 0.5.16, tried with Grok Build 2.0.31 on Windows only |
| Signed installers | Not yet |
| Screen readers | Names and announcements are there, a real screen reader has not been used |

The pictures on this page show made-up demo projects.

## Development

Purr is Electron with xterm.js and node-pty, without a bundler or a framework. How it is built, what every file does and how to run the tests is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

```sh
npm test                     # everything, about ten minutes
npm test -- diagnosis tips   # only some groups
node tools/readme-pictures.mjs   # make the pictures and the film on this page again
```

## Credits and license

Built with [Electron](https://www.electronjs.org/), [xterm.js](https://xtermjs.org/) and [node-pty](https://github.com/microsoft/node-pty). The fonts are [Geist](https://vercel.com/font) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), the line icons are from [Lucide](https://lucide.dev/). Their licenses are in `ui/fonts` and `ui/icons-LICENSE.txt`.

Purr is free software under the [GNU General Public License, version 3 or later](LICENSE).

Purr is an independent project. It is not made or endorsed by Anthropic, OpenAI, xAI or the makers of OpenCode. The names belong to their owners.

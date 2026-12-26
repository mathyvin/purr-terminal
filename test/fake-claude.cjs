/* Stand-in for the claude program in tests. Records its arguments (one JSON line per call, file in FAKE_CLAUDE_OUT) and ends at once. Never talks to anything. */
const fs = require('node:fs');
fs.appendFileSync(process.env.FAKE_CLAUDE_OUT, JSON.stringify({ argv: process.argv.slice(2).filter(x => !x.startsWith('--mcp-config=')), control: process.argv.slice(2).filter(x => x.startsWith('--mcp-config=')), cwd: process.cwd(), hasHookUrl: !!process.env.TERMINAL_HOOK_URL, autoUpdate: process.env.CLAUDE_CODE_PACKAGE_MANAGER_AUTO_UPDATE }) + '\n');

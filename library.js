'use strict';
/* The library of the tips: skills and plugins that are not installed yet but worth knowing. A small list chosen by hand (20.12.2026), not a search on the net:
   it is short enough to go into the call as a whole, so the language of the task does not matter. Only names and one line of our own words, nothing is installed or started here.
   Every entry comes from the official directory of the program: claude-plugins-official (Anthropic) or the curated plugins of OpenAI.
   [name, maker, what it is for]. Without a maker it is made by Anthropic or OpenAI itself. Those come first in the list and are preferred (advice-prompt.js);
   the others are made by the company behind the service and only count for a task about that service.
   Left out: what the program can do by itself (Claude Code has /code-review, /simplify and /loop) and language servers, which need a program of their own. */
const fs = require('node:fs');
const path = require('node:path');

const CLAUDE = [
  ['frontend-design', '', 'design a web page, landing page or interface so that it looks distinctive instead of generic'],
  ['pr-review-toolkit', '', 'look at one side of a pull request in depth: tests, error handling, types, comments'],
  ['feature-dev', '', 'build a larger new feature step by step: explore the code, design it, build it, review it'],
  ['claude-security', '', 'search a whole code base for security holes and fix them'],
  ['security-guidance', '', 'warn about insecure code while it is being written'],
  ['commit-commands', '', 'commit, push and open a pull request in one step'],
  ['claude-md-management', '', 'check, shorten and improve the CLAUDE.md of a project'],
  ['claude-code-setup', '', 'find out which hooks, skills and connections would help in this project'],
  ['skill-creator', '', 'write a new skill, improve one or measure how well it works'],
  ['plugin-dev', '', 'build a plugin for Claude Code'],
  ['hookify', '', 'turn "never do that again" into a hook that prevents it'],
  ['mcp-server-dev', '', 'build an MCP server'],
  ['agent-sdk-dev', '', 'build an app with the Claude Agent SDK'],
  ['playground', '', 'build an interactive HTML page with controls and live preview to try out variants'],
  ['project-artifact', '', 'publish a status page for a project with goals, progress and next steps'],
  ['code-modernization', '', 'move an old code base to modern technology'],
  ['session-report', '', 'show where the tokens of the sessions went'],
  ['math-olympiad', '', 'solve hard competition mathematics with a checked proof'],
  ['playwright', 'Microsoft', 'operate and test a web page in a real browser, click through it, fill in forms, take screenshots'],
  ['chrome-devtools-mcp', 'Google', 'find out why a page is slow or broken, in a live Chrome: performance, network, console'],
  ['modern-web-guidance', 'Google', 'use current web platform features and best practices'],
  ['context7', 'Upstash', 'look up the current documentation of a library or framework'],
  ['github', 'GitHub', 'work with issues, pull requests and repositories on GitHub'],
  ['gitlab', 'GitLab', 'work with merge requests, issues and pipelines on GitLab'],
  ['figma', 'Figma', 'turn a Figma design into code or write into Figma'],
  ['canva', 'Canva', 'create and edit Canva designs'],
  ['adobe-for-creativity', 'Adobe', 'edit pictures and design with the tools of Adobe'],
  ['hyperframes', 'HeyGen', 'make an animated video from HTML: titles, captions, motion graphics'],
  ['vercel', 'Vercel', 'deploy and run a web app on Vercel'],
  ['netlify-skills', 'Netlify', 'deploy and run a web app on Netlify'],
  ['cloudflare', 'Cloudflare', 'build and deploy on Cloudflare Workers'],
  ['supabase', 'Supabase', 'database, sign-in and storage with Supabase'],
  ['firebase', 'Google', 'database, sign-in and functions with Firebase'],
  ['neon', 'Neon', 'Postgres databases at Neon'],
  ['prisma', 'Prisma', 'database schema and migrations with Prisma'],
  ['mongodb', 'MongoDB', 'work with MongoDB'],
  ['redis-development', 'Redis', 'work with Redis: data structures, caching, search'],
  ['stripe', 'Stripe', 'build payments and subscriptions with Stripe'],
  ['shopify-ai-toolkit', 'Shopify', 'build themes and apps for Shopify'],
  ['resend', 'Resend', 'send e-mails from an app with Resend'],
  ['auth0', 'Auth0', 'add sign-in with Auth0 to an app'],
  ['expo', 'Expo', 'build phone apps with Expo and React Native'],
  ['unity', 'Unity', 'develop a game in Unity'],
  ['unreal-engine-skills-for-claude-code', 'Epic Games', 'develop a game in the Unreal Editor'],
  ['huggingface-skills', 'Hugging Face', 'train, test and use open AI models'],
  ['aws-core', 'Amazon', 'build and run things on AWS'],
  ['azure', 'Microsoft', 'build and run things on Azure'],
  ['microsoft-docs', 'Microsoft', 'look up the official documentation for .NET, Windows and Azure'],
  ['terraform', 'HashiCorp', 'describe infrastructure as code with Terraform'],
  ['sentry', 'Sentry', 'look into errors reported in Sentry'],
  ['datadog', 'Datadog', 'read logs and metrics in Datadog'],
  ['posthog', 'PostHog', 'look at usage numbers, feature flags and experiments in PostHog'],
  ['semgrep', 'Semgrep', 'scan code for security holes with Semgrep'],
  ['postman', 'Postman', 'test and document an API with Postman'],
  ['firecrawl', 'Firecrawl', 'read many web pages and turn them into clean text'],
  ['slack', 'Slack', 'search, read and write messages in Slack'],
  ['notion', 'Notion', 'read and write pages in Notion'],
  ['linear', 'Linear', 'work with issues and projects in Linear'],
  ['atlassian', 'Atlassian', 'work with Jira and Confluence']
];
const CODEX = [
  ['build-web-apps', '', 'build a web app or web page: design, components, test in the browser, payments, database'],
  ['build-web-data-visualization', '', 'build charts, maps, dashboards and diagrams for the web'],
  ['product-design', '', 'turn an early product idea into a prototype that others can look at'],
  ['game-studio', '', 'design and build a browser game in 2D or 3D'],
  ['build-ios-apps', '', 'build and debug an iPhone or iPad app'],
  ['build-macos-apps', '', 'build and debug a Mac app'],
  ['test-android-apps', '', 'test an Android app in the emulator'],
  ['codex-security', '', 'search code for security holes'],
  ['github', '', 'look after pull requests and issues, find out why CI fails, publish changes'],
  ['openai-developers', '', 'build with the OpenAI API, the Agents SDK or ChatGPT apps'],
  ['plugin-eval', '', 'check how good a skill or plugin is and what it costs'],
  ['google-drive', '', 'work with Google Docs, Sheets, Slides and Drive'],
  ['gmail', '', 'read, sort and draft mail in Gmail'],
  ['google-calendar', '', 'find free times and manage events in Google Calendar'],
  ['sentry', '', 'look into errors reported in Sentry'],
  ['zotero', '', 'search a Zotero library and insert citations'],
  ['figma', 'Figma', 'turn a Figma design into code or work in Figma'],
  ['canva', 'Canva', 'create and edit Canva designs'],
  ['remotion', 'Remotion', 'make a video with code in Remotion'],
  ['hyperframes', 'HeyGen', 'make an animated video from HTML: titles, captions, motion graphics'],
  ['vercel', 'Vercel', 'deploy and run a web app on Vercel'],
  ['supabase', 'Supabase', 'database, sign-in and storage with Supabase'],
  ['stripe', 'Stripe', 'build payments and subscriptions with Stripe'],
  ['shopify', 'Shopify', 'build and manage a Shopify store'],
  ['circleci', 'CircleCI', 'build, test and deploy with CircleCI'],
  ['coderabbit', 'CodeRabbit', 'have code reviewed by CodeRabbit'],
  ['temporal', 'Temporal', 'build long-running workflows with Temporal'],
  ['posthog', 'PostHog', 'look at usage numbers, feature flags and experiments in PostHog'],
  ['datadog', 'Datadog', 'read logs and metrics in Datadog'],
  ['slack', 'Slack', 'search, read and write messages in Slack'],
  ['notion', 'Notion', 'read and write pages in Notion'],
  ['linear', 'Linear', 'work with issues and projects in Linear'],
  ['atlassian-rovo', 'Atlassian', 'work with Jira and Confluence']
];
const PROGRAMS = {
  /* Claude Code shows what is in the plugin and asks before it installs */
  claude: { list: CLAUDE, maker: 'Anthropic', get: name => `/plugin install ${name}@claude-plugins-official` },
  /* The name of OpenAI's directory differs between accounts, so there is no command that always works: /plugins opens the list, the tip names the plugin */
  codex: { list: CODEX, maker: 'OpenAI', get: () => '/plugins' }
};
const readText = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const readJson = p => { try { return JSON.parse(readText(p)); } catch { return null; } };
const folders = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch { return []; } };

/* Names of the plugins that are already there, switched on or not. Only read. */
function installedPlugins(program, home) {
  if (program === 'claude') { const l = readJson(path.join(home, '.claude', 'plugins', 'installed_plugins.json')); return new Set(Object.keys(l?.plugins && typeof l.plugins === 'object' ? l.plugins : {}).map(k => k.split('@')[0])); }
  const base = path.join(home, '.codex'), cache = path.join(base, 'plugins', 'cache'), out = new Set();
  for (const m of readText(path.join(base, 'config.toml')).matchAll(/^\s*\[plugins\."([^"@\r\n]+)@/gm)) out.add(m[1]);
  for (const market of folders(cache)) for (const name of folders(path.join(cache, market))) out.add(name); /* plugins installed through the account are only found here */
  return out;
}
/* Claude Code keeps a copy of its directory on this PC. A plugin that has left it is not suggested; without the copy the list counts as it is. */
function directoryNames(home) {
  const l = readJson(path.join(home, '.claude', 'plugins', 'marketplaces', 'claude-plugins-official', '.claude-plugin', 'marketplace.json'))?.plugins;
  return Array.isArray(l) && l.length ? new Set(l.map(p => p?.name)) : null;
}
/* What can be suggested for a window: the entries of its program that are neither installed nor there as a skill of the same name. */
function findLibrary({ program = 'claude', home, skills = [] }) {
  const p = PROGRAMS[program]; if (!p || !home) return [];
  const there = installedPlugins(program, home), own = new Set(skills.map(s => s.name)), listed = program === 'claude' ? directoryNames(home) : null;
  return p.list.filter(([name]) => !there.has(name) && !own.has(name) && (!listed || listed.has(name)))
    .map(([name, maker, use]) => ({ id: name, name, description: use, source: 'library', official: !maker, maker: maker || p.maker, program, invoke: p.get(name) }));
}

module.exports = { findLibrary, installedPlugins, PROGRAMS };

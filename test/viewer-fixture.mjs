/* A small project for the viewer: Markdown with everything the viewer turns into elements, a picture, and files that must not be served. Shared by g-viewer.mjs and screenshots-viewer.mjs. */
import { mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
export function makeProject(root) {
  rmSync(root, { recursive: true, force: true }); for (const d of ['docs', 'img']) mkdirSync(root + '/' + d, { recursive: true });
  copyFileSync(new URL('../assets/purr.png', import.meta.url), root + '/img/cat.png');
  writeFileSync(root + '/README.md', `# Weather app

A small app that shows the **weather** for *today* and ~~yesterday~~. See [the plan](docs/plan.md) and https://example.com/docs.

<p align="center"><img src="img/cat.png" alt="The cat" width="120"></p>

## Steps

1. Load the data
2. Draw the chart
   - with \`canvas\`
   - and a legend
3. Ship it

- [x] Login fixed
- [ ] Tests written

| Part | State | Hours |
| --- | :---: | ---: |
| Login | done | 3 |
| Chart | open \\| later | 5 |

> A quote that stays a quote.

\`\`\`js
const html = '<script>alert(1)</script>';
\`\`\`

Inline <b>bold</b> and a <Button> word and \`<div>\` code.

![A picture from the web](https://example.com/x.png)
[A dangerous link](javascript:alert(1))
`);
  writeFileSync(root + '/docs/plan.md', '---\nname: plan\n---\n# Plan\n\nBack to the [README](../README.md).\n');
  writeFileSync(root + '/fake.png', 'this is no picture');
  writeFileSync(root + '/notes.txt', 'plain text');
  writeFileSync(root + '/run.cmd', 'echo hi');
}

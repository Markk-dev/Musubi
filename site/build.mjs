// Builds the website into site/dist. No packages needed. node site/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdown } from './markdown.mjs';
import { home } from './home.mjs';
import { mark } from './icons.mjs';
import { chrome, reports } from './chrome.mjs';
import { loadGraph } from '../bench/load.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(here, 'dist');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const config = JSON.parse(read('site/config.json'));
const version = JSON.parse(read('package.json')).version;
const github = `https://github.com/${config.repo}`;

fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true });
const put = (f, text) => fs.writeFileSync(path.join(dist, f), text);
for (const f of fs.readdirSync(path.join(here, 'src/fonts'))) fs.copyFileSync(path.join(here, 'src/fonts', f), path.join(dist, 'fonts', f));
for (const f of ['style.css', 'apps.css', 'site.js', 'home.js', 'demo.js', 'clawd.js', 'story.js', 'terrain.js', 'terrain-worker.js', 'motion.js', 'frame.css', 'home.css']) fs.copyFileSync(path.join(here, 'src', f), path.join(dist, f));
fs.cpSync(path.join(here, 'src/vendor'), path.join(dist, 'vendor'), { recursive: true });
// The home page runs the same matching code as the tool.
for (const f of ['core', 'check']) put(`${f}.js`, read(`skills/musubi/scripts/${f}.mjs`).replace(/(from '\.\/(?:core|check))\.mjs'/g, "$1.js'"));
const { events, sources } = loadGraph();
put('records.json', JSON.stringify(events));
put('sources.json', JSON.stringify(sources));
put('icon.svg', mark('').replace('<svg class="" viewBox="0 0 100 44"', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -28 100 100"').replace('currentColor', '#f23a2e'));

function page({ file, title, description, body, head = '', script = '' }) {
  const { header, footer } = chrome(file, { github, repo: config.repo, version });
  put(file, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta name="theme-color" content="#000000">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/BricolageGrotesque.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
<link rel="stylesheet" href="frame.css">${head}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${header}
<main id="main">${body}</main>
${footer}
<script src="site.js" defer></script>${script}
</body>
</html>
`);
}

const fix = (md) => md
  .replaceAll('](guide.md)', '](docs.html)')
  .replace(/\]\((usage-audit|benchmarks|live-benchmark)\.md\)/g, ']($1.html)')
  .replaceAll('](../bench/', `](${github}/blob/main/bench/`)
  .replaceAll('Markk-dev/musubi', config.repo)
  .replaceAll('npx getmusubi', `npx ${config.npm}`);
// Shares get a small bar under the number, so a table can be read at a glance.
function bars(html) {
  return html.replace(/<table>.*?<\/table>/gs, (table) => {
    const heads = [...table.matchAll(/<th scope="col">(.*?)<\/th>/g)].map((m) => m[1]);
    const share = (c) => { const m = c.match(/^(\d+(?:\.\d+)?)%$/) || c.match(/^(\d+) of (\d+)$/); return m && (m[2] ? (m[1] / m[2]) * 100 : +m[1]); };
    const rows = [...table.matchAll(/<tr><th scope="row">(.*?)<\/th>(.*?)<\/tr>/g)].map((m) => [m[1], [...m[2].matchAll(/<td>(.*?)<\/td>/g)].map((c) => c[1])]);
    const max = heads.slice(1).map((_, i) => Math.max(100, ...rows.map(([, cells]) => share(cells[i] || '') || 0)));
    const body = rows.map(([name, cells]) => { const us = /Musubi/.test(name); return `<tr${us ? ' class="us"' : ''}><th scope="row">${name}</th>${cells.map((c, i) => { const v = share(c); return v === null ? `<td>${c}</td>` : `<td class="v${us || /Checks on/.test(heads[i + 1]) ? ' cord-v' : ''}" style="--v:${((v / max[i]) * 100).toFixed(1)}%">${c}</td>`; }).join('')}</tr>`; }).join('');
    return table.replace(/<tbody>.*<\/tbody>/s, `<tbody>${body}</tbody>`);
  });
}
function doc({ file, title, description, text, graphs }) {
  const { html, heads } = markdown(fix(text));
  const side = heads.filter((h) => h.level === 2 || h.level === 3).map((h) => `<a class="h${h.level}" href="#${h.id}">${h.text}</a>`).join('');
  const tabs = reports.some(([url]) => url === file)
    ? `<nav class="reports" aria-label="Benchmarks">${reports.map(([url, label]) =>
        `<a href="${url}"${file === url ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`
    : '';
  page({ file, title: `${title} | Musubi`, description, body: `<div class="doc"><aside><nav aria-label="On this page">${side}</nav></aside>
    <details class="contents"><summary>On this page</summary><nav aria-label="Page sections">${side}</nav></details>
    <article class="prose${graphs ? ' short' : ''}">${tabs}${graphs ? bars(html) : html}</article></div>` });
}

page({ file: 'index.html', title: 'Musubi: project memory for coding agents', description: 'A skill for Claude Code, Codex, Cursor, Antigravity and Gemini CLI. It saves your project\'s rules and decisions and brings them back after every compaction.', body: home({ config, version }), head: '<link rel="stylesheet" href="apps.css"><link rel="stylesheet" href="home.css"><script>document.documentElement.classList.add("js")</script>', script: '<script type="module" src="home.js"></script>' });
// One page holds the guide and the reference, so the reference moves down a level.
const reference = read('skills/musubi/references/reference.md').replace(/^## /gm, '### ').replace(/^# .*/m, '## Reference');
doc({ file: 'docs.html', title: 'Documentation', description: 'Install Musubi, save records and use a smaller window.', text: `${read('docs/guide.md')}\n\n${reference}` });
doc({ file: 'benchmarks.html', title: 'Benchmarks', description: 'What was measured, how, and what was not.', text: read('docs/benchmarks.md'), graphs: true });
doc({ file: 'live-benchmark.html', title: 'Live Codex test', description: 'Model-reported token totals, warning recall and code test results on one synthetic JavaScript task.', text: read('docs/live-benchmark.md') });
doc({ file: 'usage-audit.html', title: 'Usage audit', description: 'Where project memory adds tokens, what can save tokens and how to check the difference.', text: read('docs/usage-audit.md') });
doc({ file: 'research.html', title: 'Research', description: 'The papers and projects behind Musubi, and what came out of each.', text: read('docs/research.md') });
doc({ file: 'changelog.html', title: 'Changelog', description: 'What changed in each version of Musubi.', text: read('CHANGELOG.md') });
console.log('built', fs.readdirSync(dist).join(' '));

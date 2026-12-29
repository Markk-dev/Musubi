import { LID, icon, mark } from './icons.mjs';
import { esc } from './markdown.mjs';

const githubLogo = `<svg class="github-mark" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .65a11.6 11.6 0 0 0-3.67 22.6c.58.12.79-.25.79-.55v-2.17c-3.23.7-3.91-1.37-3.91-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.06-.72.08-.71.08-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.79 2.73 1.27 3.39.97.1-.76.41-1.27.74-1.56-2.58-.3-5.29-1.29-5.29-5.73 0-1.27.45-2.3 1.2-3.11-.12-.3-.52-1.48.11-3.08 0 0 .98-.31 3.19 1.19a11 11 0 0 1 5.8 0c2.22-1.5 3.19-1.19 3.19-1.19.64 1.6.24 2.78.12 3.08a4.45 4.45 0 0 1 1.2 3.11c0 4.46-2.73 5.43-5.32 5.72.42.36.79 1.07.79 2.16v3.19c0 .3.21.67.8.55A11.6 11.6 0 0 0 12 .65Z"/></svg>`;

export function command(text) {
  return `<div class="cmd"><code>${esc(text)}</code><button type="button" class="copy" data-copy="${esc(text)}" aria-label="Copy install command">${icon('copy')}${icon('done','ok')}</button></div>`;
}

export const reports = [
  ['benchmarks.html', 'Window simulation', 'Compare five context windows', 'panel'],
  ['live-benchmark.html', 'Live Codex test', 'Check usage after three compactions', 'file'],
  ['usage-audit.html', 'Usage audit', 'See where the tokens go', 'find'],
];

export function chrome(file, { github, repo, version }) {
  const home = file === 'index.html' ? '' : 'index.html';
  const product = [
    [home + '#demo', 'Agent comparison', 'See the same request in four agents', 'panel'],
    [home + '#how', 'How it works', 'Follow a decision through a reset', 'pull'],
    [home + '#playground', 'Memory playground', 'Search a sample project in your browser', 'find'],
    [home + '#install', 'Installation', 'Set up your agent', 'box'],
  ];
  const resources = [
    ['docs.html', 'Documentation', 'Commands and setup guides', 'file'],
    ['research.html', 'Research', 'The ideas behind Musubi', 'find'],
    [home + '#questions', 'FAQ', 'Usage, privacy and limitations', 'more'],
  ];
  const news = ['changelog.html', 'Changelog'];
  const current = (href) => href === file ? ' aria-current="page"' : '';
  const link = ([href, name]) => `<a href="${href}"${current(href)}>${name}</a>`;
  const menu = (name, options) => `<details class="drop"><summary>${name} ${icon('down')}</summary><div>
    ${options.map(([href, label, description, glyph]) => `<a href="${href}"${current(href)}>${icon(glyph)}<span>${label}<small>${description}</small></span></a>`).join('')}
  </div></details>`;
  const header = `<header class="nav"><div class="in">
    <a class="brand" href="index.html">${mark()}Musubi</a>
    <nav aria-label="Main" class="links">${menu('Product', product)}${menu('Benchmarks', reports)}${menu('Resources', resources)}${link(news)}</nav>
    <div class="nav-end"><a class="github" href="${github}">${githubLogo}GitHub</a>
    <a class="btn" href="${home}#install">Get started ${icon('right')}</a></div>
    <details class="menu"><summary aria-label="Menu"><i></i><i></i></summary><nav aria-label="Main, small screen">${LID}<div>${[...product, ...reports, ...resources, news, [github,'GitHub']].map(link).join('')}</div></nav></details>
  </div></header>`;
  const footer = `<footer class="end">
    <div class="wrap">
      <div class="foot-grid"><div><h2>Install Musubi</h2><p>Run this command in your project’s terminal.</p>${command('npx skills add ' + repo)}</div>
        <nav aria-label="Resources"><h3>Resources</h3>${[resources[0],['benchmarks.html','Benchmarks'],reports[1],reports[2],resources[1],resources[2]].map(link).join('')}</nav>
        <nav aria-label="Project"><h3>Project</h3>${[[github,'GitHub'], news, [github+'/issues','Report an issue'],[github+'/blob/main/LICENSE','MIT license']].map(link).join('')}</nav>
      </div>
      <div class="meta"><span>${mark()} Musubi v${version}</span><a href="#main">Back to top ${icon('up')}</a></div>
    </div>
    <div class="signature" aria-hidden="true"><span>Musubi</span></div>
  </footer>`;
  return { header, footer };
}

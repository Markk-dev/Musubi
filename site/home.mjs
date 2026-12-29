// The home page. Everything Musubi says here is made by running its own code.
import fs from 'node:fs';
import { estimateTokens, headline, live, recall, renderKnot } from '../skills/musubi/scripts/core.mjs';
import { loadGraph } from '../bench/load.mjs';
import { facts } from '../bench/report.mjs';
import { command } from './chrome.mjs';
import { gallery } from './gallery.mjs';
import { demo, lights } from './demo.mjs';
import { story } from './story.mjs';
import { MORE, agentIcon, icon } from './icons.mjs';
import { esc, inline } from './markdown.mjs';

const results = JSON.parse(fs.readFileSync(new URL('../bench/results.json', import.meta.url)));
const setup = Object.fromEntries(results.setups.map((s) => [s.id, s]));
const { events, graph, ids, sources } = loadGraph();
const knot = (key) => graph.knots.get(ids[key]);
const K = (n) => `${Math.round(n / 1000)}K`;
const M = (n) => `${Math.round(n / 1e6)}M`;
const all = live(graph);
const topics = [...new Set(all.map((k) => k.cord))].sort();
const plain = (t) => t.replaceAll('`', '');

const copy = (text, label = '') => `<button type="button" class="copy" data-copy="${esc(text)}" aria-label="Copy the command${label ? ` for ${label}` : ''}">${icon('copy')}${icon('done', 'ok')}</button>`;
// Several tabs can share one panel, when only its content changes.
const tab = (panel) => ([id, name], i) => `<button type="button" role="tab" id="t-${id}" aria-controls="${panel || `p-${id}`}" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${name}</button>`;
const tablist = (label, items, cls, panel) => `<div class="${cls}" role="tablist" aria-label="${label}">${items.map(tab(panel)).join('')}</div>`;
const num = (v, d = 0, u = '') => `<b data-n="${v}" data-d="${d}" data-u="${u}">${Number(v).toFixed(d)}${u}</b>`;

/* ---------------------------------------------------------------- demo */

const DEMO = demo({ graph });
const stage = () => `<section class="stage" id="demo" aria-labelledby="demo-h"><h2 id="demo-h" class="vh">The same request with and without Musubi, in four agents</h2>
<div class="lift"><div class="terminal">
<div class="head">${lights}${tablist('Agent', DEMO.tabs, 'rig')}
<div class="player"><button class="restart" type="button" aria-label="Replay the example" title="Replay"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 8a6.8 6.8 0 1 1 1 6M3.5 3v5h5"/></svg></button>
<button type="button" class="keys">Pause the example</button></div></div>
${DEMO.sides}${DEMO.html}
</div></div>
<dl class="gauge">${[['400K window', setup.default], ['100K + Musubi', setup.musubi]].map(([t, s], i) => `<div class="${i ? 'with' : ''}"><dt>${t}</dt><dd><i style="--v:${((s.average / setup.default.average) * 100).toFixed(1)}%"></i>${num(Math.round(s.average / 1000), 0, 'K')}</dd></div>`).join('')}</dl>
<p class="fine">Average context size in a simulated session. The comparison above is scripted. Cards with a red knot show real sample records.</p></section>`;

/* ----------------------------------------------------------- benchmark */

const rate = (s) => (s.full / s.need) * 100;
const cost = (s) => (s.cost / setup.default.cost) * 100;
const NAMES = { million: '1M', default: '400K', medium: '200K', small: '100K', musubi: '100K + Musubi' };
const data = {
  runs: results.setups.map((s) => ({ id: s.id, name: NAMES[s.id], kept: +rate(s).toFixed(1), cost: +cost(s).toFixed(1), sent: Math.round(s.sent / 1e6), packs: s.compactions })),
  trace: { a: setup.default.trace, b: setup.musubi.trace },
};
// Musubi's own colour in the charts: three cords side by side.
const CORD = [[0, '#b51d13'], [6, '#d2261b'], [16, '#fa4438'], [32, '#ff9c91'], [46, '#fa4438'], [76, '#d2261b'], [94, '#b51d13']].map(([at, c]) => `<stop offset="${at}%" stop-color="${c}"/>`).join('');
// The small charts in the tabs, from the same numbers as the big one.
const spark = {
  bars: (get, max) => `<svg class="spark" viewBox="0 0 74 30" preserveAspectRatio="xMinYMid" aria-hidden="true">${results.setups.map((s, i) => { const h = Math.max(1.5, (get(s) / max) * 30); return `<rect class="${s.id === 'musubi' ? 'us' : ''}" x="${i * 15.5}" y="${(30 - h).toFixed(1)}" width="12" height="${h.toFixed(1)}"/>`; }).join('')}</svg>`,
  time: () => { const line = (t) => t.filter((_, i) => !(i % 3)).map((v, i, l) => `${((i / (l.length - 1)) * 74).toFixed(1)},${(29 - (v / 400000) * 28).toFixed(1)}`).join(' '); return `<svg class="spark" viewBox="0 0 74 30" preserveAspectRatio="xMinYMid" aria-hidden="true"><polyline points="${line(setup.default.trace)}"/><polyline class="us" points="${line(setup.musubi.trace)}"/></svg>`; },
};
const VIEWS = [
  ['kept', 'Records kept', `${num(parseFloat(facts.full), 1, '%')}${spark.bars(rate, 100)}`, `How often a needed record was in the window. A 400K window without Musubi: ${facts.fullDefault}.`],
  ['cost', 'Cost', `${num(parseFloat(facts.cheaper), 0, '%')}<small>lower</small>${spark.bars(cost, 250)}`, 'The 400K window is 100%. Cached tokens count a tenth, output counts five times.'],
  ['sent', 'Tokens sent', `${num(parseFloat(facts.fewer), 0, '%')}<small>fewer</small>${spark.bars((s) => s.sent, 9e8)}`, 'Everything sent to the model in 240 requests.'],
  ['time', 'Average window', `${num(Math.round(setup.musubi.average / 1000), 0, 'K')}<small>tokens</small>${spark.time()}`, 'Tokens in the window at each request. Every drop is a compaction.'],
];
const table = () => `<div class="table" tabindex="0"><table><thead><tr><th scope="col">Window</th><th scope="col">Tokens sent</th><th scope="col">Cost</th><th scope="col">Compactions</th><th scope="col">Average window</th><th scope="col">Records kept</th></tr></thead><tbody>
${results.setups.map((s) => `<tr${s.id === 'musubi' ? ' class="us"' : ''}><th scope="row">${s.name}</th><td>${M(s.sent)}</td><td>${cost(s).toFixed(1)}%</td><td>${s.compactions}</td><td>${K(s.average)}</td><td>${rate(s).toFixed(1)}%</td></tr>`).join('')}</tbody></table></div>${MORE}`;
const bench = () => `<section class="bench" id="numbers" aria-labelledby="bench-h"><div class="wrap"><div class="section-intro"><h2 id="bench-h">One session.<br><em>Five windows.</em></h2><p>We simulated 240 requests across a million tokens of work. Change the metric to see how window size affects cost and recall.</p></div>
<svg class="vh" aria-hidden="true"><defs><linearGradient id="cord-v" gradientUnits="userSpaceOnUse" x1="62" x2="66" y1="0" y2="0" spreadMethod="repeat">${CORD}</linearGradient></defs></svg>
<div class="board">${tablist('Measure', VIEWS.map(([id, name, body]) => [`v-${id}`, `<span class="lb">${name}</span>${body}`]), 'metrics', 'p-bench')}
<div class="plot" id="p-bench" role="tabpanel" aria-labelledby="t-v-kept" tabindex="0" data-runs="${esc(JSON.stringify(data.runs))}" data-a="${data.trace.a.join()}" data-b="${data.trace.b.join()}"></div>
<div class="caps">${VIEWS.map(([id, , , cap], i) => `<p data-cap="${id}"${i ? ' hidden' : ''}>${cap}</p>`).join('')}</div>
<a class="hang" href="benchmarks.html">How it was measured ${icon('right')}</a></div>
<details class="data" open><summary>Show the table</summary><div>${table()}<p>A smaller window accounts for most of the savings. At the same 100K window, Musubi added ${facts.over} to simulated cost and made more records available. See the <a href="live-benchmark.html">separate live Codex test</a> for model-reported token counts.</p></div></details></div></section>`;

/* -------------------------------------------------------------- depths */

const now = knot('sse');
const said = recall(graph, 'why do we stream over SSE?', { sourceOf: (id) => sources[id] }).quotes.find((q) => q.knot.id === now.id).said.join(' ');
const why = said.match(/On staging[^.]*\./)[0];
const DEPTHS = [
  ['index', 'Index', `${now.id} ${now.cord}`, `${now.id} ${now.cord}`, 'Its name'],
  ['line', 'Line', headline(now.text), `${now.id} ${headline(now.text)}`, 'In every window'],
  ['record', 'Record', plain(now.text), renderKnot(now), 'When a request matches'],
  ['source', 'Source', plain(why), sources[now.id], 'When you ask why'],
].map(([id, name, words, raw, when]) => ({ id, name, words, when, tokens: estimateTokens(raw) }));
const most = DEPTHS.at(-1).tokens;
// The four steps play by themselves. Without a script, or without motion, they are a list.
const depths = () => `<section class="depths" aria-labelledby="depth-h"><div class="wrap"><div class="section-intro"><h2 id="depth-h">One record.<br><em>Four levels of detail.</em></h2><p>Start with a short reference. When a question needs more context, Musubi can pull in the decision or the message behind it.</p></div>
<div class="board whole"><button type="button" class="keys">Pause the four depths</button><ol class="metrics four" aria-hidden="true">${DEPTHS.map((d) => `<li><span class="lb">${d.name}</span><small>${d.when}</small></li>`).join('')}</ol>
<div class="deep"><div class="words">${DEPTHS.map((d) => `<div data-depth="${d.id}" data-tokens="${d.tokens}"><h3>${d.name}, ${d.tokens} tokens</h3><p>${esc(d.words)}</p></div>`).join('')}</div>
<div class="count"><div class="cells" aria-hidden="true">${Array.from({ length: most }, (_, i) => `<i${i < DEPTHS[0].tokens ? ' class="on"' : ''}></i>`).join('')}</div><p aria-hidden="true">${num(DEPTHS[0].tokens)} tokens</p></div></div></div></div></section>`;

/* ----------------------------------------------------------------- ask */

const TRIES = ['why did we turn down Algolia?', 'who can approve a refund?', 'photos show up sideways'];
const ask = () => `<section id="playground" class="query dark" aria-labelledby="ask-h"><div class="wrap"><div class="question"><div><h2 id="ask-h">Ask the memory.</h2><p class="explain">Search ${all.length} sample records locally. Try a question or pick a topic on the map.</p>
<form id="ask"><label class="vh" for="q">Your request</label><input id="q" name="q" autocomplete="off" maxlength="300" value="${esc(TRIES[0])}"></form>
<div class="chips" role="group" aria-label="Examples">${TRIES.map((t) => `<button type="button">${t}</button>`).join('')}</div></div>
<div id="result" aria-live="polite"><p class="answer">Loading the records</p></div></div>
<div class="map" role="group" aria-label="${all.length} records in ${topics.length} topics">${topics.map((t) => `<div><span>${t}</span><p>${all.filter((k) => k.cord === t).map((k) => `<button type="button" tabindex="-1" data-id="${k.id}" aria-label="${esc(headline(k.text))}"></button>`).join('')}</p></div>`).join('')}</div></div></section>`;

/* ------------------------------------------------------------ research */

const PAPERS = [['DeepSeek V4', 'https://arxiv.org/abs/2606.19348'], ['Engram', 'https://arxiv.org/abs/2601.07372'], ['QwenLong-CPRS', 'https://arxiv.org/abs/2505.18092'], ['MiniMax Sparse Attention', 'https://arxiv.org/abs/2606.13392']];
const research = () => `<section class="papers" aria-labelledby="pap-h"><div class="wrap"><h2 id="pap-h"><a href="research.html">Research notes</a></h2><ul>${PAPERS.map(([n, u]) => `<li><a href="${u}">${n}${icon('out')}</a></li>`).join('')}</ul></div></section>`;

/* ------------------------------------------------------------- install */

function install(config) {
  const add = `npx skills add ${config.repo}`;
  const AG = [
    ['claude', 'Claude Code'], ['codex', 'Codex', ['›', '/hooks']], ['cursor', 'Cursor'],
    ['antigravity', 'Antigravity'], ['gemini', 'Gemini CLI'], ['other', 'Other agents'],
  ];
  const line = (sign, c, n) => `<li><span aria-hidden="true">${sign}</span><code>${esc(c)}</code>${copy(c, n)}</li>`;
  return `<section class="install" id="install" aria-labelledby="in-h"><div class="wrap"><div><h2 id="in-h">Choose your<br><em>coding agent.</em></h2><p>Run the setup in your project folder. Use Node 22.20 or newer for the skills installer.</p><a href="docs.html">Read the docs ${icon('right')}</a></div>
<div class="kit">${tablist('Agent', AG.map(([id, n]) => [`i-${id}`, `${agentIcon(id)}<span class="nm"><span>${n}</span></span>`]), 'agents')}
<div class="shell">${AG.map(([id, n, last], i) => `<ul role="tabpanel" id="p-i-${id}" aria-labelledby="t-i-${id}"${i ? ' hidden' : ''}>${line('$', add, n)}${line('$', `npx github:${config.repo} init --agent ${id}`, n)}${last ? line(last[0], last[1], n) : ''}${id === 'antigravity' ? `<li class="test-agent"><a href="docs.html#test-antigravity">Test memory in a new chat ${icon('right')}</a></li>` : ''}</ul>`).join('')}</div></div></div></section>`;
}
const FAQ = [
  ['Does it reduce token usage?', `It depends on your workflow. A smaller context window and shorter logs can cut repeated input. At the same window size, memory alone added ${facts.over} to the simulated cost.`],
  ['Does it make answers better?', 'In a live Codex test, both versions passed all 27 final code checks. Filtering repetitive logs also helped recover a missing warning ID after three native compactions. One task cannot establish a general improvement.'],
  ['Where does the memory live?', 'Musubi writes to `.musubi/` in your project. It makes no network requests. The records your agent includes in a prompt go to its model provider.'],
  ['Can I correct a decision?', 'Yes. Save a replacement with `--replaces` and the old record ID. Musubi keeps the history and prioritizes the new record.'],
  ['What happens when I switch agents?', 'Agents in the same project can share the records. Hook support varies. Antigravity reads the project rules in `AGENTS.md`. Save important decisions explicitly.'],
];

export { TRIES };
export function home({ config, version }) {
  return `<div class="top dark">
<section class="hero">
<div class="landscape" aria-hidden="true"><canvas class="terrain"></canvas></div>
<div class="hero-body">
<a href="changelog.html" class="release"><span><i></i>v${version}</span> What’s new ${icon('shut')}</a>
<h1><span>Small window.</span> <span>Long memory<b>.</b></span></h1>
<p>Musubi keeps your coding agent’s rules, decisions, and fixes in memory across context resets.</p>
<div class="act">${command('npx skills add ' + config.repo)}</div>
</div>
</section>
${stage()}</div>
${gallery()}
${story({ graph, events, ids })}
${bench()}
${depths()}
${ask()}
${research()}
${install(config)}
<section class="faq" id="questions" aria-labelledby="faq-h"><div class="wrap"><h2 id="faq-h">Common<br><em>questions.</em></h2><div>${FAQ.map(([q, a]) => `<details><summary>${q}${icon('plus')}</summary><div><p>${inline(a)}</p></div></details>`).join('')}</div></div></section>`;
}

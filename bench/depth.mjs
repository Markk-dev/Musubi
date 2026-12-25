// Does the added text go deep enough? node bench/depth.mjs [dev|final] [--misses]
import { activate, buildIndex, estimateTokens, live, recall, renderAnchor, renderPull } from '../skills/musubi/scripts/core.mjs';
import { BROAD, DETAIL } from './detail.mjs';
import { PROBES } from './memory.mjs';
import { loadGraph } from './load.mjs';

const now = '2026-12-20';
export function depth(set, opts = {}) {
  const { graph, ids, sources } = opts.loaded || loadGraph();
  const index = buildIndex(graph);
  const seen = renderAnchor(graph).ids;
  const flat = (q) => { const r = activate(graph, q, { index, seen, now }); return renderPull(r.chosen); };
  const deep = (q) => recall(graph, q, { index, seen, now, sourceOf: (id) => sources[id], ...opts });
  const out = { details: DETAIL[set].length, found: 0, foundFlat: 0, tokens: 0, tokensFlat: 0, misses: [], broad: BROAD[set].length, topic: 0, topicFlat: 0, topicTokens: 0, topicTokensFlat: 0, work: 0, workFlat: 0, message: 0 };
  for (const [q, key, words] of DETAIL[set]) {
    const a = flat(q);
    const b = deep(q);
    if (a.includes(words)) out.foundFlat++;
    if (b.text.includes(words)) out.found++;
    else out.misses.push(`${q} [${b.task}] wants "${words}"\n${b.text}`);
    for (const x of b.quotes) for (const s of x.said) if (!sources[x.knot.id].includes(s)) throw new Error(`not word for word: ${s}`);
    out.tokens += b.tokens;
    out.tokensFlat += estimateTokens(a);
    out.message += estimateTokens(sources[ids[key]]);
  }
  for (const [q, cord] of BROAD[set]) {
    const all = live(graph).filter((k) => k.cord === cord);
    const has = (t) => all.filter((k) => seen.includes(k.id) || t.includes(k.text)).length / all.length;
    const a = flat(q);
    const b = deep(q);
    out.topicFlat += has(a);
    out.topic += has(b.text);
    out.topicTokensFlat += estimateTokens(a);
    out.topicTokens += b.tokens;
    if (has(b.text) < 1) out.misses.push(`${q} [${b.task}] ${b.cords} ${has(b.text).toFixed(2)}`);
  }
  // Ordinary requests must not get more expensive.
  const asks = set === 'dev' ? [...PROBES.dev, ...PROBES.held] : PROBES.final;
  for (const [q] of asks) {
    out.workFlat += estimateTokens(flat(q)) / asks.length;
    out.work += deep(q).tokens / asks.length;
  }
  const quiet = set === 'dev' ? [...PROBES.none, ...PROBES.noneHeld] : PROBES.noneFinal;
  out.quiet = quiet.length;
  out.quietFlat = quiet.filter((q) => flat(q)).length;
  out.quietDeep = quiet.filter((q) => deep(q).text).length;
  for (const k of ['tokens', 'tokensFlat', 'message']) out[k] = Math.round(out[k] / out.details);
  for (const k of ['topicTokens', 'topicTokensFlat']) out[k] = Math.round(out[k] / out.broad);
  for (const k of ['topic', 'topicFlat']) out[k] /= out.broad;
  return out;
}
if (process.argv[1]?.endsWith('depth.mjs')) {
  const { misses, ...r } = depth(process.argv[2] || 'dev');
  console.log(r);
  if (process.argv.includes('--misses')) for (const m of misses) console.log('\n' + m);
}

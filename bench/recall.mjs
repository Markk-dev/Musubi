// Does the right record reach the window? node bench/recall.mjs [tune|final] [--misses]
import { DEFAULTS, recall, buildIndex, estimateTokens, renderAnchor } from '../skills/musubi/scripts/core.mjs';
import { PROBES } from './memory.mjs';
import { loadGraph } from './load.mjs';

const SETS = { dev: ['dev'], held: ['held'], tune: ['dev', 'held'], final: ['final'] };
const QUIET = { dev: ['none'], held: ['noneHeld'], tune: ['none', 'noneHeld'], final: ['noneFinal'] };

export function score(set, opts = {}) {
  const { graph, ids, sources } = opts.loaded || loadGraph();
  const index = buildIndex(graph);
  const now = '2026-12-20';
  const ask = (query) => recall(graph, query, { ...opts, index, now, sourceOf: (id) => sources[id], seen: opts.cold ? [] : anchor });
  const a = renderAnchor(graph, { ...DEFAULTS, ...opts });
  const anchor = new Set(a.ids);
  const short = new Set(a.short);
  const asked = SETS[set].flatMap((s) => PROBES[s]);
  const misses = [];
  let hit = 0, first = 0, tokens = 0, want = 0, onHand = 0, headed = 0, notes = 0;
  for (const [q, keys] of asked) {
    const { chosen, ranked, quotes, lines, tokens: t } = ask(q);
    const got = [...new Set([...chosen, ...quotes].map((c) => c.knot.id))];
    tokens += t;
    notes += got.length;
    for (const key of keys) {
      want++;
      const have = anchor.has(ids[key]);
      const ok = got.includes(ids[key]);
      if (ok) hit++;
      if (ok || have) onHand++;
      if (ok || have || short.has(ids[key]) || lines.some((k) => k.id === ids[key])) headed++;
      if (got[0] === ids[key]) first++;
      if (!ok && !have) misses.push({ q, key, rank: ranked.findIndex((r) => r.knot.id === ids[key]) + 1, match: ranked.find((r) => r.knot.id === ids[key])?.match, inAnchor: anchor.has(ids[key]) });
    }
  }
  let noise = 0, noisy = 0;
  const quiet = QUIET[set].flatMap((s) => PROBES[s]);
  const loud = [];
  for (const q of quiet) {
    const r = ask(q);
    noise += r.tokens;
    if (r.text) noisy++, loud.push(q + '  <- ' + (r.chosen[0]?.why.join('; ') || r.task));
  }
  const n = asked.length;
  return { set, probes: n, want, hit, onHand, first, recall: hit / want, fullText: onHand / want, atLeastHeadline: headed / want, anchorTokens: estimateTokens(a.text), tokensPerPrompt: tokens / n, notesPerPrompt: notes / n, quietPrompts: quiet.length, quietWithNotes: noisy, quietTokens: noise / quiet.length, misses, loud };
}

if (process.argv[1]?.endsWith('recall.mjs')) {
  const set = process.argv[2] || 'tune';
  const { misses, loud, ...r } = score(set);
  console.log(r);
  if (process.argv.includes('--misses')) for (const l of loud) console.log('  noise:', l);
  if (process.argv.includes('--misses')) for (const m of misses) console.log(`  ${m.key.padEnd(10)} rank ${String(m.rank).padStart(3)} match ${(m.match ?? 0).toFixed(2)} ${m.inAnchor ? '(in anchor) ' : ''}${m.q}`);
}

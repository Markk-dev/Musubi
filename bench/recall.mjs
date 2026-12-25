// Does the right record reach the window? node bench/recall.mjs [tune|final] [--misses]
import { DEFAULTS, activate, buildIndex, estimateTokens, renderAnchor } from '../skills/musubi/scripts/core.mjs';
import { PROBES } from './memory.mjs';
import { loadGraph } from './load.mjs';

const SETS = { dev: ['dev'], held: ['held'], tune: ['dev', 'held'], final: ['final'] };
const QUIET = { dev: ['none'], held: ['noneHeld'], tune: ['none', 'noneHeld'], final: ['noneFinal'] };

export function score(set, opts = {}) {
  const { graph, ids } = opts.loaded || loadGraph();
  const index = buildIndex(graph);
  const now = '2026-12-20';
  const a = renderAnchor(graph, { ...DEFAULTS, ...opts });
  const anchor = new Set(a.ids);
  const short = new Set(a.short);
  const asked = SETS[set].flatMap((s) => PROBES[s]);
  const misses = [];
  let hit = 0, first = 0, tokens = 0, want = 0, onHand = 0, headed = 0, notes = 0;
  for (const [q, keys] of asked) {
    const { chosen, ranked, tokens: t } = activate(graph, q, { ...opts, index, now, seen: opts.cold ? [] : anchor });
    const got = chosen.map((c) => c.knot.id);
    tokens += t;
    notes += got.length;
    for (const key of keys) {
      want++;
      const have = anchor.has(ids[key]);
      const ok = got.includes(ids[key]);
      if (ok) hit++;
      if (ok || have) onHand++;
      if (ok || have || short.has(ids[key])) headed++;
      if (got[0] === ids[key]) first++;
      if (!ok && !have) misses.push({ q, key, rank: ranked.findIndex((r) => r.knot.id === ids[key]) + 1, match: ranked.find((r) => r.knot.id === ids[key])?.match, inAnchor: anchor.has(ids[key]) });
    }
  }
  let noise = 0, noisy = 0;
  const quiet = QUIET[set].flatMap((s) => PROBES[s]);
  const loud = [];
  for (const q of quiet) {
    const r = activate(graph, q, { ...opts, index, now, seen: opts.cold ? [] : anchor });
    noise += r.tokens;
    if (r.chosen.length) noisy++, loud.push(q + '  <- ' + r.chosen[0].why.join('; '));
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

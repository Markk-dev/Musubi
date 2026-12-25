// Picks the matching settings on the "dev" and "held" questions. The "final" ones
// are never read here. node bench/tune.mjs
import { score } from './recall.mjs';
const grid = { tau: [5, 6, 7, 8.5], group: [0.4, 0.55, 0.7], plain: [0.3, 0.45, 0.6], near: [0.45, 0.55, 0.65], gate: [0.2, 0.24, 0.27, 0.3, 0.34], pullMax: [4, 5, 6] };
// Pass one tau to run a quarter of the grid, so four can run side by side.
if (process.argv[2]) grid.tau = [Number(process.argv[2])];
// A missed record costs far more than a few extra tokens.
const value = (r) => r.fullText * 100 + r.recall * 20 - r.tokensPerPrompt * 0.09 - r.quietTokens * 0.35;
const runs = [];
const walk = (names, pick) => {
  if (!names.length) {
    const { gate, pullMax, ...fit } = pick;
    const r = score('tune', { fit, gate, pullMax });
    runs.push({ v: value(r), pick, r });
    return;
  }
  for (const x of grid[names[0]]) walk(names.slice(1), { ...pick, [names[0]]: x });
};
walk(Object.keys(grid), {});
runs.sort((a, b) => b.v - a.v);
console.log(`${runs.length} settings tried`);
for (const { v, pick, r } of runs.slice(0, 8)) console.log(v.toFixed(2), JSON.stringify(pick), `full text ${(r.fullText * 100).toFixed(1)}% recall ${(r.recall * 100).toFixed(1)}% tokens ${r.tokensPerPrompt.toFixed(0)} quiet ${r.quietWithNotes}/${r.quietPrompts}`);

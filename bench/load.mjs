import { buildGraph, extractKeys } from '../skills/musubi/scripts/core.mjs';
import { RECORDS, REPLACED } from './memory.mjs';
import { message, others } from './detail.mjs';
const A = '0123456789bcdfghjkmnpqrstvwxyz';
// Fixed ids and dates, so every run sees the same log.
// extra: this many records of unrelated work, mixed in between.
export function loadGraph(extra = 0) {
  const noise = others(extra);
  const ids = {};
  const used = new Set();
  const idOf = (n) => {
    for (let k = n; ; k += 7919) {
      const id = make(k);
      if (!used.has(id)) return used.add(id), id;
    }
  };
  const make = (n) => {
    let x = (n + 1) * 2654435761;
    let id = '';
    for (let i = 0; i < 4; i++) {
      x = Math.imul((x ^ (x >>> 15)) >>> 0, 2246822519) >>> 0;
      id += A[x % A.length];
    }
    return 'k' + (/\d/.test(id) ? id : (n % 10) + id.slice(1));
  };
  const events = [];
  let n = 0;
  const step = (864e5 * 1.2 * 113) / (113 + extra);
  const at = (i) => new Date(Date.UTC(2026, 6, 1) + i * step).toISOString();
  const sources = {};
  const mix = () => {
    const left = Object.keys(RECORDS).length - Object.keys(ids).length;
    for (const [type, cord, text] of noise.splice(0, Math.ceil(noise.length / Math.max(1, left)))) events.push({ e: 'tie', id: idOf(n), at: at(n++), type, cord, text, keys: extractKeys(text), links: [] });
  };
  const replaces = {};
  for (const [type, cord, text, by] of REPLACED) {
    const id = idOf(n);
    events.push({ e: 'tie', id, at: at(n++), type, cord, text, keys: extractKeys(text), links: [] });
    (replaces[by] ||= []).push(['replaces', id]);
  }
  for (const [key, [type, cord, text, l = {}]] of Object.entries(RECORDS)) {
    mix();
    const id = (ids[key] = idOf(n));
    if (message(key)) sources[id] = message(key);
    events.push({ e: 'tie', id, at: at(n++), type, cord, text, keys: extractKeys(text), links: [...(replaces[key] || []), ...Object.entries(l).map(([rel, to]) => [rel, ids[to]])] });
  }
  return { events, ids, sources, graph: buildGraph(events) };
}

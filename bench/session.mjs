// One long working session, replayed under different window settings.
//   node bench/session.mjs [--write] [--sensitivity]
//
// The session is generated: 240 requests from the user and a million tokens of
// new text (prompts, replies, tool output). No model runs here. What is counted
// is what gets sent, and which project records are in the window when a request
// needs them. Musubi's own text comes from the real code.
import fs from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DEFAULTS, buildGraph, estimateTokens, live, recall, renderAnchor, renderCompactBrief, renderKnot, renderReplay } from '../skills/musubi/scripts/core.mjs';
import { HOW, LATER } from '../skills/musubi/scripts/hooks.mjs';
import { truth } from './truth.mjs';
import { PROBES } from './memory.mjs';
import { loadGraph } from './load.mjs';
import { score } from './recall.mjs';
import { depth } from './depth.mjs';

export const ASSUME = {
  requests: 240,
  work: 1_000_000, // tokens of new text over the session
  system: 20_000, // system prompt and tool definitions, the same for all
  margin: 33_000, // fixed reserve for this simulation
  summary: 3_000, // a compaction summary, the same with and without Musubi
  reread: 8_000, // files the agent opens again after each compaction
  read: 0.1, // price of a cached input token, next to a fresh one
  write: 1.25, // price of writing a token to the cache
  output: 5, // price of an output token
  how: estimateTokens(HOW), // the line that tells the agent how to save a record
  later: estimateTokens(LATER), // after a compaction: records count more than the summary
};
const SETUPS = [
  { id: 'million', name: '1M window', window: 1_000_000 },
  { id: 'default', name: '400K window', window: 400_000 },
  { id: 'medium', name: '200K window', window: 200_000 },
  { id: 'small', name: '100K window', window: 100_000 },
  { id: 'musubi', name: '100K window with Musubi', window: 100_000, musubi: true },
];

export function makeSession(seed = 7) {
  let x = seed;
  const rnd = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const T = ASSUME.requests;
  const { events, ids, sources } = loadGraph();
  // Records are made during the first three quarters of the session.
  const made = Array.from({ length: T }, () => []);
  const born = new Map();
  events.forEach((e, i) => {
    const t = Math.floor((i / events.length) * T * 0.75);
    born.set(e.id, t);
    made[t].push(e);
  });
  // Each question comes at a random moment after its record was made.
  const asked = new Array(T).fill(null);
  for (const [q, keys] of [...PROBES.dev, ...PROBES.held, ...PROBES.final].sort(() => rnd() - 0.5)) {
    const from = Math.max(...keys.map((k) => born.get(ids[k]))) + 1;
    let t = from + Math.floor(rnd() * (T - from));
    for (let i = 0; i < T && asked[t]; i++) t = t + 1 < T ? t + 1 : from;
    if (!asked[t]) asked[t] = { q, need: keys.map((k) => ids[k]) };
  }
  const small = [...PROBES.none, ...PROBES.noneHeld, ...PROBES.noneFinal];
  // Every request takes several steps. Tool output has a long tail, as in real work.
  const tasks = asked.map((a, t) => ({
    prompt: a?.q || small[t % small.length], need: a?.need || [], made: made[t],
    steps: Array.from({ length: 3 + Math.floor(rnd() * 7) }, () => ({ out: 60 + Math.floor(rnd() * 160), result: Math.exp(6 + 1.1 * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd())) })),
    reply: 150 + Math.floor(rnd() * 400),
  }));
  const fixed = tasks.reduce((n, t) => n + estimateTokens(t.prompt) + t.reply + t.steps.reduce((m, s) => m + s.out, 0), 0);
  const loose = tasks.reduce((n, t) => n + t.steps.reduce((m, s) => m + s.result, 0), 0);
  for (const t of tasks) for (const s of t.steps) s.result = Math.round((s.result * (ASSUME.work - fixed)) / loose);
  return { tasks, events, sources };
}

export function replay(session, setup) {
  const A = ASSUME;
  const r = { id: setup.id, name: setup.name, window: setup.window, calls: 0, sent: 0, fresh: 0, cached: 0, output: 0, compactions: 0, peak: 0, own: 0, brief: 0, again: 0, full: 0, line: 0, need: 0, trace: [] };
  const events = [];
  let graph = buildGraph(events);
  let has = new Set(); // records in the window in full
  let short = new Set(); // records in the window as one short line
  let deep = new Set(); // records whose source was quoted in this window
  let at = new Map(); // how full the window was when a record was last shown
  let size = A.system;
  let unread = A.system; // tokens not in the cache yet
  const prompts = [];
  const add = (n) => ((size += n), (unread += n));
  const open = (after) => {
    if (!setup.musubi) return;
    const a = renderAnchor(graph, { anchorTokens: setup.cap ?? DEFAULTS.anchorTokens });
    has = new Set(a.ids);
    short = new Set(a.short);
    at = new Map(a.ids.map((id) => [id, size]));
    const anchor = [a.text, after ? LATER + ' ' + HOW : HOW].filter(Boolean).join('\n\n');
    const work = after ? renderReplay({ first: prompts[0], prompts: prompts.slice(-6), files: ['src/server/routes/bookings.ts', 'src/lib/schemas/booking.ts'], reply: 'x '.repeat(300) }) : '';
    const n = estimateTokens(anchor) + estimateTokens(work);
    r.own += n;
    add(n);
  };
  const call = (out) => {
    r.calls++;
    r.sent += size;
    r.cached += size - unread;
    r.fresh += unread;
    r.output += out;
    r.peak = Math.max(r.peak, size);
    r.trace.push(size);
    unread = 0;
    add(out);
  };
  const room = () => {
    if (size < setup.window - A.margin) return;
    if (setup.musubi && !setup.local) {
      const n = estimateTokens(renderCompactBrief(graph));
      r.brief += n;
      r.own += n;
      add(n);
    }
    if (!setup.local) call(A.summary); // the host reads the full window
    r.compactions++;
    size = A.system;
    unread = setup.cold ? A.system : 0; // test losing the system cache on fresh threads
    has = new Set();
    short = new Set();
    deep = new Set();
    // Sensitivity only. Charge a local handoff its full budget plus the
    // regular anchor and replay. Give it no additional recall credit.
    add(setup.local || A.summary);
    open(true);
    call(150); // one more round trip to open those files
    add(A.reread);
  };
  open(false);
  for (const t of session.tasks) {
    room();
    add(estimateTokens(t.prompt));
    prompts.push(t.prompt);
    if (setup.musubi) {
      const got = recall(graph, t.prompt, { seen: has, deep, now: '2026-12-20', sourceOf: (id) => session.sources[id], far: (id) => size - (at.get(id) ?? size) > DEFAULTS.farTokens });
      for (const c of got.chosen) has.add(c.knot.id);
      for (const k of got.lines) short.add(k.id);
      for (const c of got.quotes) has.add(c.knot.id), deep.add(c.knot.id);
      for (const k of [...got.chosen.map((c) => c.knot), ...got.quotes.map((c) => c.knot), ...(got.back || [])]) at.set(k.id, size);
      r.again += got.back?.length || 0;
      const n = got.tokens;
      r.own += n;
      add(n);
    }
    // Count just before the first model call for this request.
    for (const id of t.need) {
      r.need++;
      if (has.has(id)) r.full++;
      if (has.has(id) || short.has(id)) r.line++;
    }
    for (const s of t.steps) {
      call(s.out);
      add(s.result);
      room();
    }
    // What was decided is said in the reply. With Musubi it is also a save line.
    let extra = 0;
    for (const e of t.made) {
      events.push(e);
      has.add(e.id);
      at.set(e.id, size);
      if (setup.musubi) extra += estimateTokens(renderKnot({ ...e, links: [] })) + 4;
    }
    if (t.made.length) graph = buildGraph(events);
    r.own += extra;
    call(t.reply + extra);
  }
  r.cost = r.cached * A.read + r.fresh * A.write + r.output * A.output;
  r.average = Math.round(r.sent / r.calls);
  return r;
}

const pct = (n) => `${(n * 100).toFixed(1)}%`;
const mil = (n) => `${(n / 1e6).toFixed(2)}M`;
const seeded = (i) => {
  const s = makeSession(100 + i * 37);
  const [d, a, b] = ['default', 'small', 'musubi'].map((id) => replay(s, SETUPS.find((x) => x.id === id)));
  return { cost: b.cost / d.cost, sent: b.sent / d.sent, over: b.cost / a.cost, full: b.full / b.need, small: a.full / a.need, base: d.full / d.need };
};
if (!isMainThread && Array.isArray(workerData)) {
  parentPort.postMessage(workerData.map(seeded));
  process.exit();
}
// The same with other random sessions, to see how much depends on the draw.
// Four threads share the twelve sessions.
const others = Promise.all([0, 1, 2, 3].map((w) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: [w, w + 4, w + 8] }).once('message', ok).once('error', no))));

const session = makeSession();
const rows = SETUPS.map((s) => replay(session, s));
const base = rows.find((r) => r.id === 'default');
for (const r of rows) console.log(r.name.padEnd(24), `sent ${mil(r.sent).padStart(8)}  weighted ${mil(r.cost).padStart(7)} (${pct(r.cost / base.cost)})  average window ${String(Math.round(r.average / 1000)).padStart(3)}K  compactions ${String(r.compactions).padStart(2)}  record in full ${pct(r.full / r.need)}, at least a line ${pct(r.line / r.need)}  own text ${r.own}`);

const spread = (await others).flat();
const range = (k) => [Math.min(...spread.map((s) => s[k])), Math.max(...spread.map((s) => s[k]))];
const ranges = Object.fromEntries(['cost', 'sent', 'over', 'full', 'small', 'base'].map((k) => [k, range(k)]));
console.log('over 12 other sessions, lowest and highest:', Object.entries(ranges).map(([k, v]) => `${k} ${v.map(pct).join(' to ')}`).join('; '));

if (process.argv.includes('--sensitivity')) {
  const plain = rows.find((r) => r.id === 'small');
  const memory = SETUPS.find((s) => s.id === 'musubi');
  console.log('100K sensitivity vs 100K alone. Local assumes a 1K handoff instead of a model summary, same rereads.');
  for (const variant of [{ cap: 2000 }, { cap: 800 }, { cap: 0 }, { local: 1000 }, { local: 1000, cold: true }]) {
    const r = replay(session, { ...memory, ...variant });
    console.log(JSON.stringify(variant), 'weighted change', ((r.cost / plain.cost - 1) * 100).toFixed(2) + '%',
      'full', r.full + '/' + r.need, 'resets', r.compactions, 'sent', r.sent, 'output', r.output);
  }
}

if (process.argv.includes('--write')) {
  // The chart needs a few hundred points, not every call.
  const thin = (t, n = 240) => Array.from({ length: n }, (_, i) => Math.max(...t.slice(Math.floor((i * t.length) / n), Math.max(Math.floor((i * t.length) / n) + 1, Math.floor(((i + 1) * t.length) / n)))));
  const { misses, loud, ...final } = score('final');
  const { misses: m2, loud: l2, ...tune } = score('tune');
  const { misses: m3, ...deepFinal } = depth('final');
  const { misses: m4, ...deepDev } = depth('dev');
  // The same questions with many records of unrelated work on file.
  const scale = [0, 1000, 3000].map((n) => {
    const loaded = loadGraph(n);
    const r = score('final', { loaded });
    const d = depth('final', { loaded });
    return { records: live(loaded.graph).length, full: r.fullText, line: r.atLeastHeadline, anchor: r.anchorTokens, perPrompt: r.tokensPerPrompt, found: d.found, details: d.details, topic: d.topic };
  });
  const [dev, last] = [await truth('dev'), await truth('final')].map(({ misses, ...r }) => r);
  const out = { made: new Date().toISOString().slice(0, 10), assume: ASSUME, setups: rows.map((r) => ({ ...r, trace: thin(r.trace) })), ranges, recall: { final, tune, missed: misses.map((m) => m.q) }, depth: { final: deepFinal, dev: deepDev, missed: m3.map((m) => m.split(' [')[0]) }, scale, truth: { dev, final: last } };
  fs.writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(out) + '\n');
  console.log('wrote bench/results.json');
}

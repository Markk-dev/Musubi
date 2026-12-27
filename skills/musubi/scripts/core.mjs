// Musubi core. Pure functions, no Node APIs, so the CLI, the hooks, the tests
// and the website all run this exact file.
//
// Words used here:
//   knot   one stored record (a rule, a decision, a fix ...)
//   cord   the topic a knot hangs on
//   anchor the text loaded at the start of every window: all records if they
//          fit, otherwise the rules in full and one short line for the rest
//   epoch  the life of one window, from a start or a compaction to the next one
//
// Every knot can be shown at four depths. The deeper ones cost more tokens:
//   index  its topic, with a count         line    the start of its text
//   record its full text and links         source  the words it came from
import { asksDecision, nameless, settle } from './check.mjs';

export const TYPES = ['rule', 'decision', 'fact', 'fix', 'rejected', 'task'];

export const DEFAULTS = {
  anchorTokens: 2000, // cap for the anchor
  pullTokens: 450, // cap for notes added to one prompt
  pullMax: 5, // most notes added to one prompt
  replayTokens: 700, // cap for the replay after a compaction
  gate: 0.27, // a knot below this match strength is never added
  sourceTokens: 150, // cap for words quoted from earlier messages, per prompt
  topicTokens: 700, // cap when a prompt asks about a whole topic
  foldTokens: 1500, // command output smaller than this is never folded
  fold: true,
  archiveTools: false, // opt in to keeping redacted transcript tool text locally
  autoRules: true, // read standing rules out of the user's own prompts
  check: true, // compare records with the code, the conversation and each other
  farTokens: 40000, // a matching record this far back in the window is named again
  // S(n) = R relevance + D dependency + I importance + F freshness + C confidence
  weights: { R: 1, D: 0.6, I: 0.12, F: 0.05, C: 0.08 },
};

/* ------------------------------------------------------------------ tokens */

// Fast estimate, checked against o200k_base in test/tokens.test.mjs.
export function estimateTokens(text) {
  if (!text) return 0;
  let n = 0;
  const re = /([A-Za-z]+)|([0-9]+)|(\n[ \t]*)|([ \t]{2,})|([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]+)|([^\x00-\x7f])/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) {
      const l = m[1].length;
      n += l <= 8 ? 1 : l <= 13 ? 1.6 : l / 5;
      if (/[a-z][A-Z]/.test(m[1])) n += 0.6;
    } else if (m[2]) n += Math.ceil(m[2].length / 3);
    else if (m[3]) n += 0.75;
    else if (m[4]) n += 0.6;
    else if (m[5]) n += /^(.)\1+$/.test(m[5]) ? Math.ceil(m[5].length / 8) : 0.25 + m[5].length * 0.5;
    else n += 0.75;
  }
  return Math.ceil(n);
}

/* -------------------------------------------------------------------- text */

export const STOP = new Set(
  ('a an and are as at be been being but by can could did do does doing done for from get gets getting go goes had has have having he her here him his how i if in into is it its just let like ' +
    'me my need needs now of off ok on one or our out over please she should so some still than that the their them then there these they thing things this those to too up us use used uses using ' +
    'very want wants was we were what when where which while who why will with would yes you your about after again all also any because before between both each few more most no nor not only own ' +
    'same such under until again we\'re it\'s don\'t doesn\'t isn\'t can\'t won\'t i\'m i\'ve you\'re that\'s what\'s there\'s right sure really actually again make makes made making many instead above below back else ' +
    'anything something everything zero two three four five six seven eight nine ten').split(/\s+/),
);

// Terms that name the same idea in software work. A match through a group counts
// for less than a match on the word itself.
const GROUPS = [
  'db database postgres postgresql mysql sqlite mongo mongodb sql datastore',
  'auth authentication login logon signin signup session jwt oauth sso clerk password credential',
  'deploy deployment release ship rollout publish production prod hosting vercel',
  'test tests spec vitest jest playwright pytest coverage e2e',
  'style css tailwind theme design ui layout colour color',
  'cache caching redis memurai memcached ttl',
  'queue job worker cron background scheduler bullmq async',
  'error exception crash bug fail failure broken throw',
  'retry backoff timeout reconnect resend',
  'delete remove drop erase purge',
  'edit change modify alter update touch rewrite write',
  'money price currency invoice billing payment stripe charge cent amount decimal',
  'file upload storage s3 blob bucket attachment',
  'email mail smtp notification notify',
  'config configuration setting env environment variable secret',
  'api endpoint route handler rest controller',
  'stream streaming sse websocket socket realtime live',
  'slow performance latency speed fast optimise optimize bottleneck',
  'locale i18n translation translate language wording copy string',
  'date time timezone utc timestamp clock',
  'package dependency library npm pnpm yarn bun install module',
  'type typescript schema zod validation validate',
  'branch commit merge git pr rebase',
  'log logging logger observability trace metric telemetry',
  'image photo avatar thumbnail picture',
  'search lookup find index',
  'user customer account member client',
  'permission role access admin rbac authorize authorization',
  'limit quota rate throttle cap',
  'race concurrency lock mutex deadlock concurrent simultaneous',
  'table column row field record',
  'button component widget modal dialog form menu dropdown tooltip popover',
  'mobile phone responsive ios android',
  'doc docs documentation readme guide',
  'confirm confirmation sure undo',
  'seed sample demo fixture dummy',
  'virus malware antivirus scan scanner',
  'week weekday monday tuesday wednesday thursday friday saturday sunday',
  'embed iframe script site website',
  'decline fail failed reject refuse',
  'private privacy personal leak expose',
];
// Everyday request words. They match, but one of them alone is weak evidence.
export const PLAIN = new Set(
  ('add ask begin bit block book split call case change check close code command comment commit copy create data day end example extract field file find first fix format function give group ' +
    'heading help hour index key kind last left level line link list load long look message minute mode month move name new next number old open order page part pass point prevent print put ' +
    'question read reason remove rename replace request result return run save second send set show side sort start state stop step string switch tell text time top try turn undo value ' +
    'variable version view wait week word work write wrong year keep stay happen come bring take').split(' ').map((w) => stem(w)),
);
const CONCEPT = new Map();
GROUPS.forEach((g, i) => g.split(' ').forEach((w) => CONCEPT.set(stem(w), '~' + i)));

export function stem(w) {
  if (w.length <= 3) return w;
  let s = w;
  if (s.endsWith('ies') && s.length > 4) s = s.slice(0, -3) + 'y';
  // The plural of a word ending in "u" is distinct from a singular
  // "-us" word like "status". Keep plural component names searchable.
  else if (/(?:menu|gpu|cpu|sku)s$/.test(s)) s = s.slice(0, -1);
  else if (/(ss|us|is)$/.test(s)) return s;
  else if (/(ches|shes|xes|sses)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s')) s = s.slice(0, -1);
  if (s.endsWith('ing') && s.length > 5) s = undouble(s.slice(0, -3));
  else if (s.endsWith('ed') && s.length > 4) s = undouble(s.slice(0, -2));
  else if (s.endsWith('er') && s.length > 7 && s !== 'customer') s = undouble(s.slice(0, -2));
  if (s.endsWith('e') && s.length > 4) s = s.slice(0, -1);
  return s;
}
function undouble(s) {
  return /([bdfgmnprt])\1$/.test(s) ? s.slice(0, -1) : s;
}

// Pasted data can hold one "word" of a million characters, and patterns get slow
// on those. Nothing worth finding is that long, so long runs are cut, and very
// long text keeps its beginning and its end.
const tame = (text, max = 60000) => {
  let s = String(text ?? '');
  if (s.length > max) s = `${s.slice(0, max * 0.75)}\n${s.slice(-max * 0.25)}`;
  return s.replace(/\S{300,}/g, (m) => m.slice(0, 300)).replace(/[^\S\n]{40,}/g, ' ');
};

// Splits camelCase, snake_case and paths, so "billingLedger" matches "ledger".
// The joined word is kept too, so "GraphQL" matches "graphql".
export function terms(text) {
  return tokenize(text);
}

function tokenize(text, cache) {
  const out = [];
  const add = (w) => {
    if (!STOP.has(w) && (w.length > 1 || /\d/.test(w))) out.push(stem(w));
  };
  for (const word of tame(text).match(/[\p{L}\p{N}]+/gu) || []) {
    if (cache?.has(word)) {
      out.push(...cache.get(word));
      continue;
    }
    const from = out.length;
    const parts = word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(' ');
    if (parts.length > 1) add(parts.join(''));
    parts.forEach(add);
    if (cache && cache.size < 12000) cache.set(word, out.slice(from));
  }
  return out;
}

// Exact lookup keys: paths, routes, identifiers, flags, env names, error codes.
export function rawKeys(text) {
  const keys = [];
  const s = tame(text);
  const all = (re, n = 0) => { for (const m of s.matchAll(re)) keys.push(m[n]); };
  for (const m of s.matchAll(/`([^`\n]{2,120})`/g)) if (!/\s/.test(m[1].trim())) keys.push(m[1]);
  for (const m of s.matchAll(/(?:[\w@.-]+[\\/])+[\w@.[\]-]+/g)) {
    keys.push(m[0]);
    const base = m[0].split(/[\\/]/).pop();
    if (/\.\w{1,5}$/.test(base)) keys.push(base);
  }
  all(/(?<![\w/])\/[a-z][\w[\]:-]*(?:\/[\w[\]:-]+)*/gi);
  all(/\b[\w-]+\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|rb|java|kt|cs|php|sql|css|json|ya?ml|toml|md|sh|vue|svelte|prisma|html)\b/gi);
  all(/\b[a-z]+(?:[A-Z][a-z0-9]+)+\b|\b(?:[A-Z][a-z0-9]+){2,}\b/g);
  all(/\b[a-z0-9]+(?:_[a-z0-9]+)+\b/g);
  all(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g);
  all(/(?<![\w-])--[a-z][\w-]+/g);
  all(/\b(?:TS|E|ERR_|SQLSTATE|CVE-)\d{3,}[\w-]*\b|\bE[A-Z]{4,}\b/g);
  for (const m of s.matchAll(/\bk[0-9a-z]{4}\b/g)) if (/\d/.test(m[0])) keys.push(m[0]);
  return keys;
}
export const extractKeys = (text) => [...new Set(rawKeys(text).map(normKey).filter((k) => k.length >= 3 && k.length <= 120))];
export const normKey = (k) =>
  String(k).trim().replace(/\\/g, '/').replace(/^[.'"(]+(?=\w)|[.,;:'")]+$/g, '').replace(/^\.\//, '').replace(/\(\)$/, '').toLowerCase();

/* ----------------------------------------------------------------- secrets */

const SECRET = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_](?:ant|live|test|proj)?[-_]?[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g,
];
export function redact(text) {
  let s = String(text);
  for (const re of SECRET) s = s.replace(re, '[redacted]');
  s = s.replace(/(\b\w+:\/\/[^\s:/@]+:)[^\s@/]+(@)/g, '$1[redacted]$2');
  return s.replace(
    /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key)["']?\s*[:=]\s*["']?)(?!\[redacted\])([^\s"',;]{8,})/gi,
    (all, head, val) => (!/^[A-Za-z_$][\w$]*(?:\.[\w$]+)*\(/.test(val) && (/[0-9]/.test(val) || /[^\w.]/.test(val)) ? head + '[redacted]' : all),
  );
}

/* ------------------------------------------------------------------- graph */

// Relation weights: how strongly a match on one knot also pulls the other one.
// [following the link, against the link]
const REL = { needs: [0.85, 0.45], because: [0.65, 0.45], about: [0.45, 0.45] };
export const RELATIONS = ['replaces', ...Object.keys(REL)];

const list = (x) => (Array.isArray(x) ? x : []);

// Folds the append-only log into the current state. The log is the record; this
// is an index that can be thrown away and rebuilt.
export function buildGraph(events) {
  const knots = new Map();
  const problems = [];
  const sorted = events
    .map((e, i) => [e, i])
    .sort((a, b) => (a[0].at < b[0].at ? -1 : a[0].at > b[0].at ? 1 : a[1] - b[1]))
    .map((x) => x[0]);
  for (const e of sorted) {
    if (e.e !== 'tie') continue;
    if (typeof e.text !== 'string' || !TYPES.includes(e.type)) {
      problems.push(`${e.id} has no text or an unknown type, so it is skipped`);
      continue;
    }
    if (knots.has(e.id)) {
      const k = knots.get(e.id);
      if (k.text !== e.text) problems.push(`two different knots share the id ${e.id}`);
      continue;
    }
    knots.set(e.id, {
      id: e.id, type: e.type, cord: typeof e.cord === 'string' && e.cord ? e.cord : 'general', text: e.text,
      keys: list(e.keys).filter((x) => typeof x === 'string'), links: list(e.links).filter((l) => Array.isArray(l) && typeof l[1] === 'string'),
      imp: e.imp ?? defaultImportance(e.type), conf: e.conf ?? 1, by: e.by || 'agent', at: e.at, src: e.src,
      proof: list(e.proof).filter((p) => Array.isArray(p) && typeof p[0] === 'string' && (p[1] === undefined || typeof p[1] === 'string') && (p[2] === undefined || Array.isArray(p[2]))), lost: list(e.lost).filter((x) => typeof x === 'string'), status: 'live', next: null,
    });
  }
  for (const k of knots.values())
    for (const [rel, to] of k.links) {
      const t = knots.get(to);
      if (!t) problems.push(`${k.id} links to ${to}, which is not in the log`);
      else if (rel === 'replaces' && t !== k && t.at <= k.at) {
        t.status = 'superseded';
        t.next = k.id;
      }
    }
  for (const e of sorted) {
    if (e.e === 'tie') continue;
    const k = knots.get(e.id);
    if (!k) problems.push(`${e.e} names ${e.id}, which is not in the log`);
    else if (e.e === 'archive' && k.status === 'live') Object.assign(k, { status: 'archived', why: e.why });
    else if (e.e === 'restore' && k.status !== 'live') Object.assign(k, { status: 'live', why: undefined, next: null });
  }
  return { knots, problems };
}

export const defaultImportance = (type) => ({ rule: 1, decision: 0.8, rejected: 0.75, fix: 0.6, task: 0.7, fact: 0.5 })[type] ?? 0.5;
export const live = (graph) => [...graph.knots.values()].filter((k) => k.status === 'live');

// Follows "replaced by" to the knot that holds today.
export function latest(graph, id) {
  const seen = new Set();
  let k = graph.knots.get(id);
  while (k && k.next && !seen.has(k.id)) {
    seen.add(k.id);
    k = graph.knots.get(k.next);
  }
  return k;
}

/* -------------------------------------------------------------- activation */

export function buildIndex(graph) {
  const docs = [];
  const df = new Map();
  const byKey = new Map();
  const cache = new Map();
  let total = 0;
  for (const k of graph.knots.values()) {
    if (k.status === 'archived') continue;
    const tf = new Map();
    const add = (t, w) => tf.set(t, (tf.get(t) || 0) + w);
    for (const t of tokenize(k.text, cache)) add(t, 1);
    for (const t of tokenize(k.cord, cache)) add(t, 0.8);
    for (const key of k.keys) for (const t of new Set(tokenize(key, cache))) if (!tf.has(t)) add(t, 0.8);
    for (const t of [...tf.keys()]) {
      const c = CONCEPT.get(t);
      if (c && !tf.has(c)) add(c, 1);
    }
    let len = 0;
    for (const v of tf.values()) len += v;
    total += len;
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    for (const key of new Set([...k.keys.map(normKey), ...extractKeys(k.text), k.id])) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(k.id);
    }
    docs.push({ k, tf, len });
  }
  return { docs, df, byKey, avg: docs.length ? total / docs.length : 1, n: docs.length };
}

// Found by bench/tune.mjs on the tuning half of the question set.
const FIT = {
  prior: 40, // stands in for records that do not exist yet, see idf below
  tau: 7, // turns an open-ended BM25 score into a 0..1 match strength
  group: 0.7, // a match through a word group, next to the word itself
  plain: 0.45, // an everyday word such as "list" or "time"
  near: 0.45, // drop notes far weaker than the best match
  late: 0.6, // the same, once three notes are in
};

export function activate(graph, query, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts, weights: { ...DEFAULTS.weights, ...(opts.weights || {}) } };
  const fit = { ...FIT, ...(opts.fit || {}) };
  const index = opts.index || buildIndex(graph);
  const seen = opts.seen instanceof Set ? opts.seen : new Set(opts.seen || []);
  const now = opts.now ? +new Date(opts.now) : Date.now();
  const R = new Map();
  const why = new Map();
  const note = (id, w) => why.set(id, [...(why.get(id) || []), w]);
  const raise = (map, id, v) => map.set(id, 1 - (1 - (map.get(id) || 0)) * (1 - v));

  // 1. Exact keys: a direct lookup, no scoring over the whole graph.
  for (const key of extractKeys(query)) {
    const ids = index.byKey.get(key);
    if (!ids) continue;
    for (const id of ids) {
      raise(R, id, 0.9 / Math.sqrt(ids.length));
      note(id, `key ${key}`);
    }
  }

  // 2. Words, with BM25. Long prompts are cut to their rarest terms.
  //    The prior keeps a word from looking common only because the project is new.
  const idf = (t) => Math.log(1 + (index.n + fit.prior - (index.df.get(t) || 0) + 0.5) / ((index.df.get(t) || 0) + 0.5));
  const q = new Map();
  for (const t of terms(query)) q.set(t, PLAIN.has(t) ? fit.plain : 1);
  for (const t of [...q.keys()]) {
    const c = CONCEPT.get(t);
    // A generic verb like "commit" alone is a weak reason to inject
    // every related concept. Direct matches still score as before.
    if (c) q.set(c, Math.max(q.get(c) || 0, fit.group * (PLAIN.has(t) ? fit.plain : 1)));
  }
  // Reasons are shown with the words as they were typed.
  const typed = new Map();
  for (const w of tame(query).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) if (!typed.has(stem(w))) typed.set(stem(w), w);
  const picked = [...q].filter(([t]) => index.df.has(t)).sort((a, b) => idf(b[0]) * b[1] - idf(a[0]) * a[1]).slice(0, 28);
  for (const { k, tf, len } of index.docs) {
    let s = 0;
    const hit = [];
    for (const [t, w] of picked) {
      const f = tf.get(t);
      if (!f) continue;
      // The word already matched, so its group adds nothing new.
      if (t[0] === '~' && [...q.keys()].some((x) => x[0] !== '~' && CONCEPT.get(x) === t && tf.has(x))) continue;
      s += w * idf(t) * ((f * 2.2) / (f + 1.2 * (0.6 + (0.4 * len) / index.avg)));
      hit.push(t);
    }
    if (s > 0 && hit.some((t) => !/^\d+$/.test(t))) {
      raise(R, k.id, 1 - Math.exp(-s / fit.tau));
      note(k.id, hit.some((t) => t[0] !== '~') ? `words ${hit.filter((t) => t[0] !== '~').map((t) => typed.get(t) || t).join(', ')}` : 'related words');
    }
  }

  // 3. A match on a replaced knot counts for the knot that replaced it.
  for (const [id, r] of [...R]) {
    const k = graph.knots.get(id);
    if (k?.status !== 'superseded') continue;
    const n = latest(graph, id);
    R.delete(id);
    if (n?.status === 'live') {
      R.set(n.id, Math.max(R.get(n.id) || 0, r * 0.95));
      note(n.id, `replaces ${id}`);
    }
  }

  // 4. Spread along links, two steps, weaker each step.
  const D = new Map();
  const back = new Map();
  for (const k of graph.knots.values())
    for (const [rel, to] of k.links) if (REL[rel]) (back.get(to) || back.set(to, []).get(to)).push([rel, k.id]);
  let front = [...R].filter(([, r]) => r >= cfg.gate * 0.8);
  for (let hop = 0; hop < 2; hop++) {
    const next = [];
    for (const [id, r] of front) {
      const k = graph.knots.get(id);
      const step = (to, w, label) => {
        const t = latest(graph, to);
        if (!t || t.status !== 'live' || t.id === id) return;
        const v = r * w;
        if (v > (D.get(t.id) || 0)) {
          D.set(t.id, v);
          note(t.id, label);
          next.push([t.id, v]);
        }
      };
      for (const [rel, to] of k.links) if (REL[rel]) step(to, REL[rel][0], `${rel} link from ${id}`);
      for (const [rel, from] of back.get(id) || []) step(from, REL[rel][1], `${rel} link to ${id}`);
    }
    front = next;
  }

  // 5. Rank. Importance, freshness and confidence only order knots that already
  //    match; on their own they never bring a knot in.
  const W = cfg.weights;
  const ranked = [];
  for (const id of new Set([...R.keys(), ...D.keys()])) {
    const k = graph.knots.get(id);
    if (!k || k.status !== 'live') continue;
    const r = R.get(id) || 0;
    const d = D.get(id) || 0;
    const days = Math.max(0, (now - +new Date(k.at)) / 864e5);
    const f = 1 / (1 + days / 45);
    ranked.push({ knot: k, match: Math.max(r, d), score: W.R * r + W.D * d + W.I * k.imp + W.F * f + W.C * k.conf, parts: { R: r, D: d, I: k.imp, F: f, C: k.conf }, why: [...new Set(why.get(id))], seen: seen.has(id) });
  }
  ranked.sort((a, b) => b.score - a.score || (a.knot.id < b.knot.id ? -1 : 1));

  const chosen = [];
  let used = 0;
  const best = ranked.reduce((m, c) => Math.max(m, c.match), 0);
  for (const c of ranked) {
    if (c.seen || c.match < Math.max(cfg.gate, best * (chosen.length < 3 ? fit.near : fit.late))) continue;
    const cost = estimateTokens(renderKnot(c.knot)) + 1;
    if (used + cost > cfg.pullTokens) continue;
    chosen.push(c);
    used += cost;
    if (chosen.length >= cfg.pullMax) break;
  }
  return { chosen, ranked, tokens: used };
}

/* ------------------------------------------------------------------- depth */

// What a prompt asks for decides how deep to go. "Why did we" needs the words of
// the time, "overview of billing" needs the whole topic, and work needs records.
const TOPIC = /\b(?:overview|everything|summar(?:y|ise|ize)|walk me through|conventions|(?:all|which|list|show me|what)\b[^.?!]{0,24}\b(?:decisions?|rules|decided|agreed|settled)|what do we (?:know|have)|what have we|i(?:'m| am) new|explain (?:how )?(?:our|the))\b/i;
const PAST = /\b(?:why|reason|cause[ds]?|happened|history|originally|remind|last time|back then|again|used to|the old|before we|did (?:we|you|it|the)|who (?:decided|chose)|how (?:did|was|were|does)|was it|were|block(?:s|ed|ing)|(?:what|which) .{0,20}problem)\b/i;
export function readTask(query) {
  const q = tame(query, 4000);
  return TOPIC.test(q) ? 'topic' : PAST.test(q) ? 'past' : 'work';
}

// The topics a prompt names, by word, word group or short form ("perf").
export function namedCords(graph, query) {
  const q = terms(query);
  const groups = new Set(q.map((t) => CONCEPT.get(t)).filter(Boolean));
  const hits = [];
  for (const cord of new Set(live(graph).map((k) => k.cord))) {
    const names = terms(cord);
    const near = names.some((n) => q.includes(n)) ? 2 : names.some((n) => (n.length >= 4 || cord === 'db') && q.some((t) => t.startsWith(n) || (cord === 'db' && CONCEPT.get(t) === CONCEPT.get(stem('db'))))) ? 1.5 : names.some((n) => groups.has(CONCEPT.get(n))) ? 1 : 0;
    if (near) hits.push([cord, near]);
  }
  const top = Math.max(0, ...hits.map((h) => h[1]));
  return hits.filter((h) => h[1] === top).map((h) => h[0]);
}

const sentences = (text) => String(text).split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9`"'(])/).map((s) => s.trim()).filter((s) => s.length > 12 && !/^[-*>\s`]*musubi:/i.test(s) && !/^(```|~~~|\|)/.test(s));
const REASON = /\b(?:because|since|so that|therefore|caused?|reason|cannot|could not|needs?|only|instead|too|cost|broke|failed|never|without)\b/i;

// Picks whole sentences out of the message a record came from. Nothing is
// rewritten: every sentence returned is an exact part of the message.
export function excerpt(source, query, record = '', opts = {}) {
  const max = opts.maxTokens ?? 75;
  const list = [];
  const part = []; // the paragraph each sentence stands in
  source = tame(source, 12000);
  source.split(/\n[^\S\n]*\n/).forEach((p, i) => sentences(p).forEach((x) => (list.push(x), part.push(i))));
  // A bare number such as 60 stands in many sentences and says little alone.
  const known = new Set(terms(record).filter((w) => !/^\d{1,3}$/.test(w)));
  const asked = new Set(terms(query));
  const df = new Map();
  const sets = list.map((x) => new Set(terms(x)));
  for (const t of sets) for (const w of t) df.set(w, (df.get(w) || 0) + 1);
  const rare = (w) => Math.log(1 + list.length / (df.get(w) || 1));
  const own = sets.map((t) => {
    let near = 0;
    let fresh = 0;
    for (const w of t) {
      if (asked.has(w)) near += 1.6 * rare(w);
      else if (known.has(w)) near += rare(w);
      else fresh++;
    }
    return { near, fresh, size: t.size };
  });
  // The sentences around a match usually finish its thought.
  const score = own.map((o, i) => {
    if (o.size && o.fresh / o.size < 0.25) return -1; // it only repeats the record
    const at = (j) => (part[j] === part[i] ? own[j].near : 0);
    const around = Math.max(at(i - 1), at(i + 1)) * 0.5 + Math.max(at(i - 2), at(i + 2)) * 0.25;
    const exact = extractKeys(list[i]).length || /\d/.test(list[i]) ? 1.2 : 0;
    return o.near + around + exact + (REASON.test(list[i]) ? 1 : 0);
  });
  const order = score.map((v, i) => [v, i]).filter(([v]) => v > 1.5).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const take = new Set();
  let used = 0;
  for (const [, i] of order) {
    const cost = estimateTokens(list[i]) + 1;
    if (used + cost > max) continue;
    take.add(i);
    used += cost;
  }
  // Neighbours stay together, so a gap is visible where one was left out.
  const out = [];
  let last = -2;
  for (const i of [...take].sort((a, b) => a - b)) {
    if (i === last + 1 && part[i] === part[last] && source.includes(`${out.at(-1)} ${list[i]}`)) out[out.length - 1] += ` ${list[i]}`;
    else out.push(list[i]);
    last = i;
  }
  return out;
}

// The one entry point for a prompt. Finds the records, picks the depth and
// writes the text. sourceOf(id) returns the message behind a record, if this
// machine has it. look(record) compares it with the project, see store.checker().
// far(id) says that a record was last shown a long way back in this window.
export function recall(graph, query, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const seen = opts.seen instanceof Set ? opts.seen : new Set(opts.seen || []);
  const deep = opts.deep instanceof Set ? opts.deep : new Set(opts.deep || []);
  const task = opts.task || readTask(query);
  const done = (r) => ({ task, cords: [], lines: [], quotes: [], ...r, tokens: estimateTokens(r.text) });

  if (task === 'topic') {
    const cords = namedCords(graph, query).slice(0, 2);
    let all = live(graph).filter((k) => cords.includes(k.cord));
    const settled = cfg.check ? settle(all) : undefined;
    if (settled) all = all.filter((k) => !settled.drop.has(k.id));
    const fresh = all.filter((k) => !seen.has(k.id)).sort((a, b) => b.imp - a.imp || (a.at < b.at ? 1 : -1));
    if (fresh.length) {
      const full = [];
      const lines = [];
      let room = cfg.topicTokens - 40;
      for (const k of fresh) {
        const c = estimateTokens(withNote(k, opts, settled)) + 1;
        if (c <= room - 60 || (full.length === fresh.length - 1 && c <= room)) full.push(k), (room -= c);
        else lines.push(k);
      }
      const short = [];
      for (const k of lines) {
        const c = estimateTokens(headline(k.text)) + 2;
        if (c > room) break;
        short.push(k);
        room -= c;
      }
      const rows = full.map((k) => withNote(k, opts, settled));
      const render = () => {
        const left = fresh.length - full.length - short.length;
        const out = [`Project memory (musubi) on ${cords.join(' and ')}${fresh.length < all.length ? `, apart from ${all.length - fresh.length} already shown` : ''}:`, ...rows];
        if (short.length) out.push(`Shortened: ${short.map((k) => `${k.id} ${headline(k.text)}`).join('; ')}`);
        if (left) out.push(`${left} more: ${opts.command || 'musubi'} list ${cords[0]}`);
        return out.join('\n');
      };
      let text = render();
      while (estimateTokens(text) > cfg.topicTokens) {
        if (short.length) short.pop();
        else if (full.length) { full.pop(); rows.pop(); }
        else { text = ''; break; }
        text = render();
      }
      return done({ cords, chosen: full.map((knot) => ({ knot, why: [`topic ${knot.cord}`] })), lines: short, ranked: [], text });
    }
  }

  const index = opts.index || buildIndex(graph);
  const r = activate(graph, query, { ...opts, index });
  let settled;
  let unknown = [];
  let nothing = false;
  let back = [];
  if (cfg.check) {
    const near = r.ranked.filter((c) => c.match >= cfg.gate);
    settled = settle(near.slice(0, 12).map((c) => c.knot));
    // Where two records disagree, the older one stays out and the newer one is in.
    const newer = r.chosen.map((c) => settled.drop.get(c.knot.id)).filter(Boolean);
    r.chosen = near.filter((c) => !c.seen && !settled.drop.has(c.knot.id) && (r.chosen.includes(c) || newer.includes(c.knot.id)));
    if (asksDecision(query)) {
      unknown = nameless(query, function* () {
        for (const { k } of index.docs) yield `${k.text} ${k.cord} ${k.keys.join(' ')}`;
      }, (w) => index.byKey.has(normKey(w)));
      nothing = !unknown.length && !near.length;
      // Notes that only come close make a wrong answer more likely, not less.
      if (unknown.length) r.chosen = r.chosen.filter((c) => c.match >= 0.5).slice(0, 2);
    }
    if (opts.far) back = near.filter((c) => c.seen && c.match >= 0.45 && !settled.drop.has(c.knot.id) && opts.far(c.knot.id)).slice(0, 2).map((c) => c.knot);
  }
  const quotes = [];
  if (task === 'past' && opts.sourceOf && !unknown.length) {
    // A record that is in the window already can still be asked about.
    let room = cfg.sourceTokens;
    const best = r.ranked[0]?.match || 0;
    for (const c of r.ranked.filter((x) => x.match >= Math.max(0.4, best * 0.75) && !settled?.drop.has(x.knot.id)).slice(0, 3)) {
      if (deep.has(c.knot.id) || room < 25) continue;
      const src = opts.sourceOf(c.knot.id);
      const said = src ? excerpt(src, query, c.knot.text, { maxTokens: Math.min(room, quotes.length ? 60 : 95) }) : [];
      if (!said.length) continue;
      const q = { knot: c.knot, said, shown: seen.has(c.knot.id) };
      room -= estimateTokens(said.join(' … ')) + 6;
      quotes.push(q);
    }
  }
  // Budget the actual rendered text, including evidence, warnings, old
  // values and headings. The ledger must only include what was delivered.
  const byId = new Map(quotes.map((q) => [q.knot.id, q]));
  const warning = unknown.length || nothing ? `${unknown.length ? `No record covers ${unknown.join(' or ')}` : 'Nothing is on file about this'} (musubi). Say so, unless the code or this conversation shows the answer.` : '';
  const out = [];
  const chosen = [];
  const shown = [];
  const render = () => [...(out.length ? [TITLE, ...out] : []), warning].filter(Boolean).join('\n');
  const add = (...lines) => {
    const n = out.length;
    out.push(...lines);
    if (estimateTokens(render()) <= cfg.pullTokens) return true;
    out.length = n;
    return false;
  };
  const say = (q) => `  at the time: "${q.said.join(' … ')}"`;
  for (const c of r.chosen) {
    if (!add(withNote(c.knot, opts, settled))) continue;
    chosen.push(c);
    if (task === 'past') {
      const old = graph.knots.get(c.knot.links.find(([rel]) => rel === 'replaces')?.[1]);
      if (old) add(`  no longer true: ${old.text}`);
    }
    const q = byId.get(c.knot.id);
    if (q && add(say(q))) shown.push(q);
  }
  for (const q of quotes) {
    if (r.chosen.some((c) => c.knot.id === q.knot.id)) continue;
    const line = q.shown ? `${q.knot.id} ${q.knot.cord}, already shown` : withNote(q.knot, opts, settled);
    if (add(line, say(q))) shown.push(q);
  }
  let text = render();
  if (estimateTokens(text) > cfg.pullTokens) text = '';
  const reminders = [];
  for (const k of back) {
    const line = `${k.id} ${k.type === 'rule' ? k.text : headline(k.text, 16)}`;
    const next = text + (reminders.length ? '; ' : (text ? '\n' : '') + 'Still in force: ') + line;
    if (estimateTokens(next) <= cfg.pullTokens) {
      text = next;
      reminders.push(k);
    }
  }
  return done({ ...r, chosen, quotes: shown, back: reminders, nothing: nothing || unknown.length > 0, text });
}
const TITLE = 'From this project\'s memory (musubi):';

// Paths a record names. Routes, patterns and bare file names are left out,
// because they cannot be checked without guessing.
export const filesOf = (k) => k.keys.filter((x) => !k.keys.includes(`/${x}`) && /^[\w@.(\[-][^\s*{}:]*\/[^\s*{}:]*\.[a-z]\w{0,5}$/.test(x));

// What the checks have to say about a record. Empty for one that holds.
function remarks(k, opts, settled) {
  const { stale = [], lost = [] } = (opts.check !== false && opts.look?.(k)) || {};
  return [
    ...(stale.length ? [`check first: ${stale.join(', ')}`] : []),
    ...(lost.length ? [`unconfirmed: ${lost.join(', ')} came from no file, output or message`] : []),
    ...(settled?.note.has(k.id) ? [settled.note.get(k.id)] : []),
  ];
}
const withNote = (k, opts, settled) => [renderKnot(k), ...remarks(k, opts, settled)].join('\n  ');

/* --------------------------------------------------------------- rendering */

export function renderKnot(k) {
  const links = k.links.filter(([r]) => r === 'needs' || r === 'because').map(([r, id]) => `${r} ${id}`);
  return `${k.id} ${k.type} ${k.cord}: ${k.text}${links.length ? ` (${links.join(', ')})` : ''}`;
}

export function renderPull(chosen) {
  if (!chosen.length) return '';
  return `${TITLE}\n${chosen.map((c) => renderKnot(c.knot ?? c)).join('\n')}`;
}

// The start of a record, cut at the end of its first statement.
export function headline(text, words = 11) {
  const first = text.split(/;\s|\.\s|,? (?:because|so that|which)\s|, (?:so|and|then|never|not)\s/)[0];
  const parts = (first.length >= 12 ? first : text).split(/\s+/);
  const out = parts.slice(0, words).join(' ').replace(/[,:]$/, '');
  // The mark says that something was left out, such as "not WebSocket".
  return out.length < text.replace(/\s+/g, ' ').trim().length ? `${out}…` : out;
}

// The anchor is loaded once per window. A small project fits whole, so nothing
// depends on matching. A larger one keeps its rules in full and one short line for
// each other record, most important first, and matching adds the full text.
// Oldest comes first in each part, so a new record leaves the bytes before it alone.
export function renderAnchor(graph, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const cmd = opts.command || 'musubi';
  let all = live(graph).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  const settled = cfg.check ? settle(all.length <= 400 ? all : all.filter((k) => k.type === 'rule')) : undefined;
  if (settled?.drop.size) all = all.filter((k) => !settled.drop.has(k.id));
  if (!all.length) return { text: '', ids: [], short: [], left: 0, full: true };
  const rules = all.filter((k) => k.type === 'rule');
  const tasks = all.filter((k) => k.type === 'task');
  const rest = all.filter((k) => k.type !== 'rule' && k.type !== 'task');
  const cords = [...new Set(all.map((k) => k.cord))].sort();
  const maxChars = cfg.maxChars ?? Infinity;
  const fits = (t) => t.length <= maxChars && estimateTokens(t) <= cfg.anchorTokens;
  const tell = (k) => {
    const r = remarks(k, opts, settled);
    return r.length ? ` (${r.join('; ')})` : '';
  };
  const line = (k) => `${k.id} ${k.cord}: ${k.text}${tell(k)}`;
  const head = 'Project memory (musubi), saved earlier in this project.';
  const look = `To look something up: ${cmd} pull "<question>"`;

  // Even the shortest full line needs an id, a topic and text. Avoid
  // checking files for thousands of records that cannot reach the window.
  if (all.length * 3 <= cfg.anchorTokens && all.length * 5 <= maxChars) {
    const whole = [head];
    if (rules.length) whole.push('Rules in force:', ...rules.map(line));
    if (tasks.length) whole.push('Open tasks:', ...tasks.map(line));
    if (rest.length) whole.push('On file:', ...rest.map((k) => renderKnot(k) + tell(k)));
    if (opts.hooked === false) whole.push(look);
    const text = whole.join('\n');
    if (fits(text)) return { text, ids: all.map((k) => k.id), short: [], left: 0, full: true };
  }

  // Rules and tasks first. They may take up to 70% of the room.
  const worth = (k) => k.imp * k.conf;
  const keep = new Set();
  let room = Math.min(cfg.anchorTokens, maxChars / 4) - 110;
  let own = room * 0.7;
  for (const k of [...rules].sort((a, b) => worth(b) - worth(a) || (a.at < b.at ? 1 : -1)).concat([...tasks].reverse())) {
    if (own < 3) break;
    const c = estimateTokens(line(k)) + 1;
    if (c > own) continue;
    own -= c;
    room -= c;
    keep.add(k.id);
  }
  // Then short lines, grouped by topic.
  const title = (k) => (k.type === 'rejected' ? 'rejected: ' : '') + headline(k.text);
  const newest = +new Date(all[all.length - 1].at);
  const rank = (k) => worth(k) + 0.3 / (1 + (newest - +new Date(k.at)) / 864e5 / 45);
  for (const c of cords) room -= estimateTokens(c) + 4;
  const short = new Set();
  if (room > 0) for (const k of [...rest].sort((a, b) => rank(b) - rank(a) || (a.at < b.at ? 1 : -1))) {
    if (room < 2) break;
    const c = estimateTokens(title(k)) + 1.5;
    if (c > room) continue;
    room -= c;
    short.add(k.id);
  }
  const out = [head];
  const some = (list, title) => {
    const shown = list.filter((k) => keep.has(k.id));
    if (shown.length) out.push(title, ...shown.map(line));
    if (shown.length < list.length) out.push(`${list.length - shown.length} more did not fit. List them with: ${cmd} list ${list[0].type}`);
  };
  some(rules, 'Rules in force:');
  some(tasks, 'Open tasks:');
  out.push('Also on file, shortened:');
  const grouped = new Map();
  for (const k of rest) {
    if (!grouped.has(k.cord)) grouped.set(k.cord, []);
    grouped.get(k.cord).push(k);
  }
  for (const c of cords) {
    const mine = grouped.get(c) || [];
    if (!mine.length) continue;
    const shown = mine.filter((k) => short.has(k.id));
    const left = mine.filter((k) => !short.has(k.id));
    if (!shown.length && !left.length) continue;
    out.push(`${c}: ${[...shown.map(title), ...(left.length ? [`${left.length} more`] : [])].join('; ')}`);
  }
  out.push(opts.hooked === false ? `Read the full record before you work on one of these topics: ${cmd} pull "<question>"` : `Matching records come in full with each request. ${look}`);
  const text = out.join('\n');
  if (fits(text)) return { text, ids: [...keep], short: [...short], left: all.length - keep.size - short.size, full: false };

  // Even topic names alone can overflow a hook. Fall back to complete
  // rules/tasks with a lookup hint. Only mark lines actually sent as seen.
  const ids = [];
  const hint = 'More project records available via ' + cmd + ' pull "<question>"';
  let compact = '';
  for (const k of [...rules, ...tasks.slice().reverse()]) {
    if (ids.length * 3 >= cfg.anchorTokens || compact.length >= maxChars) break;
    const next = (compact ? compact + '\n' : '') + withNote(k, opts, settled);
    if (!fits(next)) continue;
    compact = next;
    ids.push(k.id);
  }
  const more = (compact ? compact + '\n' : '') + hint;
  return { text: fits(more) ? more : compact, ids, short: [], left: all.length - ids.length, full: false };
}

// Keep both ends. Instructions and next steps often follow a long paste.
export function abridge(text, n) {
  let s = String(text).replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  // Consecutive copies of a sentence in pasted logs add no new evidence.
  // Keep the first one and mark the omission in the excerpt only.
  if (/[.!?] /.test(s)) {
    const parts = s.split(/(?<=[.!?]) /);
    const unique = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] !== parts[i - 1]) unique.push(parts[i]);
      else if (parts[i] !== parts[i - 2]) unique.push('…');
    }
    s = unique.join(' ');
    if (s.length <= n) return s;
  }
  const left = Math.floor((n - 3) / 2);
  return s.slice(0, left).trimEnd() + ' … ' + s.slice(left + 3 - n).trimStart();
}

// A direct reference beats a shared term. Ties favour the newest file.
// Read-only paths must match, while a few recent edits help with vague prompts.
export function selectFiles(files, query, { max = 5, recent = 2 } = {}) {
  const words = new Set(terms(query).filter((t) => !PLAIN.has(t) && t.length > 2));
  const keys = new Set(extractKeys(query));
  const ranked = [...new Set(files)].reverse().map((file, i) => {
    const name = normKey(file);
    const base = name.split('/').pop();
    let score = keys.has(name) ? 20 : keys.has(base) ? 10 : 0;
    for (const w of new Set(terms(file.replace(/\.\w+$/, '')))) if (words.has(w)) score++;
    return { file, score, i };
  });
  const matched = ranked.some((f) => f.score > 0);
  return ranked.filter((f) => f.score || (!matched && f.i < recent)).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).map((f) => f.file);
}

// Pack complete, labelled items by priority. Never let a long list evict
// the latest request or failure. The cap includes headers and separators.
export function renderReplay(work, opts = {}) {
  const cap = opts.replayTokens ?? DEFAULTS.replayTokens;
  const prompts = [...new Set([...(work.prompts || [])].reverse().filter(Boolean))];
  const refs = new Map((work.prompts || []).map((p, i) => [p, work.promptBlobs?.[i]]));
  if (work.firstBlob) refs.set(work.first, work.firstBlob);
  const first = work.first || prompts.at(-1);
  const failure = work.failure;
  const query = [opts.focus, failure?.command, failure?.line, ...prompts.slice(0, 3)].join(' ');
  const blocks = [];
  const expand = [];
  const add = (line) => {
    if (!line || estimateTokens([...blocks, line].join('\n')) > cap) return false;
    blocks.push(line);
    return true;
  };
  const quote = (label, value, length, blob) => {
    if (!value) return;
    for (let n = length; n >= 24; n = Math.floor(n / 2)) {
      const line = label + ' ' + JSON.stringify(abridge(value, n));
      if ((blob && add(line + ' [show ' + blob + ']')) || add(line)) {
        // A standalone handoff has no host summary to supply omitted
        // constraints. Offer longer excerpts after all priorities have fit.
        if (opts.expandRequests && label.includes('request') && value.length > n) {
          const link = blob && blocks.at(-1).endsWith(']') ? ' [show ' + blob + ']' : '';
          expand.push([blocks.length - 1, label, value, link]);
        }
        break;
      }
    }
  };
  quote('Latest request', prompts[0], 360, refs.get(prompts[0]));
  if (failure) {
    quote('Last failing command', failure.command, 160);
    quote('Diagnostic', failure.line, 240);
  }
  // Keep recent diagnostic references across repeated compactions. If the
  // budget is tight, drop the oldest references first.
  const recent = (work.diagnostics || []).slice(-4).map(({ blob, codes }) =>
    codes.join(', ') + ' [show ' + blob + ']');
  while (recent.length && !add('Past diagnostic IDs (oldest first, may be resolved) ' + recent.join(' | '))) recent.shift();
  if (prompts[1] && prompts[1] !== first) quote('Previous request', prompts[1], 240, refs.get(prompts[1]));
  const edits = selectFiles(work.files || [], query);
  const reads = selectFiles((work.reads || []).filter((f) => !edits.includes(f)), query, { max: 2, recent: 0 });
  for (const [label, paths] of [['Edited', edits], ['Read', reads]]) {
    while (paths.length && !add(label + ' ' + paths.map((f) => JSON.stringify(f)).join(', '))) paths.pop();
  }
  if (first && first !== prompts[0]) quote('Original request (may be superseded)', first, 180, refs.get(first));
  // Save lines are already in the project memory.
  const reply = work.reply?.replace(/^\s*musubi:.*$/gim, '').trim();
  quote('Previous reply', reply, 240, work.replyBlob);
  if (prompts[2] !== first) quote('Earlier request', prompts[2], 180, refs.get(prompts[2]));
  // A rule already printed in full or a repeated response format can crowd
  // out the original contract. Reuse only text that actually made it in.
  const rules = new Set(opts.printedRules || []);
  const included = [];
  for (const [index, label, value, link] of expand) {
    const previous = blocks[index];
    const parts = value.split(/(?<=[.!?])\s+/);
    let end = parts.length;
    for (const later of included) {
      let n = 0;
      while (n < Math.min(parts.length, later.length) && parts.at(-1 - n) === later.at(-1 - n)) n++;
      if (n >= 2) end = Math.min(end, parts.length - n);
    }
    const unique = parts.slice(0, end).filter((part) => !rules.has(part)).join(' ');
    blocks[index] = label + ' ' + JSON.stringify(unique || value) + link;
    if (estimateTokens(blocks.join('\n')) > cap) blocks[index] = previous;
    else included.push(parts);
  }
  return blocks.join('\n');
}

// The host already sees the full window. Echoing the log here spends input
// tokens again and can tell the summarizer to omit facts that won't fit later.
export function renderCompactBrief(graph) {
  return graph.knots.size ? 'Musubi keeps project records separately. In 300 words or fewer, preserve active goals, latest corrections, constraints, open questions, exact paths, failures, unsaved decisions and next steps. Skip repeated logs.' : '';
}

/* ----------------------------------------------------------------- capture */

// A line the agent writes at the end of a reply:
//   musubi: decision(api) Stream over SSE, not WebSocket [because k7f3a] [replaces k1b2c]
const LINE = /^\s*(?:[-*>]\s+)?`?musubi:\s*(rule|decision|fact|fix|rejected|task)\s*(?:\(\s*([^)\n]{1,40})\s*\))?\s*[:,-]?\s+(.+?)`?\s*$/i;
const DONE = /^\s*(?:[-*>]\s+)?`?musubi:\s*(?:done|drop)\s+((?:k[0-9a-z]{4}[,\s]*)+)`?\s*$/i;

export function parseLines(text) {
  const ties = [];
  const done = [];
  let fence = false;
  for (const long of tame(text).split('\n')) {
    const raw = long.slice(0, 1500);
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const d = raw.match(DONE);
    if (d) {
      done.push(...d[1].match(/k[0-9a-z]{4}/g));
      continue;
    }
    const m = raw.match(LINE);
    if (!m) continue;
    const links = [];
    const keys = [];
    const body = m[3]
      .replace(/\[\s*(replaces|needs|because|about)\s+(k[0-9a-z]{4}(?:[,\s]+k[0-9a-z]{4})*)\s*\]/gi, (_, rel, ids) => {
        for (const id of ids.match(/k[0-9a-z]{4}/g)) links.push([rel.toLowerCase(), id]);
        return '';
      })
      .replace(/\[\s*keys?:?\s+([^\]]+)\]/gi, (_, list) => {
        keys.push(...list.split(',').map((s) => s.trim()).filter(Boolean));
        return '';
      })
      .replace(/\s+/g, ' ')
      .trim();
    if (body.length >= 4) ties.push({ type: m[1].toLowerCase(), cord: cleanCord(m[2]), text: body, links, keys });
  }
  return { ties, done };
}
export const cleanCord = (c) => (c || 'general').toLowerCase().replace(/[^a-z0-9/._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'general';

// Standing rules the user states in a prompt. Strict on purpose: a missed rule
// can be added later, a wrong one would follow the project around.
const STANDING = /\b(?:never|always|from now on|at all times|under no circumstances|must(?:n't| not| never)|every time)\b/i;
const FLEETING = /\b(?:for now|this time|just this|right now|today|temporar|this once|until (?:i|we)|for this (?:one|task|turn|request))\b/i;
const NOT_A_RULE = /\?\s*$|^(?:i|it|this|that|he|she|they|you|why|what|how|when|is|are|does|did|the (?:app|page|test|build|site|bug|error))\b(?!.*\b(?:must|should|have to)\b)|\b(?:i(?:'ve| have)? (?:never|always)|has never|have never|was never|were never|is always|are always|as always|never mind|nevermind|almost (?:never|always)|always (?:fails|crashes|breaks|returns|shows|gets))\b/i;

export function findRules(prompt) {
  const found = [];
  let fence = false;
  const text = tame(prompt).replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' ');
  for (const raw of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence || /^\s*(?:[>|]|[-*]?\s*`?musubi:)/i.test(raw)) continue;
    for (let s of raw.split(/(?<=[.!?])\s+(?=[A-Z`"'])/)) {
      s = s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/^(?:please|also|and|but|oh|ok(?:ay)?|remember|note|important)[,:]?\s+/i, '').trim();
      if (s.length < 12 || s.length > 260 || !STANDING.test(s) || FLEETING.test(s) || NOT_A_RULE.test(s)) continue;
      found.push(s[0].toUpperCase() + s.slice(1));
    }
  }
  return found.slice(0, 6);
}

// Same type, nearly the same words: treat it as already stored.
export function findTwin(graph, type, text) {
  const a = new Set(terms(text));
  if (!a.size) return null;
  for (const k of live(graph)) {
    if (k.type !== type) continue;
    if (k.text === text) return k;
    const b = new Set(terms(k.text));
    let both = 0;
    for (const t of a) if (b.has(t)) both++;
    const same = both / (a.size + b.size - both);
    // "Use X" and "Never use X" share their words, so negation has to agree.
    if (same >= 0.86 && negated(text) === negated(k.text) && numbers(text) === numbers(k.text)) return k;
  }
  return null;
}
const negated = (s) => /\b(?:not|never|no|don't|do not|without|avoid|stop)\b/i.test(s);
const numbers = (s) => (s.match(/\d+/g) || []).join(',');

/* ----------------------------------------------------------------- folding */

const BAD = /\b(?:[\w.]+(?:Error|Exception)|error|errors|failed|failure|failures|fail|exception|traceback|panic|fatal|assert(?:ion)?(?:error)?|segfault|undefined reference|cannot find|not found|denied|unresolved|conflict)\b|\bnot ok\b|\bTS\d{4}\b|[✗✘×❌]/i;
const WARN = /\bwarn(?:ing)?s?\b|⚠/i;
const CLEAN = /\b0 (?:errors?|failed|failures?|warnings?)\b|\bno (?:errors?|failures?)\b/gi;
// Commands whose output the agent asked to read word for word.
const READS = /(?:^|[|;&]\s*|\bsudo\s+)(?:cat|bat|head|tail|sed|awk|less|more|jq|yq|diff|grep|rg|ag|type|nl|xxd|Get-Content|gc|Select-String)\b|\bgit\s+(?:diff|show|blame|grep|log)\b|\bmusubi\b/i;

// Shortens long, noisy command output. Returns null when it should be left alone.
export function foldOutput(output, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  if (opts.command && READS.test(opts.command)) return null;
  const before = estimateTokens(output);
  if (before < cfg.foldTokens) return null;
  const lines = String(output).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).map((l) => l.split('\r').pop());
  if (lines.length < 60) return null;
  const keep = new Uint8Array(lines.length);
  const mark = (a, b) => {
    for (let i = Math.max(0, a); i <= Math.min(lines.length - 1, b); i++) keep[i] = 1;
  };
  mark(0, 7);
  mark(lines.length - 25, lines.length - 1);
  const shape = (l) => l.replace(/[0-9a-f]{7,}|\d+(?:\.\d+)?/gi, '#').replace(/(?:[\w.@-]+[\\/])+[\w.@-]+/g, '/').trim();
  const warned = new Map();
  const codes = new Set();
  let bad = 0;
  lines.forEach((l, i) => {
    const text = l.replace(CLEAN, '');
    const error = BAD.test(text) || /\bE[A-Z]{4,}\b/.test(text);
    const warning = WARN.test(text);
    // Store short diagnostic identifiers only. Arbitrary command output must
    // never become a project rule or a future instruction.
    if ((error || warning) && codes.size < 8) {
      for (const [code] of redact(text).matchAll(/\b(?:[A-Z][A-Z_]{1,15}[-_]?\d{2,8}|E[A-Z]{4,22})\b/g)) {
        codes.add(code);
        if (codes.size === 8) break;
      }
    }
    if (error) {
      bad++;
      mark(i - 1, i + 3);
    } else if (warning) {
      const s = shape(l);
      warned.set(s, (warned.get(s) || 0) + 1);
      if (warned.get(s) <= 2) mark(i, i + 1);
    }
  });
  // A marker costs as much as a short gap, so small gaps stay.
  for (let i = 1, gap = 0; i < lines.length; i++) {
    if (!keep[i]) gap++;
    else {
      if (gap && gap <= 2) mark(i - gap, i);
      gap = 0;
    }
  }
  const out = [];
  let hidden = 0;
  let run = 0;
  const flush = () => {
    if (run) out.push(`… ${run} lines folded …`);
    run = 0;
  };
  lines.forEach((l, i) => {
    if (keep[i]) {
      flush();
      out.push(l);
    } else {
      run++;
      hidden++;
    }
  });
  flush();
  const text = out.join('\n');
  const after = estimateTokens(text);
  if (after > before * 0.6) return null;
  return { text, before, after, lines: lines.length, hidden, bad, codes: [...codes] };
}

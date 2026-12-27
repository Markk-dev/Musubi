// Keeps a wrong record from being taken for a true one. Every check is plain
// code, so it costs no tokens unless there is something to say.
//
//   claims / findProof / checkProof   does the code still say what the record says?
//   unsupported                       did the agent make this up while saving?
//   clash / settle                    do two records disagree, and which one counts?
//   nameless                          does the question name something nobody recorded?
import { PLAIN, STOP, headline, rawKeys, stem, terms } from './core.mjs';

/* ----------------------------------------------------- what a record claims */

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20, thirty: 30 };
// 1,284 and 1_284 are the same number. 23P01 and eu-central-1 hold none.
export const numbersIn = (text) =>
  [...String(text).matchAll(/(?<![\w.-]|\d[:,])\d[\d,_]*(?:[.:]\d+)*(?!\d|[A-Z]\d)/g)].map((m) => m[0].replace(/[,_]+$/, '').replace(/[,_](?=\d{3}(?!\d))/g, ''));
const spelled = (text) => (String(text).toLowerCase().match(/[a-z]+/g) || []).filter((w) => WORDS[w]).map((w) => String(WORDS[w]));

// Names that can be looked up as they are, the numbers, and pairs such as TZ=UTC.
export function claims(text) {
  const names = new Set();
  const pairs = new Map();
  const plain = new Set(); // everyday words that are names only because of the backticks
  const rest = String(text).replace(/`([^`\n]{2,80})`/g, (_, code) => {
    const pair = code.trim().match(/^([\w.$-]+)(?::\s+|\s*=\s*)([\w./-]+)$/);
    if (pair) {
      names.add(pair[1]);
      pairs.set(pair[1], pair[2]);
      return ' ';
    }
    const parts = code.split(/[^\w.$@/-]+/).map((p) => p.replace(/^\.+(?=\w+$)|[.,]+$/g, '')).filter((p) => p.length > 1 && !/^\d+$/.test(p));
    const special = parts.filter((p) => /[^A-Za-z]/.test(p) || /[a-z][A-Z]/.test(p));
    for (const p of special.length ? special : parts) {
      names.add(p);
      if (/^[a-z]+$/.test(p)) plain.add(p);
    }
    return ' ';
  });
  // Outside of backticks, WebSocket and JavaScript are just words.
  for (const k of rawKeys(rest)) if (!/^(?:[A-Z][a-z0-9]+){2,}$/.test(k) && !/^k[0-9a-z]{4}$/.test(k) && k.length > 2) names.add(k.replace(/[.,;:]+$/, ''));
  return { names: [...names].slice(0, 8), pairs, plain, numbers: [...new Set(numbersIn(text))].filter((n) => n.replace(/\D/g, '').length > 1 && !/^20[2-4]\d$/.test(n)) };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Patterns for one search through the project.
export function patterns(text) {
  const { names, numbers } = claims(text);
  return [...names.map(escape), ...numbers.map((n) => `(^|[^0-9A-Za-z_.])${escape(n).replace(/^(\d{1,3})(\d{3})$/, '$1[,_]?$2')}($|[^0-9])`)];
}

/* --------------------------------------------------------- proof in the code */

const DOCS = /\.(?:mdx?|txt|rst|adoc)$/i;
const TESTS = /(?:^|\/)(?:tests?|__tests__|spec)\/|\.(?:test|spec)\./i;
const MANIFEST = /(?:^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|Gemfile|composer\.json)$/;
export const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Gemfile', 'composer.json'];
const inLine = (line, n) => numbersIn(line).includes(n);
const has = (line, name) => {
  const i = line.indexOf(name);
  return i >= 0 && !/\w/.test((/^\w/.test(name) && line[i - 1]) || ' ') && !/\w/.test((/\w$/.test(name) && line[i + name.length]) || ' ');
};
// What stands right behind a name: { name: 'value' } or name = value.
const valueOf = (line, name) => line.slice(line.indexOf(name) + name.length).match(/^["'\])]*\s*(?::|=)\s*["'`]?([A-Za-z][\w/-]*)/)?.[1];

// Finds the lines that show a record is true: [file, name, values].
export function findProof(text, hits) {
  const { names, numbers, pairs, plain } = claims(text);
  const words = new Set(terms(text).filter((w) => !/^\d+$/.test(w)));
  const said = new Set(String(text).match(/[A-Za-z][\w/-]*/g) || []);
  const best = new Map();
  for (const h of hits) {
    if (DOCS.test(h.file) || h.text.length > 400) continue;
    const near = new Set(terms(`${h.text} ${h.file.split('/').pop()}`).filter((w) => words.has(w)));
    const shared = [...near].reduce((n, w) => n + (PLAIN.has(w) ? 0.5 : 1), 0);
    const nums = numbers.filter((n) => inLine(h.text, n));
    const put = (key, name, values, score) => {
      score -= TESTS.test(h.file) ? 3 : 0;
      if (score > (best.get(key)?.score ?? -9)) best.set(key, { score, line: h.text, proof: [h.file, name, values] });
    };
    for (const name of names) {
      if (!has(h.text, name) || (plain.has(name) && shared < 1.5 && !nums.length)) continue;
      const v = valueOf(h.text, name);
      const values = [...nums, ...(v && (pairs.get(name) === v || (said.has(v) && !STOP.has(v.toLowerCase()))) ? [v] : [])];
      put(name, name, values, shared + values.length * 3);
    }
    // A number alone proves nothing. It counts next to words of the record.
    if (!nums.length || shared < 1.5) continue;
    const name = h.text.slice(0, h.text.search(new RegExp(`(?<![\\w.])${nums[0].replace(/(\d)(?=\d{3}$)/, '$1[,_]?')}`))).match(/([A-Za-z_][\w.$-]*)["'\]]*\s*(?:[:=(]|=>)[^A-Za-z0-9]*$/)?.[1];
    if (name) put(`#${nums[0]}`, name, nums, shared + 1);
  }
  // One proof for each line of code, those with a value first.
  const out = [];
  const lines = new Set();
  for (const { line, proof } of [...best.values()].filter((x) => x.score > -2).sort((x, y) => (y.proof[2].length > 0) - (x.proof[2].length > 0) || y.score - x.score)) {
    if (lines.has(line) || out.some((p) => p[0] === proof[0] && p[1] === proof[1])) continue;
    lines.add(line);
    out.push(proof);
    if (out.length === 3) break;
  }
  return out;
}

// Libraries a record speaks of that the project really depends on.
const depNames = (file, body) => {
  if (!file.endsWith('.json')) return body.match(/^\s*"?[@\w][\w./@-]*/gm)?.map((s) => s.trim().replace(/^"/, '')) || [];
  try {
    const j = JSON.parse(body);
    return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies, ...j.require });
  } catch {
    return null;
  }
};
const depFits = (dep, word) => {
  const [a, b] = dep.toLowerCase().split('/');
  const parts = b ? [a.slice(1), b] : [a];
  return parts.some((p) => p === word || p.replace(/[-.](?:orm|ui|js|node|client|sdk|core|kit|server|react)$/, '') === word);
};
export function findDeps(text, file, body) {
  const deps = depNames(file, body) || [];
  const words = [...new Set((String(text).match(/\b[A-Z][A-Za-z0-9]+\b|(?<=`)[a-z][\w-]+|\b[a-z]+(?:-[a-z]+)+\b/g) || []).map((w) => w.toLowerCase()))].filter((w) => !STOP.has(w) && !PLAIN.has(stem(w)));
  return words.filter((w) => deps.some((d) => depFits(d, w))).slice(0, 2).map((w) => [file, w]);
}

// Says what no longer fits, or nothing. "find" searches the whole project and is
// only asked when the file itself does not settle it.
export function checkProof([file, name, values], read, find) {
  if (!name) return null; // a file on its own is looked up by the caller
  const body = read(file);
  if (MANIFEST.test(file) && !values) {
    const deps = body == null ? [] : depNames(file, body);
    return !deps || deps.some((d) => depFits(d, name)) ? null : `${name} is not in ${file} now`;
  }
  const fits = (lines, i) => values.every((v) => (/^\d/.test(v) ? inLine(lines[i], v) || inLine(lines[i + 1] || '', v) : lines.slice(i, i + 4).some((l) => has(l, v))));
  const look = (lines) => {
    let seen;
    for (let i = 0; i < lines.length; i++) {
      if (!has(lines[i], name)) continue;
      if (fits(lines, i)) return true;
      if (!seen || (numbersIn(lines[i]).length && !numbersIn(seen).length)) seen = lines[i];
    }
    return seen;
  };
  const here = body == null ? undefined : look(body.split(/\r?\n/));
  if (here === true) return null;
  // Moved to another file, with the same value: still true.
  const other = find(name).filter((h) => !DOCS.test(h.file) && has(h.text, name));
  if (other.some((h) => look([h.text]) === true)) return null;
  const now = here ? [file, here] : other[0] && [other[0].file, other[0].text];
  if (!now) return `${name} is not in the project now`;
  const line = now[1].trim();
  return `${now[0]} now has "${line.length > 90 ? `${line.slice(0, 89)}…` : line}"`;
}

/* ------------------------------------------------------- made up while saving */

// Names and numbers in a record that no source holds. Sources are the user's
// words, command output, files that were written, and older records. The
// agent's own replies do not count: that is where an invention would start.
export function unsupported(text, sources) {
  const { names, numbers } = claims(text);
  const low = sources.map((s) => String(s).toLowerCase());
  const lost = names.filter((n) => !low.some((s) => s.includes(n.toLowerCase())));
  const left = numbers.filter((n) => !sources.some((s) => String(s).includes(n)));
  if (!left.length) return lost;
  const known = new Set(sources.flatMap((s) => [...numbersIn(s), ...spelled(s)]).flatMap((n) => (/^\d+\.\d+$/.test(n) ? [n, String(Math.round(n)), String(Math.floor(n))] : [n])));
  return [...lost, ...left.filter((n) => !known.has(n))];
}

/* ------------------------------------------------------ records that disagree */

// Numbers that name a thing (Module 3, step 2) and do not measure it.
const LABEL = /\b(?:module|suite|phase|step|room|case|number|review|page|line|chapter|section|table|figure|ticket|issue|bug|sprint|week|level|tier|stage|part|unit|building|floor|gate|door|slot|node|shard|zone|team|group|batch|job|task|rule|test|item|option|plan|no|nr)\.?\s*#?$/i;
const amounts = (text) => {
  const s = String(text).replace(/[A-Za-z]+/g, (w) => WORDS[w.toLowerCase()] ?? w);
  return [...s.matchAll(/(?<![\w.-]|\d[:,])\d[\d,_]*(?:[.:]\d+)*(?!\d|[A-Z]\d)/g)].map((m) => {
    const before = s.slice(0, m.index).trim();
    const words = before.split(/\s+/).filter(Boolean);
    return { n: m[0].replace(/[,_]+$/, '').replace(/[,_](?=\d{3}(?!\d))/g, ''), label: LABEL.test(before) || (words.length === 1 && !STOP.has(words[0].toLowerCase())) };
  });
};
// True when exactly one amount differs and every label is the same.
const oneAmount = (a, b) => {
  if (a.length !== b.length) return false;
  const odd = a.filter((x, i) => x.n !== b[i].n);
  return odd.length === 1 && !a.some((x, i) => x.n !== b[i].n && (x.label || b[i].label));
};

const NEGATED = /\b(?:not|never|no longer|don't|do not|without|avoid|stop|must not|cannot)\b/i;
const shape = (k) => {
  const list = terms(k.text).filter((w) => !/^\d+$/.test(w));
  return { list, set: new Set(list), nums: amounts(k.text), not: NEGATED.test(k.text), values: valuesBy(k.text) };
};
// `clockSkewInMs` is now 15000: the name and the number that belongs to it.
const valuesBy = (text) => new Map([...String(text).matchAll(/`([\w.$-]{3,})`[^\d`.;]{0,24}?(?<![\w.-])(\d[\d,_.]*\d|\d)/g)].map((m) => [m[1], m[2].replace(/[,_]/g, '')]));

// value: the same statement with another number or object, so the newer replaces it
// flip: one says do, the other says do not    maybe: they may both hold
export function clash(a, b, shapes = new Map()) {
  if (a.id === b.id || (a.type === 'task') !== (b.type === 'task')) return null;
  const get = (k) => shapes.get(k) || shapes.set(k, shape(k)).get(k);
  const [x, y] = [get(a), get(b)];
  for (const [name, v] of x.values) if (y.values.has(name) && y.values.get(name) !== v) return 'flip';
  let both = 0;
  for (const w of x.set) if (y.set.has(w)) both++;
  if (both < 3) return null;
  const same = both / (x.set.size + y.set.size - both);
  if (same < 0.6) return null;
  if (x.not !== y.not) return same >= 0.7 ? 'flip' : null;
  if (a.type !== b.type || a.cord !== b.cord) return null;
  const subject = x.list[0] === y.list[0];
  const odd = Math.max(x.set.size, y.set.size) - both; // words only one of them has
  if (x.nums.map((v) => v.n).join() !== y.nums.map((v) => v.n).join()) return !subject || !oneAmount(x.nums, y.nums) ? null : odd ? null : 'value';
  if (odd !== 1 || both < 4) return null;
  return subject && both >= 5 ? 'value' : 'maybe';
}

// Decides what to show from a list of records that may disagree.
export function settle(records) {
  const drop = new Map(); // older id -> newer id
  const note = new Map();
  const shapes = new Map();
  const byAge = [...records].sort((a, b) => (a.at < b.at ? 1 : -1));
  byAge.forEach((n, i) => {
    if (drop.has(n.id)) return;
    for (const o of byAge.slice(i + 1)) {
      if (drop.has(o.id) || o.links.some(([, to]) => to === n.id)) continue;
      const kind = clash(n, o, shapes);
      if (!kind) continue;
      // Nothing the agent wrote may overrule what the user said.
      if (kind !== 'value' && o.by === 'user' && n.by !== 'user') note.set(n.id, `newer record, but the user stated ${o.id}: ask which one holds`);
      else if (kind === 'maybe') note.set(n.id, `newer record: if it cannot hold together with ${o.id}, this one counts`);
      else if (n.lost?.length) note.set(n.id, `newer record than ${o.id}, which disagrees`);
      else {
        drop.set(o.id, n.id);
        if (kind === 'flip') note.set(n.id, `newer record: counts over ${o.id} ("${headline(o.text)}")`);
      }
    }
  });
  return { drop, note };
}

/* -------------------------------------------------------- nothing on file */

// A question about what the project decided, as opposed to "why is this red".
const ASKED = [
  /\b(?:why|when|how|what|who|which|remind|did|have)\b.{0,40}?\b(?:we|our team|the team)\b(?! (?:should|could|can|need))/i,
  /\bwho (?:decided|chose|picked|approved|agreed)\b/i,
  /\b(?:reason|rationale|outcome|decision)\b.{0,12}\b(?:for|of|behind|on|about)\b/i,
];
const ADVICE = /\b(?:should|could|can|shall|may|might|would) we\b|\bhow (?:do|can|should) we\b|\bdo we (?:need|have to)\b|\bwhy (?:don't|not) we\b|\bwhat if\b|\bhave we got\b/i;
const VERB = "(?:pick|choos|chose|us|adopt|reject|dropp?|remov|leav|left|support|replac|sponsor|buy|bought|hir|send|sent)(?:e|ed|ing)?|(?:went|go|gone) with|(?:turn|turned) down|agree[d]? (?:on|to)|decid(?:e|ed) (?:on|about|against|that we)|through|via|instead of";
const OBJECT = new RegExp(`\\b(?:${VERB})\\s+(?:the |a |an |our |any |all )?([\\w.@/-]+)(?: ([\\w.@/-]+))?`, 'gi');
const TARGET = /\b(?:mov|switch|migrat|chang)\w*\b.{0,30}?\b(?:to|from)\s+(?:the |a |an |our )?([\w.@/-]+)/gi;

export const asksDecision = (query) => !ADVICE.test(query) && ASKED.some((re) => re.test(query));

// Names in such a question that no record covers: "why did we pick Kafka". A name
// that only sits inside a path or a domain does not count as covered.
export function nameless(query, texts, isKey) {
  const lost = new Set();
  // Scan only as far as needed for positive matches. Keep a shared cursor
  // for the other names in this question, without tokenizing every record.
  const words = new Set();
  let rows;
  const common = (w) => STOP.has(w.toLowerCase()) || PLAIN.has(stem(w.toLowerCase()));
  const check = (w) => {
    w = w?.replace(/^[.@/-]+|[.?!,/-]+$/g, '');
    if (!w || w.length < 2 || isKey(w)) return;
    const wanted = terms(w);
    rows ||= texts()[Symbol.iterator]();
    while (!wanted.some((t) => words.has(t))) {
      const next = rows.next();
      if (next.done) {
        lost.add(w);
        break;
      }
      for (const word of terms(next.value.replace(/[\w@-]+(?:[./][\w@-]+)+/g, ' '))) words.add(word);
    }
  };
  for (const m of query.matchAll(OBJECT)) check([m[1], m[2]].find((w) => w && !common(w)));
  for (const m of query.matchAll(TARGET)) if (!common(m[1])) check(m[1]);
  return [...lost].slice(0, 2);
}

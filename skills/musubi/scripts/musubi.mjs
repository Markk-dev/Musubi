#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { TYPES, estimateTokens, redact, latest, live, recall, renderAnchor, renderKnot, renderReplay, terms } from './core.mjs';
import { settle } from './check.mjs';
import { Store, findRoot, readJson } from './store.mjs';

export const VERSION = '0.2.0';
const HELP = `musubi ${VERSION}: project memory for coding agents

Set up
  init [--agent claude,codex,gemini,cursor,antigravity,other] [--dry-run]
  remove [--agent <names>]      take the hooks out, keep the records

Records
  tie <type> "<text>"           save one record
      --cord <topic>  --replaces <id>  --needs <id>  --because <id>  --key <word>
  pull "<question>" [--why]     show the records that match
      --deep                    quote the messages they came from
  fold [--session ID] [--command NAME]   shorten a log from stdin
  handoff --session ID [--budget N]   rebuild a local summary without a model call
  brief "<task>" [--budget N]   prepare a scoped handoff for a side agent
  topics                        every topic, with a count
  show <id> [--grep <text>]     one record with its history, or a folded output
  list [type or topic] [--all]
  find "<words>"                search earlier conversations
  drop <id...>                  archive a record
  restore <id...>

Checks
  anchor                        the text loaded at the start of a window
  status                        counts and token use
  gaps                          questions about the past that had no record
  doctor                        check the log, the sources and the setup

Types: ${TYPES.join(', ')}
Add --json to pull, topics, list, show or status for output a script can read.`;

const [, , cmd, ...rest] = process.argv;
const say = (s = '') => process.stdout.write(s + '\n');
const fail = (msg, code = 1) => {
  process.stderr.write(msg + '\n');
  process.exitCode = code;
};
const args = (options) => parseArgs({ args: rest, allowPositionals: true, options: { json: { type: 'boolean' }, ...options } });
const many = { type: 'string', multiple: true };
const flag = { type: 'boolean' };

function open() {
  const root = findRoot();
  if (!root) throw new Error('No .musubi folder here or in a parent folder. Run init first.');
  return new Store(root);
}
const day = (at) => at.slice(0, 10);
const agentCommand = (AGENTS, ids) => `node ${AGENTS[ids.includes('claude') ? 'claude' : ids[0]].skill}/scripts/musubi.mjs`;
function agentList(text, AGENTS) {
  const ids = text.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const wrong = ids.filter((id) => !Object.hasOwn(AGENTS, id));
  if (wrong.length || !ids.length) throw new Error(`Unknown agent: ${wrong.join(', ') || 'none given'}. Choose from ${Object.keys(AGENTS).join(', ')}.`);
  return ids;
}

const COMMANDS = {
  async init() {
    const { AGENTS, planInstall, applyInstall, refreshRuleFiles, detect } = await import('./agents.mjs');
    const { values } = args({ agent: { type: 'string' }, 'dry-run': flag });
    const root = process.cwd();
    const ids = values.agent === undefined ? detect(root) : agentList(values.agent, AGENTS);
    const plans = ids.map((id) => planInstall(root, id));
    for (const p of plans) {
      say(p.agent.name);
      for (const c of p.copies) say(`  ${c.to}/ (${c.what})`);
      for (const w of p.writes) say(`  ${w.file} (${w.what})`);
      if (p.agent.rule || p.agent.block) say(`  ${p.agent.rule || p.agent.block} (project rules)`);
    }
    if (values['dry-run']) return say('\nDry run. Nothing was written.');
    const store = Store.create(root);
    for (const p of plans) applyInstall(root, p);
    const file = path.join(store.dir, 'config.json');
    const config = readJson(file) || {};
    config.agents = [...new Set([...(config.agents || []), ...ids])];
    config.command = agentCommand(AGENTS, config.agents);
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
    refreshRuleFiles(new Store(root));
    say('  .musubi/ (records)\n');
    for (const p of plans) say(p.agent.next);
  },

  async remove() {
    const { AGENTS, uninstall, refreshRuleFiles } = await import('./agents.mjs');
    const { values } = args({ agent: { type: 'string' } });
    const store = open();
    const ids = values.agent === undefined ? Object.keys(AGENTS) : agentList(values.agent, AGENTS);
    const done = ids.flatMap((id) => uninstall(store.root, id));
    const file = path.join(store.dir, 'config.json');
    const config = readJson(file) || {};
    const left = (config.agents || []).filter((id) => !ids.includes(id));
    if (left.length) Object.assign(config, { agents: left, command: agentCommand(AGENTS, left) });
    else delete config.agents;
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
    say(done.length ? `Removed musubi from: ${done.join(', ')}` : 'No musubi hooks were installed.');
    // Two agents can share AGENTS.md. The one that stays gets its text back.
    if (left.length) refreshRuleFiles(new Store(store.root));
    if (left.length) return say(`Still set up for: ${left.map((id) => AGENTS[id].name).join(', ')}`);
    say('Your records are still in .musubi/. The skill folder can be deleted by hand.');
  },

  async tie() {
    const { values, positionals } = args({ cord: { type: 'string' }, replaces: many, needs: many, because: many, about: many, key: many, importance: { type: 'string' } });
    const [type, ...words] = positionals;
    const store = open();
    const links = ['replaces', 'needs', 'because', 'about'].flatMap((rel) => (values[rel] || []).flatMap((v) => v.split(',')).map((id) => [rel, id.trim()]));
    const imp = values.importance == null ? undefined : Number(values.importance);
    if (imp !== undefined && !(imp >= 0 && imp <= 1)) return fail('--importance takes a number from 0 to 1.');
    const [r] = store.tie({ type, text: words.join(' '), cord: values.cord, links, keys: values.key, imp }, { by: 'agent' });
    if (r.error) return fail(r.error);
    if (r.missing.length) process.stderr.write(`Not linked, because these ids are not on file: ${r.missing.map((m) => m[1]).join(', ')}\n`);
    say(r.isNew ? `Saved ${renderKnot(r.knot)}` : `Already on file as ${renderKnot(r.knot)}`);
    if (r.isNew) (await import('./agents.mjs')).refreshRuleFiles(store);
  },

  pull() {
    const { values, positionals } = args({ why: flag, deep: flag, budget: { type: 'string' } });
    const query = positionals.join(' ');
    if (!query) return fail('Give a question or a topic: pull "<question>"');
    const store = open();
    const graph = store.graph();
    const budget = values.budget && Number(values.budget);
    if (budget !== undefined && !(budget > 0)) return fail('--budget takes a number of tokens.');
    const res = recall(graph, query, { ...store.config, command: store.command, sourceOf: store.sourceOf(graph), look: store.checker(), ...(values.deep ? { task: 'past' } : {}), ...(budget ? { pullTokens: budget, topicTokens: budget } : {}) });
    if (values.json) return say(JSON.stringify({ task: res.task, tokens: res.tokens, records: res.chosen.map((c) => ({ ...c.knot, score: c.score && +c.score.toFixed(3), why: c.why, source: res.quotes.find((q) => q.knot.id === c.knot.id)?.said })) }, null, 2));
    if (!res.text) return say(`No record matches. Search earlier conversations with: ${store.command} find "${query}"`);
    say(res.text.replace(/^From this project's memory \(musubi\):\n/, ''));
    if (!values.why) return;
    say(`\nRead as a question about ${{ past: 'the past, so messages are quoted', topic: 'a whole topic', work: 'work, so records are enough' }[res.task]}`);
    for (const c of res.chosen) say(`${c.knot.id}  ${c.parts ? `${Object.entries(c.parts).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ')}  score ${c.score.toFixed(2)}  ` : ''}${c.why.join('; ')}`);
  },

  fold() {
    const { values } = args({ session: { type: 'string' }, command: { type: 'string' } });
    const id = values.session;
    if (id !== undefined && !/^[\w-]{1,64}$/.test(id)) return fail('Invalid session ID.');
    const input = fs.readFileSync(0);
    // Keep non-text data unchanged. Never execute the supplied command.
    const text = input.toString('utf8');
    if (text.includes('\0') || !input.equals(Buffer.from(text))) return process.stdout.write(input);
    let output;
    try {
      const store = open();
      output = store.fold(text, values.command, id ? store.session(id) : undefined);
    } catch (e) {
      process.stderr.write('Musubi could not fold this log: ' + e.message + '\n');
    }
    process.stdout.write(output ?? input);
  },

  brief() {
    const { values, positionals } = args({ budget: { type: 'string' } });
    const task = redact(positionals.join(' ').trim());
    if (!task) return fail('Give the side agent a specific task.');
    writeBrief(open(), task, Number(values.budget ?? 600));
  },

  handoff() {
    const { values, positionals } = args({ session: { type: 'string' }, budget: { type: 'string' } });
    const store = open();
    const key = values.session;
    if (!key || !/^[\w-]{1,64}$/.test(key) || !fs.existsSync(path.join(store.dir, 'state', key + '.json'))) {
      return fail('Choose an existing --session from status --json (sessionIds).');
    }
    const { state } = store.session(key);
    writeBrief(store, redact(positionals.join(' ').trim()), Number(values.budget ?? 1000), state);
  },

  topics() {
    const { values } = args({});
    const by = new Map();
    for (const k of live(open().graph())) (by.get(k.cord) || by.set(k.cord, {}).get(k.cord))[k.type] = (by.get(k.cord)[k.type] || 0) + 1;
    const rows = [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (values.json) return say(JSON.stringify(Object.fromEntries(rows), null, 2));
    if (!rows.length) return say('Nothing on file yet.');
    for (const [cord, n] of rows) say(`${cord}: ${Object.values(n).reduce((a, b) => a + b)} (${Object.entries(n).map(([t, c]) => `${c} ${t}`).join(', ')})`);
  },

  gaps() {
    args({});
    const rows = open().gaps();
    if (!rows.length) return say('No open questions. Every question about the past matched a record.');
    for (const g of rows.slice(-20)) say(`${day(g.at)} ${g.text}`);
  },

  show() {
    const { values, positionals } = args({ grep: { type: 'string' } });
    const store = open();
    const id = (positionals[0] || '').toLowerCase();
    if (/^b[0-9a-f]{10}$/.test(id)) {
      const text = store.blob(id);
      if (text == null) return fail(`${id} is not on this machine.`);
      if (!values.grep) return say(text);
      const lines = text.split('\n');
      const want = values.grep.toLowerCase();
      const hits = lines.flatMap((l, i) => (l.toLowerCase().includes(want) ? [i] : []));
      if (!hits.length) return say(`No line contains "${values.grep}".`);
      const on = new Set(hits.flatMap((i) => [i - 2, i - 1, i, i + 1, i + 2]).filter((i) => i >= 0 && i < lines.length));
      return say([...on].sort((a, b) => a - b).map((i) => `${i + 1}: ${lines[i]}`).join('\n'));
    }
    const graph = store.graph();
    const k = graph.knots.get(id);
    if (!k) return fail(`No record with the id "${id}".`);
    const older = [];
    for (let x = k, n = 0; x && n < 50; n++) {
      x = graph.knots.get(x.links.find(([r]) => r === 'replaces')?.[1]);
      if (x) older.push(x);
    }
    const src = store.sourceOf(graph)(id);
    if (values.json) return say(JSON.stringify({ ...k, older, source: src }, null, 2));
    say(renderKnot(k));
    say(`${k.status}, saved ${day(k.at)} by the ${k.by}${k.why ? ` (${k.why})` : ''}`);
    if (k.status === 'superseded') say(`Now: ${renderKnot(latest(graph, id))}`);
    for (const x of older) say(`Before (${day(x.at)}): ${renderKnot(x)}`);
    if (src) say(`\nFrom the conversation:\n${src}`);
  },

  list() {
    const { values, positionals } = args({ all: flag });
    const want = positionals[0]?.toLowerCase();
    const graph = open().graph();
    const rows = (values.all ? [...graph.knots.values()] : live(graph)).filter((k) => !want || k.type === want || k.cord === want);
    if (values.json) return say(JSON.stringify(rows, null, 2));
    if (!rows.length) return say(want ? `Nothing on file for "${want}".` : 'Nothing on file yet.');
    for (const k of rows) say(renderKnot(k) + (k.status === 'live' ? '' : ` [${k.status}]`));
  },

  find() {
    const { positionals } = args({});
    const store = open();
    const q = new Set(terms(positionals.join(' ')));
    if (!q.size) return fail('Give a few words to search for.');
    // Scan long local messages one at a time. Overlapping excerpts keep a
    // search hit in the middle of a long line visible in the printed result.
    const turns = store.turns().map((t) => {
      const text = (t.blob && store.blob(t.blob)) || t.text;
      let best = { t, set: new Set(), snippet: '' };
      for (let i = 0; i < text.length; i += 560) {
        const snippet = text.slice(i, i + 700);
        const set = new Set(terms(snippet));
        const count = [...q].filter((w) => set.has(w)).length;
        if (count > (best.count || 0)) best = { t, set, snippet, count };
      }
      return best;
    });
    const df = (w) => turns.reduce((n, t) => n + t.set.has(w), 0);
    const idf = new Map([...q].map((w) => [w, Math.log(1 + turns.length / (1 + df(w)))]));
    const hits = turns.filter((t) => t.count).map(({ t, set, snippet }) => ({
      t, snippet, s: [...q].reduce((n, w) => n + (set.has(w) ? idf.get(w) : 0), 0) / Math.sqrt(1 + set.size / 120),
    })).sort((a, b) => b.s - a.s).slice(0, 3);
    if (!hits.length) return say('No earlier message contains those words.');
    for (const { t, snippet } of hits) {
      const link = t.blob ? ' [show ' + t.blob + ']' : '';
      say(day(t.at || '') + ' ' + [t.role, t.tool, t.call].filter(Boolean).join(' ') + link + ': ' + snippet + '\n');
    }
  },

  async drop() {
    await setState('archive', 'Archived');
  },
  async restore() {
    await setState('restore', 'Restored');
  },

  anchor() {
    const store = open();
    const a = renderAnchor(store.graph(), { ...store.config, command: store.command, look: store.checker() });
    say(a.text || 'Nothing on file yet.');
    process.stderr.write(`\nabout ${estimateTokens(a.text)} tokens, ${a.full ? 'every record in full' : `${a.ids.length} records in full, ${a.short.length} shortened, ${a.left} counted only`}\n`);
  },

  status() {
    const { values } = args({});
    const store = open();
    const graph = store.graph();
    const all = [...graph.knots.values()];
    const by = (s) => all.filter((k) => k.status === s).length;
    const total = { prompts: 0, pullTokens: 0, anchorTokens: 0, replayTokens: 0, briefTokens: 0, foldedTokens: 0, compactions: 0, pulled: 0 };
    const dir = path.join(store.dir, 'state');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
    for (const f of files) for (const [k, v] of Object.entries(readJson(path.join(dir, f))?.stats || {})) total[k] = (total[k] || 0) + v;
    total.addedTokens = total.pullTokens + total.anchorTokens + total.briefTokens + total.replayTokens;
    total.netTokens = total.addedTokens - total.foldedTokens;
    const memory = estimateTokens(live(graph).map(renderKnot).join('\n'));
    const anchor = estimateTokens(renderAnchor(graph, { ...store.config, command: store.command }).text);
    const out = { live: by('live'), superseded: by('superseded'), archived: by('archived'), memoryTokens: memory, anchorTokens: anchor, sessions: files.length, sessionIds: files.map((f) => f.slice(0, -5)), use: total };
    if (values.json) return say(JSON.stringify(out, null, 2));
    say(`${out.live} records in force, ${out.superseded} replaced, ${out.archived} archived`);
    say(`All records: about ${memory} tokens. Loaded at the start of a window: about ${anchor}.`);
    if (files.length) say(`${files.length} sessions: ${total.prompts} prompts, ${total.compactions} compactions. Estimated hook text added ${total.addedTokens} tokens, folded away ${total.foldedTokens}, net ${total.netTokens}. Excludes model usage and cache effects.`);
  },

  async doctor() {
    const { AGENTS } = await import('./agents.mjs');
    const store = open();
    const graph = store.graph();
    const notes = [...graph.problems];
    const checked = store.verify(graph);
    if (checked.changed.length) notes.push(`The saved message no longer fits its checksum: ${checked.changed.join(', ')}. It will not be quoted.`);
    if (store.badLines.length) notes.push(`log.jsonl has lines that cannot be read: ${store.badLines.join(', ')}. They are skipped.`);
    for (const id of store.config.agents || []) {
      const a = AGENTS[id];
      if (!fs.existsSync(path.join(store.root, a.skill, 'scripts/musubi.mjs'))) notes.push(`${a.name}: ${a.skill} is missing. Run init again.`);
      if (a.file && !/musubi\.mjs/.test(fs.existsSync(path.join(store.root, a.file)) ? fs.readFileSync(path.join(store.root, a.file), 'utf8') : '')) notes.push(`${a.name}: no musubi hooks in ${a.file}. Run init again.`);
    }
    const errors = path.join(store.dir, 'errors.log');
    if (fs.existsSync(errors) && fs.statSync(errors).size) notes.push(`Hooks reported errors. See ${path.relative(process.cwd(), errors) || errors}`);
    const rows = (title, list) => list.length && say(`${title}\n${list.map(([id, n]) => `  ${id} ${n}`).join('\n')}`);
    rows('No longer fits the project:', checked.stale);
    rows('Unconfirmed, found in no file, output or message:', checked.lost);
    const { drop, note } = settle(live(graph));
    rows('Two records disagree:', [...[...drop].map(([o, n]) => [o, `gives way to ${n}`]), ...[...note].filter(([id]) => ![...drop.values()].includes(id))]);
    if (!notes.length) return say(`No problems. ${graph.knots.size} records read, ${checked.sources} messages checked.`);
    for (const n of notes) say(`- ${n}`);
    process.exitCode = 1;
  },

  async hook() {
    const { values, positionals } = args({ agent: { type: 'string' } });
    let input = {};
    try {
      input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '') || '{}');
    } catch {}
    const { runHook } = await import('./hooks.mjs');
    const out = runHook(positionals[0], input, values.agent);
    if (out) process.stdout.write(out);
  },
};

// Only an explicit handoff may include session history. Both modes are
// read-only and local, so preparing a side task cannot consume the parent's
// seen ledger or copy conversation text to the shared log.
function writeBrief(store, task, cap, state) {
  if (!Number.isSafeInteger(cap) || cap < 1) return fail('--budget takes a positive integer.');
  const graph = store.graph();
  const rules = live(graph).filter((k) => k.type === 'rule');
  const look = store.checker();
  const block = renderAnchor({ knots: new Map(rules.map((k) => [k.id, k])) },
    { ...store.config, look, anchorTokens: cap });
  const parts = [
    task && 'Task ' + JSON.stringify(task),
    state ? 'Earlier session excerpts. Verify the current state before continuing.' :
      'Return findings, evidence and blockers. Leave project memory updates to the parent.',
    block.text,
  ].filter(Boolean);
  const room = () => cap - estimateTokens(parts.join('\n')) - 1;
  if (!block.full || room() < 0) return fail('The task and rules exceed this budget. Increase --budget or shorten the task.');
  let query = task;
  if (state) {
    const work = renderReplay(state, {
      replayTokens: Math.min(room(), store.config.replayTokens), focus: task, expandRequests: true,
      printedRules: rules.filter((k) => block.ids.includes(k.id) && block.text.includes(k.text)).map((k) => k.text),
    });
    if (!work) return fail('No session excerpts fit. Check the session or increase --budget.');
    parts.push(work);
    query ||= [...state.prompts.slice(-3), state.failure?.command, state.failure?.line].join(' ');
  }
  if (room() > 0 && query) {
    const matches = recall(graph, query, { ...store.config, look, task: 'work', seen: block.ids, pullTokens: room() });
    if (matches.text) parts.push(matches.text);
  }
  say(parts.join('\n'));
}

async function setState(event, word) {
  const store = open();
  const { positionals } = args({});
  if (!positionals.length) return fail('Give one or more record ids.');
  const { ok, skipped } = store.mark(event, positionals.map((s) => s.toLowerCase()));
  if (ok.length) say(`${word} ${ok.join(', ')}`);
  if (skipped.length) fail(`Not changed: ${skipped.join(', ')}`);
  (await import('./agents.mjs')).refreshRuleFiles(store);
}

try {
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') say(HELP);
  else if (cmd === '--version' || cmd === '-v') say(VERSION);
  else if (Object.hasOwn(COMMANDS, cmd)) await COMMANDS[cmd]();
  else fail(`Unknown command "${cmd}". Run musubi help.`);
} catch (e) {
  // A hook may never break the agent it runs in.
  if (cmd === 'hook') process.exitCode = 0;
  else fail(e.message);
}

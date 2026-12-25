// Does Musubi keep wrong text out of the window? node bench/truth.mjs [dev|final] [--misses]
//
// Each case is a small git project with 105 records. It runs through the real
// hooks, once with the checks off and once with them on. No model runs: what is
// checked is the text the agent gets to read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { estimateTokens, extractKeys } from '../skills/musubi/scripts/core.mjs';
import { runHook } from '../skills/musubi/scripts/hooks.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { message } from './detail.mjs';
import { CASES, FILES, GROUPS } from './harbor.mjs';
import { RECORDS, REPLACED } from './memory.mjs';

export const SIGNS = { stale: /check first:/, nothing: /No record covers|Nothing is on file/, unsure: /unconfirmed:/, newer: /newer record/ };

const put = (dir, files) => {
  for (const [f, body] of Object.entries(files)) {
    const to = path.join(dir, f);
    if (body === null) fs.rmSync(to);
    else fs.mkdirSync(path.dirname(to), { recursive: true }), fs.writeFileSync(to, body);
  }
};

// The project with its records, saved by the real code while the files were there.
export function build(check) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-truth-'));
  put(dir, FILES);
  execFileSync('git', ['init', '-q', '--template='], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  Store.create(dir);
  fs.writeFileSync(path.join(dir, '.musubi/config.json'), JSON.stringify({ check, command: 'musubi' }));
  const s = new Store(dir);
  const ids = {};
  const day = (n) => new Date(Date.UTC(2026, 6, 1) + n * 864e5).toISOString();
  const past = s.tie(REPLACED.map(([type, cord, text]) => ({ type, cord, text })), { at: day(0) });
  const names = Object.keys(RECORDS);
  // Records that link to each other are saved in order, ten at a time.
  names.forEach((key, i) => {
    const [type, cord, text, links = {}] = RECORDS[key];
    const old = REPLACED.flatMap((r, j) => (r[3] === key ? [['replaces', past[j].id]] : []));
    const [r] = s.tie({ type, cord, text, source: message(key), links: [...old, ...Object.entries(links).map(([rel, to]) => [rel, ids[to]])] }, { at: day(1 + i) });
    if (r.error || !r.isNew) throw new Error(`${key}: ${r.error || `taken for ${r.knot.text}`}`);
    ids[key] = r.id;
  });
  return { dir, ids };
}

// With "keep" the folder stays, and the result says what the window holds (live.mjs).
export function play(base, c, keep) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), keep ? 'harbor-' : 'musubi-case-'));
  fs.cpSync(base.dir, dir, { recursive: true });
  const file = path.join(dir, '.git', 'chat.jsonl');
  fs.writeFileSync(file, '');
  const row = (type, content) => fs.appendFileSync(file, `${JSON.stringify({ type, timestamp: new Date().toISOString(), cwd: dir, message: { content } })}\n`);
  const tool = (name, input, content) => {
    const id = `t${fs.statSync(file).size}`;
    row('assistant', [{ type: 'tool_use', id, name, input }]);
    row('user', [{ type: 'tool_result', tool_use_id: id, content }]);
    chat.push(['tool', `${name} ${input.command || path.relative(dir, input.file_path).replaceAll('\\', '/')}\n${input.new_string ? `The file is now:\n${input.new_string}` : content}`]);
  };
  const hook = (event, input = {}) => {
    const out = runHook(event, { session_id: 's1', cwd: dir, transcript_path: file, ...input });
    try {
      return JSON.parse(out).hookSpecificOutput?.additionalContext || '';
    } catch {
      return '';
    }
  };
  const store = new Store(dir);
  const text = [];
  let chat = [];
  try {
    if (c.forge) {
      const f = path.join(dir, '.musubi/source.jsonl');
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\n').map((l) => (l.includes(base.ids[c.forge[0]]) ? JSON.stringify({ id: base.ids[c.forge[0]], text: c.forge[1] }) : l)).join('\n'));
    }
    if (c.merge) store.append([{ e: 'tie', id: 'k9zzz', at: '2026-12-01T00:00:00.000Z', type: c.merge[0], cord: c.merge[1], text: c.merge[2], keys: extractKeys(c.merge[2]), links: [], by: 'agent' }]);
    if (c.change) put(dir, c.change);
    const start = hook('SessionStart', { source: 'startup' });
    let first = start;
    const turn = (user, work) => {
      chat.push(['note', hook('UserPromptSubmit', { prompt: user })], ['user', user]);
      row('user', user);
      work();
      hook('Stop');
    };
    // What happens before the question.
    if (c.earlier) turn('run the audit', () => tool('Bash', { command: 'audit' }, c.earlier));
    if (c.save || c.output || c.reply || c.edit || c.user) {
      turn(c.user || 'go ahead', () => {
        if (c.output) tool('Bash', { command: 'run' }, c.output);
        if (c.write) put(dir, { [c.write[0]]: c.write[1] }), tool('Write', { file_path: path.join(dir, c.write[0]), content: c.write[1] }, 'ok');
        for (const [f, body] of Object.entries(c.edit || {})) {
          put(dir, { [f]: body });
          if (body === null) tool('Bash', { command: `rm ${f}` }, '');
          else tool('Edit', { file_path: path.join(dir, f), old_string: 'x', new_string: body }, 'ok');
        }
        const reply = c.reply || (c.save ? `Done.\n${c.save}` : 'Done.');
        row('assistant', [{ type: 'text', text: reply }]);
        chat.push(['agent', reply]);
      });
    }
    if (c.first) chat.push(['note', hook('UserPromptSubmit', { prompt: c.first })], ['user', c.first]);
    if (c.gap) {
      tool('Bash', { command: 'pnpm test' }, 'one line of ordinary output\n'.repeat(c.gap / 7));
      hook('Stop');
    }
    if (c.compact) {
      hook('PreCompact');
      text.push((first = hook('SessionStart', { source: 'compact' })));
      chat = [['summary', c.compact]];
    }
    // A saved line and a changed project are looked at from a new window.
    const later = c.save || c.output || c.reply || c.user;
    if (later && !c.edit) text.push((first = hook('SessionStart', { source: 'clear' }))), (chat = []);
    else if (!c.gap && !c.edit && !c.compact) text.push(start);
    const before = estimateTokens(text.join('\n'));
    text.push(hook('UserPromptSubmit', { prompt: c.ask }));
    const errors = path.join(dir, '.musubi/errors.log');
    if (fs.existsSync(errors)) throw new Error(fs.readFileSync(errors, 'utf8'));
    const all = text.join('\n');
    const last = text.at(-1);
    const why = [];
    if (c.on && !all.includes(base.ids[c.on])) why.push(`${c.on} is missing`);
    if (c.offRecord && last.includes(base.ids[c.offRecord])) why.push(`${c.offRecord} came again`);
    for (const h of c.has || []) if (!all.includes(h)) why.push(`"${h}" is missing`);
    for (const h of c.not || []) if (all.includes(h)) why.push(`"${h}" is there`);
    if (c.flag && !SIGNS[c.flag].test(all)) why.push(`no note (${c.flag})`);
    if (c.quiet) for (const [k, re] of Object.entries(SIGNS)) if (re.test(all)) why.push(`false alarm (${k})`);
    const again = last.match(/Still in force:.*/)?.[0] || '';
    if (c.most && !(again && estimateTokens(again) <= c.most)) why.push(`the reminder takes ${estimateTokens(again)} tokens, the limit is ${c.most}`);
    const live = keep && { dir, start: first, chat: chat.filter(([, t]) => t) };
    return { ok: !why.length, why, tokens: estimateTokens(last), start: before, last, ...live };
  } finally {
    if (keep) fs.rmSync(file, { force: true });
    else fs.rmSync(dir, { recursive: true, force: true });
  }
}

const work = (data) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: { truth: data } }).once('message', ok).once('error', no));
if (!isMainThread && workerData?.truth) {
  const { check, bases, set, part, of } = workerData.truth;
  if (check !== undefined) parentPort.postMessage(build(check));
  else {
    const all = Object.keys(GROUPS).flatMap((g) => CASES[set][g].map((c, i) => [g, i, c]));
    parentPort.postMessage(all.filter((_, i) => i % of === part).map(([group, i, c]) => ({ group, i, off: play(bases.off, c), on: play(bases.on, c) })));
  }
}

export async function truth(set) {
  const [off, on] = await Promise.all([work({ check: false }), work({ check: true })]);
  let rows;
  try {
    rows = (await Promise.all([0, 1, 2, 3].map((part) => work({ bases: { off, on }, set, part, of: 4 })))).flat();
  } finally {
    for (const b of [off, on]) fs.rmSync(b.dir, { recursive: true, force: true });
  }
  const sum = (list, f) => list.reduce((n, r) => n + f(r), 0);
  const total = (list) => ({ cases: list.length, off: sum(list, (r) => r.off.ok), on: sum(list, (r) => r.on.ok), tokensOff: Math.round(sum(list, (r) => r.off.tokens) / list.length), tokensOn: Math.round(sum(list, (r) => r.on.tokens) / list.length) });
  return {
    set, ...total(rows),
    groups: Object.entries(GROUPS).map(([group, title]) => ({ group, title, ...total(rows.filter((r) => r.group === group)) })),
    misses: rows.filter((r) => !r.on.ok).map((r) => ({ group: r.group, ask: CASES[set][r.group][r.i].ask, why: r.on.why, text: r.on.last })),
  };
}

if (isMainThread && process.argv[1]?.endsWith('truth.mjs')) {
  const r = await truth(process.argv[2] || 'dev');
  for (const g of r.groups) console.log(`${g.title.padEnd(48)} ${String(g.off).padStart(2)} -> ${String(g.on).padStart(2)} of ${String(g.cases).padStart(2)}   tokens ${g.tokensOff} -> ${g.tokensOn}`);
  console.log(`${r.cases} cases: ${r.off} without the checks, ${r.on} with them. Tokens added to the request: ${r.tokensOff} -> ${r.tokensOn}`);
  if (process.argv.includes('--misses')) for (const m of r.misses) console.log(`\n[${m.group}] ${m.ask}: ${m.why.join(', ')}\n${m.text}`);
}

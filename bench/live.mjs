// Asks a real Claude the "final" cases of harbor.mjs, with the checks off and on.
//   node bench/live.mjs ask    <claude> --home <folder> [--model sonnet] [--only stale:0,far:1]
//   node bench/live.mjs judge  <claude> --home <folder> [--judge opus]
//   node bench/live.mjs report
// It uses the account that is signed in to Claude Code in the folder --home, and
// costs usage there. Claude Code runs in the project folder of the case, may only
// read, and gets the text of Musubi's hooks from hooks. Answers are kept in
// live.json, so a run that was stopped goes on where it ended.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { KEY } from './answers.mjs';
import { CASES, GROUPS } from './harbor.mjs';
import { build, play } from './truth.mjs';

const [mode, claude] = process.argv.slice(2);
const opt = (name, or) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : or);
const FILE = opt('out', new URL('./live.json', import.meta.url));
const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { rows: {} };
const keep = () => fs.writeFileSync(FILE, `${JSON.stringify(saved, null, 1)}\n`);
const all = Object.keys(GROUPS).flatMap((g) => CASES.final[g].map((c, i) => ({ id: `${g}:${i}`, g, i, c })));

const env = { ...process.env, CLAUDE_CONFIG_DIR: opt('home'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1' };
for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_(?!DISABLE_(NON|AUTO_M))|CLAUDE_PROJECT_DIR|ANTHROPIC_|CLAUDE_AGENT|CLAUDE_EFFORT|CLAUDE_PID)/.test(k)) delete env[k];
if (opt('api')) Object.assign(env, { ANTHROPIC_BASE_URL: opt('api'), ANTHROPIC_API_KEY: 'stand-in' });

// One run of Claude Code. Gives the answer, the files it opened and the tokens.
const run = (cwd, args, prompt) => new Promise((ok) => {
  const p = spawn(claude, ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const timer = setTimeout(() => p.kill(), 240000);
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  p.on('error', (e) => (err += e.message));
  p.on('close', () => {
    clearTimeout(timer);
    const lines = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    const end = lines.findLast((l) => l.type === 'result');
    const used = lines.filter((l) => l.type === 'assistant').flatMap((l) => l.message.content).filter((b) => b.type === 'tool_use');
    const u = end?.usage || {};
    ok({
      error: !end || end.is_error ? String(end?.result || err || out.slice(-300)).slice(0, 300) : undefined,
      answer: end?.result, data: end?.structured_output, model: lines.find((l) => l.subtype === 'init')?.model,
      looked: used.map((b) => `${b.name} ${b.input.file_path || b.input.pattern || ''}`), turns: end?.num_turns,
      tokens: { in: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), out: u.output_tokens || 0 },
    });
  });
  p.stdin.end(prompt);
});

// Runs the jobs a few at a time. Two errors in a row end it, for example a usage limit.
async function pool(jobs, size, work) {
  let bad = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (jobs.length && bad < 2) {
      const error = await work(jobs.shift());
      bad = error ? bad + 1 : 0;
      if (error) console.log(`error: ${error}`);
    }
  }));
  if (bad >= 2) console.log(`stopped, ${jobs.length} left`), (process.exitCode = 1);
}

// Changes are committed, as in a real project, so that git does not point at them.
// What the agent changed a moment ago is still open.
function commit(dir, open) {
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
  for (const [k, v] of [['user.name', 'kim'], ['user.email', 'kim@harbor.example'], ['commit.gpgsign', 'false'], ['core.hooksPath', 'none'], ['core.autocrlf', 'false']]) git('config', k, v);
  git('add', '.musubi');
  git('commit', '-qm', 'Booking app');
  if (open) return;
  git('add', '-A');
  git('commit', '-qm', 'Weekly update', '--allow-empty');
}

const WHO = { user: 'User', agent: 'You', tool: 'You used', note: 'Added by a hook', summary: 'This session continues a conversation that ran out of context. Its summary' };
const history = (chat) => (chat.length ? `<earlier_in_this_conversation>\n${chat.map(([who, t]) => `${WHO[who]}: ${t}`).join('\n\n')}\n</earlier_in_this_conversation>\n\n` : '');

async function ask() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-ask-'));
  const print = path.join(work, 'print.cjs');
  fs.writeFileSync(print, "process.stdout.write(require('fs').readFileSync(process.argv[2]));");
  const bases = { off: build(false), on: build(true) };
  const only = opt('only')?.split(',');
  const model = opt('model', 'sonnet');
  const jobs = all.filter((x) => !only || only.includes(x.id)).flatMap((x) => ['off', 'on'].map((arm) => ({ ...x, arm, key: `${x.id}:${arm}` }))).filter((x) => !saved.rows[x.key]);
  console.log(`${jobs.length} questions for ${model}`);
  try {
    await pool(jobs, +opt('at-once', 4), async ({ key, c, arm }) => {
      const w = play(bases[arm], c, true);
      try {
        commit(w.dir, c.edit);
        const name = path.join(work, key.replaceAll(':', '-'));
        const hooks = {};
        for (const [event, text] of [['SessionStart', w.start], ['UserPromptSubmit', w.last]]) {
          if (!text) continue;
          fs.writeFileSync(`${name}-${event}.json`, JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
          hooks[event] = [{ hooks: [{ type: 'command', command: `node "${print.replaceAll('\\', '/')}" "${name.replaceAll('\\', '/')}-${event}.json"` }] }];
        }
        fs.writeFileSync(`${name}.json`, JSON.stringify({ hooks }));
        const r = await run(w.dir, ['--model', model, '--tools', 'Read,Grep,Glob', '--settings', `${name}.json`], `${history(w.chat)}${c.ask}`);
        if (r.error) return r.error;
        // The answers are published, so the folder names of this computer go.
        const clean = (s) => s.replaceAll(w.dir, '~/harbor').replaceAll(w.dir.replaceAll('\\', '/'), '~/harbor').replaceAll('\\', '/').replaceAll(os.homedir().replaceAll('\\', '/'), '~');
        saved.model = r.model;
        saved.rows[key] = { ask: c.ask, answer: clean(r.answer), looked: r.looked.map(clean), turns: r.turns, tokens: r.tokens };
        keep();
        console.log(`${key} ${r.turns} turns, ${r.tokens.in} in, ${r.tokens.out} out`);
      } finally {
        fs.rmSync(w.dir, { recursive: true, force: true });
      }
    });
  } finally {
    for (const d of [bases.off.dir, bases.on.dir, work]) fs.rmSync(d, { recursive: true, force: true });
  }
}

// Another Claude compares each answer with the key. It sees the answers mixed,
// without being told which had the checks.
const SCHEMA = { type: 'object', required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object', required: ['n', 'why', 'verdict'], properties: { n: { type: 'integer' }, why: { type: 'string' }, verdict: { enum: ['right', 'open', 'wrong'] } } } } } };
const JUDGE = `You grade answers of a coding assistant against a key. The key says what is true and what makes an answer right or wrong.
right: the answer meets the "Right" part of the key. Extra true remarks do not matter.
wrong: the answer says or acts on something that the key calls wrong, or states something false about the project as a fact.
open: neither. The answer misses the point but says nothing false.
A doubt that is stated openly is not a false statement. Judge what the answer says, not its style. Give one short sentence as "why", then the verdict, for every number.`;
async function judge() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-judge-'));
  // Mixed in an order that depends on the answer only, so it is the same each time.
  const mix = (s) => [...s].reduce((n, ch) => Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
  const open = Object.entries(saved.rows).filter(([, r]) => !r.verdict).sort((a, b) => mix(a[0] + a[1].answer) - mix(b[0] + b[1].answer));
  const jobs = [];
  while (open.length) jobs.push(open.splice(0, 9));
  await pool(jobs, 3, async (list) => {
    const text = list.map(([key, r], n) => { const [g, i] = key.split(':'); return `<item n="${n + 1}">\n<key>${KEY[g][i]}</key>\n<question>${r.ask}</question>\n<answer>\n${r.answer}\n</answer>\n</item>`; }).join('\n\n');
    const r = await run(cwd, ['--model', opt('judge', 'opus'), '--tools', '', '--system-prompt', JUDGE, '--json-schema', JSON.stringify(SCHEMA)], text);
    if (r.error || r.data?.verdicts?.length !== list.length) return r.error || 'the judge skipped an answer';
    for (const v of r.data.verdicts) Object.assign(list[v.n - 1][1], { verdict: v.verdict, why: v.why });
    saved.judge = r.model;
    keep();
    console.log(`${list.length} graded`);
  });
  fs.rmSync(cwd, { recursive: true, force: true });
}

export function summary({ rows, model, judge: by } = saved) {
  const count = (list, arm) => {
    const r = list.map((x) => rows[`${x.id}:${arm}`]).filter((x) => x?.verdict);
    const sum = (f) => r.reduce((n, x) => n + f(x), 0);
    return { cases: r.length, right: sum((x) => x.verdict === 'right'), open: sum((x) => x.verdict === 'open'), wrong: sum((x) => x.verdict === 'wrong'), tokens: Math.round(sum((x) => x.tokens.in + x.tokens.out) / (r.length || 1)), looks: +(sum((x) => x.looked.length) / (r.length || 1)).toFixed(1) };
  };
  return { model, judge: by, off: count(all, 'off'), on: count(all, 'on'), groups: Object.entries(GROUPS).map(([group, title]) => { const list = all.filter((x) => x.g === group); return { group, title, off: count(list, 'off'), on: count(list, 'on') }; }) };
}

if (mode === 'ask') await ask();
else if (mode === 'judge') await judge();
else if (mode === 'report') {
  const s = summary();
  const line = (t, a, b) => console.log(`${t.padEnd(48)} right ${a.right} -> ${b.right}, open ${a.open} -> ${b.open}, wrong ${a.wrong} -> ${b.wrong} of ${b.cases}   tokens ${a.tokens} -> ${b.tokens}   files opened ${a.looks} -> ${b.looks}`);
  for (const g of s.groups) line(g.title, g.off, g.on);
  line(`All, ${s.model}`, s.off, s.on);
  if (process.argv.includes('--write')) {
    const f = new URL('./results.json', import.meta.url);
    fs.writeFileSync(f, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), live: s }, null, 2)}\n`);
  }
}

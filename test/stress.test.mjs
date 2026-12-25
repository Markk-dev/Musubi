// Broken, hostile and very large input. Nothing here may throw, hang or stop an agent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as c from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { parse } from '../skills/musubi/scripts/transcript.mjs';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const temp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
let x = 5;
const rnd = (n) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), (x >>> 9) % n);
const BITS = ['`', '```\n', 'musubi:', ' decision(api) ', '[replaces k0001]', '[keys: a, b]', '../', '\\', '/api/', 'why ', 'overview of ', 'never ', '\n', '\r\n', '\t', '\0', '\u202e', '😀', '結び', 'é', '"', "'", '<pasted_content id="1">', '</pasted_content>', '{', '}', '$&', '$1', '%s', 'k0001', 'TS2345', 'a'.repeat(70), '....', '((((', '-----BEGIN PRIVATE KEY-----', '=', ':', '\u2028', '1'.repeat(40), 'error ', '…'];
const junk = () => Array.from({ length: 1 + rnd(24) }, () => BITS[rnd(BITS.length)]).join(rnd(2) ? ' ' : '');

test('two thousand random texts go through every function', () => {
  const events = Array.from({ length: 40 }, (_, i) => ({ e: 'tie', id: `k0${String(i).padStart(3, '0')}`, at: new Date(1.78e12 + i * 6e6).toISOString(), type: c.TYPES[i % 6], cord: ['api', 'db', 'ui'][i % 3], text: junk() || 'x', keys: [junk()], links: i ? [[c.RELATIONS[i % 4], `k0${String(rnd(40)).padStart(3, '0')}`]] : [] }));
  const g = c.buildGraph(events);
  const index = c.buildIndex(g);
  for (let i = 0; i < 2000; i++) {
    const s = junk();
    const r = c.recall(g, s, { index, sourceOf: () => junk(), missing: () => rnd(2) === 1 });
    assert.ok(r.tokens < 1600, `${r.tokens} tokens`);
    for (const f of [c.terms, c.extractKeys, c.parseLines, c.findRules, c.redact, c.headline, c.estimateTokens, c.foldOutput, c.readTask]) f(s);
    c.excerpt(s, junk(), junk());
    c.findTwin(g, 'rule', s);
  }
  c.renderAnchor(g);
  c.renderCompactBrief(g);
});

test('long input stays fast', () => {
  const g = c.buildGraph([{ e: 'tie', id: 'k0001', at: '2026-01-01T00:00:00Z', type: 'rule', cord: 'api', text: 'Always validate request bodies', keys: [], links: [] }]);
  const big = { words: 'validate the request body in the handler '.repeat(8000), slashes: 'a/'.repeat(100000), dots: '.'.repeat(300000), ticks: '`'.repeat(200000), camel: 'aB'.repeat(100000), dashes: '-'.repeat(200000), under: 'a_'.repeat(100000), line: 'x'.repeat(300000), quotes: 'password="'.repeat(20000), never: 'never '.repeat(50000), equals: 'token='.repeat(40000), at: 'a://b:'.repeat(40000) };
  for (const [name, s] of Object.entries(big)) {
    const t = performance.now();
    c.recall(g, s);
    c.redact(s);
    c.parseLines(s);
    c.findRules(s);
    c.foldOutput(s);
    c.excerpt(s.slice(0, 8000), 'why validate');
    const ms = performance.now() - t;
    assert.ok(ms < 1500, `${name} took ${Math.round(ms)} ms`);
  }
});

test('transcripts with broken lines are read as far as possible', () => {
  const good = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'fine' }] } });
  for (const bad of ['{', 'null', '[]', '1', '""', '{"type":"user"}', '{"type":"user","message":{"content":[null]}}', '{"type":"response_item","payload":{"type":"message","content":[null]}}', '{"type":"assistant","message":{"content":[{"type":"tool_use"}]}}'])
    assert.equal(parse(`${bad}\n${good}\n${bad}`).turns.filter((r) => r.text === 'fine').length, 1, bad);
});

test('records with missing or wrong fields do not stop the rest', (t) => {
  const s = Store.create(temp(t));
  s.tie({ type: 'rule', cord: 'api', text: 'Always validate request bodies with Zod' });
  const at = new Date().toISOString();
  for (const e of [{ e: 'tie', id: 'k1111', at }, { e: 'tie', id: 'k1112', at, text: 5, type: 'rule' }, { e: 'tie', id: 'k1113', at, text: 'ok text', type: 'nonsense', links: 'x', keys: {} }, { e: 'tie', id: 'k1114', at, text: 'fine text', type: 'fact', links: [null, ['needs']], keys: [null, 3] }, { e: 'archive', id: 'k9999', at }, { e: 'later', id: 'k1111', at }]) fs.appendFileSync(s.logFile, JSON.stringify(e) + '\n');
  const g = s.graph();
  assert.match(c.recall(g, 'validate the request').text, /Zod/);
  assert.match(c.renderAnchor(g).text, /Zod/);
  s.verify(g);
});

test('every hook of every agent survives bad input', async (t) => {
  const dir = temp(t);
  Store.create(dir).tie({ type: 'rule', text: 'Always validate request bodies with Zod' });
  const env = { ...process.env, CLAUDE_PROJECT_DIR: '' };
  const events = ['SessionStart', 'Replay', 'UserPromptSubmit', 'BeforeAgent', 'beforeSubmitPrompt', 'Stop', 'AfterAgent', 'afterAgentResponse', 'PreCompact', 'PreCompress', 'PostToolUse', 'SessionEnd', 'Unknown'];
  const inputs = ['', '{', 'null', '[]', '{"prompt":null}', JSON.stringify({ session_id: '../../x', cwd: dir, prompt: { a: 1 }, transcript_path: dir, tool_name: 'Bash', tool_response: { stdout: null } })];
  const run = (event, input) => new Promise((ok) => {
    const p = spawn(process.execPath, [CLI, 'hook', event, '--agent', ['claude', 'codex', 'gemini', 'cursor'][rnd(4)]], { cwd: dir, env });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => ok({ event, input, code, out }));
    p.stdin.end(input);
  });
  const jobs = events.flatMap((e) => inputs.map((i) => [e, i]));
  while (jobs.length) for (const r of await Promise.all(jobs.splice(0, 8).map((j) => run(...j)))) {
    assert.equal(r.code, 0, `${r.event} ${r.input}`);
    if (r.out && !/^Musubi keeps/.test(r.out)) JSON.parse(r.out);
  }
  assert.ok(!fs.existsSync(path.join(dir, '..', 'x.json')));
});

for (const [agent, on] of Object.entries({
  claude: { start: 'SessionStart', prompt: 'UserPromptSubmit', reply: 'Stop', compact: 'PreCompact' },
  codex: { start: 'SessionStart', prompt: 'UserPromptSubmit', reply: 'Stop', compact: 'PreCompact' },
  gemini: { start: 'SessionStart', prompt: 'BeforeAgent', reply: 'AfterAgent', compact: 'PreCompress' },
  cursor: { prompt: 'beforeSubmitPrompt', reply: 'afterAgentResponse' },
})) test(`${agent}: install, decide, compact, ask why, remove`, (t) => {
  const dir = temp(t);
  const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8' });
  assert.equal(cli('init', '--agent', agent).status, 0);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: '' };
  const hook = (event, input) => {
    const r = spawnSync(process.execPath, [CLI, 'hook', event, '--agent', agent], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ session_id: 'a', conversation_id: 'a', cwd: dir, ...input }) });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  if (on.start) hook(on.start, { source: 'startup' });
  hook(on.prompt, { prompt: 'Never edit rows in the ledger table' });
  const reply = 'Haproxy closes a quiet socket after 60 seconds, and the platform team will not raise that limit.\nmusubi: decision(api) Stream replies over SSE, not WebSocket';
  hook(on.reply, { last_assistant_message: reply, prompt_response: reply, text: reply });
  const store = new Store(dir);
  assert.deepEqual([...store.graph().knots.values()].map((k) => k.type).sort(), ['decision', 'rule']);
  if (on.compact) hook(on.compact, { trigger: 'auto' });
  if (on.start) {
    const back = agent === 'gemini' ? hook(on.prompt, { prompt: 'go on' }) : hook(on.start, { source: 'compact' });
    assert.match(back, /ledger/i);
    assert.match(back, /SSE/);
    assert.match(hook(on.prompt, { prompt: 'why do we stream replies over SSE?' }), /60 seconds/);
  } else {
    // Cursor reads a rules file, and the agent asks for the rest.
    assert.match(fs.readFileSync(path.join(dir, '.cursor/rules/musubi.mdc'), 'utf8'), /ledger[\s\S]*SSE/i);
    assert.match(cli('pull', 'why do we stream replies over SSE?').stdout, /60 seconds/);
  }
  const doctor = cli('doctor');
  assert.equal(doctor.status, 0, doctor.stdout);
  assert.match(cli('status').stdout, /2 records in force/);
  assert.equal(cli('remove').status, 0);
  assert.equal(new Store(dir).graph().knots.size, 2);
});

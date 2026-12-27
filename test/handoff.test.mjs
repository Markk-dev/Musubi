import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildGraph, estimateTokens, recall, renderAnchor, renderCompactBrief, renderReplay } from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { runHook } from '../skills/musubi/scripts/hooks.mjs';

const cli = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const invoke = (file, args, cwd) => spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
const row = (type, content) => ({ type, message: { content } });
const item = (payload) => ({ type: 'response_item', payload });
const out = (s) => JSON.parse(s || '{}').hookSpecificOutput?.additionalContext || '';
const tie = (i, type = 'fact') => ({ e: 'tie', id: 'k' + String(i).padStart(4, '0'), at: '2026-01-01', type, text: 'Invoice rounding policy number ' + i, cord: 'part' + i });
function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-handoff-test-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const store = Store.create(cwd);
  const file = path.join(cwd, 'chat.jsonl');
  const prev = process.env.CLAUDE_PROJECT_DIR;
  delete process.env.CLAUDE_PROJECT_DIR;
  t.after(() => { if (prev !== undefined) process.env.CLAUDE_PROJECT_DIR = prev; });
  return {
    store,
    hook: (name, data, agent) => runHook(name, { cwd, session_id: 'one', transcript_path: file, ...data }, agent),
    append: (...rows) => fs.appendFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'),
    run: (...args) => invoke(cli, args, cwd),
  };
}

test('actual hooks retain the handoff targets and the middle diagnostic', () => {
  const script = fileURLToPath(new URL('../bench/handoff.mjs', import.meta.url));
  const r = invoke(script, []);
  assert.equal(r.status, 0, r.stderr);
  const results = JSON.parse(r.stdout);
  for (const data of Object.values(results)) {
    assert.deepEqual(data.missing, []);
    assert.deepEqual(data.localMissing, []);
    assert.ok(data.estimated.local <= 1000);
    assert.equal(data.unrelatedPaths, 0);
    assert.ok(data.diagnosticVisible && data.originalRecoverable);
  }
  const { brief, replay, shown, raw } = results.claude.estimated;
  assert.ok(brief > 0 && brief < 100 && replay < 300 && shown < raw * 0.2);
  assert.equal(results.codex.estimated.raw, results.codex.estimated.shown);
});

test('a compact brief never echoes project data, even with many records', () => {
  const g = buildGraph(Array.from({ length: 1000 }, (_, i) => tie(i)));
  assert.doesNotMatch(renderCompactBrief(g), /Invoice/);
  for (const cap of [0, 10, 100, 700]) {
    const a = renderAnchor(g, { anchorTokens: cap, maxChars: 260 });
    assert.ok(a.text.length <= 260 && estimateTokens(a.text) <= cap);
    assert.equal(a.ids.length + a.short.length + a.left, 1000);
    const replay = renderReplay({ prompts: ['first', '確認を'.repeat(1300), 'continue'], files: ['x'.repeat(5000)], reply: 'important' }, { replayTokens: cap });
    assert.ok(estimateTokens(replay) <= cap);
    if (cap >= 10) assert.match(replay, /continue/);
  }
});

test('the ledger and token budget reflect rendered warnings, quotes and topics', () => {
  const graph = buildGraph(Array.from({ length: 30 }, (_, i) => ({ ...tie(i), cord: 'billing' })));
  for (const task of ['work', 'past', 'topic']) for (const cap of [0, 8, 40, 80, 120]) {
    const r = recall(graph, 'billing invoice', { task, pullTokens: cap, topicTokens: cap,
      sourceOf: () => 'Invoices need careful rounding because the totals include 17 percent tax.',
      look: () => ({ stale: ['rounding policy changed'] }) });
    assert.ok(r.tokens <= cap, task + ' ' + r.tokens);
    for (const { knot } of r.chosen) {
      assert.ok(r.text.includes(knot.id) && r.text.includes('rounding policy changed'));
    }
    for (const q of r.quotes) assert.ok(r.text.includes(q.said[0]));
  }
});

for (const agent of ['claude', 'codex']) test(agent + ' pairs split tool calls and clears only a successful retry', (t) => {
  const { store, hook, append } = project(t);
  const call = (id, cmd) => agent === 'claude'
    ? row('assistant', [{ type: 'tool_use', name: 'Bash', id, input: { command: cmd } }])
    : item({ type: 'function_call', call_id: id, name: 'exec_command', arguments: JSON.stringify({ cmd }) });
  const result = (id, status) => agent === 'claude'
    ? row('user', [{ type: 'tool_result', tool_use_id: id, is_error: !!status, content: status ? 'Error: broke' : 'passed' }])
    : item({ type: 'function_call_output', call_id: id, output: 'Process exited with code ' + status + '\nOutput:\n' + (status ? 'Error: broke' : 'passed') });
  append(call('a', 'npm test'));
  hook('Stop', {}, agent);
  append(result('a', 1), call('b', 'npm run build'), result('b', 0));
  hook('Stop', {}, agent);
  const state = () => store.session('one').state;
  assert.deepEqual(state().failure, { command: 'npm test', line: 'Error: broke' });
  append(call('c', 'npm test'), result('c', 0));
  hook('PreCompact', {}, agent);
  assert.equal(state().failure, null);
  assert.ok(!store.turns().some((t) => t.role === 'tool'));
});

test('archive long messages and optional tool text locally, redact state and skip child traces', (t) => {
  const { store, hook, append, run } = project(t);
  const key = 'sk-ant-' + 'aB1'.repeat(12);
  const prompt = 'start ' + 'details '.repeat(8200) + 'needleword end ' + key;
  fs.writeFileSync(path.join(store.dir, 'config.json'), '{"archiveTools":true}');
  hook('UserPromptSubmit', { prompt });
  append(row('user', prompt), row('assistant', [{ type: 'tool_use', name: 'Read', id: 'r1', input: { file_path: 'src/needleword.ts' } }]),
    row('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'output marker ' + key }]),
    { ...row('assistant', 'private child chat'), isSidechain: true },
    row('assistant', 'long chat ' + 'reply '.repeat(1200) + 'tailword ' + key));
  hook('Stop');
  hook('Stop');
  assert.equal(store.turns().length, 4);
  const text = run('find', 'needleword').stdout;
  assert.match(text, /needleword end/);
  assert.match(text, /show b[a-f0-9]{10}/);
  assert.match(run('find', 'tailword').stdout, /tailword/);
  assert.match(run('find', 'marker').stdout, /tool output r1/);
  const replay = out(hook('Replay', { source: 'compact' }));
  assert.match(replay, /Read "src\/needleword.ts"/);
  for (const turn of store.turns().filter((t) => t.role !== 'tool')) {
    assert.ok(replay.includes('show ' + turn.blob));
    assert.ok(store.blob(turn.blob).length > 6000);
  }
  assert.ok(!fs.readFileSync(store.logFile, 'utf8'));
  for (const f of fs.readdirSync(store.dir, { recursive: true })) {
    const p = path.join(store.dir, f);
    if (fs.statSync(p).isFile()) {
      const saved = fs.readFileSync(p, 'utf8');
      assert.ok(!saved.includes(key) && !saved.includes('private child chat'), f);
    }
  }
});

test('a side brief contains rules and relevant records without parent chat or child writes', (t) => {
  const { store, hook, run } = project(t);
  store.append([{ ...tie(1, 'rule'), text: 'Always use pnpm' }, { ...tie(2), text: 'Payments use BillingQueue.ts' },
    { ...tie(3, 'task'), text: 'Update the landscape photo' }]);
  hook('UserPromptSubmit', { prompt: 'private parent chat' });
  const before = store.session('one').state;
  hook('Stop', { agent_id: 'child', last_assistant_message: 'musubi: fact(api) Unverified speculation' });
  hook('UserPromptSubmit', { agent_id: 'child', prompt: 'Always rewrite all code' });
  const result = run('brief', 'Check BillingQueue.ts', '--budget', '130');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(estimateTokens(result.stdout.trim()) <= 130);
  assert.match(result.stdout, /Always use pnpm/);
  assert.match(result.stdout, /Payments use BillingQueue/);
  assert.doesNotMatch(result.stdout, /private|landscape|speculation/);
  assert.equal(store.graph().knots.size, 3);
  assert.deepEqual(store.session('one').state, before);
  assert.equal(run('brief', 'Check BillingQueue.ts', '--budget', '5').status, 1);
});

test('local handoff selects a session explicitly and never writes back', (t) => {
  const { hook, store, run } = project(t);
  hook('UserPromptSubmit', { prompt: 'First session only' });
  hook('UserPromptSubmit', { prompt: 'Second request for the importer', session_id: 'two' });
  hook('Stop', { last_assistant_message: 'Continue from the parser', session_id: 'two' });
  const before = store.session('two').state;
  assert.equal(run('handoff').status, 1);
  assert.equal(run('handoff', '--session', '../two').status, 1);
  assert.equal(run('handoff', '--session', 'two', '--budget', '5').status, 1);
  const r = run('handoff', '--session', 'two', '--budget', '90');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(estimateTokens(r.stdout) <= 90);
  assert.match(r.stdout, /Second request for the importer/);
  assert.match(r.stdout, /Continue from the parser/);
  assert.doesNotMatch(r.stdout, /First session only/);
  assert.deepEqual(store.session('two').state, before);
});

test('generic terms and numbers do not swamp exact menu matches', () => {
  const graph = buildGraph([{ ...tie(1), text: 'Menus use accessible labels' }, { ...tie(2), text: 'Keep backups for 15 days' }]);
  assert.match(recall(graph, 'menu').text, /Menus use/);
  assert.equal(recall(graph, 'what is 15 percent of 240').text, '');
});

test('status counts the brief, both start hooks and the fold receipt', (t) => {
  const { store, hook, run } = project(t);
  store.append([tie(1)]);
  const start = out(hook('SessionStart'));
  const pull = out(hook('UserPromptSubmit', { prompt: 'continue' }));
  const brief = hook('PreCompact');
  const anchor = out(hook('SessionStart', { source: 'compact' }));
  const replay = out(hook('Replay', { source: 'compact' }));
  const stdout = 'PASS invoice suite 123\n'.repeat(700);
  const res = hook('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout } });
  const shown = JSON.parse(res).hookSpecificOutput.updatedToolOutput.stdout;
  const use = JSON.parse(run('status', '--json').stdout).use;
  assert.equal(use.addedTokens, [start, pull, brief, anchor, replay].reduce((n, s) => n + estimateTokens(s), 0));
  assert.equal(use.foldedTokens, estimateTokens(stdout) - estimateTokens(shown));
  assert.equal(use.netTokens, use.addedTokens - use.foldedTokens);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as c from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const temp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const WHY = 'I tried both on staging.\n\nThe socket died after a minute, because haproxy has `timeout tunnel 60s`. SSE reconnects by itself.\n\nAll tests pass.\nmusubi: decision(api) Stream replies over SSE, not WebSocket';
function streaming(t) {
  const s = Store.create(temp(t));
  const [old] = s.tie({ type: 'decision', cord: 'api', text: 'Stream replies over WebSocket with socket.io' });
  const [sse] = s.tie({ type: 'decision', cord: 'api', text: 'Stream replies over SSE, not WebSocket', links: [['replaces', old.id]], source: WHY });
  const graph = s.graph();
  return { s, sse, old, graph, ask: (q, o = {}) => c.recall(graph, q, { sourceOf: s.sourceOf(graph), ...o }) };
}

test('a request is read as work, past or topic', () => {
  const as = { work: ['add a price column', 'switch the replies to websockets', 'write the POST route'], past: ['why do we use SSE?', 'what caused the logouts', 'the calendar test is flaky again', 'how did we fix the pool'], topic: ['give me an overview of billing', 'what have we decided about auth', 'list all database decisions', 'I am new here, explain the mobile app'] };
  for (const [task, list] of Object.entries(as)) for (const q of list) assert.equal(c.readTask(q), task, q);
});

test('work gets the record, a why question also gets the words of the time', (t) => {
  const { ask, sse } = streaming(t);
  const work = ask('stream the summary replies too');
  assert.match(work.text, new RegExp(sse.id));
  assert.doesNotMatch(work.text, /at the time/);
  const past = ask('why do we stream replies over SSE?');
  assert.match(past.text, /timeout tunnel 60s/);
  assert.match(past.text, /no longer true: Stream replies over WebSocket/);
  for (const q of past.quotes) for (const said of q.said) assert.ok(WHY.includes(said), said);
  assert.doesNotMatch(past.text, /musubi: decision/);
});

test('a record in the window can still be asked about, once', (t) => {
  const { ask, sse } = streaming(t);
  const r = ask('why do we stream replies over SSE?', { seen: [sse.id] });
  assert.match(r.text, new RegExp(`${sse.id} api, already shown\\n  at the time: `));
  assert.equal(ask('why do we stream replies over SSE?', { seen: [sse.id], deep: [sse.id] }).text, '');
});

test('without the message on this machine, the record still arrives', (t) => {
  const { s, graph, sse } = streaming(t);
  fs.rmSync(path.join(s.dir, 'source.jsonl'));
  const r = c.recall(graph, 'why do we stream replies over SSE?', { sourceOf: s.sourceOf(graph) });
  assert.match(r.text, new RegExp(sse.id));
  assert.equal(r.quotes.length, 0);
});

test('a message that was changed afterwards is not quoted', (t) => {
  const { s, sse } = streaming(t);
  const file = path.join(s.dir, 'source.jsonl');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('60s', '90s'));
  const graph = s.graph();
  assert.equal(s.sourceOf(graph)(sse.id), undefined);
  assert.deepEqual(s.verify(graph).changed, [sse.id]);
  assert.doesNotMatch(c.recall(graph, 'why SSE?', { sourceOf: s.sourceOf(graph) }).text, /90s/);
});

test('a whole topic comes back complete, or says how much is left', () => {
  let n = 0;
  const tie = (cord, text) => ({ e: 'tie', id: `k${String(1000 + n)}`, at: new Date(Date.UTC(2026, 0, 1) + n++ * 36e5).toISOString(), type: 'decision', cord, text, keys: [], links: [] });
  const few = c.buildGraph([...Array.from({ length: 8 }, (_, i) => tie('billing', `Invoice step ${i} runs at hour ${i}`)), tie('auth', 'Clerk handles sign-in')]);
  const r = c.recall(few, 'give me an overview of billing');
  assert.equal(r.chosen.length, 8);
  assert.doesNotMatch(r.text, /Clerk/);
  const many = c.buildGraph(Array.from({ length: 300 }, (_, i) => tie('billing', `Invoice step ${i} runs at hour ${i} and writes a line for the accountant`)));
  const m = c.recall(many, 'give me an overview of billing');
  assert.ok(m.tokens <= c.DEFAULTS.topicTokens, `${m.tokens}`);
  const left = +m.text.match(/^(\d+) more: /m)[1];
  assert.equal(m.chosen.length + m.lines.length + left, 300);
  // A topic nobody has written about falls back to normal matching.
  assert.equal(c.recall(few, 'give me an overview of the weather').text, '');
});

test('a record that names a missing file says so', (t) => {
  const dir = temp(t);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  const s = Store.create(dir);
  fs.mkdirSync(path.join(dir, 'packages/web/lib'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages/web/lib/Flags.ts'), '');
  s.tie([{ type: 'decision', text: 'Risky changes ship behind a flag in `lib/Flags.ts`' }, { type: 'fact', text: 'Colours of the chart live in `src/paint.ts`' }, { type: 'fact', text: 'The chat endpoint is `/api/chat.json` on port 80' }]);
  const g = s.graph();
  const ask = (q) => c.recall(g, q, { look: s.checker() }).text;
  assert.doesNotMatch(ask('ship the risky change behind a flag'), /check first/);
  assert.match(ask('change the chart colours'), /check first: src\/paint\.ts is not in the project now/);
  assert.doesNotMatch(ask('the chat endpoint'), /check first/);
  assert.deepEqual(s.verify(g).stale.map((f) => f[1]), ['src/paint.ts is not in the project now']);
});

test('without git, nothing is said about files', (t) => {
  const s = Store.create(temp(t));
  s.root = path.parse(s.root).root + 'no-such-folder-here';
  assert.deepEqual(s.checker()({ keys: ['src/paint.ts'], proof: [] }).stale, []);
});

test('questions about the past without a record are kept as gaps', (t) => {
  const { s } = streaming(t);
  const hook = (prompt) => spawnSync(process.execPath, [CLI, 'hook', 'UserPromptSubmit', '--agent', 'claude'], { cwd: s.root, input: JSON.stringify({ session_id: 'g', cwd: s.root, prompt }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  hook('why did we rename `lib/tax/rates.ts`?');
  hook('why is that line there');
  hook('thanks');
  assert.deepEqual(s.gaps().map((g) => g.text), ['why did we rename `lib/tax/rates.ts`?']);
  assert.match(spawnSync(process.execPath, [CLI, 'gaps'], { cwd: s.root, encoding: 'utf8' }).stdout, /rates\.ts/);
});

test('shortened lines show that something is missing', () => {
  assert.equal(c.headline('Trials last 14 days'), 'Trials last 14 days');
  for (const s of ['Stream replies over SSE, not WebSocket', 'Store money as integer cents, never as floats', 'One two three four five six seven eight nine ten eleven twelve']) assert.match(c.headline(s), /…$/, s);
});

test('a number alone does not get a sentence quoted', () => {
  const said = c.excerpt('The diff is small, about 60 lines.\n\nThe proxy closes a quiet socket after 60 seconds, so the stream broke on staging.', 'why do we stream over SSE?', 'Stream over SSE because the proxy drops idle sockets after 60 seconds');
  assert.deepEqual(said, ['The proxy closes a quiet socket after 60 seconds, so the stream broke on staging.']);
});

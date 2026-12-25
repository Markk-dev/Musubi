import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as k from '../skills/musubi/scripts/check.mjs';
import { recall, renderAnchor } from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { parse } from '../skills/musubi/scripts/transcript.mjs';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
function project(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  const put = (f, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    if (body === null) fs.rmSync(path.join(dir, f));
    else fs.writeFileSync(path.join(dir, f), body);
  };
  for (const [f, body] of Object.entries(files)) put(f, body);
  return { dir, put, store: Store.create(dir) };
}
let n = 0;
const rec = (text, more = {}) => ({ id: `k${++n}xyz`, type: 'decision', cord: 'api', by: 'agent', at: new Date(2026, 0, n).toISOString(), links: [], lost: [], text, ...more });

test('names, numbers and pairs are read out of a record', () => {
  const c = k.claims('Set `TZ=UTC` and `clockSkewInMs` to 15,000 in src/auth/clock.ts, see `fly deploy --strategy canary`');
  assert.deepEqual([...c.pairs], [['TZ', 'UTC']]);
  for (const name of ['TZ', 'clockSkewInMs', 'src/auth/clock.ts', '--strategy']) assert.ok(c.names.includes(name), name);
  assert.ok(!c.names.includes('canary'));
  assert.deepEqual(c.numbers, ['15000']);
  assert.deepEqual(k.claims('We use JavaScript, WebSocket and GraphQL').names, []);
  assert.deepEqual(k.numbersIn('1,284 tests, 15_000 ms, 212.4 ms, 09:45, eu-central-1, 23P01, p95'), ['1284', '15000', '212.4', '09:45']);
});

test('a record that still fits the code costs nothing, a changed one says what is there now', (t) => {
  const p = project(t, { 'src/limits.ts': 'export const RATE_LIMIT = 120;\n', 'package.json': '{"dependencies":{"drizzle-orm":"^1.0.0"}}' });
  p.store.tie([{ type: 'decision', cord: 'api', text: 'The rate limit is 120 requests per minute' }, { type: 'decision', cord: 'db', text: 'Drizzle is the ORM for every query' }]);
  const ask = (q) => recall(p.store.graph(), q, { look: p.store.checker() }).text;
  assert.doesNotMatch(ask('what is the rate limit'), /check first/);
  assert.doesNotMatch(ask('which orm for this query'), /check first/);

  p.put('src/limits.ts', "export const other = 7;\nexport const limits = { RATE_LIMIT: 120 };\n");
  assert.doesNotMatch(ask('what is the rate limit'), /check first/, 'another way to write the same');
  p.put('src/limits.ts', null);
  p.put('lib/config.ts', 'export const RATE_LIMIT = 120;\n');
  assert.doesNotMatch(ask('what is the rate limit'), /check first/, 'moved to another file');

  p.put('lib/config.ts', 'export const RATE_LIMIT = 300;\n');
  assert.match(ask('what is the rate limit'), /check first: lib\/config\.ts now has "export const RATE_LIMIT = 300;"/);
  p.put('lib/config.ts', '');
  assert.match(ask('what is the rate limit'), /check first: RATE_LIMIT is not in the project now/);
  p.put('package.json', '{"dependencies":{"kysely":"^1.0.0"}}');
  assert.match(ask('which orm for this query'), /check first: drizzle is not in package\.json now/);
  assert.match(renderAnchor(p.store.graph(), { look: p.store.checker() }).text, /120 requests per minute \(check first: /);
});

test('a detail nobody said or saw is marked, and the mark goes when the code has it', (t) => {
  const p = project(t);
  const save = (text, heard) => p.store.tie({ type: 'fact', cord: 'x', text }, { heard: () => heard })[0].knot.lost;
  assert.deepEqual(save('The export takes 340 ms', ['p95 412 ms']), ['340']);
  assert.deepEqual(save('The import takes 212 ms', ['p95 212.4 ms']), []);
  assert.deepEqual(save('The hall holds 20 people', ['twenty people fit in']), []);
  assert.deepEqual(save('CI runs 1284 tests', ['Tests 1,284 passed']), []);
  assert.deepEqual(save('The crash came from `parseSlot`', ['TypeError in the parser']), ['parseSlot']);
  const ask = () => recall(p.store.graph(), 'the crash in parseSlot', { look: p.store.checker() }).text;
  assert.match(ask(), /unconfirmed: parseSlot came from no file, output or message/);
  p.put('src/slot.ts', 'export function parseSlot() {}\n');
  assert.doesNotMatch(ask(), /unconfirmed/);
  // Without a transcript nobody can tell, so nothing is claimed.
  assert.deepEqual(p.store.tie({ type: 'fact', text: 'The queue holds 9,000 jobs' })[0].knot.lost, []);
});

test('the transcript tells what was heard, and the agent\'s own words are not in it', () => {
  const row = (type, content) => JSON.stringify({ type, message: { content } });
  const claude = parse([row('user', 'cap it at 45'), row('assistant', [{ type: 'text', text: 'It is 99 now' }, { type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'x' } }]), row('user', [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'took 31 ms' }] }])].join('\n'));
  assert.equal(claude.heard.filter(Boolean).join('|'), 'cap it at 45|took 31 ms');
  assert.ok(claude.size > 0 && claude.acts === 1);
  const codex = parse([{ type: 'message', role: 'assistant', content: [{ text: 'It is 99 now' }] }, { type: 'function_call_output', output: 'took 31 ms' }].map((payload) => JSON.stringify({ type: 'response_item', payload })).join('\n'));
  assert.deepEqual(codex.heard, ['took 31 ms']);
});

test('the same statement with a new value replaces the old one, a lookalike does not', () => {
  const kind = (a, b) => k.clash(rec(b), rec(a));
  assert.equal(kind('Trials last 14 days and need no card', 'Trials last 21 days and need no card'), 'value');
  assert.equal(kind('After five attempts a job moves to the dead queue', 'After three attempts a job moves to the dead queue'), 'value');
  assert.equal(kind('The app ships to Vercel; the worker runs on Fly in Frankfurt', 'The app ships to Vercel; the worker runs on Railway in Frankfurt'), 'value');
  assert.equal(kind('Never use the service key in the browser code', 'Use the service key in the browser code'), 'flip');
  assert.equal(kind('Logouts came from skew; `clockSkew` is now 15000', 'The new image drifts, so `clockSkew` is 60000'), 'flip');
  assert.equal(kind('Resend sends transactional mail from the harbor domain', 'Postmark sends transactional mail from the harbor domain'), 'maybe');
  for (const [a, b] of [
    ['Module 3 handles the import of rooms', 'Module 4 handles the import of rooms'],
    ['The import runs in step 2 of the release', 'The import runs in step 3 of the release'],
    ['Team invites expire after 72 hours and work once', 'Password resets expire after 2 hours and work once'],
    ['Refunds over 500 euros need approval from an owner', 'Refunds over 200 euros need approval from a manager'],
    ['Invoice PDFs stay in the bucket for ten years', 'Receipt PDFs stay in the bucket for two years'],
    ['The page loads in 200 ms after 3 retries', 'The page loads in 300 ms after 4 retries'],
  ]) assert.equal(kind(a, b), null, `${a} / ${b}`);
});

test('nothing the agent writes overrules the user, and nothing unconfirmed replaces a record', (t) => {
  const old = rec('Never deploy to production on Friday', { type: 'rule', by: 'user' });
  const next = rec('Deploy to production on Friday', { type: 'rule' });
  const s = k.settle([old, next]);
  assert.equal(s.drop.size, 0);
  assert.match(s.note.get(next.id), /the user stated .*ask which one holds/);
  assert.equal(k.settle([old, { ...next, by: 'user' }]).drop.get(old.id), next.id);

  const p = project(t);
  const [a] = p.store.tie({ type: 'decision', cord: 'billing', text: 'Trials last 14 days and need no card' });
  p.store.tie({ type: 'decision', cord: 'billing', text: 'Trials last 60 days and need no card' }, { heard: () => ['nothing of the kind'] });
  assert.equal(p.store.graph().knots.get(a.id).status, 'live');
  const [c] = p.store.tie({ type: 'decision', cord: 'billing', text: 'Trials last 21 days and need no card' }, { heard: () => ['make it 21 days'] });
  assert.ok(c.knot.links.some(([rel]) => rel === 'replaces'));
  // It can be taken back.
  const id = c.knot.links[0][1];
  assert.equal(p.store.graph().knots.get(id).status, 'superseded');
  p.store.mark('restore', [id]);
  assert.equal(p.store.graph().knots.get(id).status, 'live');
});

test('a question about a decision nobody made is answered with that', (t) => {
  const p = project(t);
  p.store.tie([{ type: 'decision', cord: 'jobs', text: 'BullMQ runs the background work' }, { type: 'decision', cord: 'mail', text: 'Mail goes out from `mail.harbor.example`' }]);
  const ask = (q) => recall(p.store.graph(), q);
  for (const q of ['why did we pick Kafka for the background work?', 'when did we move to hetzner?', 'who decided on the logo?', 'who chose the name harbor?']) assert.ok(ask(q).nothing, q);
  assert.match(ask('why did we pick Kafka for the background work?').text, /No record covers Kafka/);
  for (const q of ['why did we pick BullMQ?', 'why is the button red', 'did the build pass?', 'should we use Kafka?', "why don't we use Kafka?", 'how do we sort this list', 'what did you change', 'run it again']) assert.ok(!ask(q).nothing, q);
});

test('the checks can be switched off', (t) => {
  const p = project(t, { 'a.ts': 'const LIMIT = 5000;\n' });
  fs.writeFileSync(path.join(p.dir, '.musubi/config.json'), '{"check":false}');
  const s = new Store(p.dir);
  s.tie([{ type: 'decision', text: 'The `LIMIT` is 5000' }, { type: 'decision', text: 'The `LIMIT` is 6000' }], { heard: () => [''] });
  assert.doesNotMatch(fs.readFileSync(s.logFile, 'utf8'), /proof|lost|replaces/);
  assert.equal(recall(s.graph(), 'why did we pick Kafka?', s.config).text, '');
});

test('doctor names what no longer fits and what disagrees', (t) => {
  const p = project(t, { 'src/a.ts': 'export const PAGE_SIZE = 50;\n' });
  p.store.tie([{ type: 'fact', cord: 'ui', text: 'A list page shows 50 rows, set by `PAGE_SIZE`' }, { type: 'rule', cord: 'ui', text: 'Always sort the room list by floor' }, { type: 'rule', cord: 'ui', text: 'Do not sort the room list by floor' }]);
  p.put('src/a.ts', 'export const PAGE_SIZE = 80;\n');
  const out = spawnSync(process.execPath, [CLI, 'doctor'], { cwd: p.dir, encoding: 'utf8' });
  assert.match(out.stdout, /No longer fits the project:\n {2}k\w{4} src\/a\.ts now has "export const PAGE_SIZE = 80;"/);
  assert.match(out.stdout, /Two records disagree:\n {2}k\w{4} gives way to k\w{4}/);
});

test('odd text never breaks a check, and long text stays fast', () => {
  const bits = ['`', '``', '`a', '1,', '1_', '9'.repeat(400), 'why did we use ', '???', 'x'.repeat(5000), '`' + 'y='.repeat(60) + '`', '\\', '(', '[', '$1', '😀', 'k7f3a', '.*', '\n', 'not ', '12:30:45', '--', 'a/b/c.ts'];
  let x = 5;
  const r = (m) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) >>> 8) % m;
  const t0 = performance.now();
  for (let i = 0; i < 1500; i++) {
    const text = Array.from({ length: r(7) }, () => bits[r(bits.length)]).join(' ');
    for (const p of k.patterns(text)) new RegExp(p);
    k.findProof(text, [{ file: 'a.ts', text }]);
    k.unsupported(text, [text]);
    k.settle([rec(text), rec(`${text} not`)]);
    k.asksDecision(text) && k.nameless(text, () => [text], () => false);
    k.checkProof(['a.ts', 'x', ['1']], () => text, () => []);
  }
  assert.ok(performance.now() - t0 < 4000, `${performance.now() - t0} ms`);
});

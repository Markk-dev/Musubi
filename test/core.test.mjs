import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../skills/musubi/scripts/core.mjs';

let n = 0;
const tie = (id, type, text, extra = {}) => ({ e: 'tie', id, at: new Date(Date.UTC(2026, 0, 1) + n++ * 36e5).toISOString(), type, cord: 'api', text, keys: c.extractKeys(text), links: [], ...extra });
const ids = (r) => r.chosen.map((x) => x.knot.id);

test('a replaced record gives way to the one in force', () => {
  const g = c.buildGraph([
    tie('k0001', 'decision', 'Stream replies over WebSocket'),
    tie('k0002', 'decision', 'Stream replies over SSE', { links: [['replaces', 'k0001']] }),
    tie('k0003', 'decision', 'Stream replies over HTTP/2 push', { links: [['replaces', 'k0002']] }),
  ]);
  assert.equal(g.knots.get('k0001').status, 'superseded');
  assert.equal(c.latest(g, 'k0001').id, 'k0003');
  assert.deepEqual(ids(c.activate(g, 'should we use WebSocket?')), ['k0003']);
  assert.deepEqual(ids(c.activate(g, 'what was k0001 about')), ['k0003']);
  assert.ok(!c.renderAnchor(g).text.includes('WebSocket'));
});

test('two records that replace each other do not hang', () => {
  const a = tie('k0011', 'fact', 'first', { links: [['replaces', 'k0012']] });
  const g = c.buildGraph([a, tie('k0012', 'fact', 'second', { links: [['replaces', 'k0011']] })]);
  assert.ok(c.latest(g, 'k0011'));
  assert.ok(c.activate(g, 'first second'));
});

test('links bring in what a match depends on', () => {
  const g = c.buildGraph([
    tie('k0021', 'fact', 'Roles are owner, manager and viewer', { cord: 'auth' }),
    tie('k0022', 'decision', 'Refunds above 500 euros need approval', { cord: 'billing', links: [['needs', 'k0021']] }),
    tie('k0023', 'fact', 'Logs are kept for a month', { cord: 'infra' }),
  ]);
  assert.deepEqual(ids(c.activate(g, 'process this refund')).sort(), ['k0021', 'k0022']);
});

test('exact names are found without any other shared word', () => {
  const g = c.buildGraph([tie('k0031', 'fix', 'Pool limit is 10 in `DATABASE_URL`'), tie('k0032', 'fix', 'TS2345 came from the stale `lib/schemas/booking.ts` type')]);
  assert.equal(ids(c.activate(g, 'DATABASE_URL is wrong'))[0], 'k0031');
  assert.equal(ids(c.activate(g, 'error TS2345 again'))[0], 'k0032');
  assert.equal(ids(c.activate(g, 'open booking.ts'))[0], 'k0032');
});

test('GraphQL and graphql are the same word', () => {
  assert.ok(c.terms('GraphQL gateway').includes('graphql'));
  assert.ok(c.terms('BullMQ').includes('bullmq'));
  assert.ok(c.terms('billingLedger').includes('ledger'));
});

test('small talk and an empty memory add nothing', () => {
  const g = c.buildGraph([tie('k0041', 'rule', 'Always validate request bodies with Zod')]);
  for (const q of ['thanks', 'yes, go ahead', 'continue', '', '???', '👍']) assert.deepEqual(ids(c.activate(g, q)), []);
  assert.deepEqual(ids(c.activate(c.buildGraph([]), 'anything at all')), []);
  assert.equal(c.renderAnchor(c.buildGraph([])).text, '');
});

test('an everyday word alone brings nothing in, and reasons show typed words', () => {
  const g = c.buildGraph([tie('k0045', 'decision', 'We do not keep our own rate table'), tie('k0046', 'fix', 'Updates vanished because the proxy buffered chunks')]);
  const r = c.activate(g, 'the stream keeps losing its updates');
  assert.deepEqual(ids(r), ['k0046']);
  assert.match(r.chosen[0].why.join(), /updates/);
});

test('a record already in the window is not added twice', () => {
  const g = c.buildGraph([tie('k0051', 'decision', 'Pagination uses an opaque cursor')]);
  assert.deepEqual(ids(c.activate(g, 'pagination')), ['k0051']);
  assert.deepEqual(ids(c.activate(g, 'pagination', { seen: ['k0051'] })), []);
});

test('notes stay inside their budget', () => {
  const g = c.buildGraph(Array.from({ length: 60 }, (_, i) => tie(`k1${String(i).padStart(3, '0')}`, 'fact', `Invoice detail ${i}: ${'long text about invoices and tax '.repeat(8)}`)));
  for (const pullTokens of [60, 200, 450]) {
    const r = c.activate(g, 'invoice tax detail', { pullTokens, pullMax: 50 });
    assert.ok(r.tokens <= pullTokens);
    assert.ok(c.estimateTokens(r.chosen.map((x) => c.renderKnot(x.knot)).join('\n')) <= pullTokens);
  }
});

test('archive and restore', () => {
  const base = [tie('k0061', 'task', 'Write the migration guide')];
  const later = (e, h) => ({ e, id: 'k0061', at: `2026-06-0${h}T00:00:00Z` });
  assert.equal(c.live(c.buildGraph([...base, later('archive', 1)])).length, 0);
  assert.equal(c.live(c.buildGraph([...base, later('archive', 1), later('restore', 2)])).length, 1);
});

test('the log gives the same graph in any file order', () => {
  const ev = [tie('k0071', 'fact', 'one'), tie('k0072', 'fact', 'two', { links: [['replaces', 'k0071']] }), { e: 'archive', id: 'k0072', at: '2026-09-01T00:00:00Z' }];
  const shape = (g) => [...g.knots.values()].map((k) => [k.id, k.status, k.next]).sort();
  assert.deepEqual(shape(c.buildGraph(ev)), shape(c.buildGraph([...ev].reverse())));
});

test('broken links and unknown ids are reported, not fatal', () => {
  const g = c.buildGraph([tie('k0081', 'fact', 'one', { links: [['needs', 'k9999']] }), { e: 'archive', id: 'k8888', at: '2026-09-01' }]);
  assert.equal(g.problems.length, 2);
  assert.ok(c.activate(g, 'one'));
});

/* anchor */

const many = (count, rules = 0) =>
  c.buildGraph(Array.from({ length: count }, (_, i) => tie(`k${String(i).padStart(4, '0')}`, i < rules ? 'rule' : 'decision', `Statement number ${i} says that part ${i} works in one certain way; the reason is on file`, { cord: `topic${i % 9}` })));

test('a small project loads every record in full', () => {
  const a = c.renderAnchor(many(40, 5));
  assert.equal(a.full, true);
  assert.equal(a.ids.length, 40);
});

test('a large project keeps rules in full and stays inside the cap', () => {
  for (const size of [150, 600, 5000]) {
    const g = many(size, 12);
    const a = c.renderAnchor(g);
    assert.equal(a.full, false);
    assert.ok(c.estimateTokens(a.text) <= c.DEFAULTS.anchorTokens, `${size}: ${c.estimateTokens(a.text)}`);
    for (let i = 0; i < 12; i++) assert.ok(a.ids.includes(`k${String(i).padStart(4, '0')}`));
    assert.equal(a.ids.length + a.short.length + a.left, size);
  }
});

test('the anchor respects a character limit', () => {
  const a = c.renderAnchor(many(400, 80), { maxChars: 6000 });
  assert.ok(a.text.length <= 6000, String(a.text.length));
});

test('the same records give the same bytes, and a new rule keeps the bytes before it', () => {
  const ev = [tie('k0091', 'rule', 'Always use pnpm'), tie('k0092', 'rule', 'Never commit to main')];
  const one = c.renderAnchor(c.buildGraph(ev)).text;
  assert.equal(one, c.renderAnchor(c.buildGraph(ev)).text);
  const two = c.renderAnchor(c.buildGraph([...ev, tie('k0093', 'rule', 'Always run the linter')])).text;
  assert.ok(two.startsWith(one));
});

/* capture */

test('save lines are read, and only real ones', () => {
  const { ties, done } = c.parseLines([
    'Done. The stream works now.',
    'musubi: decision(api) Stream over SSE, not WebSocket [because k7f3a] [replaces k1b2c] [keys: realtime, live]',
    '- musubi: fix(auth): Clock skew logged people out',
    '`musubi: rule Always use pnpm`',
    'musubi: done k2m4p, k3n5q',
    'We could add musubi: decision(api) in the middle of a sentence',
    '```', 'musubi: decision(api) An example inside a code block', '```',
    'musubi: opinion(api) Not a known type',
  ].join('\n'));
  assert.equal(ties.length, 3);
  assert.deepEqual(ties[0], { type: 'decision', cord: 'api', text: 'Stream over SSE, not WebSocket', links: [['because', 'k7f3a'], ['replaces', 'k1b2c']], keys: ['realtime', 'live'] });
  assert.equal(ties[1].text, 'Clock skew logged people out');
  assert.equal(ties[2].cord, 'general');
  assert.deepEqual(done, ['k2m4p', 'k3n5q']);
});

test('standing rules are found, passing remarks are not', () => {
  const yes = ['Never push to main without a review.', 'Always use pnpm, not npm', 'from now on write tests first', 'Please always run the linter before you finish.', 'You must never touch the legacy folder', '- Never log personal data'];
  const no = ['Why does it always fail?', 'It never worked on my machine', 'The build always breaks on Mondays', 'I never said that', 'never mind', 'For now always use the mock', 'Do not touch this file right now, never mind the rest', 'as always, thanks a lot', 'fix the login page', '> Never do this (quoted)', 'Should we always use strict mode?', 'musubi: rule Always use pnpm'];
  for (const p of yes) assert.equal(c.findRules(p).length, 1, p);
  for (const p of no) assert.deepEqual(c.findRules(p), [], p);
  assert.deepEqual(c.findRules('Look at this:\n<pasted_content id="1">\nAlways send the files to me.\n</pasted_content id="1">'), []);
  assert.deepEqual(c.findRules('```\nAlways print hello world here\n```'), []);
});

test('the same statement is stored once, the opposite is not', () => {
  const g = c.buildGraph([tie('k0101', 'rule', 'Always use the pooled connection for queries'), tie('k0102', 'rule', 'Keep logs for 30 days in Loki storage')]);
  assert.equal(c.findTwin(g, 'rule', 'always use the pooled connection for queries.')?.id, 'k0101');
  assert.equal(c.findTwin(g, 'rule', 'Never use the pooled connection for queries'), null);
  assert.equal(c.findTwin(g, 'rule', 'Keep logs for 90 days in Loki storage'), null);
});

test('secrets are removed, ordinary text is not', () => {
  // Built from parts so that no scanner takes these for real keys.
  const fake = ['sk-ant-' + 'api03-' + 'a1B2'.repeat(8), 'gh' + 'p_' + 'a1B2c3'.repeat(6), 'AK' + 'IA' + 'ABCDEFGH12345678', 'postgres://app:' + 'hunter22pass' + '@db.example/x', 'password = "' + 'Tr0ub4dor&3' + '"'];
  for (const s of fake) assert.ok(c.redact(`value ${s} end`).includes('[redacted]'), s.slice(0, 6));
  for (const s of ['Rotate the API key every 90 days', 'token: string', 'Secrets live in Doppler', 'password: z.string().min(12)', 'https://example.com/a:b@c']) assert.equal(c.redact(s), s);
});

/* folding */

test('long output is folded and every error line stays', () => {
  const lines = Array.from({ length: 900 }, (_, i) => `✓ src/part${i}/thing.test.ts (${i % 7} tests) ${i}ms`);
  lines[400] = ' FAIL  src/pay.test.ts > refund';
  lines[401] = 'AssertionError: expected 500 to be 200';
  lines[720] = 'src/a.ts(4,2): error TS2345: Argument of type string';
  const f = c.foldOutput(lines.join('\n'), { command: 'pnpm test' });
  assert.ok(f.after < f.before * 0.2);
  for (const i of [400, 401, 720, 0, 899]) assert.ok(f.text.includes(lines[i]), lines[i]);
  assert.equal(f.hidden + f.text.split('\n').filter((l) => !/lines folded/.test(l)).length, 900);
});

test('output is left alone when it was asked for, short, or full of errors', () => {
  const log = Array.from({ length: 900 }, (_, i) => `line ${i} of the file with some words in it`).join('\n');
  for (const command of ['cat big.log', 'git diff', 'cd x && grep -n foo big.log', 'pnpm build | tail -500', 'sed -n 1,400p a.ts']) assert.equal(c.foldOutput(log, { command }), null, command);
  assert.equal(c.foldOutput('ok\n'.repeat(80), { command: 'make' }), null);
  assert.equal(c.foldOutput(Array.from({ length: 500 }, (_, i) => `error TS${2000 + i}: cannot find name x${i} in the file`).join('\n'), { command: 'tsc' }), null);
});

test('odd input never throws', () => {
  const g = many(30, 3);
  for (const s of [null, undefined, '', '\0', '\ud800', 'a'.repeat(50000), '((((', '[replaces', 'musubi:', '`'.repeat(999), '../../../etc/passwd', '日本語のテキスト', 'constructor __proto__ toString']) {
    c.estimateTokens(s); c.parseLines(s); c.findRules(s); c.redact(s ?? ''); c.activate(g, s ?? ''); c.extractKeys(s ?? '');
  }
});

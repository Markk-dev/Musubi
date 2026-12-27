// Runs the real Claude Code program against a stand-in model on this machine and
// checks what it sends. No account and no network are used.
//   node bench/claude-code.mjs <path to claude>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderCompactBrief } from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';

const claude = process.argv[2] || 'claude';
const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-live-'));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-home-'));

/* the stand-in model */
const requests = [];
let plan = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (!req.url.startsWith('/v1/messages')) return res.writeHead(404).end('{}');
    if (req.url.includes('count_tokens')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1000}');
    const r = JSON.parse(body);
    const main = JSON.stringify(r.messages).includes('musubi-live-test');
    if (main) requests.push(r);
    const say = (main && plan.shift()) || { type: 'text', text: 'ok' };
    const usage = { input_tokens: 1000, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const block = say.type === 'text' ? { type: 'text', text: '' } : { type: 'tool_use', id: `toolu_${requests.length}`, name: say.name, input: {} };
    const delta = say.type === 'text' ? { type: 'text_delta', text: say.text } : { type: 'input_json_delta', partial_json: JSON.stringify(say.input) };
    const stop = say.type === 'text' ? 'end_turn' : 'tool_use';
    const message = { id: `msg_${requests.length}`, type: 'message', role: 'assistant', model: r.model, content: [], stop_reason: null, stop_sequence: null, usage };
    if (!r.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...message, content: [say.type === 'text' ? say : { ...block, input: say.input }], stop_reason: stop }));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ type: 'message_start', message }, { type: 'content_block_start', index: 0, content_block: block }, { type: 'content_block_delta', index: 0, delta }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } }, { type: 'message_stop' }])
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

const run = (cmd, args) => new Promise((ok) => {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: 'stand-in', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_(?!DISABLE)|CLAUDE_PROJECT_DIR|ANTHROPIC_AUTH|CLAUDE_AGENT)/.test(k)) delete env[k];
  const p = spawn(cmd, args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const timer = setTimeout(() => p.kill(), 50000);
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => (clearTimeout(timer), ok({ code, out })));
});
const text = (r) => r.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((c) => c.text || (typeof c.content === 'string' ? c.content : (c.content || []).map((x) => x.text || '').join('\n')) || '').join('\n'))).join('\n');
const step = (name, ok) => (console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}`), ok || (process.exitCode = 1));

try {
  await run(process.execPath, [CLI, 'init', '--agent', 'claude']);
  const store = new Store(dir);
  store.tie(Array.from({ length: 160 }, (_, i) => ({ type: 'decision', cord: `part${i % 7}`, text: `Module ${i} handles case number ${i * 3} in its own special way, as agreed in review ${i}` })));
  store.tie({ type: 'rule', cord: 'db', text: 'Never edit rows in `billing_ledger`' });
  const [sse] = store.tie({ type: 'decision', cord: 'api', text: 'Stream replies over SSE because the proxy drops idle sockets' });
  fs.writeFileSync(path.join(dir, 'noisy.mjs'), 'for (let i = 0; i < 600; i++) console.log(i === 300 ? "FAIL src/pay.test.ts" : `ok test ${i} passed in src/dir${i}/file.test.ts`);');

  const id = crypto.randomUUID();
  plan = [{ type: 'tool_use', name: 'Bash', input: { command: 'node noisy.mjs', description: 'Run the tests' } }, { type: 'text', text: 'The tests ran. nginx collects small chunks of 16 kB before it passes them on.\nmusubi: fix(api) Chunks were buffered until `X-Accel-Buffering: no` was set' }];
  const one = await run(claude, ['-p', 'musubi-live-test: should replies stream over SSE sockets? Run the tests.', '--session-id', id, '--allowedTools', 'Bash', '--model', 'sonnet', '--output-format', 'json']);
  if (!requests.length) console.log(one.out.slice(0, 1500));
  const [a, b] = requests;
  assert.ok(a, 'Claude Code did not reach the local model stub');
  step('the start text reaches the model', text(a).includes('Project memory (musubi)') && text(a).includes('Never edit rows in `billing_ledger`'));
  step('the matching record is added to the request', text(a).includes(`${sse.id} decision api`));
  step('long output arrives folded, with the failing line', b && /lines folded/.test(text(b)) && text(b).includes('FAIL src/pay.test.ts') && !text(b).includes('dir120/'));
  step('the save line becomes a record', new Store(dir).graph().knots.size === 163);
  step('the second request repeats the first one word for word', b && JSON.stringify(b.messages).slice(0, 2000) === JSON.stringify(a.messages).slice(0, 2000));

  requests.length = 0;
  plan = [{ type: 'text', text: '<summary>musubi-live-test. Short summary.</summary>' }];
  const two = await run(claude, ['-p', '/compact', '--resume', id, '--model', 'sonnet', '--output-format', 'json']);
  step('the summary request carries the brief', requests.some((r) => text(r).includes(renderCompactBrief(store.graph()))));
  if (process.exitCode) console.log(two.out.slice(0, 800));

  requests.length = 0;
  plan = [{ type: 'text', text: 'ok' }];
  await run(claude, ['-p', 'musubi-live-test: why were the chunks buffered?', '--resume', id, '--model', 'sonnet', '--output-format', 'json']);
  const last = requests[0] ? text(requests[0]) : '';
  step('after compaction the records are back', last.includes('Never edit rows in `billing_ledger`') && last.includes('Short summary'));
  step('after compaction the last request is replayed', /(?:Latest|Previous|Original|Earlier) request[^\n]*should replies stream over SSE sockets/.test(last));
  step('a why question brings the words of the time', last.includes('at the time: "') && last.includes('nginx collects small chunks of 16 kB'));
  step('the old command output is gone', !last.includes('ok test 5 passed'));
  const log = path.join(dir, '.musubi/errors.log');
  step('no hook reported an error', !fs.existsSync(log));
  if (fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8'));
  if (process.argv.includes('--show')) console.log('\n' + last.slice(0, 6000));
} finally {
  server.close();
  for (const d of [dir, home]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

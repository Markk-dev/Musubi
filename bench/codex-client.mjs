// The installed Codex app-server's generated protocol is authoritative.
// A single isolated, ephemeral, tool-free benchmark conversation at a time.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';

export async function connect(cwd, model, limit) {
  const child = spawn('codex', ['app-server', '--stdio', '-c', 'model_context_window=' + limit,
    '-c', 'model_reasoning_effort="low"'], { cwd, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const pending = new Map();
  let serial = 0, active, threadId;
  const send = (packet) => child.stdin.write(JSON.stringify(packet) + '\n');
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  const fail = (e) => {
    active?.reject(e);
    for (const r of pending.values()) r.reject(e);
    pending.clear();
  };
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.on('exit', () => fail(Error('Codex app-server exited')));
  createInterface({ input: child.stdout }).on('line', (line) => {
    const { method, id, params, error, result } = JSON.parse(line);
    if (method && id != null) return send({ id, error: { code: -32601, message: 'Tools disabled for benchmark' } });
    if (id != null) {
      const p = pending.get(id);
      pending.delete(id);
      if (error) p?.reject(Error(error.message));
      else p?.resolve(result);
      return;
    }
    if (!active || params?.threadId !== threadId) return;
    if (method === 'model/rerouted') active.reject(Error('Model was rerouted'));
    if (method === 'thread/tokenUsage/updated') active.usage = params.tokenUsage;
    if (method === 'item/completed') {
      const it = params.item;
      if (it.type === 'agentMessage') active.text += it.text;
      if (it.type === 'contextCompaction') active.compactions++;
    }
    if (method === 'turn/completed') {
      const { status, error } = params.turn;
      if (status !== 'completed') active.reject(Error(error?.message || status));
      else active.resolve({ text: active.text, usage: active.usage, compactions: active.compactions });
    }
  });
  async function bounded(fn) {
    let timer;
    try {
      return await Promise.race([fn(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Codex request timeout')), 150000);
      })]);
    } finally { clearTimeout(timer); }
  }
  async function start() {
    const r = await bounded(() => rpc('thread/start', { model, cwd, ephemeral: true, isolatedDynamicTools: true,
      environments: [], dynamicTools: [], baseInstructions: 'You are a JavaScript engineer. Use only the supplied material.',
      developerInstructions: 'Continue the same programming task across stages. Follow current user specifications over stale reports. No tools.' }));
    assert.ok(r.isolatedDynamicTools && !r.instructionSources.length, 'This Codex version cannot isolate the benchmark');
    assert.equal(r.model, model);
    threadId = r.thread.id;
  }
  async function step(text, context = {}) {
    const compact = text === null;
    const result = await bounded(() => new Promise((resolve, reject) => {
      active = { resolve, reject, text: '', compactions: 0 };
      const promise = compact ? rpc('thread/compact/start', { threadId }) :
        rpc('turn/start', { threadId, input: [{ type: 'text', text, text_elements: [] }], effort: 'low', additionalContext: context });
      promise.catch(reject);
    }));
    active = null;
    assert.equal(result.compactions, Number(compact), 'Unexpected compaction count');
    if (!compact) assert.ok(result.text && result.usage?.last?.inputTokens > 0, 'No metered response');
    return result;
  }
  async function close() {
    if (child.pid && child.exitCode === null && !child.killed) {
      const exited = once(child, 'exit');
      if (child.kill()) await exited;
    }
  }
  try {
    await bounded(() => rpc('initialize', { clientInfo: { name: 'musubi_bench', title: 'Musubi usage comparison', version: '0.1' }, capabilities: { experimentalApi: true } }));
    send({ method: 'initialized' });
    await start();
    return { step, start, close };
  } catch (e) { await close(); throw e; }
}

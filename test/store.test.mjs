import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store, findRoot } from '../skills/musubi/scripts/store.mjs';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const temp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const run = (cwd, ...args) => new Promise((ok) => {
  const p = spawn(process.execPath, [CLI, ...args], { cwd });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => ok({ code, out }));
});

test('twenty processes writing at once lose nothing', async (t) => {
  const dir = temp(t);
  Store.create(dir);
  const done = await Promise.all(Array.from({ length: 20 }, (_, i) => run(dir, 'tie', 'fact', `Fact number ${i} about part ${i * 7}`, '--cord', 'load')));
  assert.deepEqual(done.filter((r) => r.code), []);
  const s = new Store(dir);
  assert.equal(s.graph().knots.size, 20);
  assert.deepEqual(s.badLines, []);
  assert.ok(!fs.existsSync(path.join(dir, '.musubi/lock')));
});

test('a broken line is skipped and the next record is safe', (t) => {
  const s = Store.create(temp(t));
  s.tie({ type: 'fact', text: 'The first fact on file' });
  fs.appendFileSync(s.logFile, '{"e":"tie","id":"k12'); // a crash in the middle of a write
  s.tie({ type: 'fact', text: 'Another thing entirely' });
  assert.equal(s.graph().knots.size, 2);
  assert.deepEqual(s.badLines, [2]);
});

test('a lock left by a crash expires', (t) => {
  const s = Store.create(temp(t));
  const lock = path.join(s.dir, 'lock');
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(lock, old, old);
  assert.equal(s.tie({ type: 'fact', text: 'Written after a crash' })[0].isNew, true);
});

test('the log only grows', (t) => {
  const s = Store.create(temp(t));
  const [a] = s.tie({ type: 'decision', text: 'Use Prisma for the database' });
  const before = fs.readFileSync(s.logFile, 'utf8');
  s.tie({ type: 'decision', text: 'Use Drizzle for the database', links: [['replaces', a.id]] });
  s.mark('archive', [a.id]);
  assert.ok(fs.readFileSync(s.logFile, 'utf8').startsWith(before));
});

test('a replacement keeps the topic, unknown links are dropped and named', (t) => {
  const s = Store.create(temp(t));
  const [a] = s.tie({ type: 'decision', text: 'Use Prisma for the database', cord: 'db' });
  const [b] = s.tie({ type: 'decision', text: 'Use Drizzle for the database', links: [['replaces', a.id], ['needs', 'k9zzz']] });
  assert.equal(b.knot.cord, 'db');
  assert.deepEqual(b.missing, [['needs', 'k9zzz']]);
});

test('secrets never reach the disk', (t) => {
  const s = Store.create(temp(t));
  const key = 'sk-ant-' + 'api03-' + 'Zz9'.repeat(12);
  s.tie({ type: 'fact', text: `The key is ${key}`, source: `use ${key}` });
  s.saveTurns('s', [{ role: 'user', text: `here: ${key}`, at: '' }]);
  s.saveBlob(`KEY ${key}`);
  const all = fs.readdirSync(s.dir, { recursive: true }).filter((f) => fs.statSync(path.join(s.dir, f)).isFile()).map((f) => fs.readFileSync(path.join(s.dir, f), 'utf8')).join('');
  assert.ok(!all.includes(key));
});

test('a folder without .musubi is left alone', async (t) => {
  const dir = temp(t);
  assert.equal(findRoot(dir), null);
  const r = await run(dir, 'tie', 'fact', 'something');
  assert.equal(r.code, 1);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('commands work end to end', async (t) => {
  const dir = temp(t);
  Store.create(dir);
  const a = await run(dir, 'tie', 'decision', 'Stream replies over WebSocket', '--cord', 'api');
  const id = a.out.match(/k[0-9a-z]{4}/)[0];
  const b = await run(dir, 'tie', 'decision', 'Stream replies over SSE because the proxy drops idle sockets', '--replaces', id);
  const id2 = b.out.match(/k[0-9a-z]{4}/)[0];
  assert.match((await run(dir, 'pull', 'why does the websocket keep dropping')).out, new RegExp(id2));
  assert.match((await run(dir, 'pull', 'websocket', '--why')).out, /score/);
  const shown = await run(dir, 'show', id2);
  assert.match(shown.out, /Before .*WebSocket/);
  assert.match((await run(dir, 'show', id)).out, /superseded[\s\S]*Now: .*SSE/);
  assert.equal(JSON.parse((await run(dir, 'list', '--json')).out).length, 1);
  assert.equal(JSON.parse((await run(dir, 'list', '--all', '--json')).out).length, 2);
  assert.match((await run(dir, 'drop', id2)).out, /Archived/);
  assert.match((await run(dir, 'pull', 'websocket')).out, /No record matches/);
  assert.match((await run(dir, 'restore', id2)).out, /Restored/);
  assert.equal((await run(dir, 'doctor')).code, 0);
  assert.equal((await run(dir, 'tie', 'opinion', 'x y z')).code, 1);
  assert.equal((await run(dir, 'nonsense')).code, 1);
  assert.match((await run(dir, 'status')).out, /1 records in force/);
});

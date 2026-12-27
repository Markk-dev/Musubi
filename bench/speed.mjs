// How long one prompt hook takes. node bench/speed.mjs --write
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { loadGraph } from './load.mjs';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const env = { ...process.env, CLAUDE_PROJECT_DIR: '' };
const time = (args, cwd, input) => median(Array.from({ length: 9 }, () => {
  const t = performance.now();
  const r = spawnSync(process.execPath, args, { cwd, input, env, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw r.error || new Error(r.stderr);
  return performance.now() - t;
}));
const out = { version: process.versions.node, bare: Math.round(time(['-e', '0'], os.tmpdir())), rows: [] };
for (const n of [100, 1000, 10000]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-speed-'));
  const s = Store.create(dir);
  const { events, sources } = loadGraph(Math.max(0, n - 113));
  s.append(events);
  for (const [id, text] of Object.entries(sources)) s.appendLocal('source.jsonl', { id, at: events[0].at, text });
  const ms = time([CLI, 'hook', 'UserPromptSubmit', '--agent', 'claude'], dir, JSON.stringify({ session_id: 'x', cwd: dir, prompt: 'why did we go with SSE for the assistant replies?' }));
  if (fs.existsSync(path.join(s.dir, 'errors.log')) || s.session('x').state.stats.prompts !== 9) throw new Error('Prompt hook failed');
  out.rows.push([events.length, Math.round(ms)]);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(out);
if (process.argv.includes('--write')) fs.writeFileSync(new URL('./speed.json', import.meta.url), JSON.stringify(out) + '\n');

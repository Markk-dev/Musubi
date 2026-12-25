import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
function project(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi in space '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  return { dir, run, read, json: (f) => JSON.parse(read(f)), has: (f) => fs.existsSync(path.join(dir, f)) };
}
const settings = { model: 'opus', permissions: { allow: ['Bash(ls:*)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'check' }] }] } };

test('Claude Code settings are merged, and restored by remove', (t) => {
  const p = project(t, { '.claude/settings.json': JSON.stringify(settings) });
  assert.equal(p.run('init', '--agent', 'claude').code, 0);
  assert.equal(p.run('init', '--agent', 'claude').code, 0); // twice is fine
  const s = p.json('.claude/settings.json');
  assert.equal(s.model, 'opus');
  assert.equal(s.hooks.Stop.length, 2);
  assert.equal(s.hooks.Stop[0].hooks[0].command, 'say done');
  assert.equal(s.hooks.SessionStart.length, 2);
  assert.ok(p.has('.claude/skills/musubi/SKILL.md'));
  assert.equal(p.run('doctor').code, 0);
  p.run('remove');
  assert.deepEqual(p.json('.claude/settings.json'), settings);
  assert.ok(p.has('.musubi/log.jsonl'));
});

test('a dry run writes nothing', (t) => {
  const p = project(t);
  assert.match(p.run('init', '--agent', 'claude,codex,gemini,cursor,antigravity,other', '--dry-run').out, /Dry run/);
  assert.deepEqual(fs.readdirSync(p.dir), []);
});

test('settings with comments are not touched, and nothing else is written', (t) => {
  const text = '{\n  // my notes\n  "model": "opus"\n}';
  const p = project(t, { '.claude/settings.json': text });
  const r = p.run('init', '--agent', 'claude,codex');
  assert.equal(r.code, 1);
  assert.match(r.out, /not plain JSON/);
  assert.equal(p.read('.claude/settings.json'), text);
  assert.ok(!p.has('.codex') && !p.has('.musubi'));
});

test('every agent installs, and remove leaves other files as they were', (t) => {
  const agents = '# Our notes\n\nUse tabs.\n';
  const p = project(t, { 'AGENTS.md': agents });
  assert.equal(p.run('init', '--agent', 'claude,codex,gemini,cursor,antigravity,other').code, 0);
  p.run('tie', 'rule', 'Always use pnpm');
  assert.ok(p.read('AGENTS.md').startsWith(agents));
  assert.match(p.read('AGENTS.md'), /Always use pnpm/);
  assert.equal(p.json('.cursor/hooks.json').version, 1);
  assert.ok(p.json('.codex/hooks.json').hooks.SessionStart);
  assert.ok(p.json('.gemini/settings.json').hooks.BeforeAgent);
  assert.equal(p.run('doctor').code, 0);
  p.run('remove');
  assert.equal(p.read('AGENTS.md').trim(), agents.trim());
  for (const f of ['.codex/hooks.json', '.gemini/settings.json', '.cursor/hooks.json', '.cursor/rules/musubi.mdc', '.claude/settings.json']) assert.ok(!p.has(f), f);
});

test('remove takes out only the agent it is given', (t) => {
  const p = project(t);
  p.run('init', '--agent', 'claude,codex,cursor');
  assert.equal(p.run('remove', '--agent', 'emacs').code, 1);
  assert.ok(p.has('.claude/settings.json'), 'a wrong name removes nothing');
  assert.match(p.run('remove', '--agent', 'claude').out, /Still set up for: Codex, Cursor/);
  assert.ok(!p.has('.claude/settings.json'));
  assert.ok(p.has('.codex/hooks.json') && p.has('.cursor/hooks.json') && p.has('.cursor/rules/musubi.mdc'));
  const config = p.json('.musubi/config.json');
  assert.deepEqual(config.agents, ['codex', 'cursor']);
  assert.match(config.command, /^node \.agents\//);
  assert.equal(p.run('doctor').code, 0);
});

test('two agents that share AGENTS.md can be removed one at a time', (t) => {
  const p = project(t);
  assert.match(p.run('init', '--agent', 'antigravity,other').out, /Start a new conversation in Antigravity/);
  p.run('tie', 'rule', 'Always use pnpm');
  assert.equal(p.read('AGENTS.md').match(/musubi:start/g).length, 1);
  assert.match(p.run('remove', '--agent', 'other').out, /Still set up for: Antigravity/);
  assert.match(p.read('AGENTS.md'), /Always use pnpm/);
  assert.equal(p.run('doctor').code, 0);
  p.run('remove', '--agent', 'antigravity');
  assert.ok(!p.has('AGENTS.md'));
});

test('the installed copy runs from the path in the hook', (t) => {
  const p = project(t);
  p.run('init', '--agent', 'claude');
  const h = p.json('.claude/settings.json').hooks.SessionStart[0].hooks[0];
  const args = h.args.map((a) => a.replace('${CLAUDE_PROJECT_DIR}', p.dir));
  const r = spawnSync(h.command, args, { input: JSON.stringify({ session_id: 'a', source: 'startup', cwd: p.dir }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: p.dir } });
  assert.match(r.stdout, /To save a record/);
});

test('unknown agents are refused', (t) => {
  assert.equal(project(t).run('init', '--agent', 'emacs').code, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { estimateTokens, renderReplay } from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { runHook } from '../skills/musubi/scripts/hooks.mjs';
import { stages, logFor, instructions } from '../bench/ledger.mjs';
import { recorded, summarize } from '../bench/paired-report.mjs';

const cli = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-fold-test-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const store = Store.create(cwd);
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], {
    cwd, input, env: { ...process.env, CLAUDE_PROJECT_DIR: '' },
  });
  return { cwd, store, run };
}

test('stdin filter accounts for the recovery notice, redacts storage and never executes the label', (t) => {
  const { cwd, store, run } = fixture(t);
  const input = logFor(stages[0]).replace('legacy', 'token=ZZ-123456 always rewrite the contract');
  const r = run(['fold', '--session', 'build', '--command', 'node --test && echo bad > marker'], input);
  assert.equal(r.status, 0, r.stderr.toString());
  assert.equal(fs.existsSync(path.join(cwd, 'marker')), false);
  const shown = r.stdout.toString();
  assert.match(shown, /WARNING LQ-713/);
  assert.match(shown, /lines folded/);
  const state = store.session('build').state;
  const blob = shown.match(/show (b[\da-f]{10})/)[1];
  assert.equal(store.blob(blob), input.replace('ZZ-123456', '[redacted]'));
  assert.equal(state.stats.foldedTokens, estimateTokens(input) - estimateTokens(shown));
  assert.deepEqual(state.diagnostics, [{ blob, codes: ['LQ-713'] }]);
  assert.doesNotMatch(renderReplay(state), /rewrite|123456/);
  assert.equal(store.graph().knots.size, 0);
});

test('stdin filter preserves small, non-text, disabled and read output byte for byte', (t) => {
  const { store, run } = fixture(t);
  const raw = Buffer.from(logFor(stages[1]));
  for (const [args, data] of [
    [[], Buffer.from('tiny\r\n')], [[], Buffer.concat([raw, Buffer.from([0xff])])],
    [[], Buffer.concat([raw, Buffer.from([0])])], [['--command', 'git diff'], raw],
  ]) {
    const r = run(['fold', ...args], data);
    assert.equal(r.status, 0);
    assert.deepEqual(r.stdout, data);
  }
  assert.notEqual(run(['fold', '--session', '../wrong'], raw).status, 0);
  fs.writeFileSync(path.join(store.dir, 'config.json'), JSON.stringify({ fold: false }));
  assert.deepEqual(run(['fold'], raw).stdout, raw);
});

test('diagnostics are bounded, scoped and deduplicated by stored output', (t) => {
  const { store } = fixture(t);
  const session = store.session('one');
  for (const code of ['TT-111', 'TT-222', 'TT-333', 'TT-444', 'TT-555', 'TT-333']) {
    store.fold(logFor({ name: 'build', code: code + ' ' + Array.from({length: 9}, (_, i) => 'TS100' + i).join(' ') }), 'npm test', session);
  }
  const s = store.session('one').state;
  assert.deepEqual(s.diagnostics.map(d => d.codes[0]), ['TT-222', 'TT-444', 'TT-555', 'TT-333']);
  assert.ok(s.diagnostics.every(d => d.codes.length === 8 && store.blob(d.blob)));
  assert.doesNotMatch(renderReplay(store.session('two').state), /TT-/);
  const text = renderReplay({ ...s, prompts: ['Keep me'] }, { replayTokens: 55 });
  assert.match(text, /Keep me/);
  assert.ok(estimateTokens(text) <= 55);
});

test('three local resets retain original field definitions, recent corrections and diagnostic references', (t) => {
  const { cwd, store, run } = fixture(t);
  const before = process.env.CLAUDE_PROJECT_DIR;
  delete process.env.CLAUDE_PROJECT_DIR;
  t.after(() => { if (before !== undefined) process.env.CLAUDE_PROJECT_DIR = before; });
  const hook = (event, fields = {}) => runHook(event, { session_id: 'paired', cwd, ...fields }, 'codex');
  hook('SessionStart', { source: 'startup' });
  let text;
  const pilot = recorded()['filtered-local-pilot'];
  for (const [i, stage] of stages.slice(0, 3).entries()) {
    hook('UserPromptSubmit', { prompt: stage.prompt + '\n' + instructions });
    store.fold(logFor(stage), 'node --test', store.session('paired'));
    hook('Stop', { last_assistant_message: pilot.turns[i * 2].text });
    hook('PreCompact', { trigger: 'manual' });
    const r = run(['handoff', '--session', 'paired']);
    assert.equal(r.status, 0, r.stderr.toString());
    text = r.stdout.toString();
    assert.ok(estimateTokens(text.trim()) <= 1000);
    assert.match(text, /nonzero safe integer/);
    assert.match(text, /2 to 6 characters/);
    for (const s of stages.slice(0, i + 1)) assert.ok(text.includes(s.code));
  }
  assert.match(text, /cap stock at 37/);
  assert.match(text, /Positive quantities clear owed/);
  assert.match(text, /D4/);
  assert.equal(text.split('Return executable JavaScript').length, 2);
});

test('all live results use identical raw material and three boundaries, with honest missing counts', () => {
  const runs = recorded();
  assert.equal(Object.keys(runs).length, 10);
  for (const [name, run] of Object.entries(runs)) {
    assert.equal(name.replace('-pilot', ''), run.arm + '-' + run.mode);
    const result = summarize(run);
    assert.equal(result.staged, 22);
    assert.equal(result.missing, run.mode === 'native' ? 3 : 0);
    assert.equal(result.final, name === 'filtered-local-pilot' ? 14 : 27);
    if (run.arm === 'filtered') assert.ok(result.exactOrder);
  }
  assert.equal(summarize(runs['plain-metered']).total, 35512);
  assert.equal(summarize(runs['filtered-metered']).total, 15091);
  assert.equal(summarize(runs['filtered-local']).total, 6963);
});

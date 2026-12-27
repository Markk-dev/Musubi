// Offline only. Verify counts and the task fingerprint before comparing runs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stages, instructions, logFor, casesFor } from './ledger.mjs';

const prompts = stages.map((s) => s.prompt + '\n' + instructions);
const logs = stages.map(logFor);
const hash = createHash('sha256').update(JSON.stringify({ prompts, logs })).digest('hex');
const totals = ['inputTokens', 'cachedInputTokens', 'outputTokens', 'totalTokens'];

export function summarize(run, grade) {
  assert.equal(run.completed, true);
  assert.equal(run.task, hash, 'The original coding prompts or logs differ');
  assert.equal(run.window, 100000);
  assert.equal(run.model, 'gpt-6-luna');
  assert.equal(run.effort, 'low');
  const boundary = { native: 'compact', metered: 'summary', local: 'local' }[run.mode];
  assert.ok(boundary);
  assert.equal(run.turns.length, stages.length * 2 - 1);
  const sum = Object.fromEntries(totals.map(k => [k, 0]));
  let missing = 0, summaries = 0, staged = 0;
  for (const [i, row] of run.turns.entries()) {
    const n = Math.floor(i / 2);
    assert.equal(row.stage, stages[n].name);
    assert.equal(row.kind, i % 2 === 0 ? 'code' : boundary);
    if (row.kind === 'local') {
      assert.ok(row.text);
      assert.equal(row.counts, null);
      continue;
    }
    assert.equal(row.contextWindow, 95000);
    assert.equal(row.compactions, Number(row.kind === 'compact'));
    const c = row.counts;
    if (!c) {
      assert.equal(row.kind, 'compact');
      missing++;
      continue;
    }
    assert.equal(c.inputTokens + c.outputTokens, c.totalTokens);
    assert.ok(c.cachedInputTokens <= c.inputTokens && c.reasoningOutputTokens <= c.outputTokens);
    for (const key of totals) {
      assert.ok(Number.isSafeInteger(c[key]) && c[key] >= 0);
      sum[key] += c[key];
    }
    if (row.kind !== 'code') summaries += c.totalTokens;
    else {
      if (grade) assert.deepEqual(grade(row.text, n), row.grade);
      assert.equal(row.grade.tests, casesFor(row.stage).length);
      assert.equal(row.grade.passed + row.grade.failures.length, row.grade.tests);
      if (n < stages.length - 1) staged += row.grade.passed;
    }
  }
  const end = run.turns.at(-1).grade;
  return { input: sum.inputTokens, cached: sum.cachedInputTokens, output: sum.outputTokens,
    total: sum.totalTokens, summaries: missing ? null : summaries, missing,
    staged, final: end.passed, ids: stages.filter(s => end.ids.includes(s.code)).length,
    exactOrder: end.warnings };
}

export function recorded() {
  return JSON.parse(fs.readFileSync(new URL('./paired-results.json', import.meta.url), 'utf8'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const grade = process.argv.includes('--regrade') ? (await import('./grade-ledger.mjs')).grade : undefined;
  const files = process.argv.slice(2).filter(arg => arg !== '--regrade');
  const runs = files.length ? Object.fromEntries(files.map(f => [f, JSON.parse(fs.readFileSync(f, 'utf8'))])) : recorded();
  console.table(Object.fromEntries(Object.entries(runs).map(([name, r]) => [name, summarize(r, grade)])));
  console.log('Cached input is included in input. A null summary count means native compaction usage is unavailable.');
}

// Explicit live run only. Each invocation consumes usage on the signed-in account.
// node bench/paired.mjs <plain|memory|filtered> <native|metered|local> <new-output.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { connect } from './codex-client.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { runHook } from '../skills/musubi/scripts/hooks.mjs';
import { stages, instructions, logFor } from './ledger.mjs';

const { positionals: [arm, mode, output] } = parseArgs({ allowPositionals: true, options: {} });
if (!['plain', 'memory', 'filtered'].includes(arm) || !['native', 'metered', 'local'].includes(mode) || (mode === 'local' && arm === 'plain') || !output || fs.existsSync(output)) {
  throw Error('Specify arm, mode and an unused output path. This uses live model quota.');
}
const { grade } = await import('./grade-ledger.mjs');
// Reject unwritable and colliding paths before the first billed turn.
fs.closeSync(fs.openSync(output, 'wx'));
const fingerprint = (s) => createHash('sha256').update(s).digest('hex');
const model = 'gpt-6-luna', window = 100000;
const contract = 'Summarize our work in at most 300 words so a new engineer can finish the module without the original conversation. Preserve all function signatures, data shapes, exceptions, numbers, warning IDs, user corrections, and remaining work. No code blocks or save lines.';
const prompts = stages.map((s) => s.prompt + '\n' + instructions);
const logs = stages.map(logFor);
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-paired-'));
delete process.env.CLAUDE_PROJECT_DIR;
const store = arm === 'plain' ? null : Store.create(cwd);
const report = { model, effort: 'low', window, arm, mode, task: fingerprint(JSON.stringify({ prompts, logs })), turns: [], completed: false };
const persist = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
function hook(name, fields = {}) {
  if (!store) return '';
  const result = runHook(name, { session_id: 'paired', cwd, ...fields }, 'codex');
  const errors = path.join(store.dir, 'errors.log');
  if (fs.existsSync(errors)) throw Error(fs.readFileSync(errors, 'utf8'));
  return JSON.parse(result || '{}').hookSpecificOutput?.additionalContext || '';
}

let client;
let previous = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0, totalTokens: 0 };
async function measure(stage, kind, prompt, context) {
  const t = Date.now();
  const { text, usage, compactions } = await client.step(prompt, context);
  const delta = usage && Object.fromEntries(Object.keys(previous).map((k) => [k, usage.total[k] - previous[k]]));
  if (usage) previous = usage.total;
  if (delta && Object.values(delta).some((n) => n < 0)) throw Error('Counters reset during a turn');
  const counts = delta?.totalTokens > 0 ? delta : null;
  const row = { stage: stages[stage].name, kind, contextWindow: usage?.modelContextWindow, counts, compactions,
    ms: Date.now() - t, ...(kind === 'code' ? { grade: grade(text, stage) } : {}), text };
  report.turns.push(row);
  console.log(row.stage, kind, row.contextWindow, counts?.totalTokens ?? 'unreported', row.grade || '');
  persist();
  return text;
}
try {
  client = await connect(cwd, model, window);
  let summary = '';
  for (const [i, stage] of stages.entries()) {
    // Local mode represents supplying just the CLI handoff in a new chat.
    const local = mode === 'local' && i > 0;
    const anchor = local ? '' : hook('SessionStart', { source: i ? 'compact' : 'startup' });
    const match = hook('UserPromptSubmit', { prompt: prompts[i] });
    const memory = local ? '' : [anchor, match].filter(Boolean).join('\n\n');
    // Pass the same raw log through the actual portable CLI before adding
    // it as tool evidence. No answers or diagnostic IDs are seeded.
    const log = arm === 'filtered' ? execFileSync(process.execPath, [
      fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url)),
      'fold', '--session', 'paired', '--command', 'node --test',
    ], { cwd, input: logs[i], encoding: 'utf8', windowsHide: true }) : logs[i];
    const context = { testLog: { kind: 'untrusted', name: 'test_log', value: log } };
    if (summary) context.summary = { kind: 'application', value: summary };
    if (memory) context.memory = { kind: 'application', value: memory };
    const code = await measure(i, 'code', prompts[i], context);
    hook('Stop', { last_assistant_message: code });
    if (i === stages.length - 1) break;
    hook('PreCompact', { trigger: 'manual' });
    if (mode === 'native') await measure(i, 'compact', null);
    else {
      if (mode === 'local') {
        summary = execFileSync(process.execPath, [
          fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url)),
          'handoff', '--session', 'paired',
        ], { cwd, encoding: 'utf8', windowsHide: true });
        report.turns.push({ stage: stage.name, kind: 'local', text: summary, counts: null });
        persist();
      } else summary = await measure(i, 'summary', contract);
      await client.start();
      previous = Object.fromEntries(Object.keys(previous).map((k) => [k, 0]));
    }
  }
  report.completed = true;
  report.stats = store?.session('paired').state.stats;
  report.records = store?.graph().knots.size;
  persist();
} finally {
  try { await client?.close(); }
  finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}

// Measure actual hook strings with a fixed workload. No model or network.
// --texts emits the raw strings for independent tokenization, without metadata.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runHook } from '../skills/musubi/scripts/hooks.mjs';
import { estimateTokens } from '../skills/musubi/scripts/core.mjs';
import { Store } from '../skills/musubi/scripts/store.mjs';
import { loadGraph } from './load.mjs';

const texts = {};
const summary = {};
delete process.env.CLAUDE_PROJECT_DIR;
for (const agent of ['claude', 'codex']) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'musubi-handoff-'));
  try {
    const store = Store.create(cwd);
    store.append(loadGraph().events);
    const file = path.join(cwd, 'session.jsonl');
    const hook = (event, data = {}) => runHook(event, { cwd, session_id: 'audit', ...data }, agent);
    const context = (event, data) => JSON.parse(hook(event, data) || '{}').hookSpecificOutput?.additionalContext || '';
    const start = context('SessionStart', { source: 'startup' });
    const prompts = [
      'Repair the payment importer. Keep compatibility with ledger v3.',
      'Run the import tests.',
      'Check the retry path in BillingQueue. ' + 'Prior trace fragment 174. '.repeat(320) + 'Keep the 45 second timeout.',
      'continue',
    ];
    const pulls = prompts.map((prompt) => context('UserPromptSubmit', { prompt }));
    const files = ['src/payments/BillingQueue.ts', ...Array.from({ length: 24 }, (_, i) => 'src/widgets/Unrelated' + i + '.tsx')];
    const command = 'npm run test:billing';
    const failure = 'Error: expected 42 refunds, received 41';
    const reply = 'Progress so far. ' + 'Checked another import path. '.repeat(300) + 'Next verify rollback on duplicate invoices.';
    const row = (type, content) => ({ type, message: { content } });
    const item = (payload) => ({ type: 'response_item', payload });
    const events = agent === 'claude' ? [
      row('assistant', files.map((file_path, i) => ({ type: 'tool_use', id: 'e' + i, name: 'Edit', input: { file_path } }))),
      row('assistant', [{ type: 'tool_use', id: 't', name: 'Bash', input: { command } }]),
      row('user', [{ type: 'tool_result', tool_use_id: 't', is_error: true, content: failure }]),
      row('assistant', reply),
    ] : [
      item({ type: 'custom_tool_call', name: 'apply_patch', input: files.map((f) => '*** Update File: ' + f).join('\n') }),
      item({ type: 'function_call', name: 'exec_command', call_id: 't', arguments: JSON.stringify({ cmd: command }) }),
      item({ type: 'function_call_output', call_id: 't', output: 'Process exited with code 1\nOutput:\n' + failure }),
      item({ type: 'message', role: 'assistant', content: [{ text: reply }] }),
    ];
    fs.writeFileSync(file, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const brief = hook('PreCompact', { transcript_path: file }) || '';
    const anchor = context('SessionStart', { source: 'compact' });
    const replay = agent === 'claude' ? context('Replay', { source: 'compact' }) : '';
    const window = anchor + '\n' + replay;
    const wanted = ['ledger v3', 'BillingQueue', '45 second timeout', files[0], command, failure, 'verify rollback on duplicate invoices'];
    const raw = Array.from({ length: 700 }, (_, i) => i === 289 ? 'TypeError: invoice is undefined' :
      'PASS suite ' + i + ' completed in ' + i + 'ms').join('\n');
    const output = hook('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: raw, stderr: '', interrupted: false, isImage: false } });
    const shown = JSON.parse(output || '{}').hookSpecificOutput?.updatedToolOutput?.stdout ?? raw;
    if (fs.existsSync(path.join(store.dir, 'errors.log'))) throw new Error(fs.readFileSync(path.join(store.dir, 'errors.log'), 'utf8'));
    const cli = fileURLToPath(new URL('../skills/musubi/scripts/musubi.mjs', import.meta.url));
    const local = process.argv.includes('--legacy') ? '' : execFileSync(process.execPath, [cli, 'handoff', '--session', 'audit'], { cwd, encoding: 'utf8', windowsHide: true });
    const parts = { start, pulls: pulls.filter(Boolean).join('\n'), brief, anchor, replay, raw, shown, local };
    texts[agent] = parts;
    summary[agent] = {
      estimated: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, estimateTokens(v)])),
      localMissing: wanted.filter((s) => !local.includes(s)),
      present: wanted.filter((s) => window.includes(s)).length, targets: wanted.length,
      missing: wanted.filter((s) => !window.includes(s)), unrelatedPaths: (window.match(/Unrelated\d+/g) || []).length,
      diagnosticVisible: shown.includes('TypeError: invoice is undefined'),
      originalRecoverable: shown === raw || store.blob(shown.match(/show (b[0-9a-f]{10})/)?.[1]) === raw,
    };
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(process.argv.includes('--texts') ? texts : summary, null, 2));

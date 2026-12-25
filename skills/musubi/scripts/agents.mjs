// Installs and removes musubi for each agent. Existing settings are kept: only
// entries that run musubi.mjs are added, replaced or removed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderAnchor } from './core.mjs';

const SKILL_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OURS = /musubi\.mjs/;
const START = '<!-- musubi:start -->';
const END = '<!-- musubi:end -->';

const claudeHook = (event, extra = {}) => ({
  type: 'command', command: 'node',
  args: ['${CLAUDE_PROJECT_DIR}/.claude/skills/musubi/scripts/musubi.mjs', 'hook', event, '--agent', 'claude'], timeout: 15, ...extra,
});
const shell = (event, agent, prefix = '') => `node "${prefix}.agents/skills/musubi/scripts/musubi.mjs" hook ${event} --agent ${agent}`;
const codexHook = (event) => ({
  type: 'command', command: shell(event, 'codex', '$(git rev-parse --show-toplevel 2>/dev/null || pwd)/'),
  commandWindows: `node .agents/skills/musubi/scripts/musubi.mjs hook ${event} --agent codex`, timeout: event === 'SessionEnd' ? 3 : 15,
});
const geminiHook = (event) => ({ type: 'command', name: 'musubi', command: shell(event, 'gemini'), timeout: 15000 });

export const AGENTS = {
  claude: {
    name: 'Claude Code', skill: '.claude/skills/musubi', file: '.claude/settings.json',
    hooks: {
      SessionStart: [{ hooks: [claudeHook('SessionStart')] }, { matcher: 'compact', hooks: [claudeHook('Replay')] }],
      UserPromptSubmit: [{ hooks: [claudeHook('UserPromptSubmit')] }],
      PostToolUse: [{ matcher: 'Bash', hooks: [claudeHook('PostToolUse')] }],
      Stop: [{ hooks: [claudeHook('Stop')] }],
      PreCompact: [{ hooks: [claudeHook('PreCompact')] }],
      SessionEnd: [{ hooks: [claudeHook('SessionEnd', { timeout: 5 })] }],
    },
    next: 'Start a new Claude Code session in this folder.',
  },
  codex: {
    name: 'Codex', skill: '.agents/skills/musubi', file: '.codex/hooks.json',
    hooks: Object.fromEntries(['SessionStart', 'UserPromptSubmit', 'Stop', 'PreCompact', 'SessionEnd'].map((e) => [e, [{ hooks: [codexHook(e)] }]])),
    next: 'Open Codex in this folder and approve the hooks with /hooks. Codex skips new hooks until you do.',
  },
  gemini: {
    name: 'Gemini CLI', skill: '.agents/skills/musubi', file: '.gemini/settings.json',
    hooks: Object.fromEntries(['SessionStart', 'BeforeAgent', 'AfterAgent', 'PreCompress', 'SessionEnd'].map((e) => [e, [{ hooks: [geminiHook(e)] }]])),
    next: 'Start a new Gemini CLI session in this folder.',
  },
  cursor: {
    name: 'Cursor', skill: '.agents/skills/musubi', file: '.cursor/hooks.json', base: { version: 1 }, flat: true,
    hooks: Object.fromEntries(['beforeSubmitPrompt', 'afterAgentResponse'].map((e) => [e, [{ command: shell(e, 'cursor') }]])),
    rule: '.cursor/rules/musubi.mdc',
    next: 'Open a new chat in Cursor. The rules load from .cursor/rules/musubi.mdc.',
  },
  antigravity: {
    name: 'Antigravity', skill: '.agents/skills/musubi', block: 'AGENTS.md',
    next: 'Start a new conversation in Antigravity. It reads the project rules from AGENTS.md.',
  },
  other: {
    name: 'Other agents', skill: '.agents/skills/musubi', block: 'AGENTS.md',
    next: 'Any agent that reads AGENTS.md now sees the project rules.',
  },
};

export class SettingsError extends Error {}

function readSettings(file) {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {}
  throw new SettingsError(`${file} is not plain JSON, so musubi left it as it is. Fix the file or remove its comments, then run init again.`);
}

const isOurs = (h) => OURS.test(JSON.stringify([h.command, h.args, h.commandWindows]));
function without(hooks = {}) {
  const out = {};
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      out[event] = groups;
      continue;
    }
    const left = groups
      .map((g) => (Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g))
      .filter((g) => (Array.isArray(g.hooks) ? g.hooks.length : !isOurs(g)));
    if (left.length) out[event] = left;
  }
  return out;
}

// Works out every file change first, so nothing is written if one part fails.
export function planInstall(root, id) {
  const a = AGENTS[id];
  const writes = [];
  if (a.file) {
    const file = path.join(root, a.file);
    const now = readSettings(file);
    const hooks = without(now.hooks);
    for (const [event, groups] of Object.entries(a.hooks)) hooks[event] = [...(hooks[event] || []), ...groups];
    writes.push({ file: a.file, text: JSON.stringify({ ...(a.base || {}), ...now, hooks }, null, 2) + '\n', what: 'hooks' });
  }
  return { agent: a, writes, copies: [{ to: a.skill, what: 'skill' }] };
}

export function applyInstall(root, plan) {
  for (const c of plan.copies) {
    const to = path.join(root, c.to);
    if (path.resolve(to) !== SKILL_SRC) fs.cpSync(SKILL_SRC, to, { recursive: true });
  }
  for (const w of plan.writes) writeFile(path.join(root, w.file), w.text);
}

export function uninstall(root, id) {
  const a = AGENTS[id];
  const done = [];
  if (a.file && fs.existsSync(path.join(root, a.file))) {
    const file = path.join(root, a.file);
    const now = readSettings(file);
    const hooks = without(now.hooks);
    if (JSON.stringify(hooks) !== JSON.stringify(now.hooks || {})) {
      const next = { ...now, hooks };
      if (!Object.keys(hooks).length) delete next.hooks;
      if (Object.keys(next).filter((k) => !(a.base && k in a.base)).length) writeFile(file, JSON.stringify(next, null, 2) + '\n');
      else fs.rmSync(file);
      done.push(a.file);
    }
  }
  for (const f of [a.rule]) if (f && fs.existsSync(path.join(root, f))) fs.rmSync(path.join(root, f)), done.push(f);
  if (a.block && fs.existsSync(path.join(root, a.block))) {
    const file = path.join(root, a.block);
    const now = fs.readFileSync(file, 'utf8');
    const next = setBlock(now, '');
    if (next !== now) {
      if (next.trim()) writeFile(file, next);
      else fs.rmSync(file);
      done.push(a.block);
    }
  }
  return done;
}

function setBlock(text, body) {
  const i = text.indexOf(START);
  const j = text.indexOf(END);
  const block = body && `${START}\n${body}\n${END}`;
  if (i >= 0 && j > i) {
    const before = text.slice(0, i);
    const after = text.slice(j + END.length);
    return block ? before + block + after : `${before.trimEnd()}\n${after.replace(/^\n+/, '')}`.replace(/^\n$/, '');
  }
  return block ? `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}${block}\n` : text;
}

// Agents without a usable start hook read the anchor from a file. It is only
// written when it changes, so a cached prompt stays valid.
export function refreshRuleFiles(store) {
  const agents = store.config.agents || [];
  const targets = agents.map((id) => AGENTS[id]).filter((a) => a && (a.rule || a.block));
  if (!targets.length) return;
  const anchor = renderAnchor(store.graph(), { ...store.config, command: store.command, hooked: false }).text || 'Project memory (musubi). Nothing is saved yet.';
  const how = `To save a record, run: ${store.command} tie decision "<one sentence>" --cord <topic>`;
  for (const a of targets) {
    if (a.rule) writeFile(path.join(store.root, a.rule), `---\ndescription: Project memory kept by musubi\nalwaysApply: true\n---\n\n${anchor}\n\n${how}\n`);
    if (a.block) {
      const file = path.join(store.root, a.block);
      writeFile(file, setBlock(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', `## Project memory\n\n${anchor}\n\n${how}`));
    }
  }
}

function writeFile(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.musubi-tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export function detect(root) {
  const has = (p) => fs.existsSync(path.join(root, p));
  const found = [];
  if (has('.claude') || has('CLAUDE.md') || process.env.CLAUDECODE) found.push('claude');
  if (has('.codex')) found.push('codex');
  if (has('.gemini') || has('GEMINI.md')) found.push('gemini');
  if (has('.cursor')) found.push('cursor');
  return found.length ? found : ['claude'];
}

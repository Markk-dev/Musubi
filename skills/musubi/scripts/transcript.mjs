// Reads the new part of an agent's transcript: what was asked, what was
// answered, which files were edited, what the user and the tools said (heard),
// how much text that was (size, in tokens), and the last command that still fails.
// Unknown lines are skipped, because transcript formats change.
import fs from 'node:fs';
import path from 'node:path';

const SYSTEM = /^\s*(?:<(?!pasted_content)[a-z][\w-]*[\s>]|\[SYSTEM|\[Request interrupted|Caveat: |This session is being continued from a previous)/i;
export const typedByUser = (text) => !!text && !SYSTEM.test(text);

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x?.text || '').join('\n') : c ? JSON.stringify(c) : '');
const hear = (out, text) => {
  if (text) out.heard.push(text.length > 400000 ? text.slice(-400000) : text);
};
const grow = (out, text) => (out.size += Math.ceil(text.length / 4));

export function readTranscript(file, offset = 0, options = {}) {
  const out = { turns: [], files: [], heard: [], size: 0, acts: 0, failure: undefined, offset };
  let fd;
  try {
    const size = fs.statSync(file).size;
    if (size < offset) {
      offset = 0; // the file was replaced
      options = { onTool: options.onTool };
    }
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - offset);
    fs.readSync(fd, buf, 0, buf.length, offset);
    // Stop at the last full line. A half-written one is read next time.
    const end = buf.lastIndexOf(10) + 1;
    out.offset = offset + end;
    parse(buf.toString('utf8', 0, end), out, options);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return out;
}

export function parse(text, out = { turns: [], files: [], heard: [], size: 0, acts: 0, failure: undefined }, options = {}) {
  const calls = new Map(options.pending || []);
  out.failure = options.failure;
  out.reads = [];
  for (const l of text.split('\n')) {
    if (!l) continue;
    let r;
    try {
      r = JSON.parse(l);
    } catch {
      continue;
    }
    if (!r || typeof r !== 'object' || r.isSidechain || r.isMeta) continue;
    if (r.type === 'response_item' && r.payload) codex(r, out, calls, options.onTool);
    else if ((r.type === 'user' || r.type === 'assistant') && r.message) claude(r, out, calls, options.onTool);
  }
  out.pending = [...calls].slice(-32);
  return out;
}

function result(out, calls, id, said, failed) {
  const cmd = calls.get(id);
  calls.delete(id);
  if (!cmd || failed === undefined) return;
  if (failed) out.failure = { command: cmd, line: errorLine(said) };
  else if (out.failure?.command === cmd) out.failure = null;
}

function claude(r, out, calls, onTool) {
  const c = r.message.content;
  const parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c.filter(Boolean) : [];
  for (const p of parts) {
    if (p.type === 'text' && p.text?.trim()) {
      grow(out, p.text);
      if (r.type === 'user' && typedByUser(p.text)) hear(out, p.text);
      if (r.type === 'assistant') out.turns.push({ role: 'agent', at: r.timestamp, text: p.text });
      else if (typedByUser(p.text)) out.turns.push({ role: 'user', at: r.timestamp, text: p.text });
    } else if (p.type === 'tool_use') {
      onTool?.(r.timestamp, p.id, p.name, JSON.stringify(p.input ?? {}));
      if (p.id && /^(?:Bash|PowerShell)$/.test(p.name) && typeof p.input?.command === 'string') calls.set(p.id, p.input.command);
      out.acts++;
      const { content, new_string: next, new_source: cell, edits } = p.input || {};
      hear(out, [content, next, cell, ...(Array.isArray(edits) ? edits.map((x) => x?.new_string) : []), p.input?.file_path].filter((x) => typeof x === 'string').join('\n'));
      grow(out, JSON.stringify(p.input || ''));
      const f = p.input?.file_path || p.input?.notebook_path;
      if (f && p.name === 'Read') touch(out, f, r.cwd, 'reads');
      if (f && /^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(p.name)) touch(out, f, r.cwd);
    } else if (p.type === 'tool_result') {
      const said = textOf(p.content);
      hear(out, said);
      grow(out, said);
      onTool?.(r.timestamp, p.tool_use_id, 'output', said);
      result(out, calls, p.tool_use_id, said, !!p.is_error);
    }
  }
}

function codex(r, out, calls, onTool) {
  const p = r.payload;
  if (p.type === 'message') {
    const t = (Array.isArray(p.content) ? p.content : []).map((x) => x?.text || '').join('\n').trim();
    if (!t) return;
    grow(out, t);
    if (p.role === 'user' && typedByUser(t)) hear(out, t);
    if (p.role === 'assistant') out.turns.push({ role: 'agent', at: r.timestamp, text: t });
    else if (p.role === 'user' && typedByUser(t)) out.turns.push({ role: 'user', at: r.timestamp, text: t });
  }
  if (/_output$/.test(p.type)) {
    out.acts++;
    const said = textOf(p.output);
    onTool?.(r.timestamp, p.call_id, 'output', said);
    // Unified exec reports the exit status before the output. An in-progress
    // command or unrecognized response is not evidence of success.
    const exit = said.match(/^(?:Process exited with code |Exit code:\s*)(-?\d+)\s*$/m);
    let code = exit ? Number(exit[1]) : undefined;
    if (said.startsWith('{')) {
      try {
        const parsed = JSON.parse(said);
        code = parsed?.metadata?.exit_code ?? parsed?.exit_code ?? code;
      } catch {}
    }
    result(out, calls, p.call_id, said, Number.isInteger(code) ? code !== 0 : undefined);
    hear(out, said);
    grow(out, said);
  }
  const raw = typeof p.arguments === 'string' ? p.arguments : typeof p.input === 'string' ? p.input : '';
  if (raw && /^(?:custom_tool_call|function_call)$/.test(p.type)) {
    onTool?.(r.timestamp, p.call_id, p.name, raw);
    if (p.call_id && /^(?:exec_command|shell_command|shell)$/.test(p.name)) {
      try {
        const args = JSON.parse(raw);
        const cmd = args.cmd ?? args.command;
        if (typeof cmd === 'string') calls.set(p.call_id, cmd);
        else if (Array.isArray(cmd)) calls.set(p.call_id, cmd.join(' '));
      } catch {}
    }
  }
  for (const m of raw.replace(/\\n/g, '\n').matchAll(/^\*\*\* (?:Update|Add) File: (.+)$/gm)) touch(out, m[1].trim(), null);
  if (/^\*\*\* (?:Update|Add) File: /m.test(raw.replace(/\\n/g, '\n'))) hear(out, raw.replace(/\\n/g, '\n'));
  grow(out, raw);
}

const errorLine = (t) => t.split('\n').find((l) => /error|fail|exception|panic|fatal|not found/i.test(l))?.trim() || t.trim().split('\n').pop() || '';

function touch(out, file, cwd, key = 'files') {
  if (typeof file !== 'string') return;
  let f = file;
  if (cwd && path.isAbsolute(file)) {
    const rel = path.relative(cwd, file);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) f = rel;
  }
  f = f.replace(/\\/g, '/');
  out[key] = [...out[key].filter((x) => x !== f), f];
}

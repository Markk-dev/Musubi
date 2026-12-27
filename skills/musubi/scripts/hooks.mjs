// Lifecycle hooks. Each one reads JSON on stdin and prints JSON or nothing.
// A hook must never get in the way of the agent, so every failure is written to
// .musubi/errors.log and the hook exits 0 with no output.
import { abridge, redact, estimateTokens, extractKeys, findRules, headline, live, namedCords, parseLines, recall, renderAnchor, renderCompactBrief, renderReplay } from './core.mjs';
import { createHash } from 'node:crypto';
import { Store, findRoot } from './store.mjs';
import { readTranscript, typedByUser } from './transcript.mjs';
import { refreshRuleFiles } from './agents.mjs';

export const HOW = 'To save a record, end a reply with e.g. musubi: decision(api) Stream over SSE [replaces k1a2b]. Types: rule, decision, fact, fix, rejected, task. Only save verified or user-stated facts.';

// What one hook may add before the agent cuts it off: 10,000 characters in Claude
// Code, about 2,500 tokens in Codex.
const ROOM = { claude: { chars: 9900 }, codex: { tokens: 2400 } };

// Each agent names its events differently.
const EVENTS = {
  SessionStart: 'start', sessionStart: 'start', Replay: 'replay',
  UserPromptSubmit: 'prompt', BeforeAgent: 'prompt', beforeSubmitPrompt: 'prompt',
  Stop: 'reply', AfterAgent: 'reply', afterAgentResponse: 'reply',
  PreCompact: 'compact', PreCompress: 'compact', preCompact: 'compact',
  PostToolUse: 'output', SessionEnd: 'end',
};

export function runHook(event, input, agent = 'claude') {
  const root = findRoot(process.env.CLAUDE_PROJECT_DIR || input.cwd || input.workspace_roots?.[0] || process.cwd()) || findRoot(input.cwd || process.cwd());
  if (!root) return null;
  const store = new Store(root);
  try {
    const step = STEPS[EVENTS[event]];
    if (!step) return null;
    // A child can share its parent's session_id. Never import its prompts,
    // tool results or save lines into the parent. Keep fold stats separate.
    let id = input.session_id || input.conversation_id;
    if (input.agent_id) {
      if (EVENTS[event] !== 'output') return null;
      id = 'child-' + digest(JSON.stringify([id, input.agent_id]));
    }
    return step({ event, input, agent, store, session: store.session(id) });
  } catch (err) {
    store.logError(`${agent} ${event}`, err);
    return null;
  }
}

const context = (event, text, user) => {
  if (!text && !user) return null;
  const out = {};
  if (text) out.hookSpecificOutput = { hookEventName: event, additionalContext: text };
  if (user) out.systemMessage = user;
  return JSON.stringify(out);
};
export const LATER = 'If the summary disagrees with a record, the record counts, unless the change came later.';
const count = (s, name, n) => (s.stats[name] = (s.stats[name] || 0) + n);

const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);
const replayText = ({ store, session: { state } }) => renderReplay(state, store.config);

// Text for the start of a window. Marks what it holds as already in the window.
function openWindow(h, { replay, after = replay }) {
  const { store, session, agent } = h;
  const s = session.state;
  const work = replay ? replayText(h) : '';
  const room = ROOM[agent] || {};
  const how = after && store.config.check ? `${LATER} ${HOW}` : HOW;
  const extra = `${how}\n\n${work}`;
  const anchor = renderAnchor(store.graph(), {
    ...store.config,
    command: store.command,
    look: store.config.check ? store.checker() : undefined,
    maxChars: room.chars && room.chars - extra.length - 4,
    anchorTokens: Math.min(store.config.anchorTokens, room.tokens ? room.tokens - estimateTokens(extra) : Infinity),
  });
  s.epoch++;
  s.started = true;
  s.seen = anchor.ids;
  s.deep = [];
  s.told = [];
  s.at = {}; // where in this window a record was last shown, in tokens
  s.size = 0;
  const text = [anchor.text, how, work].filter(Boolean).join('\n\n');
  count(s, 'anchorTokens', estimateTokens(text));
  return text;
}

// Notes which records the window now holds, and where.
function show(s, ids) {
  s.seen = [...new Set([...s.seen, ...ids])];
  s.at = { ...s.at, ...Object.fromEntries(ids.map((id) => [id, s.size || 0])) };
}

// The agent's own work can make a record untrue. It hears about that once, with
// the next request, while it still knows why it made the change.
function outdated({ store, session: { state: s } }, graph, look, skip) {
  if (!s.moved || !store.config.check) return [];
  s.moved = false;
  const touched = (k) => k.proof.some((p) => s.files.some((f) => p[0].endsWith(f) || f.endsWith(p[0])));
  const all = live(graph).filter((k) => k.proof.length && !s.told?.includes(k.id) && !skip.includes(k.id));
  const out = [];
  for (const k of all.length > 300 ? all.filter(touched) : all) {
    const { stale } = look(k);
    if (stale.length) out.push([k, stale]);
    if (out.length === 3) break;
  }
  s.told = [...(s.told || []), ...out.map(([k]) => k.id)];
  return out.map(([k, stale]) => `Out of date: ${k.id} ${headline(k.text, 14)}\n  check first: ${stale.join(', ')}\n  If that was meant, save the new version with [replaces ${k.id}].`);
}

// Takes in whatever the transcript gained since the last look.
function harvest({ store, session, input }, reply) {
  const s = session.state;
  const file = input.transcript_path;
  const id = input.session_id || input.conversation_id;
  const onTool = store.config.archiveTools ? (at, call, tool, text) => {
    if (text) store.saveTurns(id, [{ at, call, tool, text, role: 'tool' }]);
  } : undefined;
  const same = file === s.transcript;
  const fresh = file ? readTranscript(file, same ? s.offset : 0, {
    pending: same ? s.pendingCalls : [], failure: s.failure, onTool,
  }) : { turns: [], files: [], heard: [], size: 0, acts: 0, offset: s.offset };
  if (fresh.pending) s.pendingCalls = fresh.pending.map(([key, cmd]) => [key, redact(cmd)]);
  s.transcript = file || s.transcript;
  s.offset = fresh.offset;
  s.size = (s.size || 0) + fresh.size;
  if (fresh.acts) s.moved = true; // the project may have changed
  for (const key of ['files', 'reads']) {
    if (!fresh[key]?.length) continue;
    s[key] = [...new Set([...(s[key] || []), ...fresh[key].map(redact)].reverse())].slice(0, 100).reverse();
  }
  if (fresh.failure !== undefined) s.failure = fresh.failure && {
    command: redact(fresh.failure.command), line: redact(fresh.failure.line),
  };

  // The transcript can lag behind the reply that just ended.
  if (reply && !fresh.turns.some((t) => t.role === 'agent' && t.text.trim() === reply.trim()) && s.lastReply !== digest(reply)) fresh.turns.push({ role: 'agent', at: new Date().toISOString(), text: reply });
  const lastPrompts = new Set(s.saved || []);
  const turns = fresh.turns.filter((t) => !(t.role === 'user' && lastPrompts.delete(digest(t.text))));
  s.saved = [...lastPrompts];
  const blobs = store.saveTurns(id, turns);
  turns.forEach((t, i) => {
    if (t.role === 'user') rememberPrompt(s, t.text, blobs[i]);
  });

  // Without a transcript that can be read, nobody knows what the agent saw.
  const heard = fresh.heard.length ? { heard: () => fresh.heard, earlier: () => [...readTranscript(file).heard, ...(s.prompts || [])] } : {};
  const made = [];
  let changed = false;
  for (const t of turns.filter((x) => x.role === 'agent')) {
    const { ties, done } = parseLines(t.text);
    if (ties.length) made.push(...store.tie(ties.map((k) => ({ ...k, source: t.text })), { session: input.session_id, by: 'agent', files: s.files, ...heard }));
    if (done.length) changed = store.mark('archive', done, { why: 'done' }).ok.length > 0 || changed;
  }
  const last = [...fresh.turns].reverse().find((t) => t.role === 'agent');
  if (last) {
    s.lastReply = digest(last.text);
    s.replyBlob = blobs[turns.lastIndexOf(last)];
    s.reply = abridge(redact(last.text).replace(/^\s*musubi:.*$/gim, ''), 1200);
  }
  // These records are in the window already: the agent just wrote them.
  show(s, made.filter((m) => m.id).map((m) => m.id));
  if (changed || made.some((m) => m.isNew)) refreshRuleFiles(store);
  return made;
}

function rememberPrompt(s, prompt, blob) {
  const text = abridge(redact(prompt), 1200);
  if (!s.first) {
    s.first = text;
    s.firstBlob = blob;
  }
  s.promptBlobs = [...(s.promptBlobs || s.prompts.map(() => null)), blob].slice(-6);
  s.prompts = [...s.prompts, text].slice(-6);
}

const STEPS = {
  start(h) {
    const { input, session, agent } = h;
    const source = input.source || 'startup';
    // A resumed conversation still holds the text added earlier.
    if (source === 'resume' && session.state.started) return null;
    // Claude Code runs a second hook for the replay, so each has its own room.
    const text = openWindow(h, { replay: source === 'compact' && agent !== 'claude', after: source === 'compact' });
    // The separate Claude replay runs concurrently and can't write state.
    if (agent === 'claude' && source === 'compact') count(session.state, 'replayTokens', estimateTokens(replayText(h)));
    session.state.pending = false;
    session.save();
    if (agent === 'cursor') return JSON.stringify({ additional_context: text });
    return context('SessionStart', text);
  },

  // Reads only: it runs at the same moment as the start hook.
  replay(h) {
    return h.input.source === 'compact' ? context('SessionStart', replayText(h)) : null;
  },

  prompt(h) {
    const { event, input, agent, store, session } = h;
    const s = session.state;
    const prompt = String(input.prompt || '');
    const human = typedByUser(prompt);
    const saved = [];
    if (human) {
      const [blob] = store.saveTurns(input.session_id || input.conversation_id, [{ role: 'user', at: new Date().toISOString(), text: prompt }]);
      rememberPrompt(s, prompt, blob);
      s.saved = [...(s.saved || []), digest(prompt)].slice(-20);
      if (store.config.autoRules) {
        const rules = findRules(prompt).map((text) => ({ type: 'rule', text, conf: 0.8, source: prompt }));
        if (rules.length) saved.push(...store.tie(rules, { session: input.session_id, by: 'user' }).filter((r) => r.isNew));
      }
      // Save lines work in the user's own messages too.
      const { ties, done } = parseLines(prompt.replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' '));
      if (ties.length) saved.push(...store.tie(ties.map((k) => ({ ...k, source: prompt })), { session: input.session_id, by: 'user' }).filter((r) => r.isNew));
      if (done.length) store.mark('archive', done, { why: 'done' });
      if (saved.length || done.length) refreshRuleFiles(store);
    }
    // The agent reads these rules in the prompt itself.
    show(s, saved.map((r) => r.id));
    const told = saved.length ? `musubi saved ${saved.length === 1 ? `a ${saved[0].knot.type}` : `${saved.length} records`} from your message: ${saved.map((r) => r.id).join(', ')}. Undo with: ${store.command} drop ${saved.map((r) => r.id).join(' ')}` : '';

    // Cursor cannot take text here. Its rule file carries the anchor instead.
    if (agent === 'cursor') {
      session.save();
      return JSON.stringify({ continue: true });
    }

    // Gemini adds text for one turn only, so nothing stays in the window and
    // nothing can be skipped as already seen.
    const keeps = agent !== 'gemini';
    const parts = [];
    if (s.pending || !s.started) {
      parts.push(openWindow(h, { replay: s.pending }));
      if (keeps) s.pending = false;
    }
    const graph = store.graph();
    const look = store.checker();
    // Gemini discards previous prompt notes, but a just-rendered anchor is
    // present in this same hook and must not be duplicated below.
    const far = (id) => keeps && (s.size || 0) - (s.at?.[id] || 0) > store.config.farTokens;
    const r = recall(graph, prompt, { ...store.config, command: store.command, seen: keeps || parts.length ? s.seen : [], deep: keeps ? s.deep : [], sourceOf: store.sourceOf(graph), look, far });
    const old = outdated(h, graph, look, r.chosen?.map((c) => c.knot.id) || []);
    if (old.length) {
      parts.push(old.join('\n'));
      count(s, 'pullTokens', estimateTokens(old.join('\n')));
    }
    if (r.text) {
      parts.push(r.text);
      show(s, [...r.chosen.map((c) => c.knot.id), ...r.quotes.map((q) => q.knot.id), ...(r.back || []).map((k) => k.id)]);
      s.deep = [...new Set([...s.deep, ...r.quotes.map((q) => q.knot.id)])];
      count(s, 'pullTokens', r.tokens);
      count(s, 'pulled', r.chosen.length);
      count(s, 'quoted', r.quotes.length);
    }
    if (human && (r.nothing || (r.task === 'past' && !r.ranked.some((c) => c.match >= store.config.gate) && (extractKeys(prompt).length || namedCords(graph, prompt).length)))) {
      store.saveGap(input.session_id || input.conversation_id, prompt);
      count(s, 'gaps', 1);
    }
    count(s, 'prompts', 1);
    session.save();
    return context(event, parts.join('\n\n'), told);
  },

  reply(h) {
    const { input, session, agent } = h;
    harvest(h, input.last_assistant_message || input.prompt_response || input.text || '');
    session.save();
    return agent === 'cursor' || agent === 'gemini' ? '{}' : null;
  },

  compact(h) {
    const { agent, store, session } = h;
    harvest(h);
    // Agents that do not report the new window get the anchor with the next prompt.
    session.state.pending = agent !== 'claude' && agent !== 'codex';
    count(session.state, 'compactions', 1);
    const brief = agent === 'claude' ? renderCompactBrief(store.graph()) : '';
    if (brief) count(session.state, 'briefTokens', estimateTokens(brief));
    session.save();
    if (agent === 'claude') return brief || null;
    return agent === 'codex' ? null : '{}';
  },

  end(h) {
    harvest(h);
    h.session.save();
    return null;
  },

  // Claude Code only: it is the one agent that lets a hook replace the output of
  // a built-in tool. Failed commands raise a different event and are never folded.
  output(h) {
    const { input, agent, store, session } = h;
    const res = input.tool_response;
    if (agent !== 'claude' || !store.config.fold || input.tool_name !== 'Bash' || !res || typeof res !== 'object' || res.isImage || res.interrupted || typeof res.stdout !== 'string') return null;
    const stdout = store.fold(res.stdout, input.tool_input?.command, session);
    if (!stdout) return null;
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: { ...res, stdout } } });
  },
};

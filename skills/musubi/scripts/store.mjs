// Reads and writes .musubi/. The log is append-only: nothing in it is edited.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { DEFAULTS, TYPES, RELATIONS, buildGraph, cleanCord, defaultImportance, estimateTokens, foldOutput, extractKeys, filesOf, findTwin, live, normKey, redact } from './core.mjs';
import { MANIFESTS, checkProof, clash, findDeps, findProof, patterns, unsupported } from './check.mjs';

export const DIR = '.musubi';
const ALPHA = '0123456789bcdfghjkmnpqrstvwxyz';

// Walks up from a folder to the nearest .musubi. Hooks do nothing when there is none.
export function findRoot(from = process.cwd()) {
  let d = path.resolve(from);
  const home = path.resolve(os.homedir());
  for (;;) {
    if (fs.existsSync(path.join(d, DIR, 'log.jsonl'))) return d;
    const up = path.dirname(d);
    if (up === d || d === home) return null;
    d = up;
  }
}

export class Store {
  constructor(root) {
    this.root = root;
    this.dir = path.join(root, DIR);
    this.logFile = path.join(this.dir, 'log.jsonl');
    this.config = { ...DEFAULTS, ...(readJson(path.join(this.dir, 'config.json')) || {}) };
  }

  static create(root) {
    const dir = path.join(root, DIR);
    fs.mkdirSync(dir, { recursive: true });
    const put = (f, text) => {
      if (!fs.existsSync(path.join(dir, f))) fs.writeFileSync(path.join(dir, f), text);
    };
    put('log.jsonl', '');
    put('config.json', '{}\n');
    // Only the log and the settings are shared. Everything else can hold raw
    // conversation text, so it stays on this machine.
    put('.gitignore', '*\n!.gitignore\n!.gitattributes\n!log.jsonl\n!config.json\n');
    // Two branches that both add records merge without a conflict.
    put('.gitattributes', 'log.jsonl merge=union text eol=lf\n');
    return new Store(root);
  }

  get command() {
    return this.config.command || 'npx getmusubi';
  }

  events() {
    let raw = '';
    try {
      raw = fs.readFileSync(this.logFile, 'utf8');
    } catch {}
    const events = [];
    this.badLines = [];
    raw.split('\n').forEach((l, i) => {
      if (!l.trim()) return;
      try {
        const e = JSON.parse(l);
        if (!e.id || !e.e || !e.at) throw 0;
        events.push(e);
      } catch {
        this.badLines.push(i + 1);
      }
    });
    return events;
  }

  graph() {
    return buildGraph(this.events());
  }

  // One process writes at a time. A lock left behind by a crash expires.
  locked(fn) {
    const lock = path.join(this.dir, 'lock');
    const until = Date.now() + 4000;
    for (;;) {
      try {
        fs.mkdirSync(lock);
        break;
      } catch (e) {
        if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
        try {
          if (Date.now() - fs.statSync(lock).mtimeMs > 10000) fs.rmdirSync(lock);
        } catch {}
        if (Date.now() > until) throw new Error(`Another musubi process holds ${lock}. If none is running, delete that folder.`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 8 + Math.random() * 20);
      }
    }
    try {
      return fn();
    } finally {
      try {
        fs.rmdirSync(lock);
      } catch {}
    }
  }

  append(events) {
    if (!events.length) return;
    // A file that lost its last newline (a crash, a hand edit) would otherwise
    // glue the next record onto the broken line.
    let lead = '';
    const size = fs.existsSync(this.logFile) ? fs.statSync(this.logFile).size : 0;
    if (size) {
      const fd = fs.openSync(this.logFile, 'r');
      const b = Buffer.alloc(1);
      fs.readSync(fd, b, 0, 1, size - 1);
      fs.closeSync(fd);
      if (b[0] !== 10) lead = '\n';
    }
    fs.appendFileSync(this.logFile, lead + events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }

  // Adds knots in order. Returns one result per input: { id, isNew } or { error }.
  // ctx.heard returns what the user said and what commands printed. Names and
  // numbers of a record that are found nowhere are marked, not refused.
  tie(inputs, ctx = {}) {
    const list = [].concat(inputs);
    const facts = this.config.check === false ? [] : this.facts(list, ctx);
    return this.locked(() => {
      const events = this.events();
      let graph = buildGraph(events);
      const results = [];
      const added = [];
      for (const [i, raw] of list.entries()) {
        const type = String(raw.type || '').toLowerCase();
        const text = redact(String(raw.text || '').replace(/\s+/g, ' ').trim()).slice(0, 400);
        if (!TYPES.includes(type)) {
          results.push({ error: `Unknown type "${raw.type}". Use one of: ${TYPES.join(', ')}.` });
          continue;
        }
        if (text.length < 4) {
          results.push({ error: 'The text is empty.' });
          continue;
        }
        const links = [];
        const missing = [];
        for (const [rel, id] of raw.links || []) (RELATIONS.includes(rel) && graph.knots.has(id) ? links : missing).push([rel, id]);
        const twin = findTwin(graph, type, text);
        if (twin && !links.some(([r]) => r === 'replaces')) {
          results.push({ id: twin.id, isNew: false, knot: twin, missing });
          continue;
        }
        // Without a topic of its own, a replacement stays on the topic it replaces.
        const parent = links.find(([r]) => r === 'replaces');
        const cord = raw.cord ? cleanCord(raw.cord) : parent ? graph.knots.get(parent[1]).cord : 'general';
        const { proof = [], lost = [] } = facts[i] || {};
        // The same statement with a new value takes the place of the old one,
        // unless nothing backs the new value.
        if (facts[i] && !parent && !lost.length) {
          const old = live(graph).find((k) => k.cord === cord && clash({ id: '', type, cord, text }, k) === 'value');
          if (old) links.push(['replaces', old.id]);
        }
        const e = {
          e: 'tie', id: newId(graph.knots), at: ctx.at || new Date().toISOString(), type, cord, text,
          keys: [...new Set([...extractKeys(text), ...(raw.keys || []).map((key) => normKey(redact(key)))])].slice(0, 24),
          links, by: raw.by || ctx.by || 'agent',
        };
        if (raw.imp != null && raw.imp !== defaultImportance(type)) e.imp = raw.imp;
        if (raw.conf != null && raw.conf !== 1) e.conf = raw.conf;
        if (proof.length) e.proof = proof;
        if (lost.length) e.lost = lost;
        if (ctx.session) e.s = String(ctx.session).slice(0, 12);
        // The record carries a checksum of the message it came from.
        const from = raw.source && redact(raw.source).slice(0, 8000);
        if (from) e.src = sum(from);
        added.push(e);
        events.push(e);
        graph = buildGraph(events);
        if (from) this.appendLocal('source.jsonl', { id: e.id, at: e.at, text: from });
        results.push({ id: e.id, isNew: true, knot: graph.knots.get(e.id), missing });
      }
      this.append(added);
      return results;
    });
  }

  // Looks a record up in the project: the lines that show it is true, and the
  // names and numbers nothing backs.
  facts(inputs, ctx) {
    const texts = inputs.map((r) => String(r.text || '').slice(0, 400));
    const hits = this.search([...new Set(texts.flatMap(patterns))], ctx.files);
    const manifests = MANIFESTS.map((f) => [f, this.read(f)]).filter(([, body]) => body != null);
    const where = this.finder();
    return texts.map((text) => {
      const code = findProof(text, hits);
      const deps = manifests.flatMap(([f, body]) => findDeps(text, f, body)).slice(0, 1);
      let lost = [];
      if (ctx.heard && code) {
        // Cheapest sources first. The rest is only read when something is left.
        const seen = [...hits.map((h) => `${h.text} ${h.file}`), ...manifests.map(([, body]) => body)];
        // Other notes can repeat a coincidence (e.g. the same percentile).
        // Only code, user text and tool output count as evidence.
        for (const more of [ctx.heard, ctx.earlier || (() => [])]) {
          seen.push(...more());
          lost = unsupported(text, seen).slice(0, 4);
          if (!lost.length) break;
        }
      }
      const files = filesOf({ keys: extractKeys(text) }).map(where).filter(Boolean).slice(0, 2);
      return { proof: [...files.filter((f) => !code.some((p) => p[0] === f)).map((f) => [f]), ...code, ...deps], lost };
    });
  }

  read(file) {
    try {
      return fs.readFileSync(path.join(this.root, file), 'utf8');
    } catch {
      return null;
    }
  }

  // One pass through the project with git. Without git, only the given files.
  search(pats, files = []) {
    if (!pats.length) return [];
    const args = ['grep', '-n', '-I', '-E', '--untracked', '--no-color', '--full-name', ...pats.flatMap((p) => ['-e', p]), '--', '.', ...SKIP.map((x) => `:(exclude,glob)${x}`)];
    const r = spawnSync('git', args, { cwd: this.root, encoding: 'utf8', timeout: 1500, maxBuffer: 1 << 23, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    if (r.status === 0 || r.status === 1 || r.error?.code === 'ENOBUFS')
      return r.stdout.split('\n').flatMap((l) => {
        const m = l.match(/^(.+?):(\d+):(.*)$/);
        return m ? [{ file: m[1], text: m[3].replace(/\r$/, '') }] : [];
      });
    const re = pats.map((p) => new RegExp(p));
    return files.flatMap((file) => (this.read(file) || '').split(/\r?\n/).filter((l) => re.some((x) => x.test(l))).map((text) => ({ file, text })));
  }

  // Compares records with the project as it is now. Returns the notes for each
  // record that does not fit, so a record that still holds costs nothing.
  checker() {
    const bodies = new Map();
    const found = new Map();
    const read = (f) => bodies.has(f) ? bodies.get(f) : bodies.set(f, this.read(f)).get(f);
    const find = (name) => found.get(name) ?? found.set(name, this.search(patterns(`\`${name}\``))).get(name);
    const where = this.finder();
    return (k) => {
      const at = (f) => k.proof?.some((p) => p[0].toLowerCase().endsWith(f) && fs.existsSync(path.join(this.root, p[0])));
      const files = filesOf(k).filter((f) => !at(f) && where(f) === null).slice(0, 2);
      const notes = files.map((f) => `${f} is not in the project now`);
      for (const p of k.proof || []) {
        const n = files.some((f) => p[0].toLowerCase().endsWith(f)) ? null : checkProof(p, read, find);
        if (n) notes.push(n);
      }
      const lost = (k.lost || []).filter((w) => /^[\d.:]+$/.test(w) || !find(w).length);
      return { stale: notes.slice(0, 2), lost };
    };
  }

  mark(event, ids, extra = {}) {
    return this.locked(() => {
      const { knots } = this.graph();
      const want = event === 'archive' ? ['live'] : ['archived', 'superseded'];
      const ok = [...new Set(ids)].filter((id) => want.includes(knots.get(id)?.status));
      this.append(ok.map((id) => ({ e: event, id, at: new Date().toISOString(), ...extra })));
      return { ok, skipped: ids.filter((id) => !ok.includes(id)) };
    });
  }

  /* local, uncommitted files */

  // Looks up the message behind a record. The file is read on first use, and a
  // message that no longer fits its checksum is not used.
  sourceOf(graph) {
    let all;
    return (id) => {
      all ||= new Map(readLines(path.join(this.dir, 'source.jsonl')).map((r) => [r.id, r.text]));
      const text = all.get(id);
      const want = graph.knots.get(id)?.src;
      return text && (!want || want === sum(text)) ? text : undefined;
    };
  }

  // Finds a file by the end of its path, because records write lib/flags.ts for
  // src/lib/flags.ts. Without git, no claim is made about files that are gone.
  finder() {
    let list;
    return (file) => {
      if (fs.existsSync(path.join(this.root, file))) return file;
      if (list === undefined) {
        try {
          list = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: this.root, encoding: 'utf8', timeout: 1500, maxBuffer: 1 << 26, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((l) => l.trim()).filter(Boolean);
        } catch {
          list = null;
        }
      }
      if (!list) return undefined;
      const hit = list.filter((l) => `/${l.toLowerCase()}`.endsWith(`/${file.toLowerCase()}`));
      // Deleted files stay in git's list until the change is staged.
      return hit.find((l) => fs.existsSync(path.join(this.root, l))) || null;
    };
  }

  // Compares the records with the messages and files they point to.
  verify(graph = this.graph()) {
    const text = new Map(readLines(path.join(this.dir, 'source.jsonl')).map((r) => [r.id, r.text]));
    const check = this.checker();
    const out = { sources: 0, changed: [], stale: [], lost: [] };
    for (const k of live(graph)) {
      if (text.has(k.id)) {
        out.sources++;
        if (k.src && k.src !== sum(text.get(k.id))) out.changed.push(k.id);
      }
      const { stale, lost } = check(k);
      for (const n of stale) out.stale.push([k.id, n]);
      if (lost.length) out.lost.push([k.id, lost.join(', ')]);
    }
    return out;
  }

  // A question about the past that nothing on file answers.
  saveGap(session, text) {
    this.appendLocal('gaps.jsonl', { s: String(session).slice(0, 12), at: new Date().toISOString(), text: redact(text).replace(/\s+/g, ' ').slice(0, 300) });
  }
  gaps() {
    return readLines(path.join(this.dir, 'gaps.jsonl'));
  }
  saveTurns(session, turns) {
    return turns.map((t) => {
      const text = redact(t.text);
      const blob = text.length > 6000 || t.role === 'tool' ? this.saveBlob(text) : undefined;
      this.appendLocal('turns.jsonl', { s: String(session).slice(0, 12), at: t.at, role: t.role,
        text: text.slice(0, t.role === 'tool' ? 200 : 6000), blob, tool: t.tool, call: t.call });
      return blob;
    });
  }
  turns() {
    return readLines(path.join(this.dir, 'turns.jsonl'));
  }
  appendLocal(file, obj) {
    fs.appendFileSync(path.join(this.dir, file), JSON.stringify(obj) + '\n');
  }

  // Shared by Claude's output hook and the explicit stdin filter. Store
  // evidence before replacing any output and count the recovery notice.
  fold(text, command, session) {
    if (!this.config.fold) return null;
    const f = foldOutput(text, { ...this.config, command });
    if (!f) return null;
    const blob = this.saveBlob(text);
    const note = `[musubi: ${f.hidden} of ${f.lines} lines folded. Check omitted details with ${this.command} show ${blob}, or add --grep "<text>"]`;
    const stdout = f.text + '\n' + note;
    const saved = f.before - estimateTokens(stdout);
    if (saved <= 0) return null;
    if (session) {
      const s = session.state;
      s.stats.foldedTokens = (s.stats.foldedTokens || 0) + saved;
      if (f.codes.length) {
        const past = (s.diagnostics || []).filter((e) => e.blob !== blob);
        s.diagnostics = [...past, { blob, codes: f.codes }].slice(-4);
      }
      session.save();
    }
    return stdout;
  }

  saveBlob(text) {
    const clean = redact(text);
    const id = 'b' + crypto.createHash('sha256').update(clean).digest('hex').slice(0, 10);
    const dir = path.join(this.dir, 'blobs');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, id + '.txt');
    if (!fs.existsSync(f)) fs.writeFileSync(f, clean);
    return id;
  }
  blob(id) {
    if (!/^b[0-9a-f]{10}$/.test(id)) return null;
    try {
      return fs.readFileSync(path.join(this.dir, 'blobs', id + '.txt'), 'utf8');
    } catch {
      return null;
    }
  }

  session(id) {
    const key = String(id || 'none').replace(/[^\w-]/g, '').slice(0, 64) || 'none';
    const file = path.join(this.dir, 'state', key + '.json');
    const state = { epoch: 0, seen: [], deep: [], prompts: [], files: [], offset: 0, started: false, stats: {}, ...(readJson(file) || {}) };
    return {
      state,
      save() {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(state));
        fs.renameSync(tmp, file);
      },
    };
  }

  logError(where, err) {
    try {
      fs.appendFileSync(path.join(this.dir, 'errors.log'), `${new Date().toISOString()} ${where}: ${err?.stack || err}\n`);
    } catch {}
  }
}

// Files that repeat what Musubi wrote, and files nobody writes by hand.
const SKIP = ['.musubi/**', '.claude/**', '.agents/**', '.codex/**', '.cursor/**', '.gemini/**', '**/AGENTS.md', '**/CLAUDE.md', '**/GEMINI.md', '**/*.lock', '**/*-lock.*', '**/*.min.*', '**/*.map', '**/*.svg'];

const sum = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);

function newId(knots) {
  for (;;) {
    let id = 'k';
    for (const b of crypto.randomBytes(4)) id += ALPHA[b % ALPHA.length];
    // A digit in every id keeps ordinary words from being read as one.
    if (/\d/.test(id) && !knots.has(id)) return id;
  }
}
export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}
function readLines(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return raw.split('\n').flatMap((l) => {
    try {
      return l ? [JSON.parse(l)] : [];
    } catch {
      return [];
    }
  });
}

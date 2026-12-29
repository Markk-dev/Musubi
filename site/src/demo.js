// Plays the example at the top of the page and never stops: a request, time to
// read, the app's own command to start over, the next request, and around again.
// draw() works out any moment from the clock alone, so the end meets the start.
import { poseAt, seconds, shape, workAt } from './clawd.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (x) => Math.max(0, Math.min(1, x));
export const glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

const READ = 4.8; // seconds to read the finished screen
const PEEK = 3.2; // the same on a phone, before the other side is shown
const THINK = 1.1;

// Only touches the page when something changed.
const seen = new WeakMap();
export function put(el, key, value) {
  if (!el) return;
  let m = seen.get(el);
  if (!m) seen.set(el, (m = {}));
  if (m[key] === value) return;
  m[key] = value;
  if (key === 'text') el.textContent = value;
  else if (key === 'hidden') el.hidden = value;
  else el.classList.toggle(key, value);
}

// Words stay in the page and are hidden until they are said.
function split(el) {
  const out = [];
  for (const node of [...el.childNodes]) {
    if (node.nodeType !== 3) {
      out.push(node);
      continue;
    }
    node.replaceWith(...node.textContent.split(/(\s+)/).filter(Boolean).map((w) => {
      if (/^\s/.test(w)) return ' ';
      const span = Object.assign(document.createElement('span'), { textContent: w });
      out.push(span);
      return span;
    }));
  }
  return out;
}

export function readTalk(el) {
  let t = 0.7;
  let sent = 0;
  let last = null;
  let worked = null;
  const busy = [];
  const rows = $$('[data-k]', el).map((r) => {
    const kind = r.dataset.k;
    const row = { el: r, kind, text: r.textContent, words: $('.tx', r) ? split($('.tx', r)) : [], lines: $$('.diff p', r), out: $('.out', r) };
    if (kind === 'ask') {
      if (last) t += 0.9;
      row.from = t;
      row.to = t + 0.4 + row.text.length * 0.032;
      sent = row.to;
      // Compacting takes longer than an answer.
      const pack = row.text === '/compact';
      t = sent + (pack ? 2.1 : THINK);
      busy.push([sent, t, pack]);
      last = kind;
      return row;
    }
    if (kind === 'worked') return (worked = Object.assign(row, { from: sent + 0.1, to: 0 }));
    if (last !== 'ask') t += kind === 'took' ? 0.15 : 0.35;
    const long = { rec: 1.1, slot: 1.3, packed: 0.35, line: 0.2 + row.words.length * 0.05, step: 0.7, edit: 0.45 + row.lines.length * 0.1, run: 1.5, say: 0.2 + row.words.length * 0.055, took: 0.05 }[kind];
    row.from = t;
    row.to = t += long;
    if (kind !== 'took' && !busy.at(-1)[2]) busy.at(-1)[1] = t;
    last = kind;
    return row;
  });
  if (worked) worked.to = t;
  return { el, rows, busy, end: t, sent: rows[0].to };
}

function readPane(el, titles) {
  const packed = $('.packed', el);
  return {
    el, titles, packed, talks: $$('.talk', el).map(readTalk), sent: packed && $('[data-k=sent]', packed), done: packed && $('[data-k=packed]', packed),
    feed: $('.feed', el), typed: $('.typed', el), hint: $('.hint', el), work: $('.work', el), doing: $('.doing', el), packing: $('.packing', el),
    clawd: $('.mascot', el), menu: $('.menu-pop', el), name: $('.title .name', el) || $('.title', el), base: $('.hint', el).textContent,
  };
}

export function drawTalk(talk, x) {
  let typing = '';
  for (const r of talk.rows) {
    const p = clamp((x - r.from) / (r.to - r.from));
    put(r.el, 'hidden', r.kind === 'ask' ? p < 1 : p <= 0);
    if (r.kind === 'ask') {
      if (p > 0 && p < 1) typing = r.text.slice(0, Math.ceil(clamp((p * (r.to - r.from) - 0.1) / (r.to - r.from - 0.35)) * r.text.length));
      continue;
    }
    put(r.el, 'on', p > 0 && p < 1);
    r.words.forEach((w, i) => put(w, 'hidden', i >= p * (r.words.length + 1)));
    if (r.kind === 'run') put(r.out, 'hidden', p < 0.7);
    if (r.kind === 'edit') r.lines.forEach((l, i) => put(l, 'hidden', (p - 0.25) * 1.34 * r.lines.length <= i && p < 1));
  }
  const now = talk.busy.find(([a, b]) => x >= a && x < b);
  return { typing, busy: now ? x - now[0] : 0, pack: !!now?.[2] };
}

// talk: which request, x: seconds into it, reset: the command and seconds into it.
function drawPane(p, { talk, x, reset }) {
  const term = !!p.packed;
  const y = reset ? reset.y : 0;
  const cleared = reset && reset.cmd !== '/compact' && y >= reset.sent;
  let state = { typing: '', busy: 0 };
  p.talks.forEach((t, i) => {
    const shown = !cleared && (i === talk || (term && talk === 1 && i === 0));
    put(t.el, 'hidden', !shown);
    if (shown) {
      const s = drawTalk(t, i === talk && !reset ? x : 1e6);
      if (i === talk && !reset) state = s;
    }
  });
  let typed = state.typing;
  let packing = 0;
  if (reset?.type) typed = y < reset.sent ? reset.cmd.slice(0, Math.ceil(clamp((y - 0.4) / (reset.sent - 0.6)) * reset.cmd.length)) : '';
  if (term) {
    const mine = reset?.cmd === '/compact';
    packing = mine && y >= reset.sent && y < reset.packed ? y - reset.sent + 0.01 : 0;
    put(p.packed, 'hidden', cleared || !(talk === 1 || (mine && y >= reset.sent)));
    put(p.done, 'hidden', packing > 0);
    put(p.menu, 'hidden', typed[0] !== '/');
    $$('p', p.menu).forEach((l) => put(l, 'hidden', l.dataset.cmd !== reset?.cmd));
  }
  put(p.typed, 'text', typed);
  put(p.typed, 'slash', typed[0] === '/');
  const fresh = cleared || (!reset && x < p.talks[talk].sent && !(term && talk));
  put(p.hint, 'text', fresh ? p.fresh || p.base : p.base);
  put(p.hint, 'hidden', !!typed);
  put(p.el, 'busy', state.busy > 0 || packing > 0);
  // Long text scrolls up. The line at the edge fades instead of being cut in half.
  if (term) put(p.feed, 'cut', p.feed.scrollHeight > p.feed.clientHeight + 2 || p.feed.firstElementChild.offsetHeight > p.feed.clientHeight + 2);
  if (p.work) {
    put(p.work, 'hidden', !(state.busy || packing));
    put(p.doing, 'hidden', !state.busy);
    put(p.packing, 'hidden', !packing);
    for (const s of $$('.sec', p.work)) put(s, 'text', String(1 + Math.floor((state.busy || packing) * 1.6)));
    put($('.tok', p.work), 'text', String(20 + Math.floor(state.busy * 4) * 11));
  }
  if (p.name && p.titles[0]) put(p.name, 'text', fresh ? p.button : p.titles[talk]);
  return { fresh, busy: state.busy > 0 };
}

// Claude Code's mascot. It comes in with every new session, and it moves a few
// times while you read. In the real app it moves when you click it, and here too.
const ENTER = ['drop', 'peek'];
const LIVELY = [['look', 'stomp', 'shiver', 'jump'], ['hop', 'spin', 'twirl', 'look']];
const TRICKS = ['hop', 'spin', 'look', 'twirl', 'stomp', 'jump', 'shiver', 'peek'];

function paint(p, pose) {
  if (p.pose === pose) return;
  p.pose = pose;
  shape(pose).forEach((d, i) => p.clawd.children[i].setAttribute('d', d));
}

export function demo(stage, still) {
  const phone = matchMedia('(max-width: 860px)');
  const button = $('.keys', stage);
  const apps = $$('.app', stage).map((el) => {
    const titles = el.dataset.titles.split('|');
    const panes = $$('.pane', el).map((p) => readPane(p, titles));
    const go = $('aside .new', el);
    for (const p of panes) (p.fresh = el.dataset.fresh), (p.button = go?.textContent);
    return { el, panes, titles, go, item: $('aside .item .name', el), status: $('aside .item .status', el), ring: $('aside .ring', el), win: $('.win', el), pointer: $('.pointer', el) };
  });
  const sides = $$('.sides button', stage);
  let pinned = '';
  let app = apps[0];
  let scenes = [];
  let total = 1;
  let t = 0;
  let now = {};
  let near = false;
  let held = false;
  let last = 0;
  let asked = 0;

  // The order of scenes. A phone has room for one side, so it shows them in turn.
  function plan() {
    const term = !!app.panes[0].packed;
    scenes = [];
    app.panes[0].talks.forEach((_, k) => {
      const [a, b] = app.panes.map((p) => p.talks[k].end);
      if (!phone.matches) scenes.push({ talk: k, side: 'b', long: Math.max(a, b) + READ });
      else if (pinned) scenes.push({ talk: k, side: pinned, long: (pinned === 'a' ? a : b) + READ });
      else scenes.push({ talk: k, side: 'a', long: a + PEEK }, { talk: k, side: 'b', long: b + READ, wait: true });
      const cmd = term ? ['/compact', '/clear'][k] : 'new';
      scenes.push({ talk: k, side: pinned || 'b', reset: { cmd, type: term, sent: cmd === '/compact' ? 1.35 : cmd === '/clear' ? 1.25 : 1.15, packed: 3.2 }, long: { '/compact': 3.7, '/clear': 1.9, new: 1.8 }[cmd] });
    });
    let at = 0;
    for (const s of scenes) (s.at = at), (at += s.long);
    total = at;
    app.panes.forEach((p, i) => p.clawd && moves(p, i));
  }

  // When the mascot moves, on the clock of the whole loop. While Claude works, it types.
  function moves(p, i) {
    const mine = scenes.filter((s) => !phone.matches || s.side === 'ab'[i]);
    p.moves = [];
    p.jobs = [];
    mine.filter((s) => !s.reset).forEach((s, k) => {
      const talk = p.talks[s.talk];
      const card = talk.rows.find((r) => r.kind === 'rec');
      if (!k) p.moves.push([s.at, ENTER[i]]);
      p.moves.push([s.at + (card ? card.from + 0.4 : talk.sent + 0.5), LIVELY[i][s.talk * 2]], [s.at + talk.end + 1 + i * 0.7, LIVELY[i][s.talk * 2 + 1]]);
    });
    for (const s of mine.filter((x) => !x.reset)) for (const [a, b, pack] of p.talks[s.talk].busy) {
      // It puts the laptop away to hop when the card arrives, and goes on after that.
      let from = s.at + a + 0.1;
      const hops = p.moves.filter(([at]) => at > from && at < s.at + b);
      for (const [at, move] of pack ? [] : [...hops, [s.at + b, '']]) {
        if (at - from > 0.9) p.jobs.push([from, at]);
        from = at + (move ? seconds(move) : 0);
      }
    }
    const end = scenes.at(-1);
    p.gone = end.at + end.reset.sent; // the old session is cleared, the new one has not come in yet
  }

  function clawd(p) {
    if (!p.clawd) return;
    if (still.matches) return paint(p, poseAt());
    const now = performance.now() / 1000;
    if (p.trick && now - p.trick[0] < seconds(p.trick[1])) return paint(p, poseAt(p.trick[1], now - p.trick[0]));
    if (t >= p.gone) return paint(p, null);
    const job = p.jobs.find(([a, b]) => t >= a && t < b);
    if (job) return paint(p, workAt(t - job[0], job[1] - t));
    const [from, move] = p.moves.findLast(([at]) => at <= t) || [0];
    paint(p, poseAt(move, t - from));
  }

  function point(s, y) {
    const { pointer, go, win } = app;
    if (!pointer) return;
    const on = !!s.reset && !!go.offsetParent && y < 1.5;
    put(pointer, 'hidden', !on);
    put(go, 'press', on && y > 1 && y < 1.2);
    if (!on) return;
    let [x0, y0] = [go.offsetWidth * 0.42, go.offsetHeight * 0.55];
    for (let e = go; e && e !== win; e = e.offsetParent) (x0 += e.offsetLeft), (y0 += e.offsetTop);
    const m = glide(clamp(y / 0.95));
    const [xs, ys] = [win.clientWidth * 0.36, win.clientHeight * 0.62];
    pointer.style.transform = `translate(${(xs + (x0 - xs) * m).toFixed(1)}px, ${(ys + (y0 - ys) * m - Math.sin(m * Math.PI) * 26).toFixed(1)}px) scale(${y > 1 && y < 1.15 ? 0.88 : 1})`;
    pointer.style.opacity = Math.min(clamp(y / 0.2), clamp((1.5 - y) / 0.3)).toFixed(2);
  }

  function draw() {
    const s = scenes.findLast((x) => x.at <= t) || scenes[0];
    const y = t - s.at;
    now = s;
    let fresh = false;
    let busy = false;
    app.panes.forEach((p, i) => {
      const mine = 'ab'[i] === s.side || !phone.matches;
      const r = drawPane(p, { talk: s.talk, x: mine ? y : 1e6, reset: s.reset && { ...s.reset, y } });
      if (mine) (fresh = r.fresh), (busy ||= r.busy);
      clawd(p);
    });
    if (app.item && app.titles[0]) put(app.item, 'text', fresh ? app.go.textContent : app.titles[s.talk]);
    put(app.status, 'text', fresh ? 'Draft' : busy ? 'Planning next moves' : 'Waiting for review');
    put(app.ring, 'still', !busy);
    if (app.el.dataset.show !== s.side) app.el.dataset.show = s.side;
    sides.forEach((b) => b.setAttribute('aria-pressed', b.dataset.side === s.side));
    point(s, y);
  }

  function frame(time) {
    asked = 0;
    if (!near || held || still.matches) return;
    t = (t + Math.min(0.1, (time - (last || time)) / 1000)) % total;
    last = time;
    draw();
    asked = requestAnimationFrame(frame);
  }
  const wake = () => {
    if (!asked && near && !held && !still.matches) (last = 0), (asked = requestAnimationFrame(frame));
  };
  // Without motion the first request is shown finished.
  const rest = () => {
    if (still.matches) {
      const scene = scenes.find((s) => s.side === (pinned || 'b')) || scenes[0];
      t = scene.at + scene.long - 0.01;
    }
    draw();
  };
  const start = (next) => {
    app = next;
    plan();
    t = Math.min(2.65, scenes[0].long - READ);
    rest();
    wake();
  };

  for (const a of apps) a.el.addEventListener('open', () => start(a));
  for (const p of apps[0].panes) {
    let n = p === apps[0].panes[0] ? 0 : 3;
    p.clawd?.addEventListener('click', () => (p.trick = [performance.now() / 1000, TRICKS[n++ % TRICKS.length]]));
  }
  sides.forEach((b) => b.addEventListener('click', () => {
    pinned = b.dataset.side;
    const k = now.talk;
    plan();
    const scene = scenes.find((s) => s.talk === k);
    t = scene.at + (held ? scene.long - .01 : 0);
    rest();
    wake();
  }));
  const fit = () => {
    sides.forEach((b) => (b.disabled = !phone.matches));
    if (!phone.matches) pinned = '';
    stage.classList.toggle('moving', !still.matches);
    button.hidden = still.matches;
    start(app);
  };
  phone.addEventListener('change', fit);
  still.addEventListener('change', fit);
  // Keep the visible playback controls synchronized with the timeline.
  $('.restart', stage).addEventListener('click', () => {
    held = false;
    t = 0;
    button.textContent = 'Pause the example';
    button.classList.remove('paused');
    rest();
    wake();
  });
  button.addEventListener('click', () => {
    held = !held;
    button.classList.toggle('paused', held);
    button.textContent = held ? 'Play the example' : 'Pause the example';
    wake();
  });
  stage.classList.add('js');
  fit();
  new IntersectionObserver(([e]) => ((near = e.isIntersecting), wake()), { rootMargin: '-60px' }).observe($('.lift', stage));
  // For the tests.
  stage.player = { seek: (x) => ((held = true), (t = x), draw()), get total() { return total; }, get scenes() { return scenes; } };
}

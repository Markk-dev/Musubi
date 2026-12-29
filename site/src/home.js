import { terrain } from './terrain.js';
import { motion } from './motion.js';
import { buildGraph, buildIndex, recall, renderAnchor } from './core.js';
import { demo } from './demo.js';
import { story } from './story.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
// Calls fn once, when the element comes into view.
const onSeen = (el, fn, threshold = 0.35) => new IntersectionObserver((es, io) => es.some((e) => e.isIntersecting) && (io.disconnect(), fn()), { threshold }).observe(el);

// A number runs from one value to the next one.
const runs = new WeakMap();
function count(el, { from = 0, n = +el.dataset.n, d = +el.dataset.d || 0, u = el.dataset.u || '', ms = 1100 } = {}) {
  const run = (runs.get(el) || 0) + 1;
  runs.set(el, run);
  if (still.matches) return (el.textContent = n.toFixed(d) + u);
  const start = performance.now();
  const step = (now) => {
    if (runs.get(el) !== run) return;
    const t = clamp((now - start) / ms);
    el.textContent = (from + (n - from) * (1 - (1 - t) ** 4)).toFixed(d) + u;
    if (t < 1) requestAnimationFrame(step);
  };
  step(start);
}
// Holds the width of the finished number, so nothing beside it moves.
const hold = (el) => (el.style.minWidth = `${Math.ceil(el.getBoundingClientRect().width)}px`);

/* tabs: arrow keys, and a mark that slides to the open one */
for (const list of $$('[role=tablist]')) {
  const tabs = $$('[role=tab]', list);
  const panels = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')));
  const slide = list.classList.contains('metrics') && list.appendChild(make('i', 'slide'));
  const place = () => {
    const t = tabs.find((x) => x.getAttribute('aria-selected') === 'true');
    if (slide) Object.assign(slide.style, { width: `${t.offsetWidth}px`, height: `${t.offsetHeight}px`, transform: `translate(${t.offsetLeft}px, ${t.offsetTop}px)` });
  };
  const pick = (t, focus) => {
    if (focus) t.focus();
    if (t.getAttribute('aria-selected') === 'true') return;
    tabs.forEach((x, i) => {
      const on = x === t;
      x.setAttribute('aria-selected', on);
      x.tabIndex = on ? 0 : -1;
    });
    const panel = panels[tabs.indexOf(t)];
    panels.forEach((p) => (p.hidden = p !== panel));
    panel.setAttribute('aria-labelledby', t.id);
    place();
    panel.dispatchEvent(new CustomEvent('open', { bubbles: true, detail: tabs.indexOf(t) }));
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => pick(t));
    t.addEventListener('keydown', (e) => {
      const to = { ArrowRight: (i + 1) % tabs.length, ArrowDown: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, ArrowUp: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to !== undefined) (e.preventDefault(), pick(tabs[to], true));
    });
  });
  place();
  if (slide) new ResizeObserver(place).observe(list);
}

// The picture is decoration. If it fails, the page goes on without it.
try {
  terrain($('.terrain'), still);
} catch (e) {
  $('.terrain')?.remove();
  console.error(e);
}
// The window lies back a little and stands up on the way down.
{
  const tilt = () => $('.top').style.setProperty('--tilt', still.matches ? 0 : (1 - clamp(scrollY / Math.max(320, innerHeight * 0.62))).toFixed(3));
  let asked = 0;
  addEventListener('scroll', () => (asked ||= requestAnimationFrame(() => ((asked = 0), tilt()))), { passive: true });
  still.addEventListener('change', tilt);
  tilt();
}
demo($('.stage'), still);
motion(still);
{
  const gauge = $('.gauge');
  if (!still.matches) {
    const nums = $$('b', gauge);
    nums.forEach(hold);
    gauge.classList.add('wait');
    onSeen(gauge, () => (gauge.classList.remove('wait'), nums.forEach((n) => count(n, { ms: 1500 }))));
  }
}

story($('.story'), still);

/* the board: five bars that move from one chart into the next */
{
  const board = $('.bench .board');
  const plot = $('.plot', board);
  const data = JSON.parse(plot.dataset.runs);
  const [a, b] = ['a', 'b'].map((k) => plot.dataset[k].split(',').map(Number));
  const IDS = ['kept', 'cost', 'sent', 'time'];
  const BARS = { kept: { max: 100, step: 25, u: '%', d: 1 }, cost: { max: 250, step: 50, u: '%', d: 1 }, sent: { max: 900, step: 300, u: 'M', d: 0 } };
  const svg = (w, h, cls, inner) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', `0 0 ${w} ${h}`);
    s.setAttribute('class', `ax ${cls}`);
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = inner;
    return s;
  };
  const marks = data.map((s) => {
    const el = make('div', `mk${s.id === 'musubi' ? ' us' : ''}`);
    el.tabIndex = 0;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${s.name}: ${s.kept}% of records kept, ${s.cost}% cost, ${s.sent}M tokens sent, ${s.packs} compactions`);
    const [shape, name, val, hit] = [make('i'), make('span', 'nm2', s.name), make('span', 'val'), make('span', 'hit')];
    el.append(shape, name, val, hit);
    return { s, el, shape, name, val, hit, at: 0 };
  });
  const tip = make('div', 'tip');
  tip.hidden = true;
  let view = 'kept';
  let G = {};
  let layers = {};
  let request = a.length - 1;
  const move = (e, x, y) => (e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`);

  // Axes for every view, drawn once for this size.
  function build() {
    const [W, H] = [plot.clientWidth, plot.clientHeight];
    const small = W < 640;
    const [l, r, t, bot] = small ? [50, 20, 58, 62] : [78, 48, 62, 66];
    G = { W, H, small, l, r, t, bot, x0: small ? 20 : 178, x1: W - (small ? 78 : 120) };
    const tx = (x, y, s, anchor = 'middle', cls = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" class="${cls}">${s}</text>`;
    const bars = (v) => { const X = (n) => G.x0 + (n / v.max) * (G.x1 - G.x0); return Array.from({ length: v.max / v.step + 1 }, (_, i) => i * v.step).filter((n) => !small || n % (v.step * 2) === 0 || v.max / v.step < 4).map((n) => `<path d="M${X(n).toFixed(1)} 30V${H - 44}"/>${tx(X(n), H - 20, `${n}${n ? v.u : ''}`)}`).join(''); };
    const n = a.length;
    G.tx = (i) => l + (i / (n - 1)) * (W - l - r - (small ? 0 : 110));
    G.ty = (v) => H - bot - (v / 400000) * (H - t - bot + 20);
    const run = (s) => s.map((v, i) => `${i ? 'L' : 'M'}${G.tx(i).toFixed(1)} ${G.ty(v).toFixed(1)}`).join('');
    const time = [0, 100, 200, 300, 400].map((k) => `<path d="M${l} ${G.ty(k * 1000).toFixed(1)}H${G.tx(n - 1).toFixed(1)}"/>${tx(l - 12, G.ty(k * 1000) + 4, k ? `${k}K` : '0', 'end')}`).join('') + [0, 60, 120, 180, 240].map((k) => tx(G.tx((k / 240) * (n - 1)), H - bot + 26, k || (small ? '0' : 'request 0'), k || small ? 'middle' : 'start')).join('')
      + `<path class="run a" pathLength="1" d="${run(a)}"/><path class="run b" pathLength="1" d="${run(b)}"/>`
      + (small ? tx(G.tx(n * 0.2), G.ty(a[Math.round(n * 0.2)]) - 14, '400K', 'end', 'n') + tx(G.tx(n - 1), G.ty(Math.max(...b)) - 12, '100K + Musubi', 'end', 'n') : tx(G.tx(n - 1) + 14, G.ty(a.at(-1)) + 5, '400K', 'start', 'n') + tx(G.tx(n - 1) + 14, G.ty(b.at(-1)) + 5, '100K + Musubi', 'start', 'n'))
      + `<path class="cross" d="M0 ${t - 20}V${H - bot}" visibility="hidden"/>`;
    layers = { time: svg(W, H, 'time', time) };
    for (const k in BARS) layers[k] = svg(W, H, k, bars(BARS[k]));
    plot.replaceChildren(...Object.values(layers), ...marks.map((m) => m.el), tip);
  }

  function lay() {
    plot.dataset.view = view;
    tip.hidden = true;
    for (const k in layers) layers[k].classList.toggle('on', k === view);
    const { small, H } = G;
    marks.forEach((m, i) => {
      const v = BARS[view];
      if (v) {
        const row = (H - 44 - 36) / marks.length;
        const y = 36 + row * i;
        const h = small ? 26 : 40;
        const top = y + (small ? 26 : (row - h) / 2);
        const w = Math.max(3, (m.s[view] / v.max) * (G.x1 - G.x0));
        move(m.shape, G.x0, top);
        Object.assign(m.shape.style, { width: `${w.toFixed(1)}px`, height: `${h}px` });
        move(m.name, small ? G.x0 : 28, small ? top - 24 : top + h / 2 - 10);
        move(m.val, G.x0 + w + 12, top + h / 2 - 12);
        m.val.style.opacity = 1;
        count(m.val, { from: m.at, n: m.s[view], d: v.d, u: v.u, ms: 700 });
        m.at = m.s[view];
        move(m.hit, 0, y);
        Object.assign(m.hit.style, { width: `${G.W}px`, height: `${row}px` });
        m.tip = [G.x0 + w + (small ? 0 : 96), top + h / 2];
      } else m.val.style.opacity = 0;
    });
  }
  const say = (rows, x, y) => {
    tip.replaceChildren(...rows.map((r) => make('p', '', r)));
    tip.hidden = false;
    move(tip, x + tip.offsetWidth > G.W - 8 ? Math.max(8, Math.min(x, G.W) - tip.offsetWidth - 30) : x, clamp(y - tip.offsetHeight / 2, 8, G.H - tip.offsetHeight - 8));
  };
  for (const m of marks) {
    const on = () => view !== 'time' && say([m.s.id === 'musubi' ? '100K window with Musubi' : `${m.s.name} window`, `${m.s.kept.toFixed(1)}% of records kept`, `${m.s.cost.toFixed(1)}% cost`, `${m.s.sent}M tokens sent`, `${m.s.packs} ${m.s.packs === 1 ? 'compaction' : 'compactions'}`], ...m.tip);
    const off = () => (tip.hidden = true);
    m.hit.addEventListener('pointerenter', on);
    m.hit.addEventListener('pointerleave', off);
    m.el.addEventListener('focus', on);
    m.el.addEventListener('blur', off);
  }
  // The line chart reads out one request at a time.
  const read = () => {
    const x = G.tx(request);
    const cross = $('.cross', layers.time);
    cross.setAttribute('visibility', 'visible');
    cross.setAttribute('transform', `translate(${x} 0)`);
    say([`Request ${Math.round((request / (a.length - 1)) * 240)}`, `400K: ${Math.round(a[request] / 1000)}K tokens`, `100K + Musubi: ${Math.round(b[request] / 1000)}K tokens`], x + 14, G.H * 0.3);
  };
  const quiet = () => (layers.time && $('.cross', layers.time).setAttribute('visibility', 'hidden'), (tip.hidden = true));
  plot.addEventListener('pointermove', (e) => {
    if (view !== 'time') return;
    request = Math.round(clamp((e.clientX - plot.getBoundingClientRect().left - G.l) / (G.tx(a.length - 1) - G.l)) * (a.length - 1));
    read();
  });
  plot.addEventListener('pointerleave', quiet);
  plot.addEventListener('blur', () => view === 'time' && quiet());
  plot.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 4, ArrowLeft: -4 }[e.key];
    if (view === 'time' && step) (e.preventDefault(), (request = clamp(request + step, 0, a.length - 1)), read());
  });
  plot.addEventListener('open', (e) => {
    view = IDS[e.detail];
    quiet();
    lay();
    $$('[data-cap]', board).forEach((p) => (p.hidden = p.dataset.cap !== view));
  });
  let width = -1; // a hidden pane has no width yet, and the chart is still built once
  const fit = () => {
    if (plot.clientWidth === width) return;
    width = plot.clientWidth;
    plot.classList.add('first');
    build();
    lay();
    plot.getBoundingClientRect();
    plot.classList.remove('first');
  };
  fit();
  new ResizeObserver(fit).observe(plot);
  if (!still.matches) {
    const nums = $$('.metrics b', board);
    nums.forEach((n) => (hold(n), (n.textContent = (0).toFixed(n.dataset.d) + n.dataset.u)));
    marks.forEach((m) => m.el.classList.add('off'));
    layers[view].classList.remove('on');
    onSeen(board, () => {
      nums.forEach((n, i) => setTimeout(count, i * 120, n, { ms: 1500 }));
      layers[view].classList.add('on');
      marks.forEach((m, i) => setTimeout(() => m.el.classList.remove('off'), 260 + i * 130));
    }, 0.25);
  }
}

/* four depths: they play one after the other, with the tokens each one costs */
{
  const box = $('.depths .board');
  const steps = $$('.four li', box);
  const words = $$('.words > div', box);
  const cells = $$('.cells i', box);
  const n = $('.count b', box);
  const button = $('.keys', box);
  const slide = make('li', 'slide');
  const SECONDS = [1.7, 2.2, 2.9, 3.4]; // longer words stay longer
  let at = 0;
  let lit = +n.dataset.n;
  let seen = false;
  let held = false;
  let timer = 0;
  let [since, left] = [0, 0]; // when this step began to run, and how much of it is left in milliseconds
  const place = () => {
    const s = steps[at];
    if (s) Object.assign(slide.style, { width: `${s.offsetWidth}px`, height: `${s.offsetHeight}px`, transform: `translate(${s.offsetLeft}px, ${s.offsetTop}px)` });
  };
  const show = (next) => {
    at = next;
    left = SECONDS[at] * 1000;
    [steps, words].forEach((l) => l.forEach((x, i) => x.classList.toggle('on', i === at)));
    place();
    slide.style.setProperty('--ms', `${left}ms`);
    slide.replaceWith(slide); // the red line starts again
    const to = +words[at].dataset.tokens;
    const span = Math.max(1, Math.abs(to - lit));
    const ms = Math.min(700, 120 + span * 5);
    for (let i = Math.min(lit, to); i < Math.max(lit, to); i++) {
      cells[i].style.transitionDelay = `${Math.round((to > lit ? i - lit : lit - i) * (ms / span))}ms`;
      cells[i].classList.toggle('on', i < to);
    }
    if (to !== lit) count(n, { from: lit, n: to, ms: ms + 300 });
    lit = to;
  };
  // It runs only while somebody can see it, and goes on where it stopped.
  const run = () => {
    const on = seen && !held && !still.matches && !document.hidden;
    box.classList.toggle('held', !on);
    if (on === !!timer) return;
    clearTimeout(timer);
    timer = 0;
    if (!on) return void (left = Math.max(300, left - (performance.now() - since)));
    since = performance.now();
    timer = setTimeout(() => ((timer = 0), show((at + 1) % steps.length), run()), left);
  };
  const set = () => {
    box.classList.toggle('whole', still.matches);
    place();
    run();
  };
  $('.four', box).append(slide);
  show(0);
  set();
  button.addEventListener('click', () => {
    held = !held;
    button.textContent = held ? 'Play the four depths' : 'Pause the four depths';
    run();
  });
  still.addEventListener('change', set);
  document.addEventListener('visibilitychange', run);
  new ResizeObserver(place).observe($('.four', box));
  new IntersectionObserver((es) => ((seen = es.at(-1).isIntersecting), run()), { threshold: 0.3 }).observe(box);
  // For the tests.
  box.player = { show, get at() { return at; } };
}

/* ask the memory: the same code as the tool */
{
  const out = $('#result');
  const field = $('#q');
  const cells = $$('.map button');
  try {
    const [events, sources] = await Promise.all(['records.json', 'sources.json'].map(async (f) => (await fetch(f)).json()));
    const graph = buildGraph(events);
    const index = buildIndex(graph);
    const rules = renderAnchor(graph).ids.filter((id) => graph.knots.get(id).type === 'rule');
    let shown = '';
    let found = [];
    let tokens = 0;
    const show = (id) => {
      cells.forEach((c) => c.classList.toggle('at', c.dataset.id === id));
      const k = graph.knots.get(id);
      const i = found.indexOf(id);
      const text = k ? k.text.replaceAll('`', '') : field.value.trim() ? 'Nothing to add.' : 'Type a request.';
      const line = k ? `${k.id} ${k.type}${i < 0 ? '' : `, ${i + 1} of ${found.length} ${found.length === 1 ? 'record' : 'records'}, ${tokens} tokens in all`}` : '';
      if (shown === text + line) return;
      shown = text + line;
      out.replaceChildren(make('p', 'answer', text), ...(line ? [make('small', '', line)] : []));
    };
    const ask = () => {
      const q = field.value.trim();
      const r = recall(graph, q, { index, seen: rules, sourceOf: (id) => sources[id] });
      found = r.chosen.map((c) => c.knot.id);
      tokens = r.tokens;
      cells.forEach((c, idx) => {
        const i = found.indexOf(c.dataset.id);
        c.style.setProperty('--d', i < 0 ? 0 : i * 90);
        c.classList.toggle('on', i >= 0);
        c.tabIndex = (found.length ? i === 0 : idx === 0) ? 0 : -1;
      });
      $$('.map div').forEach((d) => d.classList.toggle('has', !!$('.on', d)));
      $$('.chips button').forEach((b) => b.setAttribute('aria-pressed', b.textContent === q));
      show(found[0]);
    };
    for (const c of cells) {
      c.addEventListener('pointerenter', () => show(c.dataset.id));
      c.addEventListener('focus', () => {
        for (const cell of cells) cell.tabIndex = cell === c ? 0 : -1;
        show(c.dataset.id);
      });
      c.addEventListener('keydown', e => {
        const columns = getComputedStyle(c.parentElement).gridTemplateColumns.split(' ').length;
        const step = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns}[e.key];
        if (step === undefined) return;
        e.preventDefault();
        cells[(cells.indexOf(c) + step + cells.length) % cells.length].focus();
      });
      c.addEventListener('click', () => show(c.dataset.id));
    }
    $('.map').addEventListener('pointerleave', e => {
      if (e.pointerType !== 'touch') show($('.map :focus-visible')?.dataset.id ?? found[0]);
    });
    $('#ask').addEventListener('submit', (e) => (e.preventDefault(), ask()));
    field.addEventListener('input', ask);
    $$('.chips button').forEach((b) => b.addEventListener('click', () => ((field.value = b.textContent), ask())));
    ask();
  } catch {
    out.replaceChildren(make('p', 'answer', 'The records did not load. Open the page through a web server and reload it.'));
  }
}

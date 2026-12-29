// Plays the five scenes further down the page. Scrolling picks the scene and
// each one plays from its start to its end. draw() works out any moment from
// the scene and the clock alone, so a scene can be entered from anywhere.
import { clamp, drawTalk, glide, put, readTalk } from './demo.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const part = (x, from, long) => clamp((x - from) / long);

const FLY = 0.95; // seconds a record needs from one place to the other
const WAIT = { save: 0.5, link: 0.5, recall: 0.4, check: 2.1, hold: 0.7 }; // before the first key is typed

// Three thin cords next to each other, from the new record up to the old one.
function thread(svg, from, to) {
  const key = `${Math.round(from)} ${Math.round(to)}`;
  if (svg.dataset.key === key) return;
  svg.dataset.key = key;
  svg.innerHTML = [-1, 0, 1].map((s) => ['#d2261b', '#ff8a7d'].map((c, i) => `<path pathLength="1" stroke="${c}" stroke-width="${i ? 0.8 : 2.1}" d="M17 ${from + s * 2.3}H${7 - s * -2.3}V${to - s * 2.3}H17"/>`).join('')).join('');
}

export function story(root, still) {
  const ide = $('.ide', root);
  const beats = $$('.beats li', root);
  const names = beats.map((b) => b.dataset.beat);
  const N = names.length;
  const [LINK, CHECK, HOLD] = ['link', 'check', 'hold'].map((n) => names.indexOf(n));
  const typed = $('.typed', ide);
  const [work, doing, packing, menu, feed, ed] = ['.work', '.doing', '.packing', '.menu-pop', '.feed', '.ed'].map((s) => $(s, ide));
  const [blank, one, two, nine] = ['.blank', '.one', '.two', '.nine'].map((s) => $(s, ide));
  const value = $('.val', ide);
  const blame = $('.edited small', ide);
  const left = $('.left', ide);
  const where = $('.at', ide);
  where.dataset.last = $('.nr', nine).textContent;
  const svg = ed.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  svg.setAttribute('class', 'thread');

  const scenes = names.map((name, i) => {
    const talk = readTalk($(`[data-talk=${name}]`, ide));
    const wait = WAIT[name];
    const kept = talk.rows.find((r) => r.kind === 'line');
    const slot = talk.rows.find((r) => r.kind === 'slot');
    // Save and Link send a record up into the file, the others bring one down.
    const up = kept && { el: $(`[data-fly=${name}]`, ide), at: wait + kept.to + 0.25, from: kept.el };
    const down = slot && { el: ide.appendChild(slot.el.firstElementChild.cloneNode(true)), at: wait + slot.from, to: slot.el };
    if (down) down.el.classList.add('fly');
    const long = Math.max(wait + talk.end, up ? up.at + FLY + (i === LINK ? 1.9 : 1) : 0) + 0.1;
    return { name, talk, wait, up, down, long };
  });

  const box = (el) => {
    const [a, b] = [el.getBoundingClientRect(), ide.getBoundingClientRect()];
    return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
  };
  const move = (el, a, b, p, out) => {
    put(el, 'hidden', p <= 0 || p >= 1);
    if (p <= 0 || p >= 1) return;
    const e = glide(p);
    el.style.transform = `translate(${(a.x + (b.x - a.x) * e).toFixed(1)}px, ${(a.y + (b.y - a.y) * e - Math.sin(e * Math.PI) * 14).toFixed(1)}px) scale(${(0.9 + 0.1 * Math.min(1, p * 4)).toFixed(3)})`;
    el.style.opacity = Math.min(clamp(p / 0.16), out ? clamp((1 - p) / 0.2) : 1).toFixed(2);
  };
  const grow = (el, p) => {
    put(el, 'hidden', p <= 0);
    const v = `${glide(clamp(p)).toFixed(3)}fr`;
    if (el.style.gridTemplateRows !== v) el.style.gridTemplateRows = v;
  };
  const lit = (el, v) => el.style.setProperty('--lit', v.toFixed(3));

  let now = -1;
  let t = 0;
  function draw() {
    const s = scenes[now];
    const x = t - s.wait;
    let state;
    scenes.forEach((o, i) => {
      put(o.talk.el, 'hidden', i > now || (i === now && x < 0));
      if (i < now) drawTalk(o.talk, 1e6);
      else if (i === now) state = drawTalk(o.talk, x);
    });
    const slash = state.typing[0] === '/';
    put(typed, 'text', state.typing);
    put(typed, 'slash', slash);
    put(menu, 'hidden', !slash);
    $$('p', menu).forEach((l) => put(l, 'hidden', l.dataset.cmd !== '/compact'));
    put(ide, 'busy', state.busy > 0);
    put(work, 'hidden', !state.busy);
    put(doing, 'hidden', state.pack);
    put(packing, 'hidden', !state.pack);
    for (const e of $$('.sec', work)) put(e, 'text', String(1 + Math.floor(state.busy * 1.6)));
    put($('.tok', work), 'text', String(20 + Math.floor(state.busy * 4) * 11));

    // The file: what is in it, which lines are lit, and which tab is open.
    const save = scenes[0].up.at + FLY * 0.8;
    const link = scenes[LINK].up.at + FLY * 0.8;
    const p1 = now > 0 ? 1 : part(t, save, 0.45);
    const p9 = now > LINK ? 1 : now === LINK ? part(t, link, 0.45) : 0;
    put(blank, 'hidden', p1 > 0);
    grow(one, p1);
    grow(two, now >= LINK ? (now === LINK ? part(t, 0, 0.45) : 1) : 0);
    grow(nine, p9);
    const tied = now > LINK ? 1 : now === LINK ? part(t, link + 0.6, 0.8) : 0;
    ed.style.setProperty('--tied', glide(tied).toFixed(3));
    put(ed, 'tied', tied > 0);
    one.style.setProperty('--dim', glide(now > LINK ? 1 : now === LINK ? part(t, link + 1.2, 0.5) : 0).toFixed(3));
    const flash = (from) => clamp((t - from) / 0.2) * (1 - 0.72 * part(t, from + 0.7, 0.8));
    const ask = s.down ? s.down.at : 1e6;
    lit(one, now === 0 ? flash(save) : now === HOLD ? flash(ask - 0.2) * 0.6 : 0);
    lit(two, now === HOLD ? flash(ask - 0.1) * 0.6 : 0);
    lit(nine, now === LINK ? flash(link) : now === HOLD ? flash(ask) * 0.6 : now === CHECK || now < LINK ? 0 : flash(ask - 0.15));

    put(where, 'text', `Ln ${p9 > 0 ? where.dataset.last : 1}, Col 1`);
    const proxy = now === CHECK ? t > 0.35 : now === HOLD && t < 0.25;
    put(ide, 'proxy', proxy);
    // Someone else changes the value: it is selected, then typed over.
    const typing = now === CHECK ? t : 1e6;
    const [was, to] = [value.dataset.was, value.dataset.now];
    put(value, 'text', typing < 1.05 ? was : to.slice(0, Math.max(1, Math.ceil(part(typing, 1.05, 0.4) * to.length))));
    put(value, 'picked', typing > 0.75 && typing < 1.05);
    put(value.closest('.edited'), 'new', typing > 1.05);
    blame.style.opacity = part(typing, 1.5, 0.4).toFixed(2);
    value.style.setProperty('--lit', (now === CHECK ? part(t, ask + 0.1, 0.3) : 0).toFixed(2));

    // How full the window is. Claude Code only says so when it runs low.
    const full = now === CHECK || (now === HOLD && x < s.talk.busy[0][1]);
    put(left, 'hidden', !full);
    put($('b', left), 'text', now === HOLD ? '1' : '4');

    // The record on its way between the talk and the file.
    scenes.forEach((o, i) => {
      if (o.down) {
        const p = i < now ? 1 : i > now ? 0 : part(t, o.down.at, FLY);
        const open = glide(i < now ? 1 : i > now ? 0 : part(t, o.down.at, 0.5));
        const el = o.down.to;
        const card = el.firstElementChild;
        put(card, 'away', p < 1);
        el.style.height = open < 1 ? `${(open * card.offsetHeight).toFixed(1)}px` : '';
        if (i !== now || p <= 0 || p >= 1) return put(o.down.el, 'hidden', true);
        const goal = box(card);
        o.down.el.style.width = `${card.offsetWidth}px`;
        const start = proxy ? box($('[data-tab=log]', ide)) : box($('code', now === HOLD ? one : nine));
        const file = box(ed); // a line that is scrolled out of the file starts at its edge
        const y = proxy ? start.y : Math.max(file.y, Math.min(start.y, file.y + file.h));
        move(o.down.el, { x: Math.min(start.x, goal.x), y }, goal, p);
      }
      if (o.up) {
        const p = i === now ? part(t, o.up.at, FLY) : 0;
        put(o.up.from, 'gone-up', i < now || (i === now && t > o.up.at));
        if (p <= 0 || p >= 1) return put(o.up.el, 'hidden', true);
        put(o.up.el, 'hidden', false);
        // The empty line goes away while the record lands, so aim at the line that takes its place.
        const code = box($('code', i === LINK ? two : p1 > 0 ? one : blank) || ed);
        const top = i === LINK ? code.y + code.h : box(ed).y + 4;
        const free = ide.clientWidth - o.up.el.offsetWidth - 12; // the card stays inside the window
        const from = box(o.up.from);
        move(o.up.el, { x: Math.min(from.x, free), y: from.y }, { x: Math.min(code.x, free), y: top }, p, true);
      }
    });
    if (tied > 0) {
      const [a, b, c] = [box(ed), box($('.nr', nine)), box($('.nr', one))];
      thread(svg, b.y - a.y + b.h / 2 + ed.scrollTop, c.y - a.y + c.h / 2 + ed.scrollTop);
    }
    // Keep the end of the file in view while it grows.
    if (!proxy) ed.scrollTop = ed.scrollHeight;
    put(feed, 'cut', feed.firstElementChild.offsetHeight > feed.clientHeight + 2);
  }

  let near = false; // in the middle of the screen: a scene may begin
  let seen = false; // anywhere on the screen: a scene that began plays to its end
  let asked = 0;
  let last = 0;
  const seat = () => {
    const b = root.getBoundingClientRect();
    return Math.max(0, Math.min(N - 1, Math.floor((-b.top / Math.max(1, b.height - innerHeight)) * N)));
  };
  const frame = (time) => {
    asked = 0;
    const s = scenes[now];
    t = still.matches ? s.long : Math.min(s.long, t + Math.min(0.1, (time - (last || time)) / 1000));
    last = time;
    draw();
    if (seen && t < s.long) asked = requestAnimationFrame(frame);
  };
  const go = (again) => {
    const i = seat();
    if (i !== now || again) {
      now = i;
      t = 0;
      beats.forEach((b, k) => b.classList.toggle('now', k === i));
    }
    if (near && !asked) (last = 0), (asked = requestAnimationFrame(frame));
  };
  new ResizeObserver(() => now >= 0 && draw()).observe(ide);
  new IntersectionObserver(([e]) => ((near = e.isIntersecting), near && go()), { rootMargin: '-20%' }).observe(root);
  // Off the screen, nothing is left hanging: the scene is put to its end.
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (!seen && last && t > 0) (t = scenes[now].long), draw();
  }).observe(root);
  addEventListener('scroll', () => near && go(), { passive: true });
  still.addEventListener('change', () => go(true));
  beats.forEach((b, i) => $('button', b).addEventListener('click', () => {
    if (i === now) return go(true);
    const r = root.getBoundingClientRect();
    scrollTo({ top: scrollY + r.top + ((i + 0.5) / N) * (r.height - innerHeight), behavior: still.matches ? 'auto' : 'smooth' });
  }));
  ide.classList.toggle('moving', !still.matches);
  now = 0;
  t = still.matches ? scenes[0].long : Math.min(3.5, scenes[0].long);
  draw();
  // For the tests.
  ide.player = { seek: (i, x) => ((near = seen = false), (now = i), (t = x), beats.forEach((b, k) => b.classList.toggle('now', k === i)), draw()), scenes };
}

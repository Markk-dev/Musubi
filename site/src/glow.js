// The light on the page: a wide hill of it stands on a line, cut into two tones, and
// bands run through it like heat over a road. It is at the top of the home page and,
// smaller, at its foot. It drifts slowly, and it is brighter where the pointer is.
import { horizon, noise, screen } from './dither.js';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const soft = (t) => { const k = clamp(t); return k * k * (3 - 2 * k); };
const SWEEP = 2.4; // seconds until the light has come in from the left

// hill: middle and foot of the light, how wide and how high it is, and its strength.
// come: from 0 to 1, how far it has come in.
export function hill(s, time, { x: mx, foot, wide, high, power = 1 }, come = 1, lamp = null) {
  const { w, h, cell, lum } = s;
  // It is worked out for every fourth cell and smoothed in between.
  const [cw, ch] = [(w >> 2) + 2, (h >> 2) + 2];
  if (s.coarse?.length !== cw * ch) s.coarse = new Float32Array(cw * ch);
  const c = s.coarse;
  const head = come * (w * cell * 1.5);
  for (let j = 0, k = 0; j < ch; j++) for (let i = 0; i < cw; i++, k++) {
    const [x, y] = [i * 4 * cell, j * 4 * cell];
    const [across, up] = [(x - mx) / wide, (foot - y) / high];
    const r = across * across + up * up;
    let much = r < 1 ? (1 - r) ** 1.15 : 0;
    if (lamp?.on > 0.01) much += 0.26 * Math.exp(-(((x - lamp.x) ** 2 + ((y - lamp.y) * 1.6) ** 2) / 150 ** 2)) * lamp.on * clamp(much * 6);
    const here = come < 1 ? soft((head - x + 46 * Math.sin(y / 46 + time * 3.2)) / (w * cell * 0.5)) : 1;
    much *= here;
    if (much < 0.01) { c[k] = 0; continue; }
    // Flat bands: they hang a little towards the sides, swell in long waves and rise.
    const swell = (noise(x / 240 + time * 0.05, y / 200 + 9) - 0.5) * 64 + (noise(x / 85 - time * 0.06, 40) - 0.5) * 12;
    const level = foot - y + across * across * high * 0.3 + swell;
    const band = clamp(noise(x / 700 - time * 0.025 + 4, level / 15 - time * 0.2) * 1.7 - 0.35);
    const core = here * clamp(1 - (across * across * 2.6 + (level / high) ** 2 * 5.5));
    c[k] = Math.max(0, power * (much * (0.3 + 0.36 * band) + core * (0.17 + 0.52 * band)) - 0.03);
  }
  for (let y = 0, k = 0; y < h; y++) {
    const [j, v] = [y >> 2, (y & 3) / 4];
    for (let x = 0; x < w; x++, k++) {
      const [a, u] = [j * cw + (x >> 2), (x & 3) / 4];
      const t = c[a] + (c[a + 1] - c[a]) * u;
      lum[k] = t + (c[a + cw] + (c[a + cw + 1] - c[a + cw]) * u - t) * v;
    }
  }
}

// Keeps one light going in a box, but only while somebody can see it.
function burn(box, canvas, still, size, comes) {
  const s = screen(canvas);
  const lamp = { x: 0, y: 0, tx: 0, ty: 0, on: 0, to: 0 };
  let at = null; // where the hill stands
  let come = comes && !still.matches && scrollY < 200 ? 0 : 1;
  let [seen, asked, last] = [false, 0, 0];
  const light = (time) => (hill(s, time, at, come, lamp), s.show());
  const paint = (now) => {
    asked = 0;
    if (now - last > 31) {
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      if (come < 1) come = Math.min(1, come + dt / SWEEP);
      for (const [k, to] of [['x', lamp.tx], ['y', lamp.ty], ['on', lamp.to]]) lamp[k] += (to - lamp[k]) * Math.min(1, dt * 6);
      light(now / 1000);
    }
    go();
  };
  const go = () => { if (seen && !asked && !still.matches) asked = requestAnimationFrame(paint); };
  const fit = () => {
    at = size();
    canvas.style.top = `${at.top}px`;
    s.fit(at.width, at.height);
    light(still.matches ? 3 : performance.now() / 1000);
  };
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = canvas.getBoundingClientRect();
    [lamp.tx, lamp.ty] = [e.clientX - b.left, e.clientY - b.top];
    lamp.to = lamp.ty < b.height + 40 ? 1 : 0;
    if (lamp.on < 0.02) [lamp.x, lamp.y] = [lamp.tx, lamp.ty];
  }, { passive: true });
  box.addEventListener('pointerleave', () => (lamp.to = 0));
  fit();
  let was = `${box.clientWidth} ${box.clientHeight}`;
  new ResizeObserver(() => { const is = `${box.clientWidth} ${box.clientHeight}`; if (is !== was) (was = is), fit(); }).observe(box);
  new IntersectionObserver((es) => ((seen = es.at(-1).isIntersecting), (last = 0), go())).observe(canvas);
  // For the tests.
  box.player = { light, get tied() { return come; }, skip: () => ((come = 1), light(performance.now() / 1000)) };
}

// The opening: the light stands on the line above the example, and night turns into
// day behind the window.
export function dawn(top, still) {
  const [sky, canvas] = top.querySelectorAll('.dawn canvas, .glow');
  const [hero, glass] = [top.querySelector('.hero'), top.querySelector('.lift')];
  const tilt = () => top.style.setProperty('--tilt', still.matches ? 0 : (1 - clamp(scrollY / Math.max(320, innerHeight * 0.62))).toFixed(3));
  burn(top, canvas, still, () => {
    const width = Math.max(240, top.clientWidth); // a hidden pane has no width yet
    const phone = width <= 860;
    const line = hero.offsetTop + hero.offsetHeight;
    const high = phone ? 200 : 290;
    const [a, b] = [glass.parentNode.offsetTop + glass.offsetTop, glass.offsetHeight];
    horizon(sky, width, a + b, a + b * 0.66, a + b * 0.97);
    top.classList.add('drawn');
    return { top: line - high, width, height: high, x: width / 2, foot: high + 6, wide: phone ? width * 0.62 : Math.min(width * 0.52, 1050), high };
  }, true);
  let asked = 0;
  addEventListener('scroll', () => (asked ||= requestAnimationFrame(() => ((asked = 0), tilt()))), { passive: true });
  still.addEventListener('change', tilt);
  tilt();
}

// And at the foot of the page.
export const dusk = (box, still) => burn(box, box.querySelector('canvas'), still, () => {
  const width = Math.max(240, box.clientWidth);
  const high = Math.min(190, box.clientHeight * 0.33); // below the last link
  return { top: box.clientHeight - high, width, height: high, x: width / 2, foot: high + 6, wide: Math.max(300, width * 0.48), high, power: 0.94 };
});

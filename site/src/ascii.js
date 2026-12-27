// The picture in the opening: a low hill of light, written in letters. It stands on the
// line above the example. Slow bands run through it, and it is a little lighter where
// the pointer is. All of it is grey on black, darker than any text on the page.
const RAMP = ' .:-=+*#%@';
export const TONES = ['#2b2b2b', '#3d3d3d', '#555555', '#737373', '#949494'];
const SWEEP = 2.6; // seconds until the light has come in from the left

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const soft = (t) => { const k = clamp(t); return k * k * (3 - 2 * k); };

// Smooth noise from a small table that repeats.
const N = 64;
const TABLE = (() => { let a = 7; return Float32Array.from({ length: N * N }, () => ((a = (a * 16807) % 2147483647) / 2147483647)); })();
function noise(x, y) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j];
  const [a, b] = [u * u * (3 - 2 * u), v * v * (3 - 2 * v)];
  const at = (p, q) => TABLE[(q & (N - 1)) * N + (p & (N - 1))];
  const [t, d] = [at(i, j) + (at(i + 1, j) - at(i, j)) * a, at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * a];
  return t + (d - t) * b;
}

// A sheet of letters. lum holds the light under each one, from 0 to 1.
export function sheet(canvas) {
  const ctx = canvas.getContext('2d');
  const type = document.createElement('canvas');
  let [cw, ch] = [1, 1]; // one letter in real pixels
  const s = {
    cols: 0, rows: 0, w: 1, h: 1, lum: new Float32Array(0), now: new Uint8Array(0),
    fit(width, height, size = 11) {
      const dpr = devicePixelRatio || 1;
      [cw, ch] = [Math.max(1, Math.round(size * 0.6 * dpr)), Math.max(1, Math.round(size * 1.09 * dpr))];
      [s.w, s.h] = [cw / dpr, ch / dpr];
      // A page in a hidden pane has no size yet. One letter is enough until it has.
      s.cols = Math.max(1, Math.ceil(width / s.w));
      s.rows = Math.max(1, Math.floor(height / s.h));
      (canvas.width = s.cols * cw), (canvas.height = s.rows * ch);
      (canvas.style.width = `${s.cols * s.w}px`), (canvas.style.height = `${s.rows * s.h}px`);
      s.lum = new Float32Array(s.cols * s.rows);
      s.set();
    },
    // Every letter in every tone, once. Again when the typeface has arrived.
    set() {
      (type.width = cw * RAMP.length), (type.height = ch * TONES.length);
      const pen = type.getContext('2d');
      pen.font = `500 ${cw / 0.6}px "Geist Mono", monospace`;
      pen.textAlign = 'center';
      TONES.forEach((tone, row) => {
        pen.fillStyle = tone;
        [...RAMP].forEach((letter, i) => pen.fillText(letter, (i + 0.5) * cw, (row + 0.78) * ch));
      });
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      s.now = new Uint8Array(s.lum.length);
    },
    // More light is a fuller letter and a lighter grey. Only letters that change are drawn.
    show() {
      const { cols, rows, lum, now } = s;
      for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
        const v = clamp(lum[i], 0, 0.999);
        const full = (v * RAMP.length) | 0;
        const next = full && full + RAMP.length * ((v * TONES.length) | 0);
        if (next === now[i]) continue;
        now[i] = next;
        ctx.clearRect(x * cw, y * ch, cw, ch);
        if (next) ctx.drawImage(type, (next % RAMP.length) * cw, ((next / RAMP.length) | 0) * ch, cw, ch, x * cw, y * ch, cw, ch);
      }
    },
  };
  return s;
}

// The hill: x is its middle, wide and high its size. come: how far it has come in, from 0 to 1.
export function hill(s, time, { x: mx, wide, high }, come = 1, lamp = null) {
  const foot = s.rows * s.h;
  const width = s.cols * s.w;
  for (let j = 0, k = 0; j < s.rows; j++) for (let i = 0; i < s.cols; i++, k++) {
    const [x, y] = [(i + 0.5) * s.w, (j + 0.5) * s.h];
    const [across, up] = [(x - mx) / wide, (foot - y) / high];
    const r = across * across + up * up;
    let much = r < 1 ? 1 - r : 0;
    if (come < 1) much *= soft((come * width * 1.55 - x + 46 * Math.sin(y / 46 + time * 3.2)) / (width * 0.5));
    if (much < 0.01) { s.lum[k] = 0; continue; }
    // Flat bands: they hang a little towards the sides, swell in long waves and rise.
    const swell = (noise(x / 240 + time * 0.05, y / 200 + 9) - 0.5) * 58 + (noise(x / 90 - time * 0.06, 40) - 0.5) * 12;
    const level = foot - y + across * across * high * 0.3 + swell;
    const band = clamp(noise(x / 640 - time * 0.03 + 4, level / 21 - time * 0.16) * 1.8 - 0.4);
    let v = much ** 0.8 * (0.12 + 0.62 * band) + much ** 3 * 0.2;
    if (lamp?.on > 0.01) v += 0.22 * Math.exp(-((x - lamp.x) ** 2 + (y - lamp.y) ** 2) / 110 ** 2) * lamp.on * clamp(much * 4);
    s.lum[k] = v;
  }
}

// Keeps the picture going while somebody can see it.
export function ascii(top, still) {
  const canvas = top.querySelector('.ascii');
  const hero = top.querySelector('.hero');
  const s = sheet(canvas);
  const lamp = { x: 0, y: 0, tx: 0, ty: 0, on: 0, to: 0 };
  let at = null; // where the hill stands
  let come = still.matches || scrollY > 200 ? 1 : 0;
  let [seen, asked, last] = [false, 0, 0];
  const light = (time) => (hill(s, time, at, come, lamp), s.show());
  const paint = (now) => {
    asked = 0;
    if (now - last > 40) {
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      come = Math.min(1, come + dt / SWEEP);
      for (const [k, to] of [['x', lamp.tx], ['y', lamp.ty], ['on', lamp.to]]) lamp[k] += (to - lamp[k]) * Math.min(1, dt * 6);
      light(now / 1000);
    }
    go();
  };
  const go = () => { if (seen && !asked && !still.matches) asked = requestAnimationFrame(paint); };
  const again = () => light(still.matches ? 3 : performance.now() / 1000);
  let was = '';
  const fit = () => {
    const is = `${top.clientWidth} ${hero.offsetHeight}`;
    if (is === was) return;
    was = is;
    const width = Math.max(240, top.clientWidth);
    const high = parseFloat(getComputedStyle(hero).paddingBottom) - 14; // the room below the command
    s.fit(width, high, width <= 860 ? 10 : 11);
    at = { x: width / 2, wide: Math.min(width * (width <= 860 ? 0.6 : 0.46), 900), high: high * 1.04 };
    again();
  };
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = canvas.getBoundingClientRect();
    [lamp.tx, lamp.ty, lamp.to] = [e.clientX - b.left, e.clientY - b.top, 1];
    if (lamp.on < 0.02) [lamp.x, lamp.y] = [lamp.tx, lamp.ty];
  }, { passive: true });
  hero.addEventListener('pointerleave', () => (lamp.to = 0));
  fit();
  document.fonts?.load('500 11px "Geist Mono"').then(() => (s.set(), again()));
  new ResizeObserver(fit).observe(hero);
  new IntersectionObserver((es) => ((seen = es.at(-1).isIntersecting), (last = 0), go())).observe(canvas);
  // For the tests.
  top.player = { light, get tied() { return come; }, skip: () => ((come = 1), again()) };
}

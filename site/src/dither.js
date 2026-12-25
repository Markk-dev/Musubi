// Light in two tones. Everything is first painted as brightness into a coarse grid
// of cells. Then a fixed pattern of thresholds cuts it to nothing, dark or light.
export const WARM = { dark: '#563a37', light: '#f1e0dc' }; // grey and white with a hint of red
export const DAY = { dark: '#5c5c5c', light: '#fafafa' };

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
// Bayer's pattern, eight by eight: neighbours are as different as they can be.
const PATTERN = (() => {
  let m = [[0]];
  for (let k = 0; k < 3; k++) {
    const n = m.length;
    m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][y < n ? 0 : 1][x < n ? 0 : 1]));
  }
  return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
})();
export const threshold = (x, y) => PATTERN[(y & 7) * 8 + (x & 7)];

// A cell is a whole number of real pixels, so its edges stay sharp.
export const cellSize = () => { const dpr = devicePixelRatio || 1; return Math.max(2, Math.round(2.5 * dpr)) / dpr; };
const pack = (hex) => { const n = parseInt(hex.slice(1), 16); return (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16); };

export function screen(canvas, { dark, light } = WARM) {
  const ctx = canvas.getContext('2d');
  const tones = Uint32Array.of(0, pack(dark), pack(light));
  let image;
  let out;
  const s = {
    w: 0, h: 0, cell: 1, lum: new Float32Array(0),
    fit(width, height) {
      s.cell = cellSize();
      // A page in a hidden pane has no size yet. One cell is enough until it has.
      s.w = Math.max(1, Math.ceil(width / s.cell));
      s.h = Math.max(1, Math.ceil(height / s.cell));
      (canvas.width = s.w), (canvas.height = s.h);
      (canvas.style.width = `${s.w * s.cell}px`), (canvas.style.height = `${s.h * s.cell}px`);
      s.lum = new Float32Array(s.w * s.h);
      image = ctx.createImageData(s.w, s.h);
      out = new Uint32Array(image.data.buffer);
    },
    // 0 is nothing, 0.5 is all dark, 1 is all light.
    show() {
      const { w, h, lum } = s;
      for (let y = 0, i = 0; y < h; y++) {
        const row = (y & 7) * 8;
        for (let x = 0; x < w; x++, i++) {
          const v = lum[i];
          out[i] = v <= 0 ? 0 : tones[Math.min(2, (v * 2 + PATTERN[row + (x & 7)]) | 0)];
        }
      }
      ctx.putImageData(image, 0, 0);
    },
  };
  return s;
}

// Smooth noise from a small table that repeats.
const N = 64;
const TABLE = (() => { let a = 7; return Float32Array.from({ length: N * N }, () => ((a = (a * 16807) % 2147483647) / 2147483647)); })();
export function noise(x, y) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j];
  const [a, b] = [u * u * (3 - 2 * u), v * v * (3 - 2 * v)];
  const at = (p, q) => TABLE[(q & (N - 1)) * N + (p & (N - 1))];
  const [t, d] = [at(i, j) + (at(i + 1, j) - at(i, j)) * a, at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * a];
  return t + (d - t) * b;
}

// Night turns into day over these pixels. It is drawn once for each size.
export function horizon(canvas, width, height, from, till) {
  const s = screen(canvas, DAY);
  s.fit(width, height);
  for (let y = 0, k = 0; y < s.h; y++) for (let x = 0; x < s.w; x++, k++) {
    const [px, py] = [x * s.cell, y * s.cell];
    const t = (py - from) / (till - from);
    const sway = (noise(px / 260, py / 44) - 0.5) * 0.5 + (noise(px / 90 + 20, py / 16) - 0.5) * 0.16;
    const v = clamp(t + sway * Math.max(0, 4 * t * (1 - t)));
    s.lum[k] = v * 1.02;
  }
  s.show();
}

// A new picture comes through its cover, cell by cell.
export function dissolve(el, color = '#000000', ms = 620) {
  el.querySelector(':scope > .veil')?.remove();
  const canvas = Object.assign(document.createElement('canvas'), { className: 'veil' });
  canvas.setAttribute('aria-hidden', 'true');
  const s = screen(canvas, { dark: color, light: color });
  s.fit(el.clientWidth, el.clientHeight);
  const start = performance.now();
  const step = (now) => {
    const p = (now - start) / ms;
    if (p >= 1 || !canvas.isConnected) return canvas.remove();
    for (let y = 0, k = 0; y < s.h; y++) {
      // From the top down, with a soft edge.
      const v = clamp((y / s.h) * 0.5 + 1 - p * 1.5) / 2;
      for (let x = 0; x < s.w; x++, k++) s.lum[k] = v;
    }
    s.show();
    requestAnimationFrame(step);
  };
  s.lum.fill(1);
  s.show();
  el.append(canvas);
  requestAnimationFrame(step);
}

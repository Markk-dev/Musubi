// Project a height field into a valley, then print it with a two-colour dot screen.
// Meshes only change with the viewport. The camera moves the individual depth planes.
const clamp = t => Math.min(1, Math.max(0, t));
const mix = (a, b, t) => a + t * (b - a);
const smooth = t => t * t * (3 - 2 * t);
const random = (i, j) => {
  let x = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801);
  x = Math.imul(x ^ (x >>> 16), 2246822519);
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};
function noise(x, z) {
  const i = Math.floor(x), j = Math.floor(z);
  const u = smooth(x - i), v = smooth(z - j);
  return mix(mix(random(i, j), random(i+1, j), u), mix(random(i, j+1), random(i+1, j+1), u), v);
}

export function relief(x, z, layer) {
  const k = x * 8.8 + 31 * layer;
  const warp = noise(k * 1.32, z * 2.1 + 13) - .5;
  const fold = k + .49 * warp + .16 * Math.sin(z * 4.6 + layer);
  let ridge = 0;
  for (let f = 1, size = .38; f < 64; f *= 2.12, size *= .48) {
    const n = noise(fold * f, (z * 1.24 + warp * .26) * f);
    ridge += (1 - Math.abs(2 * n - 1)) * size;
  }
  const edge = smooth(clamp((Math.abs(x - .5) - .05) * 2.36));
  const peak = Math.exp(-8 * (z - .4) ** 2);
  return (.26 + edge * .74) * (.29 + .94 * ridge) * (.44 + .56 * peak);
}

// The facing and steepness of each triangle control its ink coverage.
export function landscape(w, h, layer) {
  const buffer = new Float32Array(w * h);
  const heights = new Float32Array(w);
  const depth = 170;
  const base = [.672, .715, .815][layer];
  const size = [.53, .62, .48][layer] * mix(.745, 1, smooth(clamp((w / h - .45) / 1.15)));
  const contrast = [.37, 1, .64][layer];
  for (let j = 0; j <= depth; j++) {
    const z = j / depth;
    for (let i = 0; i < w; i++) {
      const x = i / w;
      const height = relief(x, z, layer);
      const y = (base + z * .33 - size * height) * h;
      const last = j === 0 ? y : heights[i];
      const dx = i === 0 ? 0 : (y - heights[i-1]) * w / h;
      const dz = (y - last) * depth / h;
      const diffuse = (.38 + dx * (x < .5 ? -1 : 1) - .62 * dz) / Math.hypot(1, dx, dz * 2.5);
      const value = contrast * clamp(.14 + diffuse * .88 + height * .39 - z * .4);
      for (let v = Math.max(0, Math.floor(y)); v < Math.min(h, Math.ceil(last) + 1); v++) {
        buffer[v*w+i] = .002 + value;
      }
      heights[i] = y;
    }
  }
  return buffer;
}

export function print(plate, w, h, scale, layer) {
  plate.width = w;
  plate.height = h;
  const ctx = plate.getContext('2d');
  const raster = ctx.createImageData(w, h);
  const cols = Math.min(w, 1420);
  const rows = Math.min(h, 590);
  const lum = landscape(cols, rows, layer);
  const pitch = scale * [3, 3.35, 4][layer];
  const screen = Array.from({length: w + h}, (_, i) => Math.cos(i * Math.PI / pitch));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const grey = lum[Math.floor(y * rows / h)*cols + Math.floor(x * cols / w)];
      if (!grey) continue;
      const i = (y*w+x)*4;
      const spec = random(x,y);
      const dot = .5 + .242 * (screen[x + y] + screen[w - x + y]);
      const ink = clamp(.5 + (grey * .97 - dot + .24 * (spec - .5)) * 4.7);
      const amount = (ink * .88 + .12 * grey) * (.82 + .18 * spec);
      raster.data[i] = 7 + 248 * amount;
      raster.data[i+1] = 7 + (24 + 36 * grey) * amount;
      raster.data[i+2] = 8 + (14 + 25 * grey) * amount;
      raster.data[i+3] = 255;
    }
  }
  ctx.putImageData(raster, 0, 0);
  return plate;
}

export function terrain(canvas, still) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let layers, w, h, dpr, timeout, frame, prev = 0;
  let worker;
  let tx = 0, ty = 0, x = 0, y = 0, visible = true;
  function draw(time) {
    frame = 0;
    const gain = still.matches ? 1 : 1 - Math.exp(-Math.min(50, time - prev) / 180);
    prev = time;
    x = mix(x, still.matches ? 0 : tx, gain);
    y = mix(y, still.matches ? 0 : ty, gain);
    ctx.clearRect(0,0,w,h);
    const scroll = still.matches ? 0 : Math.min(1, Math.max(0, scrollY / innerHeight));
    layers.forEach((layer, i) => {
      const dx = (i + 1) * x * 3;
      const dy = (i + 1) * y * 2 + scroll * (2 - i) * 25;
      ctx.drawImage(layer, Math.round((dx-12)*dpr), Math.round((dy-12)*dpr));
    });
    if (!still.matches && Math.abs(tx-x)+Math.abs(ty-y) > .004) wake();
  }
  function wake() {
    if (visible && layers && !frame) frame = requestAnimationFrame(draw);
  }
  function rebuild() {
    dpr = Math.min(1.5, devicePixelRatio || 1, 2100 / Math.max(1, canvas.clientWidth));
    w = Math.round(canvas.clientWidth * dpr);
    h = Math.round(canvas.clientHeight * dpr);
    worker?.terminate();
    if (!w || !h) return;
    const bleed = Math.ceil(24 * dpr);
    const size = [w + bleed, h + bleed, dpr];
    function commit(plates) {
      worker?.terminate();
      worker = null;
      layers?.forEach(plate => plate.close?.());
      layers = plates;
      canvas.width = w;
      canvas.height = h;
      canvas.classList.add('ready');
      wake();
    }
    function fallback() {
      commit([0, 1, 2].map(i => print(document.createElement('canvas'), ...size, i)));
    }
    // Keep rendering separate from scrolling and terminal playback. Transfer
    // the finished plates only once, retaining the old ones during a resize.
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      try {
        worker = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = e => commit(e.data);
        worker.onerror = e => { e.preventDefault(); fallback(); };
        worker.postMessage(size);
        return;
      } catch { /* A content policy may disallow workers. */ }
    }
    fallback();
  }
  rebuild();
  new ResizeObserver(() => {
    if (Math.round(canvas.clientWidth*dpr) === w && Math.round(canvas.clientHeight*dpr) === h) return;
    clearTimeout(timeout);
    timeout = setTimeout(rebuild, 150);
  }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(canvas);
  canvas.closest('.top').addEventListener('pointermove', e => {
    if (still.matches || !visible || e.pointerType === 'touch') return;
    tx = 2 * e.clientX / innerWidth - 1;
    ty = 2 * e.clientY / innerHeight - 1;
    wake();
  }, { passive: true });
  addEventListener('scroll', () => { if (!still.matches) wake(); }, { passive: true });
  still.addEventListener('change', wake);
}

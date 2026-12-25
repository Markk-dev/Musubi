// The knot. A level cord meets two round loops, and four short pieces are woven
// where the loops hold each other. The cord is open wherever it passes underneath,
// so the knot is a set of separate pieces. The logo, the cards and the menu use it.

// One unit is about a third of the knot. The middle is 0, 0 and y runs down.
const LOOP = [[-0.515, -0.368], [-0.7, -0.48], [-0.945, -0.533], [-1.19, -0.48], [-1.39, -0.3], [-1.482, -0.046], [-1.435, 0.21], [-1.28, 0.406], [-1.04, 0.505], [-0.76, 0.45], [-0.56, 0.336], [-0.415, 0.235]];
const STEEP = [[-0.372, -0.2], [-0.236, 0.086]];
const FLAT = [[-0.118, -0.206], [0.08, -0.358]];
// The other half is the same one, turned upside down.
const turn = (points) => points.map(([x, y]) => [-x, -y]);
export const PIECES = [LOOP, STEEP, FLAT, turn(LOOP), turn(STEEP), turn(FLAT)];
export const WIDTH = 0.21; // of the cord
const LINE = 1.845; // where the level cord begins on each side

// A smooth line through the points, cut into short pieces.
function smooth(points, piece) {
  const out = [];
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  const k = (p, q) => Math.max(1e-4, Math.hypot(q[0] - p[0], q[1] - p[1]) ** 0.5);
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const t1 = k(a, b);
    const t2 = t1 + k(b, c);
    const t3 = t2 + k(c, d);
    const parts = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / piece);
    for (let s = 0; s < parts; s++) {
      const t = t1 + ((t2 - t1) * s) / parts;
      const mix = (p, q, u, v) => [0, 1].map((j) => ((v - t) * p[j] + (t - u) * q[j]) / (v - u));
      const A1 = mix(a, b, 0, t1), A2 = mix(b, c, t1, t2), A3 = mix(c, d, t2, t3);
      out.push(mix(mix(A1, A2, 0, t2), mix(A2, A3, t1, t3), t1, t2));
    }
  }
  return [...out, points.at(-1)];
}

// The knot as one SVG path. It needs round line ends and size * WIDTH as its width.
// far: how far the level cord runs to both sides, in the units of the picture.
export function svgPath({ size = 100, x = 0, y = 0, far = 0, digits = 1 } = {}) {
  const at = ([px, py]) => `${(x + px * size).toFixed(digits)} ${(y + py * size).toFixed(digits)}`;
  const line = (points) => `M${points.map(at).join('L')}`;
  return PIECES.map((p) => line(p.length > 2 ? smooth(p, 0.07) : p)).join('')
    + (far ? `M${(x - far).toFixed(digits)} ${y}H${(x - LINE * size).toFixed(digits)}M${(x + LINE * size).toFixed(digits)} ${y}H${(x + far).toFixed(digits)}` : '');
}

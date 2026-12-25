// The mascot in Claude Code's start screen. Its shape is the icon, 16 by 10 squares.
// Its moves were recorded from Claude Code v2.1.358, which shows a new frame every
// 108 ms. The laptop is drawn for this site: Claude's desktop app has a scene like it.
// The browser and the build both use this file.
export const TICK = 0.108;

// How it looks from each side: body from x to x, length of an arm, feet and eyes.
const SIDES = {
  front: { body: [2, 14], arm: 2, feet: [3, 5, 10, 12], eyes: [4, 11] },
  turned: { body: [2, 14], arm: 2, feet: [3, 5, 10, 12], eyes: [5, 11] },
  right: { body: [4, 12], arm: 0, feet: [4, 6, 9, 11], eyes: [7, 10] },
  left: { body: [4, 12], arm: 0, feet: [4, 6, 9, 11], eyes: [5, 8] },
  nearly: { body: [3, 13], arm: 1, feet: [4, 6, 9, 11], eyes: [4, 10] },
  edge: { body: [6, 10], arm: 0, feet: [6, 9], eyes: [] },
};
const back = (side) => ({ side, eyes: 'none' });

// Every pose is the resting one with a few changes. down: how far it has sunk, in squares.
const REST = { side: 'front', eyes: 'open', arms: 'out', feet: 'all', down: 0 };
const UP = { arms: 'up' };
const LOW = { arms: 'in', down: 4 };
const DUST = { ...LOW, mark: 'dust' };
const HAPPY = { eyes: 'shut' };
const AIR = { mark: 'shade' };

// Each move is a list of frames: how many ticks, and the pose.
export const MOVES = {
  peek: [[2, { down: 8 }], [2, { down: 8, eyes: 'right' }], [2, { down: 8, eyes: 'left' }], [1, { down: 8 }], [1, { down: 4 }], [2, UP], [1, {}], [1, HAPPY]],
  drop: [[2, { ...UP, down: -8 }], [2, { ...UP, down: -4 }], [1, { ...LOW, mark: 'dots' }], [2, {}], [1, HAPPY]],
  hop: [[2, { ...UP, ...HAPPY }], [2, { ...DUST, ...HAPPY }], [1, HAPPY]],
  look: [[3, { eyes: 'right' }], [3, { eyes: 'left' }]],
  shiver: [[2, { eyes: 'left' }], [1, { eyes: 'right' }], [1, { eyes: 'left' }], [1, UP]],
  jump: [[1, { ...LOW, mark: 'dots' }], [1, DUST], [1, UP], [1, {}], [1, DUST], [1, UP]],
  stomp: [[2, { feet: 'left' }], [1, { feet: 'right' }], [1, { feet: 'left' }], [1, { feet: 'right' }], [1, { feet: 'left' }], [1, { feet: 'right' }], [1, UP]],
  spin: [[1, { side: 'turned' }], [1, { side: 'right' }], [1, { side: 'edge' }], [1, back('right')], [1, back('nearly')], [1, back('front')], [1, back('right')], [1, { side: 'edge' }], [1, { side: 'left' }], [1, { side: 'nearly' }]],
  twirl: [[1, LOW], [1, { ...UP, ...AIR }], [1, { side: 'right', ...AIR }], [2, { ...back('right'), ...AIR }], [1, { side: 'left', ...AIR }], [1, { ...UP, ...AIR }], [1, DUST]],
};
for (const frames of Object.values(MOVES)) for (const f of frames) f[1] = { ...REST, ...f[1] };
export const seconds = (move) => MOVES[move].reduce((n, [ticks]) => n + ticks, 0) * TICK;

// The pose of a move after t seconds. When the move is over, it rests.
export function poseAt(move, t) {
  let n = Math.floor(t / TICK + 1e-6);
  if (n >= 0) for (const [ticks, pose] of MOVES[move] || []) if ((n -= ticks) < 0) return pose;
  return REST;
}

// While it works it types. l and r are its arms, a dot is a short rest, and o is a
// look at the lines it has written.
const KEYS = 'lrlrrlrl.lrlrlrr.oo.rlrllrlr.o.';
const LAP = { arms: 'in', feet: 'all', side: 'front', eyes: 'low', down: 0, lap: 3 };
const TYPING = { l: { ...LAP, arms: 'type-l' }, r: { ...LAP, arms: 'type-r' }, '.': LAP, o: { ...LAP, eyes: 'along' } };
const OPENING = [{ ...REST, eyes: 'low', lap: 1 }, { ...REST, eyes: 'low', arms: 'in', lap: 2 }, LAP];
// t: seconds since it began to work, left: seconds until it is done.
export function workAt(t, left) {
  const [n, m] = [Math.floor(t / TICK + 1e-6), Math.floor(left / TICK + 1e-6)];
  return OPENING[Math.min(n, m)] || TYPING[KEYS[(n - 3) % KEYS.length]];
}

const box = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
const drawn = new Map();

// A pose as three SVG paths: skin, eyes and the marks on the floor. No pose, no mascot.
export function shape(pose = REST) {
  if (!pose) return ['', '', ''];
  if (drawn.has(pose)) return drawn.get(pose);
  const { body: [a, b], arm, feet, eyes } = SIDES[pose.side];
  const y = pose.down;
  let skin = box(a, y, b - a, 8);
  // Arms and feet reach a little into the body, so no line shows between them.
  if (arm && pose.arms === 'out') skin += box(a - arm, y + 4, arm + 0.5, 2) + box(b - 0.5, y + 4, arm + 0.5, 2);
  if (pose.arms === 'in') skin += box(a - 1, y + 4, 1.5, 2) + box(b - 0.5, y + 4, 1.5, 2);
  if (pose.arms === 'up') skin += box(a - 2, y + 2, 2, 2) + box(a - 1, y + 2, 1.5, 4) + box(b, y + 2, 2, 2) + box(b - 0.5, y + 2, 1.5, 4);
  if (pose.arms?.startsWith('type')) for (const s of 'lr') { const up = pose.arms.at(-1) === s ? 0 : 1.5; skin += box(s === 'l' ? a - 1.5 : b - 0.5, y + 3.5 + up, 2, 2); }
  for (const x of feet) if (pose.feet === 'all' || (pose.feet === 'left') === x < 8) skin += box(x, y + 7.5, 1, 2.5);
  const [dx, dy] = { right: [1, -1], left: [-1, -1], low: [0, 0.5], along: [1, 0.5] }[pose.eyes] || [0, 0];
  const look = pose.eyes === 'none' ? '' : eyes.map((x) => (pose.eyes === 'shut' ? box(x - 0.5, y + 3, 2, 1) : box(x + dx, y + 2 + dy, 1, 2))).join('');
  const marks = {
    shade: box(5, 11.5, 6, 0.5),
    dots: box(-0.5, 9.5, 0.5, 0.5) + box(16, 9.5, 0.5, 0.5),
    dust: [-1, 15.2].map((x) => box(x, 9.75, 0.6, 0.5) + box(x + 0.6, 9.25, 0.6, 0.5) + box(x + 1.2, 9.75, 0.6, 0.5)).join(''),
  }[pose.mark] || '';
  // The laptop from behind. A hole in its lid lets the orange through, like a logo.
  const high = [0, 1.75, 3.5, 4.75][pose.lap || 0];
  const laptop = high ? box(3, 9.5, 10, 0.75) + box(4, 9.6 - high, 8, high) + (pose.lap === 3 ? 'M7.25 6.5v1.25h1.5v-1.25z' : '') : '';
  drawn.set(pose, [skin, look, marks + laptop]);
  return drawn.get(pose);
}

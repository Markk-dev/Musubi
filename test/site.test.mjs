import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WIDTH, svgPath } from '../site/src/knot.js';
import { facts } from '../bench/report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = path.join(root, 'site/dist');
const built = spawnSync(process.execPath, ['site/build.mjs'], { cwd: root, encoding: 'utf8' });
const pages = ['index.html', 'docs.html', 'benchmarks.html', 'research.html', 'changelog.html'];
const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');

test('the knot is six pieces that never touch, on a level cord', () => {
  const read = (far) => svgPath({ size: 100, digits: 3, far }).split('M').slice(1).map((d) => {
    if (d.includes('H')) { const [, x, y, to] = d.match(/^(\S+) (\S+)H(\S+)$/).map(Number); return Array.from({ length: 200 }, (_, i) => [x + ((to - x) * i) / 199, y]); }
    return d.split('L').map((p) => p.split(' ').map(Number)).flatMap((p, i, l) => (i ? Array.from({ length: 20 }, (_, k) => [0, 1].map((j) => l[i - 1][j] + ((p[j] - l[i - 1][j]) * (k + 1)) / 20)) : [p]));
  });
  assert.equal(read(0).length, 6);
  const pieces = read(400);
  assert.equal(pieces.length, 8);
  // Turned upside down it is the same knot.
  for (let n = 0; n < 3; n++) assert.ok(Math.hypot(pieces[n][0][0] + pieces[n + 3][0][0], pieces[n][0][1] + pieces[n + 3][0][1]) < 0.01);
  // Between two pieces there is always a gap: there the cord passes underneath.
  for (let n = 0; n < 8; n++) for (let m = n + 1; m < 8; m++) {
    const near = Math.min(...pieces[n].map((p) => Math.min(...pieces[m].map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))));
    assert.ok(near > WIDTH * 104, `${n} and ${m} are ${near.toFixed(1)} apart`);
  }
});

test('the site builds, and every link and file on it exists', () => {
  assert.equal(built.status, 0, built.stderr);
  const ids = Object.fromEntries(pages.map((p) => [p, new Set([...read(p).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
  for (const p of pages) {
    const html = read(p);
    const all = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(all).size, all.length, `${p} uses an id twice`);
    for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^https:\/\//.test(url)) continue;
      const [file, hash] = url.split('#');
      const target = file || p;
      assert.ok(fs.existsSync(path.join(dist, target)), `${p} links to ${url}`);
      if (hash) assert.ok(ids[target].has(hash), `${p} links to ${url}`);
    }
    for (const [, id] of html.matchAll(/aria-(?:controls|labelledby)="([^"]+)"/g)) assert.ok(ids[p].has(id), `${p}: ${id}`);
    assert.equal(html.match(/<h1/g).length, 1, p);
    assert.doesNotMatch(html, /undefined|NaN|\[object/, p);
  }
});

test('the landing page shows the measured numbers', () => {
  const html = read('index.html');
  for (const n of [facts.fewer, facts.cheaper, facts.full, facts.fullDefault, facts.over]) assert.ok(html.includes(n), n);
});

test('numbers that count up end on the number written in the page', () => {
  const cells = [...read('index.html').matchAll(/data-n="([^"]+)" data-d="(\d)" data-u="([^"]*)">([^<]+)</g)];
  assert.ok(cells.length >= 7);
  for (const [, n, d, u, shown] of cells) assert.equal(Number(n).toFixed(d) + u, shown);
});

test('the example is complete without a script, and its cards are real records', () => {
  const html = read('index.html');
  const records = JSON.parse(read('records.json')).filter((e) => e.text).map((e) => e.text.replaceAll('`', ''));
  const apps = html.split('<div class="app ').slice(1);
  assert.deepEqual(apps.map((a) => a.split('"')[0]), ['claude', 'codex', 'cursor', 'antigravity']);
  for (const app of apps) {
    assert.equal(app.match(/<section class="pane /g).length, 2);
    const notes = [...app.matchAll(/data-k="rec"[\s\S]*?<span class="words">([^<]+)</g)].map((m) => m[1].replaceAll('&#39;', "'"));
    assert.equal(notes.length, 2, 'one note for each of the two topics');
    assert.ok(notes.every((t) => records.includes(t)), notes.join());
  }
});

test('the five scenes show the real file, and notes that Musubi wrote', () => {
  const html = read('index.html');
  const scenes = html.slice(html.indexOf('<section class="story"'), html.indexOf('<section class="bench"'));
  const words = (s) => s.replace(/<[^>]+>/g, '').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
  const log = JSON.parse(read('records.json'));
  assert.deepEqual([...scenes.matchAll(/data-beat="(\w+)"/g)].map((m) => m[1]), ['save', 'link', 'recall', 'check', 'hold']);
  const file = scenes.slice(scenes.indexOf('data-of="log">', scenes.indexOf('class="ed"')), scenes.indexOf('<div class="file" data-of="proxy"'));
  const lines = [...file.matchAll(/data-line="(\d+)"><div><span class="nr">\d+<\/span><code>(.*?)<\/code>/g)].map((m) => [+m[1], words(m[2]).replace('⋯', '')]).filter(([, t]) => t);
  assert.equal(lines.length, 3);
  for (const [n, text] of lines) assert.equal(text, JSON.stringify(log[n - 1]), `line ${n}`);
  const texts = log.map((e) => e.text?.replaceAll('`', ''));
  const notes = [...scenes.matchAll(/<span class="words">(.*?)<\/span>/g)].map((m) => words(m[1]));
  assert.equal(notes.length, 5);
  for (const t of notes) assert.ok(texts.includes(t), t);
  assert.match(words(scenes), /check first: infra\/proxy\.yaml now has "stream_idle_timeout: 3600s"/);
});

test('every script the page loads is there', () => {
  for (const f of fs.readdirSync(dist).filter((x) => x.endsWith('.js'))) {
    for (const [, from] of read(f).matchAll(/^import .* from '([^']+)'/gm)) assert.ok(fs.existsSync(path.join(dist, from)), `${f} loads ${from}`);
  }
});

test('the opening has one command, and the board has four measures', () => {
  const html = read('index.html');
  const hero = html.slice(html.indexOf('<section class="hero"'), html.indexOf('<section class="stage"'));
  assert.equal(hero.match(/<(?:button|a)\b/g).length, 1);
  assert.deepEqual([...html.matchAll(/id="t-v-(\w+)"/g)].map((m) => m[1]), ['kept', 'cost', 'sent', 'time']);
});

test('the opening has one picture, in letters, and the page has no other', async () => {
  const html = read('index.html');
  assert.equal(html.match(/<canvas/g).length, 1);
  assert.match(html, /<section class="hero"><canvas class="ascii" aria-hidden="true">/);
  // A stand-in for the browser's canvas that notes what is drawn.
  const drawn = [];
  const pen = { fillText() {}, clearRect() {}, drawImage: (...a) => drawn.push(a) };
  globalThis.document = { createElement: () => ({ getContext: () => pen }) };
  globalThis.devicePixelRatio = 1.25;
  const { TONES, sheet, hill } = await import('../site/src/ascii.js');
  const canvas = { style: {}, getContext: () => pen };
  const s = sheet(canvas);
  s.fit(1200, 176);
  const at = { x: 600, wide: 550, high: 180 };
  const row = (y) => s.lum.slice(y * s.cols, (y + 1) * s.cols).reduce((n, v) => n + v, 0) / s.cols;
  for (const time of [0, 7, 40, 300]) {
    hill(s, time, at);
    assert.ok(s.lum.every((v) => v >= 0 && v < 1.1));
    assert.ok(row(s.rows - 2) + row(s.rows - 3) > 2 * row(1), `${time}`);
    assert.ok(s.lum.filter((v) => v > 0.8).length < s.lum.length * 0.06, 'never a bright patch');
  }
  s.show();
  assert.ok(drawn.length > 200);
  drawn.length = 0;
  s.show();
  assert.equal(drawn.length, 0, 'letters that stay are not drawn again');
  hill(s, 7, at, 0);
  assert.ok(s.lum.filter((v) => v > 0).length < s.lum.length * 0.02, 'before it comes in there is only black');
  // Black and white: every tone is a plain grey, and darker than the text.
  for (const t of TONES) assert.match(t, /^#([0-9a-f]{2})\1\1$/);
  assert.ok(parseInt(TONES.at(-1).slice(1, 3), 16) < 0xa0);
  // A page in a hidden pane has no size yet.
  s.fit(0, 0);
  assert.ok(canvas.width > 0 && canvas.height > 0);
  delete globalThis.document;
  delete globalThis.devicePixelRatio;
});

test('the four depths play by themselves and have nothing to click', () => {
  const html = read('index.html');
  const part = html.slice(html.indexOf('<section class="depths"'), html.indexOf('<section class="query'));
  assert.doesNotMatch(part, /role="tab"|<a /);
  assert.equal(part.match(/<button/g).length, 1); // only the hidden one that pauses it, for the keyboard
  assert.equal(part.match(/class="keys"/g).length, 1);
  assert.equal(part.match(/<li>/g).length, 4);
  // Without a script it is a list with every text in it.
  assert.match(part, /class="board whole"/);
  assert.deepEqual([...part.matchAll(/data-tokens="(\d+)"><h3>\w+, (\d+) tokens/g)].map((m) => m[1] === m[2]), [true, true, true, true]);
});

test('no scroll bars, and a note under every table that can be wider than the screen', () => {
  const css = read('style.css');
  assert.match(css, /\* \{ scrollbar-width: none; \}/);
  assert.match(css, /\.table \{ overflow: auto hidden; \}/);
  for (const p of pages) {
    const html = read(p);
    assert.equal((html.match(/<div class="table"/g) || []).length, (html.match(/<\/table><\/div><button type="button" class="more" hidden>/g) || []).length, p);
  }
});

test('the mascot has the shape of its icon and rests between its moves', async () => {
  const { MOVES, TICK, poseAt, seconds, shape, workAt } = await import('../site/src/clawd.js');
  // Which of the 16 by 10 squares are filled, read back from the paths.
  const squares = (d) => {
    const on = new Set();
    for (const [, x, y, w, h] of d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h([\d.]+)v([\d.]+)/g)) for (let r = 0; r < 12; r++) for (let c = -1; c < 17; c++) if (c + 0.5 > +x && c + 0.5 < +x + +w && r + 0.5 > +y && r + 0.5 < +y + +h) on.add(`${c},${r}`);
    return on;
  };
  const [skin, eyes] = shape().map(squares);
  const picture = Array.from({ length: 10 }, (_, r) => Array.from({ length: 16 }, (_, c) => (eyes.has(`${c},${r}`) ? 'o' : skin.has(`${c},${r}`) ? '#' : '.')).join(''));
  assert.deepEqual(picture, [
    '..############..', '..############..', '..##o######o##..', '..##o######o##..', '################',
    '################', '..############..', '..############..', '...#.#....#.#...', '...#.#....#.#...',
  ]);
  for (const move of Object.keys(MOVES)) {
    assert.notEqual(poseAt(move, 0), poseAt());
    assert.equal(poseAt(move, seconds(move) + 0.001), poseAt());
    assert.ok(seconds(move) > 0.4 && seconds(move) < 1.5, move);
  }
  assert.deepEqual(shape(null), ['', '', '']);
  // At work it opens the laptop, types with one arm after the other, and closes it again.
  const laps = (list) => list.map((n) => workAt(...n).lap);
  assert.deepEqual(laps([[0, 9], [TICK, 9], [2 * TICK, 9], [3 * TICK, 9]]), [1, 2, 3, 3]);
  assert.deepEqual(laps([[9, 2 * TICK], [9, TICK], [9, 0]]), [3, 2, 1]);
  const arms = Array.from({ length: 40 }, (_, i) => workAt((3 + i) * TICK, 9).arms);
  assert.ok(arms.filter((x) => x === 'type-l').length > 8 && arms.filter((x) => x === 'type-r').length > 8);
});

test('a record card stays inside its column', () => {
  const rule = fs.readFileSync(path.join(root, 'site/src/apps.css'), 'utf8').match(/^\.rec \{[^}]*\}/m)[0];
  assert.doesNotMatch(rule, /width:|margin/);
});

test('a drawing that fails never hides the page', () => {
  // Black, white and the picture's place come from the style sheet, not from a script.
  assert.match(read('style.css'), /\.gauge::before \{ content: ""; [^}]*background: #fafafa; \}/);
  assert.match(read('home.js'), /try \{\s+ascii\(\$\('\.top'\), still\);\s+\} catch/);
});

test('the old name appears only where it explains the change', () => {
  for (const p of pages.filter((x) => x !== 'changelog.html')) assert.doesNotMatch(read(p), /khipu/i, p);
  assert.match(read('changelog.html'), /Khipu is now called Musubi/);
});

test('corners are square everywhere', () => {
  const css = read('style.css');
  assert.deepEqual([...css.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim()), ['0']);
});

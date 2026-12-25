import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { truth } from '../bench/truth.mjs';

const stored = JSON.parse(fs.readFileSync(new URL('../bench/results.json', import.meta.url), 'utf8')).truth;
// Every trap has to be caught and no control may raise a false alarm.
for (const set of ['dev', 'final'])
  test(`${set}: every case holds in a real project`, async () => {
    const r = await truth(set);
    assert.deepEqual(r.misses, []);
    assert.equal(r.on, r.cases);
    assert.deepEqual([r.cases, r.off, r.on], [stored[set].cases, stored[set].off, stored[set].on]);
  });

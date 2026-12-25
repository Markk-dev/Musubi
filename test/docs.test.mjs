import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { facts, readmeTable, text } from '../bench/report.mjs';
import { DEFAULTS } from '../skills/musubi/scripts/core.mjs';
import { score } from '../bench/recall.mjs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r/g, '');

test('README and benchmark page show the measured numbers', () => {
  assert.ok(read('README.md').includes(readmeTable));
  assert.ok(read('README.md').includes(`costs ${facts.over} more`));
  assert.equal(read('docs/benchmarks.md'), text);
});

test('the stored match scores are what the code gives today', () => {
  const stored = JSON.parse(read('bench/results.json')).recall;
  for (const set of ['final', 'tune']) for (const k of ['fullText', 'atLeastHeadline', 'quietWithNotes']) assert.equal(score(set)[k], stored[set][k], `${set} ${k}`);
});

test('the reference lists every setting with its default', () => {
  const ref = read('skills/musubi/references/reference.md');
  for (const [k, v] of Object.entries(DEFAULTS)) if (k !== 'weights') assert.ok(ref.includes(`| \`${k}\` | ${v} |`), k);
});

test('version numbers agree', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.ok(read('skills/musubi/scripts/musubi.mjs').includes(`VERSION = '${version}'`));
  assert.ok(read('CHANGELOG.md').includes(`## [${version}]`));
});

test('the skill file has what agents need to find it', () => {
  const head = read('skills/musubi/SKILL.md').match(/^---\n([\s\S]*?)\n---/)[1];
  assert.match(head, /^name: musubi$/m);
  assert.ok(head.match(/^description: (.+)$/m)[1].length <= 1024);
});

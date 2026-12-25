import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { estimateTokens } from '../skills/musubi/scripts/core.mjs';

// Counts made with OpenAI's o200k_base tokenizer. Other models count differently.
const samples = JSON.parse(fs.readFileSync(new URL('./tokens.json', import.meta.url)));

test('the token estimate stays close to a real tokenizer', () => {
  let real = 0;
  let guess = 0;
  for (const [name, { text, tokens }] of Object.entries(samples)) {
    const e = estimateTokens(text);
    real += tokens;
    guess += e;
    assert.ok(Math.abs(e / tokens - 1) < 0.3, `${name}: ${e} for ${tokens}`);
  }
  assert.ok(Math.abs(guess / real - 1) < 0.05, `all: ${guess} for ${real}`);
});

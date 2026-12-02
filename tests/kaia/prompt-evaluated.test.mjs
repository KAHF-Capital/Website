import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import './helpers.mjs';
import { promptHash } from '../../lib/kaia/prompt-hash.js';

test('the prompt and tools match the last passing eval run', () => {
  const file = new URL('./evals/baseline.json', import.meta.url);
  const baseline = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  assert.ok(baseline, 'No eval baseline yet. Run: npm run kaia:eval');
  assert.equal(baseline.prompt_hash, promptHash(), 'The prompt or tool definitions changed since the last passing eval. Run: npm run kaia:eval');
});

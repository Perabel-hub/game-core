import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions } from '../scripts/version.mjs';

test('compares stable versions numerically and prevents accidental downgrade', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.9.9', '2.0.0'), -1);
  assert.throws(() => compareVersions('1.0.0-beta.1', '1.0.0'));
  assert.throws(() => compareVersions('01.0.0', '1.0.0'));
});

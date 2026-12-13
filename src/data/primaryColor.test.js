import assert from 'node:assert/strict';
import test from 'node:test';
import { getPrimaryColorStyle } from './primaryColor.js';

test('uses white foreground for medium and dark primary colors', () => {
  assert.equal(getPrimaryColorStyle('#007aff')['--primary-foreground'], '#ffffff');
  assert.equal(getPrimaryColorStyle('#4da3ff')['--primary-foreground'], '#ffffff');
});

test('uses black foreground for very light primary colors', () => {
  assert.equal(getPrimaryColorStyle('#d9d9d9')['--primary-foreground'], '#000000');
});

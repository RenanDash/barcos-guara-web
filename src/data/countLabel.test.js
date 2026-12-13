import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCountLabel } from './countLabel.js';

test('uses the singular label for one item', () => {
  assert.equal(formatCountLabel(1, 'passageiro', 'passageiros'), '1 passageiro');
});

test('uses the plural label for zero and multiple items', () => {
  assert.equal(formatCountLabel(0, 'passageiro', 'passageiros'), '0 passageiros');
  assert.equal(formatCountLabel(2, 'passageiro', 'passageiros'), '2 passageiros');
});

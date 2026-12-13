import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePromotionDiscount,
  isValidPromotionCode,
  normalizePromotionCode,
} from './promotionRules.js';

test('normalizes and validates a manager-selected promotion code', () => {
  assert.equal(normalizePromotionCode(' amor26 '), 'AMOR26');
  assert.equal(isValidPromotionCode('amor26'), true);
  assert.equal(isValidPromotionCode('AMO26'), false);
  assert.equal(isValidPromotionCode('AMOR260'), false);
  assert.equal(isValidPromotionCode('AMORXX'), false);
});

test('calculates percentage discounts in cents and supports a full discount', () => {
  assert.equal(calculatePromotionDiscount(49.9, 'percentage', 15), 7.49);
  assert.equal(calculatePromotionDiscount(49.9, 'percentage', 100), 49.9);
});

test('caps fixed discounts at the booking subtotal', () => {
  assert.equal(calculatePromotionDiscount(49.9, 'fixed', 12.5), 12.5);
  assert.equal(calculatePromotionDiscount(49.9, 'fixed', 100), 49.9);
});

test('rejects invalid discount values rather than creating a misleading total', () => {
  assert.throws(() => calculatePromotionDiscount(50, 'percentage', 101));
  assert.throws(() => calculatePromotionDiscount(50, 'fixed', 0));
  assert.throws(() => calculatePromotionDiscount(Number.NaN, 'fixed', 5));
});

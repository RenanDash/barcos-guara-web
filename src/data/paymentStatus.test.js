import assert from 'node:assert/strict';
import test from 'node:test';
import { getEffectivePaymentStatus } from './paymentStatus.js';

test('marks a pending payment expired at its deadline', () => {
  assert.equal(
    getEffectivePaymentStatus('pending', '2026-12-16T17:15:00.000Z', Date.parse('2026-12-16T17:15:00.000Z')),
    'expired',
  );
});

test('keeps a pending payment active before its deadline', () => {
  assert.equal(
    getEffectivePaymentStatus('pending', '2026-12-16T17:15:00.000Z', Date.parse('2026-12-16T17:14:59.999Z')),
    'pending',
  );
});

test('does not expire settled payments or pending payments with invalid deadlines', () => {
  assert.equal(
    getEffectivePaymentStatus('paid', '2026-12-16T17:00:00.000Z', Date.parse('2026-12-16T17:30:00.000Z')),
    'paid',
  );
  assert.equal(getEffectivePaymentStatus('pending', 'invalid', Date.now()), 'pending');
});

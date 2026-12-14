import test from 'node:test';
import assert from 'node:assert/strict';
import { findMatchingCardPayment } from './card-payment-search.js';

const expected = {
  bookingId: 'booking-20',
  collectorId: 'collector-1',
  preferenceId: 'preference-1',
  amount: 125,
};

function payment(overrides = {}) {
  return {
    id: 'payment-1',
    status: 'pending',
    collector_id: 'collector-1',
    external_reference: 'booking-20',
    transaction_amount: 125,
    currency_id: 'BRL',
    payment_type_id: 'credit_card',
    preference_id: 'preference-1',
    ...overrides,
  };
}

test('selects an approved matching card payment ahead of pending attempts', () => {
  const result = findMatchingCardPayment([
    payment({ id: 'pending' }),
    payment({ id: 'wrong-reference', status: 'approved', external_reference: 'other' }),
    payment({ id: 'approved', status: 'approved' }),
  ], expected);

  assert.equal(result?.id, 'approved');
});

test('rejects payments that do not match the booking, preference, amount, or card method', () => {
  const result = findMatchingCardPayment([
    payment({ preference_id: 'other-preference' }),
    payment({ transaction_amount: 126 }),
    payment({ payment_type_id: 'bank_transfer' }),
  ], expected);

  assert.equal(result, null);
});

test('allows a matching payment when Mercado Pago omits its preference ID', () => {
  const result = findMatchingCardPayment([
    payment({ status: 'approved', preference_id: null }),
  ], expected);

  assert.equal(result?.status, 'approved');
});

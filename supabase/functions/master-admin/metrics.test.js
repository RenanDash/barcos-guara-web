import test from 'node:test';
import assert from 'node:assert/strict';
import { getExpenseOccurrences, periodMetrics } from './metrics.js';

test('recurring expenses use the effective amount for each month in the selected range', () => {
  const expenses = [
    {
      client_slug: 'empresa-a',
      expense_date: '2026-01-31',
      amount: 10,
      recurring: true,
      amount_adjustments: [{ effectiveDate: '2026-03-01', amount: 12 }],
    },
    {
      client_slug: 'empresa-a',
      expense_date: '2026-02-10',
      amount: 5,
      recurring: false,
      amount_adjustments: [],
    },
    {
      client_slug: 'empresa-b',
      expense_date: '2026-01-01',
      amount: 99,
      recurring: false,
      amount_adjustments: [],
    },
  ];

  assert.deepEqual(
    getExpenseOccurrences(expenses, 'empresa-a', '2026-01-01', '2026-03-31'),
    { amount: 37, count: 4 },
  );
});

test('period metrics separate gross revenue, actual refunds, expenses, and provider fees', () => {
  const bookings = [{
    id: 'reserva-1',
    client_slug: 'empresa-a',
    trip_id: 'saida-1',
    trip_kind: 'weekly',
    travel_date: '2026-01-15',
    departure: '09:00',
    customer_email: 'passageiro@example.com',
    payment_status: 'paid',
    payment_amount: 100,
    payment_method: 'pix',
    payment_type: 'pix',
    mercadopago_fee_amount: 3,
    mercadopago_fee_estimated_amount: 6,
    payment_confirmed_at: '2026-01-10T12:00:00Z',
  }];
  const cancellations = [{
    booking_id: 'reserva-1',
    client_slug: 'empresa-a',
    status: 'refunded_partial',
    actual_refund_amount: 20,
    completed_at: '2026-01-20T12:00:00Z',
  }];
  const expenses = [{
    client_slug: 'empresa-a',
    expense_date: '2026-01-01',
    amount: 10,
    recurring: true,
    amount_adjustments: [{ effectiveDate: '2026-03-01', amount: 12 }],
  }, {
    client_slug: 'empresa-a',
    expense_date: '2026-03-10',
    amount: 5,
    recurring: false,
    amount_adjustments: [],
  }];
  const tripCancellations = [{
    client_slug: 'empresa-a',
    trip_id: 'saida-1',
    trip_kind: 'weekly',
    travel_date: '2026-01-15',
    departure: '09:00',
  }, {
    client_slug: 'empresa-a',
    trip_id: 'saida-sem-reserva',
    trip_kind: 'special',
    travel_date: '2026-02-02',
    departure: '10:00',
  }];

  const [metrics] = periodMetrics(
    ['empresa-a'],
    '2026-01-01',
    '2026-03-31',
    bookings,
    cancellations,
    expenses,
    tripCancellations,
    '2026-04-01',
  );

  assert.equal(metrics.grossRevenue, 100);
  assert.equal(metrics.refundedAmount, 20);
  assert.equal(metrics.netRevenue, 80);
  assert.equal(metrics.operatingExpenses, 37);
  assert.equal(metrics.profit, 40);
  assert.equal(metrics.trips, 2);
  assert.equal(metrics.completedTrips, null);
  assert.equal(metrics.cancelledTrips, 2);
  assert.equal(metrics.cancellations, 1);
  assert.equal(metrics.cancellationRate, 100);
});

test('does not treat an estimated fee as a real fee when the provider fee is missing', () => {
  const [metrics] = periodMetrics(
    ['empresa-a'],
    '2026-01-01',
    '2026-01-31',
    [{
      client_slug: 'empresa-a',
      payment_status: 'paid',
      payment_amount: 100,
      payment_method: 'pix',
      payment_type: 'pix',
      mercadopago_fee_amount: null,
      mercadopago_fee_estimated_amount: 5,
      payment_confirmed_at: '2026-01-10T12:00:00Z',
    }],
    [],
    [{
      client_slug: 'empresa-a',
      expense_date: '2026-01-01',
      amount: 10,
      recurring: false,
      amount_adjustments: [],
    }],
    [],
    '2026-02-01',
  );

  assert.equal(metrics.profit, null);
});

test('missing payment or actual refund amounts stay unavailable instead of becoming zero', () => {
  const [emptyMetrics] = periodMetrics(
    ['empresa-a'],
    '2026-01-01',
    '2026-01-31',
    [],
    [],
    [],
    [],
    '2026-02-01',
  );
  assert.equal(emptyMetrics.grossRevenue, null);
  assert.equal(emptyMetrics.refundedAmount, null);
  assert.equal(emptyMetrics.netRevenue, null);
  assert.equal(emptyMetrics.profit, null);

  const [incompleteRefund] = periodMetrics(
    ['empresa-a'],
    '2026-01-01',
    '2026-01-31',
    [{
      client_slug: 'empresa-a',
      payment_status: 'paid',
      payment_amount: 100,
      payment_method: 'cash',
      payment_confirmed_at: '2026-01-02T10:00:00Z',
    }],
    [{
      client_slug: 'empresa-a',
      booking_id: 'reserva-2',
      status: 'refunded_full',
      actual_refund_amount: null,
      completed_at: '2026-01-03T10:00:00Z',
    }],
    [],
    [],
    '2026-02-01',
  );
  assert.equal(incompleteRefund.grossRevenue, 100);
  assert.equal(incompleteRefund.refundedAmount, null);
  assert.equal(incompleteRefund.netRevenue, null);
});

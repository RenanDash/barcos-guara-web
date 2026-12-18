import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDashboardTrend,
  getDashboardPeriod,
  summarizeDashboardCancellations,
} from './dashboardMetrics.js';

test('builds dashboard presets against the Sao Paulo calendar date', () => {
  assert.deepEqual(getDashboardPeriod('today', '2026-03-01'), {
    startDate: '2026-03-01',
    endDate: '2026-03-01',
  });
  assert.deepEqual(getDashboardPeriod('last-7-days', '2026-03-01'), {
    startDate: '2026-02-23',
    endDate: '2026-03-01',
  });
  assert.deepEqual(getDashboardPeriod('previous-month', '2026-03-01'), {
    startDate: '2026-02-01',
    endDate: '2026-02-28',
  });
  assert.deepEqual(getDashboardPeriod('current-year', '2026-03-01'), {
    startDate: '2026-01-01',
    endDate: '2026-03-01',
  });
});

test('reports completed and pending refunds separately for the selected period', () => {
  const result = summarizeDashboardCancellations([
    {
      status: 'refunded_partial',
      createdAt: '2026-03-02T12:00:00Z',
      refundAmount: 12,
      actualRefundAmount: 10.5,
    },
    {
      status: 'refund_pending',
      createdAt: '2026-03-03T12:00:00Z',
      refundAmount: 8,
      actualRefundAmount: null,
    },
    {
      status: 'refunded_full',
      createdAt: '2026-03-04T12:00:00Z',
      refundAmount: 20,
      actualRefundAmount: null,
    },
    {
      status: 'cancelled_no_refund',
      createdAt: '2026-02-28T12:00:00Z',
      refundAmount: 0,
    },
    {
      status: 'refunded_full',
      createdAt: 'invalid-date',
      actualRefundAmount: 100,
    },
  ], '2026-03-01', '2026-03-31');

  assert.deepEqual(result, {
    completed: 2,
    refundedCents: 1050,
    refundAmountsUnavailable: 1,
    pending: 1,
    pendingRefundCents: 800,
    pendingRefundAmountsUnavailable: 0,
  });
});

test('counts every completed cancellation status returned to the dashboard', () => {
  const result = summarizeDashboardCancellations([
    {
      status: 'cancelled_no_refund',
      createdAt: '2026-03-02T12:00:00Z',
      actualRefundAmount: 0,
    },
    {
      status: 'refunded_partial',
      createdAt: '2026-03-03T12:00:00Z',
      actualRefundAmount: 10,
    },
    {
      status: 'refunded_full',
      createdAt: '2026-03-04T12:00:00Z',
      actualRefundAmount: 20,
    },
  ], '2026-03-01', '2026-03-31');

  assert.equal(result.completed, 3);
  assert.equal(result.refundedCents, 3000);
});

test('aggregates real payment, fee, expense, refund, sales and margin data', () => {
  const trend = buildDashboardTrend({
    startDate: '2026-03-02',
    endDate: '2026-03-02',
    payments: [{
      payment_confirmed_at: '2026-03-02T12:00:00Z',
      payment_amount: 10,
      payment_method: 'pix',
      payment_type: 'pix',
      mercadopago_fee_amount: 0.1,
      mercadopago_fee_estimated_amount: 0.1,
    }],
    expenses: [{ occurrenceDate: '2026-03-02', amount: 2 }],
    cancellations: [{
      status: 'refunded_partial',
      createdAt: '2026-03-02T15:00:00Z',
      actualRefundAmount: 1.5,
    }],
  });

  assert.equal(trend.length, 1);
  assert.equal(trend[0].revenueCents, 1000);
  assert.equal(trend[0].refundCents, 150);
  assert.equal(trend[0].netRevenueCents, 850);
  assert.equal(trend[0].expenseCents, 200);
  assert.equal(trend[0].feeCents, 10);
  assert.equal(trend[0].profitCents, 640);
  assert.equal(trend[0].sales, 1);
  assert.equal(trend[0].cancellations, 1);
  assert.equal(trend[0].marginPercentage, (640 / 850) * 100);
});

test('does not report profit when a Mercado Pago fee is unavailable', () => {
  const [trend] = buildDashboardTrend({
    startDate: '2026-03-02',
    endDate: '2026-03-02',
    payments: [{
      payment_confirmed_at: '2026-03-02T12:00:00Z',
      payment_amount: 10,
      payment_method: 'pix',
      payment_type: 'pix',
      mercadopago_fee_amount: null,
      mercadopago_fee_estimated_amount: 0.1,
    }],
    expenses: [],
    cancellations: [],
  });

  assert.equal(trend.feeCents, 0);
  assert.equal(trend.feeUnavailableTransactions, 1);
  assert.equal(trend.profitCents, null);
  assert.equal(trend.marginPercentage, null);
});

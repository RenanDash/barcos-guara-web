import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMonthlySalesPeriod,
  getSaoPauloDateKey,
  getSaoPauloDateStartTimestamp,
  summarizeMonthlyProfits,
  summarizeMonthlySales,
} from './monthlySales.js';

test('monthly period includes the current month and eleven previous months', () => {
  const period = getMonthlySalesPeriod(new Date('2026-12-13T12:00:00.000Z'));

  assert.equal(period.monthKeys.length, 12);
  assert.equal(period.monthKeys[0], '2026-01');
  assert.equal(period.monthKeys[11], '2026-12');
  assert.equal(period.startAt, '2026-01-01T03:00:00.000Z');
  assert.equal(period.endAt, '2027-01-01T03:00:00.000Z');
  assert.equal(getSaoPauloDateStartTimestamp('2026-12-13'), '2026-12-13T03:00:00.000Z');
});

test('calendar date keys follow Sao Paulo across UTC midnight', () => {
  assert.equal(getSaoPauloDateKey(new Date('2026-12-18T02:59:59.000Z')), '2026-12-17');
  assert.equal(getSaoPauloDateKey(new Date('2026-12-18T03:00:00.000Z')), '2026-12-18');
});

test('monthly summary uses payment confirmation date and ignores missing dates and amounts', () => {
  const summary = summarizeMonthlySales([
    {
      payment_status: 'paid',
      payment_confirmed_at: '2026-12-02T10:00:00.000Z',
      passengers: 2,
      payment_amount: 80.25,
      payment_method: 'pix',
      payment_type: 'pix',
      mercadopago_fee_amount: null,
      mercadopago_fee_estimated_amount: 0.79,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: '2026-12-03T10:00:00.000Z',
      passengers: 1,
      payment_amount: null,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: '2026-12-05T10:00:00.000Z',
      passengers: 1,
      payment_amount: 20,
      payment_method: 'credit_card',
      payment_type: 'credit_card',
      mercadopago_fee_amount: '1.25',
    },
    {
      payment_status: 'pending',
      payment_confirmed_at: '2026-12-04T10:00:00.000Z',
      passengers: 3,
      payment_amount: 100,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: '2027-01-01T02:00:00.000Z',
      passengers: 1,
      payment_amount: 10,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: '2025-12-04T10:00:00.000Z',
      passengers: 4,
      payment_amount: 200,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: null,
      passengers: 2,
      payment_amount: 50,
    },
  ], ['2026-11', '2026-12']);

  assert.deepEqual(summary, [
    {
      month: '2026-11',
      passengers: 0,
      revenueCents: 0,
      passengersWithoutAmount: 0,
      feeReportedCents: 0,
      feeUnavailableTransactions: 0,
      mercadoPagoFeeCents: 0,
      revenue: 0,
    },
    {
      month: '2026-12',
      passengers: 5,
      revenueCents: 11025,
      passengersWithoutAmount: 1,
      feeReportedCents: 125,
      feeUnavailableTransactions: 1,
      mercadoPagoFeeCents: 125,
      revenue: 110.25,
    },
  ]);
});

test('monthly profits subtract monthly expenses and Mercado Pago fees', () => {
  assert.deepEqual(summarizeMonthlyProfits([
    { month: '2026-11', revenueCents: 10000, mercadoPagoFeeCents: 100 },
    { month: '2026-12', revenueCents: 5000, mercadoPagoFeeCents: 300 },
  ], new Map([
    ['2026-11', 4000],
    ['2026-12', 7000],
  ])), [
    {
      month: '2026-11',
      revenueCents: 10000,
      mercadoPagoFeeCents: 100,
      expenseCents: 4000,
      totalExpenseCents: 4100,
      profitCents: 5900,
    },
    {
      month: '2026-12',
      revenueCents: 5000,
      mercadoPagoFeeCents: 300,
      expenseCents: 7000,
      totalExpenseCents: 7300,
      profitCents: -2300,
    },
  ]);
});

test('monthly profit subtracts expenses and reported fees when a real fee is missing', () => {
  assert.deepEqual(summarizeMonthlyProfits([
    {
      month: '2026-12',
      revenueCents: 5000,
      mercadoPagoFeeCents: 0,
      feeUnavailableTransactions: 1,
    },
  ], new Map([['2026-12', 1000]])), [{
    month: '2026-12',
    revenueCents: 5000,
    mercadoPagoFeeCents: 0,
    feeUnavailableTransactions: 1,
    expenseCents: 1000,
    totalExpenseCents: 1000,
    profitCents: 4000,
  }]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMonthlySalesPeriod,
  getSaoPauloDateStartTimestamp,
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

test('monthly summary uses payment confirmation date and ignores missing dates and amounts', () => {
  const summary = summarizeMonthlySales([
    {
      payment_status: 'paid',
      payment_confirmed_at: '2026-12-02T10:00:00.000Z',
      passengers: 2,
      payment_amount: 80.25,
    },
    {
      payment_status: 'paid',
      payment_confirmed_at: '2026-12-03T10:00:00.000Z',
      passengers: 1,
      payment_amount: null,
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
      revenue: 0,
    },
    {
      month: '2026-12',
      passengers: 4,
      revenueCents: 9025,
      passengersWithoutAmount: 1,
      revenue: 90.25,
    },
  ]);
});

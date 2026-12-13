import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getExpenseAmountForDate,
  getExpenseOccurrences,
  getNextMonthStartDate,
} from './expenseStorage.js';

test('recurring expense adjustments preserve the current amount and apply on their effective month', () => {
  const expense = {
    date: '2026-12-01',
    amount: 100,
    recurring: true,
    amountAdjustments: [
      { effectiveDate: '2027-01-01', amount: 120 },
      { effectiveDate: '2027-03-01', amount: 150 },
    ],
  };

  const occurrences = getExpenseOccurrences([expense], '2026-12-01', '2027-03-31');

  assert.deepEqual(
    occurrences.map(({ occurrenceDate, amount }) => [occurrenceDate.slice(0, 7), amount]),
    [
      ['2026-12', 100],
      ['2027-01', 120],
      ['2027-02', 120],
      ['2027-03', 150],
    ],
  );
  assert.equal(getExpenseAmountForDate(expense, '2026-12-31'), 100);
  assert.equal(getExpenseAmountForDate(expense, '2027-01-01'), 120);
});

test('next month start handles year rollover', () => {
  assert.equal(getNextMonthStartDate('2026-12-13'), '2027-01-01');
  assert.equal(getNextMonthStartDate('2027-01-31'), '2027-02-01');
});

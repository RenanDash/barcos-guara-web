import { summarizeMercadoPagoFees } from './dashboardSummary.js';

const completedCancellationStatuses = new Set([
  'cancelled_no_refund',
  'refunded_partial',
  'refunded_full',
]);

const pendingRefundStatuses = new Set([
  'refund_pending',
  'manual_refund_pending',
  'review_required',
  'refund_failed',
]);

const saoPauloDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

function dateKeyFromTimestamp(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    saoPauloDateFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function cancellationDateKey(cancellation) {
  return dateKeyFromTimestamp(
    cancellation.createdAt
      ?? cancellation.created_at
      ?? cancellation.cancelledAt
      ?? cancellation.cancelled_at,
  );
}

function getCancellationRefundCents(cancellation) {
  if (!completedCancellationStatuses.has(cancellation.status)) return 0;
  if (cancellation.status === 'cancelled_no_refund') return 0;
  const amount = toCents(
    cancellation.actualRefundAmount ?? cancellation.actual_refund_amount,
  );
  return amount === null ? null : Math.max(amount, 0);
}

function eachDate(startDate, endDate) {
  const dates = [];
  const current = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (current <= end) {
    dates.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return dates;
}

function mondayOf(dateKey) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  const weekday = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - ((weekday + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function monthOf(dateKey) {
  return dateKey.slice(0, 7);
}

function formatBucketLabel(bucket, grain) {
  if (grain === 'month') {
    return new Intl.DateTimeFormat('pt-BR', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(`${bucket}-15T12:00:00Z`));
  }
  const date = new Date(`${bucket}T12:00:00Z`);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function bucketForDate(dateKey, grain) {
  if (grain === 'month') return monthOf(dateKey);
  if (grain === 'week') return mondayOf(dateKey);
  return dateKey;
}

function getGrain(dayCount) {
  if (dayCount <= 45) return 'day';
  if (dayCount <= 150) return 'week';
  return 'month';
}

export function getDashboardPeriod(preset, today) {
  const [year, month] = today.split('-').map(Number);
  if (preset === 'today') return { startDate: today, endDate: today };
  if (preset === 'last-7-days') {
    const start = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 6);
    return { startDate: start.toISOString().slice(0, 10), endDate: today };
  }
  if (preset === 'last-30-days') {
    const start = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - 29);
    return { startDate: start.toISOString().slice(0, 10), endDate: today };
  }
  if (preset === 'previous-month') {
    const first = new Date(Date.UTC(year, month - 2, 1));
    const last = new Date(Date.UTC(year, month - 1, 0));
    return {
      startDate: first.toISOString().slice(0, 10),
      endDate: last.toISOString().slice(0, 10),
    };
  }
  if (preset === 'current-year') return { startDate: `${year}-01-01`, endDate: today };
  const first = new Date(Date.UTC(year, month - 1, 1));
  return { startDate: first.toISOString().slice(0, 10), endDate: today };
}

export function summarizeDashboardCancellations(cancellations, startDate, endDate) {
  const matching = cancellations.filter((cancellation) => {
    const dateKey = cancellationDateKey(cancellation);
    return dateKey && dateKey >= startDate && dateKey <= endDate;
  });
  return matching.reduce((summary, cancellation) => {
    if (completedCancellationStatuses.has(cancellation.status)) {
      summary.completed += 1;
      const refundCents = getCancellationRefundCents(cancellation);
      if (refundCents === null) summary.refundAmountsUnavailable += 1;
      else summary.refundedCents += refundCents;
    }
    if (pendingRefundStatuses.has(cancellation.status)) {
      summary.pending += 1;
      const expectedCents = toCents(cancellation.refundAmount ?? cancellation.refund_amount);
      if (expectedCents === null) summary.pendingRefundAmountsUnavailable += 1;
      else summary.pendingRefundCents += Math.max(expectedCents, 0);
    }
    return summary;
  }, {
    completed: 0,
    refundedCents: 0,
    refundAmountsUnavailable: 0,
    pending: 0,
    pendingRefundCents: 0,
    pendingRefundAmountsUnavailable: 0,
  });
}

export function buildDashboardTrend({
  payments,
  expenses,
  cancellations,
  startDate,
  endDate,
}) {
  if (!startDate || !endDate || startDate > endDate) return [];
  const dates = eachDate(startDate, endDate);
  const grain = getGrain(dates.length);
  const buckets = new Map();
  dates.forEach((date) => {
    const key = bucketForDate(date, grain);
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        label: formatBucketLabel(key, grain),
        revenueCents: 0,
        refundCents: 0,
        expenseCents: 0,
        feeCents: 0,
        feeUnavailableTransactions: 0,
        profitCents: 0,
        sales: 0,
        cancellations: 0,
        pendingCancellations: 0,
      });
    }
  });

  payments.forEach((payment) => {
    const dateKey = dateKeyFromTimestamp(payment.payment_confirmed_at);
    if (!dateKey || dateKey < startDate || dateKey > endDate) return;
    const bucket = buckets.get(bucketForDate(dateKey, grain));
    if (!bucket) return;
    const revenueCents = toCents(payment.payment_amount);
    if (revenueCents !== null) bucket.revenueCents += revenueCents;
    const feeSummary = summarizeMercadoPagoFees([payment]);
    bucket.feeCents += feeSummary.reportedCents;
    bucket.feeUnavailableTransactions += feeSummary.unavailableTransactions;
    bucket.sales += 1;
  });

  expenses.forEach((expense) => {
    const dateKey = expense.occurrenceDate ?? expense.date;
    if (!dateKey || dateKey < startDate || dateKey > endDate) return;
    const bucket = buckets.get(bucketForDate(dateKey, grain));
    const expenseCents = toCents(expense.amount);
    if (bucket && expenseCents !== null) bucket.expenseCents += expenseCents;
  });

  cancellations.forEach((cancellation) => {
    const dateKey = cancellationDateKey(cancellation);
    if (!dateKey || dateKey < startDate || dateKey > endDate) return;
    const bucket = buckets.get(bucketForDate(dateKey, grain));
    if (!bucket) return;
    if (completedCancellationStatuses.has(cancellation.status)) {
      bucket.cancellations += 1;
      const refundCents = getCancellationRefundCents(cancellation);
      if (refundCents !== null) bucket.refundCents += refundCents;
    } else if (pendingRefundStatuses.has(cancellation.status)) {
      bucket.pendingCancellations += 1;
    }
  });

  return [...buckets.values()].map((bucket) => {
    const netRevenueCents = bucket.revenueCents - bucket.refundCents;
    const totalExpenses = bucket.expenseCents + bucket.feeCents;
    const profitCents = bucket.feeUnavailableTransactions > 0
      ? null
      : netRevenueCents - totalExpenses;
    return {
      ...bucket,
      netRevenueCents,
      totalExpenses,
      profitCents,
      marginPercentage: netRevenueCents > 0 && profitCents !== null
        ? (profitCents / netRevenueCents) * 100
        : null,
    };
  });
}

import { summarizeMercadoPagoFees } from './dashboardSummary.js';

const saoPauloDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function monthKeyFromIndex(index) {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getSaoPauloDateParts(date) {
  return Object.fromEntries(
    saoPauloDateFormatter.formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
}

export function getSaoPauloDateKey(date = new Date()) {
  const { year, month, day } = getSaoPauloDateParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthKeyFromTimestamp(timestamp) {
  const { year, month } = getSaoPauloDateParts(new Date(timestamp));
  return `${year}-${String(month).padStart(2, '0')}`;
}

function dateStartTimestamp(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const localDateStartAsUtc = Date.UTC(year, month - 1, day);
  let timestamp = localDateStartAsUtc;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = getSaoPauloDateParts(new Date(timestamp));
    const localDateAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const offset = localDateAsUtc - timestamp;
    const adjustedTimestamp = localDateStartAsUtc - offset;
    if (adjustedTimestamp === timestamp) break;
    timestamp = adjustedTimestamp;
  }

  return new Date(timestamp).toISOString();
}

function monthStartTimestamp(monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  return dateStartTimestamp(`${year}-${String(month).padStart(2, '0')}-01`);
}

export function getSaoPauloDateStartTimestamp(dateKey) {
  return dateStartTimestamp(dateKey);
}

export function getMonthlySalesPeriod(now = new Date(), monthCount = 12) {
  const { year, month } = getSaoPauloDateParts(now);
  const currentMonthIndex = year * 12 + month - 1;
  const firstMonthIndex = currentMonthIndex - monthCount + 1;
  const monthKeys = Array.from(
    { length: monthCount },
    (_, index) => monthKeyFromIndex(firstMonthIndex + index),
  );
  const nextMonthKey = monthKeyFromIndex(currentMonthIndex + 1);

  return {
    monthKeys,
    startAt: monthStartTimestamp(monthKeys[0]),
    endAt: monthStartTimestamp(nextMonthKey),
  };
}

export function summarizeMonthlySales(bookings, monthKeys) {
  const summaries = new Map(monthKeys.map((month) => [month, {
    month,
    passengers: 0,
    revenueCents: 0,
    passengersWithoutAmount: 0,
    bookings: [],
  }]));

  bookings.forEach((booking) => {
    if (booking.payment_status !== 'paid' || !booking.payment_confirmed_at) return;

    const summary = summaries.get(monthKeyFromTimestamp(booking.payment_confirmed_at));
    if (!summary) return;

    summary.bookings.push(booking);
    const passengers = Number(booking.passengers);
    summary.passengers += passengers;
    if (booking.payment_amount === null) {
      summary.passengersWithoutAmount += passengers;
      return;
    }

    summary.revenueCents += Math.round(Number(booking.payment_amount) * 100);
  });

  return [...summaries.values()].map(({ bookings: monthBookings, ...summary }) => {
    const feeSummary = summarizeMercadoPagoFees(monthBookings);
    const mercadoPagoFeeCents = feeSummary.reportedCents;
    return {
      ...summary,
      feeReportedCents: feeSummary.reportedCents,
      feeUnavailableTransactions: feeSummary.unavailableTransactions,
      mercadoPagoFeeCents,
      revenue: summary.revenueCents / 100,
    };
  });
}

export function summarizeMonthlyProfits(monthlySales, expensesByMonth) {
  return monthlySales.map((item) => {
    const expenseCents = expensesByMonth.get(item.month) ?? 0;
    const feeCents = item.mercadoPagoFeeCents ?? 0;
    const totalExpenseCents = expenseCents + feeCents;
    return {
      ...item,
      expenseCents,
      totalExpenseCents,
      profitCents: item.revenueCents - totalExpenseCents,
    };
  });
}

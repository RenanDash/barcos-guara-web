const completedCancellationStatuses = new Set([
  'cancelled_no_refund',
  'refunded_partial',
  'refunded_full',
]);
const refundedStatuses = new Set(['refunded_partial', 'refunded_full']);

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function tripKey(booking) {
  return `${booking.client_slug}|${booking.trip_kind}|${booking.trip_id}|${booking.travel_date}|${booking.departure}`;
}

function getExpenseAmountForDate(expense, date) {
  const adjustments = Array.isArray(expense.amount_adjustments)
    ? expense.amount_adjustments
    : [];
  return adjustments
    .filter((item) => typeof item?.effectiveDate === 'string' && item.effectiveDate <= date)
    .sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate))
    .reduce((amount, item) => toNumber(item.amount) ?? amount, toNumber(expense.amount) ?? 0);
}

export function getExpenseOccurrences(expenses, slug, startDate, endDate) {
  let amount = 0;
  let count = 0;
  for (const expense of expenses.filter((item) => item.client_slug === slug)) {
    const expenseDate = String(expense.expense_date ?? '');
    if (!expenseDate) continue;
    if (!expense.recurring) {
      if (expenseDate >= startDate && expenseDate <= endDate) {
        amount += toNumber(expense.amount) ?? 0;
        count += 1;
      }
      continue;
    }

    const rangeStartYear = Number(startDate.slice(0, 4));
    const rangeStartMonth = Number(startDate.slice(5, 7));
    const rangeEndYear = Number(endDate.slice(0, 4));
    const rangeEndMonth = Number(endDate.slice(5, 7));
    const expenseYear = Number(expenseDate.slice(0, 4));
    const expenseMonth = Number(expenseDate.slice(5, 7));
    const firstMonth = Math.max(expenseYear * 12 + expenseMonth - 1, rangeStartYear * 12 + rangeStartMonth - 1);
    const lastMonth = rangeEndYear * 12 + rangeEndMonth - 1;
    const day = Number(expenseDate.slice(8, 10));
    for (let monthIndex = firstMonth; monthIndex <= lastMonth; monthIndex += 1) {
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12 + 1;
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
      if (date >= startDate && date <= endDate) {
        amount += getExpenseAmountForDate(expense, date);
        count += 1;
      }
    }
  }
  return { amount, count };
}

export function companyMetrics(
  slug,
  bookings,
  cancellations,
  tripCancellations,
) {
  const companyBookings = bookings.filter((booking) => booking.client_slug === slug);
  const paidBookings = companyBookings.filter((booking) => booking.payment_status === 'paid');
  const companyCancellations = cancellations.filter((item) => item.client_slug === slug);
  const refunds = companyCancellations.filter((item) => refundedStatuses.has(String(item.status)));
  const refundAmountsKnown = refunds.every((item) => toNumber(item.actual_refund_amount) !== null);
  const completedRefunds = refunds
    .reduce((sum, item) => sum + (toNumber(item.actual_refund_amount) ?? 0), 0);
  const cancelledTripKeys = new Set(tripCancellations
    .filter((item) => item.client_slug === slug)
    .map(tripKey));
  const departures = new Set(companyBookings.map(tripKey));
  const customerEmails = new Set(companyBookings
    .map((booking) => String(booking.customer_email ?? '').toLowerCase())
    .filter(Boolean));
  const grossRevenue = paidBookings.reduce((sum, booking) =>
    sum + (toNumber(booking.payment_amount) ?? 0), 0);
  const revenueKnown = paidBookings.every((booking) => toNumber(booking.payment_amount) !== null);
  const hasRefunds = refunds.length > 0;
  const netKnown = revenueKnown && refundAmountsKnown;

  return {
    totalTripsWithBookings: departures.size,
    completedTrips: null,
    cancelledTrips: cancelledTripKeys.size,
    bookingCancellations: new Set(companyCancellations
      .filter((item) => completedCancellationStatuses.has(String(item.status)))
      .map((item) => item.booking_id)).size,
    customers: customerEmails.size,
    grossRevenue: paidBookings.length && revenueKnown ? grossRevenue : null,
    refundedAmount: hasRefunds && refundAmountsKnown ? completedRefunds : null,
    netRevenue: (paidBookings.length || hasRefunds) && netKnown
      ? grossRevenue - completedRefunds
      : null,
    paidBookings: paidBookings.length,
    bookingCount: companyBookings.length,
  };
}

export function periodMetrics(
  slugs,
  startDate,
  endDate,
  bookings,
  cancellations,
  expenses,
  tripCancellations,
) {
  return slugs.map((slug) => {
    const selectedPayments = bookings.filter((booking) =>
      booking.client_slug === slug
      && booking.payment_status === 'paid'
      && String(booking.payment_confirmed_at ?? '').slice(0, 10) >= startDate
      && String(booking.payment_confirmed_at ?? '').slice(0, 10) <= endDate
    );
    const selectedTrips = bookings.filter((booking) =>
      booking.client_slug === slug
      && String(booking.travel_date ?? '') >= startDate
      && String(booking.travel_date ?? '') <= endDate
    );
    const refunds = cancellations.filter((item) =>
      item.client_slug === slug
      && refundedStatuses.has(String(item.status))
      && String(item.completed_at ?? item.created_at ?? '').slice(0, 10) >= startDate
      && String(item.completed_at ?? item.created_at ?? '').slice(0, 10) <= endDate
    );
    const operatingExpenses = getExpenseOccurrences(expenses, slug, startDate, endDate);
    const grossRevenue = selectedPayments.reduce((sum, booking) =>
      sum + (toNumber(booking.payment_amount) ?? 0), 0);
    const refundedAmount = refunds.reduce((sum, item) =>
      sum + (toNumber(item.actual_refund_amount) ?? 0), 0);
    const refundAmountsKnown = refunds.every((item) => toNumber(item.actual_refund_amount) !== null);
    const revenueKnown = selectedPayments.every((booking) => toNumber(booking.payment_amount) !== null);
    const feeRows = selectedPayments.filter((booking) =>
      ['pix', 'credit_card', 'debit_card'].includes(String(booking.payment_method ?? booking.payment_type))
    );
    const feesKnown = selectedPayments.every((booking) => {
      const method = String(booking.payment_method ?? booking.payment_type ?? '');
      if (['cash', 'other'].includes(method)) return true;
      return ['pix', 'credit_card', 'debit_card'].includes(method)
        && (
          toNumber(booking.mercadopago_fee_amount) !== null
          || toNumber(booking.mercadopago_fee_estimated_amount) !== null
        );
    });
    const feeTotal = feeRows.reduce((sum, booking) =>
      sum + (
        toNumber(booking.mercadopago_fee_amount)
        ?? toNumber(booking.mercadopago_fee_estimated_amount)
        ?? 0
      ), 0);
    const tripKeys = new Set(selectedTrips.map(tripKey));
    const cancelledTripRows = tripCancellations.filter((item) =>
      item.client_slug === slug
      && String(item.travel_date ?? '') >= startDate
      && String(item.travel_date ?? '') <= endDate
    );
    const cancelledTripKeys = new Set(cancelledTripRows.map(tripKey));
    const allTripKeys = new Set([...tripKeys, ...cancelledTripKeys]);
    const customers = new Set(selectedTrips
      .map((booking) => String(booking.customer_email ?? '').toLowerCase())
      .filter(Boolean));
    const cancelledBookingCount = new Set(cancellations.filter((item) =>
      item.client_slug === slug
      && String(item.completed_at ?? item.created_at ?? '').slice(0, 10) >= startDate
      && String(item.completed_at ?? item.created_at ?? '').slice(0, 10) <= endDate
      && completedCancellationStatuses.has(String(item.status))
    ).map((item) => item.booking_id)).size;

    return {
      slug,
      grossRevenue: selectedPayments.length && revenueKnown ? grossRevenue : null,
      refundedAmount: refunds.length && refundAmountsKnown ? refundedAmount : null,
      netRevenue: (selectedPayments.length || refunds.length) && revenueKnown && refundAmountsKnown
        ? grossRevenue - refundedAmount
        : null,
      operatingExpenses: operatingExpenses.count ? operatingExpenses.amount : null,
      profit: operatingExpenses.count && feesKnown && selectedPayments.length && revenueKnown && refundAmountsKnown
        ? grossRevenue - refundedAmount - operatingExpenses.amount - feeTotal
        : null,
      trips: allTripKeys.size,
      completedTrips: null,
      cancelledTrips: cancelledTripKeys.size,
      cancellations: cancelledBookingCount,
      customers: customers.size,
      averageTicket: selectedPayments.length && revenueKnown ? grossRevenue / selectedPayments.length : null,
      cancellationRate: selectedTrips.length
        ? cancelledBookingCount / selectedTrips.length * 100
        : null,
      paymentCount: selectedPayments.length,
      refundCount: refunds.length,
    };
  });
}

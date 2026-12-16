import { isTripDeparturePassed } from './scheduleTime.js';

function amountInCents(amount) {
  if (amount === null || amount === undefined) return null;
  const value = Number(amount);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

export function summarizeMercadoPagoFees(bookings) {
  return bookings.reduce((summary, booking) => {
    const reportedAmount = booking.mercadopago_fee_amount;
    if (reportedAmount !== null && reportedAmount !== undefined) {
      const reportedCents = amountInCents(reportedAmount);
      if (reportedCents !== null) {
        summary.reportedCents += Math.max(reportedCents, 0);
        return summary;
      }
    }

    const estimatedCents = amountInCents(booking.mercadopago_fee_estimated_amount);
    if (estimatedCents !== null) {
      summary.estimatedCents += Math.max(estimatedCents, 0);
      return summary;
    }

    const unavailablePaymentType = reportedAmount !== null && reportedAmount !== undefined
      ? booking.payment_type
      : booking.payment_method;
    if (['pix', 'credit_card'].includes(unavailablePaymentType)) {
      summary.unavailableTransactions += 1;
    }
    return summary;
  }, {
    estimatedCents: 0,
    reportedCents: 0,
    unavailableTransactions: 0,
  });
}

export function getAvailableMercadoPagoFeeSummary(state) {
  if (state.loading || state.error || !state.summary) return null;
  return state.summary;
}

export function sumMercadoPagoFeeCents(bookings) {
  const summary = summarizeMercadoPagoFees(bookings);
  return summary.reportedCents + summary.estimatedCents;
}

export function summarizePaidPayments(bookings) {
  return bookings.reduce((summary, booking) => {
    const passengers = Number(booking.passengers) || 0;
    summary.passengers += passengers;
    summary.bookings += 1;

    const cents = amountInCents(booking.payment_amount);
    if (cents === null) {
      summary.passengersWithoutAmount += passengers;
    } else {
      summary.amountCents += cents;
      summary.passengersWithAmount += passengers;
    }

    return summary;
  }, {
    amountCents: 0,
    bookings: 0,
    passengers: 0,
    passengersWithAmount: 0,
    passengersWithoutAmount: 0,
  });
}

export function summarizePaymentsByType(bookings) {
  const groups = new Map();
  bookings.forEach((booking) => {
    const paymentType = booking.payment_type ?? 'not_reported';
    const current = groups.get(paymentType) ?? {
      paymentType,
      amountCents: 0,
      passengers: 0,
      passengersWithoutAmount: 0,
    };
    const passengers = Number(booking.passengers) || 0;
    current.passengers += passengers;

    const cents = amountInCents(booking.payment_amount);
    if (cents === null) {
      current.passengersWithoutAmount += passengers;
    } else {
      current.amountCents += cents;
    }
    groups.set(paymentType, current);
  });

  return [...groups.values()].sort((first, second) => (
    second.amountCents - first.amountCents
    || first.paymentType.localeCompare(second.paymentType)
  ));
}

export function summarizePaidTripsToRealize(bookings, now = new Date()) {
  const tripKeys = new Set();
  const summary = {
    amountCents: 0,
    bookings: 0,
    passengers: 0,
    passengersWithoutAmount: 0,
  };

  bookings.forEach((booking) => {
    if (
      booking.payment_status !== 'paid'
      || !booking.travel_date
      || !booking.departure
      || isTripDeparturePassed(booking.travel_date, booking.departure, now)
    ) {
      return;
    }

    const passengers = Number(booking.passengers) || 0;
    const key = [
      booking.trip_kind,
      booking.trip_id,
      booking.travel_date,
      booking.departure,
      booking.route,
    ].join('|');
    const cents = amountInCents(booking.payment_amount);

    tripKeys.add(key);
    summary.bookings += 1;
    summary.passengers += passengers;
    if (cents === null) {
      summary.passengersWithoutAmount += passengers;
    } else {
      summary.amountCents += cents;
    }
  });

  return { ...summary, trips: tripKeys.size };
}

export function summarizePaidOperations(bookings) {
  const tripTypes = new Map();
  const routes = new Map();

  bookings.filter((booking) => booking.payment_status === 'paid').forEach((booking) => {
    const passengers = Number(booking.passengers) || 0;
    const cents = amountInCents(booking.payment_amount) ?? 0;
    const tripType = tripTypes.get(booking.trip_kind) ?? {
      kind: booking.trip_kind,
      amountCents: 0,
      passengers: 0,
      passengersWithoutAmount: 0,
    };
    tripType.amountCents += cents;
    tripType.passengers += passengers;
    if (booking.payment_amount === null || booking.payment_amount === undefined) {
      tripType.passengersWithoutAmount += passengers;
    }
    tripTypes.set(booking.trip_kind, tripType);

    const route = routes.get(booking.route) ?? {
      route: booking.route,
      amountCents: 0,
      passengers: 0,
      passengersWithoutAmount: 0,
    };
    route.amountCents += cents;
    route.passengers += passengers;
    if (booking.payment_amount === null || booking.payment_amount === undefined) {
      route.passengersWithoutAmount += passengers;
    }
    routes.set(booking.route, route);
  });

  return {
    tripTypes: [...tripTypes.values()].sort((first, second) => second.amountCents - first.amountCents),
    routes: [...routes.values()]
      .sort((first, second) => second.amountCents - first.amountCents)
      .slice(0, 5),
  };
}

function isActiveBooking(booking, now) {
  if (booking.payment_status === 'paid' || booking.payment_status === 'not_required') return true;
  return booking.payment_status === 'pending'
    && booking.payment_expires_at
    && new Date(booking.payment_expires_at).getTime() > now;
}

export function summarizeUpcomingRevenue(bookings, now = Date.now()) {
  const summary = {
    paidCents: 0,
    pendingCents: 0,
    paidBookings: 0,
    pendingBookings: 0,
    paidAmountsUnavailable: 0,
    pendingAmountsUnavailable: 0,
  };
  const nowDate = new Date(now);

  bookings.forEach((booking) => {
    if (
      !isActiveBooking(booking, now)
      || !/^\d{4}-\d{2}-\d{2}$/.test(booking.travel_date ?? '')
      || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(booking.departure ?? '')
      || isTripDeparturePassed(booking.travel_date, booking.departure, nowDate)
    ) {
      return;
    }

    if (booking.payment_status === 'paid') {
      summary.paidBookings += 1;
    } else if (booking.payment_status === 'pending') {
      summary.pendingBookings += 1;
    } else {
      return;
    }

    const cents = amountInCents(booking.payment_amount);
    if (cents === null) {
      if (booking.payment_status === 'paid') summary.paidAmountsUnavailable += 1;
      else summary.pendingAmountsUnavailable += 1;
      return;
    }
    if (booking.payment_status === 'paid') summary.paidCents += cents;
    else summary.pendingCents += cents;
  });

  return summary;
}

export function summarizeUpcomingTrips(bookings, now = Date.now()) {
  const trips = new Map();
  bookings.filter((booking) => isActiveBooking(booking, now)).forEach((booking) => {
    const key = [
      booking.trip_kind,
      booking.trip_id,
      booking.travel_date,
      booking.departure,
    ].join('|');
    const trip = trips.get(key) ?? {
      key,
      date: booking.travel_date,
      departure: booking.departure,
      route: booking.route,
      kind: booking.trip_kind,
      capacity: null,
      passengers: 0,
      paidPassengers: 0,
      pendingPassengers: 0,
    };
    const passengers = Number(booking.passengers) || 0;
    trip.passengers += passengers;
    if (booking.payment_status === 'paid') trip.paidPassengers += passengers;
    if (booking.payment_status === 'pending') trip.pendingPassengers += passengers;
    if (booking.capacity_snapshot !== null && booking.capacity_snapshot !== undefined) {
      trip.capacity = Math.max(trip.capacity ?? 0, Number(booking.capacity_snapshot));
    }
    trips.set(key, trip);
  });

  return [...trips.values()]
    .sort((first, second) => (
      first.date.localeCompare(second.date)
      || first.departure.localeCompare(second.departure)
    ))
    .slice(0, 5);
}

export function summarizeBookingStatuses(bookings, now = Date.now()) {
  const statusLabels = {
    paid: 'Pagas',
    pending: 'Aguardando pagamento',
    not_required: 'Pagamento não requerido',
    refund_pending: 'Estorno em andamento',
    refunded: 'Estornadas',
    failed: 'Pagamento recusado',
    expired: 'Expiradas',
  };
  const groups = new Map();

  bookings.forEach((booking) => {
    let status = booking.payment_status;
    if (
      status === 'pending'
      && booking.payment_expires_at
      && new Date(booking.payment_expires_at).getTime() <= now
    ) {
      status = 'expired';
    }
    const current = groups.get(status) ?? {
      status,
      label: statusLabels[status] ?? 'Outro status',
      passengers: 0,
    };
    current.passengers += Number(booking.passengers) || 0;
    groups.set(status, current);
  });

  return [...groups.values()].sort((first, second) => (
    second.passengers - first.passengers
  ));
}

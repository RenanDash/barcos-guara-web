import { getSupabase, formatSupabaseError } from './supabase';
import { getMonthlySalesPeriod, summarizeMonthlySales } from './monthlySales';

export async function getBookings(clientSlug) {
  const { data, error } = await getSupabase()
    .from('bookings')
    .select('id, trip_id, trip_kind, travel_date, route, departure, price, customer_name, passengers, payment_status, payment_amount, payment_method, payment_type, payment_expires_at, capacity_snapshot, created_at, booking_seats(passenger_number, seat_number, released_at)')
    .eq('client_slug', clientSlug)
    .order('travel_date')
    .order('departure')
    .order('created_at');
  if (error) throw new Error(formatSupabaseError(error));
  return data.map((booking) => ({
    id: booking.id,
    tripId: booking.trip_id,
    tripId: booking.trip_id,
    kind: booking.trip_kind,
    date: booking.travel_date,
    route: booking.route,
    departure: booking.departure,
    price: booking.price,
    nome: booking.customer_name,
    passageiros: booking.passengers,
    paymentStatus: booking.payment_status,
    paymentAmount: booking.payment_amount,
    paymentMethod: booking.payment_method,
    paymentType: booking.payment_type,
    paymentExpiresAt: booking.payment_expires_at,
    capacitySnapshot: booking.capacity_snapshot,
    seats: (booking.booking_seats ?? []).map((seat) => ({
      passengerNumber: seat.passenger_number,
      seatNumber: seat.seat_number,
      releasedAt: seat.released_at,
    })),
    createdAt: booking.created_at,
  }));
}

export async function getPaymentDateRange(clientSlug) {
  const supabase = getSupabase();
  const [firstResult, lastResult] = await Promise.all([
    supabase
      .from('bookings')
      .select('travel_date')
      .eq('client_slug', clientSlug)
      .eq('payment_status', 'paid')
      .order('travel_date')
      .limit(1),
    supabase
      .from('bookings')
      .select('travel_date')
      .eq('client_slug', clientSlug)
      .eq('payment_status', 'paid')
      .order('travel_date', { ascending: false })
      .limit(1),
  ]);
  if (firstResult.error) throw new Error(formatSupabaseError(firstResult.error));
  if (lastResult.error) throw new Error(formatSupabaseError(lastResult.error));

  return {
    startDate: firstResult.data[0]?.travel_date ?? '',
    endDate: lastResult.data[0]?.travel_date ?? '',
  };
}

export async function getPaymentSummary(clientSlug, startDate, endDate) {
  const { data, error } = await getSupabase()
    .from('bookings')
    .select('payment_type, payment_amount, passengers')
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .gte('travel_date', startDate)
    .lte('travel_date', endDate);
  if (error) throw new Error(formatSupabaseError(error));

  const summary = new Map();
  for (const booking of data) {
    const paymentType = booking.payment_type ?? 'not_reported';
    const current = summary.get(paymentType) ?? {
      paymentType,
      amount: 0,
      passengers: 0,
      passengersWithoutAmount: 0,
    };
    current.passengers += Number(booking.passengers);
    if (booking.payment_amount === null) {
      current.passengersWithoutAmount += Number(booking.passengers);
    } else {
      current.amount += Number(booking.payment_amount);
    }
    summary.set(paymentType, current);
  }

  return [...summary.values()].sort((first, second) => (
    first.paymentType.localeCompare(second.paymentType)
  ));
}

export async function getMonthlySalesSummary(clientSlug) {
  const { monthKeys, startAt, endAt } = getMonthlySalesPeriod();
  const { data, error } = await getSupabase()
    .from('bookings')
    .select('created_at, passengers, payment_amount, payment_status')
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .gte('created_at', startAt)
    .lt('created_at', endAt);
  if (error) throw new Error(formatSupabaseError(error));

  return summarizeMonthlySales(data, monthKeys);
}

export async function addBooking(clientSlug, booking) {
  const { data, error } = await getSupabase().rpc('create_booking', {
    p_client_slug: clientSlug,
    p_booking: booking,
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data;
}

export async function recordManagerPaidSeat(clientSlug, trip, seatNumber, customerName, paymentType) {
  const { data, error } = await getSupabase().rpc('record_manager_paid_seat', {
    p_client_slug: clientSlug,
    p_trip_id: trip.tripId,
    p_trip_kind: trip.kind,
    p_travel_date: trip.date,
    p_seat_number: seatNumber,
    p_customer_name: customerName,
    p_payment_type: paymentType,
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data;
}

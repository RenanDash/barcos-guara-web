import { fetchAllSupabaseRows, getSupabase, formatSupabaseError } from './supabase';
import { getMonthlySalesPeriod, summarizeMonthlySales } from './monthlySales';
import { getEffectivePaymentStatus } from './paymentStatus';

export async function getBookings(clientSlug) {
  const data = await fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select('id, trip_id, trip_kind, travel_date, route, departure, price, customer_name, customer_phone, passengers, notes, payment_status, payment_amount, payment_method, payment_type, payment_expires_at, promotion_code_snapshot, promotion_subtotal, promotion_discount, capacity_snapshot, created_at, booking_seats(passenger_number, seat_number, released_at)')
    .eq('client_slug', clientSlug)
    .order('travel_date')
    .order('departure')
    .order('created_at')
    .order('id'));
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
    telefone: booking.customer_phone ?? '',
    passageiros: booking.passengers,
    notes: booking.notes ?? '',
    paymentStatus: getEffectivePaymentStatus(
      booking.payment_status,
      booking.payment_expires_at,
    ),
    paymentAmount: booking.payment_amount,
    paymentMethod: booking.payment_method,
    paymentType: booking.payment_type,
    paymentExpiresAt: booking.payment_expires_at,
    promotionCode: booking.promotion_code_snapshot,
    promotionSubtotal: booking.promotion_subtotal,
    promotionDiscount: booking.promotion_discount,
    capacitySnapshot: booking.capacity_snapshot,
    seats: (booking.booking_seats ?? []).map((seat) => ({
      passengerNumber: seat.passenger_number,
      seatNumber: seat.seat_number,
      releasedAt: seat.released_at,
    })),
    createdAt: booking.created_at,
  }));
}

export async function getManagerCancelledTrips(clientSlug) {
  const data = await fetchAllSupabaseRows(() => getSupabase()
    .from('manager_trip_cancellations')
    .select('id, trip_id, trip_kind, travel_date, route, departure, cancelled_at, reopened_trip_id, reopened_travel_date, reopened_departure, reopened_delay_hours')
    .eq('client_slug', clientSlug)
    .order('travel_date')
    .order('departure'));

  return data.map((cancellation) => ({
    id: cancellation.id,
    tripId: cancellation.trip_id,
    kind: cancellation.trip_kind,
    date: cancellation.travel_date,
    route: cancellation.route,
    departure: cancellation.departure,
    cancelledAt: cancellation.cancelled_at,
    reopenedTripId: cancellation.reopened_trip_id,
    reopenedDate: cancellation.reopened_travel_date,
    reopenedDeparture: cancellation.reopened_departure,
    reopenedDelayHours: cancellation.reopened_delay_hours,
  }));
}

export async function getMonthlySalesSummary(clientSlug) {
  const { monthKeys, startAt, endAt } = getMonthlySalesPeriod();
  const data = await fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select('payment_confirmed_at, passengers, payment_amount, payment_status, payment_method, payment_type, mercadopago_fee_amount, mercadopago_fee_estimated_amount')
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .gte('payment_confirmed_at', startAt)
    .lt('payment_confirmed_at', endAt)
    .order('payment_confirmed_at')
    .order('id'));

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

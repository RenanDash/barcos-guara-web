import { getSupabase, formatSupabaseError } from './supabase';

export async function getBookings(clientSlug) {
  const { data, error } = await getSupabase()
    .from('bookings')
    .select('id, trip_id, trip_kind, travel_date, route, departure, price, customer_name, customer_phone, passengers, notes, payment_status, created_at')
    .eq('client_slug', clientSlug)
    .order('travel_date')
    .order('departure')
    .order('created_at');
  if (error) throw new Error(formatSupabaseError(error));
  return data.map((booking) => ({
    id: booking.id,
    tripId: booking.trip_id,
    kind: booking.trip_kind,
    date: booking.travel_date,
    route: booking.route,
    departure: booking.departure,
    price: booking.price,
    nome: booking.customer_name,
    telefone: booking.customer_phone,
    passageiros: booking.passengers,
    observacao: booking.notes,
    paymentStatus: booking.payment_status,
    createdAt: booking.created_at,
  }));
}

export async function addBooking(clientSlug, booking) {
  const { data, error } = await getSupabase().rpc('create_booking', {
    p_client_slug: clientSlug,
    p_booking: booking,
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data;
}

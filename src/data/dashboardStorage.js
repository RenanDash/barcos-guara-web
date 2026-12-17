import { fetchAllSupabaseRows, formatSupabaseError, getSupabase } from './supabase';
import { getSaoPauloDateStartTimestamp } from './monthlySales';

const PAYMENT_FIELDS = 'payment_method, payment_type, payment_amount, passengers, payment_confirmed_at, mercadopago_fee_amount, mercadopago_fee_estimated_amount';
const FEE_HISTORY_FIELDS = 'payment_method, payment_type, payment_amount, mercadopago_fee_amount, mercadopago_fee_estimated_amount';
const OPERATION_FIELDS = 'travel_date, trip_id, trip_kind, route, departure, passengers, payment_status, payment_amount, payment_type, payment_expires_at, capacity_snapshot';
const PAID_UPCOMING_FIELDS = 'travel_date, trip_id, trip_kind, route, departure, passengers, payment_status, payment_amount';

function isValidDateRange(startDate, endDate) {
  return Boolean(startDate && endDate && startDate <= endDate);
}

function nextDate(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

export async function getPaidPaymentsByDateRange(clientSlug, startDate, endDate) {
  if (!isValidDateRange(startDate, endDate)) return [];

  const startAt = getSaoPauloDateStartTimestamp(startDate);
  const endAt = getSaoPauloDateStartTimestamp(nextDate(endDate));
  return fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select(PAYMENT_FIELDS)
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .gte('payment_confirmed_at', startAt)
    .lt('payment_confirmed_at', endAt)
    .order('payment_confirmed_at')
    .order('id'));
}

export async function getManagerCustomerCounts(clientSlug, startDate, endDate) {
  if (!clientSlug || !isValidDateRange(startDate, endDate)) {
    throw new Error('Selecione uma empresa e um período válidos para consultar clientes.');
  }

  const { data, error } = await getSupabase().rpc('get_manager_customer_counts', {
    p_client_slug: clientSlug,
    p_start_date: startDate,
    p_end_date: endDate,
  });
  if (error) throw new Error(formatSupabaseError(error));

  const result = Array.isArray(data) && data.length === 1 ? data[0] : null;
  const newCustomers = Number(result?.new_customers);
  const returningCustomers = Number(result?.returning_customers);
  if (
    !Number.isSafeInteger(newCustomers)
    || newCustomers < 0
    || !Number.isSafeInteger(returningCustomers)
    || returningCustomers < 0
  ) {
    throw new Error('O Supabase retornou totais de clientes inválidos.');
  }

  return { newCustomers, returningCustomers };
}

export async function getPaidPaymentFeeHistory(clientSlug) {
  return fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select(FEE_HISTORY_FIELDS)
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .order('id'));
}

export async function getPaidBookingsToRealize(clientSlug, startDate) {
  return fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select(PAID_UPCOMING_FIELDS)
    .eq('client_slug', clientSlug)
    .eq('payment_status', 'paid')
    .gte('travel_date', startDate)
    .order('travel_date')
    .order('departure')
    .order('id'));
}

export async function getBookingsByTravelDate(clientSlug, startDate, endDate) {
  if (!isValidDateRange(startDate, endDate)) return [];

  return fetchAllSupabaseRows(() => getSupabase()
    .from('bookings')
    .select(OPERATION_FIELDS)
    .eq('client_slug', clientSlug)
    .gte('travel_date', startDate)
    .lte('travel_date', endDate)
    .order('travel_date')
    .order('departure')
    .order('id'));
}

export async function getUpcomingBookings(clientSlug, startDate, daysAhead = 14) {
  return fetchAllSupabaseRows(() => {
    let query = getSupabase()
      .from('bookings')
      .select(OPERATION_FIELDS)
      .eq('client_slug', clientSlug)
      .gte('travel_date', startDate)
      .order('travel_date')
      .order('departure')
      .order('id');
    if (daysAhead !== null) {
      const endDate = new Date(`${startDate}T00:00:00Z`);
      endDate.setUTCDate(endDate.getUTCDate() + daysAhead);
      query = query.lte('travel_date', endDate.toISOString().slice(0, 10));
    }
    return query;
  });
}

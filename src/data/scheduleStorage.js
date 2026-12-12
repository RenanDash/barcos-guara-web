import { getSupabase, formatSupabaseError } from './supabase';

async function getSchedule(clientSlug) {
  const { data, error } = await getSupabase()
    .from('schedules')
    .select('config')
    .eq('client_slug', clientSlug)
    .maybeSingle();
  if (error) throw new Error(formatSupabaseError(error));
  if (!data) throw new Error('Horários não encontrados. Execute o script de migração do Supabase.');
  return data.config;
}

export function getScheduleConfig(client) {
  return getSchedule(client.slug);
}

export function getPublicScheduleConfig(client) {
  return getSchedule(client.slug);
}

export async function getPublicTripAvailability(clientSlug, travelDate) {
  const { data, error } = await getSupabase().rpc('get_public_trip_availability', {
    p_client_slug: clientSlug,
    p_travel_date: travelDate,
  });
  if (error) throw new Error(formatSupabaseError(error));
  if (!Array.isArray(data)) {
    throw new Error('O Supabase retornou uma disponibilidade de viagens inválida.');
  }

  return data.map((trip) => {
    const remainingPassengers = Number(trip?.remaining_passengers);
    if (
      typeof trip?.trip_id !== 'string'
      || !['weekly', 'tour', 'special'].includes(trip.trip_kind)
      || !Number.isInteger(remainingPassengers)
      || remainingPassengers < 0
    ) {
      throw new Error('O Supabase retornou uma disponibilidade de viagem inválida.');
    }

    return {
      tripId: trip.trip_id,
      kind: trip.trip_kind,
      remainingPassengers,
    };
  });
}

export async function saveScheduleConfig(clientSlug, scheduleConfig) {
  const { error } = await getSupabase().rpc('save_manager_schedule', {
    p_client_slug: clientSlug,
    p_config: scheduleConfig,
  });
  if (error) throw new Error(formatSupabaseError(error));
}

export function getTripsForDate(schedule, date) {
  if (!schedule) return [];

  const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
  const weeklyTrips = schedule.weekly
    .filter((trip) => trip.daysOfWeek.includes(dayOfWeek))
    .map(({ id, daysOfWeek, ...trip }) => ({ ...trip, tripId: id, kind: 'weekly' }));
  const tourTrips = schedule.tours
    .filter((trip) => trip.daysOfWeek.includes(dayOfWeek))
    .map(({ id, daysOfWeek, ...trip }) => ({ ...trip, tripId: id, kind: 'tour' }));
  const specialTrips = schedule.special
    .filter((trip) => trip.date === date)
    .map(({ id, date: specialDate, ...trip }) => ({ ...trip, tripId: id, kind: 'special' }));

  return [...weeklyTrips, ...tourTrips, ...specialTrips];
}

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

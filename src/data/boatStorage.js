import { getSupabase, formatSupabaseError } from './supabase';

export async function getBoats(clientSlug) {
  const { data, error } = await getSupabase()
    .from('boats')
    .select('id, name, capacity, contact_phone')
    .eq('client_slug', clientSlug)
    .order('name');
  if (error) throw new Error(formatSupabaseError(error));
  return data.map((boat) => ({
    id: boat.id,
    name: boat.name,
    capacity: boat.capacity,
    contactPhone: boat.contact_phone,
  }));
}

export async function addBoat(clientSlug, boat) {
  const { data, error } = await getSupabase()
    .from('boats')
    .insert({
      id: boat.id,
      name: boat.name,
      capacity: boat.capacity,
      client_slug: clientSlug,
      contact_phone: boat.contactPhone ?? '',
    })
    .select('id, name, capacity, contact_phone')
    .single();
  if (error) throw new Error(formatSupabaseError(error));
  return {
    id: data.id,
    name: data.name,
    capacity: data.capacity,
    contactPhone: data.contact_phone,
  };
}

import { getSupabase, formatSupabaseError } from './supabase';
import { compressTripImageFile } from './tripImageCompression';
import {
  MAX_TRIP_IMAGE_SIZE_BYTES,
  TRIP_IMAGE_CACHE_MAX_AGE_SECONDS,
} from './tripImageValidation';

export {
  MAX_TRIP_IMAGE_INPUT_SIZE_BYTES,
  MAX_TRIP_IMAGE_SIZE_BYTES,
  TRIP_IMAGE_CACHE_MAX_AGE_SECONDS,
  TRIP_IMAGE_ACCEPT,
  validateTripImageFile,
} from './tripImageValidation';

function createFileId() {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function uploadScheduleTypeImage(clientSlug, type, file) {
  if (!['weekly', 'tours', 'special'].includes(type)) {
    throw new Error('Tipo de viagem inválido para a imagem.');
  }

  const compressedFile = await compressTripImageFile(file);
  if (compressedFile.size > MAX_TRIP_IMAGE_SIZE_BYTES) {
    throw new Error('A imagem comprimida deve ter no máximo 500 KB.');
  }

  const path = `${clientSlug}/types/${type}/${createFileId()}.webp`;
  const supabase = getSupabase();
  const { error } = await supabase.storage
    .from('trip-images')
    .upload(path, compressedFile, {
      cacheControl: String(TRIP_IMAGE_CACHE_MAX_AGE_SECONDS),
      contentType: 'image/webp',
      upsert: false,
    });
  if (error) throw new Error(formatSupabaseError(error));

  const { data } = supabase.storage.from('trip-images').getPublicUrl(path);
  if (!data?.publicUrl) {
    throw new Error('Não foi possível gerar o endereço público da imagem.');
  }
  return { imagePath: path, imageUrl: data.publicUrl };
}

export async function removeTripImages(paths) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  if (uniquePaths.length === 0) return;

  const { error } = await getSupabase().storage
    .from('trip-images')
    .remove(uniquePaths);
  if (error) throw new Error(formatSupabaseError(error));
}

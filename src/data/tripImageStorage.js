import { getSupabase, formatSupabaseError } from './supabase';
import {
  TRIP_IMAGE_EXTENSIONS,
  validateTripImageFile,
} from './tripImageValidation';

export {
  MAX_TRIP_IMAGE_SIZE_BYTES,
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

  const validationError = await validateTripImageFile(file);
  if (validationError) throw new Error(validationError);

  const extension = TRIP_IMAGE_EXTENSIONS[file.type];
  const path = `${clientSlug}/types/${type}/${createFileId()}.${extension}`;
  const supabase = getSupabase();
  const { error } = await supabase.storage
    .from('trip-images')
    .upload(path, file, {
      cacheControl: '31536000',
      contentType: file.type,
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

export const MAX_TRIP_IMAGE_INPUT_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_TRIP_IMAGE_SIZE_BYTES = 500 * 1024;
export const TRIP_IMAGE_CACHE_MAX_AGE_SECONDS = 10 * 365 * 24 * 60 * 60;
export const TRIP_IMAGE_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp,image/avif';

export const TRIP_IMAGE_EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
});

function matchesImageSignature(type, bytes) {
  if (type === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (type === 'image/png') {
    return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      .every((byte, index) => bytes[index] === byte);
  }
  if (type === 'image/gif') {
    return String.fromCharCode(...bytes.slice(0, 6)) === 'GIF87a'
      || String.fromCharCode(...bytes.slice(0, 6)) === 'GIF89a';
  }
  if (type === 'image/webp') {
    return String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
      && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  }
  if (type === 'image/avif') {
    return String.fromCharCode(...bytes.slice(4, 12)) === 'ftypavif'
      || String.fromCharCode(...bytes.slice(4, 12)) === 'ftypavis';
  }
  return false;
}

export async function validateTripImageFile(file) {
  if (!file || !Object.prototype.hasOwnProperty.call(TRIP_IMAGE_EXTENSIONS, file.type)) {
    return 'Formato não aceito. Use JPG, PNG, GIF, WebP ou AVIF.';
  }
  if (file.size > MAX_TRIP_IMAGE_INPUT_SIZE_BYTES) {
    return 'A imagem original deve ter no máximo 20 MB.';
  }

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!matchesImageSignature(file.type, bytes)) {
    return 'O conteúdo do arquivo não corresponde ao formato informado.';
  }
  return '';
}

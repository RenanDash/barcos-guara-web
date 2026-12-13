import {
  MAX_TRIP_IMAGE_SIZE_BYTES,
  validateTripImageFile,
} from './tripImageValidation.js';

const MAX_IMAGE_DIMENSION = 2048;
const WEBP_QUALITIES = [0.82, 0.72, 0.62, 0.52, 0.42, 0.32, 0.22];

export async function compressTripImageFile(file) {
  const validationError = await validateTripImageFile(file);
  if (validationError) throw new Error(validationError);
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Este navegador não oferece suporte para processar imagens.');
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (error) {
    throw new Error(`Não foi possível abrir a imagem: ${error.message}`);
  }

  const dimensionScale = Math.min(
    1,
    MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height),
  );
  let width = Math.max(1, Math.round(bitmap.width * dimensionScale));
  let height = Math.max(1, Math.round(bitmap.height * dimensionScale));
  const canvas = document.createElement('canvas');

  try {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Não foi possível processar a imagem.');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);

      for (const quality of WEBP_QUALITIES) {
        const compressedBlob = await new Promise((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Não foi possível comprimir a imagem.'));
            }
          }, 'image/webp', quality);
        });

        if (compressedBlob.type !== 'image/webp') {
          throw new Error('Este navegador não oferece suporte para salvar imagens em WebP.');
        }

        if (compressedBlob.size <= MAX_TRIP_IMAGE_SIZE_BYTES) {
          const baseName = file.name?.replace(/\.[^.]+$/, '') || 'trip-image';
          return new File([compressedBlob], `${baseName}.webp`, {
            type: 'image/webp',
            lastModified: file.lastModified || Date.now(),
          });
        }
      }

      width = Math.max(1, Math.floor(width * 0.82));
      height = Math.max(1, Math.floor(height * 0.82));
    }

    throw new Error('Não foi possível reduzir a imagem para no máximo 500 KB.');
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

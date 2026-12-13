import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import {
  MAX_TRIP_IMAGE_SIZE_BYTES,
  TRIP_IMAGE_CACHE_MAX_AGE_SECONDS,
} from '../src/data/tripImageValidation.js';

const bucketName = 'trip-images';
const tripTypes = ['weekly', 'tours', 'special'];
const maxDimension = 2048;
const qualities = [82, 72, 62, 52, 42, 32, 22];
const shouldApply = process.argv.includes('--apply');
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !serviceKey) {
  throw new Error('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env.');
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const storage = supabase.storage.from(bucketName);

function formatSize(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function loadSchedules() {
  const { data, error } = await supabase
    .from('schedules')
    .select('client_slug, config');
  if (error) throw new Error(`Não foi possível consultar os cadastros: ${error.message}`);
  return data ?? [];
}

function collectImageReferences(schedules) {
  const references = new Map();

  for (const schedule of schedules) {
    for (const type of tripTypes) {
      const image = schedule.config?.typeImages?.[type];
      if (!image?.imagePath) continue;

      const expectedPrefix = `${schedule.client_slug}/types/${type}/`;
      if (!image.imagePath.startsWith(expectedPrefix)) {
        throw new Error('Um caminho de imagem não corresponde ao cliente e tipo de viagem.');
      }

      const paths = references.get(image.imagePath) ?? [];
      paths.push({ clientSlug: schedule.client_slug, type });
      references.set(image.imagePath, paths);
    }
  }

  return references;
}

async function downloadImage(path) {
  const { data, error } = await storage.download(path);
  if (error) throw new Error(`Não foi possível baixar uma imagem armazenada: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

async function compressToWebp(source) {
  let metadata;
  try {
    metadata = await sharp(source, { animated: false }).metadata();
  } catch (error) {
    throw new Error(`Não foi possível ler uma imagem armazenada: ${error.message}`);
  }
  if (!metadata.width || !metadata.height) {
    throw new Error('Uma imagem armazenada não possui dimensões válidas.');
  }

  const scale = Math.min(1, maxDimension / Math.max(metadata.width, metadata.height));
  let width = Math.max(1, Math.round(metadata.width * scale));
  let height = Math.max(1, Math.round(metadata.height * scale));

  for (let attempt = 0; attempt < 40; attempt += 1) {
    for (const quality of qualities) {
      const output = await sharp(source, { animated: false })
        .rotate()
        .resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .webp({ quality, effort: 5 })
        .toBuffer();
      if (output.length <= MAX_TRIP_IMAGE_SIZE_BYTES) return output;
    }

    width = Math.max(1, Math.floor(width * 0.82));
    height = Math.max(1, Math.floor(height * 0.82));
  }

  throw new Error('Não foi possível reduzir uma imagem armazenada para 500 KB.');
}

async function removeObjects(paths) {
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { error } = await storage.remove(paths.slice(offset, offset + 100));
    if (error) throw new Error(error.message);
  }
}

async function prepareImages(references) {
  const images = [];
  const uploadedPaths = [];
  let originalBytes = 0;
  let compressedBytes = 0;

  try {
    for (const [originalPath, usages] of references) {
      const original = await downloadImage(originalPath);
      const compressed = await compressToWebp(original);
      originalBytes += original.length;
      compressedBytes += compressed.length;

      const pathStem = originalPath.replace(/\.[^/.]+$/, '');
      const compressedPath = `${pathStem}.compressed-${randomUUID()}.webp`;
      const { data: publicUrl } = storage.getPublicUrl(compressedPath);
      if (!publicUrl?.publicUrl) {
        throw new Error('Não foi possível gerar o endereço de uma imagem comprimida.');
      }

      if (shouldApply) {
        const { error } = await storage.upload(compressedPath, compressed, {
          cacheControl: String(TRIP_IMAGE_CACHE_MAX_AGE_SECONDS),
          contentType: 'image/webp',
          upsert: false,
        });
        if (error) throw new Error(`Não foi possível enviar uma imagem comprimida: ${error.message}`);
        uploadedPaths.push(compressedPath);

        const verified = await downloadImage(compressedPath);
        const verifiedMetadata = await sharp(verified).metadata();
        if (
          verified.length > MAX_TRIP_IMAGE_SIZE_BYTES
          || verifiedMetadata.format !== 'webp'
        ) {
          throw new Error('A verificação de uma imagem comprimida falhou.');
        }
      }

      images.push({
        originalPath,
        compressedPath,
        publicUrl: publicUrl.publicUrl,
        usages,
      });
    }
  } catch (error) {
    if (shouldApply && uploadedPaths.length) {
      try {
        await removeObjects(uploadedPaths);
      } catch (cleanupError) {
        throw new Error(
          `${error.message} Não foi possível remover todas as imagens temporárias: ${cleanupError.message}`,
        );
      }
    }
    throw error;
  }

  return { images, uploadedPaths, originalBytes, compressedBytes };
}

function createUpdatedConfig(schedule, imageMap) {
  const config = structuredClone(schedule.config);
  let changed = false;

  for (const type of tripTypes) {
    const image = config?.typeImages?.[type];
    const replacement = image?.imagePath ? imageMap.get(image.imagePath) : null;
    if (!replacement) continue;

    config.typeImages[type] = {
      ...image,
      imagePath: replacement.compressedPath,
      imageUrl: replacement.publicUrl,
    };
    changed = true;
  }

  return changed ? config : null;
}

async function updateScheduleConfigs(schedules, imageMap) {
  const updatedSchedules = [];

  try {
    for (const schedule of schedules) {
      const config = createUpdatedConfig(schedule, imageMap);
      if (!config) continue;

      const { data, error } = await supabase
        .from('schedules')
        .update({ config })
        .eq('client_slug', schedule.client_slug)
        .select('client_slug')
        .maybeSingle();
      if (error) throw new Error(`Não foi possível atualizar um cadastro: ${error.message}`);
      if (!data) throw new Error('Um cadastro não foi atualizado no banco de dados.');

      updatedSchedules.push(schedule);
    }

    const currentSchedules = await loadSchedules();
    const currentPaths = new Set();
    for (const schedule of currentSchedules) {
      for (const type of tripTypes) {
        const path = schedule.config?.typeImages?.[type]?.imagePath;
        if (path) currentPaths.add(path);
      }
    }

    for (const image of imageMap.values()) {
      if (!currentPaths.has(image.compressedPath) || currentPaths.has(image.originalPath)) {
        throw new Error('A verificação das referências das imagens falhou.');
      }
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const schedule of updatedSchedules.reverse()) {
      const { error: rollbackError } = await supabase
        .from('schedules')
        .update({ config: schedule.config })
        .eq('client_slug', schedule.client_slug);
      if (rollbackError) rollbackErrors.push(rollbackError.message);
    }

    if (rollbackErrors.length) {
      throw new Error(
        `${error.message} Falha ao restaurar configurações: ${rollbackErrors.join('; ')}`,
      );
    }
    throw error;
  }

  return updatedSchedules.length;
}

async function main() {
  const schedules = await loadSchedules();
  const references = collectImageReferences(schedules);
  if (references.size === 0) {
    console.log('Nenhuma imagem de tipo de viagem encontrada nos cadastros.');
    return;
  }

  const { images, uploadedPaths, originalBytes, compressedBytes } = await prepareImages(references);
  console.log(
    `${images.length} imagens: ${formatSize(originalBytes)} antes, ${formatSize(compressedBytes)} após compressão.`,
  );

  if (!shouldApply) {
    console.log('Prévia somente: nenhuma imagem ou cadastro foi alterado. Use --apply para aplicar.');
    return;
  }

  let updatedSchedules;
  try {
    const imageMap = new Map(images.map((image) => [image.originalPath, image]));
    updatedSchedules = await updateScheduleConfigs(schedules, imageMap);
  } catch (error) {
    try {
      await removeObjects(uploadedPaths);
    } catch (cleanupError) {
      throw new Error(
        `${error.message} Não foi possível remover todas as imagens temporárias: ${cleanupError.message}`,
      );
    }
    throw error;
  }

  try {
    await removeObjects(images.map((image) => image.originalPath));
  } catch (error) {
    throw new Error(
      `${updatedSchedules} cadastros já usam as imagens comprimidas, mas não foi possível remover todas as originais: ${error.message}`,
    );
  }

  console.log(
    `${images.length} imagens comprimidas e verificadas; ${updatedSchedules} cadastros atualizados; originais removidos.`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

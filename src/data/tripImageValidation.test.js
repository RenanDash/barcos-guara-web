import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TRIP_IMAGE_INPUT_SIZE_BYTES,
  validateTripImageFile,
} from './tripImageValidation.js';

const validImages = [
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['image/gif', [...Buffer.from('GIF89a')]],
  ['image/webp', [...Buffer.from('RIFF0000WEBP')]],
  ['image/avif', [...Buffer.from('0000ftypavif')]],
];

test('accepts supported image signatures up to the 20 MB source limit', async () => {
  for (const [type, bytes] of validImages) {
    assert.equal(
      await validateTripImageFile(new Blob([new Uint8Array(bytes)], { type })),
      '',
    );
  }

  const pngSignature = new Uint8Array(validImages[1][1]);
  const maxSizePng = new Blob([
    pngSignature,
    new Uint8Array(MAX_TRIP_IMAGE_INPUT_SIZE_BYTES - pngSignature.length),
  ], { type: 'image/png' });
  assert.equal(await validateTripImageFile(maxSizePng), '');
});

test('rejects unsupported, mismatched, and oversized image files', async () => {
  assert.match(
    await validateTripImageFile(new Blob(['not an image'], { type: 'image/png' })),
    /não corresponde/,
  );
  assert.match(
    await validateTripImageFile(new Blob(['x'], { type: 'image/svg+xml' })),
    /Formato não aceito/,
  );
  assert.match(
    await validateTripImageFile(new Blob([
      new Uint8Array(MAX_TRIP_IMAGE_INPUT_SIZE_BYTES + 1),
    ], { type: 'image/png' })),
    /20 MB/,
  );
});

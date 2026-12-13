import assert from 'node:assert/strict';
import test from 'node:test';
import { compressTripImageFile } from './tripImageCompression.js';
import { MAX_TRIP_IMAGE_SIZE_BYTES } from './tripImageValidation.js';

test('converts a large source image to WebP under the upload limit', async (t) => {
  const previousCreateImageBitmap = globalThis.createImageBitmap;
  const previousDocument = globalThis.document;
  const drawSizes = [];
  let closedBitmap = false;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: (_bitmap, _x, _y, width, height) => drawSizes.push([width, height]),
    }),
    toBlob(callback, type, quality) {
      const size = canvas.width <= 1640 && quality === 0.82
        ? 400 * 1024
        : MAX_TRIP_IMAGE_SIZE_BYTES + 1;
      callback(new Blob([new Uint8Array(size)], { type }));
    },
  };

  globalThis.createImageBitmap = async () => ({
    width: 2000,
    height: 1000,
    close: () => {
      closedBitmap = true;
    },
  });
  globalThis.document = {
    createElement: (tagName) => {
      assert.equal(tagName, 'canvas');
      return canvas;
    },
  };
  t.after(() => {
    if (previousCreateImageBitmap === undefined) {
      delete globalThis.createImageBitmap;
    } else {
      globalThis.createImageBitmap = previousCreateImageBitmap;
    }
    if (previousDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previousDocument;
    }
  });

  const source = new Blob([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  ], { type: 'image/png' });
  source.name = 'trip.png';

  const compressed = await compressTripImageFile(source);

  assert.equal(compressed.type, 'image/webp');
  assert.equal(compressed.name, 'trip.webp');
  assert.ok(compressed.size <= MAX_TRIP_IMAGE_SIZE_BYTES);
  assert.deepEqual(drawSizes, [[2000, 1000], [1640, 820]]);
  assert.equal(closedBitmap, true);
});

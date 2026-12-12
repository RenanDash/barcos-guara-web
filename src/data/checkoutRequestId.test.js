import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckoutRequestId } from './checkoutRequestId.js';

test('uses the native UUID API when available', () => {
  assert.equal(
    createCheckoutRequestId({ randomUUID: () => 'native-uuid' }),
    'native-uuid',
  );
});

test('generates a valid version 4 UUID with getRandomValues as a fallback', () => {
  const cryptoApi = {
    getRandomValues: (bytes) => {
      bytes.fill(0xff);
      return bytes;
    },
  };
  const requestId = createCheckoutRequestId(cryptoApi);

  assert.match(requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('fails explicitly when secure random values are unavailable', () => {
  assert.throws(
    () => createCheckoutRequestId({}),
    /geração segura de identificadores/,
  );
});

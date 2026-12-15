import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldRedirectToManagement } from './loginRecovery.js';

const clients = [{ slug: 'renanzinho' }];

test('does not redirect a manager session away from password recovery', () => {
  assert.equal(shouldRedirectToManagement('renanzinho', clients, true), false);
});

test('redirects an authenticated manager to management outside password recovery', () => {
  assert.equal(shouldRedirectToManagement('renanzinho', clients, false), true);
  assert.equal(shouldRedirectToManagement('unknown', clients, false), false);
  assert.equal(shouldRedirectToManagement(null, clients, false), false);
});

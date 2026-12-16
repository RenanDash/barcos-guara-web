import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPasswordRecoveryRedirectUrl,
  isPasswordRecoveryLocation,
} from './loginRecovery.js';

test('recognizes recovery and invite markers in query and hash URLs', () => {
  assert.equal(isPasswordRecoveryLocation('?type=recovery', ''), true);
  assert.equal(isPasswordRecoveryLocation('', '#access_token=token&type=recovery'), true);
  assert.equal(isPasswordRecoveryLocation('?type=invite', ''), true);
  assert.equal(isPasswordRecoveryLocation('', '#access_token=token&type=invite'), true);
  assert.equal(isPasswordRecoveryLocation('?code=auth-code&password_reset=1', ''), true);
});

test('keeps password recovery redirects on the current hostname', () => {
  assert.equal(
    getPasswordRecoveryRedirectUrl('https://taxi-nautico-teste.web.app'),
    'https://taxi-nautico-teste.web.app/login?password_reset=1',
  );
});

test('treats a PKCE callback as recovery unless it is a pending master OAuth login', () => {
  assert.equal(isPasswordRecoveryLocation('?code=auth-code', ''), true);
  assert.equal(isPasswordRecoveryLocation('?code=auth-code', '', true), false);
  assert.equal(isPasswordRecoveryLocation('', ''), false);
});

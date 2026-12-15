import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authEmailTemplates,
  renderAuthEmailHtml,
  renderAuthEmailText,
} from './authEmailTemplates.js';

test('all supported Auth email templates render Portuguese HTML and plain text', () => {
  assert.deepEqual(authEmailTemplates.map(({ id }) => id), [
    'confirmation',
    'invite',
    'recovery',
    'magic_link',
    'email_change',
    'reauthentication',
  ]);

  authEmailTemplates.forEach((template) => {
    const html = renderAuthEmailHtml(template);
    const text = renderAuthEmailText(template);

    assert.match(html, /<html lang="pt-BR">/);
    assert.match(html, /Táxi Náutico/);
    assert.match(text, /TÁXI NÁUTICO/);
    assert.match(text, new RegExp(template.title));
  });
});

test('action links retain Supabase secure placeholders and code emails retain the OTP', () => {
  authEmailTemplates
    .filter(({ actionType }) => actionType === 'link')
    .forEach((template) => {
      assert.match(renderAuthEmailHtml(template), /href="\{\{ \.ConfirmationURL \}\}"/);
      assert.match(renderAuthEmailText(template), /\{\{ \.ConfirmationURL \}\}/);
    });

  const reauthentication = authEmailTemplates.find(({ id }) => id === 'reauthentication');
  assert.match(renderAuthEmailHtml(reauthentication), /\{\{ \.Token \}\}/);
  assert.match(renderAuthEmailText(reauthentication), /\{\{ \.Token \}\}/);
});

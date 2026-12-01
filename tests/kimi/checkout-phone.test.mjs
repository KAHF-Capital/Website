import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import { rememberCheckoutPhone, sealCheckoutPhone } from '../../lib/kimi/checkout-phone.js';
import { profileView } from '../../lib/kimi/onboarding.js';
import { getProfile } from '../../lib/kimi/store.js';

test('a checkout phone prefills Kaia and is added as a Sendblue contact', async () => {
  const { provider } = setup();
  provider.contacts = [];
  provider.createContact = async (contact) => {
    provider.contacts.push(contact);
    return { ok: true, error: null };
  };

  const saved = await rememberCheckoutPhone({
    uid: 'ada',
    phone: '+1 (415) 555-0199',
    email: 'ada@test.dev',
    name: 'Ada Lovelace',
    plan: 'pro'
  });
  assert.equal(saved.saved, true);
  assert.equal(saved.masked, '+1 ••• •••-0199');
  assert.deepEqual(provider.contacts, [{
    number: '+14155550199',
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@test.dev',
    plan: 'pro'
  }]);

  const profile = await getProfile('ada');
  assert.ok(profile.checkout_phone_encrypted.startsWith('v1:'));
  assert.ok(!JSON.stringify(profile).includes('5550199'), 'checkout phone is not stored in plaintext');
  assert.equal(profileView(profile).suggested_phone, '(415) 555-0199');
  assert.equal(profileView(profile).sms_enabled, false);
});

test('a verified number is not replaced by a different checkout phone', async () => {
  const { provider } = setup();
  provider.createContact = async () => ({ ok: true, error: null });
  await rememberCheckoutPhone({ uid: 'ada', phone: '4155550199', name: 'Ada', plan: 'pro' });
  const { phoneFields, updateProfile } = await import('../../lib/kimi/store.js');
  const fields = phoneFields('+14155550199');
  await updateProfile('ada', {
    phone_verified_at: '2026-11-05T15:00:00.000Z',
    phone_hash: fields.phone_hash,
    phone_encrypted: fields.phone_encrypted,
    phone_masked: fields.phone_masked,
    consent_at: '2026-11-05T15:00:00.000Z'
  });

  provider.contacts = [];
  provider.createContact = async (contact) => {
    provider.contacts.push(contact);
    return { ok: true, error: null };
  };
  const second = await rememberCheckoutPhone({ uid: 'ada', phone: '2125550100', name: 'Ada', plan: 'pro' });
  assert.equal(second.saved, false);
  assert.equal(second.reason, 'already_verified');
  assert.equal(provider.contacts.length, 0);
  const view = profileView(await getProfile('ada'));
  assert.equal(view.sms_enabled, true);
  assert.equal(view.suggested_phone, null);
});

test('sealCheckoutPhone rejects a number Stripe did not really collect', () => {
  assert.equal(sealCheckoutPhone(''), null);
  assert.equal(sealCheckoutPhone('123'), null);
  const sealed = sealCheckoutPhone('4155550199');
  assert.equal(sealed.masked, '+1 ••• •••-0199');
  assert.ok(sealed.encrypted.startsWith('v1:'));
});

// Phone collected at Stripe checkout. Stored encrypted for the Kaia form,
// and upserted as a Sendblue contact. Texts still wait for the OTP and the
// consent checkbox.

import { createRequire } from 'module';
import { encryptPhone, maskPhone, normalizePhone } from './crypto.js';
import { getFirestoreAdmin, isFirebaseAdminConfigured } from '../firebase-admin.js';
import { getMessagingProvider } from './messaging/index.js';
import { ensureProfile, getProfile, phoneFields, updateProfile } from './store.js';

const require = createRequire(import.meta.url);

function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: null, lastName: null };
  return { firstName: parts[0].slice(0, 80), lastName: parts.slice(1).join(' ').slice(0, 80) || null };
}

async function upsertSendblueContact({ phone, email, name, plan }) {
  const provider = getMessagingProvider();
  if (typeof provider.createContact !== 'function') return { ok: false, error: 'unsupported' };
  const { firstName, lastName } = splitName(name);
  try {
    return await provider.createContact({
      number: phone,
      firstName,
      lastName,
      email: email || null,
      plan: plan === 'pro' ? 'pro' : 'free'
    });
  } catch (err) {
    return { ok: false, error: String(err?.message || 'network').slice(0, 200) };
  }
}

/**
 * Remember a checkout phone for this account and add it to Sendblue.
 * A verified different number is left alone. Never throws.
 */
export async function rememberCheckoutPhone({ uid = null, phone, email = null, name = null, plan = 'free' } = {}) {
  try {
    const normalized = normalizePhone(phone);
    if (!normalized) return { saved: false, reason: 'invalid_phone' };
    const fields = phoneFields(normalized);
    const provider = getMessagingProvider();
    let sendblueVerified = true;
    if (typeof provider.registerForVerification === 'function') {
      const gate = await provider.registerForVerification(normalized);
      sendblueVerified = !gate.required || Boolean(gate.verified);
    }
    let saved = false;
    if (uid) {
      const profile = await ensureProfile(uid, { email: email || null });
      const verifiedOther = Boolean(profile.phone_verified_at && profile.phone_hash && profile.phone_hash !== fields.phone_hash);
      if (verifiedOther) return { saved: false, reason: 'already_verified', contact: { ok: false, error: 'skipped' } };
      if (!profile.phone_verified_at) {
        await updateProfile(uid, {
          checkout_phone_encrypted: fields.phone_encrypted,
          checkout_phone_masked: fields.phone_masked,
          checkout_phone_hash: fields.phone_hash,
          sendblue_verified: sendblueVerified
        });
        saved = true;
      }
    }
    const contact = await upsertSendblueContact({ phone: normalized, email, name, plan });
    if (!contact.ok && contact.error !== 'unsupported') {
      console.warn('[kaia/sendblue] checkout contact not saved:', contact.error);
    }
    return { saved, masked: fields.phone_masked, contact };
  } catch (err) {
    console.warn('[kaia] checkout phone not saved:', err.message);
    return { saved: false, reason: 'error' };
  }
}

/** Encrypt a checkout phone for the pending-subscription doc. Null when unusable. */
export function sealCheckoutPhone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return { encrypted: encryptPhone(normalized), masked: maskPhone(normalized) };
}

/** Copy a phone parked on the user doc into the Kaia profile. */
export async function adoptCheckoutPhone(userId, profile) {
  if (!profile || profile.phone_verified_at || profile.checkout_phone_encrypted) return profile;
  if (!isFirebaseAdminConfigured()) return profile;
  try {
    const snap = await getFirestoreAdmin().collection('users').doc(userId).get();
    // User docs written before the rename carry the phone under the old field names.
    const data = snap.exists ? snap.data() || {} : {};
    const encrypted = data.kaiaCheckoutPhone || data.kimiCheckoutPhone || null;
    if (!encrypted) return profile;
    return await updateProfile(userId, {
      checkout_phone_encrypted: encrypted,
      checkout_phone_masked: data.kaiaCheckoutPhoneMasked || data.kimiCheckoutPhoneMasked || null
    });
  } catch (err) {
    console.warn('[kaia] checkout phone adopt skipped:', err.message);
    return profile;
  }
}

/**
 * One lookup for subscribers who already paid. Stores the Stripe customer's
 * phone so later visits don't call Stripe again.
 */
export async function recoverCheckoutPhoneFromStripe(userId, profile) {
  if (!profile || profile.phone_verified_at || profile.checkout_phone_encrypted || profile.checkout_phone_checked_at) return profile;
  if (!isFirebaseAdminConfigured()) return profile;
  try {
    const snap = await getFirestoreAdmin().collection('users').doc(userId).get();
    const customerId = snap.exists ? snap.data()?.subscription?.stripeCustomerId : null;
    if (!customerId) return profile;
    const { getCustomer } = require('../stripe-service.js');
    const customer = await getCustomer(customerId);
    if (!customer?.phone) {
      await updateProfile(userId, { checkout_phone_checked_at: new Date().toISOString() });
      return getProfile(userId);
    }
    await rememberCheckoutPhone({
      uid: userId,
      phone: customer.phone,
      email: customer.email || profile.email || null,
      name: customer.name || null,
      plan: profile.plan === 'pro' ? 'pro' : 'free'
    });
    return getProfile(userId);
  } catch (err) {
    console.warn('[kaia] stripe phone lookup skipped:', err.message);
    return profile;
  }
}

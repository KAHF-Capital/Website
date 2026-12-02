// Sendblue adapter (iMessage blue bubbles, SMS downgrade handled by Sendblue).
//
// Inbound webhooks must carry the signing secret configured in the Sendblue
// dashboard (header `sb-signing-secret`). An HMAC-SHA256 signature of the raw
// body in `x-sendblue-signature` is accepted as well.

import crypto from 'crypto';
import { normalizePhone, timingSafeEqualStr } from '../crypto.js';
import { clockNow } from '../runtime.js';

const API_BASE = 'https://api.sendblue.co/api';
const VERIFIED_CONTACTS_URL = 'https://api.sendblue.co/v3/verified-contacts';
const REACTION_URL = 'https://api.sendblue.com/api/send-reaction';

const LINES_CACHE_MS = 10 * 60 * 1000;
const sharedLines = new Map();

export class SendblueProvider {
  constructor(opts = {}) {
    this.name = 'sendblue';
    this.channel = 'imessage';
    this.apiKey = opts.apiKey ?? process.env.SENDBLUE_API_KEY ?? '';
    this.apiSecret = opts.apiSecret ?? process.env.SENDBLUE_API_SECRET ?? '';
    this.fromNumber = opts.fromNumber ?? process.env.SENDBLUE_FROM_NUMBER ?? '';
    this.webhookSecret = opts.webhookSecret ?? process.env.SENDBLUE_WEBHOOK_SECRET ?? '';
    this.fetch = opts.fetch || globalThis.fetch;
  }

  get configured() {
    return Boolean(this.apiKey && this.apiSecret);
  }

  verifySignature(req) {
    if (!this.webhookSecret) return false;
    const headers = req?.headers || {};
    const sharedSecret = headers['sb-signing-secret'];
    if (sharedSecret && timingSafeEqualStr(sharedSecret, this.webhookSecret)) return true;
    const signature = headers['x-sendblue-signature'];
    if (!signature || typeof req.rawBody !== 'string') return false;
    const expected = crypto.createHmac('sha256', this.webhookSecret).update(req.rawBody).digest('hex');
    return timingSafeEqualStr(String(signature).replace(/^sha256=/, ''), expected);
  }

  parseInbound(req) {
    const body = req?.body || {};
    const media = [];
    if (body.media_url) media.push(String(body.media_url));
    return {
      providerMessageId: String(body.message_handle || '').trim(),
      from: normalizePhone(body.from_number || body.number),
      text: String(body.content ?? '').trim(),
      media,
      receivedAt: body.date_sent ? new Date(body.date_sent).toISOString() : clockNow().toISOString(),
      channel: body.was_downgraded === true || String(body.service || '').toUpperCase() === 'SMS' ? 'sms' : 'imessage',
      isOutboundEcho: body.is_outbound === true
    };
  }

  parseStatus(req) {
    const body = req?.body || {};
    const status = String(body.status || '').toUpperCase();
    return {
      providerMessageId: String(body.message_handle || '').trim(),
      status: status === 'DELIVERED' || status === 'READ' ? 'delivered' : status === 'ERROR' || status === 'FAILED' ? 'failed' : 'sent',
      errorCode: body.error_code ? String(body.error_code) : null,
      errorMessage: body.error_message || null,
      channel: body.was_downgraded === true ? 'sms' : 'imessage'
    };
  }

  _headers() {
    return {
      'Content-Type': 'application/json',
      'sb-api-key-id': this.apiKey,
      'sb-api-secret-key': this.apiSecret
    };
  }

  async sendTypingIndicator(to) {
    const number = normalizePhone(to);
    if (!number || !this.configured) return false;
    const from = await this.resolveFromNumber();
    try {
      const res = await this.fetch(`${API_BASE}/send-typing-indicator`, {
        method: 'POST',
        headers: this._headers(),
        body: JSON.stringify({ number, ...(from ? { from_number: from } : {}) })
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Tapback on an inbound iMessage. `reaction` is a classic name (love, like,
   * dislike, laugh, emphasize, question) or exactly one emoji.
   * Returns { ok, error }. A 200 only means the line accepted the request.
   */
  async sendReaction({ messageHandle, reaction, partIndex = null } = {}) {
    const handle = String(messageHandle || '').trim();
    const from = await this.resolveFromNumber();
    if (!from || !handle || !reaction) return { ok: false, error: 'missing_reaction_target' };
    if (!this.configured) return { ok: false, error: 'not_configured' };
    const payload = { from_number: from, message_handle: handle, reaction: String(reaction) };
    if (Number.isInteger(partIndex) && partIndex >= 0) payload.part_index = partIndex;
    try {
      const res = await this.fetch(REACTION_URL, {
        method: 'POST',
        headers: this._headers(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || String(data.status || '').toUpperCase() === 'ERROR') {
        return { ok: false, error: String(data.message || data.error_message || `HTTP_${res.status}`).slice(0, 200) };
      }
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: String(err?.message || 'network').slice(0, 200) };
    }
  }

  async resolveFromNumber() {
    const configured = normalizePhone(this.fromNumber);
    if (!this.configured) return configured;
    if (!this._linesPromise) {
      // A new adapter is built for every send, so the account's line list is
      // shared across adapters for a few minutes instead of being refetched
      // before each message. Adapters with an injected fetch keep their own.
      const shared = this.fetch === globalThis.fetch ? sharedLines.get(this.apiKey) : null;
      if (shared && Date.now() - shared.at < LINES_CACHE_MS) {
        this._linesPromise = shared.promise;
      } else {
        this._linesPromise = this.fetch(`${API_BASE}/lines`, { headers: this._headers() })
          .then(async (res) => {
            const data = await res.json().catch(() => ({}));
            return Array.isArray(data.numbers) ? data.numbers.map((n) => normalizePhone(n)).filter(Boolean) : [];
          })
          .catch(() => []);
        if (this.fetch === globalThis.fetch) {
          const entry = { at: Date.now(), promise: this._linesPromise };
          sharedLines.set(this.apiKey, entry);
          // A failed lookup resolves to []; do not keep serving that.
          entry.promise.then((lines) => {
            if (!lines.length && sharedLines.get(this.apiKey) === entry) sharedLines.delete(this.apiKey);
          });
        }
      }
    }
    const lines = await this._linesPromise;
    if (configured && lines.includes(configured)) return configured;
    if (lines.length === 1) return lines[0];
    return lines.length ? null : configured;
  }

  async send(to, text, mediaUrl = null, { statusCallback = null, preReplyOverride = false } = {}) {
    const number = normalizePhone(to);
    if (!number) throw Object.assign(new Error('Invalid recipient'), { code: 'INVALID_RECIPIENT' });
    if (!this.configured) throw Object.assign(new Error('Sendblue credentials are not configured'), { code: 'SENDBLUE_NOT_CONFIGURED' });
    const payload = { number, content: text };
    const from = await this.resolveFromNumber();
    if (from) payload.from_number = from;
    if (mediaUrl) payload.media_url = mediaUrl;
    if (statusCallback) payload.status_callback = statusCallback;
    if (preReplyOverride) payload.pre_reply_override = true;
    const res = await this.fetch(`${API_BASE}/send-message`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || String(data.status || '').toUpperCase() === 'ERROR') {
      throw Object.assign(new Error(data.error_message || data.message || `Sendblue HTTP ${res.status}`), {
        code: data.error_code ? String(data.error_code) : `HTTP_${res.status}`
      });
    }
    return {
      providerMessageId: data.message_handle || null,
      status: 'sent',
      channel: data.was_downgraded ? 'sms' : 'imessage'
    };
  }

  /**
   * Shared-line plans cannot message a number until that person texts the line.
   * Registers the contact. A 404 means this account does not use that gate.
   */
  async registerForVerification(number) {
    const phone = normalizePhone(number);
    if (!phone || !this.configured) return { ok: false, verified: true, required: false, error: 'not_configured' };
    try {
      const res = await this.fetch(VERIFIED_CONTACTS_URL, {
        method: 'POST',
        headers: this._headers(),
        body: JSON.stringify({ phone_number: phone })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        return { ok: true, verified: true, required: false };
      }
      if (!res.ok || String(data.status || '').toUpperCase() === 'ERROR') {
        return {
          ok: false,
          verified: true,
          required: false,
          error: String(data.message || data.error_message || `HTTP_${res.status}`).slice(0, 200)
        };
      }
      const contact = data.data?.contact || {};
      const line = data.data?.line || {};
      const verified = contact.verified === true || contact.verification_status === 'verified';
      const shared = line.type === 'shared';
      return {
        ok: true,
        verified: shared ? verified : true,
        required: shared && !verified,
        line: normalizePhone(line.phone_number) || null
      };
    } catch (err) {
      return { ok: false, verified: true, required: false, error: String(err?.message || 'network').slice(0, 200) };
    }
  }

  /**
   * Upsert a Sendblue contact. `number` is E.164. A failure here must not
   * block signup; callers log `error` and continue.
   */
  async createContact({ number, firstName = null, lastName = null, email = null, plan = 'free' } = {}) {
    const phone = normalizePhone(number);
    if (!phone) return { ok: false, error: 'invalid_number' };
    if (!this.configured) return { ok: false, error: 'not_configured' };
    const payload = {
      number: phone,
      update_if_exists: true,
      tags: ['kahf', plan === 'pro' ? 'pro' : 'free'],
      custom_variables: {
        Source: 'KAHF signup',
        Plan: plan === 'pro' ? 'Pro' : 'Free'
      }
    };
    if (firstName) payload.first_name = String(firstName).slice(0, 80);
    if (lastName) payload.last_name = String(lastName).slice(0, 80);
    if (email) payload.email = String(email).trim().slice(0, 254);
    const line = await this.resolveFromNumber();
    if (line) payload.sendblue_number = line;
    try {
      const res = await this.fetch(`${API_BASE}/v2/contacts`, {
        method: 'POST',
        headers: this._headers(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || String(data.status || '').toUpperCase() === 'ERROR') {
        return { ok: false, error: String(data.message || data.error_message || `HTTP_${res.status}`).slice(0, 200) };
      }
      return { ok: true, error: null };
    } catch (err) {
      return { ok: false, error: String(err?.message || 'network').slice(0, 200) };
    }
  }
}

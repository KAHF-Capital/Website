// Signed chart payloads. Shared by the server, which builds chart URLs, and the
// edge route that renders them, so it only uses Web Crypto and btoa/atob.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function chartSecret() {
  return process.env.KAIA_CHART_SECRET || process.env.KIMI_PHONE_ENCRYPTION_KEY || process.env.KIMI_CRON_SECRET || process.env.CRON_SECRET || '';
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function encodeChart(data) {
  return toBase64Url(encoder.encode(JSON.stringify(data)));
}

export function decodeChart(payload) {
  try {
    return JSON.parse(decoder.decode(fromBase64Url(payload)));
  } catch {
    return null;
  }
}

/** 32 hex chars of HMAC-SHA256 over the payload. Null when no secret is configured. */
export async function signChart(payload) {
  const secret = chartSecret();
  if (!secret) return null;
  const key = await crypto.subtle.importKey('raw', encoder.encode(`kaia-chart:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyChart(payload, signature) {
  if (!payload || !/^[0-9a-f]{32}$/.test(signature || '')) return false;
  const expected = await signChart(payload);
  if (!expected) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

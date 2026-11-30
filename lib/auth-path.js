// Local-only return paths. Reject protocol-relative and off-site values.
export function safeInternalPath(value, fallback = '/') {
  const path = Array.isArray(value) ? value[0] : value;
  if (typeof path !== 'string') return fallback;
  const trimmed = path.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return fallback;
  return trimmed;
}

export function signupThen(path) {
  return `/signup?redirect=${encodeURIComponent(safeInternalPath(path))}`;
}

export function pricingEntry(user) {
  return user ? '/pricing' : signupThen('/pricing');
}

// Every figure Kaia states should come from a tool result, the user's own
// words, or the context she was given. This lists the ones that don't, so the
// agent can ask the model to fix them once before the reply goes out.
//
// Matching is tolerant on purpose: "$630M" matches 630282815.82, "21%" matches
// 0.2133, and a whole number may be off by one from rounding (28% - 21% = 7
// against a source of 6.19). Dates, times, years, small counts, URLs, and
// tokens like contract tickers are not checked.

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december';
const COMMON = new Set([100, 252, 365]);

function stripUnchecked(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b[A-Z:]*[A-Z]+\d+[A-Z0-9]*\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?\b/gi, ' ')
    .replace(/\b\d{1,2}\s?[ap]\.?m\.?\b/gi, ' ')
    .replace(new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`, 'gi'), ' ')
    .replace(/#\d+/g, ' ')
    .replace(/\bQ[1-4]\b/g, ' ');
}

/** Figures in a reply: value, displayed decimals, and unit. */
export function extractClaims(text) {
  const body = stripUnchecked(text);
  const claims = [];
  const re = /(\$)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s?(%|x\b|[kKmMbB]\b)?/g;
  let m;
  while ((m = re.exec(body))) {
    const raw = m[0].trim();
    const value = Number(`${m[2].replace(/,/g, '')}${m[3] ? `.${m[3]}` : ''}`);
    const decimals = m[3] ? m[3].length : 0;
    const unit = m[4] ? m[4].toLowerCase() : null;
    const dollars = Boolean(m[1]);
    if (!Number.isFinite(value)) continue;
    if (!dollars && !unit && !decimals) {
      if (value <= 12 || COMMON.has(value)) continue;
      if (value >= 1990 && value <= 2100) continue;
    }
    claims.push({ raw, value, decimals, unit });
  }
  return claims;
}

/** Every number that appears in the given strings, as absolute values, sorted. */
export function collectNumbers(sources) {
  const out = [];
  for (const source of sources) {
    const text = typeof source === 'string' ? source : JSON.stringify(source ?? '');
    const re = /-?\d+(?:,\d{3})*(?:\.\d+)?(?:e[+-]?\d+)?/gi;
    let m;
    while ((m = re.exec(text))) {
      const n = Math.abs(Number(m[0].replace(/,/g, '')));
      if (Number.isFinite(n)) out.push(n);
    }
  }
  return out.sort((a, b) => a - b);
}

function anyWithin(sorted, target, tolerance) {
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < target - tolerance) lo = mid + 1;
    else if (sorted[mid] > target + tolerance) hi = mid - 1;
    else return true;
  }
  return false;
}

function candidates(claim) {
  const scale = claim.unit === 'k' ? 1e3 : claim.unit === 'm' ? 1e6 : claim.unit === 'b' ? 1e9 : 1;
  const unitStep = 10 ** -claim.decimals;
  const base = claim.value * scale;
  const tolerance = Math.max(unitStep * scale, Math.abs(base) * 0.015);
  const list = [{ value: base, tolerance }];
  if (claim.unit === '%') list.push({ value: claim.value / 100, tolerance: Math.max(unitStep / 100, (claim.value / 100) * 0.015) });
  return list;
}

/** Raw figures in `reply` with no match in `sources`. */
export function findUngrounded(reply, sources) {
  const claims = extractClaims(reply);
  if (!claims.length) return [];
  const numbers = collectNumbers(sources);
  return [...new Set(claims.filter((claim) => !candidates(claim).some((c) => anyWithin(numbers, Math.abs(c.value), c.tolerance))).map((c) => c.raw))];
}

function addEvidence(out, block) {
  if (block.type === 'text') for (const citation of block.citations || []) out.push(citation.cited_text || '');
  else if (block.type === 'web_search_tool_result') out.push(JSON.stringify(block.content || ''));
}

/**
 * Text that can back a figure: earlier conversation, the user's message, tool
 * results, web citations, and the context block. Kaia's own words from this
 * turn (from `turnStart` on) and the grounding notes do not count.
 */
export function turnSources(messages, { turnStart = 0, context = [], reply = [] } = {}) {
  const out = [...context];
  messages.forEach((message, index) => {
    if (index >= turnStart && message.role === 'assistant') {
      for (const block of message.content || []) addEvidence(out, block);
      return;
    }
    if (typeof message.content === 'string') {
      if (!message.content.startsWith('<grounding_check>')) out.push(message.content);
      return;
    }
    for (const block of message.content || []) {
      if (block.type === 'text') out.push(block.text || '');
      else if (block.type === 'tool_result') out.push(typeof block.content === 'string' ? block.content : JSON.stringify(block.content));
    }
  });
  for (const block of reply) addEvidence(out, block);
  return out;
}

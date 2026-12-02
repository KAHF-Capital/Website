// Entry-date option closes for a hold-to-expiry backtest.
// Each window is priced with a contract that was actually listed: the
// expiration nearest the window's exit date (within a week) and the strike
// nearest that day's stock price. A missing contract or print is omitted so
// the caller can keep today's premium for that window.

const API_BASE_URL = 'https://api.massive.com';
const contractCache = new Map();
const closeCache = new Map();

function apiKey() {
  return process.env.POLYGON_API_KEY || '';
}

export function addIsoDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayGap(a, b) {
  return Math.abs(new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000;
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

function remember(cache, key, promise, max) {
  cache.set(key, promise);
  promise.then((value) => {
    if (value == null || (Array.isArray(value) && !value.length)) cache.delete(key);
  });
  if (cache.size > max) cache.delete(cache.keys().next().value);
  return promise;
}

/** Contracts that expired within a week of `expiration`, strikes within 15% of `spot`. */
export function getListedContracts({ ticker, expiration, spot }) {
  const from = addIsoDays(expiration, -7);
  const to = addIsoDays(expiration, 7);
  const lo = Math.max(0, spot * 0.85).toFixed(2);
  const hi = (spot * 1.15).toFixed(2);
  const key = `${ticker}|${from}|${to}|${lo}|${hi}`;
  if (contractCache.has(key)) return contractCache.get(key);
  const symbol = encodeURIComponent(ticker);
  const base = `${API_BASE_URL}/v3/reference/options/contracts?underlying_ticker=${symbol}&expiration_date.gte=${from}&expiration_date.lte=${to}&strike_price.gte=${lo}&strike_price.lte=${hi}&limit=1000&apiKey=${apiKey()}`;
  const today = new Date().toISOString().slice(0, 10);
  const queries = [getJson(`${base}&expired=true`)];
  if (to >= today) queries.push(getJson(`${base}&expired=false`));
  const promise = Promise.all(queries)
    .then((pages) => pages.flatMap((page) => page?.results || []))
    .catch(() => []);
  return remember(contractCache, key, promise, 500);
}

/** Per expiration, nearest the target first: the strike nearest spot listed for every right needed. */
export function candidateContracts(contracts, rights, expiration, spot) {
  const usable = (contracts || []).filter((c) => c?.ticker && c.strike_price > 0 && c.expiration_date);
  const expirations = [...new Set(usable.map((c) => c.expiration_date))].sort((a, b) => dayGap(a, expiration) - dayGap(b, expiration));
  const out = [];
  for (const exp of expirations) {
    const atExp = usable.filter((c) => c.expiration_date === exp);
    const strikes = [...new Set(atExp.map((c) => c.strike_price))]
      .filter((strike) => rights.every((right) => atExp.some((c) => c.contract_type === right && c.strike_price === strike)))
      .sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot));
    if (!strikes.length) continue;
    const strike = strikes[0];
    out.push({
      expiration: exp,
      strike,
      contracts: rights.map((right) => atExp.find((c) => c.contract_type === right && c.strike_price === strike))
    });
  }
  return out;
}

export function pickContracts(contracts, rights, expiration, spot) {
  return candidateContracts(contracts, rights, expiration, spot)[0] || null;
}

export function getOptionDailyClose(contractTicker, date) {
  const key = `${contractTicker}|${date}`;
  if (closeCache.has(key)) return closeCache.get(key);
  const symbol = encodeURIComponent(contractTicker);
  const promise = getJson(`${API_BASE_URL}/v2/aggs/ticker/${symbol}/range/1/day/${date}/${date}?adjusted=true&sort=asc&limit=1&apiKey=${apiKey()}`)
    .then((data) => {
      const close = data?.results?.[0]?.c;
      return close > 0 ? Number(close) : null;
    })
    .catch(() => null);
  return remember(closeCache, key, promise, 4000);
}

async function mapPool(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
}

export async function historicalEntryPremiums({
  ticker,
  structure,
  windows,
  dte,
  fetchContracts = getListedContracts,
  fetchClose = getOptionDailyClose
}) {
  const rights = structure === 'put' ? ['put'] : structure === 'call' ? ['call'] : ['call', 'put'];
  const jobs = [];
  const seen = new Set();
  for (const window of windows || []) {
    const date = window.endDate;
    const spot = window.endPrice;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !(spot > 0) || seen.has(date)) continue;
    seen.add(date);
    const expiration = /^\d{4}-\d{2}-\d{2}$/.test(window.startDate || '') ? window.startDate : addIsoDays(date, dte);
    jobs.push({ date, spot, expiration });
  }
  const premiums = new Map();
  await mapPool(jobs.slice(0, 120), 8, async (job) => {
    const listed = await fetchContracts({ ticker, expiration: job.expiration, spot: job.spot });
    // A weekly listed after the entry date has no print that day, so try the next expiration.
    for (const pick of candidateContracts(listed, rights, job.expiration, job.spot).slice(0, 4)) {
      const closes = [];
      for (const contract of pick.contracts) {
        const close = await fetchClose(contract.ticker, job.date);
        if (!(close > 0)) break;
        closes.push(close);
      }
      if (closes.length !== pick.contracts.length) continue;
      premiums.set(job.date, {
        premium: Number(closes.reduce((sum, value) => sum + value, 0).toFixed(2)),
        strike: pick.strike,
        expiration: pick.expiration
      });
      return;
    }
  });
  return premiums;
}

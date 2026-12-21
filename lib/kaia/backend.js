// Adapters over KAHF's existing backends. Kaia consumes these as-is: it does
// not modify them and does not decide what counts as a signal.
//
//   Signals      reads/top-reads.json + reads/track-record-reads.json (Vercel Blob,
//                bundled copies locally), filtered with the backend's own
//                publish rules in lib/read-filters.js (same as /api/wins)
//   Prints       lib/scanner-snapshot.js, lib/scanner-history.js
//   Prices       lib/polygon-data-service.js
//   Backtests    lib/options-analysis-service.js (runHistoricalAnalysis, getOptionsQuote)
//   Live marks   lib/reads-live.js (markRead)
//
// Tests replace any adapter with setBackendForTests().

import fs from 'fs';
import path from 'path';
import { getReadsJson } from '../blob-data.js';
import { getScannerSnapshot } from '../scanner-snapshot.js';
import { historicalEntryPremiums } from './historical-premiums.js';
import { getTickerEarnings } from '../benzinga-calendar.js';
import { getHistoryManifest, getScannerDay, getTickerHistory } from '../scanner-history.js';
import { getLastSessionClose, getStockQuote, getOptionQuotes, getMarketContext, getEarnings, getHistoricalStockData, calculatePriceMovements, getOptionsContracts, getOptionsSnapshot, findClosestExpiration } from '../polygon-data-service.js';
import { STRATEGIES, runHistoricalAnalysis, getOptionsQuote, calculateOverlappingMovements } from '../options-analysis-service.js';
import { markRead, structureLabel } from '../reads-live.js';
import { isExcluded } from '../read-filters.js';
import { KAIA_CONFIG } from './kaia.config.js';
import { clockNow } from './runtime.js';

export function signalIdOf(read) {
  const explicit = read?.signal_id || read?.backend_signal_id || read?.id;
  if (explicit) return String(explicit);
  const ticker = String(read?.ticker || '').trim().toUpperCase();
  const date = String(read?.date || '').trim();
  return ticker && date ? `${ticker}__${date}` : null;
}

async function readSignalFile(filename) {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const fromBlob = await getReadsJson(filename).catch(() => null);
    if (fromBlob && Array.isArray(fromBlob.reads)) return { data: fromBlob, source: 'blob' };
  }
  try {
    const local = JSON.parse(fs.readFileSync(path.join(process.cwd(), filename), 'utf8'));
    if (Array.isArray(local.reads)) return { data: local, source: 'local' };
  } catch {
    // Not bundled in this environment.
  }
  return { data: null, source: null };
}

async function loadPublishedSignals() {
  const [latest, history] = await Promise.all([
    readSignalFile(KAIA_CONFIG.signals.latestFile),
    readSignalFile(KAIA_CONFIG.signals.historyFile)
  ]);
  const byId = new Map();
  const rejected = new Map();
  const add = (reads, feed) => {
    for (const read of reads || []) {
      if (!read?.ticker || !read?.date) continue;
      const id = signalIdOf(read);
      if (!id) continue;
      if (isExcluded(read.ticker)) rejected.set(id, 'excluded_ticker');
      else if (!byId.has(id)) byId.set(id, { id, read, feed });
    }
  };
  add(latest.data?.reads, 'latest');
  add(history.data?.reads, 'history');
  return {
    ok: Boolean(latest.data || history.data),
    historyOk: Boolean(history.data),
    source: history.source || latest.source,
    method: history.data?.method || latest.data?.method || null,
    generatedAt: history.data?.generated_at || latest.data?.generated_at || null,
    historySince: history.data?.since || null,
    signals: [...byId.values()],
    rejected: [...rejected.entries()].filter(([id]) => !byId.has(id)).map(([id, reason]) => ({ id, reason }))
  };
}

function printRow(ticker, row) {
  return {
    ticker,
    date: row.date,
    shares: row.total_volume ?? null,
    notional_usd: row.total_value ?? null,
    avg_price: typeof row.avg_price === 'number' ? Number(row.avg_price.toFixed(2)) : null,
    trade_count: row.trade_count ?? null,
    volume_ratio_vs_7d: typeof row.volume_ratio === 'number' ? Number(row.volume_ratio.toFixed(2)) : null
  };
}

function compactPublishedRead(read, rank) {
  const num = (value, digits) => (typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null);
  return {
    rank,
    alert_id: signalIdOf(read),
    ticker: String(read.ticker || '').toUpperCase(),
    date: read.date || null,
    volume_ratio: num(read.volume_ratio, 2),
    notional_usd: typeof read.dark_pool_value === 'number' ? read.dark_pool_value : null,
    avg_price: num(read.dark_pool_avg_price, 2),
    structure: read.structure || null,
    direction: read.direction || null,
    strike: read.strike ?? null,
    expiration: read.expiration || null,
    dte: read.dte ?? null,
    entry_premium: read.entry_premium ?? null,
    hit_rate: typeof read.asof_hit_rate === 'number' ? read.asof_hit_rate : null,
    samples: read.asof_samples ?? null
  };
}

/**
 * Most unusual dark-pool names on one session, from the history index
 * (local data/history-index, or darkpool-history/ in Blob). Ranked by
 * volume ratio. This is the tape, not the gated reads.
 */
async function listUnusualTrades({ date = null, limit = 10 } = {}) {
  const cap = Math.min(10, Math.max(1, parseInt(limit, 10) || 10));
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : null;
  let sessionDate = requested;
  if (!sessionDate) {
    const [manifest, snapshot] = await Promise.all([
      getHistoryManifest().catch(() => null),
      getScannerSnapshot().catch(() => null)
    ]);
    sessionDate = snapshot?.date || manifest?.latestDate || null;
  }
  if (!sessionDate) return { date: null, matched: 0, trades: [], reason: 'No dark pool history' };
  const board = await getScannerDay(sessionDate, { universe: 'signals', limit: cap, offset: 0 });
  if (!board?.available) {
    return { date: sessionDate, requested_date: requested, matched: 0, trades: [], reason: board?.reason || 'No session in the history index' };
  }
  return {
    date: board.date,
    requested_date: requested,
    adjusted_to_prior_session: Boolean(board.adjustedToPriorSession),
    source: board.source || null,
    matched: board.matched ?? null,
    trades: (board.rows || []).map((row, i) => ({
      rank: i + 1,
      ticker: row.ticker,
      volume_ratio: row.volume_ratio == null ? null : Number(Number(row.volume_ratio).toFixed(2)),
      notional_usd: row.total_value ?? null,
      avg_price: typeof row.avg_price === 'number' ? Number(row.avg_price.toFixed(2)) : null,
      shares: row.total_volume ?? null,
      trade_count: row.trade_count ?? null
    }))
  };
}

/** Published reads for one session, most unusual first. These are the names that cleared the backend gates. */
async function listTopReads({ limit = 10, date = null } = {}) {
  const cap = Math.min(10, Math.max(1, parseInt(limit, 10) || 10));
  const feed = await backend().loadPublishedSignals();
  if (!feed?.ok) return { signal_date: null, published: 0, reads: [], reason: 'signal feed unavailable' };
  const reads = feed.signals.map((s) => s.read).filter((r) => r?.ticker && r?.date);
  const signalDate = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : reads.reduce((max, r) => (r.date > max ? r.date : max), '');
  const day = reads
    .filter((r) => r.date === signalDate)
    .sort((a, b) => (b.volume_ratio || 0) - (a.volume_ratio || 0) || (b.asof_hit_rate || 0) - (a.asof_hit_rate || 0));
  return {
    signal_date: signalDate || null,
    published: day.length,
    reads: day.slice(0, cap).map((r, i) => compactPublishedRead(r, i + 1))
  };
}

async function getRecentPrints({ ticker = null, since = null, minNotional = 0, limit = 10 } = {}) {
  if (ticker) {
    const history = await getTickerHistory(ticker);
    let rows = (history.days || []).map((d) => printRow(history.ticker, d));
    if (since) rows = rows.filter((r) => r.date >= since);
    if (minNotional) rows = rows.filter((r) => (r.notional_usd || 0) >= minNotional);
    return { ticker: history.ticker, source: history.source, sessions: rows.slice(-limit).reverse(), granularity: 'session aggregate' };
  }
  const snapshot = await getScannerSnapshot();
  if (!snapshot) return { sessions: [], reason: 'No scanner session available' };
  const rows = (snapshot.tickers || [])
    .filter((t) => (t.total_value || 0) >= (minNotional || 0))
    .sort((a, b) => (b.volume_ratio || 0) - (a.volume_ratio || 0))
    .slice(0, limit)
    .map((t) => printRow(t.ticker, { ...t, date: snapshot.date }));
  return { date: snapshot.date, source: 'scanner-snapshot', sessions: rows, granularity: 'session aggregate' };
}

// The scanner snapshot behind getRecentPrints downloads several daily files on
// a cold start. Share in-flight and recent results so a prefetch started when a
// message arrives is reused by the tool call.
const printsCache = new Map();
const PRINTS_TTL_MS = 60 * 1000;

function cachedRecentPrints(args = {}) {
  const key = JSON.stringify([args.ticker || null, args.since || null, args.minNotional || 0, args.limit || 10]);
  const hit = printsCache.get(key);
  if (hit && Date.now() - hit.at < PRINTS_TTL_MS) return hit.promise;
  const promise = getRecentPrints(args).catch((err) => {
    printsCache.delete(key);
    throw err;
  });
  printsCache.set(key, { at: Date.now(), promise });
  if (printsCache.size > 200) printsCache.delete(printsCache.keys().next().value);
  return promise;
}

async function getPreviousClose(ticker) {
  const session = await getLastSessionClose(ticker);
  return { ticker, price: session.price, basis: session.basis, session_date: session.session_date };
}

async function withMarketContext(ticker, quote) {
  const context = await getMarketContext(ticker).catch((err) => ({ context_error: err.message }));
  if (context.next_earnings?.available === false && process.env.BENZINGA_API_KEY) {
    const earnings = await getTickerEarnings(ticker).catch(() => null);
    if (earnings) context.next_earnings = { available: true, source: 'benzinga', ...earnings };
  }
  return { ...quote, ...context };
}

/** Stock quote without the volatility and calendar lookups, for frequent marks. */
async function quoteStockPrice(ticker) {
  return getStockQuote(ticker);
}

async function quoteStock(ticker) {
  return withMarketContext(ticker, await getStockQuote(ticker));
}

async function quoteOptions(ticker, options) {
  const quote = await getOptionQuotes(ticker, options);
  const enriched = await withMarketContext(ticker, quote);
  const realized = enriched.realized_volatility?.sessions_20 ?? null;
  return {
    ...enriched,
    contracts: (quote.contracts || []).map((contract) => ({
      ...contract,
      realized_volatility_20: realized,
      iv_minus_realized_20: contract.implied_volatility != null && realized != null
        ? Number((contract.implied_volatility - realized).toFixed(4))
        : null
    }))
  };
}

async function getDailyBars(ticker, from, to) {
  return getHistoricalStockData(ticker, from, to);
}

/**
 * The N-day windows that runHistoricalAnalysis scores, rebuilt with the
 * backend's own helpers and constants so Kaia can derive per-window returns.
 * Callers check the result against the backend's totals before using it.
 */
async function getAnalysisWindows({ ticker, daysToExpiration, asOfDate = null }) {
  const MIN_PERIODS = 25;
  const dte = daysToExpiration || 30;
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(asOfDate || '') ? asOfDate : clockNow().toISOString().split('T')[0];
  const endMs = new Date(`${endDate}T12:00:00Z`).getTime();
  const calendarDaysNeeded = Math.max(750, Math.ceil((MIN_PERIODS * dte) / 0.7) + 60);
  const startDate = new Date(endMs - calendarDaysNeeded * 86400000).toISOString().split('T')[0];
  const bars = (await getHistoricalStockData(ticker, startDate, endDate)).filter((bar) => bar.date <= endDate);
  let moves = calculatePriceMovements(bars, dte);
  let overlapping = false;
  if (moves.length < MIN_PERIODS) {
    moves = calculateOverlappingMovements(bars, dte);
    overlapping = true;
  }
  let filtered = moves.filter((m) => Math.abs(m.percentMove) <= 0.5);
  if (filtered.length === 0) filtered = moves;
  return {
    windows: filtered,
    overlapping,
    historyStart: bars[0]?.date || null,
    historyEnd: bars[bars.length - 1]?.date || null
  };
}

// Coarse SIC -> sector map for watchlist sector matching (delivery filter only).
const SIC_SECTORS = [
  ['Real Estate', [[6500, 6599], [6798, 6798]]],
  ['Financials', [[6000, 6799]]],
  ['Utilities', [[4900, 4999]]],
  ['Energy', [[1200, 1399], [2900, 2999], [4610, 4619]]],
  ['Healthcare', [[2830, 2836], [3841, 3851], [5047, 5047], [5122, 5122], [8000, 8099]]],
  ['Communication Services', [[2710, 2799], [4800, 4899], [7810, 7829]]],
  ['Technology', [[3570, 3579], [3600, 3699], [3820, 3829], [7370, 7379]]],
  ['Consumer Staples', [[2000, 2199], [2840, 2844], [5140, 5149], [5400, 5499], [5912, 5912]]],
  ['Consumer Discretionary', [[2300, 2399], [2500, 2599], [3711, 3716], [3940, 3949], [5000, 5999], [7000, 7099], [7900, 7999]]],
  ['Materials', [[1000, 1099], [1400, 1499], [2600, 2699], [2800, 2899], [3200, 3399]]],
  ['Industrials', [[1500, 1799], [3400, 3569], [3580, 3599], [3700, 3799], [3800, 3840], [4000, 4799], [7380, 7389], [8700, 8799]]]
];

export const SECTORS = SIC_SECTORS.map(([name]) => name).sort();

export function sectorFromSic(sicCode) {
  const code = parseInt(sicCode, 10);
  if (!Number.isFinite(code)) return null;
  for (const [name, ranges] of SIC_SECTORS) {
    if (ranges.some(([lo, hi]) => code >= lo && code <= hi)) return name;
  }
  return null;
}

async function quoteOptionLegs({ ticker, expiration, legs }) {
  const contracts = await getOptionsContracts(ticker);
  if (!contracts.length) throw new Error('No options contracts found');
  const exp = findClosestExpiration(contracts, expiration);
  if (!exp) throw new Error('No expiration near that date');
  const listed = contracts.filter((c) => c.expiration_date === exp);
  const resolved = legs.map((leg) => {
    if (leg.right === 'stock') return { ...leg };
    const same = listed.filter((c) => c.contract_type === leg.right);
    if (!same.length) throw new Error(`No ${leg.right} contracts listed on ${exp}`);
    let best = same[0];
    let bestDiff = Infinity;
    for (const contract of same) {
      const diff = Math.abs(contract.strike_price - leg.strike);
      if (diff < bestDiff) {
        best = contract;
        bestDiff = diff;
      }
    }
    return { ...leg, strike: best.strike_price, contract: best.ticker };
  });
  const ids = resolved.map((leg) => leg.contract).filter(Boolean);
  const snap = ids.length ? await getOptionsSnapshot(ticker, ids) : {};
  return {
    expiration: exp,
    legs: resolved.map((leg) => {
      if (leg.right === 'stock') return { right: 'stock', strike: null, quantity: leg.quantity, premium: leg.premium };
      const mark = midOf(snap[leg.contract]);
      if (!mark) throw new Error(`No usable quote for the ${leg.right} at ${leg.strike}`);
      return { right: leg.right, strike: leg.strike, quantity: leg.quantity, premium: mark.price, contract: leg.contract };
    })
  };
}

function midOf(quote) {
  if (quote?.bid > 0 && quote?.ask > 0 && quote.ask >= quote.bid) {
    const mid = (quote.bid + quote.ask) / 2;
    if (quote.ask - quote.bid <= Math.max(0.5, mid * 0.5)) return { price: mid, basis: 'quote mid' };
    return null;
  }
  if (quote?.price > 0 && quote.priceBasis && quote.priceBasis !== 'last trade') {
    return { price: quote.price, basis: quote.priceBasis };
  }
  return null;
}

/** Current mid (or last price without a two-sided quote) per contract ticker. Unpriced contracts are left out. */
async function markContracts(ticker, contractTickers) {
  if (!contractTickers.length) return {};
  const snap = await getOptionsSnapshot(ticker, contractTickers);
  const out = {};
  for (const id of contractTickers) {
    const mark = midOf(snap[id]);
    if (mark) out[id] = { ...mark, bid: snap[id].bid || null, ask: snap[id].ask || null };
  }
  return out;
}

/** Resolve each option leg to a listed contract (its own expiration) and price it at the mid. */
async function quoteTradeLegs({ ticker, legs }) {
  const contracts = await getOptionsContracts(ticker);
  if (!contracts.length) throw new Error(`No options are listed for $${ticker}`);
  const resolved = legs.map((leg) => {
    const exp = findClosestExpiration(contracts, leg.expiration);
    if (!exp) throw new Error(`No ${ticker} expiration near ${leg.expiration}`);
    const same = contracts.filter((c) => c.expiration_date === exp && c.contract_type === leg.right);
    if (!same.length) throw new Error(`No ${leg.right}s listed on ${exp}`);
    const best = same.reduce((a, c) => (Math.abs(c.strike_price - leg.strike) < Math.abs(a.strike_price - leg.strike) ? c : a));
    return { ...leg, expiration: exp, strike: best.strike_price, contract: best.ticker };
  });
  const marks = await markContracts(ticker, resolved.map((leg) => leg.contract));
  return resolved.map((leg) => {
    const mark = marks[leg.contract];
    if (!mark) throw new Error(`No quote for the ${leg.strike} ${leg.right} expiring ${leg.expiration}`);
    return { ...leg, mid: Number(mark.price.toFixed(2)), basis: mark.basis, bid: mark.bid, ask: mark.ask };
  });
}

/** Regular-session close on `date`, or the last close before it. */
async function closeOn(ticker, date) {
  const from = new Date(new Date(`${date}T12:00:00Z`).getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const bars = await getHistoricalStockData(ticker, from, date).catch(() => []);
  const last = bars.filter((b) => b.date <= date && b.close > 0).at(-1);
  return last ? { date: last.date, close: last.close } : null;
}

async function getTickerSector(ticker) {
  if (!process.env.POLYGON_API_KEY) return null;
  const res = await fetch(`https://api.massive.com/v3/reference/tickers/${encodeURIComponent(ticker)}?apiKey=${process.env.POLYGON_API_KEY}`);
  if (!res.ok) return null;
  const data = await res.json();
  const sic = data?.results?.sic_code;
  return { sector: sectorFromSic(sic), sic_code: sic || null, sic_description: data?.results?.sic_description || null };
}

const defaultAdapters = {
  structures: STRATEGIES,
  structureLabel,
  loadPublishedSignals,
  getRecentPrints: cachedRecentPrints,
  listTopReads,
  listUnusualTrades,
  getPreviousClose,
  quoteStock,
  quoteStockPrice,
  quoteOptions,
  getEarnings,
  getDailyBars,
  getLiveOptionQuote: (ticker, expiration, structure, options) => getOptionsQuote(ticker, expiration, structure, options),
  quoteOptionLegs,
  quoteTradeLegs,
  markContracts,
  closeOn,
  runStructureBacktest: (config) => runHistoricalAnalysis(config),
  getAnalysisWindows,
  historicalEntryPremiums,
  markSignal: (read) => markRead(read),
  getTickerSector
};

let overrides = null;

export function backend() {
  return overrides ? { ...defaultAdapters, ...overrides } : defaultAdapters;
}

export function setBackendForTests(partial) {
  overrides = partial;
}

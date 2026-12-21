/**
 * Polygon/Massive Data Service
 * Fetches real options and historical stock data from Massive.com API (formerly Polygon.io)
 * NO ESTIMATIONS - ONLY REAL MARKET DATA
 */

const POLYGON_API_KEY = process.env.POLYGON_API_KEY;
const API_BASE_URL = 'https://api.massive.com';

/**
 * Get current stock price from Massive.com using last trade
 * @param {string} ticker - Stock ticker symbol
 * @returns {Promise<number>} - Current stock price
 */
/** Massive mixes seconds, milliseconds, and nanoseconds across endpoints. */
function epochMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 1e17) return Math.floor(n / 1e6);
  if (n > 1e14) return Math.floor(n / 1e3);
  if (n > 1e11) return n;
  return n * 1000;
}

const ET_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

function sessionDate(value) {
  const ms = epochMs(value);
  return ms === null ? null : ET_DATE.format(new Date(ms));
}

/** 'regular' 9:30-16:00 ET on a weekday, 'after' later that weekday, otherwise 'closed'. */
export function marketPhase(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return 'closed';
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  if (minutes < 570) return 'closed';
  return minutes < 960 ? 'regular' : 'after';
}

function ymd(date) {
  return date.toISOString().slice(0, 10);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) return { ok: false, status: response.status, data: null };
  return { ok: true, status: response.status, data: await response.json() };
}

/**
 * Most recent daily close. `/prev` is the last trading session, including
 * Friday when the request runs on a weekend. A short daily lookback covers
 * a `/prev` response that is empty because the calendar day before today
 * did not trade.
 */
export async function getLastSessionClose(ticker) {
  const symbol = encodeURIComponent(ticker);
  const prev = await fetchJson(
    `${API_BASE_URL}/v2/aggs/ticker/${symbol}/prev?adjusted=true&apiKey=${POLYGON_API_KEY}`
  );
  const prevBar = prev.data?.results?.[0];
  if (prevBar?.c > 0) {
    return { price: prevBar.c, session_date: sessionDate(prevBar.t), basis: 'previous session close' };
  }

  const end = new Date();
  const start = new Date(end.getTime() - 10 * 86400000);
  const range = await fetchJson(
    `${API_BASE_URL}/v2/aggs/ticker/${symbol}/range/1/day/${ymd(start)}/${ymd(end)}?adjusted=true&sort=asc&limit=20&apiKey=${POLYGON_API_KEY}`
  );
  const last = [...(range.data?.results || [])].reverse().find((bar) => bar.c > 0);
  if (!last) {
    throw new Error(prev.ok ? 'Invalid stock price data' : `Failed to fetch stock price: ${prev.status}`);
  }
  return { price: last.c, session_date: sessionDate(last.t), basis: 'previous session close' };
}

export async function getCurrentStockPrice(ticker) {
  try {
    const session = await getLastSessionClose(ticker);
    return session.price;
  } catch (error) {
    console.error(`Error fetching stock price for ${ticker}:`, error);
    throw error;
  }
}

/**
 * Live stock quote from Massive. Last trade, then bid/ask mid, then the
 * session close, then the previous session close.
 */
export async function getStockQuote(ticker) {
  const symbol = encodeURIComponent(ticker);
  const snap = await fetchJson(
    `${API_BASE_URL}/v2/snapshot/locale/us/markets/stocks/tickers/${symbol}?apiKey=${POLYGON_API_KEY}`
  );
  const row = snap.data?.ticker || {};
  const trade = positiveNumber(row.lastTrade?.p, row.lastTrade?.price);
  const bid = positiveNumber(row.lastQuote?.p, row.lastQuote?.bid);
  const ask = positiveNumber(row.lastQuote?.P, row.lastQuote?.ask);
  const mid = bid > 0 && ask > 0 ? (bid + ask) / 2 : 0;
  const dayClose = positiveNumber(row.day?.c, row.day?.close);
  const prevClose = positiveNumber(row.prevDay?.c, row.prevDay?.close);
  const phase = marketPhase();
  let price = 0;
  let basis = null;
  let session_date = null;
  if (phase === 'regular' && trade > 0) {
    price = trade;
    basis = 'last trade';
    session_date = sessionDate(row.lastTrade?.t);
  } else if (phase === 'regular' && mid > 0) {
    price = mid;
    basis = 'quote mid';
    session_date = sessionDate(row.lastQuote?.t);
  } else if (phase === 'after' && dayClose > 0) {
    price = dayClose;
    basis = 'session close';
    session_date = sessionDate(row.updated);
  }
  const reference = price > 0 ? price : prevClose;
  const extended = phase !== 'regular' && trade > 0 && Math.abs(trade - reference) >= 0.01 ? Number(trade.toFixed(2)) : null;
  if (!(price > 0)) {
    const session = await getLastSessionClose(ticker);
    return {
      ticker: String(ticker).toUpperCase(),
      price: session.price,
      basis: session.basis,
      session_date: session.session_date,
      bid: null,
      ask: null,
      change_pct: null,
      extended_hours_price: extended,
      source: 'massive'
    };
  }
  return {
    ticker: String(ticker).toUpperCase(),
    price: Number(price.toFixed(2)),
    basis,
    session_date,
    bid: bid > 0 ? Number(bid.toFixed(2)) : null,
    ask: ask > 0 ? Number(ask.toFixed(2)) : null,
    change_pct: typeof row.todaysChangePerc === 'number' ? Number(row.todaysChangePerc.toFixed(2)) : null,
    extended_hours_price: extended,
    source: 'massive'
  };
}

/**
 * Get historical stock data from Massive.com
 * @param {string} ticker - Stock ticker symbol
 * @param {string} from - Start date (YYYY-MM-DD)
 * @param {string} to - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} - Historical price data
 */
export async function getHistoricalStockData(ticker, from, to) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/v2/aggs/ticker/${ticker}/range/1/day/${from}/${to}?adjusted=true&sort=asc&apiKey=${POLYGON_API_KEY}`
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch historical data: ${response.status}`);
    }

    const data = await response.json();
    const results = data.results || [];

    if (results.length === 0) {
      throw new Error('No historical data available');
    }

    // Convert to our format
    return results.map(day => ({
      date: new Date(day.t).toISOString().split('T')[0],
      open: day.o,
      high: day.h,
      low: day.l,
      close: day.c,
      volume: day.v
    })).sort((a, b) => new Date(a.date) - new Date(b.date));

  } catch (error) {
    console.error(`Error fetching historical data for ${ticker}:`, error);
    throw error;
  }
}

/**
 * Get available options contracts for a ticker
 * @param {string} ticker - Stock ticker symbol
 * @returns {Promise<Array>} - Available options contracts
 */
export async function getOptionsContracts(ticker, { from = null, to = null } = {}) {
  try {
    let allResults = [];
    const params = new URLSearchParams({
      underlying_ticker: ticker,
      expired: 'false',
      limit: '1000',
      apiKey: POLYGON_API_KEY
    });
    if (from) params.set('expiration_date.gte', from);
    if (to) params.set('expiration_date.lte', to);
    let url = `${API_BASE_URL}/v3/reference/options/contracts?${params}`;
    const maxPages = from || to ? 10 : 40;
    let page = 0;

    while (url && page < maxPages) {
      const response = await fetch(url);

      if (!response.ok) {
        throw new Error(`Failed to fetch options contracts: ${response.status}`);
      }

      const data = await response.json();
      const results = data.results || [];
      allResults = allResults.concat(results);

      // Polygon returns next_url for pagination
      url = data.next_url ? `${data.next_url}&apiKey=${POLYGON_API_KEY}` : null;
      page++;
    }

    return allResults;

  } catch (error) {
    console.error(`Error fetching options contracts for ${ticker}:`, error);
    throw error;
  }
}

function positiveNumber(...values) {
  return values.find((value) => typeof value === 'number' && value > 0) || 0;
}

/** A two-sided mid when the market is tight. A last trade only if it sits inside that market. */
function priceFromOptionSnapshot(option) {
  const trade = positiveNumber(option.last_trade?.p, option.last_trade?.price);
  const bid = positiveNumber(option.last_quote?.b, option.last_quote?.bid);
  const ask = positiveNumber(option.last_quote?.a, option.last_quote?.ask);
  const twoSided = bid > 0 && ask > 0 && ask >= bid;
  const mid = twoSided ? (bid + ask) / 2 : 0;
  const spread = twoSided ? ask - bid : 0;
  const tight = twoSided && spread <= Math.max(0.5, mid * 0.5);
  const midpoint = positiveNumber(option.last_quote?.midpoint);
  const sessionClose = positiveNumber(option.day?.c, option.day?.close);
  const previousClose = positiveNumber(
    option.prevDay?.c,
    option.prev_day?.c,
    option.day?.previous_close
  );
  const tradeInside = tight && trade >= bid && trade <= ask;
  const price = tight ? mid : positiveNumber(tradeInside ? trade : 0, midpoint && tight ? midpoint : 0, sessionClose, previousClose);
  let priceBasis = null;
  if (tight && price > 0) priceBasis = 'quote mid';
  else if (price > 0 && price === trade) priceBasis = 'last trade';
  else if (price > 0 && price === sessionClose) priceBasis = 'session close';
  else if (price > 0) priceBasis = 'previous session close';
  return { price, bid, ask, priceBasis };
}

/**
 * Drop a quote a person should not trade off: crossed or one-sided markets,
 * a price outside what the strike and the stock allow, and greeks that cannot
 * be right. A tight two-sided market is quoted at the mid.
 */
export function sanitizeOptionQuote(contract, { underlyingPrice = null, regularSession = false } = {}) {
  const bid = contract.bid > 0 ? contract.bid : null;
  const ask = contract.ask > 0 ? contract.ask : null;
  const problems = [];
  let price = contract.price > 0 ? contract.price : null;
  let basis = contract.basis || null;
  const twoSided = bid != null && ask != null && ask >= bid;
  if (bid != null && ask != null && ask < bid) problems.push('bid is above the ask');
  if (twoSided) {
    const mid = (bid + ask) / 2;
    const spread = ask - bid;
    if (spread > Math.max(0.5, mid * 0.5)) problems.push('bid and ask are too far apart to quote');
    else {
      price = Number(mid.toFixed(2));
      basis = 'quote mid';
    }
  } else if (regularSession) {
    problems.push('no two-sided market');
  }
  const spot = underlyingPrice > 0 ? underlyingPrice : null;
  const strike = contract.strike > 0 ? contract.strike : null;
  if (price > 0 && spot && strike) {
    if (contract.right === 'call' && price > spot * 1.02) problems.push('call price is above the stock price');
    if (contract.right === 'put' && price > strike * 1.02) problems.push('put price is above the strike');
    const intrinsic = contract.right === 'call' ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
    const slack = Math.max(0.35, spot * 0.02);
    if (intrinsic > slack && price + slack < intrinsic) problems.push('price is below intrinsic value');
  } else if (!(price > 0)) {
    problems.push('no usable price');
  }
  let implied = contract.implied_volatility;
  let delta = contract.delta;
  let gamma = contract.gamma;
  let theta = contract.theta;
  let vega = contract.vega;
  const deltaBad = delta != null && (
    (contract.right === 'call' && (delta < -0.05 || delta > 1.05))
    || (contract.right === 'put' && (delta > 0.05 || delta < -1.05))
  );
  if ((implied != null && (implied < 0.01 || implied > 3)) || deltaBad) {
    implied = null;
    delta = null;
    gamma = null;
    theta = null;
    vega = null;
  }
  const quoteOk = problems.length === 0 && price > 0;
  return {
    ...contract,
    bid,
    ask,
    price: quoteOk ? price : null,
    basis: quoteOk ? basis : null,
    implied_volatility: implied,
    delta,
    gamma,
    theta,
    vega,
    quote_ok: quoteOk,
    quote_problem: quoteOk ? null : problems[0]
  };
}

async function getOptionPreviousDayClose(contractTicker) {
  try {
    const symbol = encodeURIComponent(contractTicker);
    const prev = await fetchJson(
      `${API_BASE_URL}/v2/aggs/ticker/${symbol}/prev?adjusted=true&apiKey=${POLYGON_API_KEY}`
    );
    const prevClose = prev.data?.results?.[0]?.c;
    if (prevClose > 0) return prevClose;

    const end = new Date();
    const start = new Date(end.getTime() - 10 * 86400000);
    const range = await fetchJson(
      `${API_BASE_URL}/v2/aggs/ticker/${symbol}/range/1/day/${ymd(start)}/${ymd(end)}?adjusted=true&sort=asc&limit=20&apiKey=${POLYGON_API_KEY}`
    );
    const last = [...(range.data?.results || [])].reverse().find((bar) => bar.c > 0);
    return last?.c || 0;
  } catch (error) {
    console.error(`Error fetching previous day close for ${contractTicker}:`, error);
    return 0;
  }
}

/**
 * Get options snapshot data for specific contracts using the new Massive.com endpoint
 * Uses /v3/snapshot/options/{underlyingAsset} which returns all options for the underlying asset
 * Falls back to previous day close price if real-time pricing is not available
 * @param {string} ticker - Stock ticker symbol
 * @param {Array} contractTickers - Array of option contract tickers to find
 * @returns {Promise<Object>} - Options snapshot data keyed by contract ticker
 */
export async function getOptionsSnapshot(ticker, contractTickers) {
  const snapshotData = {};

  contractTickers.forEach(contractTicker => {
    snapshotData[contractTicker] = {
      price: 0,
      bid: 0,
      ask: 0,
      volume: 0,
      openInterest: 0,
      impliedVolatility: 0,
      greeks: null
    };
  });

  // Fetch each contract individually for precise pricing
  const fetchPromises = contractTickers.map(async (contractTicker) => {
    try {
      const response = await fetch(
        `${API_BASE_URL}/v3/snapshot/options/${ticker}/${contractTicker}?apiKey=${POLYGON_API_KEY}`
      );

      if (!response.ok) {
        console.warn(`Snapshot not available for ${contractTicker} (${response.status}), trying prev close`);
        const closePrice = await getOptionPreviousDayClose(contractTicker);
        if (closePrice > 0) {
          snapshotData[contractTicker].price = closePrice;
          snapshotData[contractTicker].priceBasis = 'previous session close';
        }
        return;
      }

      const data = await response.json();
      const option = data.results;

      if (!option) {
        const closePrice = await getOptionPreviousDayClose(contractTicker);
        if (closePrice > 0) {
          snapshotData[contractTicker].price = closePrice;
          snapshotData[contractTicker].priceBasis = 'previous session close';
        }
        return;
      }

      const priced = priceFromOptionSnapshot(option);
      snapshotData[contractTicker] = {
        price: priced.price,
        priceBasis: priced.priceBasis,
        bid: priced.bid,
        ask: priced.ask,
        volume: option.day?.v || option.day?.volume || 0,
        openInterest: option.open_interest || 0,
        impliedVolatility: option.implied_volatility || 0,
        greeks: option.greeks || null
      };

      // Weekend and after-hours snapshots often have no trade and no bid/ask.
      // The daily close is still a real Massive price.
      if (snapshotData[contractTicker].price === 0) {
        const closePrice = await getOptionPreviousDayClose(contractTicker);
        if (closePrice > 0) {
          snapshotData[contractTicker].price = closePrice;
          snapshotData[contractTicker].priceBasis = 'previous session close';
          console.log(`Using prev close for ${contractTicker}: $${closePrice}`);
        }
      }
    } catch (error) {
      console.error(`Error fetching snapshot for ${contractTicker}:`, error.message);
      const closePrice = await getOptionPreviousDayClose(contractTicker);
      if (closePrice > 0) {
        snapshotData[contractTicker].price = closePrice;
        snapshotData[contractTicker].priceBasis = 'previous session close';
      }
    }
  });

  await Promise.all(fetchPromises);
  return snapshotData;
}


/**
 * Find closest expiration date to requested date
 * @param {Array} contracts - Array of options contracts
 * @param {string} requestedDate - Requested expiration date (YYYY-MM-DD)
 * @returns {string} - Closest expiration date
 */
export function findClosestExpiration(contracts, requestedDate) {
  const requested = new Date(requestedDate);
  let closestDate = null;
  let minDiff = Infinity;

  for (const contract of contracts) {
    if (contract.expiration_date) {
      const contractDate = new Date(contract.expiration_date);
      const diff = Math.abs(contractDate - requested);
      if (diff < minDiff) {
        minDiff = diff;
        closestDate = contract.expiration_date;
      }
    }
  }

  return closestDate;
}

/**
 * Find ATM strike price closest to current price
 * @param {Array} contracts - Array of options contracts
 * @param {number} currentPrice - Current stock price
 * @param {string} contractType - 'call' or 'put'
 * @returns {number} - Closest ATM strike price
 */
export function findATMStrike(contracts, currentPrice, contractType) {
  const filteredContracts = contracts.filter(c => c.contract_type === contractType);
  
  if (filteredContracts.length === 0) return null;

  let closestStrike = null;
  let minDiff = Infinity;

  for (const contract of filteredContracts) {
    const diff = Math.abs(contract.strike_price - currentPrice);
    if (diff < minDiff) {
      minDiff = diff;
      closestStrike = contract.strike_price;
    }
  }

  return closestStrike;
}

function greek(greeks, name) {
  const value = greeks?.[name];
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(4)) : null;
}

/**
 * One call and/or put from Massive, at the requested strike or the strike
 * nearest the underlying, plus the listed strikes on either side.
 * Expiration is the listed date nearest the request.
 */
export function strikeLadder(contracts, type, targetStrike, wings = 2) {
  const same = contracts
    .filter((c) => c.contract_type === type && c.strike_price > 0)
    .sort((a, b) => a.strike_price - b.strike_price);
  if (!same.length || !(targetStrike > 0)) return [];
  let index = 0;
  let diff = Infinity;
  same.forEach((contract, i) => {
    const gap = Math.abs(contract.strike_price - targetStrike);
    if (gap < diff) {
      diff = gap;
      index = i;
    }
  });
  const span = Math.max(0, Math.min(3, Number(wings) || 0));
  return same.slice(Math.max(0, index - span), Math.min(same.length, index + span + 1)).map((contract, offset, list) => ({
    ...contract,
    center: list.length ? contract.strike_price === same[index].strike_price : false
  }));
}

export async function getOptionQuotes(ticker, { expiration = null, daysToExpiration = 30, strike = null, right = 'both', wings = 2 } = {}) {
  const stock = await getStockQuote(ticker);
  const target = /^\d{4}-\d{2}-\d{2}$/.test(expiration || '')
    ? expiration
    : new Date(Date.now() + Math.max(1, daysToExpiration) * 86400000).toISOString().slice(0, 10);
  const windowStart = new Date(`${target}T12:00:00Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - 21);
  const windowEnd = new Date(`${target}T12:00:00Z`);
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 21);
  let contracts = await getOptionsContracts(ticker, {
    from: windowStart.toISOString().slice(0, 10),
    to: windowEnd.toISOString().slice(0, 10)
  });
  if (!contracts.length) contracts = await getOptionsContracts(ticker);
  if (!contracts.length) throw new Error('No options contracts found');
  const exp = findClosestExpiration(contracts, target);
  if (!exp) throw new Error('No expiration near that date');
  const listed = contracts.filter((c) => c.expiration_date === exp);
  const rights = right === 'call' || right === 'put' ? [right] : ['call', 'put'];
  const targetStrike = strike > 0 ? strike : stock.price;
  const chosen = rights.flatMap((type) => strikeLadder(listed, type, targetStrike, wings));
  if (!chosen.length) throw new Error('No contracts at that expiration');
  const snap = await getOptionsSnapshot(ticker, chosen.map((c) => c.ticker));
  const days = Math.max(0, Math.round((new Date(`${exp}T00:00:00Z`).getTime() - Date.now()) / 86400000));
  return {
    ticker: String(ticker).toUpperCase(),
    underlying: { price: stock.price, basis: stock.basis, session_date: stock.session_date },
    expiration: exp,
    days_to_expiration: days,
    source: 'massive',
    contracts: chosen.map((contract) => {
      const quote = snap[contract.ticker] || {};
      return sanitizeOptionQuote({
        right: contract.contract_type,
        strike: contract.strike_price,
        center: Boolean(contract.center),
        bid: quote.bid > 0 ? Number(quote.bid.toFixed(2)) : null,
        ask: quote.ask > 0 ? Number(quote.ask.toFixed(2)) : null,
        price: quote.price > 0 ? Number(quote.price.toFixed(2)) : null,
        basis: quote.priceBasis || null,
        implied_volatility: quote.impliedVolatility > 0 ? Number(quote.impliedVolatility.toFixed(4)) : null,
        open_interest: quote.openInterest || null,
        volume: quote.volume || null,
        delta: greek(quote.greeks, 'delta'),
        gamma: greek(quote.greeks, 'gamma'),
        theta: greek(quote.greeks, 'theta'),
        vega: greek(quote.greeks, 'vega')
      }, { underlyingPrice: stock.price, regularSession: marketPhase() === 'regular' });
    })
  };
}

function marketToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

/** Close-to-close realized volatility, annualized with sqrt(252). Null without enough sessions. */
export function realizedVolatility(closes, sessions) {
  const need = sessions + 1;
  if (!Array.isArray(closes) || closes.length < need || sessions < 2) return null;
  const slice = closes.slice(-need);
  const logs = [];
  for (let i = 1; i < slice.length; i += 1) {
    if (slice[i - 1] > 0 && slice[i] > 0) logs.push(Math.log(slice[i] / slice[i - 1]));
  }
  if (logs.length < sessions) return null;
  const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  const variance = logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (logs.length - 1);
  return Number((Math.sqrt(variance) * Math.sqrt(252)).toFixed(4));
}

function upcoming(rows, field, today) {
  return rows
    .filter((row) => typeof row?.[field] === 'string' && row[field] >= today)
    .sort((a, b) => (a[field] < b[field] ? -1 : 1))[0] || null;
}

function addIsoDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 00:00:00 is Benzinga's placeholder for an unknown report time. */
export function earningsTiming(time) {
  if (!time || time === '00:00:00') return null;
  const [hour, minute] = String(time).split(':').map(Number);
  if (!Number.isFinite(hour)) return null;
  const minutes = hour * 60 + (Number.isFinite(minute) ? minute : 0);
  if (minutes < 9 * 60 + 30) return 'before open';
  if (minutes >= 16 * 60) return 'after close';
  return 'during session';
}

/** One Benzinga earnings row from Massive `/benzinga/v1/earnings`. */
export function mapEarningsRow(row) {
  if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null;
  return {
    ticker: row.ticker || null,
    company_name: row.company_name || null,
    date: row.date,
    time: row.time && row.time !== '00:00:00' ? row.time : null,
    timing: earningsTiming(row.time),
    date_status: row.date_status === 'confirmed' || row.date_status === 'projected' ? row.date_status : null,
    fiscal_period: row.fiscal_period || null,
    fiscal_year: finiteNumber(row.fiscal_year),
    importance: finiteNumber(row.importance),
    currency: row.currency || null,
    eps_method: row.eps_method || null,
    estimated_eps: finiteNumber(row.estimated_eps),
    actual_eps: finiteNumber(row.actual_eps),
    previous_eps: finiteNumber(row.previous_eps),
    eps_surprise: finiteNumber(row.eps_surprise),
    eps_surprise_percent: finiteNumber(row.eps_surprise_percent),
    revenue_method: row.revenue_method || null,
    estimated_revenue: finiteNumber(row.estimated_revenue),
    actual_revenue: finiteNumber(row.actual_revenue),
    previous_revenue: finiteNumber(row.previous_revenue),
    revenue_surprise: finiteNumber(row.revenue_surprise),
    revenue_surprise_percent: finiteNumber(row.revenue_surprise_percent)
  };
}

/** Split a dated window into the next announcements and the quarters already reported. */
export function selectEarnings(events, { asOf, from = null, to = null, recent = 4, upcoming = 2 } = {}) {
  const rows = (events || [])
    .filter((row) => row?.date && (!from || row.date >= from) && (!to || row.date <= to))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const upcomingCount = Number(upcoming) > 0 ? Number(upcoming) : 0;
  const recentCount = Number(recent) > 0 ? Number(recent) : 0;
  return {
    upcoming: upcomingCount ? rows.filter((row) => row.date >= asOf).slice(0, upcomingCount) : [],
    recent: recentCount ? rows.filter((row) => row.date < asOf).slice(-recentCount) : []
  };
}

const TICKER_RE = /^[A-Z0-9][A-Z0-9.\-]{0,9}$/;

/**
 * Benzinga Earnings on Massive. Pass tickers for one or more symbols, or omit
 * them with a date window for the calendar. `eps_surprise_percent` is a
 * decimal (0.05 is a 5% beat).
 */
export async function listEarnings({ tickers = null, from = null, to = null, limit = 50 } = {}) {
  if (!POLYGON_API_KEY) return { available: false, reason: 'not configured', events: [] };
  const symbols = [...new Set((Array.isArray(tickers) ? tickers : tickers ? [tickers] : [])
    .map((value) => String(value || '').trim().toUpperCase())
    .filter((value) => TICKER_RE.test(value)))];
  if (tickers != null && symbols.length === 0) return { available: false, reason: 'invalid ticker', events: [] };

  const params = new URLSearchParams();
  if (symbols.length === 1) params.set('ticker', symbols[0]);
  else if (symbols.length > 1) params.set('ticker.any_of', symbols.join(','));
  if (from) params.set('date.gte', from);
  if (to) params.set('date.lte', to);
  params.set('sort', 'date.asc');
  params.set('limit', String(Math.min(Math.max(Number(limit) || 50, 1), 1000)));
  params.set('apiKey', POLYGON_API_KEY);

  const res = await fetchJson(`${API_BASE_URL}/benzinga/v1/earnings?${params}`);
  if (!res.ok) return { available: false, reason: `earnings HTTP ${res.status}`, events: [] };
  return {
    available: true,
    source: 'massive-benzinga',
    events: (res.data?.results || []).map(mapEarningsRow).filter(Boolean)
  };
}

/** Upcoming announcements and recent reported quarters for one ticker. */
export async function getEarnings({ ticker, from = null, to = null, recent = 4, upcoming = 2, asOf = null } = {}) {
  const symbol = String(ticker || '').trim().toUpperCase();
  const today = asOf || marketToday();
  const start = from || addIsoDays(today, -500);
  const end = to || addIsoDays(today, 200);
  const listed = await listEarnings({ tickers: [symbol], from: start, to: end, limit: 50 });
  if (!listed.available) return { ...listed, ticker: symbol || null, as_of: today, upcoming: [], recent: [] };
  return {
    available: true,
    source: 'massive-benzinga',
    ticker: symbol,
    as_of: today,
    ...selectEarnings(listed.events, { asOf: today, from: start, to: end, recent, upcoming })
  };
}

async function getNextEarnings(ticker, today) {
  const report = await getEarnings({ ticker, from: today, to: addIsoDays(today, 200), recent: 0, upcoming: 1, asOf: today });
  if (!report.available) return { available: false, reason: report.reason };
  const row = report.upcoming[0];
  if (!row) return { available: true, source: 'massive-benzinga', date: null };
  return {
    available: true,
    source: 'massive-benzinga',
    date: row.date,
    timing: row.timing,
    date_status: row.date_status,
    fiscal_period: row.fiscal_period,
    fiscal_year: row.fiscal_year,
    estimated_eps: row.estimated_eps,
    estimated_revenue: row.estimated_revenue,
    importance: row.importance
  };
}

async function getNextDividend(ticker, today) {
  const symbol = encodeURIComponent(ticker);
  const res = await fetchJson(
    `${API_BASE_URL}/v3/reference/dividends?ticker=${symbol}&ex_dividend_date.gte=${today}&sort=ex_dividend_date&order=asc&limit=5&apiKey=${POLYGON_API_KEY}`
  );
  if (!res.ok) return { available: false, reason: `dividends HTTP ${res.status}` };
  const row = upcoming(res.data?.results || [], 'ex_dividend_date', today);
  if (!row) return { available: true, ex_date: null };
  return {
    available: true,
    ex_date: row.ex_dividend_date,
    cash_amount: typeof row.cash_amount === 'number' ? row.cash_amount : null,
    pay_date: row.pay_date || null,
    frequency: row.frequency == null ? null : row.frequency
  };
}

/** Realized vol from daily closes, plus the next earnings date and ex-dividend date. */
export async function getMarketContext(ticker) {
  const today = marketToday();
  const start = new Date(Date.now() - 140 * 86400000).toISOString().slice(0, 10);
  const [bars, earnings, dividend] = await Promise.all([
    getHistoricalStockData(ticker, start, today).catch(() => []),
    getNextEarnings(ticker, today).catch((err) => ({ available: false, reason: err.message })),
    getNextDividend(ticker, today).catch((err) => ({ available: false, reason: err.message }))
  ]);
  const closes = (bars || []).map((bar) => bar.close).filter((close) => close > 0);
  return {
    realized_volatility: {
      sessions_20: realizedVolatility(closes, 20),
      sessions_60: realizedVolatility(closes, 60),
      method: 'close-to-close, annualized with sqrt(252)'
    },
    next_earnings: earnings,
    next_ex_dividend: dividend
  };
}

/**
 * Calculate historical price movements for analysis using non-overlapping backward-looking intervals
 * For DTE=18: compares Nov 2 vs Oct 14, then Oct 14 vs Sep 24, etc.
 * Each interval is exactly DTE trading days long, going backward in time
 * @param {Array} historicalData - Historical price data (should be trading days only)
 * @param {number} daysToExpiration - Days to expiration (DTE)
 * @returns {Array} - Price movements for each non-overlapping time interval
 */
export function calculatePriceMovements(historicalData, daysToExpiration) {
  const movements = [];
  
  if (!historicalData || historicalData.length === 0 || daysToExpiration <= 0) {
    return movements;
  }

  // Ensure data is sorted by date (most recent first)
  const sortedData = [...historicalData].sort((a, b) => new Date(b.date) - new Date(a.date));
  
  // Use up to 200 non-overlapping intervals
  const maxPeriods = 200;
  
  // Need at least DTE+1 data points for one interval
  if (sortedData.length < daysToExpiration + 1) {
    return movements;
  }
  
  // Start from the most recent date and work backward in non-overlapping intervals
  let currentIndex = 0;
  let periodCount = 0;
  
  while (currentIndex + daysToExpiration < sortedData.length && periodCount < maxPeriods) {
    const startData = sortedData[currentIndex];
    const endData = sortedData[currentIndex + daysToExpiration];
    
    if (startData.close > 0 && endData.close > 0) {
      // Calculate percent move: (current_price - past_price) / past_price
      // This tells us how much the price changed from the past to now
      const percentMove = (startData.close - endData.close) / endData.close;
      
      movements.push({
        startDate: startData.date,      // More recent date (e.g., Nov 2)
        endDate: endData.date,           // DTE days earlier (e.g., Oct 14)
        startPrice: startData.close,     // Price on start date
        endPrice: endData.close,         // Price on end date
        percentMove
      });
      
      // Move to the next interval: the end date of this interval becomes the start of the next
      // So we jump forward by DTE trading days
      currentIndex += daysToExpiration;
      periodCount++;
    } else {
      // Invalid data, skip forward by 1
      currentIndex++;
    }
  }

  return movements;
}


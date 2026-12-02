// Paper trades a user logs by text or web chat. Nothing is routed to a broker.
//
// Each option leg fills at the quoted mid when Massive has a bid and an ask,
// otherwise at the last price, and the basis is stored with the fill. Open
// trades are marked against the same mid, text the user when their target or
// stop is reached or expiration is two days out, and settle at intrinsic value
// on the expiration close.

import { KAIA_CONFIG } from './kaia.config.js';
import { backend } from './backend.js';
import { addDays, clockNow, localParts, startOfLocalDay, usageDay } from './runtime.js';
import { isMarketHours, isQuietHours } from './alert-engine.js';
import { sendKaiaMessage } from './messaging/index.js';
import {
  appendMessage,
  createTrade,
  emitEvent,
  getProfile,
  profilePhone,
  queryTrades,
  updateTrade,
  withDefaultPreferences
} from './store.js';

export class TradeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TradeError';
  }
}

const LIMITS = { legs: 6, open: 50, note: 200 };
const MARK_EVERY_MS = 30 * 60000;
const EXPIRY_WARNING_DAYS = 2;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function multiplier(leg) {
  return leg.right === 'stock' ? 1 : 100;
}

function legValue(legs, priceOf) {
  return round2(legs.reduce((sum, leg) => sum + leg.quantity * priceOf(leg) * multiplier(leg), 0));
}

function optionLegs(trade) {
  return trade.legs.filter((leg) => leg.right !== 'stock');
}

function lastExpiration(trade) {
  return optionLegs(trade).reduce((max, leg) => (leg.expiration > max ? leg.expiration : max), '');
}

function firstExpiration(trade) {
  return optionLegs(trade).reduce((min, leg) => (!min || leg.expiration < min ? leg.expiration : min), '');
}

function intrinsic(leg, close) {
  return leg.right === 'call' ? Math.max(close - leg.strike, 0) : Math.max(leg.strike - close, 0);
}

function legLabel(leg) {
  if (leg.right === 'stock') return `${leg.quantity > 0 ? '+' : ''}${leg.quantity} sh`;
  const [, month, day] = leg.expiration.split('-');
  const qty = leg.quantity === 1 ? '' : leg.quantity === -1 ? '-' : `${leg.quantity > 0 ? '+' : ''}${leg.quantity} `;
  return `${qty}${leg.strike}${leg.right === 'call' ? 'C' : 'P'} ${Number(month)}/${Number(day)}`;
}

export function tradeLabel(trade) {
  return `#${trade.number} $${trade.ticker} ${trade.label || trade.legs.map(legLabel).join(' / ')}`;
}

function pnl(trade, value) {
  const usd = round2(value - trade.entry_value);
  const basis = Math.abs(trade.entry_value);
  return { usd, pct: basis > 0 ? round2((usd / basis) * 100) : null };
}

export function tradeView(trade) {
  return {
    trade_id: trade.id,
    number: trade.number,
    label: tradeLabel(trade),
    ticker: trade.ticker,
    status: trade.status,
    legs: trade.legs.map((leg) => ({
      right: leg.right,
      strike: leg.strike ?? null,
      expiration: leg.expiration ?? null,
      quantity: leg.quantity,
      entry: leg.entry,
      entry_basis: leg.entry_basis,
      mark: leg.mark ?? null
    })),
    entry_value_usd: trade.entry_value,
    side: trade.entry_value >= 0 ? 'debit' : 'credit',
    target_pct: trade.target_pct ?? null,
    stop_pct: trade.stop_pct ?? null,
    note: trade.note || null,
    opened_at: trade.opened_at,
    earnings_before_expiration: trade.earnings_before_expiration || null,
    last_mark: trade.last_mark || null,
    closed_at: trade.closed_at || null,
    exit_value_usd: trade.exit_value ?? null,
    realized_pnl_usd: trade.realized_pnl_usd ?? null,
    realized_pnl_pct: trade.realized_pnl_pct ?? null,
    exit_basis: trade.exit_basis || null,
    fills: 'Hypothetical fills at the quoted mid. No order was placed.'
  };
}

function cleanPct(value, name) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1000) throw new TradeError(`${name} must be a percent between 0 and 1000.`);
  return n;
}

function cleanLegs(rawLegs, now) {
  if (!Array.isArray(rawLegs) || !rawLegs.length || rawLegs.length > LIMITS.legs) {
    throw new TradeError(`A trade needs 1-${LIMITS.legs} legs.`);
  }
  return rawLegs.map((raw) => {
    const right = String(raw?.right || '').toLowerCase();
    if (!['call', 'put', 'stock'].includes(right)) throw new TradeError('Each leg is a call, a put, or stock.');
    const quantity = Number(raw.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > 10000) {
      throw new TradeError('Quantity is a whole number of contracts (or shares), positive for long and negative for short.');
    }
    if (right === 'stock') return { right, quantity };
    const strike = Number(raw.strike);
    if (!(strike > 0)) throw new TradeError('Option legs need a strike.');
    let expiration = /^\d{4}-\d{2}-\d{2}$/.test(raw.expiration || '') ? raw.expiration : null;
    if (!expiration) {
      const days = parseInt(raw.days_to_expiration, 10);
      if (!Number.isFinite(days) || days < 0 || days > 1000) throw new TradeError('Option legs need an expiration date or days to expiration.');
      expiration = addDays(usageDay(now), days);
    }
    return { right, strike, expiration, quantity };
  });
}

/** Fill every option leg at the current mid and stock legs at the stock quote. */
async function fillLegs(ticker, legs) {
  const b = backend();
  const options = legs.filter((leg) => leg.right !== 'stock');
  const quoted = options.length ? await b.quoteTradeLegs({ ticker, legs: options }) : [];
  const stock = await b.quoteStock(ticker);
  let i = 0;
  const filled = legs.map((leg) => {
    if (leg.right === 'stock') {
      if (!(stock?.price > 0)) throw new TradeError(`No stock quote for $${ticker}.`);
      return { ...leg, entry: round2(stock.price), entry_basis: stock.basis || 'last trade' };
    }
    const q = quoted[i];
    i += 1;
    return { right: q.right, strike: q.strike, expiration: q.expiration, quantity: q.quantity, contract: q.contract, entry: q.mid, entry_basis: q.basis };
  });
  return { legs: filled, stock };
}

export async function logTrade({ userId, ticker, legs, label = null, targetPct, stopPct, note = null, alertId = null, now = clockNow() }) {
  const symbol = String(ticker || '').replace(/^\$/, '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) throw new TradeError(`"${ticker}" isn't a valid ticker.`);
  const wanted = cleanLegs(legs, now);
  const target = cleanPct(targetPct, 'target_pct');
  const stop = cleanPct(stopPct, 'stop_pct');
  const existing = await queryTrades({ userId });
  if (existing.filter((t) => t.status === 'open').length >= LIMITS.open) throw new TradeError(`You can track up to ${LIMITS.open} open trades. Close one first.`);

  let filled;
  try {
    filled = await fillLegs(symbol, wanted);
  } catch (err) {
    if (err instanceof TradeError) throw err;
    throw new TradeError(`Couldn't price that trade: ${err.message}.`);
  }
  const entryValue = legValue(filled.legs, (leg) => leg.entry);
  const lastExp = filled.legs.filter((leg) => leg.right !== 'stock').reduce((max, leg) => (leg.expiration > max ? leg.expiration : max), '');
  const earnings = filled.stock?.next_earnings?.date || null;
  const trade = await createTrade({
    user_id: userId,
    number: existing.reduce((max, t) => Math.max(max, t.number || 0), 0) + 1,
    ticker: symbol,
    label: label ? String(label).slice(0, 60) : null,
    legs: filled.legs,
    entry_value: entryValue,
    underlying_at_entry: filled.stock?.price ?? null,
    target_pct: target ?? null,
    stop_pct: stop ?? null,
    note: note ? String(note).slice(0, LIMITS.note) : null,
    alert_id: alertId || null,
    earnings_before_expiration: earnings && lastExp && earnings <= lastExp ? earnings : null,
    status: 'open',
    notified: {},
    opened_at: now.toISOString(),
    last_mark: null
  });
  await emitEvent('trade_logged', { userId, ticker: symbol, at: now, properties: { trade_id: trade.id, legs: trade.legs.length, entry_value: entryValue } });
  return tradeView(trade);
}

async function ownedTrade(userId, ref) {
  const key = String(ref ?? '').replace(/^#/, '').trim();
  if (!key) throw new TradeError('Which trade? Use its number, like #3.');
  const mine = await queryTrades({ userId });
  const trade = /^\d+$/.test(key) ? mine.find((t) => t.number === Number(key)) : mine.find((t) => t.id === key);
  if (!trade) throw new TradeError(`No trade ${/^\d+$/.test(key) ? `#${key}` : key} on your account.`);
  return trade;
}

/** Live value of an open trade. Legs past their expiration use intrinsic value on that day's close. Null when a leg has no price. */
async function markNow(trade, now) {
  const b = backend();
  const today = usageDay(now);
  const live = optionLegs(trade).filter((leg) => leg.expiration >= today);
  const marks = await b.markContracts(trade.ticker, live.map((leg) => leg.contract));
  const stock = await b.quoteStockPrice(trade.ticker).catch(() => null);
  const legs = [];
  for (const leg of trade.legs) {
    if (leg.right === 'stock') {
      if (!(stock?.price > 0)) return null;
      legs.push({ ...leg, mark: round2(stock.price), mark_basis: stock.basis });
    } else if (leg.expiration < today) {
      const close = await b.closeOn(trade.ticker, leg.expiration);
      if (!close) return null;
      legs.push({ ...leg, mark: round2(intrinsic(leg, close.close)), mark_basis: `expiration close ${close.date}` });
    } else {
      const mark = marks[leg.contract];
      if (!mark) return null;
      legs.push({ ...leg, mark: round2(mark.price), mark_basis: mark.basis });
    }
  }
  return { legs, value: legValue(legs, (leg) => leg.mark), underlying: stock?.price ?? null };
}

/** Value once every option leg has expired: intrinsic on each expiration close, stock on the last one. */
async function settle(trade) {
  const closes = {};
  for (const exp of new Set(optionLegs(trade).map((leg) => leg.expiration))) {
    const close = await backend().closeOn(trade.ticker, exp);
    if (!close) return null;
    closes[exp] = close;
  }
  const last = closes[lastExpiration(trade)];
  const legs = trade.legs.map((leg) => ({
    ...leg,
    mark: round2(leg.right === 'stock' ? last.close : intrinsic(leg, closes[leg.expiration].close))
  }));
  return { legs, value: legValue(legs, (leg) => leg.mark), underlying: last.close, date: last.date };
}

async function saveMark(trade, mark, now) {
  const p = pnl(trade, mark.value);
  return updateTrade(trade.id, {
    legs: mark.legs,
    last_mark: { at: now.toISOString(), value_usd: mark.value, pnl_usd: p.usd, pnl_pct: p.pct, underlying: mark.underlying }
  });
}

export async function listTrades({ userId, status = 'open', now = clockNow() }) {
  const mine = await queryTrades({ userId });
  const wanted = status === 'all' ? mine : mine.filter((t) => (status === 'open' ? t.status === 'open' : t.status !== 'open'));
  const out = [];
  for (const trade of wanted.slice(0, 20)) {
    const mark = trade.status === 'open' ? await markNow(trade, now).catch(() => null) : null;
    out.push(tradeView(mark ? await saveMark(trade, mark, now) : trade));
  }
  return { status, count: wanted.length, trades: out };
}

export async function closeTrade({ userId, ref, now = clockNow() }) {
  const trade = await ownedTrade(userId, ref);
  if (trade.status !== 'open') throw new TradeError(`${tradeLabel(trade)} is already ${trade.status}.`);
  const mark = await markNow(trade, now).catch(() => null);
  if (!mark) throw new TradeError(`No current quote for every leg of ${tradeLabel(trade)}, so it can't be closed at the mid right now.`);
  const p = pnl(trade, mark.value);
  const updated = await updateTrade(trade.id, {
    legs: mark.legs,
    status: 'closed',
    closed_at: now.toISOString(),
    exit_value: mark.value,
    exit_basis: 'quote mid',
    realized_pnl_usd: p.usd,
    realized_pnl_pct: p.pct
  });
  await emitEvent('trade_closed', { userId, ticker: trade.ticker, at: now, properties: { trade_id: trade.id, pnl_usd: p.usd } });
  return tradeView(updated);
}

export async function updateTradeSettings({ userId, ref, targetPct, stopPct, note }) {
  const trade = await ownedTrade(userId, ref);
  const patch = {};
  const notified = { ...(trade.notified || {}) };
  const target = cleanPct(targetPct, 'target_pct');
  const stop = cleanPct(stopPct, 'stop_pct');
  if (target !== undefined) {
    patch.target_pct = target;
    notified.target = null;
  }
  if (stop !== undefined) {
    patch.stop_pct = stop;
    notified.stop = null;
  }
  if (target !== undefined || stop !== undefined) patch.notified = notified;
  if (note !== undefined) patch.note = note ? String(note).slice(0, LIMITS.note) : null;
  if (!Object.keys(patch).length) return tradeView(trade);
  return tradeView(await updateTrade(trade.id, patch));
}

// ---------------------------------------------------------------------------
// Scheduled marks and notifications
// ---------------------------------------------------------------------------

function closeMarkInstant(now) {
  const day = localParts(now, 'America/New_York').date;
  return new Date(startOfLocalDay(day, 'America/New_York').getTime() + (16 * 60 + 15) * 60000);
}

function needsMark(trade, now) {
  const last = trade.last_mark?.at ? new Date(trade.last_mark.at) : null;
  if (!last) return true;
  if (isMarketHours(now)) return now - last >= MARK_EVERY_MS;
  const afterClose = closeMarkInstant(now);
  return now >= afterClose && last < afterClose;
}

async function notify(trade, text, now) {
  const profile = await getProfile(trade.user_id);
  if (!profile) return false;
  const phone = profilePhone(profile);
  if (profile.sms_enabled && phone && profile.plan === 'pro') {
    if (isQuietHours(now, withDefaultPreferences(profile.preferences).quiet_hours, profile.timezone)) return false;
    const res = await sendKaiaMessage({ userId: trade.user_id, to: phone, text, kind: 'trade', profile });
    return !res.failed;
  }
  await appendMessage({ user_id: trade.user_id, direction: 'outbound', channel: 'web', provider: 'web', body: text, kind: 'trade' });
  return true;
}

function daysUntil(date, today) {
  return Math.round((new Date(`${date}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 86400000);
}

export async function markOpenTrades({ now = clockNow() } = {}) {
  const open = await queryTrades({ status: 'open' });
  const out = { open: open.length, marked: 0, settled: 0, notified: 0 };
  const today = usageDay(now);
  const templates = KAIA_CONFIG.templates;
  for (const trade of open) {
    try {
      if (lastExpiration(trade) && lastExpiration(trade) < today) {
        const settled = await settle(trade);
        if (!settled) continue;
        const p = pnl(trade, settled.value);
        await updateTrade(trade.id, {
          legs: settled.legs,
          status: 'expired',
          closed_at: now.toISOString(),
          exit_value: settled.value,
          exit_basis: `expiration close ${settled.date}`,
          realized_pnl_usd: p.usd,
          realized_pnl_pct: p.pct
        });
        out.settled += 1;
        if (await notify(trade, templates.tradeExpired({ label: tradeLabel(trade), close: settled.underlying, pnlUsd: p.usd, pnlPct: p.pct }), now)) out.notified += 1;
        continue;
      }
      let current = trade;
      if (needsMark(trade, now)) {
        const mark = await markNow(trade, now).catch(() => null);
        if (mark) {
          current = await saveMark(trade, mark, now);
          out.marked += 1;
        }
      }
      const pct = current.last_mark?.pnl_pct ?? null;
      const label = tradeLabel(current);
      const first = firstExpiration(current);
      const checks = [
        ['target', current.target_pct != null && pct != null && pct >= current.target_pct, () => templates.tradeTarget({ label, pnlPct: pct, targetPct: current.target_pct, number: current.number })],
        ['stop', current.stop_pct != null && pct != null && pct <= -current.stop_pct, () => templates.tradeStop({ label, pnlPct: pct, stopPct: current.stop_pct, number: current.number })],
        ['expiry_soon', Boolean(first) && daysUntil(first, today) >= 0 && daysUntil(first, today) <= EXPIRY_WARNING_DAYS, () => templates.tradeExpiring({ label, expiration: first, pnlPct: pct, number: current.number })]
      ];
      const notified = { ...(current.notified || {}) };
      let changed = false;
      for (const [key, hit, text] of checks) {
        if (!hit || notified[key]) continue;
        if (await notify(current, text(), now)) {
          notified[key] = now.toISOString();
          changed = true;
          out.notified += 1;
        }
      }
      if (changed) await updateTrade(trade.id, { notified });
    } catch (err) {
      await emitEvent('job_error', { properties: { step: 'trades', trade_id: trade.id, error: String(err.message).slice(0, 200) } });
    }
  }
  return out;
}

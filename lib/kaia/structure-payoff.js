// Expiration payoff for structures the historical backtest does not score.
//
// call, put, and straddle stay on runHistoricalAnalysis. Everything else is a
// set of option legs (and, where needed, stock) held to one expiration.
// Max profit and max loss come from that payoff. The probability of max profit
// is the share of historical N-day windows whose terminal price lands in the
// region that earns the maximum. Numbers are per share.

const EPS = 0.01;

export const PAYOFF_STRUCTURES = [
  { id: 'strangle', label: 'Long strangle' },
  { id: 'short_strangle', label: 'Short strangle' },
  { id: 'bull_call_spread', label: 'Bull call spread' },
  { id: 'bear_call_spread', label: 'Bear call spread' },
  { id: 'bull_put_spread', label: 'Bull put spread' },
  { id: 'bear_put_spread', label: 'Bear put spread' },
  { id: 'iron_condor', label: 'Iron condor' },
  { id: 'iron_butterfly', label: 'Iron butterfly' },
  { id: 'call_butterfly', label: 'Call butterfly' },
  { id: 'put_butterfly', label: 'Put butterfly' },
  { id: 'risk_reversal', label: 'Risk reversal' },
  { id: 'covered_call', label: 'Covered call' },
  { id: 'collar', label: 'Collar' }
];

export const PAYOFF_STRUCTURE_IDS = PAYOFF_STRUCTURES.map((s) => s.id);

export function payoffLabel(id) {
  return PAYOFF_STRUCTURES.find((s) => s.id === id)?.label || id;
}

export function strikeStep(spot) {
  if (spot >= 200) return 5;
  if (spot >= 50) return 1;
  return 0.5;
}

export function defaultWidth(spot) {
  const step = strikeStep(spot);
  const raw = spot >= 200 ? 10 : spot >= 50 ? 5 : 1;
  return Math.max(step, raw);
}

export function roundStrike(price, step) {
  const n = Math.round(Number(price) / step) * step;
  return Math.round(n * 100) / 100;
}

function money(n) {
  return Math.round(n * 100) / 100;
}

function nearly(a, b) {
  return Math.abs(a - b) <= EPS;
}

function intrinsic(right, strike, spot) {
  if (right === 'call') return Math.max(spot - strike, 0);
  if (right === 'put') return Math.max(strike - spot, 0);
  return 0;
}

/** Signed quantity: positive is long, negative is short. Premium is per share. */
export function pnlAt(legs, spot) {
  let pnl = 0;
  for (const leg of legs) {
    if (leg.right === 'stock') pnl += leg.quantity * (spot - leg.premium);
    else pnl += leg.quantity * (intrinsic(leg.right, leg.strike, spot) - leg.premium);
  }
  return pnl;
}

function rightSlope(legs) {
  return legs.reduce((sum, leg) => sum + (leg.right === 'put' ? 0 : leg.quantity), 0);
}

function mergeRegions(regions) {
  const finite = [];
  const rays = [];
  for (const region of regions) {
    if (region.to === null) rays.push(region.from);
    else finite.push([Math.min(region.from, region.to), Math.max(region.from, region.to)]);
  }
  finite.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [lo, hi] of finite) {
    const last = merged[merged.length - 1];
    if (last && lo <= last[1] + EPS) last[1] = Math.max(last[1], hi);
    else merged.push([lo, hi]);
  }
  const out = merged.map(([from, to]) => ({ from: money(from), to: money(to) }));
  if (rays.length) {
    const from = Math.min(...rays);
    const last = out[out.length - 1];
    if (last && Math.abs(last.to - from) <= EPS) last.to = null;
    else out.push({ from: money(from), to: null });
  }
  return out;
}

/**
 * Max profit, max loss, and the price region that earns the maximum.
 * Unlimited sides are null with a flag, not a made-up number.
 */
export function summarizePayoff(legs) {
  if (!Array.isArray(legs) || !legs.length) throw new Error('At least one leg is required.');
  for (const leg of legs) {
    if (!['call', 'put', 'stock'].includes(leg.right)) throw new Error(`Unknown leg type "${leg.right}".`);
    if (!Number.isFinite(leg.quantity) || leg.quantity === 0) throw new Error('Each leg needs a non-zero quantity.');
    if (!Number.isFinite(leg.premium) || leg.premium < 0) throw new Error('Each leg needs a premium of zero or more.');
    if (leg.right !== 'stock' && !(leg.strike > 0)) throw new Error('Option legs need a strike above zero.');
  }

  const strikes = [...new Set(legs.filter((leg) => leg.right !== 'stock').map((leg) => leg.strike))].sort((a, b) => a - b);
  const points = [0, ...strikes];
  const values = points.map((spot) => ({ spot, pnl: pnlAt(legs, spot) }));
  const slope = rightSlope(legs);
  const maxFinite = Math.max(...values.map((v) => v.pnl));
  const minFinite = Math.min(...values.map((v) => v.pnl));
  const maxProfitUnlimited = slope > EPS;
  const maxLossUnlimited = slope < -EPS;
  const maxProfit = maxProfitUnlimited ? null : money(maxFinite);
  const maxLoss = maxLossUnlimited ? null : money(Math.max(0, -minFinite));

  const regions = [];
  if (!maxProfitUnlimited) {
    for (let i = 0; i < values.length - 1; i += 1) {
      const left = values[i];
      const right = values[i + 1];
      if (nearly(left.pnl, maxFinite) && nearly(right.pnl, maxFinite)) regions.push({ from: left.spot, to: right.spot });
      else if (nearly(left.pnl, maxFinite)) regions.push({ from: left.spot, to: left.spot });
      else if (nearly(right.pnl, maxFinite)) regions.push({ from: right.spot, to: right.spot });
    }
    const last = values[values.length - 1];
    if (Math.abs(slope) <= EPS && nearly(last.pnl, maxFinite)) regions.push({ from: last.spot, to: null });
  }

  const netDebit = money(legs.filter((leg) => leg.right !== 'stock').reduce((sum, leg) => sum + leg.quantity * leg.premium, 0));
  const maxProfitRegion = mergeRegions(regions);
  return {
    max_profit: maxProfit,
    max_profit_unlimited: maxProfitUnlimited,
    max_loss: maxLoss,
    max_loss_unlimited: maxLossUnlimited,
    max_profit_region: maxProfitRegion,
    max_profit_is_a_point: maxProfitRegion.length === 1 && maxProfitRegion[0].to !== null && nearly(maxProfitRegion[0].from, maxProfitRegion[0].to),
    net_debit: netDebit
  };
}

export function inMaxProfitRegion(price, regions) {
  return regions.some((region) => price >= region.from - EPS && (region.to === null || price <= region.to + EPS));
}

/**
 * windows use the backend convention: percentMove is the forward return,
 * positive when the price rose. Terminal price = spot * (1 + percentMove).
 */
export function probabilitiesFromWindows(legs, summary, windows, spot) {
  const list = Array.isArray(windows) ? windows.filter((w) => Number.isFinite(w.percentMove) && Math.abs(w.percentMove) <= 0.5) : [];
  if (!list.length || !(spot > 0)) {
    return { probability_of_max_profit: null, probability_of_profit: null, samples: list.length };
  }
  let atMax = 0;
  let profitable = 0;
  for (const window of list) {
    const terminal = spot * (1 + window.percentMove);
    const pnl = pnlAt(legs, terminal);
    if (pnl > EPS) profitable += 1;
    if (!summary.max_profit_unlimited && inMaxProfitRegion(terminal, summary.max_profit_region)) atMax += 1;
  }
  const samples = list.length;
  return {
    probability_of_max_profit: summary.max_profit_unlimited ? null : money((atMax / samples) * 100),
    probability_of_profit: money((profitable / samples) * 100),
    samples
  };
}

function leg(right, strike, quantity, premium) {
  return { right, strike, quantity, premium };
}

function publicLeg(entry) {
  return {
    right: entry.right,
    strike: entry.strike ?? null,
    quantity: entry.quantity,
    premium: money(entry.premium)
  };
}

/**
 * Score one unscored structure. quoteLegs and getWindows are injected so a
 * missing quote or a missing history still returns the payoff it can compute.
 */
export async function scorePayoff({ structure, label, daysToExpiration, width, legs, spot, quoteLegs, getWindows }) {
  let built = legs.map((entry) => ({ ...entry }));
  const missing = built.some((entry) => entry.right !== 'stock' && !Number.isFinite(entry.premium));
  let expiration = null;
  let quotedSpot = spot;
  if (missing) {
    if (!quoteLegs) throw new Error('Premiums are missing and no quote source is available.');
    const optionIndexes = [];
    built.forEach((entry, index) => {
      if (entry.right !== 'stock') optionIndexes.push(index);
    });
    const quoted = await quoteLegs(optionIndexes.map((index) => built[index]));
    expiration = quoted.expiration || null;
    optionIndexes.forEach((index, i) => {
      const match = quoted.legs[i];
      if (!match) return;
      built[index] = { ...built[index], strike: match.strike, premium: match.premium, contract: match.contract || null };
    });
    built = built.map((entry) => (entry.right === 'stock' && !Number.isFinite(entry.premium) ? { ...entry, premium: quotedSpot } : entry));
  }
  if (!(quotedSpot > 0)) {
    const stock = built.find((entry) => entry.right === 'stock' && entry.premium > 0);
    quotedSpot = stock?.premium || null;
  }
  const summary = summarizePayoff(built);
  let samples = 0;
  let overlapping = null;
  let probabilityOfMax = null;
  let probabilityOfProfit = null;
  let historyNote = null;
  if (getWindows && quotedSpot > 0) {
    try {
      const history = await getWindows(daysToExpiration);
      overlapping = Boolean(history?.overlapping);
      const probs = probabilitiesFromWindows(built, summary, history?.windows || history, quotedSpot);
      samples = probs.samples;
      probabilityOfMax = probs.probability_of_max_profit;
      probabilityOfProfit = probs.probability_of_profit;
    } catch (err) {
      historyNote = 'Historical prices were unavailable, so the probability was not computed.';
    }
  } else if (!(quotedSpot > 0)) {
    historyNote = 'No spot price, so the probability was not computed.';
  }
  const bits = [
    'Expiration payoff per share, not the call/put/straddle backtest. Held to expiration, no commissions.',
    summary.max_profit_unlimited ? 'Max profit is unlimited, so there is no probability of reaching a maximum.' : null,
    summary.max_profit_is_a_point ? 'The maximum is only at one price, so the probability of landing on it is usually near zero.' : null,
    historyNote
  ].filter(Boolean);
  return {
    structure,
    label,
    spot: quotedSpot ? money(quotedSpot) : null,
    expiration,
    days_to_expiration: daysToExpiration,
    per_share: true,
    legs: built.map(publicLeg),
    net_debit: summary.net_debit,
    max_profit: summary.max_profit,
    max_profit_unlimited: summary.max_profit_unlimited,
    max_loss: summary.max_loss,
    max_loss_unlimited: summary.max_loss_unlimited,
    max_profit_region: summary.max_profit_region,
    max_profit_is_a_point: summary.max_profit_is_a_point,
    probability_of_max_profit: probabilityOfMax,
    probability_of_profit: probabilityOfProfit,
    samples,
    overlapping,
    width: width || null,
    note: bits.join(' ')
  };
}

/** Strikes only. Premiums are filled by a quote or by the caller. */
export function templateLegs(structure, spot, width) {
  if (!(spot > 0)) throw new Error('A spot price is required to build strikes.');
  const step = strikeStep(spot);
  const w = width > 0 ? width : defaultWidth(spot);
  const atm = roundStrike(spot, step);
  const up = roundStrike(atm + w, step);
  const up2 = roundStrike(atm + 2 * w, step);
  const down = roundStrike(atm - w, step);
  const down2 = roundStrike(atm - 2 * w, step);
  if (down <= 0 || down2 <= 0) throw new Error('Width is too wide for this price.');
  switch (structure) {
    case 'strangle':
      return [leg('put', down, 1), leg('call', up, 1)];
    case 'short_strangle':
      return [leg('put', down, -1), leg('call', up, -1)];
    case 'bull_call_spread':
      return [leg('call', atm, 1), leg('call', up, -1)];
    case 'bear_call_spread':
      return [leg('call', atm, -1), leg('call', up, 1)];
    case 'bull_put_spread':
      return [leg('put', atm, -1), leg('put', down, 1)];
    case 'bear_put_spread':
      return [leg('put', atm, 1), leg('put', down, -1)];
    case 'iron_condor':
      return [leg('put', down2, 1), leg('put', down, -1), leg('call', up, -1), leg('call', up2, 1)];
    case 'iron_butterfly':
      return [leg('put', down, 1), leg('put', atm, -1), leg('call', atm, -1), leg('call', up, 1)];
    case 'call_butterfly':
      return [leg('call', down, 1), leg('call', atm, -2), leg('call', up, 1)];
    case 'put_butterfly':
      return [leg('put', down, 1), leg('put', atm, -2), leg('put', up, 1)];
    case 'risk_reversal':
      return [leg('put', down, -1), leg('call', up, 1)];
    case 'covered_call':
      return [{ right: 'stock', strike: null, quantity: 1, premium: spot }, leg('call', up, -1)];
    case 'collar':
      return [{ right: 'stock', strike: null, quantity: 1, premium: spot }, leg('put', down, 1), leg('call', up, -1)];
    default:
      throw new Error(`No strike template for "${structure}". Pass the legs.`);
  }
}

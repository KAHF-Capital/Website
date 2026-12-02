// Chart images attached to replies: an equity curve for a backtest and a
// payoff diagram for a structure. The data rides in a signed URL, so the
// image route never reads the database.

import { KAIA_CONFIG } from './kaia.config.js';
import { encodeChart, signChart } from './chart-sign.js';
import { pnlAt } from './structure-payoff.js';

const MAX_POINTS = 60;

function downsample(values, max = MAX_POINTS) {
  if (values.length <= max) return values;
  const out = [];
  for (let i = 0; i < max; i += 1) out.push(values[Math.round((i * (values.length - 1)) / (max - 1))]);
  return out;
}

/** `path` works in web chat on any host; `url` is absolute https for iMessage, or null on localhost. */
export async function chartLink(data) {
  const payload = encodeChart(data);
  const signature = await signChart(payload);
  if (!signature) return null;
  const path = `/api/kaia/charts/${signature}.png?d=${payload}`;
  const base = KAIA_CONFIG.publicBaseUrl;
  const url = /^https:\/\//.test(base) && !/localhost|127\.0\.0\.1/.test(base) ? `${base}${path}` : null;
  return { path, url };
}

export function equityChart({ ticker, label, curve, trades, winRate }) {
  const points = (curve || []).filter((p) => Number.isFinite(p?.equity));
  if (points.length < 3) return null;
  return chartLink({
    k: 'e',
    t: `$${ticker} ${label} backtest`,
    s: [trades != null ? `${trades} trades` : null, winRate != null ? `${Math.round(winRate)}% win` : null, 'hypothetical, $5,000 per trade'].filter(Boolean).join(' · '),
    y: downsample(points.map((p) => Math.round(p.equity))),
    a: points[0].date,
    b: points[points.length - 1].date
  });
}

/** P&L at expiration for one lot. `legs` are per share, as structure_payoff returns them, so every leg scales by 100. */
export function payoffChart({ ticker, label, legs, spot, maxProfit, maxLoss, maxProfitUnlimited, maxLossUnlimited }) {
  const strikes = legs.filter((leg) => leg.right !== 'stock' && leg.strike > 0).map((leg) => leg.strike);
  if (!strikes.length && !(spot > 0)) return null;
  const anchors = [...strikes, ...(spot > 0 ? [spot] : [])];
  const lo = Math.max(0, Math.min(...anchors) * 0.85);
  const hi = Math.max(...anchors) * 1.15;
  const scaled = legs.map((leg) => ({ ...leg, quantity: leg.quantity * 100 }));
  const n = 61;
  const x = [];
  const y = [];
  for (let i = 0; i < n; i += 1) {
    const price = lo + ((hi - lo) * i) / (n - 1);
    x.push(Math.round(price * 100) / 100);
    y.push(Math.round(pnlAt(scaled, price)));
  }
  const fmt = (v, unlimited) => (unlimited ? 'unlimited' : v == null ? 'n/a' : `$${Math.round(v * 100).toLocaleString('en-US')}`);
  return chartLink({
    k: 'p',
    t: `$${ticker} ${label} at expiration`,
    s: `per 1 lot · max profit ${fmt(maxProfit, maxProfitUnlimited)} · max loss ${fmt(maxLoss, maxLossUnlimited)}`,
    x,
    y,
    spot: spot > 0 ? Math.round(spot * 100) / 100 : null
  });
}

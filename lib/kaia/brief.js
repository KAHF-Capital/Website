// Opt-in morning brief, once per trading day at or after the user's chosen
// local time: the latest session's most unusual names, what cleared, open
// paper trades, and watchlist earnings this week. Built from tool data only.

import { KAIA_CONFIG } from './kaia.config.js';
import { backend } from './backend.js';
import { addDays, clockNow, formatInTimeZone, localParts, parseHhMm } from './runtime.js';
import { isQuietHours } from './alert-engine.js';
import { sendKaiaMessage } from './messaging/index.js';
import { emitEvent, listProfiles, profilePhone, queryTrades, updateProfile, withDefaultPreferences } from './store.js';
import { tradeLabel } from './trades.js';

const DELIVERY = KAIA_CONFIG.delivery;

function compactUsd(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${Math.round(v / 1e6)}M`;
  return `$${Math.round(v / 1e3)}K`;
}

function shortDate(iso) {
  return iso ? formatInTimeZone(new Date(`${iso}T12:00:00Z`), 'UTC', { month: 'short', day: 'numeric' }) : '';
}

export function isTradingDay(localDate, weekday) {
  return weekday !== 'Sat' && weekday !== 'Sun' && !DELIVERY.marketHolidays.includes(localDate);
}

export function buildBriefText({ dayLabel, unusual, reads, trades, earnings }) {
  const parts = [`${KAIA_CONFIG.shortName} morning brief, ${dayLabel}.`];
  if (unusual?.trades?.length) {
    const names = unusual.trades
      .slice(0, 5)
      .map((t) => [`$${t.ticker}`, t.volume_ratio != null ? `${t.volume_ratio}x` : null, compactUsd(t.notional_usd)].filter(Boolean).join(' '))
      .join(', ');
    parts.push(`Most unusual on ${shortDate(unusual.date)}: ${names}.`);
  }
  if (reads?.reads?.length) {
    const cleared = reads.reads
      .slice(0, 5)
      .map((r) => [`$${r.ticker}`, r.structure, r.hit_rate != null ? `${Math.round(r.hit_rate)}% hit` : null].filter(Boolean).join(' '))
      .join(', ');
    parts.push(`Cleared: ${cleared}.`);
  } else if (reads?.signal_date) {
    parts.push(`Nothing cleared on ${shortDate(reads.signal_date)}.`);
  }
  if (trades?.length) {
    const lines = trades
      .slice(0, 4)
      .map((t) => `${tradeLabel(t)}${t.last_mark?.pnl_pct != null ? ` ${t.last_mark.pnl_pct >= 0 ? '+' : ''}${Math.round(t.last_mark.pnl_pct)}%` : ''}`)
      .join(', ');
    parts.push(`Your paper trades: ${lines}.`);
  }
  if (earnings?.length) {
    parts.push(`Earnings this week: ${earnings.map((e) => `$${e.ticker} ${shortDate(e.date)}${e.timing ? ` ${e.timing.toLowerCase()}` : ''}`).join(', ')}.`);
  }
  parts.push('Reply MORE $TICKER or BT $TICKER.');
  return parts.join(' ');
}

async function watchlistEarnings(prefs, today) {
  if (prefs.watchlist?.mode !== 'custom') return [];
  const tickers = (prefs.watchlist.tickers || []).slice(0, 5);
  if (!tickers.length || typeof backend().getEarnings !== 'function') return [];
  const weekEnd = addDays(today, 7);
  const found = await Promise.all(tickers.map(async (ticker) => {
    try {
      const report = await backend().getEarnings({ ticker, from: today, to: weekEnd, recent: 0, upcoming: 1, asOf: today });
      const next = report?.upcoming?.[0];
      return next?.date ? { ticker, date: next.date, timing: next.timing || null } : null;
    } catch {
      return null;
    }
  }));
  return found.filter((event) => event && event.date >= today && event.date <= weekEnd);
}

export async function sendMorningBriefs({ now = clockNow(), provider = null } = {}) {
  const profiles = (await listProfiles({ smsEnabledOnly: true })).filter((p) => withDefaultPreferences(p.preferences).brief?.enabled);
  const out = { eligible: profiles.length, sent: 0 };
  if (!profiles.length) return out;
  let shared = null;
  for (const profile of profiles) {
    const prefs = withDefaultPreferences(profile.preferences);
    const local = localParts(now, profile.timezone);
    if (profile.plan !== 'pro' || profile.opted_out_at) continue;
    if (profile.paused_until && new Date(profile.paused_until) > now) continue;
    if (profile.last_brief_date === local.date || !isTradingDay(local.date, local.weekday)) continue;
    if (local.minutesOfDay < (parseHhMm(prefs.brief.time) ?? 450)) continue;
    if (isQuietHours(now, prefs.quiet_hours, profile.timezone)) continue;

    if (!shared) {
      const b = backend();
      const [unusual, reads] = await Promise.all([
        b.listUnusualTrades({ limit: 5 }).catch(() => null),
        b.listTopReads({ limit: 5 }).catch(() => null)
      ]);
      shared = { unusual, reads };
    }
    const trades = (await queryTrades({ userId: profile.user_id })).filter((t) => t.status === 'open');
    const earnings = await watchlistEarnings(prefs, local.date);
    const dayLabel = formatInTimeZone(now, profile.timezone, { weekday: 'short', month: 'short', day: 'numeric' });
    const text = buildBriefText({ dayLabel, unusual: shared.unusual, reads: shared.reads, trades, earnings });
    const res = await sendKaiaMessage({ userId: profile.user_id, to: profilePhone(profile), text, kind: 'brief', provider, profile });
    if (res.failed) continue;
    await updateProfile(profile.user_id, { last_brief_date: local.date });
    await emitEvent('brief_sent', { userId: profile.user_id, at: now, properties: { dry_run: res.dryRun, trades: trades.length } });
    out.sent += 1;
  }
  return out;
}

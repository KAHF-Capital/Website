// Kaia's tools, mapped onto the existing internal APIs (see docs/kaia/PLAN.md).
//
// Authorization is server-side: the authenticated user id comes from the
// execution context, never from the model. No tool schema exposes a user id,
// any model-supplied ownership field is discarded, and every tool only reads
// the caller's own alerts, backtests and preferences. Every call is logged
// (name, args, latency, success or error) to kimi_tool_calls + kimi_events.

import { KAIA_CONFIG } from './kaia.config.js';
import { backend, SECTORS } from './backend.js';
import { formatInTimeZone, isValidTimeZone, clockNow } from './runtime.js';
import { markRecentAlerts } from './keywords.js';
import {
  emitEvent,
  getAlert,
  getDelivery,
  getProfile,
  queryDeliveries,
  recordToolCall,
  updateProfile,
  withDefaultPlaybook,
  withDefaultPreferences
} from './store.js';
import {
  BACKTEST_REQUEST_SCHEMA,
  BacktestRequestError,
  compareBacktests,
  getOwnedBacktest,
  listStructures,
  submitBacktest
} from './backtests.js';
import { applyPlaybookBacktestDefaults, applyPlaybookChanges, PlaybookError, PLAYBOOK_STRUCTURES } from './playbook.js';
import { PAYOFF_STRUCTURE_IDS, payoffLabel, scorePayoff, templateLegs } from './structure-payoff.js';
import { closeTrade, listTrades, logTrade, TradeError, updateTradeSettings } from './trades.js';
import { equityChart, payoffChart } from './charts.js';

export class ToolError extends Error {
  constructor(message, code = 'TOOL_ERROR') {
    super(message);
    this.code = code;
  }
}

const RANK_ENUM = KAIA_CONFIG.backtests.rankMetrics;

export const TOOL_DEFINITIONS = [
  {
    name: 'get_recent_dark_pool_prints',
    description:
      'Session-level dark pool print aggregates from KAHF\'s tape for one ticker (shares, notional USD, average price, trade count, volume ratio vs the 7-day average). For the day\'s top unusual reads that cleared the gates, use get_top_reads instead.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ticker: { type: 'string', description: 'Symbol such as "NVDA".' },
        since: { type: 'string', description: 'YYYY-MM-DD; only sessions on or after this date.' },
        min_notional: { type: 'number', description: 'Minimum session notional in USD.' }
      }
    }
  },
  {
    name: 'get_unusual_trades',
    description:
      'Top unusual dark-pool names for one session from the history index (Blob). Ranked by volume ratio versus the prior 7 sessions, with notional, average price, shares, and trade count. Use for any day, including past days. Pass date as YYYY-MM-DD. Omit date for the latest session.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD. Default: the latest session in the history.' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Default 10.' }
      }
    }
  },
  {
    name: 'get_top_reads',
    description:
      'Published dark pool reads that cleared KAHF\'s gates, most unusual first, up to 10. Includes structure and historical hit rate. Use when they ask what cleared or what Kaia texted, not for the full tape.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Default 10.' },
        date: { type: 'string', description: 'YYYY-MM-DD. Default: the latest session that has reads.' }
      }
    }
  },
  {
    name: 'get_alert',
    description: 'A past alert Kaia sent this user, with the unmodified backend signal payload and its live mark.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['alert_id'],
      properties: { alert_id: { type: 'string', description: 'Alert id, e.g. "CSX__2026-10-22".' } }
    }
  },
  {
    name: 'list_backtest_structures',
    description: 'Structures supported by KAHF\'s backtest API and the exact request fields run_backtest accepts.',
    input_schema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'run_backtest',
    description:
      'Start a backtest on KAHF\'s backtest infrastructure. Runs asynchronously: returns a job id and time estimate immediately, and Kaia texts the ranked results when done. Use only the fields in the schema.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['config'],
      properties: { config: BACKTEST_REQUEST_SCHEMA }
    }
  },
  {
    name: 'get_backtest_result',
    description: 'Status and results of one of this user\'s backtest jobs.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['job_id'],
      properties: { job_id: { type: 'string' } }
    }
  },
  {
    name: 'compare_backtests',
    description: 'Rank structures across several of this user\'s completed backtests.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['job_ids'],
      properties: {
        job_ids: { type: 'array', items: { type: 'string' } },
        rank_by: { type: 'string', enum: RANK_ENUM, description: 'Default sharpe.' }
      }
    }
  },
  {
    name: 'get_preferences',
    description: 'This user\'s alert delivery preferences.',
    input_schema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'update_preferences',
    description:
      'Change this user\'s alert delivery preferences. Only include fields that change. These are personal delivery filters, not signal parameters.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        watchlist_mode: { type: 'string', enum: ['all', 'custom'], description: '"all" = every signal; "custom" = only listed tickers/sectors.' },
        add_tickers: { type: 'array', items: { type: 'string' } },
        remove_tickers: { type: 'array', items: { type: 'string' } },
        set_sectors: { type: 'array', items: { type: 'string', enum: SECTORS } },
        mute_tickers: { type: 'array', items: { type: 'string' }, description: 'Never alert on these tickers.' },
        unmute_tickers: { type: 'array', items: { type: 'string' } },
        min_notional: { type: 'number', description: 'Minimum signal notional in USD; 0 for no filter.' },
        timezone: { type: 'string', description: 'IANA timezone, e.g. America/Chicago.' },
        quiet_hours: {
          type: 'object',
          additionalProperties: false,
          properties: { enabled: { type: 'boolean' }, start: { type: 'string', description: 'HH:MM' }, end: { type: 'string', description: 'HH:MM' } }
        },
        market_hours_only: { type: 'boolean' },
        max_alerts_per_day: { type: 'integer', minimum: 1, maximum: 25 },
        digest: {
          type: 'object',
          additionalProperties: false,
          properties: { enabled: { type: 'boolean' }, interval_minutes: { type: 'integer', minimum: 10, maximum: 240 } }
        },
        brief: {
          type: 'object',
          additionalProperties: false,
          description: 'Morning brief text on trading days: most unusual names, what cleared, open paper trades, watchlist earnings.',
          properties: { enabled: { type: 'boolean' }, time: { type: 'string', description: 'HH:MM in their timezone. Default 07:30.' } }
        },
        paused_until: { type: ['string', 'null'], description: 'ISO date-time to pause alerts until, or null to resume.' }
      }
    }
  },
  {
    name: 'get_playbook',
    description: 'This user\'s research playbook: how they use a dark pool print, which structures and maturities they compare, what they rank by, and any named strategy they defined.',
    input_schema: { type: 'object', additionalProperties: false, properties: {} }
  },
  {
    name: 'update_playbook',
    description:
      'Save how this user wants research done. Only include fields they just stated. Named strategies are theirs; store the definition they gave. This does not change alert delivery.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        signal_use: { type: ['string', 'null'], description: 'What a dark pool print means to them, in their words.' },
        structures: { type: 'array', items: { type: 'string', enum: PLAYBOOK_STRUCTURES }, description: 'Structures they want compared. Replaces the saved list.' },
        maturity_days: {
          type: ['object', 'null'],
          additionalProperties: false,
          properties: {
            min: { type: ['integer', 'null'] },
            max: { type: ['integer', 'null'] },
            target: { type: ['integer', 'null'] }
          }
        },
        rank_by: { type: ['string', 'null'], enum: [...RANK_ENUM, null] },
        exit: { type: ['string', 'null'], description: 'How they exit, in their words.' },
        constraints: { type: ['string', 'null'], description: 'Risk limits they insist on, in their words.' },
        strategy: {
          type: 'object',
          additionalProperties: false,
          description: 'Upsert one named strategy, such as their windmill.',
          properties: {
            name: { type: 'string' },
            definition: { type: ['string', 'null'] },
            structure: { type: ['string', 'null'], enum: [...PLAYBOOK_STRUCTURES, null] },
            maturity_days: {
              type: ['object', 'null'],
              additionalProperties: false,
              properties: {
                min: { type: ['integer', 'null'] },
                max: { type: ['integer', 'null'] },
                target: { type: ['integer', 'null'] }
              }
            },
            rank_by: { type: ['string', 'null'], enum: [...RANK_ENUM, null] },
            exit: { type: ['string', 'null'] },
            legs: {
              type: ['array', 'null'],
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  right: { type: 'string', enum: ['call', 'put', 'stock'] },
                  strike: { type: ['number', 'null'] },
                  quantity: { type: 'number' },
                  premium: { type: ['number', 'null'] }
                },
                required: ['right', 'quantity']
              }
            }
          },
          required: ['name']
        },
        remove_strategy: { type: 'string' }
      }
    }
  },
  {
    name: 'structure_payoff',
    description:
      'Max loss, max profit, and the probability of max profit for a structure the backtest cannot score. This is not an options quote. call, put, and straddle still use run_backtest. Pass a known structure, a saved strategy_name, or explicit legs. If a premium is omitted, it is filled from the same Massive quote as get_options_quote. Report only the numbers this returns.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        structure: { type: 'string', enum: [...PAYOFF_STRUCTURE_IDS, 'custom'], description: 'Template, or custom when legs are passed.' },
        strategy_name: { type: 'string', description: 'Use a named strategy already in this user\'s playbook.' },
        ticker: { type: 'string' },
        days_to_expiration: { type: 'integer', minimum: 7, maximum: 120 },
        width: { type: 'number', description: 'Dollars between strikes. Default follows the share price.' },
        spot: { type: 'number' },
        legs: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              right: { type: 'string', enum: ['call', 'put', 'stock'] },
              strike: { type: ['number', 'null'] },
              quantity: { type: 'number' },
              premium: { type: 'number' }
            },
            required: ['right', 'quantity']
          }
        }
      }
    }
  },
  {
    name: 'get_stock_quote',
    description: 'Stock quote from Massive, plus 20- and 60-session realized volatility, the next earnings date, and the next ex-dividend date. Report the price basis and session date. Say when earnings or the ex-dividend date is soon.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['ticker'],
      properties: { ticker: { type: 'string' } }
    }
  },
  {
    name: 'get_options_quote',
    description: 'The only options price tool. Reads the live Massive quote for one strike and expiration: bid, ask, mid, implied volatility, and delta. Pass a strike to price that strike; otherwise the strike nearest the stock. If quote_ok is false, do not quote that premium. Do not invent a premium.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['ticker'],
      properties: {
        ticker: { type: 'string' },
        right: { type: 'string', enum: ['call', 'put', 'both'], description: 'Default both.' },
        strike: { type: 'number', description: 'Strike. Default: nearest the live stock price.' },
        expiration: { type: 'string', description: 'YYYY-MM-DD. Nearest listed expiration is used.' },
        days_to_expiration: { type: 'integer', minimum: 1, maximum: 365, description: 'Used when expiration is omitted. Default 30.' }
      }
    }
  },
  {
    name: 'get_earnings',
    description: 'Earnings for one ticker from Benzinga on Massive: the next announcement and the recent reported quarters. Includes the date, before-open or after-close, confirmed or projected, EPS and revenue estimates, actuals, and the surprise. Surprise percents are decimals (0.05 is a 5% beat). Use this for when a company reports and how recent quarters compared with estimates. Quote only these figures.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['ticker'],
      properties: {
        ticker: { type: 'string' },
        recent: { type: 'integer', minimum: 1, maximum: 8, description: 'Reported quarters to include. Default 4.' }
      }
    }
  },
  {
    name: 'log_trade',
    description:
      'Log a paper trade for this user. Each option leg fills at the current quoted mid from Massive (last price when there is no bid and ask). No order is placed. Use only the legs, strikes, expirations, and quantities the user asked for or that you just quoted.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['ticker', 'legs'],
      properties: {
        ticker: { type: 'string' },
        legs: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['right'],
            properties: {
              right: { type: 'string', enum: ['call', 'put', 'stock'] },
              strike: { type: 'number' },
              expiration: { type: 'string', description: 'YYYY-MM-DD. The nearest listed expiration is used.' },
              days_to_expiration: { type: 'integer', minimum: 0, maximum: 1000 },
              quantity: { type: 'integer', description: 'Contracts (shares for stock). Positive is long, negative is short. Default 1.' }
            }
          }
        },
        label: { type: 'string', description: 'Short name, e.g. "windmill" or "bull call spread".' },
        target_pct: { type: 'number', description: 'Text the user when profit reaches this percent of the entry debit or credit.' },
        stop_pct: { type: 'number', description: 'Text the user when the loss reaches this percent.' },
        note: { type: 'string' },
        alert_id: { type: 'string', description: 'The alert this trade came from, if any.' }
      }
    }
  },
  {
    name: 'list_trades',
    description: 'This user\'s paper trades, marked at the current mid, with profit and loss.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: { status: { type: 'string', enum: ['open', 'closed', 'all'], description: 'Default open.' } }
    }
  },
  {
    name: 'close_trade',
    description: 'Close one of this user\'s open paper trades at the current mid.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['trade'],
      properties: { trade: { type: 'string', description: 'Trade number like "3" or "#3", or its trade_id.' } }
    }
  },
  {
    name: 'update_trade',
    description: 'Change the target, stop, or note on one of this user\'s paper trades. Pass null to clear a target or stop.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['trade'],
      properties: {
        trade: { type: 'string' },
        target_pct: { type: ['number', 'null'] },
        stop_pct: { type: ['number', 'null'] },
        note: { type: ['string', 'null'] }
      }
    }
  }
];

function cleanTicker(value) {
  const t = String(value || '').replace(/^\$/, '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(t)) throw new ToolError(`"${value}" isn't a valid ticker.`, 'INVALID_TICKER');
  return t;
}

function cleanTickers(list) {
  return Array.isArray(list) ? [...new Set(list.map(cleanTicker))] : [];
}

function validHhMm(v) {
  return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
}

export function prefsView(profile) {
  const prefs = withDefaultPreferences(profile?.preferences);
      return {
    timezone: profile?.timezone || KAIA_CONFIG.delivery.defaultTimezone,
    paused_until: profile?.paused_until || null,
    opted_out: Boolean(profile?.opted_out_at),
    watchlist: prefs.watchlist,
    min_notional: prefs.min_notional,
    quiet_hours: prefs.quiet_hours,
    market_hours_only: prefs.market_hours_only,
    max_alerts_per_day: prefs.max_alerts_per_day,
    max_alerts_per_hour: prefs.max_alerts_per_hour,
    digest: prefs.digest,
    brief: prefs.brief
  };
}

/** Apply a validated preference patch. Shared by the tool and the website. */
export async function applyPreferenceChanges(userId, args = {}, { source = 'agent', now = clockNow() } = {}) {
  const profile = await getProfile(userId);
  if (!profile) throw new ToolError('Profile not found', 'NOT_FOUND');
  const prefs = withDefaultPreferences(profile.preferences);
  const watchlist = { ...prefs.watchlist };
  const changed = [];
  const patch = {};

  if (args.watchlist_mode !== undefined) {
    if (!['all', 'custom'].includes(args.watchlist_mode)) throw new ToolError('watchlist_mode must be "all" or "custom".');
    watchlist.mode = args.watchlist_mode;
    changed.push('watchlist_mode');
  }
  if (args.set_tickers !== undefined) {
    watchlist.tickers = cleanTickers(args.set_tickers);
    changed.push('watchlist_tickers');
  }
  if (args.add_tickers?.length) {
    watchlist.tickers = [...new Set([...watchlist.tickers, ...cleanTickers(args.add_tickers)])];
    if (args.watchlist_mode === undefined) watchlist.mode = 'custom';
    changed.push('watchlist_tickers');
  }
  if (args.remove_tickers?.length) {
    const drop = new Set(cleanTickers(args.remove_tickers));
    watchlist.tickers = watchlist.tickers.filter((t) => !drop.has(t));
    changed.push('watchlist_tickers');
  }
  if (args.set_sectors !== undefined) {
    const sectors = (Array.isArray(args.set_sectors) ? args.set_sectors : []).filter((s) => SECTORS.includes(s));
    watchlist.sectors = [...new Set(sectors)];
    changed.push('watchlist_sectors');
  }
  const muted = new Set(watchlist.muted || []);
  if (args.mute_tickers?.length) {
    cleanTickers(args.mute_tickers).forEach((t) => muted.add(t));
    changed.push('muted_tickers');
  }
  if (args.unmute_tickers?.length) {
    cleanTickers(args.unmute_tickers).forEach((t) => muted.delete(t));
    changed.push('muted_tickers');
  }
  watchlist.muted = [...muted];

  const next = { ...prefs, watchlist };
  if (args.min_notional !== undefined) {
    const v = Number(args.min_notional);
    if (!Number.isFinite(v) || v < 0) throw new ToolError('min_notional must be a non-negative number of dollars.');
    next.min_notional = Math.round(v);
    changed.push('min_notional');
  }
  if (args.quiet_hours !== undefined) {
    const q = { ...prefs.quiet_hours, ...args.quiet_hours };
    if (q.enabled && (!validHhMm(q.start) || !validHhMm(q.end))) throw new ToolError('Quiet hours need start and end as HH:MM.');
    next.quiet_hours = { enabled: Boolean(q.enabled), start: q.start, end: q.end };
    changed.push('quiet_hours');
  }
  if (args.market_hours_only !== undefined) {
    next.market_hours_only = Boolean(args.market_hours_only);
    changed.push('market_hours_only');
  }
  if (args.max_alerts_per_day !== undefined) {
    const { min, max } = KAIA_CONFIG.delivery.maxAlertsPerDayBounds;
    const v = parseInt(args.max_alerts_per_day, 10);
    if (!Number.isFinite(v) || v < min || v > max) throw new ToolError(`max_alerts_per_day must be ${min}-${max}.`);
    next.max_alerts_per_day = v;
    changed.push('max_alerts_per_day');
  }
  if (args.digest !== undefined) {
    const { min, max } = KAIA_CONFIG.delivery.digestIntervalBounds;
    const d = { ...prefs.digest, ...args.digest };
    const interval = parseInt(d.interval_minutes, 10);
    if (!Number.isFinite(interval) || interval < min || interval > max) throw new ToolError(`Digest interval must be ${min}-${max} minutes.`);
    next.digest = { enabled: Boolean(d.enabled), interval_minutes: interval };
    changed.push('digest');
  }
  if (args.brief !== undefined) {
    const b = { ...prefs.brief, ...args.brief };
    if (!validHhMm(b.time)) throw new ToolError('Brief time must be HH:MM, e.g. 07:30.');
    next.brief = { enabled: Boolean(b.enabled), time: b.time };
    changed.push('brief');
  }
  if (changed.length) patch.preferences = next;
  if (args.timezone !== undefined) {
    if (!isValidTimeZone(args.timezone)) throw new ToolError(`"${args.timezone}" isn't a valid IANA timezone.`);
    patch.timezone = args.timezone;
    changed.push('timezone');
  }
  if (args.paused_until !== undefined) {
    if (args.paused_until === null || args.paused_until === '') patch.paused_until = null;
    else {
      const t = Date.parse(args.paused_until);
      if (!Number.isFinite(t)) throw new ToolError('paused_until must be an ISO date-time.');
      patch.paused_until = new Date(t).toISOString();
    }
    changed.push('paused_until');
  }
  if (!changed.length) return { changed: [], preferences: prefsView(profile) };

  const updated = await updateProfile(userId, patch);
  await emitEvent('prefs_updated', { userId, properties: { source, fields: [...new Set(changed)] } });
  if (args.mute_tickers?.length) {
    for (const t of cleanTickers(args.mute_tickers)) await markRecentAlerts(userId, 'muted_after_at', now, { ticker: t });
  }
  if (patch.paused_until) await markRecentAlerts(userId, 'muted_after_at', now);
  return { changed: [...new Set(changed)], preferences: prefsView(updated) };
}

function compactSignal(payload = {}) {
  const keep = ['date', 'ticker', 'volume_ratio', 'dark_pool_value', 'dark_pool_avg_price', 'structure', 'structure_withheld', 'deal_price', 'headline', 'direction', 'strike', 'expiration', 'dte', 'entry_premium', 'asof_hit_rate', 'asof_samples', 'found_at'];
  return Object.fromEntries(keep.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k]]));
}

const HANDLERS = {
  async get_unusual_trades(args) {
    const limit = args.limit === undefined ? 10 : parseInt(args.limit, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || '') ? args.date : null;
    return backend().listUnusualTrades({ limit, date });
  },

  async get_top_reads(args) {
    const limit = args.limit === undefined ? 10 : parseInt(args.limit, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(args.date || '') ? args.date : null;
    return backend().listTopReads({ limit, date });
  },

  async get_recent_dark_pool_prints(args) {
    const ticker = args.ticker ? cleanTicker(args.ticker) : null;
    const since = /^\d{4}-\d{2}-\d{2}$/.test(args.since || '') ? args.since : null;
    const minNotional = Number(args.min_notional) > 0 ? Number(args.min_notional) : 0;
    return backend().getRecentPrints({ ticker, since, minNotional, limit: ticker ? 10 : 8 });
  },

  async get_alert(args, ctx) {
    const alertId = String(args.alert_id || '').trim();
    if (!alertId) throw new ToolError('alert_id is required.');
    const delivery = await getDelivery(alertId, ctx.userId);
    if (!delivery || !['sent', 'delivered'].includes(delivery.status)) {
      throw new ToolError('Forbidden: that alert was not sent to this user.', 'FORBIDDEN');
    }
    const alert = await getAlert(alertId);
    if (!alert) throw new ToolError('Alert not found.', 'NOT_FOUND');
    const liveMark = alert.signal_payload?.contracts ? await backend().markSignal(alert.signal_payload).catch(() => null) : null;
    return {
      alert_id: alert.id,
      ticker: alert.ticker,
      status: alert.status,
      backend_param_version: alert.backend_param_version || null,
      sent_at_local: delivery.sent_at ? formatInTimeZone(new Date(delivery.sent_at), ctx.timezone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : null,
      signal_payload: compactSignal(alert.signal_payload),
      live_mark: liveMark
        ? { status: liveMark.status, current_premium: liveMark.currentPremium ?? null, return_pct: liveMark.returnPct ?? null, exit_reason: liveMark.exitReason || null }
        : null,
      forward_returns: alert.forward_returns || null
    };
  },

  async list_backtest_structures() {
    return listStructures();
  },

  async run_backtest(args, ctx) {
    const profile = await getProfile(ctx.userId);
    const { job, ack, estimateSeconds } = await submitBacktest({
      userId: ctx.userId,
      request: applyPlaybookBacktestDefaults(profile?.playbook, args.config || {}),
      source: ctx.channel === 'web' ? 'web' : 'free_form',
      channel: ctx.channel,
      provider: ctx.providerName
    });
    ctx.pendingJobs?.push(job.id);
    return {
      job_id: job.id,
      status: 'queued',
      ticker: job.ticker,
      structures: job.structures,
      days_to_expiration: job.request.days_to_expiration,
      as_of_date: job.request.as_of_date,
      rank_by: job.rank_by,
      estimated_seconds: estimateSeconds,
      acknowledgement: ack,
      note: 'Results are texted automatically when the job finishes. Acknowledge now; do not wait or poll.'
    };
  },

  async get_backtest_result(args, ctx) {
    const job = await getOwnedBacktest(ctx.userId, String(args.job_id || '')).catch((err) => {
      throw new ToolError(err.message, err.code);
    });
    const top = (job.results || []).find((r) => r.rank === 1);
    const chart = top?.equity_curve?.length
      ? await equityChart({ ticker: job.ticker, label: top.label || top.structure, curve: top.equity_curve, trades: top.trades, winRate: top.win_rate }).catch(() => null)
      : null;
    if (chart) ctx.charts?.push(chart);
    return {
      chart_attached: Boolean(chart),
      job_id: job.id,
      ticker: job.ticker,
      status: job.status,
      request: job.request,
      error: job.error || null,
      results: (job.results || []).map((r) => ({
        rank: r.rank,
        structure: r.structure,
        label: r.label,
        trades: r.trades,
        win_rate: r.win_rate,
        avg_return: r.avg_return,
        max_drawdown: r.max_drawdown,
        sharpe: r.sharpe,
        strike: r.quote?.strike,
        premium: r.quote?.premium,
        expiration: r.quote?.expiration
      })),
      caveat: job.caveat || null,
      results_url: job.results_url || null
    };
  },

  async compare_backtests(args, ctx) {
    return compareBacktests({ userId: ctx.userId, jobIds: args.job_ids, rankBy: args.rank_by || KAIA_CONFIG.backtests.defaultRankBy });
  },

  async get_preferences(_args, ctx) {
    const profile = await getProfile(ctx.userId);
    const sent = (await queryDeliveries({ userId: ctx.userId })).filter((d) => d.status === 'sent' || d.status === 'delivered');
    return { ...prefsView(profile), alerts_received_total: sent.length, settings_url: `${KAIA_CONFIG.publicBaseUrl}/kaia?tab=preferences` };
  },

  async update_preferences(args, ctx) {
    return applyPreferenceChanges(ctx.userId, args, { source: ctx.channel === 'web' ? 'web_chat' : 'text' });
  },

  async get_playbook(_args, ctx) {
    const profile = await getProfile(ctx.userId);
    return { playbook: withDefaultPlaybook(profile?.playbook) };
  },

  async update_playbook(args, ctx) {
    return applyPlaybookChanges(ctx.userId, args, { source: ctx.channel === 'web' ? 'web_chat' : 'text' });
  },

  async structure_payoff(args, ctx) {
    const profile = await getProfile(ctx.userId);
    const playbook = withDefaultPlaybook(profile?.playbook);
    let structure = String(args.structure || 'custom').toLowerCase().trim();
    let legs = null;
    if (args.strategy_name) {
      const saved = playbook.strategies.find((s) => s.name === String(args.strategy_name).toLowerCase().trim());
      if (!saved) throw new ToolError(`No saved strategy named "${args.strategy_name}".`);
      if (Array.isArray(saved.legs) && saved.legs.length) legs = saved.legs.map((leg) => ({ ...leg }));
      if (structure === 'custom' && saved.structure) structure = saved.structure;
    }
    if (Array.isArray(args.legs) && args.legs.length) {
      legs = args.legs.map((leg) => ({
        right: String(leg.right || '').toLowerCase(),
        strike: leg.strike ?? null,
        quantity: Number(leg.quantity),
        premium: leg.premium === undefined ? undefined : Number(leg.premium)
      }));
      if (!args.structure) structure = 'custom';
    }
    const band = playbook.maturity_days;
    const fromPlaybook = band?.target ?? (band?.min != null && band?.max != null ? Math.round((band.min + band.max) / 2) : band?.min ?? band?.max);
    const dte = parseInt(args.days_to_expiration ?? fromPlaybook ?? KAIA_CONFIG.backtests.defaultDaysToExpiration, 10);
    if (!Number.isFinite(dte) || dte < 7 || dte > 120) throw new ToolError('days_to_expiration must be 7-120.');
    const ticker = args.ticker ? cleanTicker(args.ticker) : null;
    let spot = Number(args.spot) > 0 ? Number(args.spot) : null;
    if (!spot && ticker) {
      const quote = await backend().getPreviousClose(ticker);
      spot = quote?.price || null;
    }
    if (!legs) {
      if (!PAYOFF_STRUCTURE_IDS.includes(structure)) throw new ToolError(`Pass legs, or a structure Kaia does not backtest: ${PAYOFF_STRUCTURE_IDS.join(', ')}.`);
      if (!(spot > 0)) throw new ToolError('A ticker or a spot price is required to build the strikes.');
      legs = templateLegs(structure, spot, Number(args.width) > 0 ? Number(args.width) : undefined);
    }
    const when = new Date(clockNow());
    when.setUTCDate(when.getUTCDate() + dte);
    const expiration = when.toISOString().slice(0, 10);
    try {
      const scored = await scorePayoff({
        structure,
        label: structure === 'custom' ? (args.strategy_name ? String(args.strategy_name) : 'Custom') : payoffLabel(structure),
        daysToExpiration: dte,
        width: Number(args.width) > 0 ? Number(args.width) : null,
        legs,
        spot,
        quoteLegs: ticker ? (optionLegs) => backend().quoteOptionLegs({ ticker, expiration, legs: optionLegs }) : null,
        getWindows: ticker ? (days) => backend().getAnalysisWindows({ ticker, daysToExpiration: days }) : null
      });
      const chart = await payoffChart({
        ticker: ticker || 'custom',
        label: scored.label,
        legs: scored.legs,
        spot: scored.spot,
        maxProfit: scored.max_profit,
        maxLoss: scored.max_loss,
        maxProfitUnlimited: scored.max_profit_unlimited,
        maxLossUnlimited: scored.max_loss_unlimited
      }).catch(() => null);
      if (chart) ctx.charts?.push(chart);
      return { ...scored, chart_attached: Boolean(chart) };
    } catch (err) {
      throw new ToolError(err.message);
    }
  },

  async get_stock_quote(args) {
    const ticker = cleanTicker(args.ticker);
    try {
      return await backend().quoteStock(ticker);
    } catch (err) {
      if (!process.env.POLYGON_API_KEY) throw new ToolError('Price feed unavailable right now.', 'UNAVAILABLE');
      throw new ToolError(err.message);
    }
  },

  async get_options_quote(args) {
    const ticker = cleanTicker(args.ticker);
    const right = ['call', 'put', 'both'].includes(args.right) ? args.right : 'both';
    const strike = Number(args.strike) > 0 ? Number(args.strike) : null;
    const days = parseInt(args.days_to_expiration, 10);
    const expiration = /^\d{4}-\d{2}-\d{2}$/.test(args.expiration || '')
      ? args.expiration
      : new Date(Date.now() + (Number.isFinite(days) ? days : 30) * 86400000).toISOString().slice(0, 10);
    const strategy = right === 'both' ? 'straddle' : right;
    try {
      const quote = await backend().getLiveOptionQuote(ticker, expiration, strategy, { strike });
      const leg = (side) => {
        const price = side === 'call' ? quote.callPrice : quote.putPrice;
        const iv = side === 'call' ? quote.callImpliedVolatility : quote.putImpliedVolatility;
        const delta = side === 'call' ? quote.callDelta : quote.putDelta;
        const problem = side === 'call' ? quote.callQuoteProblem : quote.putQuoteProblem;
        const ok = price > 0;
        return {
          bid: side === 'call' ? quote.callBid : quote.putBid,
          ask: side === 'call' ? quote.callAsk : quote.putAsk,
          mid: ok ? Number(Number(price).toFixed(2)) : null,
          implied_volatility: ok && iv != null ? Number(Number(iv).toFixed(4)) : null,
          delta: ok && delta != null ? Number(Number(delta).toFixed(4)) : null,
          quote_ok: ok,
          quote_problem: ok ? null : (problem || 'no usable Massive quote')
        };
      };
      return {
        source: 'massive',
        ticker: quote.ticker || ticker,
        stock_price: quote.currentPrice ?? null,
        stock_basis: quote.underlying_basis || null,
        session_date: quote.session_date || null,
        expiration: quote.expiration || expiration,
        strike: quote.strikePrice ?? strike,
        basis: quote.basis || null,
        call: right === 'put' ? null : leg('call'),
        put: right === 'call' ? null : leg('put'),
        quote_ok: right === 'call' ? quote.callPrice > 0 : right === 'put' ? quote.putPrice > 0 : quote.callPrice > 0 && quote.putPrice > 0
      };
    } catch (err) {
      if (!process.env.POLYGON_API_KEY) throw new ToolError('Price feed unavailable right now.', 'UNAVAILABLE');
      throw new ToolError(err.message);
    }
  },

  async get_earnings(args) {
    const ticker = cleanTicker(args.ticker);
    const recent = Number.isFinite(parseInt(args.recent, 10)) ? Math.min(8, Math.max(1, parseInt(args.recent, 10))) : 4;
    try {
      const report = await backend().getEarnings({ ticker, recent, upcoming: 2 });
      if (!report?.available) throw new ToolError('Earnings feed unavailable right now.', 'UNAVAILABLE');
      return report;
    } catch (err) {
      if (err instanceof ToolError) throw err;
      if (!process.env.POLYGON_API_KEY) throw new ToolError('Earnings feed unavailable right now.', 'UNAVAILABLE');
      throw new ToolError(err.message);
    }
  },

  async log_trade(args, ctx) {
    return logTrade({
      userId: ctx.userId,
      ticker: args.ticker,
      legs: args.legs,
      label: args.label || null,
      targetPct: args.target_pct,
      stopPct: args.stop_pct,
      note: args.note || null,
      alertId: args.alert_id || null
    });
  },

  async list_trades(args, ctx) {
    const status = ['open', 'closed', 'all'].includes(args.status) ? args.status : 'open';
    return listTrades({ userId: ctx.userId, status });
  },

  async close_trade(args, ctx) {
    return closeTrade({ userId: ctx.userId, ref: args.trade });
  },

  async update_trade(args, ctx) {
    return updateTradeSettings({ userId: ctx.userId, ref: args.trade, targetPct: args.target_pct, stopPct: args.stop_pct, note: args.note });
  }
};

const MAX_RESULT_CHARS = 6000;

export function serializeToolResult(result) {
  const json = JSON.stringify(result ?? null);
  return json.length > MAX_RESULT_CHARS ? `${json.slice(0, MAX_RESULT_CHARS)}…(truncated)` : json;
}

/**
 * Execute a tool for the authenticated user in `ctx.userId`.
 * ctx: { userId, timezone, channel, providerName, messageId, pendingJobs[] }
 */
export async function executeTool(name, rawArgs = {}, ctx = {}) {
  if (!ctx.userId || typeof ctx.userId !== 'string') throw new ToolError('Unauthorized: no authenticated user.', 'UNAUTHORIZED');
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? { ...rawArgs } : {};
  for (const key of ['user_id', 'userId', 'uid', 'owner_id']) delete args[key];
  if (args.config && typeof args.config === 'object') {
    args.config = { ...args.config };
    for (const key of ['user_id', 'userId', 'uid', 'owner_id']) delete args.config[key];
  }

  const handler = HANDLERS[name];
  const started = clockNow().getTime();
  const log = { userId: ctx.userId, channel: ctx.channel || null, messageId: ctx.messageId || null, tool: name, args };
  if (!handler) {
    await recordToolCall({ ...log, latencyMs: 0, success: false, error: 'unknown tool' });
    throw new ToolError(`Unknown tool: ${name}`, 'UNKNOWN_TOOL');
  }
  try {
    const result = await handler(args, ctx);
    await recordToolCall({ ...log, latencyMs: clockNow().getTime() - started, success: true });
    return result;
  } catch (err) {
    const userFacing = err instanceof BacktestRequestError || err instanceof ToolError || err instanceof PlaybookError || err instanceof TradeError;
    const message = userFacing ? err.message : `Tool failed: ${err.message}`;
    await recordToolCall({ ...log, latencyMs: clockNow().getTime() - started, success: false, error: message.slice(0, 300) });
    throw Object.assign(err instanceof Error ? err : new Error(String(err)), { toolMessage: message });
  }
}

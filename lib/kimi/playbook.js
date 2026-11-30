// Per-user research playbook. Delivery preferences stay in profile.preferences.
// This is how that person uses a dark pool print: structures, maturity, what
// they rank by, and named strategies in their own words.

import { KIMI_CONFIG } from './kimi.config.js';
import { emitEvent, getProfile, updateProfile, withDefaultPlaybook } from './store.js';
import { PAYOFF_STRUCTURE_IDS } from './structure-payoff.js';

export class PlaybookError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlaybookError';
  }
}

const SCORED = ['call', 'put', 'straddle'];
export const PLAYBOOK_STRUCTURES = [...SCORED, ...PAYOFF_STRUCTURE_IDS];

const LIMITS = { signal: 400, exit: 200, constraints: 300, definition: 500, name: 40, strategies: 12, legs: 8 };

function clip(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

function maturityFrom(raw, current) {
  if (raw === null) return null;
  const src = { ...(current || {}), ...(raw || {}) };
  const bounds = KIMI_CONFIG.backtests;
  const read = (key) => {
    if (src[key] === undefined || src[key] === null || src[key] === '') return null;
    const n = parseInt(src[key], 10);
    if (!Number.isFinite(n) || n < bounds.minDaysToExpiration || n > bounds.maxDaysToExpiration) {
      throw new PlaybookError(`Maturity ${key.replace('_', ' ')} must be ${bounds.minDaysToExpiration}-${bounds.maxDaysToExpiration} days.`);
    }
    return n;
  };
  const min = read('min');
  const max = read('max');
  const target = read('target');
  if (min !== null && max !== null && min > max) throw new PlaybookError('Maturity min cannot be above max.');
  if (min === null && max === null && target === null) return null;
  return { min, max, target };
}

function cleanStructures(list) {
  if (!Array.isArray(list)) throw new PlaybookError('structures must be a list.');
  const out = [];
  for (const item of list) {
    const id = String(item || '').toLowerCase().trim().replace(/\s+/g, '_');
    if (!PLAYBOOK_STRUCTURES.includes(id)) throw new PlaybookError(`Unknown structure "${item}". Known: ${PLAYBOOK_STRUCTURES.join(', ')}.`);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function cleanRank(value) {
  if (value === null || value === '') return null;
  const rank = String(value || '').toLowerCase().trim();
  if (!KIMI_CONFIG.backtests.rankMetrics.includes(rank)) {
    throw new PlaybookError(`rank_by must be one of ${KIMI_CONFIG.backtests.rankMetrics.join(', ')}.`);
  }
  return rank;
}

function cleanLegs(legs) {
  if (legs === undefined || legs === null) return null;
  if (!Array.isArray(legs) || !legs.length || legs.length > LIMITS.legs) throw new PlaybookError(`A strategy can store 1-${LIMITS.legs} legs.`);
  return legs.map((leg) => {
    const right = String(leg?.right || '').toLowerCase();
    if (!['call', 'put', 'stock'].includes(right)) throw new PlaybookError('A leg right must be call, put, or stock.');
    const quantity = Number(leg.quantity);
    if (!Number.isFinite(quantity) || quantity === 0) throw new PlaybookError('Each leg needs a non-zero quantity.');
    const premium = leg.premium === undefined || leg.premium === null || leg.premium === '' ? null : Number(leg.premium);
    if (premium !== null && (!Number.isFinite(premium) || premium < 0)) throw new PlaybookError('Leg premium must be zero or more.');
    const strike = right === 'stock' ? null : Number(leg.strike);
    if (right !== 'stock' && !(strike > 0)) throw new PlaybookError('Option legs need a strike above zero.');
    return { right, strike, quantity, premium };
  });
}

function strategyName(value) {
  const name = clip(value, LIMITS.name);
  if (!name) throw new PlaybookError('A named strategy needs a name.');
  return name.toLowerCase();
}

export function playbookView(profile) {
  return withDefaultPlaybook(profile?.playbook);
}

/** Fill omitted backtest fields from the playbook. Explicit request fields win. */
export function applyPlaybookBacktestDefaults(playbook, request = {}) {
  const pb = withDefaultPlaybook(playbook);
  const next = { ...request };
  if (next.days_to_expiration === undefined || next.days_to_expiration === null) {
    const band = pb.maturity_days;
    const target = band?.target ?? (band?.min != null && band?.max != null ? Math.round((band.min + band.max) / 2) : band?.min ?? band?.max);
    if (target != null) next.days_to_expiration = target;
  }
  if (!next.rank_by && pb.rank_by) next.rank_by = pb.rank_by;
  if ((!Array.isArray(next.structures) || !next.structures.length) && pb.structures.length) {
    const scored = pb.structures.filter((id) => SCORED.includes(id));
    if (scored.length) next.structures = scored;
  }
  return next;
}

export async function applyPlaybookChanges(userId, args = {}, { source = 'agent' } = {}) {
  const profile = await getProfile(userId);
  if (!profile) throw new PlaybookError('Profile not found', 'NOT_FOUND');
  const current = playbookView(profile);
  const next = {
    ...current,
    structures: [...current.structures],
    strategies: current.strategies.map((s) => ({ ...s })),
    maturity_days: current.maturity_days ? { ...current.maturity_days } : null
  };
  const changed = [];

  if (args.signal_use !== undefined) {
    next.signal_use = args.signal_use === null ? null : clip(args.signal_use, LIMITS.signal);
    changed.push('signal_use');
  }
  if (args.structures !== undefined) {
    next.structures = cleanStructures(args.structures);
    changed.push('structures');
  }
  if (args.maturity_days !== undefined) {
    next.maturity_days = maturityFrom(args.maturity_days, next.maturity_days);
    changed.push('maturity_days');
  }
  if (args.rank_by !== undefined) {
    next.rank_by = cleanRank(args.rank_by);
    changed.push('rank_by');
  }
  if (args.exit !== undefined) {
    next.exit = args.exit === null ? null : clip(args.exit, LIMITS.exit);
    changed.push('exit');
  }
  if (args.constraints !== undefined) {
    next.constraints = args.constraints === null ? null : clip(args.constraints, LIMITS.constraints);
    changed.push('constraints');
  }
  if (args.remove_strategy) {
    const name = strategyName(args.remove_strategy);
    const before = next.strategies.length;
    next.strategies = next.strategies.filter((s) => s.name !== name);
    if (next.strategies.length === before) throw new PlaybookError(`No saved strategy named "${name}".`);
    changed.push('strategies');
  }
  if (args.strategy) {
    const name = strategyName(args.strategy.name);
    const patch = { name };
    if (args.strategy.definition !== undefined) patch.definition = clip(args.strategy.definition, LIMITS.definition);
    if (args.strategy.structure !== undefined) patch.structure = args.strategy.structure ? cleanStructures([args.strategy.structure])[0] : null;
    if (args.strategy.maturity_days !== undefined) patch.maturity_days = maturityFrom(args.strategy.maturity_days, null);
    if (args.strategy.rank_by !== undefined) patch.rank_by = cleanRank(args.strategy.rank_by);
    if (args.strategy.exit !== undefined) patch.exit = clip(args.strategy.exit, LIMITS.exit);
    if (args.strategy.legs !== undefined) patch.legs = cleanLegs(args.strategy.legs);
    const existing = next.strategies.findIndex((s) => s.name === name);
    const merged = existing >= 0 ? { ...next.strategies[existing], ...patch } : { definition: null, structure: null, maturity_days: null, rank_by: null, exit: null, legs: null, ...patch };
    if (!merged.definition && !merged.structure && !merged.legs) throw new PlaybookError('A strategy needs a definition, a structure, or legs.');
    if (existing >= 0) next.strategies[existing] = merged;
    else {
      if (next.strategies.length >= LIMITS.strategies) throw new PlaybookError(`A playbook holds up to ${LIMITS.strategies} named strategies.`);
      next.strategies.push(merged);
    }
    changed.push('strategies');
  }

  if (!changed.length) return { changed: [], playbook: current };
  next.updated_at = new Date().toISOString();
  await updateProfile(userId, { playbook: next });
  await emitEvent('playbook_updated', { userId, properties: { source, fields: [...new Set(changed)] } });
  return { changed: [...new Set(changed)], playbook: next };
}

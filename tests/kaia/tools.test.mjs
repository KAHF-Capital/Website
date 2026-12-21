import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClock, createUser, flushBackgroundTasks, makeSignal, setup } from './helpers.mjs';
import { executeTool, TOOL_DEFINITIONS } from '../../lib/kaia/tools.js';
import { formatTopReads, formatUnusualTrades, parseCommand } from '../../lib/kaia/agent.js';
import { setBackendForTests } from '../../lib/kaia/backend.js';
import { consumeSignal } from '../../lib/kaia/alert-engine.js';
import { submitBacktest, runBacktestJob } from '../../lib/kaia/backtests.js';
import { COL, getProfile } from '../../lib/kaia/store.js';
import { getDb } from '../../lib/kaia/db.js';

const ctxFor = (userId) => ({ userId, timezone: 'America/New_York', channel: 'imessage', pendingJobs: [] });

test('no tool schema lets the model choose a user', () => {
  const json = JSON.stringify(TOOL_DEFINITIONS);
  assert.doesNotMatch(json, /user_?id|uid|owner/i);
});

test('tools refuse to run without a server-side authenticated user', async () => {
  setup();
  await assert.rejects(() => executeTool('get_preferences', {}, {}), /Unauthorized/);
  await assert.rejects(() => executeTool('get_preferences', { user_id: 'user_a' }, {}), /Unauthorized/);
});

test('users can only read alerts that were sent to them', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice', phone: '+14155550101', prefs: { watchlist: { mode: 'custom', tickers: ['CSX'] } } });
  await createUser({ userId: 'bob', phone: '+14155550102', prefs: { watchlist: { mode: 'custom', tickers: ['NVDA'] } } });
  await consumeSignal(makeSignal({ ticker: 'CSX' }));

  const mine = await executeTool('get_alert', { alert_id: 'CSX__2026-11-05' }, ctxFor('alice'));
  assert.equal(mine.ticker, 'CSX');
  await assert.rejects(() => executeTool('get_alert', { alert_id: 'CSX__2026-11-05' }, ctxFor('bob')), /Forbidden/);
  // A model-supplied user id is ignored; the server context decides.
  await assert.rejects(() => executeTool('get_alert', { alert_id: 'CSX__2026-11-05', user_id: 'alice' }, ctxFor('bob')), /Forbidden/);
});

test('users can only read and compare their own backtests', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice', phone: '+14155550101' });
  await createUser({ userId: 'bob', phone: '+14155550102' });
  const { job } = await submitBacktest({ userId: 'alice', request: { ticker: 'NVDA' } });
  await runBacktestJob(job.id);
  await flushBackgroundTasks();

  const own = await executeTool('get_backtest_result', { job_id: job.id }, ctxFor('alice'));
  assert.equal(own.status, 'completed');
  await assert.rejects(() => executeTool('get_backtest_result', { job_id: job.id }, ctxFor('bob')), /Forbidden/);
  await assert.rejects(() => executeTool('compare_backtests', { job_ids: [job.id] }, ctxFor('bob')), /Forbidden/);
});

test('preference updates only ever touch the caller', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice', phone: '+14155550101' });
  await createUser({ userId: 'bob', phone: '+14155550102' });
  await executeTool('update_preferences', { user_id: 'bob', min_notional: 5e8, add_tickers: ['$nvda'] }, ctxFor('alice'));
  const alice = await getProfile('alice');
  const bob = await getProfile('bob');
  assert.equal(alice.preferences.min_notional, 5e8);
  assert.deepEqual(alice.preferences.watchlist.tickers, ['NVDA']);
  assert.equal(alice.preferences.watchlist.mode, 'custom');
  assert.equal(bob.preferences.min_notional, 0);
  await assert.rejects(() => executeTool('update_preferences', { timezone: 'Mars/Olympus' }, ctxFor('alice')), /timezone/);
});

test('run_backtest only accepts fields from the backtest schema', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice' });
  await assert.rejects(() => executeTool('run_backtest', { config: { ticker: 'NVDA', stop_loss: 0.2 } }, ctxFor('alice')), /Unsupported field/);
  await assert.rejects(() => executeTool('run_backtest', { config: { ticker: 'NVDA', structures: ['iron_condor'] } }, ctxFor('alice')), /Unsupported structure/);
});

test('playbook updates stay on the caller and backtests use them when the request omits a field', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice', phone: '+14155550101' });
  await createUser({ userId: 'bob', phone: '+14155550102' });
  const saved = await executeTool('update_playbook', {
    user_id: 'bob',
    signal_use: 'Dark pool prints are the trigger for his windmill.',
    structures: ['call'],
    maturity_days: { target: 45 },
    rank_by: 'win_rate',
    strategy: { name: 'Windmill', definition: 'Uses the print as the entry and holds a call toward the next monthly.' }
  }, ctxFor('alice'));
  assert.deepEqual(saved.changed.sort(), ['maturity_days', 'rank_by', 'signal_use', 'strategies', 'structures']);
  assert.equal(saved.playbook.strategies[0].name, 'windmill');
  const alice = await getProfile('alice');
  const bob = await getProfile('bob');
  assert.equal(bob.playbook.signal_use, null);
  assert.equal(alice.playbook.maturity_days.target, 45);
  const renamed = await executeTool('update_playbook', {
    strategy: { name: 'windmill', exit: 'Hold to the print date plus 45 days.' }
  }, ctxFor('alice'));
  assert.equal(renamed.playbook.strategies[0].definition, 'Uses the print as the entry and holds a call toward the next monthly.');
  assert.equal(renamed.playbook.strategies[0].exit, 'Hold to the print date plus 45 days.');
  await assert.rejects(() => executeTool('update_playbook', { rank_by: 'sortino' }, ctxFor('alice')), /rank_by/);

  const { job_id, days_to_expiration, rank_by, structures } = await executeTool('run_backtest', { config: { ticker: 'NVDA' } }, ctxFor('alice'));
  assert.ok(job_id);
  assert.equal(days_to_expiration, 45);
  assert.equal(rank_by, 'win_rate');
  assert.deepEqual(structures, ['call']);
});

test('structure_payoff reports max loss, max profit, and how often history reached the max', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice' });
  setBackendForTests({
    getAnalysisWindows: async () => ({
      windows: [{ percentMove: 0.06 }, { percentMove: 0.04 }, { percentMove: 0.1 }, { percentMove: -0.01 }],
      overlapping: false
    })
  });
  const scored = await executeTool('structure_payoff', {
    structure: 'custom',
    ticker: 'NVDA',
    spot: 100,
    days_to_expiration: 30,
    legs: [
      { right: 'call', strike: 100, quantity: 1, premium: 2 },
      { right: 'call', strike: 105, quantity: -1, premium: 1 }
    ]
  }, ctxFor('alice'));
  assert.equal(scored.max_loss, 1);
  assert.equal(scored.max_profit, 4);
  assert.equal(scored.probability_of_max_profit, 50);
  assert.equal(scored.samples, 4);
  assert.match(scored.note, /not the call\/put\/straddle backtest/);
});

test('get_top_reads returns the latest session, most unusual first, capped at 10', async () => {
  const day = '2026-11-05';
  const older = '2026-11-04';
  const signals = [
    makeSignal({ ticker: 'QUIET', date: day, volume_ratio: 1.2, asof_hit_rate: 90, structure: 'call' }),
    makeSignal({ ticker: 'LOUD', date: day, volume_ratio: 8.4, asof_hit_rate: 55, structure: 'put' }),
    makeSignal({ ticker: 'OLD', date: older, volume_ratio: 20, asof_hit_rate: 99, structure: 'straddle' })
  ];
  for (let i = 0; i < 12; i += 1) signals.push(makeSignal({ ticker: `N${i}`, date: day, volume_ratio: 2 + i / 10, structure: 'straddle' }));
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), backend: { signals } });
  await createUser({ userId: 'alice' });
  const board = await executeTool('get_top_reads', {}, ctxFor('alice'));
  assert.equal(board.signal_date, day);
  assert.equal(board.reads.length, 10);
  assert.equal(board.reads[0].ticker, 'LOUD');
  assert.equal(board.reads.some((r) => r.ticker === 'OLD'), false);
  assert.equal(parseCommand('what are the top 10 unusual dark pool reads').type, 'top');
  assert.equal(parseCommand('how unusual was the $NVDA volume'), null);
  assert.match(formatTopReads(board), /2026-11-05 dark pool reads/);
  assert.match(formatTopReads(board), /\$LOUD 8.4x/);
});

test('get_unusual_trades returns one session from the history index', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice' });
  setBackendForTests({
    listUnusualTrades: async ({ date, limit }) => ({
      date: date || '2026-11-04',
      requested_date: date,
      adjusted_to_prior_session: false,
      source: 'history-index',
      matched: 40,
      trades: [
        { rank: 1, ticker: 'LOUD', volume_ratio: 9.2, notional_usd: 800e6, avg_price: 42.1 },
        { rank: 2, ticker: 'NEXT', volume_ratio: 4.1, notional_usd: 300e6, avg_price: 18 }
      ].slice(0, limit || 10)
    })
  });
  const board = await executeTool('get_unusual_trades', { date: '2026-11-04' }, ctxFor('alice'));
  assert.equal(board.date, '2026-11-04');
  assert.equal(board.source, 'history-index');
  assert.equal(board.trades[0].ticker, 'LOUD');
  const asked = parseCommand('top unusual trades on 2026-11-04');
  assert.equal(asked.source, 'tape');
  assert.equal(asked.date, '2026-11-04');
  assert.equal(parseCommand("today's reads").source, 'reads');
  assert.match(formatUnusualTrades(board), /2026-11-04 most unusual dark pool trades/);
  assert.match(formatUnusualTrades(board), /\$LOUD 9.2x/);
});

test('stock and option quotes come from the Massive adapters', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice' });
  setBackendForTests({
    quoteStock: async (ticker) => ({ ticker, price: 123.45, basis: 'last trade', session_date: '2026-11-05', bid: 123.4, ask: 123.5, change_pct: 1.2, source: 'massive' }),
    getLiveOptionQuote: async (ticker) => ({
      ticker,
      strategy: 'call',
      currentPrice: 123.45,
      expiration: '2026-12-18',
      strikePrice: 125,
      callPrice: 4.2,
      callBid: 4.1,
      callAsk: 4.3,
      premium: 4.2,
      basis: 'quote mid',
      quote_ok: true,
      underlying_basis: 'last trade',
      session_date: '2026-11-05',
      callImpliedVolatility: 0.31,
      callDelta: 0.48
    })
  });
  const stock = await executeTool('get_stock_quote', { ticker: 'nvda' }, ctxFor('alice'));
  assert.equal(stock.price, 123.45);
  assert.equal(stock.basis, 'last trade');
  const option = await executeTool('get_options_quote', { ticker: 'NVDA', right: 'call', days_to_expiration: 45 }, ctxFor('alice'));
  assert.equal(option.source, 'massive');
  assert.equal(option.call.mid, 4.2);
  assert.equal(option.put, null);
  assert.equal(option.quote_ok, true);
});

test('every tool call is logged with name, args, latency and outcome', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z') });
  await createUser({ userId: 'alice' });
  await executeTool('get_preferences', {}, ctxFor('alice'));
  await executeTool('get_alert', { alert_id: 'nope' }, ctxFor('alice')).catch(() => null);
  await executeTool('no_such_tool', {}, ctxFor('alice')).catch(() => null);
  const calls = await getDb().query(COL.toolCalls);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((c) => [c.tool, c.success]).sort(), [['get_alert', false], ['get_preferences', true], ['no_such_tool', false]]);
  assert.ok(calls.every((c) => typeof c.latency_ms === 'number' && c.user_id === 'alice'));
  const events = (await getDb().query(COL.events)).filter((e) => e.type === 'tool_called' || e.type === 'tool_failed');
  assert.equal(events.length, 3);
});

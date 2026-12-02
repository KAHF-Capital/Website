import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClock, createUser, fakeBackend, setup } from './helpers.mjs';
import { setBackendForTests } from '../../lib/kaia/backend.js';
import { executeTool } from '../../lib/kaia/tools.js';
import { markOpenTrades } from '../../lib/kaia/trades.js';
import { getDb } from '../../lib/kaia/db.js';
import { COL } from '../../lib/kaia/store.js';

const ctxFor = (userId) => ({ userId, timezone: 'America/New_York', channel: 'imessage', pendingJobs: [] });

// Contracts are named "call350", "put340", ... so marks can be set per leg.
function useTradeBackend(state) {
  setBackendForTests({
    ...fakeBackend(),
    quoteTradeLegs: async ({ legs }) => legs.map((leg) => ({ ...leg, contract: `${leg.right}${leg.strike}`, mid: state.mids[`${leg.right}${leg.strike}`], basis: 'quote mid' })),
    markContracts: async (ticker, ids) => Object.fromEntries(ids.filter((id) => state.marks[id] != null).map((id) => [id, { price: state.marks[id], basis: 'quote mid' }])),
    quoteStock: async (ticker) => ({ ticker, price: state.spot, basis: 'last trade', next_earnings: { available: true, date: state.earnings || null } }),
    quoteStockPrice: async (ticker) => ({ ticker, price: state.spot, basis: 'last trade' }),
    closeOn: async (ticker, date) => (state.close ? { date, close: state.close } : null)
  });
}

test('a logged trade fills at the quoted mid, marks to the live mid, and closes at the mid', async () => {
  setup({ clock: new TestClock('2026-12-01T15:00:00Z') });
  useTradeBackend({ mids: { call350: 9.95, call360: 5.15 }, marks: { call350: 12.5, call360: 6.5 }, spot: 351.2, earnings: '2026-12-10' });
  await createUser({ userId: 'alice' });

  const logged = await executeTool('log_trade', {
    ticker: '$aapl',
    label: 'bull call spread',
    legs: [
      { right: 'call', strike: 350, expiration: '2026-12-18', quantity: 1 },
      { right: 'call', strike: 360, expiration: '2026-12-18', quantity: -1 }
    ],
    target_pct: 50
  }, ctxFor('alice'));
  assert.equal(logged.number, 1);
  assert.equal(logged.entry_value_usd, 480, '(9.95 - 5.15) x 100');
  assert.equal(logged.side, 'debit');
  assert.deepEqual(logged.legs.map((l) => [l.entry, l.entry_basis]), [[9.95, 'quote mid'], [5.15, 'quote mid']]);
  assert.equal(logged.earnings_before_expiration, '2026-12-10');

  const listed = await executeTool('list_trades', {}, ctxFor('alice'));
  assert.equal(listed.trades[0].last_mark.value_usd, 600);
  assert.equal(listed.trades[0].last_mark.pnl_usd, 120);
  assert.equal(listed.trades[0].last_mark.pnl_pct, 25);

  await assert.rejects(() => executeTool('close_trade', { trade: '#1' }, ctxFor('bob')), /No trade #1/);
  const closed = await executeTool('close_trade', { trade: '#1' }, ctxFor('alice'));
  assert.equal(closed.status, 'closed');
  assert.equal(closed.realized_pnl_usd, 120);
  await assert.rejects(() => executeTool('close_trade', { trade: '1' }, ctxFor('alice')), /already closed/);
});

test('the scheduled mark texts once at the target and settles at intrinsic after expiration', async () => {
  const clock = new TestClock('2026-12-01T15:00:00Z');
  const { provider } = setup({ clock });
  const state = { mids: { call350: 10 }, marks: { call350: 16 }, spot: 352 };
  useTradeBackend(state);
  await createUser({ userId: 'alice', prefs: { quiet_hours: { enabled: false, start: '22:00', end: '07:00' } } });
  await executeTool('log_trade', { ticker: 'AAPL', legs: [{ right: 'call', strike: 350, expiration: '2026-12-18' }], target_pct: 50 }, ctxFor('alice'));

  const first = await markOpenTrades({ now: new Date(clock.now) });
  assert.equal(first.notified, 1);
  assert.match(provider.sent.at(-1).text, /^Paper trade #1 \$AAPL 350C 12\/18 is up 60% at the mid, past your \+50% target/);
  clock.advance(31 * 60000);
  const second = await markOpenTrades({ now: new Date(clock.now) });
  assert.equal(second.notified, 0, 'the target text goes out once');

  state.close = 361;
  clock.set('2026-12-21T15:00:00Z');
  const settled = await markOpenTrades({ now: new Date(clock.now) });
  assert.equal(settled.settled, 1);
  const [trade] = await getDb().query(COL.trades);
  assert.equal(trade.status, 'expired');
  assert.equal(trade.exit_value, 1100, 'intrinsic 11 x 100');
  assert.equal(trade.realized_pnl_usd, 100);
  assert.match(provider.sent.at(-1).text, /expired with the stock at \$361\. It settled at intrinsic value for \+\$100\.00 \(\+10%\)/);
});

test('trades reject made-up legs and stay with their owner', async () => {
  setup({ clock: new TestClock('2026-12-01T15:00:00Z') });
  useTradeBackend({ mids: {}, marks: {}, spot: 100 });
  await createUser({ userId: 'alice' });
  await assert.rejects(() => executeTool('log_trade', { ticker: 'AAPL', legs: [{ right: 'call' }] }, ctxFor('alice')), /strike/);
  await assert.rejects(() => executeTool('log_trade', { ticker: 'AAPL', legs: [{ right: 'call', strike: 100, expiration: '2026-12-18', quantity: 1.5 }] }, ctxFor('alice')), /whole number/);
  const none = await executeTool('list_trades', { user_id: 'alice' }, ctxFor('bob'));
  assert.equal(none.count, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { realizedVolatility, strikeLadder, earningsTiming, mapEarningsRow, selectEarnings, sanitizeOptionQuote } from '../../lib/polygon-data-service.js';
import { historicalEntryPremiums, pickContracts } from '../../lib/kaia/historical-premiums.js';
import { deriveMetrics } from '../../lib/kaia/backtests.js';

test('realized volatility is the annualized sample standard deviation of close-to-close log returns', () => {
  const closes = [100, 110, 90, 100];
  const logs = [Math.log(110 / 100), Math.log(90 / 110), Math.log(100 / 90)];
  const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  const variance = logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (logs.length - 1);
  const expected = Number((Math.sqrt(variance) * Math.sqrt(252)).toFixed(4));
  assert.equal(realizedVolatility(closes, 3), expected);
  assert.equal(realizedVolatility(closes, 20), null);
  assert.equal(realizedVolatility([100, 100, 100, 100], 3), 0);
});

test('strike ladder keeps the nearest strike and one neighbor on each side', () => {
  const contracts = [90, 95, 100, 105, 110, 115].map((strike) => ({ contract_type: 'call', strike_price: strike }));
  const ladder = strikeLadder(contracts, 'call', 100, 1);
  assert.deepEqual(ladder.map((c) => c.strike_price), [95, 100, 105]);
  assert.equal(ladder.find((c) => c.center).strike_price, 100);
});

test('a straddle uses an expiration and strike listed for both the call and the put', () => {
  const listed = [
    { ticker: 'C100A', contract_type: 'call', strike_price: 100, expiration_date: '2024-07-05' },
    { ticker: 'C101A', contract_type: 'call', strike_price: 101, expiration_date: '2024-07-05' },
    { ticker: 'P101A', contract_type: 'put', strike_price: 101, expiration_date: '2024-07-05' },
    { ticker: 'C100B', contract_type: 'call', strike_price: 100, expiration_date: '2024-07-12' },
    { ticker: 'P100B', contract_type: 'put', strike_price: 100, expiration_date: '2024-07-12' }
  ];
  const pick = pickContracts(listed, ['call', 'put'], '2024-07-03', 100.2);
  assert.equal(pick.expiration, '2024-07-05');
  assert.equal(pick.strike, 101);
  assert.deepEqual(pick.contracts.map((c) => c.ticker), ['C101A', 'P101A']);
  assert.equal(pickContracts(listed, ['put'], '2024-07-03', 100).strike, 101);
});

test('a window priced with its own entry premium ignores today\'s premium', () => {
  const windows = [{ endDate: '2024-01-02', startDate: '2024-02-01', endPrice: 100, startPrice: 110, percentMove: 0.1 }];
  const premiums = new Map([['2024-01-02', { premium: 2, strike: 100 }]]);
  const derived = deriveMetrics({ structure: 'call', windows, premium: 10, strike: 100, dte: 30, premiumByEntry: premiums });
  assert.equal(derived.avg_return, 400);
  assert.equal(derived.historical_premiums, 1);
});

test('a tight option market is quoted at the mid, not a last trade outside the spread', () => {
  const quote = sanitizeOptionQuote({
    right: 'call',
    strike: 335,
    bid: 12.15,
    ask: 13,
    price: 13.34,
    basis: 'last trade',
    implied_volatility: 0.2252,
    delta: 0.62,
    gamma: 0.02,
    theta: -0.15,
    vega: 0.39
  }, { underlyingPrice: 340.15, regularSession: true });
  assert.equal(quote.quote_ok, true);
  assert.equal(quote.price, 12.57);
  assert.equal(quote.basis, 'quote mid');
});

test('a one-sided or very wide option market is not quoted', () => {
  const wide = sanitizeOptionQuote({
    right: 'put',
    strike: 130,
    bid: 0.1,
    ask: 4.5,
    price: 2.44,
    basis: 'last trade',
    implied_volatility: 0.08,
    delta: -0.78
  }, { underlyingPrice: 127.87, regularSession: true });
  assert.equal(wide.quote_ok, false);
  assert.equal(wide.price, null);
  assert.match(wide.quote_problem, /too far apart/);

  const oneSided = sanitizeOptionQuote({
    right: 'call',
    strike: 130,
    bid: null,
    ask: 0.1,
    price: 0.1,
    basis: 'last trade',
    implied_volatility: 0.042,
    delta: 0.11
  }, { underlyingPrice: 127.87, regularSession: true });
  assert.equal(oneSided.quote_ok, false);
  assert.equal(oneSided.price, null);
});

test('an unknown earnings time is not treated as before the open', () => {
  assert.equal(earningsTiming('00:00:00'), null);
  assert.equal(earningsTiming(null), null);
  assert.equal(earningsTiming('07:00:00'), 'before open');
  assert.equal(earningsTiming('11:00:00'), 'during session');
  assert.equal(earningsTiming('16:05:00'), 'after close');
});

test('an earnings row keeps the estimate, the actual, and the surprise', () => {
  const row = mapEarningsRow({
    ticker: 'AAPL',
    company_name: 'Apple',
    date: '2026-10-30',
    time: '16:30:00',
    date_status: 'confirmed',
    fiscal_period: 'Q4',
    fiscal_year: 2026,
    estimated_eps: 1.76,
    actual_eps: 1.85,
    eps_surprise_percent: 0.0511,
    estimated_revenue: 94500000000,
    actual_revenue: 94900000000
  });
  assert.equal(row.timing, 'after close');
  assert.equal(row.date_status, 'confirmed');
  assert.equal(row.estimated_eps, 1.76);
  assert.equal(row.actual_eps, 1.85);
  assert.equal(row.eps_surprise_percent, 0.0511);
  assert.equal(mapEarningsRow({ date: '2026-Q4', ticker: 'AAPL' }), null);
});

test('earnings in a window split into the next report and the quarters already out', () => {
  const events = [
    { date: '2026-01-30' },
    { date: '2026-05-01' },
    { date: '2026-07-30' },
    { date: '2026-10-30' },
    { date: '2027-01-28' },
    { date: '2027-04-29' }
  ];
  const picked = selectEarnings(events, { asOf: '2026-12-01', recent: 2, upcoming: 1 });
  assert.deepEqual(picked.recent.map((row) => row.date), ['2026-07-30', '2026-10-30']);
  assert.deepEqual(picked.upcoming.map((row) => row.date), ['2027-01-28']);
  assert.deepEqual(selectEarnings(events, { asOf: '2026-12-01', from: '2026-12-01', to: '2026-12-08', recent: 0, upcoming: 1 }).upcoming, []);
});

test('a straddle premium is the call close plus the put close on the entry date', async () => {
  const windows = [{ endDate: '2024-06-03', endPrice: 100, startDate: '2024-07-03', startPrice: 110, percentMove: 0.1 }];
  const asked = [];
  const premiums = await historicalEntryPremiums({
    ticker: 'AAPL',
    structure: 'straddle',
    windows,
    dte: 30,
    fetchContracts: async (query) => {
      asked.push(query);
      return [
        { ticker: 'O:AAPL240703C00100000', contract_type: 'call', strike_price: 100, expiration_date: '2024-07-03' },
        { ticker: 'O:AAPL240703P00100000', contract_type: 'put', strike_price: 100, expiration_date: '2024-07-03' }
      ];
    },
    fetchClose: async (contract) => (contract.includes('C00100000') ? 3 : contract.includes('P00100000') ? 2 : null)
  });
  assert.equal(asked[0].expiration, '2024-07-03', 'targets the window exit date');
  assert.equal(premiums.get('2024-06-03').premium, 5);
  assert.equal(premiums.get('2024-06-03').strike, 100);
  assert.equal(premiums.get('2024-06-03').expiration, '2024-07-03');
});

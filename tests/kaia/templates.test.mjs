import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers.mjs';
import { renderAlertText, renderDigestText } from '../../lib/kaia/alert-engine.js';
import { applyHeadline, cashDealPrice } from '../../lib/kaia/headlines.js';

test('renders every clause the backend payload supports', () => {
  const text = renderAlertText(
    { ticker: 'CSX', date: '2026-10-22', dark_pool_value: 630282815.8, dark_pool_avg_price: 51.568, volume_ratio: 3.02, structure: 'straddle', strike: 52, expiration: '2026-11-20', entry_premium: 2.69, asof_hit_rate: 64 },
    { link: 'https://kaia.test/k/abc1234' }
  );
  assert.equal(
    text,
    'Kaia: $CSX dark pool print ($630M) on Oct 22, avg $51.57. Volume 3.0x the 7-day average. KAHF read: ATM straddle $52 exp Nov 20 at $2.69, 64% hist. hit rate. Reply MORE for details or BT to backtest this setup. https://kaia.test/k/abc1234'
  );
});

test('reproduces the spec example when the payload has intraday fields', () => {
  const text = renderAlertText({
    ticker: 'NVDA',
    total_volume: 1200000,
    dark_pool_value: 148000000,
    print_time: '10:42',
    price_reaction_pct: 0.08,
    reaction_window_minutes: 30,
    normal_move_pct: 0.6
  });
  assert.equal(text, 'Kaia: $NVDA dark pool print, 1.2M sh ($148M) at 10:42. Price +0.08% in 30 min vs ±0.6% normal. Reply MORE for details or BT to backtest this setup.');
});

test('drops clauses with missing fields instead of computing them', () => {
  const text = renderAlertText({ ticker: 'NVDA', dark_pool_avg_price: 120, total_volume: 1000000 });
  assert.equal(text, 'Kaia: $NVDA dark pool print, 1.0M sh, avg $120.00. Reply MORE for details or BT to backtest this setup.');
  // Notional is not derived from shares x price.
  assert.doesNotMatch(text, /\$120M|\(\$/);
  assert.doesNotMatch(text, /Volume|KAHF read|Price/);
});

test('drops only the optional sub-clause that is missing', () => {
  const text = renderAlertText({ ticker: 'AAPL', price_reaction_pct: -0.12, reaction_window_minutes: 30, structure: 'call' });
  assert.match(text, /Price -0\.12% in 30 min\./);
  assert.doesNotMatch(text, /normal/);
  assert.match(text, /KAHF read: long call\./);
});

test('ignores values of the wrong type rather than guessing', () => {
  const text = renderAlertText({ ticker: 'TSLA', dark_pool_value: 'n/a', volume_ratio: null, asof_hit_rate: 'high' });
  assert.equal(text, 'Kaia: $TSLA dark pool print. Reply MORE for details or BT to backtest this setup.');
});

test('returns null without a ticker', () => {
  assert.equal(renderAlertText({ dark_pool_value: 100000000 }), null);
});

const RHYTHM = {
  title: 'AstraZeneca Agrees to Acquire Rhythm Pharma in $10.1B Deal',
  description: 'AstraZeneca has agreed to acquire Rhythm Pharmaceuticals for $10.1 billion in upfront cash, or $128 per share, plus a contingent value right worth up to $14 per share.',
  keywords: ['acquisition'],
  published: '2026-12-15T16:06:00Z',
  publisher: 'Zacks Investment Research'
};

test('a cash deal uses the per-share price, not the billions or the contingent amount', () => {
  assert.equal(cashDealPrice(`${RHYTHM.title}. ${RHYTHM.description}`), 128);
});

test('a call struck above the cash deal is left off the alert and the headline is quoted', () => {
  const signal = applyHeadline(
    { ticker: 'RYTM', date: '2026-12-16', structure: 'call', strike: 130, dark_pool_value: 50e6 },
    [RHYTHM]
  );
  assert.equal(signal.structure, null);
  assert.equal(signal.structure_withheld, 'call');
  assert.equal(signal.deal_price, 128);
  const text = renderAlertText(signal);
  assert.match(text, /Zacks Investment Research: AstraZeneca Agrees to Acquire Rhythm Pharma/);
  assert.match(text, /Cash deal is \$128 a share, so the \$130 call is above the deal and is not the read/);
  assert.doesNotMatch(text, /KAHF read/);
});

test('a call struck below the cash deal keeps the read and still quotes the deal', () => {
  const signal = applyHeadline(
    { ticker: 'RYTM', date: '2026-12-16', structure: 'call', strike: 100 },
    [RHYTHM]
  );
  assert.equal(signal.structure, 'call');
  const text = renderAlertText(signal);
  assert.match(text, /KAHF read: long call \$100/);
  assert.match(text, /Cash deal is \$128 a share/);
  assert.doesNotMatch(text, /not the read/);
});

test('digest lists each signal from its own fields', () => {
  const text = renderDigestText(
    [
      { ticker: 'CSX', dark_pool_value: 630e6, volume_ratio: 3.02 },
      { ticker: 'GL', volume_ratio: 12.09 }
    ],
    { link: 'https://kaia.test/k/d1' }
  );
  assert.equal(text, 'Kaia digest: 2 dark pool signals. $CSX $630M 3.0x; $GL 12.1x. Reply MORE $TICKER for details or BT $TICKER to backtest. https://kaia.test/k/d1');
});

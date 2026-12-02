import test from 'node:test';
import assert from 'node:assert/strict';
import { probabilitiesFromWindows, summarizePayoff, templateLegs } from '../../lib/kaia/structure-payoff.js';

test('a bull call spread has a finite max profit above the short strike and max loss equal to the debit', () => {
  const legs = [
    { right: 'call', strike: 100, quantity: 1, premium: 2 },
    { right: 'call', strike: 105, quantity: -1, premium: 1 }
  ];
  const summary = summarizePayoff(legs);
  assert.equal(summary.net_debit, 1);
  assert.equal(summary.max_loss, 1);
  assert.equal(summary.max_loss_unlimited, false);
  assert.equal(summary.max_profit, 4);
  assert.equal(summary.max_profit_unlimited, false);
  assert.deepEqual(summary.max_profit_region, [{ from: 105, to: null }]);
  const probs = probabilitiesFromWindows(legs, summary, [
    { percentMove: 0.06 },
    { percentMove: 0.04 },
    { percentMove: 0.1 },
    { percentMove: -0.01 }
  ], 100);
  assert.equal(probs.probability_of_max_profit, 50);
  assert.equal(probs.samples, 4);
});

test('an iron condor earns its credit between the short strikes and loses the wing width beyond them', () => {
  const legs = templateLegs('iron_condor', 100, 5).map((leg, i) => ({ ...leg, premium: [0.4, 1.2, 1.2, 0.4][i] }));
  const summary = summarizePayoff(legs);
  assert.equal(summary.net_debit, -1.6);
  assert.equal(summary.max_profit, 1.6);
  assert.equal(summary.max_loss, 3.4);
  assert.deepEqual(summary.max_profit_region, [{ from: 95, to: 105 }]);
  const probs = probabilitiesFromWindows(legs, summary, [
    { percentMove: 0 },
    { percentMove: -0.02 },
    { percentMove: 0.1 },
    { percentMove: 0.2 }
  ], 100);
  assert.equal(probs.probability_of_max_profit, 50);
});

test('a long strangle has unlimited max profit, so the probability of max profit is empty', () => {
  const legs = [
    { right: 'put', strike: 95, quantity: 1, premium: 1.5 },
    { right: 'call', strike: 105, quantity: 1, premium: 1.5 }
  ];
  const summary = summarizePayoff(legs);
  assert.equal(summary.max_profit, null);
  assert.equal(summary.max_profit_unlimited, true);
  assert.equal(summary.max_loss, 3);
  const probs = probabilitiesFromWindows(legs, summary, [{ percentMove: 0.2 }, { percentMove: 0 }], 100);
  assert.equal(probs.probability_of_max_profit, null);
  assert.equal(probs.probability_of_profit, 50);
});

test('a call butterfly maxes at the body strike only', () => {
  const legs = [
    { right: 'call', strike: 90, quantity: 1, premium: 12 },
    { right: 'call', strike: 100, quantity: -2, premium: 6 },
    { right: 'call', strike: 110, quantity: 1, premium: 2 }
  ];
  const summary = summarizePayoff(legs);
  assert.equal(summary.max_profit, 8);
  assert.equal(summary.max_loss, 2);
  assert.equal(summary.max_profit_is_a_point, true);
  assert.deepEqual(summary.max_profit_region, [{ from: 100, to: 100 }]);
});

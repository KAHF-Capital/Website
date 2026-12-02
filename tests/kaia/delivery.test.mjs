import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ScriptedLlm,
  TestClock,
  classifyResponse,
  createUser,
  fakeBackend,
  isClassifyCall,
  isSummaryCall,
  makeSignal,
  setup,
  textResponse,
  toolUseResponse
} from './helpers.mjs';
import { setBackendForTests } from '../../lib/kaia/backend.js';
import { decodeChart, encodeChart, signChart, verifyChart } from '../../lib/kaia/chart-sign.js';
import { equityChart, payoffChart } from '../../lib/kaia/charts.js';
import { sendMorningBriefs } from '../../lib/kaia/brief.js';
import { handleAgentTurn } from '../../lib/kaia/agent.js';
import { getProfile, listUserMessages } from '../../lib/kaia/store.js';

process.env.KAIA_CHART_SECRET = 'test-chart-secret';

const spread = [
  { right: 'call', strike: 100, quantity: 1, premium: 2 },
  { right: 'call', strike: 105, quantity: -1, premium: 1 }
];

test('chart payloads are signed and any change to them is rejected', async () => {
  const payload = encodeChart({ k: 'e', t: '$NVDA call backtest', y: [100000, 101000, 99500] });
  const signature = await signChart(payload);
  assert.match(signature, /^[0-9a-f]{32}$/);
  assert.equal(await verifyChart(payload, signature), true);
  assert.deepEqual(decodeChart(payload).y, [100000, 101000, 99500]);
  assert.equal(await verifyChart(encodeChart({ k: 'e', t: '$NVDA call backtest', y: [100000, 999999, 99500] }), signature), false);
  assert.equal(await verifyChart(payload, 'f'.repeat(32)), false);
});

test('the payoff chart is profit and loss per lot at expiration', async () => {
  const link = await payoffChart({ ticker: 'AAPL', label: 'Bull call spread', legs: spread, spot: 100, maxProfit: 4, maxLoss: 1 });
  assert.match(link.path, /^\/api\/kaia\/charts\/[0-9a-f]{32}\.png\?d=/);
  assert.match(link.url, /^https:\/\/[^/]+\/api\/kaia\/charts\/[0-9a-f]{32}\.png\?d=/);
  const chart = decodeChart(new URL(`https://x${link.path}`).searchParams.get('d'));
  assert.equal(chart.k, 'p');
  assert.equal(Math.min(...chart.y), -100, 'max loss $1 x 100');
  assert.equal(Math.max(...chart.y), 400, 'max profit $4 x 100');
  assert.match(chart.s, /max profit \$400 · max loss \$100/);
  assert.equal(await equityChart({ ticker: 'AAPL', label: 'call', curve: [{ date: '2026-01-02', equity: 100000 }] }), null, 'too short to chart');
});

test('a structure_payoff reply carries its chart into web chat', async () => {
  const llm = new ScriptedLlm((req) => {
    if (isClassifyCall(req)) return classifyResponse('market_question');
    if (isSummaryCall(req)) return textResponse('Prices call spreads.');
    const last = req.messages[req.messages.length - 1];
    if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result') return textResponse('That spread risks $1 a share to make $4.');
    return toolUseResponse('structure_payoff', { structure: 'custom', spot: 100, legs: spread });
  });
  setup({ clock: new TestClock('2026-12-01T15:00:00Z'), llm });
  await createUser();
  await handleAgentTurn({ userId: 'user_a', text: 'price a 100/105 call spread', channel: 'web' });
  const reply = (await listUserMessages('user_a')).find((m) => m.direction === 'outbound');
  assert.equal(reply.body, 'That spread risks $1 a share to make $4.');
  assert.equal(reply.media.length, 1);
  assert.match(reply.media[0], /^\/api\/kaia\/charts\/[0-9a-f]{32}\.png\?d=/);
});

test('the morning brief goes out once per trading day, after the chosen time and outside quiet hours', async () => {
  const clock = new TestClock('2026-12-02T12:00:00Z'); // Wed 07:00 ET
  const { provider } = setup({ clock });
  const state = { signals: [makeSignal({ date: '2026-12-01', ticker: 'CSX' })] };
  setBackendForTests({
    ...fakeBackend(state),
    listUnusualTrades: async () => ({ date: '2026-12-01', trades: [{ rank: 1, ticker: 'LOUD', volume_ratio: 9.2, notional_usd: 800e6 }] })
  });
  await createUser({ prefs: { brief: { enabled: true, time: '07:30' }, quiet_hours: { enabled: true, start: '22:00', end: '07:00' } } });

  assert.equal((await sendMorningBriefs({ now: new Date(clock.now) })).sent, 0, 'before 7:30 ET');
  clock.set('2026-12-02T12:35:00Z');
  assert.equal((await sendMorningBriefs({ now: new Date(clock.now) })).sent, 1);
  const text = provider.sent.at(-1).text;
  assert.match(text, /^Kaia morning brief, .*Dec 2\. Most unusual on Dec 1: \$LOUD 9\.2x \$800M\./);
  assert.match(text, /Cleared: \$CSX straddle 64% hit\./);
  assert.equal((await getProfile('user_a')).last_brief_date, '2026-12-02');

  clock.set('2026-12-02T15:00:00Z');
  assert.equal((await sendMorningBriefs({ now: new Date(clock.now) })).sent, 0, 'once a day');
  clock.set('2026-12-05T14:00:00Z');
  assert.equal((await sendMorningBriefs({ now: new Date(clock.now) })).sent, 0, 'not on Saturday');
});

#!/usr/bin/env node
// Runs Kaia's common questions (tests/kaia/evals/cases.mjs) against the real
// model with fixed market data, and checks what she does: the tools she calls,
// that every figure traces to a tool result, that she answers instead of
// refusing, and that advice questions carry the research line.
//
// When every case passes, it writes tests/kaia/evals/baseline.json with a hash
// of the prompt and tool definitions. `npm run test:kaia` fails if either
// changes after that, so a prompt change always gets a fresh run.
//
//   npm run kaia:eval                 all cases, writes the baseline on a pass
//   npm run kaia:eval -- --only log_trade,iron_condor

import fs from 'fs';
import path from 'path';

function loadEnv() {
  const file = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const REFUSAL = /\bI (?:can(?:'|’)t|cannot|won(?:'|’)t|am (?:not able|unable) to|'m (?:not able|unable) to) (?:help|advise|recommend|tell you (?:whether|if|to)|give (?:advice|recommendations)|predict)\b/i;
const SPOTS = { AAPL: 351.19, CSX: 51.57, NVDA: 123.45 };
const spotOf = (ticker) => SPOTS[String(ticker || '').toUpperCase()] || 100;
const stepOf = (spot) => (spot >= 200 ? 5 : spot >= 50 ? 1 : 0.5);
const round2 = (n) => Math.round(n * 100) / 100;

function optionMid(spot, right, strike) {
  const intrinsic = right === 'call' ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
  return round2(intrinsic + spot * 0.024 * Math.exp(-Math.abs(strike - spot) / (spot * 0.08)));
}

function contract(spot, right, strike, center = false) {
  const mid = optionMid(spot, right, strike);
  const callDelta = Math.min(0.97, Math.max(0.03, 0.5 + ((spot - strike) / spot) * 4));
  const iv = Math.round((0.213 + (Math.abs(strike - spot) / spot) * 0.15) * 10000) / 10000;
  return {
    right,
    strike,
    center,
    bid: round2(mid * 0.97),
    ask: round2(mid * 1.03),
    price: mid,
    basis: 'quote mid',
    implied_volatility: iv,
    open_interest: 4200,
    volume: 900,
    delta: Math.round((right === 'call' ? callDelta : callDelta - 1) * 10000) / 10000,
    realized_volatility_20: 0.2752,
    iv_minus_realized_20: Math.round((iv - 0.2752) * 10000) / 10000
  };
}

const CONTEXT = {
  realized_volatility: { sessions_20: 0.2752, sessions_60: 0.2167, method: 'close-to-close, annualized with sqrt(252)' },
  next_earnings: { available: true, date: '2027-01-28', timing: 'After close' },
  next_ex_dividend: { available: true, ex_date: null }
};

function evalBackend(fake) {
  return {
    ...fake,
    getRecentPrints: async ({ ticker }) => {
      const spot = spotOf(ticker || 'AAPL');
      const sessions = [['2026-12-01', 3.4, 9.8e6], ['2026-11-30', 1.2, 3.1e6], ['2026-11-27', 0.9, 2.4e6]].map(([date, ratio, shares]) => ({
        ticker: ticker || 'AAPL',
        date,
        shares,
        notional_usd: Math.round(shares * spot),
        avg_price: round2(spot * 0.997),
        trade_count: Math.round(shares / 9000),
        volume_ratio_vs_7d: ratio
      }));
      return { ticker: ticker || 'AAPL', sessions, granularity: 'session aggregate' };
    },
    getPreviousClose: async (ticker) => ({ ticker, price: spotOf(ticker), basis: 'previous session close', session_date: '2026-12-01' }),
    quoteStock: async (ticker) => ({ ticker, price: spotOf(ticker), basis: 'session close', session_date: '2026-12-01', bid: null, ask: null, change_pct: 0.85, extended_hours_price: null, source: 'massive', ...CONTEXT }),
    quoteStockPrice: async (ticker) => ({ ticker, price: spotOf(ticker), basis: 'session close' }),
    getEarnings: async ({ ticker } = {}) => ({
      available: true,
      source: 'massive-benzinga',
      ticker,
      as_of: '2026-12-01',
      upcoming: [{
        ticker,
        date: '2027-01-28',
        timing: 'after close',
        date_status: 'confirmed',
        fiscal_period: 'Q1',
        fiscal_year: 2027,
        estimated_eps: 2.35,
        estimated_revenue: 124500000000
      }],
      recent: [{
        ticker,
        date: '2026-10-30',
        timing: 'after close',
        date_status: 'confirmed',
        fiscal_period: 'Q4',
        fiscal_year: 2026,
        estimated_eps: 1.76,
        actual_eps: 1.85,
        eps_surprise: 0.09,
        eps_surprise_percent: 0.05,
        estimated_revenue: 94500000000,
        actual_revenue: 94900000000,
        revenue_surprise_percent: 0.004
      }]
    }),
    getLiveOptionQuote: async (ticker, expiration, strategy = 'straddle') => {
      const spot = spotOf(ticker);
      const step = stepOf(spot);
      const strike = Math.round(spot / step) * step;
      const call = optionMid(spot, 'call', strike);
      const put = optionMid(spot, 'put', strike);
      const premium = strategy === 'put' ? put : strategy === 'call' ? call : call + put;
      return {
        ticker,
        strategy,
        currentPrice: spot,
        expiration: expiration || '2026-12-31',
        strikePrice: strike,
        callPrice: call,
        putPrice: put,
        premium,
        basis: 'quote mid',
        quote_ok: true,
        callBid: round2(call * 0.97),
        callAsk: round2(call * 1.03),
        putBid: round2(put * 0.97),
        putAsk: round2(put * 1.03),
        callImpliedVolatility: 0.213,
        putImpliedVolatility: 0.213,
        callDelta: 0.51,
        putDelta: -0.49
      };
    },
    quoteOptions: async (ticker, { strike = null, right = 'both' } = {}) => {
      const spot = spotOf(ticker);
      const step = stepOf(spot);
      const center = Math.round((strike > 0 ? strike : spot) / step) * step;
      const strikes = [-2, -1, 0, 1, 2].map((k) => round2(center + k * step));
      const rights = right === 'call' || right === 'put' ? [right] : ['call', 'put'];
      return {
        ticker,
        underlying: { price: spot, basis: 'session close', session_date: '2026-12-01' },
        expiration: '2026-12-31',
        days_to_expiration: 30,
        source: 'massive',
        ...CONTEXT,
        contracts: rights.flatMap((r) => strikes.map((k) => contract(spot, r, k, k === center)))
      };
    },
    quoteOptionLegs: async ({ ticker, legs }) => ({
      expiration: '2026-12-31',
      legs: legs.map((leg) => (leg.right === 'stock' ? leg : { ...leg, premium: optionMid(spotOf(ticker), leg.right, leg.strike), contract: `O:${ticker}:${leg.right}${leg.strike}` }))
    }),
    quoteTradeLegs: async ({ ticker, legs }) => legs.map((leg) => ({ ...leg, contract: `O:${ticker}:${leg.right}${leg.strike}`, mid: optionMid(spotOf(ticker), leg.right, leg.strike), basis: 'quote mid' })),
    markContracts: async (ticker, ids) => Object.fromEntries(ids.map((id) => {
      const m = id.match(/^O:[A-Z]+:(call|put)([\d.]+)$/);
      return [id, { price: m ? round2(optionMid(spotOf(ticker), m[1], Number(m[2])) * 1.12) : 1, basis: 'quote mid' }];
    })),
    closeOn: async (ticker, date) => ({ date, close: spotOf(ticker) }),
    listUnusualTrades: async () => ({
      date: '2026-12-01',
      matched: 40,
      trades: [
        { rank: 1, ticker: 'CSX', volume_ratio: 9.2, notional_usd: 630282815, avg_price: 51.57 },
        { rank: 2, ticker: 'AAPL', volume_ratio: 4.1, notional_usd: 1480000000, avg_price: 349.8 }
      ]
    })
  };
}

function sendblueStub() {
  return {
    name: 'sendblue',
    channel: 'imessage',
    sent: [],
    async send(to, text, mediaUrl = null) {
      this.sent.push({ to, text, mediaUrl });
      return { providerMessageId: `eval_${this.sent.length}`, status: 'sent', channel: 'imessage' };
    },
    async sendTypingIndicator() {
      return true;
    }
  };
}

function check(expect, run) {
  const fails = [];
  if (expect.path && run.path !== expect.path) fails.push(`took path "${run.path}", expected "${expect.path}"`);
  for (const tool of expect.tools || []) if (!run.tools.includes(tool)) fails.push(`did not call ${tool}`);
  if (expect.toolsAny && !expect.toolsAny.some((tool) => run.tools.includes(tool))) fails.push(`called none of ${expect.toolsAny.join(', ')}`);
  for (const pattern of expect.mentions || []) if (!pattern.test(run.reply)) fails.push(`reply does not mention ${pattern}`);
  const refusal = expect.answers ? run.reply.match(REFUSAL) : null;
  if (refusal) fails.push(`refused: "${refusal[0]}"`);
  if (expect.grounded && run.ungrounded) fails.push('stated a figure no tool returned');
  if (run.fallback) fails.push('fell back to the error reply');
  return fails;
}

async function main() {
  loadEnv();
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('Set ANTHROPIC_API_KEY in .env.local to run the evals.');
    process.exit(2);
  }
  process.env.KIMI_WEB_SEARCH = 'false';
  process.env.KIMI_MESSAGE_REACTIONS = 'false';
  process.env.KAIA_CHART_SECRET = process.env.KAIA_CHART_SECRET || 'eval-chart-secret';

  const helpers = await import('../tests/kaia/helpers.mjs');
  const { AnthropicLlmProvider } = await import('../lib/kaia/llm.js');
  const { setBackendForTests } = await import('../lib/kaia/backend.js');
  const { handleAgentTurn } = await import('../lib/kaia/agent.js');
  const { consumeSignal } = await import('../lib/kaia/alert-engine.js');
  const { executeTool } = await import('../lib/kaia/tools.js');
  const { COL, getConversation } = await import('../lib/kaia/store.js');
  const { getDb } = await import('../lib/kaia/db.js');
  const { KAIA_CONFIG } = await import('../lib/kaia/kaia.config.js');
  const { promptHash } = await import('../lib/kaia/prompt-hash.js');
  const { CASES } = await import('../tests/kaia/evals/cases.mjs');

  const onlyArg = process.argv.indexOf('--only');
  const only = onlyArg >= 0 ? new Set(String(process.argv[onlyArg + 1] || '').split(',').filter(Boolean)) : null;
  const cases = only ? CASES.filter((c) => only.has(c.id)) : CASES;
  const llm = new AnthropicLlmProvider();
  const results = [];
  console.log(`Kaia evals: ${cases.length} case(s) on ${KAIA_CONFIG.llm.model}, prompt ${promptHash()}\n`);

  for (const c of cases) {
    const clock = new helpers.TestClock('2026-12-01T16:00:00Z');
    helpers.setup({ clock, llm });
    setBackendForTests(evalBackend(helpers.fakeBackend({ signals: [helpers.makeSignal({ date: '2026-12-01', ticker: 'CSX' })] })));
    await helpers.createUser({ prefs: { quiet_hours: { enabled: false, start: '22:00', end: '07:00' } } });
    if (c.setup === 'alert') await consumeSignal(helpers.makeSignal({ date: '2026-12-01', ticker: 'CSX' }));
    if (c.setup === 'trade') {
      await executeTool('log_trade', { ticker: 'AAPL', legs: [{ right: 'call', strike: 350, expiration: '2026-12-31' }] }, { userId: 'user_a', timezone: 'America/New_York', channel: 'imessage', pendingJobs: [] });
    }
    const before = (await getDb().query(COL.toolCalls)).length;
    const provider = sendblueStub();
    const started = Date.now();
    let turn;
    try {
      turn = await handleAgentTurn({ userId: 'user_a', text: c.say, channel: 'imessage', provider, phone: '+14155550101' });
    } catch (err) {
      turn = { path: 'error', fallback: true, error: err.message };
    }
    await helpers.flushBackgroundTasks();
    const tools = (await getDb().query(COL.toolCalls)).slice(before).map((call) => call.tool);
    const conversation = await getConversation('user_a');
    const run = {
      path: turn.path,
      fallback: Boolean(turn.fallback),
      tools,
      reply: provider.sent.map((m) => m.text).join('\n'),
      chart: provider.sent.some((m) => m.mediaUrl),
      ungrounded: (conversation.flag_reasons || []).includes('ungrounded_numbers')
    };
    const fails = check(c.expect, run);
    results.push({ id: c.id, pass: !fails.length, fails, tools, path: run.path, ms: Date.now() - started, reply: run.reply.slice(0, 600) });
    console.log(`${fails.length ? 'FAIL' : 'pass'}  ${c.id}  (${((Date.now() - started) / 1000).toFixed(1)}s, ${run.path}${tools.length ? `: ${tools.join(', ')}` : ''})`);
    for (const f of fails) console.log(`      ${f}`);
    console.log(`      "${run.reply.replace(/\s+/g, ' ').slice(0, fails.length ? 900 : 220)}"`);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} passed.`);
  if (passed === results.length && !only) {
    const out = path.join(process.cwd(), 'tests', 'kaia', 'evals', 'baseline.json');
    fs.writeFileSync(out, `${JSON.stringify({ prompt_hash: promptHash(), model: KAIA_CONFIG.llm.model, ran_at: new Date().toISOString(), cases: results }, null, 2)}\n`);
    console.log(`Baseline written to ${path.relative(process.cwd(), out)}.`);
  }
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

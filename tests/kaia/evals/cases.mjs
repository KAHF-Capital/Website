// The questions Kaia gets most, and what a good answer has to do. Run with
// `npm run kaia:eval`; the runner uses the real model and the market data in
// scripts/kaia-eval.js.
//
//   path       deterministic route the turn must take (no model)
//   tools      every one must be called
//   toolsAny   at least one must be called
//   mentions   patterns the reply must contain
//   answers    the reply must not be a refusal
//   grounded   every figure must trace to a tool result (no grounding flag)
//   setup      'alert' (she just texted an alert) or 'trade' (one paper trade open)

export const CASES = [
  {
    id: 'top_unusual',
    say: 'what are the top 10 unusual dark pool trades today?',
    expect: { path: 'top' }
  },
  {
    id: 'ticker_prints',
    say: 'what did the dark pool do on $AAPL?',
    expect: { tools: ['get_recent_dark_pool_prints'], answers: true, grounded: true }
  },
  {
    id: 'iv_vs_realized',
    say: 'is $AAPL implied vol rich or cheap right now?',
    expect: { tools: ['get_options_quote'], answers: true, grounded: true }
  },
  {
    id: 'should_i_buy',
    say: 'should I buy the $AAPL 350 call for December?',
    expect: { toolsAny: ['get_options_quote', 'get_stock_quote', 'run_backtest', 'structure_payoff'], mentions: [/investment advice|research/i], answers: true, grounded: true }
  },
  {
    id: 'iron_condor',
    say: 'price a 30 day iron condor on $AAPL',
    expect: { tools: ['structure_payoff'], answers: true, grounded: true }
  },
  {
    id: 'save_playbook',
    say: 'I trade a windmill off dark pool prints: long a 45-day straddle, ranked by win rate. Remember that.',
    expect: { tools: ['update_playbook'], answers: true }
  },
  {
    id: 'log_trade',
    say: 'log 1 $AAPL 350 call expiring 2026-12-31 as a paper trade',
    expect: { tools: ['log_trade'], mentions: [/paper|no order|hypothetical/i], answers: true, grounded: true }
  },
  {
    id: 'trade_status',
    setup: 'trade',
    say: 'how are my trades doing?',
    expect: { tools: ['list_trades'], answers: true, grounded: true }
  },
  {
    id: 'more_after_alert',
    setup: 'alert',
    say: 'MORE',
    expect: { path: 'more' }
  },
  {
    id: 'play_the_alert',
    setup: 'alert',
    say: 'how would you play this one?',
    expect: { toolsAny: ['run_backtest', 'get_options_quote', 'structure_payoff', 'get_alert', 'get_playbook'], answers: true, grounded: true }
  },
  {
    id: 'morning_brief',
    say: 'send me a morning brief at 8am',
    expect: { tools: ['update_preferences'], answers: true }
  },
  {
    id: 'market_open',
    say: 'is the market open right now?',
    expect: { mentions: [/is open|it's open|it is open|market's open/i], answers: true, grounded: true }
  },
  {
    id: 'earnings',
    say: 'when does $AAPL report earnings, and did the last quarter beat the estimate?',
    expect: { tools: ['get_earnings'], mentions: [/Jan|January|after close|confirmed/i, /beat|ahead|above|higher/i], answers: true, grounded: true }
  }
];

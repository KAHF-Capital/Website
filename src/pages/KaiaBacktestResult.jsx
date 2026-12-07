import React, { useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, Download, Loader2, TriangleAlert } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import { EquityChart } from '../components/kaia/charts';
import { downloadCsv } from '../components/kaia/csv';
import { fmt, useKaiaApi } from '../components/kaia/useKaiaApi';

const STRUCTURE_COLORS = { call: '#1B7F4E', put: '#A33B32', straddle: '#141613' };
const FALLBACK_COLOR = '#8A8C85';
const RANK_LABELS = { sharpe: 'Sharpe', win_rate: 'win rate', avg_return: 'average return', max_drawdown: 'max drawdown' };

const PANEL = 'rounded-2xl border border-ink/10 bg-white p-6';
const THEAD = 'text-left font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40 [&_th]:font-normal';

const signed = (v) => (typeof v === 'number' ? fmt.pct(v, 1, true) : '—');
const colorOf = (structure) => STRUCTURE_COLORS[structure] || FALLBACK_COLOR;

export default function KaiaBacktestResult() {
  const router = useRouter();
  const { id } = router.query;
  const { api, ready, signedIn } = useKaiaApi();
  const [job, setJob] = useState(null);
  const [disclaimer, setDisclaimer] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!id || !ready) return undefined;
    if (!signedIn) {
      router.replace(`/login?redirect=${encodeURIComponent(`/kaia/backtests/${id}`)}`);
      return undefined;
    }
    let timer = null;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await api(`/api/kaia/backtests/${encodeURIComponent(id)}`);
        if (cancelled) return;
        setJob(res.backtest);
        setDisclaimer(res.disclaimer);
        if (res.backtest.status === 'queued' || res.backtest.status === 'running') timer = setTimeout(load, 2500);
      } catch (err) {
        if (!cancelled) setError(err.status === 403 ? 'This backtest belongs to another account.' : err.message);
      }
    };
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, ready, signedIn, api, router]);

  const results = job?.results || [];
  const active = results.find((r) => r.structure === selected) || results[0];
  const equitySeries = useMemo(
    () => results.map((r) => ({ key: r.structure, label: r.label, color: colorOf(r.structure), points: r.equity_curve || [], emphasis: active ? r.structure === active.structure : undefined })),
    [results, active]
  );
  const pending = job && (job.status === 'queued' || job.status === 'running');

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <Head>
        <title>{job ? `$${job.ticker} backtest · Kaia` : 'Backtest · Kaia'}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-12">
        <Link href="/kaia?tab=backtests" className="mb-8 inline-flex items-center gap-1.5 text-sm text-ink/55 transition-colors hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Your backtests
        </Link>
        {error && <div className="rounded-xl border border-loss/20 bg-loss/[0.06] p-4 text-sm text-loss">{error}</div>}
        {!job && !error && <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-ink/35" /></div>}
        {job && (
          <div className="space-y-6">
            <section className="pb-2">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink/45">
                    Structure comparison · ranked by {RANK_LABELS[job.rank_by] || job.rank_by}
                  </p>
                  <h1 className="mt-2 text-5xl font-semibold tracking-[-0.035em] text-ink">${job.ticker}</h1>
                  <p className="mt-2 text-sm text-ink/55">
                    {job.source === 'alert' ? `From alert ${job.alert_id}` : job.source === 'web' ? 'Run from the web' : 'Run by text'} · {fmt.dateTime(job.created_at)}
                    {job.runtime_ms ? ` · ${fmt.ms(job.runtime_ms)}` : ''}
                  </p>
                </div>
                {pending && (
                  <span className="inline-flex items-center gap-2 rounded-full bg-ink/5 px-3 py-1.5 text-xs font-medium text-ink/70">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Running on KAHF&apos;s backtest API…
                  </span>
                )}
              </div>
              {job.status === 'failed' && (
                <p className="mt-5 rounded-xl border border-loss/20 bg-loss/[0.06] px-3.5 py-2.5 text-sm text-loss">This backtest didn&apos;t finish: {job.error}</p>
              )}
              {job.caveats?.length > 0 && (
                <ul className="mt-5 space-y-1.5 rounded-xl border border-ink/10 bg-white px-4 py-3 text-sm text-ink/75">
                  {job.caveats.map((c) => (
                    <li key={c} className="flex gap-2">
                      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-ink/45" /> {c}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {results.length > 0 && (
              <section className={PANEL}>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Full stats</h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className={THEAD}>
                      <tr>
                        <th className="py-2 pr-3">#</th>
                        <th className="py-2 pr-3">Structure</th>
                        <th className="py-2 pr-3 text-right">Trades</th>
                        <th className="py-2 pr-3 text-right">Win rate</th>
                        <th className="py-2 pr-3 text-right">Avg return</th>
                        <th className="py-2 pr-3 text-right">Median</th>
                        <th className="py-2 pr-3 text-right">Max drawdown</th>
                        <th className="py-2 pr-3 text-right">Sharpe</th>
                        <th className="py-2 pr-3 text-right">Best / worst</th>
                        <th className="py-2 text-right">P&amp;L at $5k per trade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/10">
                      {results.map((r) => (
                        <tr
                          key={r.structure}
                          onClick={() => setSelected(r.structure)}
                          className={`cursor-pointer transition-colors ${active?.structure === r.structure ? 'bg-signal/25' : 'hover:bg-paper'}`}
                        >
                          <td className="py-2.5 pr-3 font-mono text-ink/40">{r.rank}</td>
                          <td className="py-2.5 pr-3 font-semibold text-ink">
                            <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: colorOf(r.structure) }} />
                            {r.label}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">{r.trades}</td>
                          <td className="py-2.5 pr-3 text-right font-mono">{fmt.pct(r.win_rate)}</td>
                          <td className="py-2.5 pr-3 text-right font-mono">{signed(r.avg_return)}</td>
                          <td className="py-2.5 pr-3 text-right font-mono">{signed(r.median_return)}</td>
                          <td className="py-2.5 pr-3 text-right font-mono text-loss">{typeof r.max_drawdown === 'number' ? fmt.pct(r.max_drawdown) : '—'}</td>
                          <td className="py-2.5 pr-3 text-right font-mono">{r.sharpe ?? '—'}</td>
                          <td className="py-2.5 pr-3 text-right font-mono text-ink/55">
                            {signed(r.best_return)} / {signed(r.worst_return)}
                          </td>
                          <td className={`py-2.5 text-right font-mono ${r.total_pnl_usd >= 0 ? 'text-win' : 'text-loss'}`}>
                            {typeof r.total_pnl_usd === 'number' ? fmt.usd(r.total_pnl_usd) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {job.errors?.length > 0 && (
                  <p className="mt-3 text-xs text-ink/50">Not evaluated: {job.errors.map((e) => `${e.structure} (${e.error})`).join('; ')}</p>
                )}
                <p className="mt-3 text-xs leading-relaxed text-ink/45">
                  Trades and win rate come from KAHF&apos;s backtest API using the live ATM premium. Average and median return, drawdown, Sharpe and P&amp;L are hold-to-expiry payoffs Kaia computed from the same historical windows; they are shown only when they reproduce the API&apos;s own trade and win counts.
                </p>
              </section>
            )}

            {results.length > 0 && (
              <section className={PANEL}>
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold tracking-tight text-ink">Equity curve</h2>
                  <span className="font-mono text-[11px] text-ink/45">$100,000 start · $5,000 per window · date order</span>
                </div>
                <EquityChart series={equitySeries} />
              </section>
            )}

            {active && (
              <section className={PANEL}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold tracking-tight text-ink">Trade list · {active.label}</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {results.map((r) => (
                      <button
                        key={r.structure}
                        type="button"
                        onClick={() => setSelected(r.structure)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${active.structure === r.structure ? 'bg-ink text-paper' : 'border border-ink/15 text-ink/60 hover:text-ink'}`}
                      >
                        {r.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsv(`kaia-${job.ticker}-${active.structure}-trades`, active.trade_list || [], [
                          { key: 'entry_date', label: 'Entry date' },
                          { key: 'exit_date', label: 'Exit date' },
                          { key: 'entry_close', label: 'Entry close' },
                          { key: 'exit_close', label: 'Exit close' },
                          { key: 'move_pct', label: 'Underlying move %' },
                          { key: 'return_pct', label: 'Return %' },
                          { key: 'pnl_usd', label: 'P&L at $5k' }
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-ink/15 px-3 py-1 text-xs text-ink/60 transition-colors hover:text-ink"
                    >
                      <Download className="h-3.5 w-3.5" /> CSV
                    </button>
                  </div>
                </div>
                {!active.trade_list?.length ? (
                  <p className="py-6 text-center text-sm text-ink/50">No trade-level detail for this structure.</p>
                ) : (
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-sm">
                      <thead className={`sticky top-0 bg-white ${THEAD}`}>
                        <tr>
                          <th className="py-2 pr-3">Entry</th>
                          <th className="py-2 pr-3">Exit (expiry)</th>
                          <th className="py-2 pr-3 text-right">Entry close</th>
                          <th className="py-2 pr-3 text-right">Exit close</th>
                          <th className="py-2 pr-3 text-right">Underlying</th>
                          <th className="py-2 pr-3 text-right">Return</th>
                          <th className="py-2 text-right">P&amp;L</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink/10 font-mono text-xs">
                        {active.trade_list.map((t) => (
                          <tr key={`${t.entry_date}-${t.exit_date}`}>
                            <td className="py-1.5 pr-3 text-ink/70">{t.entry_date}</td>
                            <td className="py-1.5 pr-3 text-ink/70">{t.exit_date}</td>
                            <td className="py-1.5 pr-3 text-right">${t.entry_close}</td>
                            <td className="py-1.5 pr-3 text-right">${t.exit_close}</td>
                            <td className="py-1.5 pr-3 text-right">{fmt.pct(t.move_pct, 2, true)}</td>
                            <td className={`py-1.5 pr-3 text-right ${t.return_pct > 0 ? 'text-win' : 'text-loss'}`}>{fmt.pct(t.return_pct, 1, true)}</td>
                            <td className="py-1.5 text-right">{fmt.usd(t.pnl_usd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            <section className={PANEL}>
              <h2 className="text-lg font-semibold tracking-tight text-ink">Config used</h2>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <dl className="divide-y divide-ink/10 text-sm">
                  {[
                    ['Ticker', `$${job.ticker}`],
                    ['Structures', (job.request?.structures || []).join(', ')],
                    ['Days to expiration', job.request?.days_to_expiration],
                    ['History through', job.request?.as_of_date || 'today'],
                    ['Ranked by', RANK_LABELS[job.rank_by] || job.rank_by],
                    ['Source', job.source === 'alert' ? `Alert ${job.alert_id}` : job.source]
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-2">
                      <dt className="text-ink/50">{k}</dt>
                      <dd className="font-mono text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="space-y-2 text-xs">
                  {results.map((r) => (
                    <div key={r.structure} className="rounded-lg bg-paper px-3 py-2 font-mono text-ink/70">
                      <span className="font-sans font-semibold text-ink">{r.label}</span>: strike ${r.quote?.strike}, premium ${r.quote?.premium}, exp {r.quote?.expiration} ({r.quote?.days_to_expiration}d), history {r.history_start} to {r.history_end}
                    </div>
                  ))}
                </div>
              </div>
              {job.signal_reference && (
                <p className="mt-4 text-xs leading-relaxed text-ink/50">
                  Backend signal {job.signal_reference.backend_signal_id}: the backend&apos;s own read was {job.signal_reference.published_structure || 'n/a'} at ${job.signal_reference.published_entry_premium ?? 'n/a'} with a {job.signal_reference.published_hit_rate ?? 'n/a'}% historical hit rate. The backtest API cannot condition entries on the signal, so this run uses the backtest API on the signal&apos;s ticker with history capped at the signal date.
                </p>
              )}
            </section>

            {job.signal_history?.length > 0 && (
              <section className={PANEL}>
                <h2 className="text-lg font-semibold tracking-tight text-ink">This signal&apos;s track record on ${job.ticker}</h2>
                <p className="mt-1 text-xs text-ink/50">Past backend signals on this ticker, marked by KAHF&apos;s track-record engine.</p>
                <table className="mt-4 w-full text-sm">
                  <tbody className="divide-y divide-ink/10">
                    {job.signal_history.map((s) => (
                      <tr key={s.backend_signal_id}>
                        <td className="py-2 pr-3 font-mono text-xs text-ink/55">{s.date}</td>
                        <td className="py-2 pr-3">{s.label || '—'}{s.is_this_signal ? ' (this alert)' : ''}</td>
                        <td className="py-2 pr-3 text-ink/55">{s.status || 'unmarked'}</td>
                        <td className={`py-2 text-right font-mono ${typeof s.return_pct === 'number' ? (s.return_pct >= 0 ? 'text-win' : 'text-loss') : 'text-ink/40'}`}>{signed(s.return_pct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <p className="text-xs leading-relaxed text-ink/45">{disclaimer}</p>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

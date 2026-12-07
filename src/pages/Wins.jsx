import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, Loader2 } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import GrowthChart from '../components/GrowthChart';
import { track } from '../../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { pricingEntry } from '../../lib/auth-path';

const STATUS_LABEL = { open: 'Open', closed: 'Exited', settled: 'Expired' };

// A read counts as "new" if the pipeline published it in the last 48h
// (found_at), falling back to the signal date for older reads without a stamp.
function isNewRead(a) {
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  if (a.found_at) return new Date(a.found_at).getTime() >= cutoff;
  return new Date(`${a.date}T00:00:00`).getTime() >= cutoff;
}

function winsSentence(data) {
  const summary = data?.summary;
  if (!summary || summary.total == null) return '';
  const top = (data.top_wins || [])
    .slice(0, 5)
    .map((win) => `$${win.ticker}${win.structure ? ` ${win.structure}` : ''} ${win.return_pct > 0 ? '+' : ''}${win.return_pct}%`)
    .join(', ');
  const loser = summary.avg_loser > 0 ? `-${summary.avg_loser}` : summary.avg_loser;
  return `${summary.total} reads, ${summary.hit_rate}% hit rate. Average winner +${summary.avg_winner}%, average loser ${loser}%.${top ? ` Largest wins: ${top}.` : ''}`;
}

function returnCell(a) {
  if (a.result === 'flat') return { text: '—', tone: 'text-ink/40' };
  const pct = a.estimated_return_pct;
  return {
    text: `${pct > 0 ? '+' : ''}${pct}%`,
    tone: pct > 0 ? 'text-win' : pct < 0 ? 'text-loss' : 'text-ink/50'
  };
}

export default function Wins({ initial = null }) {
  const { user } = useAuth();
  const trialHref = pricingEntry(user);
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState('');

  useEffect(() => {
    track('wins_page_viewed');
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/wins');
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(json.error || 'Failed to load');
        setData(json);
      } catch (err) {
        if (!cancelled && !initial) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Head>
        <title>Kaia’s Track Record — KAHF Capital</title>
        <meta name="description" content="Public track record of the reads Kaia texts. Each one is marked to the live options market, wins and losses included." />
      </Head>
      <Header />

      <main className="px-4 pb-24 pt-16 sm:pt-20">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-5xl font-semibold tracking-[-0.035em] text-ink sm:text-6xl">Track record</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink/60">
            Every read she would text, marked to the live options market. Wins, losses, and open marks stay on the page.
          </p>
          {data?.summary && (
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink/80">{winsSentence(data)}</p>
          )}

          {loading && (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-ink/40" />
            </div>
          )}
          {error && (
            <div className="mt-10 max-w-md rounded-xl border border-loss/20 bg-white p-4 text-sm text-loss">{error}</div>
          )}

          {data && (
            <>
              <dl className="mt-12 grid grid-cols-2 gap-y-8 border-t border-ink/10 pt-6 sm:grid-cols-4">
                <Stat label="Reads" value={data.summary.total} />
                <Stat label="Hit rate" value={`${data.summary.hit_rate}%`} />
                <Stat label="Avg winner" value={`+${data.summary.avg_winner}%`} tone="win" />
                <Stat label="Avg loser" value={`${data.summary.avg_loser}%`} tone="loss" />
              </dl>

              <div className="mt-14">
                <GrowthChart alerts={data.alerts} ranges className="" />
              </div>

              <section className="mt-16">
                <div className="mb-4 flex items-end justify-between gap-4">
                  <h2 className="text-2xl font-semibold tracking-tight text-ink">Every read</h2>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">{data.alerts.length} reads</p>
                </div>
                <div className="overflow-x-auto border-t border-ink/10">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40">
                        <th className="py-3 pr-4 font-normal">Date</th>
                        <th className="py-3 pr-4 font-normal">Ticker</th>
                        <th className="hidden py-3 pr-4 font-normal sm:table-cell">Structure</th>
                        <th className="hidden py-3 pr-4 font-normal md:table-cell">Status</th>
                        <th className="py-3 text-right font-normal">Return</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.alerts.map((a, i) => {
                        const ret = returnCell(a);
                        return (
                          <tr key={`${a.ticker}-${a.date}-${i}`} className="border-t border-ink/10 transition-colors hover:bg-white/60">
                            <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-ink/55">{a.date}</td>
                            <td className="py-3 pr-4">
                              <span className="inline-flex items-center gap-2">
                                <span className="font-semibold text-ink">${a.ticker}</span>
                                {isNewRead(a) && (
                                  <span className="rounded bg-signal px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ink">New</span>
                                )}
                              </span>
                            </td>
                            <td className="hidden py-3 pr-4 text-ink/60 sm:table-cell">{a.structure_label || '—'}</td>
                            <td className="hidden py-3 pr-4 text-ink/50 md:table-cell">{STATUS_LABEL[a.status] || '—'}</td>
                            <td className={`py-3 text-right font-mono ${ret.tone}`}>{ret.text}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {data.disclaimer && (
                  <p className="mt-6 max-w-3xl text-[11px] leading-relaxed text-ink/45">{data.disclaimer}</p>
                )}
              </section>

              <div className="mt-20 flex flex-col items-start justify-between gap-6 border-t border-ink/10 pt-10 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-3xl font-semibold tracking-tight text-ink">These are the texts.</h2>
                  <p className="mt-2 text-ink/60">Subscribe, connect your phone, and she texts you when a read clears.</p>
                </div>
                <Link
                  href={trialHref}
                  onClick={() => track('wins_cta_clicked', { source: 'closing' })}
                  className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
                >
                  Get her texts <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

function Stat({ label, value, tone }) {
  const color = tone === 'win' ? 'text-win' : tone === 'loss' ? 'text-loss' : 'text-ink';
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ink/45">{label}</dt>
      <dd className={`font-mono text-2xl tracking-tight sm:text-3xl ${color}`}>{value}</dd>
    </div>
  );
}

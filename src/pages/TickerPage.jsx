import React from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import { siteConfig } from '../../lib/site-config';
import { useAuth } from '../context/AuthContext';
import { pricingEntry } from '../../lib/auth-path';

// Compact currency written by hand. Node and the browser disagree on whether
// Intl compact notation keeps a trailing ".0", which breaks hydration.
function formatNotional(n) {
  const value = Number(n) || 0;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, suffix] of units) {
    if (abs < size) continue;
    const scaled = Math.round((abs / size) * 10) / 10;
    const digits = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1);
    return `${sign}$${digits}${suffix}`;
  }
  const whole = String(Math.round(abs)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${whole}`;
}

export default function TickerPage({ symbol, summary, error }) {
  const { user } = useAuth();
  const subscribeHref = pricingEntry(user);
  const title = `$${symbol} Dark Pool Activity | Kaia by KAHF Capital`;
  const desc = summary?.has_data
    ? `${symbol} dark pool prints across ${summary.session_count || summary.lookback_days} sessions${summary.first_date ? ` (${summary.first_date} to ${summary.last_date})` : ''}: ${formatNotional(summary.total_notional_30d)} in notional, peak volume ratio ${summary.peak?.volume_ratio?.toFixed?.(2) || '—'}×. Kaia texts you when a read on a name like this clears.`
    : `Dark pool activity for ${symbol}, tracked by Kaia from KAHF Capital.`;

  const canonical = `${siteConfig.url}/ticker/${symbol}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Head>
        <title>{title}</title>
        <meta name="description" content={desc} />
        <link rel="canonical" href={canonical} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={canonical} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebPage',
              name: title,
              description: desc,
              url: canonical,
              about: { '@type': 'Thing', name: `${symbol} stock` }
            })
          }}
        />
      </Head>
      <Header />

      <main className="px-4 pb-24 pt-12 sm:pt-16">
        <div className="mx-auto max-w-5xl">
          <Link href="/wins" className="inline-flex items-center gap-1 text-sm text-ink/50 transition-colors hover:text-ink">
            ← Kaia’s track record
          </Link>

          <div className="mt-8 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink/45">Dark pool activity · updated daily</p>
              <h1 className="mt-3 text-5xl font-semibold tracking-[-0.035em] text-ink sm:text-6xl">${symbol}</h1>
              <p className="mt-4 max-w-2xl leading-relaxed text-ink/60">{desc}</p>
            </div>
            <Link
              href={subscribeHref}
              className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
            >
              Get her texts
            </Link>
          </div>

          {error && (
            <div className="mt-10 rounded-xl border border-loss/20 bg-white p-4 text-sm text-loss">{error}</div>
          )}

          {!error && !summary?.has_data && (
            <div className="mt-10 border-y border-ink/10 py-6">
              <h2 className="text-lg font-semibold text-ink">No recent dark pool prints for ${symbol}</h2>
              <p className="mt-1 text-sm text-ink/60">No off-exchange institutional activity above our threshold on record. Kaia’s track record shows the names that did clear.</p>
              <Link href="/wins" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-ink transition-colors hover:text-ink/60">
                See the track record <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {summary?.has_data && (
            <>
              <dl className="mt-12 grid grid-cols-2 gap-y-8 border-t border-ink/10 pt-6 md:grid-cols-4">
                <Stat
                  label="Most recent print"
                  value={summary.latest?.date || '—'}
                  sub={summary.latest?.volume_ratio != null ? `${summary.latest.volume_ratio.toFixed(2)}× ratio` : ''}
                />
                <Stat
                  label="Peak volume ratio"
                  value={summary.peak?.volume_ratio != null ? `${summary.peak.volume_ratio.toFixed(2)}×` : '—'}
                  sub={summary.peak?.date}
                />
                <Stat label="Notional on record" value={formatNotional(summary.total_notional_30d)} />
                <Stat label="Avg volume ratio" value={`${summary.avg_volume_ratio}×`} />
              </dl>

              <section className="mt-14">
                <div className="mb-4">
                  <h2 className="text-xl font-semibold tracking-tight text-ink">
                    {summary.history.length < summary.session_count
                      ? `Latest ${summary.history.length} of ${summary.session_count} sessions`
                      : `Dark pool history (all ${summary.history.length} sessions)`}
                  </h2>
                  {summary.history.length < summary.session_count && (
                    <p className="mt-1 text-xs text-ink/45">Totals above cover every session on record.</p>
                  )}
                </div>
                <div className="overflow-x-auto border-t border-ink/10">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40">
                        <th className="py-3 pr-4 font-normal">Date</th>
                        <th className="py-3 pr-4 text-right font-normal">Vol ratio</th>
                        <th className="py-3 pr-4 text-right font-normal">Notional</th>
                        <th className="hidden py-3 pr-4 text-right font-normal sm:table-cell">Avg price</th>
                        <th className="hidden py-3 text-right font-normal md:table-cell">Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...summary.history].reverse().map((h, i) => (
                        <tr key={`${h.date}-${i}`} className="border-t border-ink/10 transition-colors hover:bg-white/60">
                          <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-ink/55">{h.date}</td>
                          <td className="py-3 pr-4 text-right font-mono text-ink">
                            {h.volume_ratio != null ? `${h.volume_ratio.toFixed(2)}×` : '—'}
                          </td>
                          <td className="py-3 pr-4 text-right font-mono text-ink/70">{formatNotional(h.total_value)}</td>
                          <td className="hidden py-3 pr-4 text-right font-mono text-ink/60 sm:table-cell">${h.avg_price.toFixed(2)}</td>
                          <td className="hidden py-3 text-right font-mono text-ink/50 md:table-cell">{h.trade_count.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          <section className="mt-16 max-w-3xl space-y-4 text-[15px] leading-relaxed text-ink/70">
            <h2 className="text-2xl font-semibold tracking-tight text-ink">What does dark pool activity on {symbol} mean?</h2>
            <p>
              Dark pools are private trading venues where institutions execute large block orders away from public exchanges. When {symbol} prints unusually high off-exchange volume — measured as a multiple of its trailing 7-day average — it often signals that a large player is accumulating or distributing the name without moving the public bid/ask.
            </p>
            <p>
              A dark pool spike is one input. Before Kaia texts a read on {symbol}, it has to clear five private thresholds, including her backtest of the structure.
            </p>
            <h3 className="pt-2 text-lg font-semibold text-ink">Want to know when {symbol} clears?</h3>
            <p>
              Kaia is an AI trading agent from KAHF Capital. She watches this tape every session and texts you when a name clears every gate. You can text her back about {symbol} in plain English, and her track record stays public.
            </p>
          </section>

          <section className="mt-16 flex flex-col items-start justify-between gap-6 border-t border-ink/10 pt-10 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-ink">Kaia texts you when a read clears.</h2>
              <p className="mt-2 text-ink/60">One subscription. Cancel anytime.</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
              <Link
                href={subscribeHref}
                className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
              >
                Get her texts
              </Link>
              <Link href="/wins" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-ink/60">
                See her track record <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/45">{label}</dt>
      <dd>
        <span className="block font-mono text-2xl tracking-tight text-ink">{value}</span>
        {sub && <span className="mt-0.5 block font-mono text-[11px] text-ink/40">{sub}</span>}
      </dd>
    </div>
  );
}

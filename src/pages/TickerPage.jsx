import React from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, BarChart3, TrendingUp, Calendar, Sparkles, MessageCircle } from 'lucide-react';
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
    <div className="min-h-screen bg-white">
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

      <section className="py-10 px-4 bg-gradient-to-b from-green-50/40 via-white to-white">
        <div className="max-w-5xl mx-auto">
          <div className="mb-6">
            <Link href="/wins" className="text-sm text-gray-500 hover:text-green-700 inline-flex items-center gap-1">
              ← Kaia’s track record
            </Link>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-green-700 mb-2">
                <Sparkles className="h-3 w-3" /> Live data · Updated daily
              </div>
              <h1 className="text-4xl sm:text-5xl font-black text-gray-900 tracking-tight">
                ${symbol} <span className="text-gray-500 font-bold text-2xl sm:text-3xl">dark pool activity</span>
              </h1>
              <p className="text-gray-600 mt-2 max-w-2xl">{desc}</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Link
                href={subscribeHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 px-6 py-3 font-bold text-white shadow-sm hover:bg-green-700"
              >
                <MessageCircle className="h-4 w-4" /> Get Kaia’s texts
              </Link>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700">{error}</div>
          )}

          {!error && !summary?.has_data && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-6">
              <h3 className="font-bold text-amber-900 mb-1">No recent dark pool prints for ${symbol}</h3>
              <p className="text-amber-800 text-sm">No off-exchange institutional activity above our threshold on record. Kaia’s track record shows the names that did clear.</p>
              <Link href="/wins" className="text-sm font-semibold text-amber-900 hover:underline inline-flex items-center gap-1 mt-2">
                See the track record <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}

          {summary?.has_data && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                <Stat
                  icon={Calendar}
                  label="Most recent print"
                  value={summary.latest?.date || '—'}
                  sub={summary.latest?.volume_ratio != null ? `${summary.latest.volume_ratio.toFixed(2)}× ratio` : ''}
                />
                <Stat
                  icon={BarChart3}
                  label="Peak volume ratio"
                  value={summary.peak?.volume_ratio != null ? `${summary.peak.volume_ratio.toFixed(2)}×` : '—'}
                  sub={summary.peak?.date}
                />
                <Stat
                  icon={TrendingUp}
                  label="Notional on record"
                  value={formatNotional(summary.total_notional_30d)}
                />
                <Stat
                  icon={Sparkles}
                  label="Avg volume ratio"
                  value={`${summary.avg_volume_ratio}×`}
                />
              </div>

              <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-10">
                <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                  <h2 className="font-bold text-gray-900">
                    {summary.history.length < summary.session_count
                      ? `Latest ${summary.history.length} of ${summary.session_count} sessions`
                      : `Dark pool history (all ${summary.history.length} sessions)`}
                  </h2>
                  {summary.history.length < summary.session_count && (
                    <p className="text-xs text-gray-500 mt-1">Totals above cover every session on record.</p>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 text-xs uppercase tracking-wider">
                      <tr>
                        <th className="text-left px-4 py-3">Date</th>
                        <th className="text-right px-4 py-3">Vol Ratio</th>
                        <th className="text-right px-4 py-3">Notional</th>
                        <th className="text-right px-4 py-3 hidden sm:table-cell">Avg Price</th>
                        <th className="text-right px-4 py-3 hidden md:table-cell">Trades</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {[...summary.history].reverse().map((h, i) => (
                        <tr key={`${h.date}-${i}`} className="hover:bg-gray-50">
                          <td className="px-4 py-3 text-gray-600">{h.date}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-gray-900">
                            {h.volume_ratio != null ? `${h.volume_ratio.toFixed(2)}×` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right text-gray-700">{formatNotional(h.total_value)}</td>
                          <td className="px-4 py-3 text-right text-gray-600 hidden sm:table-cell">${h.avg_price.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right text-gray-500 hidden md:table-cell">{h.trade_count.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Educational section (good for SEO) */}
          <div className="prose prose-gray max-w-none mb-10">
            <h2 className="text-2xl font-bold text-gray-900">What does dark pool activity on {symbol} mean?</h2>
            <p className="text-gray-700 leading-relaxed">
              Dark pools are private trading venues where institutions execute large block orders away from public exchanges. When {symbol} prints unusually high off-exchange volume — measured as a multiple of its trailing 7-day average — it often signals that a large player is accumulating or distributing the name without moving the public bid/ask.
            </p>
            <p className="text-gray-700 leading-relaxed">
              A dark pool spike is one input. A <strong>Kaia read</strong> on {symbol} lines up <strong>flow</strong> (volume versus the 7-day average), <strong>direction</strong> (call/put flow), <strong>historical hit rates</strong> for call, put, and straddle at ~30 DTE, <strong>options liquidity</strong>, and <strong>catalyst + priced-in</strong> (is the move already in the IV?).
            </p>
            <h3 className="text-xl font-bold text-gray-900 mt-6">Want to know when {symbol} clears?</h3>
            <p className="text-gray-700 leading-relaxed">
              Kaia is an AI trading assistant from KAHF Capital. She watches this tape every session and texts you when a name clears every gate. You can text her back about {symbol} in plain English, and her track record stays public.
            </p>
          </div>

          {/* CTA */}
          <div className="bg-gradient-to-br from-green-600 to-emerald-700 text-white rounded-2xl p-8 text-center">
            <h2 className="text-2xl sm:text-3xl font-bold mb-2">Kaia texts you when a read clears.</h2>
            <p className="text-green-50 mb-5 max-w-xl mx-auto">One subscription. Cancel anytime.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href={subscribeHref}
                className="bg-white text-green-700 hover:bg-green-50 font-bold px-7 py-3.5 rounded-xl inline-flex items-center justify-center gap-2 shadow-lg mx-auto sm:mx-0"
              >
                <MessageCircle className="h-4 w-4" /> Get Kaia’s texts
              </Link>
              <Link
                href="/wins"
                className="border-2 border-white/40 hover:bg-white/10 text-white font-semibold px-6 py-3.5 rounded-xl inline-flex items-center justify-center mx-auto sm:mx-0"
              >
                See her track record
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center gap-2 text-gray-500 text-xs uppercase tracking-wider mb-2">
        <Icon className="h-3.5 w-3.5" /> {label}
      </div>
      <div className="text-xl sm:text-2xl font-black text-gray-900">{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-0.5">{sub}</div>}
    </div>
  );
}

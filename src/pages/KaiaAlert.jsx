import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, FlaskConical, Loader2 } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import { fmt, useKaiaApi } from '../components/kaia/useKaiaApi';

const FIELD_LABELS = {
  date: 'Signal date',
  ticker: 'Ticker',
  dark_pool_value: 'Dark pool notional',
  dark_pool_avg_price: 'Average print price',
  volume_ratio: 'Volume vs 7-day average',
  structure: 'Backend read',
  direction: 'Direction',
  strike: 'Strike',
  expiration: 'Expiration',
  dte: 'Days to expiration',
  entry_premium: 'Entry premium',
  asof_hit_rate: 'Historical hit rate',
  asof_samples: 'Hit-rate windows',
  found_at: 'Published by backend'
};

function formatField(key, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'dark_pool_value') return fmt.usd(value);
  if (key === 'dark_pool_avg_price' || key === 'entry_premium' || key === 'strike') return `$${Number(value).toFixed(2)}`;
  if (key === 'volume_ratio') return `${Number(value).toFixed(2)}x`;
  if (key === 'asof_hit_rate') return `${value}%`;
  if (key === 'found_at') return fmt.dateTime(value);
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

function returnTone(value) {
  if (typeof value !== 'number') return 'text-ink/40';
  return value >= 0 ? 'text-win' : 'text-loss';
}

export default function KaiaAlert() {
  const router = useRouter();
  const { id } = router.query;
  const { api, ready, signedIn } = useKaiaApi();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || !ready) return;
    if (!signedIn) {
      router.replace(`/login?redirect=${encodeURIComponent(`/kaia/alerts/${id}`)}`);
      return;
    }
    api(`/api/kaia/alerts/${encodeURIComponent(id)}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [id, ready, signedIn, api, router]);

  const backtest = async () => {
    setBusy(true);
    try {
      const res = await api('/api/kaia/backtests', { method: 'POST', body: { config: { alert_id: id } } });
      router.push(`/kaia/backtests/${res.job_id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const a = data?.alert;
  const fr = a?.forward_returns;
  const stats = a
    ? [
        { label: 'Notional', value: fmt.usd(a.notional) },
        { label: 'Volume', value: a.volume_ratio ? `${a.volume_ratio.toFixed(1)}x 7d` : '—' },
        {
          label: 'T+1d',
          value: typeof fr?.t1d?.return_pct === 'number' ? fmt.pct(fr.t1d.return_pct, 2, true) : 'pending',
          tone: returnTone(fr?.t1d?.return_pct)
        },
        {
          label: 'T+5d',
          value: typeof fr?.t5d?.return_pct === 'number' ? fmt.pct(fr.t5d.return_pct, 2, true) : 'pending',
          tone: returnTone(fr?.t5d?.return_pct)
        }
      ]
    : [];

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <Head>
        <title>{a ? `$${a.ticker} alert · Kaia` : 'Alert · Kaia'}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-20 pt-12">
        <Link href="/kaia?tab=alerts" className="mb-8 inline-flex items-center gap-1.5 text-sm text-ink/55 transition-colors hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Alert history
        </Link>
        {error && <div className="rounded-xl border border-loss/20 bg-loss/[0.06] p-4 text-sm text-loss">{error}</div>}
        {!a && !error && (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-ink/35" /></div>
        )}
        {a && (
          <div className="space-y-8">
            <section>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink/45">Dark pool alert</p>
                  <h1 className="mt-2 text-5xl font-semibold tracking-[-0.035em] text-ink">${a.ticker}</h1>
                  <p className="mt-2 text-sm text-ink/55">
                    Signal {fmt.date(a.signal_date)} · sent {fmt.dateTime(a.sent_at)}
                  </p>
                  {a.status === 'retracted' && <p className="mt-2 text-sm font-semibold text-loss">The backend later retracted this signal.</p>}
                </div>
                <button
                  type="button"
                  onClick={backtest}
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-signal transition-colors hover:bg-ink/85 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />} Backtest this setup
                </button>
              </div>
              <dl className="mt-8 grid grid-cols-2 gap-y-6 border-t border-ink/10 pt-6 sm:grid-cols-4">
                {stats.map((s) => (
                  <div key={s.label} className="flex flex-col-reverse">
                    <dt className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/45">{s.label}</dt>
                    <dd className={`font-mono text-xl tracking-tight ${s.tone || 'text-ink'}`}>{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="rounded-2xl border border-ink/10 bg-white p-6">
              <h2 className="text-lg font-semibold tracking-tight text-ink">Backend signal</h2>
              <p className="mt-1 text-xs leading-relaxed text-ink/50">
                Exactly as KAHF&apos;s backend published it (id {a.alert_id}
                {a.backend_param_version ? `, method: ${a.backend_param_version}` : ''}).
              </p>
              <dl className="mt-4 divide-y divide-ink/10 text-sm">
                {Object.entries(a.signal_payload || {})
                  .filter(([k]) => k !== 'contracts')
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-2.5">
                      <dt className="text-ink/50">{FIELD_LABELS[k] || k}</dt>
                      <dd className="text-right font-mono text-ink">{formatField(k, v)}</dd>
                    </div>
                  ))}
              </dl>
              {fr?.base_close && (
                <p className="mt-4 text-xs leading-relaxed text-ink/50">
                  Forward returns use daily closes from {fr.base_date} (${fr.base_close}). They describe what the stock did after the signal and are not a trade result.
                </p>
              )}
            </section>
            <p className="text-xs leading-relaxed text-ink/45">{data.disclaimer}</p>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

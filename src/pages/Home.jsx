import React, { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, Plus } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import GrowthChart from '../components/GrowthChart';
import HomeTopReads from '../components/HomeTopReads';
import useStagePointer from '../components/useStagePointer';
import usePageScroll from '../components/usePageScroll';
import BrandMark from '../components/BrandMark';
import { siteConfig } from '../../lib/site-config';
import { track } from '../../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { pricingEntry } from '../../lib/auth-path';

const STEPS = [
  {
    title: 'She reads the tape',
    body: 'Kaia watches large off-exchange prints across the market, every trading day.'
  },
  {
    title: 'She scores the read',
    body: 'Five thresholds to ensure quality reads, including Kaia’s backtest of the structure over 2 years.'
  },
  {
    title: 'She texts you',
    body: 'When a read clears, you get one text in plain language. The trade stays yours.'
  }
];

const FAQ = [
  {
    q: 'Who is Kaia?',
    a: 'An AI trading agent from KAHF Capital. She watches unusual dark pool flow and texts you when a read clears. You place the trade.'
  },
  {
    q: 'When does she text?',
    a: 'Only when a read clears all five thresholds on the day of the print. Quiet days stay quiet.'
  },
  {
    q: 'How does billing work?',
    a: `Monthly is $${siteConfig.pricing.proMonthly.price}. Annual is $${siteConfig.pricing.proAnnual.annualTotal} a year, shown as $${siteConfig.pricing.proAnnual.price} a month. Cancel anytime. You keep access through the period you already paid for.`
  },
  {
    q: 'Is this financial advice?',
    a: 'No. KAHF Capital LLC is not a registered investment adviser. Everything on the site is educational. Trade at your own risk and do your own research.'
  }
];

function fmtDate(iso) {
  try {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

function signedPct(value) {
  const n = Number(value);
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function latestAlert(alerts) {
  if (!alerts?.length) return null;
  return [...alerts].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function Incoming({ children, delay = 0 }) {
  return (
    <div
      className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-ink"
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function KaiaText({ alert, loading }) {
  const marked = alert && alert.result && alert.result !== 'flat' && alert.estimated_return_pct != null;
  return (
    <div className="phone-stage relative mx-auto w-full max-w-[320px]">
      <div className="phone-tilt relative rounded-[2.4rem] bg-ink p-2.5" aria-label="A text from Kaia">
        <div className="overflow-hidden rounded-[1.9rem] bg-paper">
          <div className="flex h-6 items-end justify-center">
            <div className="h-4 w-24 rounded-b-2xl bg-ink" />
          </div>
          <div className="flex items-center gap-3 px-4 pb-3 pt-3">
            <div className="relative">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-signal">
                <BrandMark className="h-6 w-6" />
              </div>
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-signal ring-2 ring-paper" />
            </div>
            <div>
              <div className="text-sm font-semibold leading-none text-ink">Kaia</div>
              <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/45">KAHF Capital</div>
            </div>
          </div>
          <div className="space-y-2.5 px-3 pb-5">
            <Incoming delay={80}>Hey. I found a tradeable read.</Incoming>
            {loading ? (
              <div className="ml-1 mr-8 h-24 animate-pulse rounded-2xl border border-ink/10 bg-white" />
            ) : alert ? (
              <div className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white p-3.5" style={{ animationDelay: '180ms' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-medium text-ink">{alert.ticker}</span>
                  {alert.structure_label && (
                    <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-signal">
                      {alert.structure_label}
                    </span>
                  )}
                </div>
                <dl className="mt-3 space-y-1.5 font-mono text-[11px] text-ink/55">
                  <div className="flex justify-between gap-3">
                    <dt>Scored</dt>
                    <dd className="text-ink">{fmtDate(alert.date)}</dd>
                  </div>
                  {marked && (
                    <div className="flex justify-between gap-3">
                      <dt>Marked return</dt>
                      <dd className={alert.estimated_return_pct >= 0 ? 'text-win' : 'text-loss'}>
                        {signedPct(alert.estimated_return_pct)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            ) : (
              <div className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white p-3.5" style={{ animationDelay: '180ms' }}>
                <p className="text-sm font-semibold text-ink">A read that clears all five thresholds</p>
                <p className="mt-1.5 text-xs leading-relaxed text-ink/55">Then the text goes out.</p>
              </div>
            )}
            <Incoming delay={280}>The trading decision stays with you. I’ll keep watching the tape.</Incoming>
          </div>
        </div>
      </div>
      <p className="mt-5 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40">
        {loading ? 'Loading her latest read' : alert ? `Her latest read · ${fmtDate(alert.date)}` : 'Sample text'}
      </p>
    </div>
  );
}

function Metric({ label, value, tone }) {
  const color = tone === 'win' ? 'text-win' : tone === 'loss' ? 'text-loss' : 'text-ink';
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ink/45">{label}</dt>
      <dd className={`font-mono text-2xl tracking-tight sm:text-[1.75rem] ${color}`}>{value}</dd>
    </div>
  );
}

export default function Home() {
  const { user } = useAuth();
  const trialHref = pricingEntry(user);
  const stageRef = useRef(null);
  const [record, setRecord] = useState(null);
  const [failed, setFailed] = useState(false);
  useStagePointer(stageRef);
  usePageScroll(stageRef);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/wins')
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data) => {
        if (!cancelled) setRecord(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => { cancelled = true; };
  }, []);

  const loading = !record && !failed;
  const alerts = record?.alerts || [];
  const summary = record?.summary;
  const featured = latestAlert(alerts);
  const priceLine = `$${siteConfig.pricing.proMonthly.price}/mo or $${siteConfig.pricing.proAnnual.price}/mo billed annually · Cancel anytime`;

  return (
    <div ref={stageRef} className="min-h-screen bg-paper text-ink">
      <Head>
        <title>Kaia by KAHF Capital — She texts you when she finds a trade</title>
        <meta
          name="description"
          content="Kaia is an AI trading agent from KAHF Capital. She texts you when she finds a tradeable read. See her public track record and top trades."
        />
        <meta property="og:title" content="Kaia by KAHF Capital — She texts you when she finds a trade" />
        <meta property="og:description" content="Kaia texts you when she finds a tradeable read. Her track record and top trades are public." />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={siteConfig.url} />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href={siteConfig.url} />
      </Head>
      <Header />
      <div className="scroll-rail" aria-hidden="true">
        <div className="scroll-rail-fill" />
      </div>

      <section data-hero className="px-4">
        <div className="mx-auto grid max-w-6xl items-center gap-16 pb-24 pt-16 sm:pt-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-20 lg:pb-32 lg:pt-28">
          <div className="hero-copy">
            <p className="mb-6 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink/50">
              <span className="h-1.5 w-1.5 rounded-full bg-signal ring-2 ring-ink" />
              AI trading agent
            </p>
            <h1 className="text-[2.6rem] font-semibold leading-[1.04] tracking-[-0.035em] text-ink sm:text-6xl lg:text-[4.25rem]">
              Kaia texts you when she finds a trade.
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-ink/60">
              She watches unusual dark pool flow and stays quiet until a read clears. Every result stays public.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-7 gap-y-4">
              <Link
                href={trialHref}
                onClick={() => track('home_cta_clicked', { source: 'hero', product: 'kaia' })}
                className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
              >
                Get her texts
              </Link>
              <a href="#track-record" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-ink/60">
                See the record <ArrowRight className="h-4 w-4" />
              </a>
            </div>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">{priceLine}</p>

            {(loading || summary) && (
              <dl className="mt-14 grid max-w-md grid-cols-3 gap-6 border-t border-ink/10 pt-6">
                {loading && [0, 1, 2].map((i) => (
                  <div key={i} className="h-12 animate-pulse rounded-md bg-ink/5" />
                ))}
                {summary && (
                  <>
                    <Metric label="Hit rate" value={`${summary.hit_rate}%`} />
                    <Metric label="Avg winner" value={`+${summary.avg_winner}%`} tone="win" />
                    <Metric label="Avg loser" value={`${summary.avg_loser}%`} tone="loss" />
                  </>
                )}
              </dl>
            )}
            {summary && (
              <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40">
                {summary.total} scored reads · losses included
              </p>
            )}
          </div>
          <KaiaText alert={featured} loading={loading} />
        </div>
      </section>

      <section id="track-record" className="scroll-mt-24 border-t border-ink/10 px-4 pb-12 pt-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl">The record</h2>
              <p className="mt-4 max-w-xl leading-relaxed text-ink/60">
                Every read she would have texted, marked to the live options market. A hypothetical $100,000 account, $5,000 on each text. Losses stay in the line.
              </p>
            </div>
            <Link href="/wins" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-ink/60">
              Full log <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading && <div className="h-80 animate-pulse rounded-2xl bg-ink/[0.04]" />}
          {record && <GrowthChart alerts={alerts} className="" />}
          {failed && (
            <p className="border-y border-ink/10 py-5 text-sm text-ink/60">
              Her track record is temporarily unavailable. The full log is on the{' '}
              <Link href="/wins" className="font-semibold text-ink underline decoration-ink/25 underline-offset-2">track record page</Link>.
            </p>
          )}
        </div>
      </section>

      <HomeTopReads alerts={alerts} disclaimer={record?.disclaimer || ''} loading={loading} />

      <section id="how" className="border-t border-ink/10 px-4 py-24">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl">How it works</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="border-t border-ink pt-5">
                <p className="font-mono text-xs text-ink/40">0{index + 1}</p>
                <h3 className="mt-3 text-xl font-semibold tracking-tight text-ink">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink/60">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="questions" className="border-t border-ink/10 px-4 py-24">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <h2 className="text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl">Questions</h2>
          <div className="border-t border-ink/10">
            {FAQ.map((item) => (
              <details key={item.q} className="group border-b border-ink/10">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <Plus className="h-4 w-4 shrink-0 text-ink/40 transition-transform duration-300 group-open:rotate-45" />
                </summary>
                <p className="pb-5 leading-relaxed text-ink/60">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-ink/10 px-4 py-28 text-center">
        <BrandMark className="mx-auto h-8 w-8 text-ink" />
        <h2 className="mt-6 text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl">Get her next text.</h2>
        <p className="mt-4 text-ink/60">{priceLine}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
          <Link
            href={trialHref}
            onClick={() => track('home_cta_clicked', { source: 'closing', product: 'kaia' })}
            className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
          >
            Get her texts
          </Link>
          <Link href="/wins" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors hover:text-ink/60">
            Read the full record <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <Footer />
    </div>
  );
}

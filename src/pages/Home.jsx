import React, { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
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
    body: 'Kaia watches off-exchange prints. She looks at notional size, the average price, and whether today’s volume is unusual versus the recent average.'
  },
  {
    title: 'She scores the read',
    body: 'Direction comes from the close versus the average print, and Kaia’s backtest of the structure over 2 years.'
  },
  {
    title: 'She texts you',
    body: 'When a name clears every gate, you get one text in plain language. The trading decision stays with you.'
  }
];

const GATES = [
  {
    title: 'Size',
    body: 'Dark pool notional of at least $250 million, in a stock priced from $50 to $5,000.'
  },
  {
    title: 'Unusual volume',
    body: 'Volume at least 3× the prior 7-day dark pool average.'
  },
  {
    title: 'Direction',
    body: 'A close above the average print is a call. A close below is a put. An indecisive print is a straddle.'
  },
  {
    title: 'Hit rate',
    body: 'A walk-forward hit rate at about 30 days to expiration, using only history that existed on the signal day. It has to clear 50% (45% for a direction-confirmed put) and stay under 75%.'
  },
  {
    title: 'Still a live name',
    body: 'Names whose recent volatility has collapsed, the usual signature of a pinned buyout, are left off the text.'
  }
];

const FAQ = [
  {
    q: 'Who is Kaia?',
    a: 'Kaia is an AI trading assistant from KAHF Capital. She watches unusual dark pool flow, scores a tradeable read, and texts you when one clears. You place the trade. She keeps the record public.'
  },
  {
    q: 'When does she text?',
    a: 'When a name clears every gate on the day of the print: size, unusual volume, direction, and a walk-forward hit rate. Quiet days stay quiet.'
  },
  {
    q: 'Can I see her results before I subscribe?',
    a: 'Yes. Her track record and top trades are on this page. The full log, including losses and open marks, is on the track record page.'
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

function moneyCompact(value) {
  return Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1
  }).format(value);
}

function latestAlert(alerts) {
  if (!alerts?.length) return null;
  return [...alerts].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function Incoming({ children, delay = 0 }) {
  return (
    <div
      className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-ink shadow-sm"
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function KaiaText({ alert, loading }) {
  return (
    <div className="phone-stage relative mx-auto w-full max-w-[340px]">
      <div className="phone-glow" aria-hidden="true" />
      <div className="phone-tilt relative rounded-[2.4rem] bg-ink p-2.5 ring-1 ring-signal/30" aria-label="A text from Kaia">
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
              <div className="font-display text-sm font-medium leading-none text-ink">Kaia</div>
              <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-pine">KAHF Capital</div>
            </div>
          </div>
          <div className="space-y-2.5 px-3 pb-5">
            <Incoming delay={80}>Hey. I found a tradeable read.</Incoming>
            {loading ? (
              <div className="ml-1 mr-8 h-28 animate-pulse rounded-2xl border border-ink/10 bg-white" />
            ) : alert ? (
              <div className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white p-3.5 shadow-sm" style={{ animationDelay: '180ms' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-medium text-ink">{alert.ticker}</span>
                  {alert.structure_label && (
                    <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-signal">
                      {alert.structure_label}
                    </span>
                  )}
                </div>
                <dl className="mt-3 space-y-1.5 font-mono text-[11px] text-ink/60">
                  {alert.volume_ratio > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt>Vs recent average</dt>
                      <dd className="font-medium text-ink">{alert.volume_ratio.toFixed(1)}×</dd>
                    </div>
                  )}
                  {alert.total_value > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt>Dark pool notional</dt>
                      <dd className="font-medium text-ink">{moneyCompact(alert.total_value)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt>Scored</dt>
                    <dd className="font-medium text-ink">{fmtDate(alert.date)}</dd>
                  </div>
                  {alert.estimated_return_pct != null && alert.result && alert.result !== 'flat' && (
                    <div className="flex justify-between gap-3">
                      <dt>Marked return</dt>
                      <dd className={`font-medium ${alert.estimated_return_pct >= 0 ? 'text-win' : 'text-loss'}`}>
                        {alert.estimated_return_pct > 0 ? '+' : ''}{Number(alert.estimated_return_pct).toFixed(1)}%
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            ) : (
              <div className="msg-rise ml-1 mr-8 rounded-2xl rounded-tl-md border border-ink/10 bg-white p-3.5 shadow-sm" style={{ animationDelay: '180ms' }}>
                <p className="text-sm font-semibold text-ink">A name that clears every gate</p>
                <p className="mt-2 text-xs leading-relaxed text-ink/60">
                  Size, unusual volume, direction, and a walk-forward hit rate. Then the text goes out.
                </p>
              </div>
            )}
            <Incoming delay={280}>The trading decision stays with you. I’ll keep watching the tape.</Incoming>
          </div>
        </div>
      </div>
      <p className="relative mt-4 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45">
        {loading
          ? 'Loading her latest read'
          : alert
            ? `Scored ${fmtDate(alert.date)}`
            : 'Sample of the text she sends'}
      </p>
    </div>
  );
}

function HeroMetric({ label, value, tone = 'paper' }) {
  const color = tone === 'win' ? 'text-signal' : tone === 'loss' ? 'text-[#f0b4ae]' : 'text-paper';
  return (
    <div>
      <div className={`font-mono text-2xl font-medium tracking-tight sm:text-3xl ${color}`}>{value}</div>
      <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/45">{label}</div>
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

  return (
    <div ref={stageRef} className="min-h-screen bg-paper text-ink">
      <Head>
        <title>Kaia by KAHF Capital — She texts you when she finds a trade</title>
        <meta
          name="description"
          content="Kaia is an AI trading assistant from KAHF Capital. She texts you every time she finds a tradeable read. See her public track record and top trades."
        />
        <meta property="og:title" content="Kaia by KAHF Capital — She texts you when she finds a trade" />
        <meta property="og:description" content="Kaia texts you every time she finds a tradeable read. Her track record and top trades are public." />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={siteConfig.url} />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="canonical" href={siteConfig.url} />
      </Head>
      <Header />
      <div className="scroll-rail" aria-hidden="true">
        <div className="scroll-rail-fill" />
      </div>
      <p className="scroll-readout" data-scroll-readout aria-hidden="true">Intro  ·  0%</p>

      <section id="intro" data-hero className="relative flex min-h-[calc(100vh-4.25rem)] flex-col overflow-hidden bg-ink text-paper">
        <div className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
          <div className="hero-grid" />
          <div className="hero-grid-live" />
          <div className="hero-glow" />
          <div className="hero-mark hidden lg:block">Kaia</div>
        </div>

        <div className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-4 pb-12 pt-14 sm:pt-16 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-16 lg:pb-16 lg:pt-20">
          <div className="hero-copy">
            <div className="mb-5 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-signal">
              <span className="h-1.5 w-1.5 rounded-full bg-signal" />
              AI trading agent · public record
            </div>
            <h1 className="font-display text-5xl font-medium leading-[0.96] tracking-tight text-paper sm:text-6xl lg:text-7xl">
              Meet Kaia.
              <span className="mt-3 block text-[0.62em] italic leading-[1.05] text-signal">She texts you when she finds a trade.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-paper/70 sm:text-lg">
              She reads unusual dark pool flow, scores it walk-forward, and texts you only when every gate clears. The hit rate, the winners, and the losses stay on the page.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href={trialHref}
                onClick={() => track('home_cta_clicked', { source: 'hero', product: 'kimmy' })}
                className="inline-flex items-center justify-center rounded-full bg-signal px-7 py-3.5 text-base font-semibold text-ink transition-colors hover:bg-white"
              >
                Get Kaia’s texts
              </Link>
              <a
                href="#track-record"
                className="inline-flex items-center justify-center rounded-full border border-white/20 px-7 py-3.5 text-base font-semibold text-paper transition-colors hover:border-signal/60 hover:text-signal"
              >
                See her track record
              </a>
            </div>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-paper/40">${siteConfig.pricing.proMonthly.price}/mo or ${siteConfig.pricing.proAnnual.price}/mo billed annually · Cancel anytime</p>

            {(loading || summary) && (
              <div className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-6">
                {loading && [0, 1, 2].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-lg bg-white/5" />
                ))}
                {summary && (
                  <>
                    <HeroMetric label="Hit rate" value={`${summary.hit_rate}%`} tone="win" />
                    <HeroMetric label="Avg winner" value={`+${summary.avg_winner}%`} tone="win" />
                    <HeroMetric label="Avg loser" value={`${summary.avg_loser}%`} tone="loss" />
                  </>
                )}
                {summary && (
                  <p className="col-span-3 font-mono text-[10px] uppercase tracking-[0.14em] text-paper/35">
                    {summary.total} scored reads · losses included
                  </p>
                )}
              </div>
            )}
          </div>
          <KaiaText alert={featured} loading={loading} />
        </div>
      </section>

      <section id="track-record" className="scroll-mt-24 px-4 py-20">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-pine">The record</p>
              <h2 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink sm:text-5xl">Marked to the live market</h2>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink/65">
                Every scored read. The curve is a hypothetical $100,000 account putting $5,000 on each text. Wins and losses both stay in the line.
              </p>
            </div>
            <Link href="/wins" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-pine hover:text-ink">
              Open the full log <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {loading && <div className="h-80 animate-pulse rounded-2xl border border-ink/10 bg-white" />}
          {record && (
            <GrowthChart alerts={alerts} kicker="Hypothetical account" className="mb-0" />
          )}
          {failed && (
            <p className="rounded-2xl border border-ink/10 bg-white px-5 py-4 text-sm text-ink/70">
              Her track record is temporarily unavailable. The full log is on the{' '}
              <Link href="/wins" className="font-semibold text-pine hover:text-ink">track record page</Link>.
            </p>
          )}
        </div>
      </section>

      <HomeTopReads alerts={alerts} disclaimer={record?.disclaimer || ''} loading={loading} />

      <section className="px-4">
        <div data-spot className="spot mx-auto max-w-4xl overflow-hidden rounded-3xl border border-ink/10 bg-white px-6 py-14 text-center sm:px-12">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-ink text-signal">
            <BrandMark className="h-7 w-7" />
          </div>
          <blockquote className="font-display text-3xl font-medium italic leading-snug tracking-tight text-ink sm:text-4xl">
            “I text when a read clears every gate.”
          </blockquote>
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.16em] text-ink/45">Kaia · AI trading agent</p>
        </div>
      </section>

      <section id="how" className="px-4 py-20">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-pine">How a text gets sent</p>
            <h2 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink sm:text-5xl">Three steps. No extra noise.</h2>
            <p className="mt-3 leading-relaxed text-ink/65">
              A dark pool is where large orders trade away from the public exchange. The size and the price hit the tape after the print. Kaia reads that tape, then texts you.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <div key={step.title} data-spot data-read className="step-card spot overflow-hidden rounded-2xl border border-ink/10 bg-white p-6">
                <div className="mb-6 font-mono text-xs tracking-[0.18em] text-pine">0{index + 1}</div>
                <h3 className="font-display text-2xl font-medium tracking-tight text-ink">{step.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-ink/65">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="gates" className="px-4 pb-20">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start">
          <div className="lg:sticky lg:top-24">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-pine">The gates</p>
            <h2 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink sm:text-5xl">What has to clear</h2>
            <p className="mt-4 leading-relaxed text-ink/65">
              Five thresholds to ensure quality reads.
            </p>
          </div>
          <ul className="border-t border-ink/10">
            {GATES.map((gate, index) => (
              <li key={gate.title} data-spot data-read className="gate-row spot grid gap-3 border-b border-ink/10 py-5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-6 sm:px-2">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-ink/35">0{index + 1}</span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-signal">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <p className="font-display text-xl font-medium text-ink sm:hidden">{gate.title}</p>
                </div>
                <div>
                  <p className="hidden font-display text-xl font-medium text-ink sm:block">{gate.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink/65">{gate.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="questions" className="px-4 pb-8">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-8 font-display text-4xl font-medium tracking-tight text-ink sm:text-5xl">Questions, answered.</h2>
          <div className="border-t border-ink/10">
            {FAQ.map((item) => (
              <details key={item.q} data-spot data-read className="spot group border-b border-ink/10">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-medium text-ink">
                  {item.q}
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink/40 transition-transform group-open:rotate-90" />
                </summary>
                <div className="pb-5 leading-relaxed text-ink/65">{item.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="close" className="px-4 pb-4 pt-8">
        <div data-spot className="spot spot-dark relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-ink px-6 py-16 text-center sm:px-12">
          <div className="relative">
            <BrandMark className="mx-auto h-10 w-10 text-signal" />
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-signal">Kaia by KAHF Capital</p>
            <h2 className="mx-auto mt-3 max-w-2xl font-display text-4xl font-medium tracking-tight text-paper sm:text-5xl">
              She texts when a read clears.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-paper/65">
              Subscribe and connect your phone. You get the text. The record stays public, losses included.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href={trialHref}
                onClick={() => track('home_cta_clicked', { source: 'closing', product: 'kimmy' })}
                className="inline-flex items-center justify-center rounded-full bg-signal px-7 py-3.5 text-base font-semibold text-ink transition-colors hover:bg-white"
              >
                Subscribe
              </Link>
              <Link
                href="/wins"
                className="inline-flex items-center justify-center rounded-full border border-white/15 px-7 py-3.5 text-base font-semibold text-paper transition-colors hover:border-signal/50 hover:text-signal"
              >
                Read the full track record
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

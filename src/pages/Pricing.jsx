import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowRight, Check, Plus } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import { siteConfig, buildCheckoutUrl } from '../../lib/site-config';
import { track, readReferralCookie } from '../../lib/analytics';
import { useAuth } from '../context/AuthContext';
import { signupThen } from '../../lib/auth-path';

const INCLUDED = [
  'A text when a name clears every gate',
  'The ticker, the size, and the read in plain language',
  'You decide whether to trade',
  'Her public track record, wins and losses included'
];

const STEPS = [
  { n: '01', title: 'Subscribe', body: 'Checkout takes about a minute. The plan you choose is charged today.' },
  { n: '02', title: 'Connect your phone', body: 'You’re already signed in. Verify your number, and she can text it.' },
  { n: '03', title: 'She texts you', body: 'Kaia writes when a tradeable read clears. Quiet days stay quiet.' }
];

export default function Pricing() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [period, setPeriod] = useState('annual');
  const [refCode, setRefCode] = useState(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(signupThen('/pricing'));
      return;
    }
    setRefCode(readReferralCookie());
    track('pricing_page_viewed');
  }, [authLoading, user, router]);

  const monthly = siteConfig.pricing.proMonthly;
  const annual = siteConfig.pricing.proAnnual;
  const activePlan = period === 'annual' ? annual : monthly;

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-paper text-ink">
        <Head><title>Pricing — Kaia by KAHF Capital</title></Head>
        <Header />
        <div className="flex justify-center py-24">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-ink" />
        </div>
      </div>
    );
  }

  const checkoutUrl = buildCheckoutUrl(activePlan.checkoutUrl, {
    email: user?.email,
    uid: user?.uid,
    refCode,
    utmSource: 'pricing',
    utmCampaign: period
  });

  const choosePeriod = (next) => {
    setPeriod(next);
    track('pricing_toggle', { period: next });
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Head>
        <title>Pricing — Kaia by KAHF Capital</title>
        <meta
          name="description"
          content="Subscribe to Kaia. She texts you when a tradeable read clears. Cancel anytime. From $27/mo."
        />
      </Head>
      <Header />

      <main className="px-4 pb-24 pt-16 sm:pt-24">
        <div className="mx-auto max-w-xl text-center">
          <h1 className="text-5xl font-semibold tracking-[-0.035em] text-ink sm:text-6xl">Get Kaia’s texts</h1>
          <p className="mt-4 text-lg leading-relaxed text-ink/60">
            One plan. She texts you when a read clears, and the record stays public.
          </p>

          <div className="mt-8 inline-flex items-center rounded-full border border-ink/10 bg-white p-1 text-sm" role="group" aria-label="Billing period">
            <button
              type="button"
              aria-pressed={period === 'monthly'}
              onClick={() => choosePeriod('monthly')}
              className={`rounded-full px-5 py-2 font-semibold transition-colors ${period === 'monthly' ? 'bg-ink text-paper' : 'text-ink/55 hover:text-ink'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              aria-pressed={period === 'annual'}
              onClick={() => choosePeriod('annual')}
              className={`flex items-center gap-2 rounded-full px-5 py-2 font-semibold transition-colors ${period === 'annual' ? 'bg-ink text-paper' : 'text-ink/55 hover:text-ink'}`}
            >
              Annual
              <span className="rounded-full bg-signal px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-ink">Save {annual.savingsPct}%</span>
            </button>
          </div>
        </div>

        <div data-spot className="spot spot-dark mx-auto mt-10 max-w-md overflow-hidden rounded-3xl bg-ink p-8 text-paper shadow-phone">
          <div className="flex items-baseline justify-center gap-1">
            <span className="text-6xl font-semibold tracking-tight">${activePlan.price}</span>
            <span className="text-paper/50">/{activePlan.period}</span>
          </div>
          <p className="mt-2 text-center text-sm text-paper/55">
            {period === 'annual'
              ? `$${annual.annualTotal}/yr billed annually. Save $${(monthly.price * 12) - annual.annualTotal}/yr.`
              : 'Billed monthly. Switch to annual anytime.'}
          </p>

          <ul className="mt-7 space-y-3 border-t border-white/10 pt-6 text-sm">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-paper/85">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <a
            href={checkoutUrl}
            onClick={() => track('pricing_cta_clicked', { plan: 'pro', period, signedIn: !!user })}
            className="mt-8 flex w-full items-center justify-center gap-2 rounded-full bg-signal px-6 py-4 text-base font-semibold text-ink transition-colors hover:bg-white"
          >
            Subscribe
            <ArrowRight className="h-4 w-4" />
          </a>
          <p className="mt-4 text-center text-xs leading-relaxed text-paper/45">
            Checkout is tied to {user.email}. You’ll come back signed in, then connect your phone.
          </p>
          <p className="mt-2 text-center text-xs leading-relaxed text-paper/45">
            This plan is charged today at{' '}
            {period === 'annual' ? `$${annual.annualTotal}/year` : `$${monthly.price}/month`} and renews automatically until you cancel.
            Cancel in the{' '}
            <a href={siteConfig.manageBillingUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-signal">
              billing portal
            </a>{' '}
            and you keep access through the period you already paid for.{' '}
            <Link href="/about#billing" className="underline hover:text-signal">Subscription terms</Link>
            {' · '}
            <Link href="/about#terms" className="underline hover:text-signal">Terms</Link>
          </p>
        </div>

        <ol className="mx-auto mt-20 grid max-w-3xl gap-10 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.n} className="border-t border-ink pt-5">
              <p className="font-mono text-xs text-ink/40">{step.n}</p>
              <p className="mt-3 text-lg font-semibold tracking-tight text-ink">{step.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-ink/60">{step.body}</p>
            </li>
          ))}
        </ol>

        <section className="mx-auto mt-24 max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">Before you subscribe</h2>
          <div className="mt-6 border-t border-ink/10">
            <Faq q="When does the first text arrive?">
              After you connect your phone. Kaia writes when a name clears every gate that day. If nothing clears, she stays quiet.
            </Faq>
            <Faq q="Which account gets Pro?">
              The one you're signed in to now. Checkout is tied to it, so Pro shows up as soon as the payment clears. You connect your phone right after.
            </Faq>
            <Faq q="When does the plan renew?">
              {period === 'annual'
                ? `The annual plan continues at $${annual.annualTotal}/year unless you cancel.`
                : `The monthly plan continues at $${monthly.price}/month unless you cancel.`}
              {' '}You can switch plans in the billing portal.
            </Faq>
            <Faq q="How do I stop texts or cancel?">
              Reply STOP and the texts end. Cancel the plan in the billing portal and you keep access through the period you already paid for. Each text is a read, not a recommendation. The trade stays yours.
            </Faq>
          </div>
          <p className="mt-8 text-sm leading-relaxed text-ink/60">
            Want the receipts first?{' '}
            <Link href="/wins" className="font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
              Read Kaia’s track record
            </Link>
            , losses included. Questions?{' '}
            <a href={`mailto:${siteConfig.supportEmail}`} className="font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
              {siteConfig.supportEmail}
            </a>
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}

function Faq({ q, children }) {
  return (
    <details className="group border-b border-ink/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 font-medium text-ink [&::-webkit-details-marker]:hidden">
        {q}
        <Plus className="h-4 w-4 shrink-0 text-ink/40 transition-transform duration-300 group-open:rotate-45" />
      </summary>
      <div className="pb-5 text-sm leading-relaxed text-ink/60">{children}</div>
    </details>
  );
}

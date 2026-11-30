import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Check, ShieldCheck, ArrowRight, Phone, MessageCircle } from 'lucide-react';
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
  { n: '1', title: 'Start the trial', body: 'Checkout takes about a minute. A card starts the 7 days.' },
  { n: '2', title: 'Connect your phone', body: 'You’re already signed in. Verify your number, and she can text it.' },
  { n: '3', title: 'She texts you', body: 'Kaia writes when a tradeable read clears. Quiet days stay quiet.' }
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

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Head>
        <title>Pricing — Kaia by KAHF Capital</title>
        <meta
          name="description"
          content="Start a 7-day free trial of Kaia. She texts you when a tradeable read clears. Cancel anytime. From $27/mo."
        />
      </Head>
      <Header />

      <section className="px-4 py-12 sm:py-16">
        <div className="mx-auto max-w-xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-pine">
            <ShieldCheck className="h-3.5 w-3.5" />
            7-day free trial · Cancel anytime
          </div>
          <h1 className="font-display text-5xl font-medium tracking-tight text-ink sm:text-6xl">
            Get Kaia’s texts
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-ink/65">
            One subscription. She texts you when a tradeable read clears, and the record stays public.
          </p>

          <div className="mt-7 inline-flex items-center rounded-full border border-ink/10 bg-white p-1 text-sm">
            <button
              onClick={() => { setPeriod('monthly'); track('pricing_toggle', { period: 'monthly' }); }}
              className={`rounded-full px-5 py-2 font-semibold transition-colors ${period === 'monthly' ? 'bg-ink text-paper' : 'text-ink/55 hover:text-ink'}`}
            >
              Monthly
            </button>
            <button
              onClick={() => { setPeriod('annual'); track('pricing_toggle', { period: 'annual' }); }}
              className={`flex items-center gap-2 rounded-full px-5 py-2 font-semibold transition-colors ${period === 'annual' ? 'bg-ink text-paper' : 'text-ink/55 hover:text-ink'}`}
            >
              Annual
              <span className="rounded-full bg-signal px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-ink">Save {annual.savingsPct}%</span>
            </button>
          </div>
        </div>

        <div data-spot className="spot spot-dark relative mx-auto mt-8 max-w-md rounded-3xl bg-ink p-7 text-paper shadow-phone ring-1 ring-signal/50">
          <div className="absolute -top-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-signal px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-ink">
            Kaia
          </div>
          <div className="relative mt-2 flex items-baseline justify-center gap-1">
            <span className="font-display text-6xl font-medium">${activePlan.price}</span>
            <span className="text-paper/50">/{activePlan.period}</span>
          </div>
          <p className="relative mt-2 text-center text-sm text-paper/55">
            {period === 'annual'
              ? `$${annual.annualTotal}/yr billed annually after the trial. Save $${(monthly.price * 12) - annual.annualTotal}/yr.`
              : 'Billed monthly after the trial. Switch to annual anytime.'}
          </p>

          <ul className="relative mt-6 space-y-2.5 text-sm">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-2 text-paper/85">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <a
            href={checkoutUrl}
            onClick={() => track('pricing_cta_clicked', { plan: 'pro', period, signedIn: !!user })}
            className="relative mt-7 flex w-full items-center justify-center gap-2 rounded-full bg-signal px-6 py-4 text-base font-semibold text-ink transition-colors hover:bg-white"
          >
            Start 7-day free trial
            <ArrowRight className="h-4 w-4" />
          </a>
          <p className="relative mt-3 text-center text-xs leading-relaxed text-paper/45">
            Checkout is tied to {user.email}. You’ll come back signed in, then connect your phone.
          </p>
          <p className="relative mt-2 text-center text-xs leading-relaxed text-paper/45">
            After the {siteConfig.trial.days}-day trial, this plan renews automatically at{' '}
            {period === 'annual' ? `$${annual.annualTotal}/year` : `$${monthly.price}/month`} until you cancel.
            Cancel in the{' '}
            <a href={siteConfig.manageBillingUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-signal">
              billing portal
            </a>{' '}
            before the trial ends and the paid plan never starts.{' '}
            <Link href="/about#billing" className="underline hover:text-signal">Subscription terms</Link>
            {' · '}
            <Link href="/about#terms" className="underline hover:text-signal">Terms</Link>
          </p>
        </div>

        <ol className="mx-auto mt-12 grid max-w-3xl gap-4 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.n} data-spot className="spot overflow-hidden rounded-2xl border border-ink/10 bg-white p-5 text-left">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-ink font-mono text-sm text-signal">
                {step.n}
              </div>
              <p className="font-display text-xl font-medium text-ink">{step.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-ink/65">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="px-4 py-14">
        <div className="mx-auto grid max-w-3xl gap-8 text-center sm:grid-cols-3">
          <Aside icon={ShieldCheck} title="Cancel anytime" body="Stop in the billing portal before the trial ends and the paid plan never starts." />
          <Aside icon={Phone} title="One number" body="Kaia texts the phone you verify. Reply STOP and the texts end." />
          <Aside icon={MessageCircle} title="Plain language" body="Each text is a read, not a recommendation. The trade stays yours." />
        </div>
        <p className="mx-auto mt-10 max-w-xl text-center text-sm text-gray-600">
          Want the receipts first?{' '}
          <Link href="/wins" className="font-semibold text-pine hover:text-ink">
            Read Kaia’s track record
          </Link>
          , including the losses.
        </p>
      </section>

      <section className="px-4 py-14">
        <div className="mx-auto max-w-2xl">
          <h2 className="mb-6 text-center font-display text-3xl font-medium text-ink">Before you start</h2>
          <div className="space-y-3">
            <Faq q="When does the first text arrive?">
              After you connect your phone. Kaia writes when a name clears every gate that day. If nothing clears, she stays quiet.
            </Faq>
            <Faq q="Do I need an account before checkout?">
              No. Pay first, then sign in with that email. Pro attaches to the account and you connect your phone from there.
            </Faq>
            <Faq q="What happens when the trial ends?">
              {period === 'annual'
                ? `The annual plan continues at $${annual.annualTotal}/year unless you cancel.`
                : `The monthly plan continues at $${monthly.price}/month unless you cancel.`}
              {' '}You can switch plans in the billing portal.
            </Faq>
          </div>
          <p className="mt-8 text-center text-sm text-gray-600">
            Questions?{' '}
            <a href={`mailto:${siteConfig.supportEmail}`} className="font-semibold text-pine hover:text-ink">
              {siteConfig.supportEmail}
            </a>
          </p>
        </div>
      </section>

      <Footer />
    </div>
  );
}

function Aside({ icon: Icon, title, body }) {
  return (
    <div>
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-ink/10 bg-white">
        <Icon className="h-5 w-5 text-pine" />
      </div>
      <h3 className="font-display text-xl font-medium text-ink">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink/65">{body}</p>
    </div>
  );
}

function Faq({ q, children }) {
  return (
    <details data-spot className="spot group overflow-hidden rounded-2xl border border-ink/10 bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between p-5 font-medium text-ink">
        {q}
        <ArrowRight className="h-4 w-4 text-ink/40 transition-transform group-open:rotate-90" />
      </summary>
      <div className="px-5 pb-5 text-sm leading-relaxed text-ink/65">{children}</div>
    </details>
  );
}

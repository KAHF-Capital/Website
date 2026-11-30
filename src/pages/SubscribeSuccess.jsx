import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { CheckCircle, Loader2, LogIn, Sparkles, ArrowRight } from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import { useAuth } from '../context/AuthContext';
import { siteConfig } from '../../lib/site-config';
import { track } from '../../lib/analytics';

/**
 * Stripe Payment Link success redirect target.
 * Configure in Stripe Dashboard → Payment Link → After payment → Redirect to:
 *   https://www.kahfcapital.com/subscribe/success?session_id={CHECKOUT_SESSION_ID}
 */
export default function SubscribeSuccess() {
  const router = useRouter();
  const { user, loading, refreshUserData } = useAuth();
  const [status, setStatus] = useState('loading'); // loading | success | needs_auth | error
  const [message, setMessage] = useState('');
  const sessionId = typeof router.query.session_id === 'string' ? router.query.session_id : null;

  useEffect(() => {
    if (!router.isReady || loading) return;

    let cancelled = false;

    async function run() {
      track('subscribe_success_viewed', { hasSession: !!sessionId, signedIn: !!user });

      if (!user) {
        setStatus('needs_auth');
        setMessage('Sign in with the email you used at checkout to unlock Pro.');
        return;
      }

      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/claim-subscription', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          // With a session id we link that exact checkout; without one (rare,
          // misconfigured redirect) fall back to a live Stripe lookup by email.
          body: JSON.stringify(sessionId ? { sessionId } : { deep: true })
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (!res.ok) {
          setStatus('error');
          setMessage(data.error || 'Something went wrong linking your subscription.');
          return;
        }

        await refreshUserData();
        setStatus('success');
        setMessage(
          data.emailMismatch
            ? `Pro is unlocked on this account. Checkout used ${data.sessionEmail}. Connect your phone and Kaia can text you.`
            : 'Pro is unlocked. Connect your phone and Kaia will text you when a read clears.'
        );
        track('subscribe_claimed', { source: data.source, status: data.status });
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setMessage(err.message || 'Could not confirm your subscription.');
        }
      }
    }

    run();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, loading, user?.uid, sessionId]);

  useEffect(() => {
    if (status !== 'success') return undefined;
    const timer = setTimeout(() => router.push('/kimi'), 1600);
    return () => clearTimeout(timer);
  }, [status, router]);

  const loginHref = `/login?redirect=${encodeURIComponent(
    `/subscribe/success${sessionId ? `?session_id=${sessionId}` : ''}`
  )}`;
  const signupHref = `/signup?redirect=${encodeURIComponent(
    `/subscribe/success${sessionId ? `?session_id=${sessionId}` : ''}`
  )}`;

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <Head>
        <title>Welcome to Pro — {siteConfig.brand}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Header />

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full text-center">
          {status === 'loading' && (
            <>
              <Loader2 className="mx-auto mb-4 h-10 w-10 animate-spin text-pine" />
              <h1 className="mb-2 font-display text-3xl font-medium text-ink">Confirming your subscription…</h1>
              <p className="text-sm text-ink/65">This only takes a moment.</p>
            </>
          )}

          {status === 'success' && (
            <>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-signal">
                <CheckCircle className="h-8 w-8" />
              </div>
              <h1 className="mb-2 font-display text-3xl font-medium text-ink">Welcome to Pro</h1>
              <p className="mb-8 text-sm text-ink/65">{message}</p>
              <div className="flex flex-col justify-center gap-3 sm:flex-row">
                <Link
                  href="/kimi"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-signal hover:bg-pine"
                >
                  <Sparkles className="h-4 w-4" />
                  Connect your phone
                </Link>
                <Link
                  href="/account"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-ink/15 px-5 py-3 font-medium text-ink hover:bg-white"
                >
                  Account settings
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          )}

          {status === 'needs_auth' && (
            <>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-signal">
                <LogIn className="h-7 w-7" />
              </div>
              <h1 className="mb-2 font-display text-3xl font-medium text-ink">One quick step</h1>
              <p className="mb-8 text-sm text-ink/65">
                Payment received. Sign in with the <strong>same email</strong> you used at checkout. Then connect your phone so Kaia can text you.
              </p>
              <div className="flex flex-col gap-3">
                <Link
                  href={loginHref}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-signal hover:bg-pine"
                >
                  Sign in to unlock Pro
                </Link>
                <Link
                  href={signupHref}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-ink/15 px-5 py-3 font-medium text-ink hover:bg-white"
                >
                  Create account
                </Link>
              </div>
            </>
          )}

          {status === 'error' && (
            <>
              <h1 className="mb-2 font-display text-3xl font-medium text-ink">We hit a snag</h1>
              <p className="mb-6 text-sm text-ink/65">{message}</p>
              <p className="mb-6 text-xs text-ink/45">
                If you were charged, email {siteConfig.supportEmail} and we&apos;ll activate you right away.
              </p>
              <Link href="/account" className="text-sm font-semibold text-pine hover:text-ink">
                Go to account →
              </Link>
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

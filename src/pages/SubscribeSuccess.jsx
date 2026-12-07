import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Loader2, LogIn } from 'lucide-react';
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
        track('subscribe_claimed', { source: data.source, status: data.status });
        router.replace('/kaia?tab=setup&confirm=1');
        return;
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

  const loginHref = `/login?redirect=${encodeURIComponent(
    `/subscribe/success${sessionId ? `?session_id=${sessionId}` : ''}`
  )}`;
  const signupHref = `/signup?redirect=${encodeURIComponent(
    `/subscribe/success${sessionId ? `?session_id=${sessionId}` : ''}`
  )}`;

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <Head>
        <title>{`Welcome to Pro — ${siteConfig.brand}`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Header />

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full text-center">
          {status === 'loading' && (
            <>
              <Loader2 className="mx-auto mb-4 h-10 w-10 animate-spin text-ink/40" />
              <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">Payment received</h1>
              <p className="text-sm text-ink/65">Opening Kaia so you can turn on texts.</p>
            </>
          )}

          {status === 'needs_auth' && (
            <>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-signal">
                <LogIn className="h-7 w-7" />
              </div>
              <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">Sign in to turn on texts</h1>
              <p className="mb-8 text-sm text-ink/65">
                Use the email from checkout. You&apos;ll land on Kaia, then send one text from your phone.
              </p>
              <div className="flex flex-col gap-3">
                <Link
                  href={loginHref}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-signal transition-colors hover:bg-ink/85"
                >
                  Sign in
                </Link>
                <Link href={signupHref} className="text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
                  I don&apos;t have an account yet
                </Link>
              </div>
            </>
          )}

          {status === 'error' && (
            <>
              <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">We hit a snag</h1>
              <p className="mb-6 text-sm text-ink/65">{message}</p>
              <p className="mb-6 text-xs text-ink/45">
                If you were charged, email {siteConfig.supportEmail} and we&apos;ll activate you right away.
              </p>
              <Link href="/kaia?tab=setup" className="text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
                Back to Kaia
              </Link>
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

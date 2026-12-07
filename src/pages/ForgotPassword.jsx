import React, { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowLeft, CheckCircle, AlertCircle } from 'lucide-react';
import { resetPassword } from '../../lib/firebase';
import Header from '../components/Header';
import Footer from './Footer';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const result = await resetPassword(email);

    if (result.success) {
      setSuccess(true);
    } else {
      setError(result.error);
    }

    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Header />

      <div className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-3xl border border-ink/10 bg-white p-8">
          <Link href="/login" className="mb-6 inline-flex items-center text-sm text-ink/55 transition-colors hover:text-ink">
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back to sign in
          </Link>

          {success ? (
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-signal">
                <CheckCircle className="h-7 w-7" />
              </div>
              <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">Check your email</h1>
              <p className="mb-6 text-ink/65">
                We sent a password reset link to <strong className="text-ink">{email}</strong>.
              </p>
              <p className="mb-6 text-sm text-ink/50">
                Didn&apos;t get it? Check your spam folder or{' '}
                <button
                  type="button"
                  onClick={() => setSuccess(false)}
                  className="text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink"
                >
                  try again
                </button>
                .
              </p>
              <Link
                href="/login"
                className="block w-full rounded-full bg-ink py-3 text-center font-semibold text-signal transition-colors hover:bg-ink/85"
              >
                Return to sign in
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-8 text-center">
                <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">Reset your password</h1>
                <p className="text-ink/65">Enter your email and we&apos;ll send you a reset link.</p>
              </div>

              {error && (
                <div className="mb-6 flex items-start rounded-xl border border-loss/20 bg-loss/[0.06] p-4">
                  <AlertCircle className="mr-2 mt-0.5 h-5 w-5 flex-shrink-0 text-loss" />
                  <p className="text-sm text-loss">{error}</p>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="email" className="mb-1 block text-sm font-medium text-ink/70">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 transform text-ink/35" />
                    <input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      required
                      className="w-full rounded-lg border border-ink/15 bg-white py-3 pl-10 pr-4 focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-full bg-ink py-3 font-semibold text-signal transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? 'Sending...' : 'Send reset link'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      <Footer />
    </div>
  );
}

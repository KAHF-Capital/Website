import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Mail, Lock, User, Eye, EyeOff, AlertCircle, CheckCircle } from 'lucide-react';
import { signUp, signInWithGoogle } from '../../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { safeInternalPath } from '../../lib/auth-path';
import Header from '../components/Header';
import Footer from './Footer';

export default function Signup() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { redirect } = router.query;
  const nextPath = safeInternalPath(redirect, '/pricing');

  useEffect(() => {
    if (!router.isReady || authLoading || !user) return;
    router.push(nextPath);
  }, [router.isReady, user, authLoading, router, nextPath]);

  // Password strength indicators
  const passwordChecks = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password)
  };

  const isPasswordStrong = Object.values(passwordChecks).every(Boolean);

  const handleEmailSignUp = async (e) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (!isPasswordStrong) {
      setError('Please create a stronger password');
      return;
    }

    setLoading(true);

    const result = await signUp(email, password, name);
    
    if (result.success) {
      router.push(nextPath);
    } else {
      setError(result.error);
    }
    
    setLoading(false);
  };

  const handleGoogleSignUp = async () => {
    setError('');
    setLoading(true);

    const result = await signInWithGoogle();
    
    if (result.success) {
      router.push(nextPath);
    } else {
      setError(result.error);
    }
    
    setLoading(false);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-ink"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Header />
      
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="rounded-3xl border border-ink/10 bg-white p-8">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="mb-2 text-3xl font-semibold tracking-tight text-ink">Create your account</h1>
            <p className="text-ink/65">
              You’ll stay signed in through checkout, and come back that way after you subscribe.
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-6 flex items-start rounded-xl border border-loss/20 bg-loss/[0.06] p-4">
              <AlertCircle className="mr-2 mt-0.5 h-5 w-5 flex-shrink-0 text-loss" />
              <p className="text-sm text-loss">{error}</p>
            </div>
          )}

          {/* Google Sign Up */}
          <button
            onClick={handleGoogleSignUp}
            disabled={loading}
            className="mb-6 flex w-full items-center justify-center rounded-full border border-ink/15 bg-white px-4 py-3 text-ink transition-colors hover:bg-paper disabled:opacity-50"
          >
            <svg className="h-5 w-5 mr-3" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </button>

          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-ink/10"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-white px-2 text-ink/45">Or sign up with email</span>
            </div>
          </div>

          {/* Email Form */}
          <form onSubmit={handleEmailSignUp} className="space-y-4">
            <div>
              <label htmlFor="name" className="mb-1 block text-sm font-medium text-ink/70">
                Full Name
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-ink/35" />
                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="John Doe"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-lg border border-ink/15 bg-white focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10"
                />
              </div>
            </div>

            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-ink/70">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-ink/35" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-lg border border-ink/15 bg-white focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="mb-1 block text-sm font-medium text-ink/70">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-ink/35" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full pl-10 pr-12 py-3 rounded-lg border border-ink/15 bg-white focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-ink/35 hover:text-ink/60"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              
              {/* Password Strength */}
              {password && (
                <div className="mt-2 space-y-1">
                  <div className="flex items-center text-xs">
                    {passwordChecks.length ? (
                      <CheckCircle className="mr-1 h-3 w-3 text-win" />
                    ) : (
                      <AlertCircle className="mr-1 h-3 w-3 text-ink/30" />
                    )}
                    <span className={passwordChecks.length ? 'text-win' : 'text-ink/45'}>
                      At least 8 characters
                    </span>
                  </div>
                  <div className="flex items-center text-xs">
                    {passwordChecks.uppercase && passwordChecks.lowercase ? (
                      <CheckCircle className="mr-1 h-3 w-3 text-win" />
                    ) : (
                      <AlertCircle className="mr-1 h-3 w-3 text-ink/30" />
                    )}
                    <span className={passwordChecks.uppercase && passwordChecks.lowercase ? 'text-win' : 'text-ink/45'}>
                      Upper & lowercase letters
                    </span>
                  </div>
                  <div className="flex items-center text-xs">
                    {passwordChecks.number ? (
                      <CheckCircle className="mr-1 h-3 w-3 text-win" />
                    ) : (
                      <AlertCircle className="mr-1 h-3 w-3 text-ink/30" />
                    )}
                    <span className={passwordChecks.number ? 'text-win' : 'text-ink/45'}>
                      At least one number
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="confirmPassword" className="mb-1 block text-sm font-medium text-ink/70">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-ink/35" />
                <input
                  id="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-lg border border-ink/15 bg-white focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10"
                />
              </div>
              {confirmPassword && password !== confirmPassword && (
                <p className="mt-1 text-xs text-loss">Passwords do not match</p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !isPasswordStrong || password !== confirmPassword}
              className="w-full rounded-full bg-ink py-3 font-semibold text-signal transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          </form>

          {/* Terms */}
          <p className="mt-4 text-center text-xs text-ink/45">
            By signing up, you agree to our{' '}
            <Link href="/terms" className="text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link href="/privacy" className="text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
              Privacy Policy
            </Link>
          </p>

          {/* Sign In Link */}
          <p className="mt-6 text-center text-ink/60">
            Already have an account?{' '}
            <Link href={nextPath === '/pricing' ? '/login?redirect=/pricing' : `/login?redirect=${encodeURIComponent(nextPath)}`} className="font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
              Sign in
            </Link>
          </p>
        </div>
      </div>
      
      <Footer />
    </div>
  );
}



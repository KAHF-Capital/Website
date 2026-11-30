import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Menu, X, User, LogOut, Settings, ChevronDown, Bot, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { track } from '../../lib/analytics';
import BrandMark from './BrandMark';
import { pricingEntry, signupThen } from '../../lib/auth-path';

const navigationItems = [
  { href: '/kimi', label: 'Kaia', primary: true },
  { href: '/wins', label: 'Track Record' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' }
];

export default function Header() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const router = useRouter();
  const { user, loading, signOut, hasActiveSubscription } = useAuth();

  const isActiveRoute = (href) =>
    router.pathname === href || router.pathname.startsWith(`${href}/`);
  const isHome = router.pathname === '/';
  const ctaHref = !user ? signupThen('/pricing') : hasActiveSubscription() ? '/kimi' : '/pricing';
  const ctaLabel = 'Get her texts';
  const hrefFor = (href) => (href === '/pricing' ? pricingEntry(user) : href);
  const closeMenu = () => setIsMobileMenuOpen(false);

  const handleSignOut = async () => {
    await signOut();
    setShowUserMenu(false);
    router.push('/');
  };

  const renderNavItem = (item) => {
    const isActive = isActiveRoute(item.href);
    let cls = 'transition-colors font-medium text-sm whitespace-nowrap';
    if (item.primary) {
      cls += isActive
        ? ' text-ink underline decoration-pine decoration-2 underline-offset-[6px] inline-flex items-center gap-1.5'
        : ' text-ink hover:text-pine inline-flex items-center gap-1.5';
    } else {
      cls += isActive
        ? ' text-ink underline decoration-pine decoration-2 underline-offset-[6px]'
        : ' text-ink/60 hover:text-ink';
    }
    return (
      <Link
        key={item.href}
        href={hrefFor(item.href)}
        className={cls}
        onClick={() => track('nav_click', { href: item.href })}
      >
        {item.primary && <Sparkles className="h-3.5 w-3.5" />}
        {item.label}
      </Link>
    );
  };

  const renderAuthButtons = () => {
    if (loading) {
      return <div className="w-8 h-8 rounded-full bg-gray-200 animate-pulse" />;
    }

    if (user) {
      return (
        <div className="relative">
          <button
            onClick={() => setShowUserMenu(!showUserMenu)}
            className="flex items-center space-x-2 text-ink/80 hover:text-ink transition-colors"
          >
            <div className="w-8 h-8 rounded-full bg-pine/10 flex items-center justify-center">
              {user.photoURL ? (
                <img src={user.photoURL} alt="" className="w-8 h-8 rounded-full" />
              ) : (
                <User className="h-4 w-4 text-pine" />
              )}
            </div>
            <span className="hidden md:inline font-medium text-sm">
              {user.displayName || user.email?.split('@')[0]}
            </span>
            <ChevronDown className="h-4 w-4" />
          </button>
          <AnimatePresence>
            {showUserMenu && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute right-0 mt-2 w-56 bg-paper border border-ink/10 rounded-lg shadow-lg py-1 z-50"
              >
                <div className="px-4 py-3 border-b border-ink/10">
                  <p className="text-sm font-medium text-ink">{user.displayName || 'User'}</p>
                  <p className="text-xs text-ink/50 truncate">{user.email}</p>
                  {hasActiveSubscription() && (
                    <span className="inline-block mt-1 px-2 py-0.5 bg-signal text-ink text-xs rounded-full font-medium">
                      Pro
                    </span>
                  )}
                </div>
                <Link
                  href="/account"
                  onClick={() => setShowUserMenu(false)}
                  className="flex items-center px-4 py-2 text-sm text-ink/80 hover:bg-ink/5"
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Account
                </Link>
                <a
                  href="https://billing.stripe.com/p/login/cNi28tdb74N6d8L6lz0oM00"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowUserMenu(false)}
                  className="flex items-center px-4 py-2 text-sm text-ink/80 hover:bg-ink/5"
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Manage Subscription
                </a>
                <button
                  onClick={handleSignOut}
                  className="flex items-center w-full px-4 py-2 text-sm text-red-600 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4 mr-2" />
                  Sign Out
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    }

    return (
      <div className="flex items-center space-x-2">
        <Link
          href="/login"
          className="text-ink/70 hover:text-ink font-medium text-sm transition-colors px-3 py-2"
        >
          Sign In
        </Link>
        <Link
          href={ctaHref}
          onClick={() => track('header_cta_clicked', { source: 'desktop', product: isHome ? 'kimmy' : 'kahf' })}
          className="bg-ink hover:bg-pine text-signal px-4 py-2 rounded-full font-semibold text-sm transition-colors whitespace-nowrap"
        >
          {ctaLabel}
        </Link>
      </div>
    );
  };

  return (
    <header className="border-b border-ink/10 sticky top-0 bg-paper/85 backdrop-blur-md z-50">
      <div className="max-w-7xl mx-auto px-4 py-3.5">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-ink">
            <BrandMark className="h-8 w-8 sm:h-9 sm:w-9" />
            <div>
              <h1 className="font-display text-base sm:text-lg font-medium tracking-tight text-ink leading-none whitespace-nowrap">
                {isHome ? 'Kaia' : 'KAHF Capital'}
              </h1>
              <p className={`font-mono text-[10px] text-ink/45 uppercase tracking-[0.14em] mt-0.5 ${isHome ? 'block' : 'hidden sm:block'}`}>
                {isHome ? 'by KAHF Capital' : 'Dark Pool Insights'}
              </p>
            </div>
          </Link>

          <div className="hidden lg:flex items-center space-x-5">
            <nav className="flex items-center space-x-4">{navigationItems.map(renderNavItem)}</nav>
            {renderAuthButtons()}
          </div>

          <div className="lg:hidden flex items-center space-x-2">
            {!loading && user ? (
              <button onClick={() => setShowUserMenu(!showUserMenu)} className="p-1">
                <div className="w-8 h-8 rounded-full bg-pine/10 flex items-center justify-center">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="w-8 h-8 rounded-full" />
                  ) : (
                    <User className="h-4 w-4 text-pine" />
                  )}
                </div>
              </button>
            ) : !loading ? (
              <Link
                href={ctaHref}
                className="text-xs font-semibold bg-ink text-signal px-3 py-1.5 rounded-full whitespace-nowrap"
              >
                {ctaLabel}
              </Link>
            ) : null}
            <button
              className="p-2 text-ink hover:text-pine touch-manipulation"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Toggle menu"
            >
              {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showUserMenu && user && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="lg:hidden absolute right-4 top-16 w-56 bg-paper border border-ink/10 rounded-lg shadow-lg py-1 z-50"
          >
            <div className="px-4 py-3 border-b border-ink/10">
              <p className="text-sm font-medium text-ink">{user.displayName || 'User'}</p>
              <p className="text-xs text-ink/50 truncate">{user.email}</p>
              {hasActiveSubscription() && (
                <span className="inline-block mt-1 px-2 py-0.5 bg-signal text-ink text-xs rounded-full font-medium">
                  Pro
                </span>
              )}
            </div>
            <Link
              href="/account"
              onClick={() => setShowUserMenu(false)}
                  className="flex items-center px-4 py-2 text-sm text-ink/80 hover:bg-ink/5"
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Account
                </Link>
                <button
              onClick={handleSignOut}
              className="flex items-center w-full px-4 py-2 text-sm text-red-600 hover:bg-red-50"
            >
              <LogOut className="h-4 w-4 mr-2" />
              Sign Out
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="lg:hidden overflow-hidden border-t border-ink/10"
          >
            <nav className="flex flex-col p-3 space-y-1 bg-paper">
              {navigationItems.map((item) => {
                const isActive = isActiveRoute(item.href);
                return (
                  <Link
                    key={item.href}
                    href={hrefFor(item.href)}
                    className={`w-full text-left px-3 py-3 rounded-md font-medium transition-colors flex items-center gap-2 ${
                      isActive ? 'text-ink bg-signal/40' : 'text-ink/80 hover:text-ink hover:bg-ink/5'
                    }`}
                    onClick={closeMenu}
                  >
                    {item.primary && <Bot className="h-4 w-4" />}
                    {item.label}
                  </Link>
                );
              })}
              {!user && !loading && (
                <Link
                  href={ctaHref}
                  className="w-full text-center py-3 bg-ink text-signal rounded-full font-semibold mt-2"
                  onClick={closeMenu}
                >
                  {ctaLabel}
                </Link>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Menu, X, User, LogOut, Settings, ChevronDown, CreditCard } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { track } from '../../lib/analytics';
import { siteConfig } from '../../lib/site-config';
import BrandMark from './BrandMark';
import { pricingEntry, signupThen } from '../../lib/auth-path';

const BASE_NAV = [
  { href: '/wins', label: 'Track record' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' }
];

function Avatar({ user }) {
  return (
    <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-ink/5">
      {user.photoURL ? (
        <img src={user.photoURL} alt="" className="h-8 w-8 rounded-full" />
      ) : (
        <User className="h-4 w-4 text-ink/60" />
      )}
    </span>
  );
}

export default function Header() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const router = useRouter();
  const { user, loading, signOut, hasActiveSubscription } = useAuth();

  const navigationItems = user ? [{ href: '/kaia', label: 'Kaia' }, ...BASE_NAV] : BASE_NAV;
  const isActiveRoute = (href) =>
    router.pathname === href || router.pathname.startsWith(`${href}/`);
  const isHome = router.pathname === '/';
  const ctaHref = signupThen('/pricing');
  const ctaLabel = 'Get her texts';
  const hrefFor = (href) => (href === '/pricing' ? pricingEntry(user) : href);
  const closeMenu = () => setIsMobileMenuOpen(false);
  const subscribed = Boolean(user) && hasActiveSubscription();

  const handleSignOut = async () => {
    await signOut();
    setShowUserMenu(false);
    router.push('/');
  };

  const userMenu = (
    <>
      <div className="border-b border-ink/10 px-4 py-3">
        <p className="text-sm font-medium text-ink">{user?.displayName || 'Account'}</p>
        <p className="truncate text-xs text-ink/50">{user?.email}</p>
        {subscribed && (
          <span className="mt-1.5 inline-block rounded-full bg-signal px-2 py-0.5 text-xs font-medium text-ink">Pro</span>
        )}
      </div>
      <Link
        href="/account"
        onClick={() => setShowUserMenu(false)}
        className="flex items-center px-4 py-2 text-sm text-ink/75 hover:bg-ink/5 hover:text-ink"
      >
        <Settings className="mr-2 h-4 w-4" />
        Account
      </Link>
      <a
        href={siteConfig.manageBillingUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => setShowUserMenu(false)}
        className="flex items-center px-4 py-2 text-sm text-ink/75 hover:bg-ink/5 hover:text-ink"
      >
        <CreditCard className="mr-2 h-4 w-4" />
        Manage subscription
      </a>
      <button
        onClick={handleSignOut}
        className="flex w-full items-center px-4 py-2 text-sm text-loss hover:bg-loss/5"
      >
        <LogOut className="mr-2 h-4 w-4" />
        Sign out
      </button>
    </>
  );

  const renderNavItem = (item) => {
    const active = isActiveRoute(item.href);
    return (
      <Link
        key={item.href}
        href={hrefFor(item.href)}
        aria-current={active ? 'page' : undefined}
        onClick={() => track('nav_click', { href: item.href })}
        className={`whitespace-nowrap text-sm font-medium transition-colors ${active ? 'text-ink' : 'text-ink/55 hover:text-ink'}`}
      >
        {item.label}
      </Link>
    );
  };

  const renderAuth = () => {
    if (loading) {
      return <div className="h-8 w-8 animate-pulse rounded-full bg-ink/10" />;
    }

    if (user) {
      return (
        <div className="relative">
          <button
            onClick={() => setShowUserMenu(!showUserMenu)}
            aria-expanded={showUserMenu}
            className="flex items-center gap-2 text-sm font-medium text-ink/70 transition-colors hover:text-ink"
          >
            <Avatar user={user} />
            <span className="hidden lg:inline">{user.displayName || user.email?.split('@')[0]}</span>
            <ChevronDown className="h-4 w-4" />
          </button>
          <AnimatePresence>
            {showUserMenu && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-ink/10 bg-paper py-1 shadow-lg"
              >
                {userMenu}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-5">
        <Link href="/login" className="text-sm font-medium text-ink/55 transition-colors hover:text-ink">
          Sign in
        </Link>
        <Link
          href={ctaHref}
          onClick={() => track('header_cta_clicked', { source: 'desktop', product: isHome ? 'kaia' : 'kahf' })}
          className="whitespace-nowrap rounded-full bg-ink px-4 py-2 text-sm font-semibold text-signal transition-colors hover:bg-ink/85"
        >
          {ctaLabel}
        </Link>
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-50 border-b border-ink/10 bg-paper/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-ink" aria-label="Kaia home">
          <BrandMark className="h-7 w-7" />
          <span className="text-[17px] font-semibold tracking-tight">Kaia</span>
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          <nav className="flex items-center gap-7">{navigationItems.map(renderNavItem)}</nav>
          {renderAuth()}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          {!loading && user ? (
            <button onClick={() => setShowUserMenu(!showUserMenu)} className="p-1" aria-label="Account menu">
              <Avatar user={user} />
            </button>
          ) : !loading ? (
            <Link
              href={ctaHref}
              onClick={() => track('header_cta_clicked', { source: 'mobile', product: isHome ? 'kaia' : 'kahf' })}
              className="inline-flex items-center whitespace-nowrap rounded-full bg-ink px-3.5 py-1.5 text-xs font-semibold text-signal"
            >
              {ctaLabel}
            </Link>
          ) : null}
          <button
            className="touch-manipulation p-2 text-ink"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle menu"
            aria-expanded={isMobileMenuOpen}
          >
            {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {showUserMenu && user && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="absolute right-4 top-14 z-50 w-56 rounded-xl border border-ink/10 bg-paper py-1 shadow-lg md:hidden"
          >
            {userMenu}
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
            className="overflow-hidden border-t border-ink/10 md:hidden"
          >
            <nav className="flex flex-col bg-paper px-4 py-3">
              {navigationItems.map((item) => (
                <Link
                  key={item.href}
                  href={hrefFor(item.href)}
                  onClick={closeMenu}
                  className={`py-3 text-base font-medium transition-colors ${isActiveRoute(item.href) ? 'text-ink' : 'text-ink/60 hover:text-ink'}`}
                >
                  {item.label}
                </Link>
              ))}
              {!user && !loading && (
                <>
                  <Link href="/login" onClick={closeMenu} className="py-3 text-base font-medium text-ink/60 hover:text-ink">
                    Sign in
                  </Link>
                  <Link href={ctaHref} onClick={closeMenu} className="my-2 rounded-full bg-ink py-3 text-center font-semibold text-signal">
                    {ctaLabel}
                  </Link>
                </>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

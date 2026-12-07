import React from 'react';
import Link from 'next/link';
import { Instagram, Mail, Twitter, MessageCircle } from 'lucide-react';
import { siteConfig } from '../../lib/site-config';
import BrandMark from '../components/BrandMark';

function TikTokIcon({ className = 'h-5 w-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
}

const LINKS = [
  { href: '/wins', label: 'Track record' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' },
  { href: '/account', label: 'Account' },
  { href: `mailto:${siteConfig.supportEmail}`, label: 'Contact' }
];

const SOCIAL = [
  siteConfig.social.twitter && { href: siteConfig.social.twitter, label: 'Twitter / X', Icon: Twitter },
  siteConfig.social.instagram && { href: siteConfig.social.instagram, label: 'Instagram', Icon: Instagram },
  siteConfig.social.tiktok && { href: siteConfig.social.tiktok, label: 'TikTok', Icon: TikTokIcon },
  siteConfig.social.discord && { href: siteConfig.social.discord, label: 'Discord', Icon: MessageCircle },
  { href: `mailto:${siteConfig.supportEmail}`, label: 'Email', Icon: Mail }
].filter(Boolean);

export default function Footer() {
  return (
    <footer className="border-t border-ink/10 bg-paper text-ink">
      <div className="mx-auto max-w-6xl px-4 py-14">
        <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">
          <div className="max-w-xs">
            <Link href="/" className="inline-flex items-center gap-2 text-ink">
              <BrandMark className="h-6 w-6" />
              <span className="font-semibold tracking-tight">Kaia</span>
            </Link>
            <p className="mt-3 text-sm leading-relaxed text-ink/55">
              An AI trading agent from KAHF Capital. She texts you when a read clears. The record stays public.
            </p>
            <div className="mt-5 flex items-center gap-4">
              {SOCIAL.map(({ href, label, Icon }) => (
                <a
                  key={label}
                  href={href}
                  aria-label={label}
                  {...(href.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                  className="text-ink/40 transition-colors hover:text-ink"
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 gap-y-3 text-sm sm:grid-cols-3">
            {LINKS.map((it) =>
              it.href.startsWith('mailto:') ? (
                <a key={it.href} href={it.href} className="text-ink/60 transition-colors hover:text-ink">{it.label}</a>
              ) : (
                <Link key={it.href} href={it.href} className="text-ink/60 transition-colors hover:text-ink">{it.label}</Link>
              )
            )}
          </nav>
        </div>

        <div className="mt-12 space-y-2 border-t border-ink/10 pt-6 text-xs leading-relaxed text-ink/45">
          <p>
            <span className="font-medium text-ink/70">Risk.</span> Trading options and volatility strategies involves substantial risk of loss. You can lose more than your initial investment.
          </p>
          <p>
            <span className="font-medium text-ink/70">Educational only.</span> Nothing on this site is financial advice or an investment recommendation. {siteConfig.legal.company} is not a registered investment adviser.{' '}
            <Link href="/about" className="text-ink/70 underline decoration-ink/20 underline-offset-2 hover:text-ink">Full disclosures</Link>
          </p>
          <p>
            <span className="font-medium text-ink/70">Past performance.</span> Historical and backtested data has limitations. Past performance is not indicative of future results.
          </p>
        </div>

        <div className="mt-6 flex flex-col items-start justify-between gap-3 text-xs text-ink/45 sm:flex-row sm:items-center">
          <span>© {siteConfig.legal.year} {siteConfig.legal.company}. All rights reserved.</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/about#terms" className="hover:text-ink">Terms</Link>
            <Link href="/about#privacy" className="hover:text-ink">Privacy</Link>
            <Link href="/about#sms" className="hover:text-ink">Text messages</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}

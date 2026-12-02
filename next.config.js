/** @type {import('next').NextConfig} */

// Pages that were removed. Old links and bookmarks land somewhere useful
// instead of a 404.
const RETIRED_PAGES = {
  '/kahf-ai': '/kaia',
  '/sonnet': '/kaia',
  '/scanner': '/',
  '/calculator': '/',
  '/straddle-calculator': '/',
  '/news-scanner': '/',
  '/admin/wins': '/admin/kaia'
};

// Kaia's routes used to live under /kimi. Texts that were already sent, the
// Stripe return link, the messaging provider's webhook and the scheduler may
// still point there. Delete these entries once nothing calls the old paths.
const LEGACY_PREFIX = '/kimi';

const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  poweredByHeader: false,

  async redirects() {
    return [
      ...Object.entries(RETIRED_PAGES).map(([source, destination]) => ({ source, destination, permanent: false })),
      { source: LEGACY_PREFIX, destination: '/kaia', permanent: true },
      { source: `${LEGACY_PREFIX}/:path*`, destination: '/kaia/:path*', permanent: true },
      { source: `/admin${LEGACY_PREFIX}`, destination: '/admin/kaia', permanent: true },
      { source: `/admin${LEGACY_PREFIX}/:path*`, destination: '/admin/kaia/:path*', permanent: true }
    ];
  },

  // Webhooks and cron calls are POSTs from other services, which do not
  // follow redirects, so the old API paths are served in place.
  async rewrites() {
    return [{ source: `/api${LEGACY_PREFIX}/:path*`, destination: '/api/kaia/:path*' }];
  }
};

module.exports = nextConfig;

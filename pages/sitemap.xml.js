// Dynamic sitemap. Includes static pages + a programmatic page per ticker
// that has appeared in our recent dark pool data.
import { getScannerSnapshot } from '../lib/scanner-snapshot';

const STATIC_PAGES = [
  { loc: '', priority: '1.0', changefreq: 'daily' },
  { loc: 'wins', priority: '0.9', changefreq: 'daily' },
  { loc: 'pricing', priority: '0.9', changefreq: 'weekly' },
  { loc: 'about', priority: '0.6', changefreq: 'monthly' },
  { loc: 'terms', priority: '0.4', changefreq: 'monthly' },
  { loc: 'privacy', priority: '0.4', changefreq: 'monthly' }
];

const TICKER_RE = /^[A-Z]{1,6}$/;

// The names with the most dark pool notional on the latest session. Reads the
// shared scanner snapshot (already cached for the ticker pages) instead of
// downloading ten daily files on every sitemap build.
async function getRecentTickers(limit = 1000) {
  try {
    const snapshot = await getScannerSnapshot();
    return (snapshot?.tickers || [])
      .filter((t) => t.ticker && TICKER_RE.test(t.ticker))
      .sort((a, b) => (Number(b.total_value) || 0) - (Number(a.total_value) || 0))
      .slice(0, limit)
      .map((t) => t.ticker);
  } catch {
    return [];
  }
}

export async function getServerSideProps({ res }) {
  const base = process.env.NEXT_PUBLIC_BASE_URL || 'https://www.kahfcapital.com';
  const today = new Date().toISOString().split('T')[0];

  const tickers = await getRecentTickers(800);

  const urls = [
    ...STATIC_PAGES.map((p) => ({
      loc: `${base}/${p.loc}`,
      lastmod: today,
      changefreq: p.changefreq,
      priority: p.priority
    })),
    ...tickers.map((t) => ({
      loc: `${base}/ticker/${t}`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.6'
    }))
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(xml);
  res.end();

  return { props: {} };
}

export default function Sitemap() {
  return null;
}

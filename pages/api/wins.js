// Public track record. Auto-generated from Kaia's scored dark pool reads
// (scripts/build-top-reads.js --out track-record-reads) and marked to the LIVE
// options market via the shared engine in lib/reads-live.js — the same engine
// that powers the homepage scoreboard, so the two never disagree.
import { getPublicTrackRecord, publicWinsPayload } from '../../lib/track-record-public.js';

// Short in-memory TTL so new reads appear quickly; the CDN header below
// absorbs traffic so Polygon isn't hammered on cache misses.
const CACHE = { data: null, ts: 0 };
const TTL = 15 * 60 * 1000; // 15 min

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');

  if (CACHE.data && Date.now() - CACHE.ts < TTL) {
    return res.status(200).json(CACHE.data);
  }

  try {
    const payload = publicWinsPayload(await getPublicTrackRecord());

    CACHE.data = payload;
    CACHE.ts = Date.now();
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[api/wins] error:', err);
    return res.status(500).json({ error: 'Failed to load track record' });
  }
}

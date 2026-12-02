// Single source of truth for the "latest scanner day" snapshot.
//
// Everything that shows today's per-ticker volume ratio (Kaia, the ticker
// pages, the history index) MUST read it from this function. Recomputing it
// elsewhere can disagree, typically over weekends when one path picks
// 7 sessions and the other picks 7 calendar days.

const { listDataFiles, getDataFile } = require('./blob-data');
const { AVERAGE_DAYS, windowStart, volumeRatioFromSamples } = require('./scanner-math');

const DEFAULT_AVERAGE_DAYS = AVERAGE_DAYS;
// Building a snapshot downloads up to a week of large daily files. The key
// includes the latest file's upload time, so a re-upload of today's file is
// picked up as soon as the (60s) file listing refreshes; the TTL only bounds
// how long a re-upload of an older day in the window can go unnoticed.
const CACHE_MS = 5 * 60 * 1000;
let snapshotCache = { key: '', at: 0, value: null };
const inFlight = new Map();

// Build the latest-day snapshot:
//   - latest day's tickers from blob storage
//   - per-ticker 7-day average dark pool volume, computed over the
//     trailing calendar window [latestDate - (averageDays-1), latestDate]
//   - per-ticker volume ratio (today / avg7DayVolume)
//
// Returns null if no data files exist.
async function getScannerSnapshot({ averageDays = DEFAULT_AVERAGE_DAYS } = {}) {
  const files = await listDataFiles();
  if (files.length === 0) return null;

  const latestFile = files[0];
  const cacheKey = `${latestFile.filename}:${latestFile.uploadedAt || 0}:${averageDays}`;
  if (snapshotCache.value && snapshotCache.key === cacheKey && Date.now() - snapshotCache.at < CACHE_MS) {
    return snapshotCache.value;
  }
  // Concurrent requests on a cold instance share one build.
  if (inFlight.has(cacheKey)) return inFlight.get(cacheKey);
  const build = buildSnapshot(files, latestFile, averageDays, cacheKey).finally(() => inFlight.delete(cacheKey));
  inFlight.set(cacheKey, build);
  return build;
}

async function buildSnapshot(files, latestFile, averageDays, cacheKey) {
  const latestData = await getDataFile(latestFile.url);
  if (!latestData) return null;

  const filenameDate = latestFile.filename.replace('.json', '');
  const earliestStamp = windowStart(filenameDate, averageDays);

  const averageWindow = files
    .filter((file) => {
      const stamp = file.filename.replace('.json', '');
      return stamp >= earliestStamp && stamp <= filenameDate;
    })
    .slice(0, averageDays);

  const sums = {};
  const counts = {};
  // The window files are independent downloads; fetch them together.
  const windowData = await Promise.all(
    averageWindow.map((file) =>
      file.url === latestFile.url
        ? latestData
        : getDataFile(file.url).catch((e) => {
            console.warn(`[scanner-snapshot] skipping ${file.filename}: ${e.message}`);
            return null;
          })
    )
  );
  for (let i = 0; i < averageWindow.length; i += 1) {
    const file = averageWindow[i];
    try {
      const data = windowData[i];
      if (!data?.tickers) continue;
      for (const t of data.tickers) {
        sums[t.ticker] = (sums[t.ticker] || 0) + (Number(t.total_volume) || 0);
        counts[t.ticker] = (counts[t.ticker] || 0) + 1;
      }
    } catch (e) {
      console.warn(`[scanner-snapshot] skipping ${file.filename}: ${e.message}`);
    }
  }

  const tickers = latestData.tickers.map((t) => {
    const { avg7DayVolume, volumeRatio } = volumeRatioFromSamples(
      sums[t.ticker] || 0,
      counts[t.ticker] || 0,
      Number(t.total_volume) || 0
    );
    return {
      ...t,
      avg_7day_volume: avg7DayVolume,
      volume_ratio: volumeRatio
    };
  });

  const snapshot = {
    date: filenameDate,
    filename: latestFile.filename,
    total_tickers: latestData.total_tickers ?? latestData.tickers.length,
    total_volume: latestData.total_volume,
    last_updated: latestData.processed_at || new Date().toISOString(),
    averageDays,
    averageWindow: averageWindow.map((f) => f.filename),
    tickers,
    files,
    latestFile
  };
  snapshotCache = { key: cacheKey, at: Date.now(), value: snapshot };
  return snapshot;
}

module.exports = { getScannerSnapshot, DEFAULT_AVERAGE_DAYS };

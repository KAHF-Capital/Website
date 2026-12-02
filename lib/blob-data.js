const { put, list, del, get } = require('@vercel/blob');

const BLOB_PREFIX = 'darkpool-data/';
// Auto-generated track-record / homepage reads live here. Kept separate from the
// raw dark-pool data so the daily process-csv run can refresh them independently.
const READS_PREFIX = 'reads/';

// The listing only changes when the daily upload runs, so a warm server
// instance reuses it briefly instead of paying for a list call on every request.
const LIST_CACHE_MS = 60 * 1000;
let listCache = { at: 0, files: null, pending: null };

function clearListCache() {
  listCache = { at: 0, files: null, pending: null };
}

async function fetchDataFileList() {
  const blobs = [];
  let cursor;
  // The store returns at most 1,000 blobs per call; follow the cursor so days
  // are not silently dropped once the archive grows past that.
  do {
    const page = await list({ prefix: BLOB_PREFIX, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  return blobs
    .map(blob => {
      const filename = blob.pathname.replace(BLOB_PREFIX, '');
      if (!filename.endsWith('.json') || !/^\d{4}-\d{2}-\d{2}\.json$/.test(filename)) {
        return null;
      }
      return { filename, url: blob.url, pathname: blob.pathname, uploadedAt: blob.uploadedAt ? new Date(blob.uploadedAt).getTime() : 0 };
    })
    .filter(Boolean)
    .sort((a, b) => b.filename.localeCompare(a.filename));
}

/** Daily dark-pool files, newest first. Pass { fresh: true } to skip the cache. */
async function listDataFiles({ fresh = false } = {}) {
  if (!fresh && listCache.files && Date.now() - listCache.at < LIST_CACHE_MS) return listCache.files;
  if (!fresh && listCache.pending) return listCache.pending;
  const pending = fetchDataFileList()
    .then((files) => {
      listCache = { at: Date.now(), files, pending: null };
      return files;
    })
    .catch((err) => {
      if (listCache.pending === pending) listCache.pending = null;
      throw err;
    });
  listCache.pending = pending;
  return pending;
}

async function readJsonBlob(urlOrPathname) {
  const result = await get(urlOrPathname, { access: 'private' });
  if (!result || result.statusCode !== 200) return null;
  const text = await new Response(result.stream).text();
  return JSON.parse(text);
}

async function getDataFile(filenameOrUrl) {
  // A bare filename is addressed by its pathname; no listing needed.
  const target = filenameOrUrl.startsWith('http') ? filenameOrUrl : BLOB_PREFIX + filenameOrUrl;
  try {
    return await readJsonBlob(target);
  } catch (error) {
    if (error?.name === 'BlobNotFoundError' || error?.statusCode === 404) return null;
    throw error;
  }
}

async function uploadDataFile(filename, data) {
  const key = BLOB_PREFIX + filename;
  const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

  const blob = await put(key, body, {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
  });

  clearListCache();
  return blob;
}

async function deleteDataFile(filename) {
  const files = await listDataFiles({ fresh: true });
  const match = files.find(f => f.filename === filename);
  if (match) {
    await del(match.url);
  }
  clearListCache();
}

// --- Reads (track record + homepage) --------------------------------------
// Stored under reads/ so the daily refresh can overwrite them without a redeploy.
// The site reads these at runtime (falling back to the bundled JSON if absent).
async function uploadReadsJson(filename, data) {
  const key = READS_PREFIX + filename;
  const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  // Fixed filenames that get refreshed daily — overwrite in place.
  return put(key, body, {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

async function getReadsJson(filename) {
  try {
    // Fixed pathname, so read it directly instead of listing the folder first.
    return await readJsonBlob(READS_PREFIX + filename);
  } catch {
    return null;
  }
}

module.exports = { listDataFiles, getDataFile, uploadDataFile, deleteDataFile, uploadReadsJson, getReadsJson, clearListCache, BLOB_PREFIX, READS_PREFIX };

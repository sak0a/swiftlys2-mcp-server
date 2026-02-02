import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const CACHE_PATH = process.env.SWIFTLYS2_CACHE_PATH || '.cache/docs-cache.json';
const CACHE_VERSION = 1;

/**
 * Compute SHA-256 hash of content.
 */
export function computeHash(content) {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Load disk cache into the in-memory cache.
 * Returns metadata about what was loaded, or null if no cache exists.
 */
export async function loadFromDisk(cache, log = console.error) {
  try {
    const raw = await readFile(CACHE_PATH, 'utf-8');
    const data = JSON.parse(raw);

    if (data.version !== CACHE_VERSION) {
      log('[disk-cache] Cache version mismatch, ignoring disk cache');
      return null;
    }

    let pagesLoaded = 0;
    for (const [path, page] of Object.entries(data.pages || {})) {
      cache.set(path, {
        title: page.title,
        path: page.path,
        url: page.url,
        category: page.category,
        markdown: page.markdown,
      }, Infinity);
      pagesLoaded++;
    }

    log(`[disk-cache] Loaded ${pagesLoaded} pages from disk cache`);

    return {
      pagesLoaded,
      discoveredPaths: data.discoveredPaths || [],
      lastFullFetch: data.lastFullFetch || null,
      lastUpdateCheck: data.lastUpdateCheck || null,
      pages: Object.fromEntries(
        Object.entries(data.pages || {}).map(([path, page]) => [
          path,
          {
            contentHash: page.contentHash,
            fetchedAt: page.fetchedAt,
            etag: page.etag || null,
            lastModified: page.lastModified || null,
          },
        ])
      ),
    };
  } catch (err) {
    if (err.code === 'ENOENT') {
      log('[disk-cache] No disk cache found, will do full fetch');
    } else {
      log(`[disk-cache] Failed to load disk cache: ${err.message}`);
    }
    return null;
  }
}

/**
 * Save the current in-memory cache to disk atomically.
 * metadata: { discoveredPaths, lastFullFetch, lastUpdateCheck, pages (with etag/lastModified) }
 */
export async function saveToDisk(cache, metadata = {}, log = console.error) {
  try {
    await mkdir(dirname(CACHE_PATH), { recursive: true });

    const pages = {};
    for (const key of cache.keys()) {
      const doc = cache.get(key);
      if (!doc) continue;

      const existingMeta = metadata.pages?.[key] || {};
      pages[key] = {
        title: doc.title,
        path: doc.path,
        url: doc.url,
        category: doc.category,
        markdown: doc.markdown,
        contentHash: computeHash(doc.markdown),
        fetchedAt: existingMeta.fetchedAt || new Date().toISOString(),
        etag: existingMeta.etag || null,
        lastModified: existingMeta.lastModified || null,
      };
    }

    const data = {
      version: CACHE_VERSION,
      lastFullFetch: metadata.lastFullFetch || new Date().toISOString(),
      lastUpdateCheck: metadata.lastUpdateCheck || new Date().toISOString(),
      discoveredPaths: metadata.discoveredPaths || cache.keys().sort(),
      pages,
    };

    const tmpPath = CACHE_PATH + '.tmp';
    await writeFile(tmpPath, JSON.stringify(data), 'utf-8');
    await rename(tmpPath, CACHE_PATH);

    log(`[disk-cache] Saved ${Object.keys(pages).length} pages to disk`);
  } catch (err) {
    log(`[disk-cache] Failed to save disk cache: ${err.message}`);
  }
}

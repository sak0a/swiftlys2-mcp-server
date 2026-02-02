import { htmlToMarkdown } from './converter.js';

const BASE_URL = 'https://swiftlys2.net';
const CONCURRENCY = 20;
const RETRY_LIMIT = 2;
const RETRY_DELAY_MS = 500;
const SPOT_CHECK_COUNT = 50;

/**
 * Fetch all documentation pages from swiftlys2.net/docs/ and populate the cache.
 * Returns the number of pages cached.
 */
export async function fetchAllDocs(cache, log = console.error) {
  log('[fetcher] Starting documentation fetch...');

  // Step 1: Discover all doc paths from the JS bundles in the page source
  const links = await discoverLinks(log);
  log(`[fetcher] Discovered ${links.length} documentation pages`);

  // Step 2: Prioritize - core docs first, then auto-generated references
  const priority = links.filter(
    (l) =>
      l.category.startsWith('development') ||
      l.category.startsWith('guides') ||
      l.category.startsWith('installation') ||
      // Core API categories (not the massive auto-generated ones)
      ![
        'api/schemadefinitions',
        'api/datamaps',
        'api/protobufdefinitions',
        'api/gameeventdefinitions',
        'api/steamapi',
      ].includes(l.category)
  );
  const bulk = links.filter((l) => !priority.includes(l));
  const ordered = [...priority, ...bulk];

  log(`[fetcher] Fetching ${priority.length} core pages first, then ${bulk.length} reference pages`);

  // Step 3: Fetch with concurrency limit
  let fetched = 0;
  let errors = 0;
  const queue = [...ordered];

  const worker = async () => {
    while (queue.length > 0) {
      const link = queue.shift();
      if (!link) break;
      try {
        const md = await fetchPage(link.url);
        if (md && md.trim().length > 10) {
          cache.set(link.path, {
            title: link.title,
            path: link.path,
            url: link.url,
            category: link.category,
            markdown: md,
          });
          fetched++;
          if (fetched % 200 === 0) {
            log(`[fetcher] Progress: ${fetched}/${ordered.length} pages cached...`);
          }
        }
      } catch {
        errors++;
      }
    }
  };

  const workers = Array.from({ length: CONCURRENCY }, () => worker());
  await Promise.all(workers);

  log(`[fetcher] Cached ${fetched} documentation pages (${errors} errors)`);
  return fetched;
}

/**
 * Discover all documentation page paths by parsing the inline JS bundles.
 * The site is built with Next.js/Fumadocs, so the sidebar data is embedded
 * in script tags rather than rendered as HTML anchor elements.
 */
export async function discoverLinks(log = console.error) {
  // Fetch the API docs page and main docs page to extract all paths
  const [apiHtml, mainHtml] = await Promise.all([
    fetchWithRetry(`${BASE_URL}/docs/api/`),
    fetchWithRetry(`${BASE_URL}/docs/`).catch(() => ''),
  ]);

  const allHtml = apiHtml + mainHtml;

  // Extract all /docs/ paths from inline JavaScript
  const linkMatches = [...allHtml.matchAll(/"(\/docs\/[^"]+)"/g)];
  const paths = linkMatches
    .map((m) => m[1].replace(/\\/g, '').replace(/\/$/, ''))
    .filter((p) => !p.includes('.mdx') && p.length > 5);
  const uniquePaths = [...new Set(paths)].sort();

  const links = [];
  for (const path of uniquePaths) {
    const parts = path.replace('/docs/', '').split('/');
    const category = parts.length > 1 ? parts.slice(0, 2).join('/') : parts[0] || 'general';

    const lastSegment = parts[parts.length - 1] || parts[parts.length - 2] || 'unknown';
    const title = lastSegment
      .replace(/[-_]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    links.push({
      path,
      url: `${BASE_URL}${path}`,
      title,
      category,
    });
  }

  return links;
}

/**
 * Incremental update: discover changes, fetch new pages, spot-check existing ones.
 * diskMeta: { discoveredPaths, pages: { [path]: { etag, lastModified, fetchedAt, contentHash } } }
 * Returns { newPages, updatedPages, removedPages }.
 */
export async function fetchChangedDocs(cache, diskMeta, log = console.error) {
  log('[fetcher] Starting incremental update...');

  const result = { newPages: 0, updatedPages: 0, removedPages: 0 };

  // Step 1: Re-discover current paths
  const currentLinks = await discoverLinks(log);
  const currentPaths = new Set(currentLinks.map((l) => l.path));
  const oldPaths = new Set(diskMeta.discoveredPaths || []);

  // Step 2: Find new and removed pages
  const newLinks = currentLinks.filter((l) => !oldPaths.has(l.path));
  const removedPaths = [...oldPaths].filter((p) => !currentPaths.has(p));

  // Remove deleted pages from cache
  for (const path of removedPaths) {
    cache.delete(path);
    result.removedPages++;
  }
  if (removedPaths.length > 0) {
    log(`[fetcher] Removed ${removedPaths.length} deleted pages`);
  }

  // Fetch new pages
  if (newLinks.length > 0) {
    log(`[fetcher] Fetching ${newLinks.length} new pages...`);
    const queue = [...newLinks];
    const worker = async () => {
      while (queue.length > 0) {
        const link = queue.shift();
        if (!link) break;
        try {
          const md = await fetchPage(link.url);
          if (md && md.trim().length > 10) {
            cache.set(link.path, {
              title: link.title,
              path: link.path,
              url: link.url,
              category: link.category,
              markdown: md,
            });
            result.newPages++;
          }
        } catch {
          // skip failed pages
        }
      }
    };
    const workers = Array.from({ length: Math.min(CONCURRENCY, newLinks.length) }, () => worker());
    await Promise.all(workers);
  }

  // Step 3: Spot-check existing pages for changes
  const existingLinks = currentLinks.filter((l) => oldPaths.has(l.path));

  // Prioritize high-priority categories and oldest-fetched pages
  const highPriority = ['development', 'guides', 'installation'];
  existingLinks.sort((a, b) => {
    const aHigh = highPriority.some((p) => a.category.startsWith(p));
    const bHigh = highPriority.some((p) => b.category.startsWith(p));
    if (aHigh !== bHigh) return aHigh ? -1 : 1;

    const aFetched = diskMeta.pages?.[a.path]?.fetchedAt || '';
    const bFetched = diskMeta.pages?.[b.path]?.fetchedAt || '';
    return aFetched.localeCompare(bFetched); // oldest first
  });

  const toCheck = existingLinks.slice(0, SPOT_CHECK_COUNT);
  if (toCheck.length > 0) {
    log(`[fetcher] Spot-checking ${toCheck.length} existing pages...`);
    const checkQueue = [...toCheck];
    const checkWorker = async () => {
      while (checkQueue.length > 0) {
        const link = checkQueue.shift();
        if (!link) break;
        try {
          const meta = diskMeta.pages?.[link.path] || {};
          const extraHeaders = {};
          if (meta.etag) extraHeaders['If-None-Match'] = meta.etag;
          if (meta.lastModified) extraHeaders['If-Modified-Since'] = meta.lastModified;

          const fetchResult = await fetchWithRetry(link.url, 0, extraHeaders);
          if (fetchResult === null) continue; // 304 Not Modified

          const md = htmlToMarkdown(fetchResult, link.url);
          if (md && md.trim().length > 10) {
            cache.set(link.path, {
              title: link.title,
              path: link.path,
              url: link.url,
              category: link.category,
              markdown: md,
            });
            result.updatedPages++;
          }
        } catch {
          // skip failed checks
        }
      }
    };
    const workers = Array.from({ length: Math.min(CONCURRENCY, toCheck.length) }, () => checkWorker());
    await Promise.all(workers);
  }

  log(`[fetcher] Incremental update done: ${result.newPages} new, ${result.updatedPages} updated, ${result.removedPages} removed`);
  return result;
}

/**
 * Fetch a single page and convert to Markdown.
 */
async function fetchPage(url) {
  const html = await fetchWithRetry(url);
  return htmlToMarkdown(html, url);
}

/**
 * Fetch a URL with retries and exponential backoff.
 * extraHeaders: optional additional headers (e.g. If-None-Match, If-Modified-Since).
 * Returns null on 304 Not Modified.
 */
async function fetchWithRetry(url, attempt = 0, extraHeaders = {}) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'SwiftlyS2-MCP-Server/1.0',
        Accept: 'text/html',
        ...extraHeaders,
      },
    });
    if (res.status === 304) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.text();
  } catch (err) {
    if (attempt < RETRY_LIMIT) {
      const delay = RETRY_DELAY_MS * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delay));
      return fetchWithRetry(url, attempt + 1, extraHeaders);
    }
    throw err;
  }
}

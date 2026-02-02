import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Cache } from './lib/cache.js';
import { fetchAllDocs, fetchChangedDocs } from './lib/fetcher.js';
import { loadFromDisk, saveToDisk } from './lib/disk-cache.js';
import { startUpdateScheduler } from './lib/update-scheduler.js';
import { createServer } from './mcp/server-factory.js';

const FRESH_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour
const log = (...args) => console.error(...args);

async function main() {
  log('[stdio] SwiftlyS2 MCP Server starting...');

  // Step 1: Initialize cache
  const cache = new Cache();

  // Step 2: Load from disk cache (instant start if available)
  const diskMeta = await loadFromDisk(cache, log);
  if (diskMeta && diskMeta.pagesLoaded > 0) {
    log(`[stdio] Instant start: ${diskMeta.pagesLoaded} pages loaded from disk cache`);
  }

  // Step 3: Create MCP server and connect via stdio immediately
  const server = createServer(cache);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log('[stdio] MCP server connected via stdio');

  // Step 4: Background update
  const isFresh = diskMeta?.lastFullFetch &&
    (Date.now() - new Date(diskMeta.lastFullFetch).getTime()) < FRESH_THRESHOLD_MS;

  if (diskMeta && isFresh) {
    fetchChangedDocs(cache, diskMeta, log).then(async (result) => {
      log(`[stdio] Incremental update done: ${result.newPages} new, ${result.updatedPages} updated, ${result.removedPages} removed`);
      await saveToDisk(cache, {
        discoveredPaths: cache.keys().sort(),
        lastFullFetch: diskMeta.lastFullFetch,
        lastUpdateCheck: new Date().toISOString(),
        pages: diskMeta.pages,
      }, log);
    }).catch((err) => {
      log(`[stdio] Warning: incremental update failed: ${err.message}`);
    });
  } else {
    fetchAllDocs(cache, log).then(async (count) => {
      log(`[stdio] Documentation ready: ${count} pages cached`);
      await saveToDisk(cache, {
        discoveredPaths: cache.keys().sort(),
        lastFullFetch: new Date().toISOString(),
        lastUpdateCheck: new Date().toISOString(),
        pages: {},
      }, log);
    }).catch((err) => {
      log(`[stdio] Warning: doc fetch failed: ${err.message}`);
    });
  }

  // Step 5: Start periodic update scheduler
  const stopScheduler = startUpdateScheduler(cache, log);

  // Step 6: Graceful shutdown
  process.on('SIGINT', async () => {
    log('[stdio] Shutting down...');
    stopScheduler();
    await saveToDisk(cache, {
      discoveredPaths: cache.keys().sort(),
      lastFullFetch: diskMeta?.lastFullFetch || new Date().toISOString(),
      lastUpdateCheck: new Date().toISOString(),
      pages: diskMeta?.pages || {},
    }, log);
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[stdio] Fatal error:', err);
  process.exit(1);
});

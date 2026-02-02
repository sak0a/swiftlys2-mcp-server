import { loadFromDisk, saveToDisk } from './disk-cache.js';
import { fetchChangedDocs } from './fetcher.js';

const UPDATE_INTERVAL_MS = process.env.SWIFTLYS2_UPDATE_INTERVAL
  ? parseInt(process.env.SWIFTLYS2_UPDATE_INTERVAL) * 1000
  : 10 * 60 * 1000; // default 10 minutes

/**
 * Start a periodic update scheduler that runs incremental updates.
 * Returns a cleanup function to stop the scheduler.
 */
export function startUpdateScheduler(cache, log = console.error) {
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;

    try {
      log('[scheduler] Starting update cycle...');

      // Load disk metadata for etags, hashes, discoveredPaths
      const diskMeta = await loadFromDisk(cache, () => {});
      const meta = diskMeta || { discoveredPaths: cache.keys().sort(), pages: {} };

      // Run incremental update
      const result = await fetchChangedDocs(cache, meta, log);

      // Save updated cache to disk
      await saveToDisk(cache, {
        discoveredPaths: cache.keys().sort(),
        lastFullFetch: meta.lastFullFetch || new Date().toISOString(),
        lastUpdateCheck: new Date().toISOString(),
        pages: meta.pages || {},
      }, log);

      log(`[scheduler] Update cycle complete: ${result.newPages} new, ${result.updatedPages} updated, ${result.removedPages} removed`);
    } catch (err) {
      log(`[scheduler] Update cycle failed: ${err.message}`);
    } finally {
      running = false;
    }
  };

  const intervalId = setInterval(tick, UPDATE_INTERVAL_MS);
  log(`[scheduler] Update scheduler started (interval: ${UPDATE_INTERVAL_MS / 1000}s)`);

  return () => {
    stopped = true;
    clearInterval(intervalId);
    log('[scheduler] Update scheduler stopped');
  };
}

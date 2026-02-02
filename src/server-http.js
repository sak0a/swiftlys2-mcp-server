import { randomUUID } from 'node:crypto';
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { Cache } from './lib/cache.js';
import { fetchAllDocs, fetchChangedDocs } from './lib/fetcher.js';
import { loadFromDisk, saveToDisk } from './lib/disk-cache.js';
import { startUpdateScheduler } from './lib/update-scheduler.js';
import { createServer } from './mcp/server-factory.js';

const PORT = process.env.PORT || 3000;
const FRESH_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour
const log = (...args) => console.error(...args);

async function main() {
  log('[http] SwiftlyS2 MCP Server starting...');

  // Step 1: Initialize cache
  const cache = new Cache();
  let docsReady = false;

  // Step 2: Load from disk cache (instant start if available)
  const diskMeta = await loadFromDisk(cache, log);
  if (diskMeta && diskMeta.pagesLoaded > 0) {
    docsReady = true;
    log(`[http] Instant start: ${diskMeta.pagesLoaded} pages loaded from disk cache`);
  }

  // Session management
  const transports = new Map();

  const app = express();
  app.use(express.json());

  // CORS
  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
    res.header('Access-Control-Expose-Headers', 'mcp-session-id');
    if (_req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Health check
  app.get('/health', (_req, res) => {
    res.json({
      status: docsReady ? 'healthy' : 'starting',
      service: 'swiftlys2-mcp-server',
      cachedPages: cache.size(),
      docsReady,
    });
  });

  // Server info
  app.get('/', (_req, res) => {
    res.json({
      name: 'swiftlys2-mcp-server',
      version: '1.0.0',
      description: 'MCP server for SwiftlyS2 CS2 plugin framework documentation',
      endpoints: {
        mcp: '/mcp',
        health: '/health',
      },
      cachedPages: cache.size(),
      docsReady,
    });
  });

  // Streamable HTTP: POST /mcp - handle client requests
  app.post('/mcp', async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    let transport;

    if (sessionId && transports.has(sessionId)) {
      transport = transports.get(sessionId);
    } else if (!sessionId && isInitializeRequest(req.body)) {
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
      });

      const server = createServer(cache);
      await server.connect(transport);

      transport.onclose = () => {
        if (transport.sessionId) {
          transports.delete(transport.sessionId);
          log(`[http] Session closed: ${transport.sessionId}`);
        }
      };

      const origSessionId = transport.sessionId;
      if (origSessionId) {
        transports.set(origSessionId, transport);
      }
    } else {
      res.status(400).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Bad request: no valid session or not an initialize request',
        },
        id: null,
      });
      return;
    }

    await transport.handleRequest(req, res, req.body);

    if (transport.sessionId && !transports.has(transport.sessionId)) {
      transports.set(transport.sessionId, transport);
      log(`[http] New session: ${transport.sessionId}`);
    }
  });

  // Streamable HTTP: GET /mcp - SSE stream for server-initiated notifications
  app.get('/mcp', async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    if (!sessionId || !transports.has(sessionId)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Invalid or missing session ID' },
        id: null,
      });
      return;
    }

    const transport = transports.get(sessionId);
    await transport.handleRequest(req, res);
  });

  // Streamable HTTP: DELETE /mcp - session termination
  app.delete('/mcp', async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    if (!sessionId || !transports.has(sessionId)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Invalid or missing session ID' },
        id: null,
      });
      return;
    }

    const transport = transports.get(sessionId);
    await transport.handleRequest(req, res);
    transports.delete(sessionId);
    log(`[http] Session terminated: ${sessionId}`);
  });

  // Step 3: Start HTTP server immediately (cache already populated from disk)
  app.listen(PORT, '0.0.0.0', () => {
    log(`[http] SwiftlyS2 MCP Server listening on http://0.0.0.0:${PORT}`);
    log(`[http] MCP endpoint: http://0.0.0.0:${PORT}/mcp`);
    log(`[http] Health check: http://0.0.0.0:${PORT}/health`);
  });

  // Step 4: Background update — incremental if disk cache was fresh, full if stale/missing
  const isFresh = diskMeta?.lastFullFetch &&
    (Date.now() - new Date(diskMeta.lastFullFetch).getTime()) < FRESH_THRESHOLD_MS;

  if (diskMeta && isFresh) {
    // Disk cache is fresh: run incremental update in background
    fetchChangedDocs(cache, diskMeta, log).then(async (result) => {
      docsReady = true;
      log(`[http] Incremental update done: ${result.newPages} new, ${result.updatedPages} updated, ${result.removedPages} removed`);
      await saveToDisk(cache, {
        discoveredPaths: cache.keys().sort(),
        lastFullFetch: diskMeta.lastFullFetch,
        lastUpdateCheck: new Date().toISOString(),
        pages: diskMeta.pages,
      }, log);
    }).catch((err) => {
      log(`[http] Warning: incremental update failed: ${err.message}`);
      docsReady = true;
    });
  } else {
    // No disk cache or stale: full fetch then save
    fetchAllDocs(cache, log).then(async (count) => {
      docsReady = true;
      log(`[http] Documentation ready: ${count} pages cached`);
      await saveToDisk(cache, {
        discoveredPaths: cache.keys().sort(),
        lastFullFetch: new Date().toISOString(),
        lastUpdateCheck: new Date().toISOString(),
        pages: {},
      }, log);
    }).catch((err) => {
      log(`[http] Warning: doc fetch failed: ${err.message}`);
      docsReady = true;
    });
  }

  // Step 5: Start periodic update scheduler
  const stopScheduler = startUpdateScheduler(cache, log);

  // Step 6: Graceful shutdown
  process.on('SIGINT', async () => {
    log('[http] Shutting down...');
    stopScheduler();
    await saveToDisk(cache, {
      discoveredPaths: cache.keys().sort(),
      lastFullFetch: diskMeta?.lastFullFetch || new Date().toISOString(),
      lastUpdateCheck: new Date().toISOString(),
      pages: diskMeta?.pages || {},
    }, log);
    for (const transport of transports.values()) {
      transport.close?.();
    }
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[http] Fatal error:', err);
  process.exit(1);
});

[![MseeP.ai Security Assessment Badge](https://mseep.net/pr/sak0a-swiftlys2-mcp-server-badge.png)](https://mseep.ai/app/sak0a-swiftlys2-mcp-server)

# SwiftlyS2 MCP Server

MCP server that provides AI agents with access to [SwiftlyS2](https://swiftlys2.net/docs/) documentation — the CS2 (Counter-Strike 2) plugin framework. Enables AI tools like Claude to search, browse, and reference SwiftlyS2 APIs when helping you create plugins.

## Features

- **6 Tools** — `search_docs`, `get_api_reference`, `list_apis`, `get_code_examples`, `get_related_pages`, `get_cache_status`
- **Resources** — Direct URI access to any documentation page (`swiftlys2://docs/*`)
- **3 Prompts** — Guided workflows for creating plugins, debugging, and learning APIs
- **Two transports** — Local stdio for direct use, HTTP (Streamable HTTP) for remote hosting
- **Persistent disk cache** — Loads instantly from saved docs on restart, with smart incremental updates every 10 minutes
- **Auto-crawls** documentation from swiftlys2.net on startup with in-memory caching

## Quick Start (Local)

```bash
git clone https://github.com/yourusername/swiftlys2-mcp-server.git
cd swiftlys2-mcp-server
npm install
node src/server-http.js
```

Verify: `curl http://localhost:3000/health`

## Setup: Coolify Deployment

1. Push this repo to GitHub/GitLab
2. In Coolify Dashboard, click **+ New Resource** → **Public Repository**
3. Paste your Git URL — Coolify auto-detects the Dockerfile
4. Set your domain (e.g. `swiftlys2-mcp.yourdomain.com`)
5. Click **Deploy** — SSL is automatic via Let's Encrypt
6. Verify: `curl https://swiftlys2-mcp.yourdomain.com/health`

## Setup: Docker / Docker Compose

```bash
# Docker
docker build -t swiftlys2-mcp .
docker run -d -p 3000:3000 -v swiftlys2-cache:/app/.cache --restart unless-stopped swiftlys2-mcp

# Docker Compose
docker compose up -d
```

## Setup: Local Development

```bash
npm install

# HTTP server (remote clients)
node src/server-http.js

# Stdio server (local MCP clients)
node src/server-stdio.js
```

## Client Configuration

### Claude Code (remote HTTP server)

```bash
claude mcp add --transport http swiftlys2-docs https://swiftlys2-mcp.yourdomain.com/mcp
```

Or for local:

```bash
claude mcp add --transport http swiftlys2-docs http://localhost:3000/mcp
```

### Claude Code (local stdio)

```bash
claude mcp add swiftlys2-docs -- node /absolute/path/to/swiftlys2-mcp-server/src/server-stdio.js
```

### Claude Desktop

Add to your `claude_desktop_config.json`:

**Remote (Streamable HTTP):**
```json
{
  "mcpServers": {
    "swiftlys2-docs": {
      "url": "https://swiftlys2-mcp.yourdomain.com/mcp"
    }
  }
}
```

**Local (stdio):**
```json
{
  "mcpServers": {
    "swiftlys2-docs": {
      "command": "node",
      "args": ["/absolute/path/to/swiftlys2-mcp-server/src/server-stdio.js"]
    }
  }
}
```

### General MCP Clients

The HTTP server exposes a single Streamable HTTP endpoint:

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/mcp` | Main request/response + optional SSE streaming |
| `GET` | `/mcp` | SSE stream for server-initiated notifications |
| `DELETE` | `/mcp` | Session termination |
| `GET` | `/health` | Health check (`{"status":"healthy"}`) |

Sessions are tracked via the `mcp-session-id` header.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP server port |
| `SWIFTLYS2_CACHE_PATH` | `.cache/docs-cache.json` | Path to the persistent disk cache file |
| `SWIFTLYS2_UPDATE_INTERVAL` | `600` | Seconds between incremental update checks (default 10 minutes) |

## Caching Behavior

The server uses a two-tier caching strategy:

1. **In-memory cache** — All pages stored in memory for fast access
2. **Disk cache** — Persistent JSON file that survives restarts

**Startup flow:**
1. Load from disk cache (if available) → server is immediately usable
2. If disk cache is fresh (< 1 hour): run incremental update in background
3. If disk cache is stale/missing: run full fetch, then save to disk
4. Periodic updates run every 10 minutes (configurable)

**Incremental updates:**
- Re-discover current page paths (only fetches 2 index pages)
- Detect new and removed pages
- Spot-check ~50 existing pages using conditional HTTP requests (ETag/If-Modified-Since)
- Prioritize high-priority categories (development, guides) and oldest-fetched pages

**On shutdown (SIGINT):** the cache is saved to disk for instant restart.

## API Reference

### Tools

**`search_docs`** — Search documentation by keyword
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | yes | Search keywords |
| `category` | string | no | Filter by category (e.g. `api/commands`) |
| `limit` | number | no | Max results (default 10) |

**`get_api_reference`** — Get full page content
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `path` | string | yes | Doc path (e.g. `api/commands/command`) |

**`list_apis`** — List available documentation pages
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `category` | string | no | Filter by category |

**`get_code_examples`** — Extract code examples from documentation
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `path` | string | no | Specific page path to extract from |
| `query` | string | no | Search for pages with code examples |
| `language` | string | no | Filter by language (e.g. `csharp`, `cpp`) |
| `limit` | number | no | Max examples (default 5) |

**`get_related_pages`** — Find related documentation pages
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `path` | string | yes | Page to find related pages for |
| `limit` | number | no | Max results (default 10) |

**`get_cache_status`** — Diagnostic info about cache
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| (none) | — | — | Returns total pages, categories, and status |

### Resources

- `swiftlys2://docs/index` — Full documentation index
- `swiftlys2://docs/api/{path}` — Individual API documentation pages

### Prompts

- **`create_plugin`** — Guided plugin creation (params: `pluginName`, `description`)
- **`debug_plugin`** — Debugging assistance (params: `errorDescription`, `code?`)
- **`learn_api`** — API learning guide (params: `apiCategory`)

## Usage Examples

After configuring your MCP client:

```
"What APIs are available in SwiftlyS2?"
"Search SwiftlyS2 docs for creating menus"
"Get the Commands API reference"
"Help me create a plugin that gives health on kills"
"Debug my event hook — it's not firing"
"Show me code examples for database usage"
"What pages are related to the commands API?"
"What's the cache status?"
```

## Project Structure

```
swiftlys2-mcp-server/
├── src/
│   ├── lib/
│   │   ├── cache.js             # In-memory cache with TTL
│   │   ├── converter.js         # HTML-to-Markdown conversion
│   │   ├── disk-cache.js        # Persistent disk cache (load/save)
│   │   ├── fetcher.js           # Documentation crawler
│   │   ├── search.js            # Full-text search
│   │   └── update-scheduler.js  # Periodic background updates
│   ├── mcp/
│   │   ├── tools.js             # MCP tool definitions (6 tools)
│   │   ├── resources.js         # MCP resource definitions
│   │   ├── prompts.js           # MCP prompt definitions
│   │   └── server-factory.js    # Server assembly
│   ├── server-stdio.js          # Stdio entry point
│   └── server-http.js           # HTTP entry point
├── test/
│   └── test-server.js           # Automated tests
├── deploy-examples/
│   ├── nginx.conf
│   ├── Caddyfile
│   └── swiftlys2-mcp.service
├── Dockerfile
├── docker-compose.yml
└── package.json
```

## Troubleshooting

**Server starts but no docs cached:**
The server fetches docs from swiftlys2.net on startup. If the site is unreachable, pages won't be cached. Check network connectivity and that https://swiftlys2.net/docs/ is accessible.

**Claude Code can't connect to HTTP server:**
- Verify the server is running: `curl http://localhost:3000/health`
- Check that you used `--transport http` when adding the server
- The MCP endpoint is `/mcp`, not `/` or `/sse`

**Slow startup:**
On first run, the server crawls ~100-400 pages. On subsequent runs, it loads instantly from the disk cache at `.cache/docs-cache.json`. Set `SWIFTLYS2_CACHE_PATH` to customize the cache location.

**Docker health check failing:**
The health check has a 60s start period to allow for initial doc fetching. If it still fails, check container logs: `docker logs <container>`

**Cache not persisting in Docker:**
Make sure you're using a volume mount for `/app/.cache`. The docker-compose.yml includes this by default.

## License

MIT

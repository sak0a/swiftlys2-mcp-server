# SwiftlyS2 MCP Server - Complete Package

## Initial Requirements

**User's Goal:** Create an MCP server for SwiftlyS2 (Counter Strike 2 extension framework) documentation at https://swiftlys2.net/docs/ so that AI agents can better reference and get accurate information when helping create plugins for this framework.

**User's Deployment Preference:** 
- Host remotely on root server via Coolify
- Use with Claude Code (command-line tool)

## Recommended Solution

I created **TWO versions** of the MCP server to cover all use cases:

### 1. **Local Version** (stdio transport)
- `swiftlys2-mcp-server.js`
- Direct file execution
- For Claude Desktop local use

### 2. **Remote Version** (SSE transport) ⭐ **RECOMMENDED**
- `swiftlys2-mcp-server-sse.js`
- HTTP-based with Express server
- **Hostable on Coolify/any VPS**
- **Works with Claude Code AND Claude Desktop**
- Accessible from anywhere over HTTPS

**Why SSE version is better for your use case:**
- ✅ Remote hosting on your server
- ✅ Works through firewalls (just HTTP/HTTPS)
- ✅ One server for both Claude Code and Desktop
- ✅ Easy monitoring with `/health` endpoint
- ✅ Perfect for Coolify deployment
- ✅ No need for local installation on each machine

## What It Does

Provides AI agents with access to SwiftlyS2 documentation through:
- **3 Tools**: Search docs, get API references, list available APIs
- **Resources**: Direct access to all documentation pages via URIs (swiftlys2://docs/*)
- **3 Prompts**: Guided workflows for creating plugins, debugging, learning APIs

Covers all SwiftlyS2 APIs:
- Commands, ConVars, Database, Entity System
- Events, GameEvents, Memory, Menus
- Hooks, NetMessages, Profiler, Scheduler
- Schemas, Sounds

## Key Files Created

### Server Implementations
1. **swiftlys2-mcp-server.js** - Stdio version (local use)
2. **swiftlys2-mcp-server-sse.js** - HTTP/SSE version (remote hosting) ⭐
3. **package.json** - Dependencies (MCP SDK, jsdom, node-fetch, express)
4. **test-server.js** - Automated testing script

### Deployment Files
5. **Dockerfile** - Production-ready container for SSE server
6. **docker-compose.yml** - Easy local testing
7. **.dockerignore** - Optimized build context
8. **.github/workflows/docker-build.yml** - CI/CD automation

### Configuration Examples (deploy-examples/)
9. **nginx.conf** - Reverse proxy with SSL configuration
10. **Caddyfile** - Alternative reverse proxy (auto SSL)
11. **swiftlys2-mcp.service** - Systemd service for non-Docker

### Documentation
12. **README.md** - Full technical documentation
13. **QUICKSTART.md** - 5-minute local setup guide
14. **DEPLOYMENT.md** - Complete remote deployment guide
15. **REMOTE_HOSTING.md** - Quick reference for Coolify/VPS
16. **EXAMPLES.md** - 10 real-world usage scenarios
17. **CONFIGURATION.md** - Client configuration examples
18. **LICENSE** - MIT License

## Quick Deploy to Coolify (Your Use Case)

```bash
# 1. Push to git
git init
git add .
git commit -m "SwiftlyS2 MCP Server"
git remote add origin https://github.com/yourusername/swiftlys2-mcp-server.git
git push -u origin main

# 2. In Coolify Dashboard:
# - Click "+ New Resource"
# - Select "Public Repository"
# - Paste your Git URL
# - Coolify auto-detects Dockerfile
# - Set domain (optional): swiftlys2-mcp.yourdomain.com
# - Click "Deploy"
# - SSL is automatic via Let's Encrypt!

# 3. Verify deployment:
curl https://swiftlys2-mcp.yourdomain.com/health
# Returns: {"status":"healthy","service":"swiftlys2-mcp-server"}
```

## Configure Claude Code

Create `~/.config/claude-code/mcp_settings.json` (or `%APPDATA%\claude-code\mcp_settings.json` on Windows):

```json
{
  "mcpServers": {
    "swiftlys2-docs": {
      "url": "https://swiftlys2-mcp.yourdomain.com/sse",
      "transport": "sse"
    }
  }
}
```

Test:
```bash
claude-code
# Ask: "What APIs are available in SwiftlyS2?"
# Ask: "Help me create a plugin that adds admin commands"
```

## Configure Claude Desktop (Bonus - Same Server!)

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
`%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "swiftlys2-docs": {
      "url": "https://swiftlys2-mcp.yourdomain.com/sse",
      "transport": "sse"
    }
  }
}
```

**Both Claude Code and Desktop use the same remote server!**

## Alternative Deployment Methods

### Manual Docker
```bash
docker build -t swiftlys2-mcp .
docker run -d -p 3000:3000 --restart unless-stopped swiftlys2-mcp
```

### Docker Compose
```bash
docker-compose up -d
```

### With Nginx Reverse Proxy
1. Copy `deploy-examples/nginx.conf` to `/etc/nginx/sites-available/`
2. Enable site and get SSL: `sudo certbot --nginx -d swiftlys2-mcp.yourdomain.com`
3. Reload nginx: `sudo systemctl reload nginx`

## Technical Details

**How it works:**
- Fetches documentation from https://swiftlys2.net/docs
- Converts HTML to Markdown for better readability
- In-memory caching for performance
- Provides context-aware search with relevant snippets

**Endpoints:**
- `/health` - Health check for monitoring
- `/sse` - SSE endpoint for MCP clients
- `/` - Server info

**Features:**
- CORS enabled for cross-origin access
- Security headers included
- Health checks for monitoring
- Automatic SSL with Coolify/Certbot
- Works behind reverse proxies

## Usage Examples

Once deployed and configured:

```
"Search SwiftlyS2 docs for creating menus"
"Get the Commands API reference"
"Help me create a plugin that gives health on kills"
"Debug my event hook - it's not firing"
"What's the best way to store player stats in SwiftlyS2?"
```

## Cost Estimate

**VPS Requirements:**
- 1 CPU core
- 1GB RAM
- 10GB storage

**Pricing:**
- Hetzner Cloud: €4.51/month
- DigitalOcean: $6/month
- Vultr: $6/month
- **Use existing Coolify server: $0 extra!**

## Project Structure

```
swiftlys2-mcp-server/
├── swiftlys2-mcp-server.js          # Local stdio version
├── swiftlys2-mcp-server-sse.js      # Remote HTTP/SSE version ⭐
├── package.json
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── .gitignore
├── test-server.js
├── LICENSE
├── README.md
├── QUICKSTART.md
├── DEPLOYMENT.md                     # Your main guide
├── REMOTE_HOSTING.md                 # Quick reference
├── EXAMPLES.md
├── CONFIGURATION.md
├── .github/
│   └── workflows/
│       └── docker-build.yml
└── deploy-examples/
    ├── nginx.conf
    ├── Caddyfile
    └── swiftlys2-mcp.service
```

## Summary

✅ **MCP server created** with full SwiftlyS2 docs access  
✅ **Two versions**: Local (stdio) + Remote (SSE)  
✅ **Coolify-ready**: Just push to Git and deploy  
✅ **Claude Code compatible**: Remote SSE configuration  
✅ **Claude Desktop compatible**: Same server works for both  
✅ **Production-ready**: Docker, health checks, SSL, monitoring  
✅ **Fully documented**: 6 comprehensive guides included  

**All files ready to deploy immediately!** The SSE version is specifically designed for your Coolify + Claude Code use case.
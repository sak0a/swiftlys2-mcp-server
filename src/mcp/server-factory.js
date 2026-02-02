import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTools } from './tools.js';
import { registerResources } from './resources.js';
import { registerPrompts } from './prompts.js';

/**
 * Create a fully configured McpServer instance with all capabilities registered.
 */
export function createServer(cache) {
  const server = new McpServer({
    name: 'swiftlys2-docs',
    version: '1.0.0',
  });

  registerTools(server, cache);
  registerResources(server, cache);
  registerPrompts(server, cache);

  return server;
}

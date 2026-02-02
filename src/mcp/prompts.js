import { z } from 'zod';

/**
 * Register guided prompts for common SwiftlyS2 workflows.
 */
export function registerPrompts(server, cache) {
  // Prompt 1: create_plugin
  server.prompt(
    'create_plugin',
    'Guided workflow for creating a new SwiftlyS2 plugin',
    {
      pluginName: z.string().describe('Name of the plugin to create'),
      description: z.string().describe('What the plugin should do'),
    },
    ({ pluginName, description }) => {
      const apiList = getApiSummary(cache);

      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `I want to create a SwiftlyS2 (CS2 plugin framework) plugin called "${pluginName}".

**Description:** ${description}

Please help me create this plugin step by step:

1. First, analyze which SwiftlyS2 APIs I'll need based on the description
2. Show me the plugin structure (main class, attributes, event handlers)
3. Write the complete plugin code with proper SwiftlyS2 patterns
4. Explain how to build and install it

Use the search_docs and get_api_reference tools to look up the exact API signatures and patterns.

Available API categories for reference:
${apiList}`,
            },
          },
        ],
      };
    }
  );

  // Prompt 2: debug_plugin
  server.prompt(
    'debug_plugin',
    'Guided workflow for debugging a SwiftlyS2 plugin issue',
    {
      errorDescription: z.string().describe('Description of the error or unexpected behavior'),
      code: z.string().optional().describe('The plugin code (or relevant snippet)'),
    },
    ({ errorDescription, code }) => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `I'm having an issue with my SwiftlyS2 plugin and need help debugging it.

**Error/Issue:** ${errorDescription}

${code ? `**Code:**\n\`\`\`csharp\n${code}\n\`\`\`` : 'No code provided - I may need to share it.'}

Please help me debug this:

1. Analyze the error description and identify likely causes
2. Use search_docs to find relevant API documentation
3. Check if the API usage matches the documented patterns
4. Suggest specific fixes with corrected code
5. Explain common pitfalls related to this issue`,
            },
          },
        ],
      };
    }
  );

  // Prompt 3: learn_api
  server.prompt(
    'learn_api',
    'Guided workflow for learning a specific SwiftlyS2 API category',
    {
      apiCategory: z
        .string()
        .describe('API category to learn (e.g. "commands", "events", "database")'),
    },
    ({ apiCategory }) => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `I want to learn about the SwiftlyS2 "${apiCategory}" API.

Please give me a comprehensive guide:

1. Use list_apis to find all pages in this category
2. Use get_api_reference to read the main documentation pages
3. Provide an overview of the API's purpose and key concepts
4. List the main classes, interfaces, and methods with brief descriptions
5. Show practical code examples demonstrating common usage patterns
6. Highlight important notes, gotchas, or best practices

Focus on practical understanding - I want to be able to use this API in my plugins.`,
            },
          },
        ],
      };
    }
  );
}

function getApiSummary(cache) {
  const categories = new Set();
  for (const key of cache.keys()) {
    const doc = cache.get(key);
    if (doc?.category) categories.add(doc.category);
  }
  return [...categories].sort().map((c) => `- ${c}`).join('\n');
}

import { z } from 'zod';
import { searchDocs } from '../lib/search.js';

/**
 * Register all tools on the MCP server.
 */
export function registerTools(server, cache) {
  // Tool 1: search_docs
  server.tool(
    'search_docs',
    'Search SwiftlyS2 documentation by keyword or phrase. Returns ranked results with snippets.',
    {
      query: z.string().describe('Search query (keywords or phrase)'),
      category: z
        .string()
        .optional()
        .describe('Filter by category (e.g. "api/commands", "development")'),
      limit: z
        .number()
        .min(1)
        .max(50)
        .default(10)
        .describe('Maximum number of results to return'),
    },
    async ({ query, category, limit }) => {
      const results = searchDocs(cache, query, { category, limit });

      if (results.length === 0) {
        return {
          content: [
            {
              type: 'text',
              text: `No results found for "${query}"${category ? ` in category "${category}"` : ''}. Try broader search terms.`,
            },
          ],
        };
      }

      const text = results
        .map(
          (r, i) =>
            `${i + 1}. **${r.title}** (${r.category})\n   Path: ${r.path}\n   URL: ${r.url}\n   ${r.snippet}`
        )
        .join('\n\n');

      return {
        content: [
          {
            type: 'text',
            text: `Found ${results.length} result(s) for "${query}":\n\n${text}`,
          },
        ],
      };
    }
  );

  // Tool 2: get_api_reference
  server.tool(
    'get_api_reference',
    'Get the full documentation content for a specific API page. Use list_apis first to find available paths.',
    {
      path: z
        .string()
        .describe(
          'Documentation path (e.g. "/docs/api/commands/command" or "api/commands/command")'
        ),
    },
    async ({ path }) => {
      // Normalize the path
      let normalized = path.startsWith('/docs/') ? path : `/docs/${path.replace(/^\//, '')}`;
      normalized = normalized.replace(/\/$/, '');

      const doc = cache.get(normalized);
      if (!doc) {
        // Try to find close matches
        const allKeys = cache.keys();
        const suggestions = allKeys
          .filter((k) => k.includes(path.split('/').pop()))
          .slice(0, 5);

        let msg = `Documentation page not found: ${normalized}`;
        if (suggestions.length > 0) {
          msg += `\n\nDid you mean one of these?\n${suggestions.map((s) => `  - ${s}`).join('\n')}`;
        }
        msg += '\n\nUse the list_apis tool to see all available pages.';

        return { content: [{ type: 'text', text: msg }] };
      }

      return {
        content: [
          {
            type: 'text',
            text: `# ${doc.title}\n\n**Category:** ${doc.category}\n**URL:** ${doc.url}\n\n---\n\n${doc.markdown}`,
          },
        ],
      };
    }
  );

  // Tool 3: list_apis
  server.tool(
    'list_apis',
    'List all available SwiftlyS2 documentation pages, optionally filtered by category.',
    {
      category: z
        .string()
        .optional()
        .describe('Filter by category (e.g. "api/commands", "api/database", "development")'),
    },
    async ({ category }) => {
      const allKeys = cache.keys();
      const docs = allKeys
        .map((k) => cache.get(k))
        .filter(Boolean)
        .filter((d) => !category || d.category.toLowerCase().includes(category.toLowerCase()));

      if (docs.length === 0) {
        const categories = [
          ...new Set(
            allKeys.map((k) => cache.get(k)?.category).filter(Boolean)
          ),
        ].sort();

        return {
          content: [
            {
              type: 'text',
              text: `No pages found${category ? ` for category "${category}"` : ''}.\n\nAvailable categories:\n${categories.map((c) => `  - ${c}`).join('\n')}`,
            },
          ],
        };
      }

      // Group by category
      const grouped = {};
      for (const doc of docs) {
        if (!grouped[doc.category]) grouped[doc.category] = [];
        grouped[doc.category].push(doc);
      }

      const text = Object.entries(grouped)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([cat, items]) =>
            `## ${cat}\n${items.map((d) => `- **${d.title}** — \`${d.path}\``).join('\n')}`
        )
        .join('\n\n');

      return {
        content: [
          {
            type: 'text',
            text: `SwiftlyS2 Documentation (${docs.length} pages):\n\n${text}`,
          },
        ],
      };
    }
  );

  // Tool 4: get_code_examples
  server.tool(
    'get_code_examples',
    'Extract code examples from SwiftlyS2 documentation pages. Useful for finding usage patterns and sample code.',
    {
      path: z
        .string()
        .optional()
        .describe('Specific page path to extract examples from'),
      query: z
        .string()
        .optional()
        .describe('Search query to find pages with code examples'),
      language: z
        .string()
        .optional()
        .describe('Filter by language (e.g. "csharp", "cpp", "json")'),
      limit: z
        .number()
        .min(1)
        .max(20)
        .default(5)
        .describe('Maximum number of code examples to return'),
    },
    async ({ path, query, language, limit }) => {
      const pages = [];

      if (path) {
        let normalized = path.startsWith('/docs/') ? path : `/docs/${path.replace(/^\//, '')}`;
        normalized = normalized.replace(/\/$/, '');
        const doc = cache.get(normalized);
        if (doc) pages.push(doc);
      } else if (query) {
        const results = searchDocs(cache, query, { limit: 20 });
        for (const r of results) {
          const doc = cache.get(r.path);
          if (doc) pages.push(doc);
        }
      } else {
        // All cached pages
        for (const key of cache.keys()) {
          const doc = cache.get(key);
          if (doc) pages.push(doc);
        }
      }

      const examples = [];
      const codeBlockRegex = /```(\w*)\n([\s\S]*?)```/g;
      const headingRegex = /^#{1,6}\s+(.+)$/gm;

      for (const doc of pages) {
        if (examples.length >= limit) break;

        // Find all headings and their positions for context
        const headings = [];
        let match;
        while ((match = headingRegex.exec(doc.markdown)) !== null) {
          headings.push({ text: match[1], index: match.index });
        }

        // Find code blocks
        while ((match = codeBlockRegex.exec(doc.markdown)) !== null) {
          if (examples.length >= limit) break;

          const lang = match[1] || 'text';
          const code = match[2].trim();

          if (language && lang.toLowerCase() !== language.toLowerCase()) continue;
          if (code.length < 5) continue;

          // Find nearest heading before this code block
          let context = doc.title;
          for (const h of headings) {
            if (h.index < match.index) context = h.text;
            else break;
          }

          examples.push({
            page: doc.title,
            path: doc.path,
            language: lang,
            context,
            code,
          });
        }
      }

      if (examples.length === 0) {
        return {
          content: [
            {
              type: 'text',
              text: `No code examples found${path ? ` in ${path}` : ''}${query ? ` for "${query}"` : ''}${language ? ` in ${language}` : ''}.`,
            },
          ],
        };
      }

      const text = examples
        .map(
          (e, i) =>
            `### ${i + 1}. ${e.page} — ${e.context}\nPath: \`${e.path}\`\n\n\`\`\`${e.language}\n${e.code}\n\`\`\``
        )
        .join('\n\n');

      return {
        content: [
          {
            type: 'text',
            text: `Found ${examples.length} code example(s):\n\n${text}`,
          },
        ],
      };
    }
  );

  // Tool 5: get_related_pages
  server.tool(
    'get_related_pages',
    'Find documentation pages related to a given page. Shows direct links, sibling pages, and same-category pages.',
    {
      path: z
        .string()
        .describe('Page path to find related pages for (e.g. "/docs/api/commands/command")'),
      limit: z
        .number()
        .min(1)
        .max(30)
        .default(10)
        .describe('Maximum number of related pages to return'),
    },
    async ({ path, limit }) => {
      let normalized = path.startsWith('/docs/') ? path : `/docs/${path.replace(/^\//, '')}`;
      normalized = normalized.replace(/\/$/, '');

      const doc = cache.get(normalized);
      if (!doc) {
        return {
          content: [
            {
              type: 'text',
              text: `Page not found: ${normalized}. Use list_apis to find available pages.`,
            },
          ],
        };
      }

      const scored = new Map(); // path -> { score, relation }

      // Extract /docs/ links from the page's markdown
      const linkMatches = [...doc.markdown.matchAll(/\(\/docs\/[^)]+\)/g)];
      for (const m of linkMatches) {
        const linkedPath = m[0].slice(1, -1).replace(/\/$/, '');
        if (linkedPath !== normalized && cache.has(linkedPath)) {
          scored.set(linkedPath, { score: 30, relation: 'direct link' });
        }
      }

      // Find sibling and same-category pages
      const parts = doc.category.split('/');
      const topCategory = parts[0];
      const subCategory = doc.category;

      for (const key of cache.keys()) {
        if (key === normalized) continue;
        const other = cache.get(key);
        if (!other) continue;

        const existing = scored.get(key);
        const existingScore = existing?.score || 0;

        if (other.category === subCategory) {
          // Same sub-category (sibling)
          if (existingScore < 20) {
            scored.set(key, {
              score: Math.max(existingScore, 20),
              relation: existing?.relation || 'same sub-category',
            });
          }
        } else if (other.category.startsWith(topCategory)) {
          // Same top-level category
          if (existingScore < 10) {
            scored.set(key, {
              score: Math.max(existingScore, 10),
              relation: existing?.relation || 'same category',
            });
          }
        }
      }

      const results = [...scored.entries()]
        .map(([p, { score, relation }]) => {
          const d = cache.get(p);
          return { path: p, title: d.title, category: d.category, score, relation };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      if (results.length === 0) {
        return {
          content: [
            { type: 'text', text: `No related pages found for ${normalized}.` },
          ],
        };
      }

      const text = results
        .map(
          (r, i) =>
            `${i + 1}. **${r.title}** (${r.relation})\n   Path: \`${r.path}\` | Category: ${r.category}`
        )
        .join('\n\n');

      return {
        content: [
          {
            type: 'text',
            text: `Related pages for **${doc.title}** (${results.length} found):\n\n${text}`,
          },
        ],
      };
    }
  );

  // Tool 6: get_cache_status
  server.tool(
    'get_cache_status',
    'Get diagnostic information about the documentation cache status, including page counts per category and last update time.',
    {},
    async () => {
      const allKeys = cache.keys();
      const categoryCounts = {};
      for (const key of allKeys) {
        const doc = cache.get(key);
        if (!doc) continue;
        categoryCounts[doc.category] = (categoryCounts[doc.category] || 0) + 1;
      }

      const sortedCategories = Object.entries(categoryCounts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([cat, count]) => `  - ${cat}: ${count} pages`)
        .join('\n');

      const text = [
        `**Total cached pages:** ${allKeys.length}`,
        `**Pages ready:** ${allKeys.length > 0 ? 'Yes' : 'No'}`,
        '',
        '**Pages per category:**',
        sortedCategories || '  (none)',
      ].join('\n');

      return {
        content: [{ type: 'text', text }],
      };
    }
  );
}

/**
 * Register MCP resources for direct doc access via URIs.
 */
export function registerResources(server, cache) {
  // Static resource: documentation index
  server.resource(
    'docs-index',
    'swiftlys2://docs/index',
    {
      description: 'Index of all available SwiftlyS2 documentation pages',
      mimeType: 'text/plain',
    },
    async (uri) => {
      const allKeys = cache.keys().sort();
      const grouped = {};
      for (const key of allKeys) {
        const doc = cache.get(key);
        if (!doc) continue;
        if (!grouped[doc.category]) grouped[doc.category] = [];
        grouped[doc.category].push(doc);
      }

      const text = Object.entries(grouped)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(
          ([cat, items]) =>
            `## ${cat}\n${items.map((d) => `- ${d.title}: swiftlys2://docs${d.path}`).join('\n')}`
        )
        .join('\n\n');

      return {
        contents: [
          {
            uri: uri.href,
            text: `# SwiftlyS2 Documentation Index\n\n${allKeys.length} pages available.\n\n${text}`,
            mimeType: 'text/plain',
          },
        ],
      };
    }
  );

  // Resource template: access any doc page by path
  server.resource(
    'docs-page',
    'swiftlys2://docs/api/{path+}',
    {
      description: 'SwiftlyS2 API documentation page',
      mimeType: 'text/markdown',
    },
    async (uri, params) => {
      const path = `/docs/api/${params.path}`.replace(/\/$/, '');
      const doc = cache.get(path);

      if (!doc) {
        return {
          contents: [
            {
              uri: uri.href,
              text: `Documentation page not found: ${path}`,
              mimeType: 'text/plain',
            },
          ],
        };
      }

      return {
        contents: [
          {
            uri: uri.href,
            text: doc.markdown,
            mimeType: 'text/markdown',
          },
        ],
      };
    }
  );
}

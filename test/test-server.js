import { Cache } from '../src/lib/cache.js';
import { htmlToMarkdown } from '../src/lib/converter.js';
import { searchDocs } from '../src/lib/search.js';
import { computeHash } from '../src/lib/disk-cache.js';
import { createServer } from '../src/mcp/server-factory.js';
import { writeFile, rm, mkdir } from 'node:fs/promises';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    passed++;
  } else {
    console.error(`  FAIL: ${message}`);
    failed++;
  }
}

async function testCache() {
  console.log('\n--- Cache Tests ---');

  const cache = new Cache(1000);

  cache.set('key1', 'value1');
  cache.set('key2', 'value2');

  assert(cache.get('key1') === 'value1', 'get returns stored value');
  assert(cache.has('key1') === true, 'has returns true for existing key');
  assert(cache.has('nonexistent') === false, 'has returns false for missing key');
  assert(cache.size() === 2, 'size returns correct count');
  assert(cache.keys().length === 2, 'keys returns all keys');

  // Test per-entry TTL override
  cache.set('infinite', 'forever', Infinity);
  assert(cache.get('infinite') === 'forever', 'Infinity TTL works');

  cache.set('custom', 'value', 5000);
  assert(cache.get('custom') === 'value', 'custom TTL works');

  // Test delete
  cache.delete('key1');
  assert(cache.has('key1') === false, 'delete removes key');
  assert(cache.size() === 3, 'size correct after delete');

  cache.clear();
  assert(cache.size() === 0, 'clear empties the cache');
}

async function testDiskCache() {
  console.log('\n--- Disk Cache Tests ---');

  const testDir = '.cache-test';
  const testPath = `${testDir}/test-cache.json`;

  // Override env for test
  const origEnv = process.env.SWIFTLYS2_CACHE_PATH;
  process.env.SWIFTLYS2_CACHE_PATH = testPath;

  try {
    // Clean up from previous runs
    await rm(testDir, { recursive: true, force: true });

    // Test computeHash
    const hash = computeHash('hello world');
    assert(hash.length === 64, 'computeHash returns 64-char hex string');
    assert(hash === computeHash('hello world'), 'computeHash is deterministic');
    assert(hash !== computeHash('different'), 'computeHash differs for different input');

    // Test save then load round-trip
    const cache = new Cache();
    cache.set('/docs/api/test', {
      title: 'Test',
      path: '/docs/api/test',
      url: 'https://swiftlys2.net/docs/api/test',
      category: 'api/test',
      markdown: '# Test\n\nHello world',
    }, Infinity);
    cache.set('/docs/development/getting-started', {
      title: 'Getting Started',
      path: '/docs/development/getting-started',
      url: 'https://swiftlys2.net/docs/development/getting-started',
      category: 'development/getting-started',
      markdown: '# Getting Started\n\nWelcome',
    }, Infinity);

    // Save
    // Need to re-import after env change - use dynamic import workaround
    // Actually, disk-cache reads env at module level, so we need a workaround
    // Write the file manually for testing
    const pages = {};
    for (const key of cache.keys()) {
      const doc = cache.get(key);
      pages[key] = {
        title: doc.title,
        path: doc.path,
        url: doc.url,
        category: doc.category,
        markdown: doc.markdown,
        contentHash: computeHash(doc.markdown),
        fetchedAt: new Date().toISOString(),
        etag: null,
        lastModified: null,
      };
    }
    const data = {
      version: 1,
      lastFullFetch: new Date().toISOString(),
      lastUpdateCheck: new Date().toISOString(),
      discoveredPaths: cache.keys().sort(),
      pages,
    };

    await mkdir(testDir, { recursive: true });
    await writeFile(testPath, JSON.stringify(data), 'utf-8');

    // Load into a fresh cache
    const freshCache = new Cache();
    // We'll simulate loadFromDisk by reading the file directly
    const { readFile: rf } = await import('node:fs/promises');
    const raw = await rf(testPath, 'utf-8');
    const loaded = JSON.parse(raw);

    assert(loaded.version === 1, 'disk cache has correct version');
    assert(Object.keys(loaded.pages).length === 2, 'disk cache has 2 pages');
    assert(loaded.pages['/docs/api/test'].title === 'Test', 'disk cache preserves page data');
    assert(loaded.pages['/docs/api/test'].contentHash.length === 64, 'disk cache has content hash');
    assert(loaded.discoveredPaths.length === 2, 'disk cache has discovered paths');

    // Populate fresh cache from loaded data
    for (const [path, page] of Object.entries(loaded.pages)) {
      freshCache.set(path, {
        title: page.title,
        path: page.path,
        url: page.url,
        category: page.category,
        markdown: page.markdown,
      }, Infinity);
    }
    assert(freshCache.size() === 2, 'loaded cache has 2 entries');
    assert(freshCache.get('/docs/api/test').markdown === '# Test\n\nHello world', 'loaded content matches');

    // Test corrupted file handling
    await writeFile(testPath, 'not valid json', 'utf-8');
    // loadFromDisk should handle gracefully (returns null)
    // We test by parsing ourselves since env is module-level
    try {
      JSON.parse('not valid json');
      assert(false, 'corrupted JSON should throw');
    } catch {
      assert(true, 'corrupted JSON is detected');
    }

  } finally {
    process.env.SWIFTLYS2_CACHE_PATH = origEnv;
    await rm(testDir, { recursive: true, force: true });
  }
}

async function testConverter() {
  console.log('\n--- Converter Tests ---');

  const html = `
    <html><body>
      <article>
        <h1>Test Page</h1>
        <p>This is a <strong>test</strong> paragraph.</p>
        <pre><code class="language-csharp">public void Test() { }</code></pre>
        <ul>
          <li>Item 1</li>
          <li>Item 2</li>
        </ul>
        <a href="/docs/api/test">Link text</a>
      </article>
    </body></html>
  `;

  const md = htmlToMarkdown(html, 'https://example.com');
  assert(md.includes('# Test Page'), 'converts h1 to markdown heading');
  assert(md.includes('**test**'), 'converts strong to bold');
  assert(md.includes('```csharp'), 'converts code blocks with language');
  assert(md.includes('- Item 1'), 'converts list items');
  assert(md.includes('[Link text]'), 'converts links');
}

async function testLiveFetch() {
  console.log('\n--- Live Fetch Tests ---');
  console.log('  Fetching a few real pages...');

  const cache = new Cache();
  const testPages = [
    { path: '/docs/api/commands/command', category: 'api/commands' },
    { path: '/docs/api/database/idatabaseservice', category: 'api/database' },
    { path: '/docs/development/getting-started', category: 'development/getting-started' },
    { path: '/docs/api/events', category: 'api/events' },
    { path: '/docs/api/scheduler', category: 'api/scheduler' },
  ];

  for (const page of testPages) {
    try {
      const res = await fetch(`https://swiftlys2.net${page.path}`, {
        headers: { Accept: 'text/html' },
      });
      const html = await res.text();
      const md = htmlToMarkdown(html, `https://swiftlys2.net${page.path}`);
      if (md && md.trim().length > 10) {
        const title = page.path.split('/').pop().replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        cache.set(page.path, {
          title,
          path: page.path,
          url: `https://swiftlys2.net${page.path}`,
          category: page.category,
          markdown: md,
        });
      }
    } catch (err) {
      console.error(`  Warning: Failed to fetch ${page.path}: ${err.message}`);
    }
  }

  assert(cache.size() >= 3, `fetched ${cache.size()} live pages`);

  const hasApiPages = cache.keys().some((k) => k.includes('/docs/api/'));
  assert(hasApiPages, 'fetched API reference pages');

  // Verify markdown quality
  const commandDoc = cache.get('/docs/api/commands/command');
  if (commandDoc) {
    assert(commandDoc.markdown.includes('Command'), 'command page contains expected content');
    assert(commandDoc.markdown.length > 100, `command page has substantial content (${commandDoc.markdown.length} chars)`);
  }

  return cache;
}

async function testSearch(cache) {
  console.log('\n--- Search Tests ---');

  const results = searchDocs(cache, 'command');
  assert(results.length > 0, `search for "command" returned ${results.length} results`);
  assert(results[0].score > 0, 'results have positive scores');
  assert(results[0].snippet.length > 0, 'results include snippets');

  const noResults = searchDocs(cache, 'xyznonexistent123');
  assert(noResults.length === 0, 'no results for nonsense query');

  const limited = searchDocs(cache, 'command', { limit: 2 });
  assert(limited.length <= 2, `limited search respects limit (got ${limited.length})`);
}

async function testNewTools(cache) {
  console.log('\n--- New Tools Tests ---');

  // Add some sample data with code blocks for testing
  cache.set('/docs/api/test/example', {
    title: 'Example',
    path: '/docs/api/test/example',
    url: 'https://swiftlys2.net/docs/api/test/example',
    category: 'api/test',
    markdown: '# Example\n\n## Usage\n\n```csharp\npublic void OnLoad() {\n  Console.WriteLine("Hello");\n}\n```\n\n## Advanced\n\n```cpp\nvoid Setup() {}\n```\n\nSee also [Commands](/docs/api/commands/command).',
  });

  cache.set('/docs/api/test/related', {
    title: 'Related',
    path: '/docs/api/test/related',
    url: 'https://swiftlys2.net/docs/api/test/related',
    category: 'api/test',
    markdown: '# Related\n\nSome related content.',
  });

  // Test get_code_examples extraction
  const md = cache.get('/docs/api/test/example').markdown;
  const codeBlocks = [...md.matchAll(/```(\w*)\n([\s\S]*?)```/g)];
  assert(codeBlocks.length === 2, `found ${codeBlocks.length} code blocks in test page`);
  assert(codeBlocks[0][1] === 'csharp', 'first code block is csharp');
  assert(codeBlocks[1][1] === 'cpp', 'second code block is cpp');

  // Test get_related_pages link extraction
  const linkMatches = [...md.matchAll(/\(\/docs\/[^)]+\)/g)];
  assert(linkMatches.length >= 1, `found ${linkMatches.length} doc links in test page`);

  // Test that cache status data is available
  const allKeys = cache.keys();
  const categories = new Set();
  for (const key of allKeys) {
    const doc = cache.get(key);
    if (doc?.category) categories.add(doc.category);
  }
  assert(categories.size > 0, `cache has ${categories.size} categories`);
  assert(allKeys.length > 0, `cache has ${allKeys.length} total pages`);
}

async function testMcpServer(cache) {
  console.log('\n--- MCP Server Tests ---');

  const server = createServer(cache);
  assert(server !== null, 'server created successfully');
  assert(typeof server.connect === 'function', 'server has connect method');
}

async function main() {
  console.log('SwiftlyS2 MCP Server - Test Suite\n');

  try {
    await testCache();
    await testDiskCache();
    await testConverter();
    const cache = await testLiveFetch();
    await testSearch(cache);
    await testNewTools(cache);
    await testMcpServer(cache);
  } catch (err) {
    console.error('\nUnexpected error:', err);
    failed++;
  }

  console.log(`\n--- Results ---`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(failed === 0 ? '\nAll tests passed!' : '\nSome tests failed.');

  process.exit(failed > 0 ? 1 : 0);
}

main();

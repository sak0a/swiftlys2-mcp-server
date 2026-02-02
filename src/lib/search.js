/**
 * Full-text search over cached documentation with relevance scoring.
 */
export function searchDocs(cache, query, options = {}) {
  const { category, limit = 10 } = options;
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  const results = [];

  for (const key of cache.keys()) {
    const doc = cache.get(key);
    if (!doc) continue;

    // Filter by category if specified
    if (category && !doc.category.toLowerCase().includes(category.toLowerCase())) {
      continue;
    }

    const titleLower = doc.title.toLowerCase();
    const mdLower = doc.markdown.toLowerCase();
    const fullText = `${titleLower} ${mdLower}`;

    let score = 0;

    for (const term of terms) {
      // Exact title match (highest value)
      if (titleLower === term) {
        score += 100;
      } else if (titleLower.includes(term)) {
        score += 50;
      }

      // Exact word match in content
      const wordRegex = new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi');
      const wordMatches = fullText.match(wordRegex);
      if (wordMatches) {
        score += wordMatches.length * 5;
      }

      // Partial match in content
      const partialMatches = fullText.split(term).length - 1;
      if (partialMatches > 0 && !wordMatches) {
        score += partialMatches * 2;
      }

      // Path match
      if (doc.path.toLowerCase().includes(term)) {
        score += 20;
      }
    }

    if (score > 0) {
      results.push({
        title: doc.title,
        path: doc.path,
        url: doc.url,
        category: doc.category,
        score,
        snippet: extractSnippet(doc.markdown, terms),
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

/**
 * Extract a relevant snippet around the first match.
 */
function extractSnippet(markdown, terms, contextChars = 200) {
  const lower = markdown.toLowerCase();

  let bestPos = -1;
  for (const term of terms) {
    const pos = lower.indexOf(term);
    if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
      bestPos = pos;
    }
  }

  if (bestPos === -1) {
    return markdown.slice(0, contextChars).trim() + '...';
  }

  const start = Math.max(0, bestPos - contextChars / 2);
  const end = Math.min(markdown.length, bestPos + contextChars / 2);
  let snippet = markdown.slice(start, end).trim();

  if (start > 0) snippet = '...' + snippet;
  if (end < markdown.length) snippet = snippet + '...';

  return snippet;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

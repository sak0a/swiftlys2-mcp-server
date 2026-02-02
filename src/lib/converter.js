import { JSDOM } from 'jsdom';

/**
 * Convert SwiftlyS2 docs HTML page into clean Markdown.
 */
export function htmlToMarkdown(html, url) {
  const dom = new JSDOM(html);
  const doc = dom.window.document;

  // The main content is inside <article> or the docs body area.
  // Try several selectors in priority order.
  const main =
    doc.querySelector('article') ||
    doc.querySelector('[class*="DocsBody"]') ||
    doc.querySelector('main') ||
    doc.querySelector('[role="main"]') ||
    doc.body;

  if (!main) return '';

  // Remove nav, sidebar, footer, script, style elements
  for (const tag of ['nav', 'footer', 'script', 'style', 'header']) {
    main.querySelectorAll(tag).forEach((el) => el.remove());
  }
  // Remove sidebar-like elements
  main.querySelectorAll('[class*="Sidebar"], [class*="sidebar"], [class*="TableOfContents"], [class*="toc"]').forEach((el) => el.remove());

  return nodeToMarkdown(main).trim();
}

function nodeToMarkdown(node) {
  if (node.nodeType === 3) {
    // Text node
    return node.textContent;
  }

  if (node.nodeType !== 1) return '';

  const tag = node.tagName.toLowerCase();
  const children = () =>
    Array.from(node.childNodes)
      .map(nodeToMarkdown)
      .join('');

  switch (tag) {
    case 'h1':
      return `\n# ${children().trim()}\n\n`;
    case 'h2':
      return `\n## ${children().trim()}\n\n`;
    case 'h3':
      return `\n### ${children().trim()}\n\n`;
    case 'h4':
      return `\n#### ${children().trim()}\n\n`;
    case 'h5':
      return `\n##### ${children().trim()}\n\n`;
    case 'h6':
      return `\n###### ${children().trim()}\n\n`;

    case 'p':
      return `\n${children().trim()}\n\n`;

    case 'pre': {
      const code = node.querySelector('code');
      const lang = code?.className?.match(/language-(\w+)/)?.[1] || '';
      const text = (code || node).textContent.trim();
      return `\n\`\`\`${lang}\n${text}\n\`\`\`\n\n`;
    }

    case 'code':
      // Inline code (not inside pre)
      if (node.parentElement?.tagName?.toLowerCase() !== 'pre') {
        return `\`${node.textContent}\``;
      }
      return node.textContent;

    case 'strong':
    case 'b':
      return `**${children().trim()}**`;

    case 'em':
    case 'i':
      return `*${children().trim()}*`;

    case 'a': {
      const href = node.getAttribute('href') || '';
      const text = children().trim();
      if (!text) return '';
      if (href.startsWith('#')) return text;
      return `[${text}](${href})`;
    }

    case 'ul': {
      const items = Array.from(node.children)
        .filter((c) => c.tagName?.toLowerCase() === 'li')
        .map((li) => `- ${nodeToMarkdown(li).trim()}`)
        .join('\n');
      return `\n${items}\n\n`;
    }

    case 'ol': {
      const items = Array.from(node.children)
        .filter((c) => c.tagName?.toLowerCase() === 'li')
        .map((li, i) => `${i + 1}. ${nodeToMarkdown(li).trim()}`)
        .join('\n');
      return `\n${items}\n\n`;
    }

    case 'li':
      return children();

    case 'table': {
      const rows = Array.from(node.querySelectorAll('tr'));
      if (rows.length === 0) return children();

      const toRow = (row) =>
        Array.from(row.querySelectorAll('th, td'))
          .map((cell) => nodeToMarkdown(cell).trim())
          .join(' | ');

      const headerRow = toRow(rows[0]);
      const separator = headerRow
        .split('|')
        .map(() => '---')
        .join(' | ');
      const bodyRows = rows.slice(1).map(toRow).join('\n| ');

      return `\n| ${headerRow} |\n| ${separator} |\n| ${bodyRows} |\n\n`;
    }

    case 'br':
      return '\n';

    case 'hr':
      return '\n---\n\n';

    case 'img': {
      const alt = node.getAttribute('alt') || '';
      const src = node.getAttribute('src') || '';
      return `![${alt}](${src})`;
    }

    case 'blockquote':
      return (
        '\n' +
        children()
          .trim()
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n') +
        '\n\n'
      );

    case 'div':
    case 'section':
    case 'span':
    case 'main':
    case 'article':
    case 'td':
    case 'th':
    case 'thead':
    case 'tbody':
    case 'tr':
    case 'dl':
    case 'dd':
    case 'dt':
    case 'figure':
    case 'figcaption':
      return children();

    default:
      return children();
  }
}

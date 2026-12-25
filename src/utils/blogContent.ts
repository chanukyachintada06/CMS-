import DOMPurify from 'dompurify';
import { detectLinkPlatform } from '@/lib/linkPlatforms';

const ALLOWED_BLOG_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'figure',
  'figcaption',
  'span',
  'div',
];

const ALLOWED_BLOG_ATTR = [
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'class',
  'data-font',
  'data-bullet',
  'data-platform',
  'start',
  'type',
  'draggable',
];

export function isLikelyHtml(value: string): boolean {
  return /<\/?(p|h[1-4]|ul|ol|li|blockquote|pre|code|strong|b|em|i|u|s|del|strike|a|img|div|span|br)\b[^>]*>/i.test(
    value
  );
}

export function looksLikeMarkdown(value: string): boolean {
  if (!value || !value.trim()) return false;
  const text = value.trim();
  const patterns: RegExp[] = [
    /(^|\n)\s{0,3}#{1,4}\s+\S+/, // headings
    /(^|\n)\s*```/, // fenced code block
    /(^|\n)\s*[-*]\s+\S+/, // bullet list
    /(^|\n)\s*\d+\.\s+\S+/, // ordered list
    /(^|\n)\s*>\s+\S+/, // blockquote
    /\*\*[^*\n]+\*\*/, // bold
    /~~[^~\n]+~~/, // strikethrough
    /\[[^\]\n]+\]\((?:https?:\/\/|\/)[^)\s]+\)/, // markdown link
    /`[^`\n]+`/, // inline code
  ];
  let hits = 0;
  for (const re of patterns) {
    if (re.test(text)) hits += 1;
    if (hits >= 1) return true;
  }
  return false;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMarkdownToHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g, '<img src="$2" alt="$1" />');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  return out;
}

export function markdownToBlogHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const parts: string[] = [];
  let ulItems: string[] = [];
  let olItems: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  const flushLists = () => {
    if (ulItems.length > 0) {
      parts.push(`<ul>${ulItems.map((i) => `<li>${inlineMarkdownToHtml(i)}</li>`).join('')}</ul>`);
      ulItems = [];
    }
    if (olItems.length > 0) {
      parts.push(`<ol>${olItems.map((i) => `<li>${inlineMarkdownToHtml(i)}</li>`).join('')}</ol>`);
      olItems = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      flushLists();
      if (inCode) {
        parts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
        codeLines = [];
      } else {
        inCode = true;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }
    if (!trimmed) {
      flushLists();
      continue;
    }
    if (trimmed.startsWith('# ')) {
      flushLists();
      parts.push(`<h1>${inlineMarkdownToHtml(trimmed.slice(2).trim())}</h1>`);
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushLists();
      parts.push(`<h2>${inlineMarkdownToHtml(trimmed.slice(3).trim())}</h2>`);
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushLists();
      parts.push(`<h3>${inlineMarkdownToHtml(trimmed.slice(4).trim())}</h3>`);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      flushLists();
      parts.push(`<blockquote>${inlineMarkdownToHtml(trimmed.slice(2).trim())}</blockquote>`);
      continue;
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (olItems.length > 0) flushLists();
      ulItems.push(trimmed.slice(2).trim());
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      if (ulItems.length > 0) flushLists();
      olItems.push(trimmed.replace(/^\d+\.\s+/, '').trim());
      continue;
    }
    flushLists();
    parts.push(`<p>${inlineMarkdownToHtml(trimmed)}</p>`);
  }

  if (inCode) {
    parts.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  flushLists();

  return parts.join('\n');
}

export function sanitizeBlogHtml(dirtyHtml: string): string {
  const html = isLikelyHtml(dirtyHtml) ? dirtyHtml : markdownToBlogHtml(dirtyHtml);
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ALLOWED_BLOG_TAGS,
    ALLOWED_ATTR: ALLOWED_BLOG_ATTR,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  });

  if (typeof window === 'undefined') return clean;
  const doc = new DOMParser().parseFromString(clean, 'text/html');
  doc.querySelectorAll('a').forEach((anchor) => {
    const href = anchor.getAttribute('href') || '';
    if (!/^https?:\/\/|^\/(?!\/)/i.test(href)) {
      anchor.removeAttribute('href');
    } else {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
      if (/^https?:\/\//i.test(href)) {
        const platform = detectLinkPlatform(href, anchor.getAttribute('data-platform'));
        anchor.setAttribute('data-platform', platform);
        anchor.classList.add('blog-ext-link');
      }
    }
  });
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!/^https?:\/\/|^\/media\//i.test(src)) {
      img.remove();
    } else {
      img.setAttribute('draggable', 'false');
    }
  });
  return doc.body.innerHTML;
}

export function extractPlainTextFromBlog(content: string): string {
  if (!content) return '';
  if (!isLikelyHtml(content)) return content;
  if (typeof window === 'undefined') {
    return content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(content, 'text/html');
  return (doc.body.innerText || doc.body.textContent || '').trim();
}

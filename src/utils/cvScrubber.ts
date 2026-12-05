import DOMPurify from 'dompurify';
import type { RedactionLogEntry } from '@/types/portfolio';

export interface ScrubResult {
  scrubbedHtml: string;
  redactionLog: RedactionLogEntry[];
}

const ALLOWED_HTML_TAGS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'span',
  'div',
];

const ALLOWED_HTML_ATTR = ['href', 'target', 'rel', 'class'];

export function sanitizeRichHtml(dirtyHtml: string): string {
  const clean = DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: ALLOWED_HTML_TAGS,
    ALLOWED_ATTR: ALLOWED_HTML_ATTR,
    ALLOWED_URI_REGEXP: /^https:\/\//i,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  });

  return clean;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// Matches 10-to-13 digit Indian/international phone numbers with optional +, country code, spaces, hyphens, or parentheses
const PHONE_REGEX =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,5}\)[\s.-]?|\d{2,5}[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}(?:[\s.-]?\d{2,4})?/g;
// Matches standard 6-digit Indian PIN codes (1xxxxx - 8xxxxx) or spaced 3+3 PIN codes
const PIN_CODE_REGEX = /\b[1-9]\d{2}\s?\d{3}\b/g;

function isTenToThirteenDigits(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

function scrubTextSegment(
  input: string,
  customBlocklist: string[],
  counts: {
    email: number;
    phone: number;
    pin: number;
    custom: Map<string, number>;
  }
): string {
  let output = input;

  const cleanedBlocklist = customBlocklist
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const term of cleanedBlocklist) {
    const pattern = new RegExp(escapeRegExp(term), 'gi');
    output = output.replace(pattern, () => {
      counts.custom.set(term, (counts.custom.get(term) ?? 0) + 1);
      return '[Address Redacted]';
    });
  }

  output = output.replace(EMAIL_REGEX, () => {
    counts.email += 1;
    return '[Contact via In-Site Mail]';
  });

  output = output.replace(PHONE_REGEX, (match) => {
    if (!isTenToThirteenDigits(match)) {
      return match;
    }
    counts.phone += 1;
    return '[Phone Redacted]';
  });

  output = output.replace(PIN_CODE_REGEX, (match) => {
    const digitsOnly = match.replace(/\s/g, '');
    if (digitsOnly.length !== 6) return match;
    counts.pin += 1;
    return '[PIN Redacted]';
  });

  return output;
}

export function scrubSensitiveCvInfo(
  rawHtml: string,
  customBlocklist: string[] = []
): ScrubResult {
  const counts = {
    email: 0,
    phone: 0,
    pin: 0,
    custom: new Map<string, number>(),
  };

  let processedHtml = rawHtml;

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');

    const anchors = Array.from(doc.querySelectorAll('a'));
    for (const anchor of anchors) {
      const href = (anchor.getAttribute('href') || '').trim();
      if (/^mailto:/i.test(href)) {
        counts.email += 1;
        anchor.replaceWith(doc.createTextNode('[Contact via In-Site Mail]'));
      } else if (/^tel:/i.test(href)) {
        counts.phone += 1;
        anchor.replaceWith(doc.createTextNode('[Phone Redacted]'));
      } else if (href && !/^https:\/\//i.test(href)) {
        anchor.removeAttribute('href');
      } else if (href) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
      }
    }

    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let currentNode = walker.nextNode();
    while (currentNode) {
      if (currentNode.nodeType === Node.TEXT_NODE) {
        textNodes.push(currentNode as Text);
      }
      currentNode = walker.nextNode();
    }

    for (const node of textNodes) {
      const value = node.nodeValue || '';
      if (value.trim()) {
        node.nodeValue = scrubTextSegment(value, customBlocklist, counts);
      }
    }

    processedHtml = doc.body.innerHTML;
  } else {
    processedHtml = scrubTextSegment(rawHtml, customBlocklist, counts);
  }

  const scrubbedHtml = sanitizeRichHtml(processedHtml);
  const redactionLog: RedactionLogEntry[] = [];

  if (counts.email > 0) {
    redactionLog.push({
      category: 'email',
      count: counts.email,
      replacement: '[Contact via In-Site Mail]',
      detail: `Replaced ${counts.email} email address${counts.email > 1 ? 'es' : ''}`,
    });
  }

  if (counts.phone > 0) {
    redactionLog.push({
      category: 'phone',
      count: counts.phone,
      replacement: '[Phone Redacted]',
      detail: `Redacted ${counts.phone} phone number${counts.phone > 1 ? 's' : ''} (10-13 digits)`,
    });
  }

  if (counts.pin > 0) {
    redactionLog.push({
      category: 'pin_code',
      count: counts.pin,
      replacement: '[PIN Redacted]',
      detail: `Redacted ${counts.pin} 6-digit PIN code${counts.pin > 1 ? 's' : ''}`,
    });
  }

  for (const [term, count] of counts.custom.entries()) {
    redactionLog.push({
      category: 'custom_blocklist',
      count,
      replacement: '[Address Redacted]',
      detail: `Redacted "${term}" (${count} match${count > 1 ? 'es' : ''})`,
    });
  }

  return { scrubbedHtml, redactionLog };
}

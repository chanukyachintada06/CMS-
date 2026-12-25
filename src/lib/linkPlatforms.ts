export type LinkPlatformId =
  | 'github'
  | 'linkedin'
  | 'tryhackme'
  | 'hackthebox'
  | 'springer'
  | 'doi'
  | 'youtube'
  | 'x'
  | 'orcid'
  | 'medium'
  | 'credly'
  | 'cloudflare'
  | 'live'
  | 'website';

export const LINK_PLATFORM_OPTIONS: Array<{ id: 'auto' | LinkPlatformId; label: string }> = [
  { id: 'auto', label: 'Auto-detect from URL' },
  { id: 'github', label: 'GitHub' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'tryhackme', label: 'TryHackMe' },
  { id: 'hackthebox', label: 'Hack The Box' },
  { id: 'springer', label: 'Springer' },
  { id: 'doi', label: 'DOI / Paper' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'x', label: 'X / Twitter' },
  { id: 'orcid', label: 'ORCID' },
  { id: 'medium', label: 'Medium' },
  { id: 'credly', label: 'Credly' },
  { id: 'cloudflare', label: 'Cloudflare' },
  { id: 'live', label: 'Live Demo' },
  { id: 'website', label: 'Website / Generic' },
];

const VALID_PLATFORMS = new Set<LinkPlatformId>([
  'github',
  'linkedin',
  'tryhackme',
  'hackthebox',
  'springer',
  'doi',
  'youtube',
  'x',
  'orcid',
  'medium',
  'credly',
  'cloudflare',
  'live',
  'website',
]);

export function detectLinkPlatform(
  rawUrl?: string | null,
  explicit?: string | null
): LinkPlatformId {
  const cleanExplicit = (explicit || '').trim().toLowerCase() as LinkPlatformId;
  if (cleanExplicit && VALID_PLATFORMS.has(cleanExplicit)) {
    return cleanExplicit;
  }

  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'website';

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'github.com' || host.endsWith('.github.io')) return 'github';
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
    if (host === 'tryhackme.com' || host.endsWith('.tryhackme.com')) return 'tryhackme';
    if (host.includes('hackthebox.')) return 'hackthebox';
    if (host.includes('springer.')) return 'springer';
    if (host === 'doi.org' || host.endsWith('.doi.org')) return 'doi';
    if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) {
      return 'youtube';
    }
    if (host === 'x.com' || host === 'twitter.com') return 'x';
    if (host === 'orcid.org') return 'orcid';
    if (host === 'medium.com' || host.endsWith('.medium.com')) return 'medium';
    if (host === 'credly.com' || host.endsWith('.credly.com')) return 'credly';
    if (host.includes('cloudflare.')) return 'cloudflare';
  } catch {
    return 'website';
  }

  return 'website';
}

export function getPlatformLabel(platform: LinkPlatformId): string {
  switch (platform) {
    case 'github':
      return 'GitHub';
    case 'linkedin':
      return 'LinkedIn';
    case 'tryhackme':
      return 'TryHackMe';
    case 'hackthebox':
      return 'Hack The Box';
    case 'springer':
      return 'Springer';
    case 'doi':
      return 'DOI';
    case 'youtube':
      return 'YouTube';
    case 'x':
      return 'X';
    case 'orcid':
      return 'ORCID';
    case 'medium':
      return 'Medium';
    case 'credly':
      return 'Credly';
    case 'cloudflare':
      return 'Cloudflare';
    case 'live':
      return 'Live Demo';
    default:
      return 'External Link';
  }
}

export interface PlatformSvgSpec {
  mode: 'fill' | 'stroke';
  paths: string[];
}

/**
 * Pure inline SVG geometry (viewBox="0 0 24 24") for recognized brands.
 * Falls back to the Lucide Globe icon for `live`, `website`, or unknown URLs.
 * 100% CSP-safe: no data: URIs, no external favicon fetches, no monogram chips.
 */
export function getPlatformSvgSpec(platform: LinkPlatformId): PlatformSvgSpec {
  switch (platform) {
    case 'github':
      return {
        mode: 'fill',
        paths: [
          'M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z',
        ],
      };
    case 'linkedin':
      return {
        mode: 'fill',
        paths: [
          'M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z',
        ],
      };
    case 'x':
      return {
        mode: 'fill',
        paths: [
          'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
        ],
      };
    case 'youtube':
      return {
        mode: 'fill',
        paths: [
          'M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.52 3.55 12 3.55 12 3.55s-7.52 0-9.38.51A3.02 3.02 0 0 0 .5 6.2C0 8.07 0 12 0 12s0 3.93.5 5.8a3.02 3.02 0 0 0 2.12 2.14c1.86.51 9.38.51 9.38.51s7.52 0 9.38-.51a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.8zM9.6 15.6V8.4l6.24 3.6-6.24 3.6z',
        ],
      };
    case 'orcid':
      return {
        mode: 'fill',
        paths: [
          'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8.2 7.2a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9zM7.4 10.3h1.6v6.5H7.4v-6.5zm3.3 0h2.9c2.5 0 4 1.4 4 3.25s-1.5 3.25-4 3.25h-2.9v-6.5zm1.6 1.35v3.8h1.3c1.6 0 2.4-.75 2.4-1.9s-.8-1.9-2.4-1.9h-1.3z',
        ],
      };
    case 'medium':
      return {
        mode: 'fill',
        paths: [
          'M13.54 12a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 0 1 13.6 0zM20.96 12c0 3.54-1.51 6.42-3.38 6.42s-3.38-2.88-3.38-6.42 1.52-6.42 3.38-6.42 3.38 2.88 3.38 6.42M24 12c0 3.17-.53 5.75-1.19 5.75-.66 0-1.19-2.58-1.19-5.75s.53-5.75 1.19-5.75S24 8.83 24 12z',
        ],
      };
    case 'hackthebox':
      return {
        mode: 'fill',
        paths: [
          'M11.996 1.6 2.9 6.85v10.3l9.096 5.25 9.104-5.25V6.85L11.996 1.6zm0 2.31 6.26 3.615-6.26 3.615-6.256-3.615 6.256-3.615zm-7.096 5.34 6.1 3.52v6.94l-6.1-3.52V9.25zm8.096 10.46v-6.94l6.104-3.52v6.94l-6.104 3.52z',
        ],
      };
    case 'tryhackme':
      return {
        mode: 'fill',
        paths: [
          'M17.9 10.1A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 6.5 18H18a4 4 0 0 0-.1-7.9zM9.2 13.7a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3zm5.6 0a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3zm-3.55 2.4h1.5v-1.2h-1.5v1.2z',
        ],
      };
    case 'cloudflare':
      return {
        mode: 'fill',
        paths: [
          'M16.51 17.5a3.5 3.5 0 0 0 .44-6.97A5.5 5.5 0 0 0 6.26 9.8 4 4 0 0 0 5.5 17.5h11.01zM18.9 11.4a3.1 3.1 0 0 1 2.75 4.5c-.22.42-.66.6-1.14.6h-1.18a4.9 4.9 0 0 0-.43-5.1z',
        ],
      };
    case 'springer':
      return {
        mode: 'fill',
        paths: [
          'M17.6 3.5c-1.4.2-2.7.8-3.6 1.8l-.6-.9c-.2-.3-.7-.2-.8.1l-.4 1.3c-1.8.8-3.4 2.5-3.9 4.7-.4 1.6-.1 3.1.5 4.3L6.5 18.5c-.3.5.1 1.1.6 1.1H18a1 1 0 0 0 1-1v-1.3l-2.6-2.8c1.1-1.3 1.9-3.1 1.7-5-.2-1.8-.9-3.3-.5-6zM14 9.2a.85.85 0 1 1 0 1.7.85.85 0 0 1 0-1.7z',
        ],
      };
    case 'doi':
      return {
        mode: 'fill',
        paths: [
          'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm2.4 5.2h1.9v9.6h-1.9v-.8a3.2 3.2 0 0 1-2.4 1c-2 0-3.5-1.6-3.5-3.8s1.5-3.8 3.5-3.8c.9 0 1.8.4 2.4 1V7.2zm-2.1 4c-1.1 0-1.9.8-1.9 2s.8 2 1.9 2 1.9-.8 1.9-2-.8-2-1.9-2z',
        ],
      };
    case 'credly':
      return {
        mode: 'fill',
        paths: [
          'M12 2 4 5.4v5.7c0 5.05 3.41 9.77 8 10.9 4.59-1.13 8-5.85 8-10.9V5.4L12 2zm0 4.2 1.45 2.94 3.24.47-2.35 2.29.55 3.23L12 13.6l-2.89 1.53.55-3.23-2.35-2.29 3.24-.47L12 6.2z',
        ],
      };
    default:
      // Crisp Lucide Globe icon fallback for `live`, `website`, or any unrecognized site
      return {
        mode: 'stroke',
        paths: [
          'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
          'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20',
          'M2 12h20',
        ],
      };
  }
}

export function createPlatformLogoSvgElement(
  platform: LinkPlatformId,
  className = 'blog-link-logo'
): SVGSVGElement {
  const spec = getPlatformSvgSpec(platform);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  if (spec.mode === 'fill') {
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('stroke', 'none');
  } else {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }
  for (const d of spec.paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/**
 * Prepends inline CSP-safe brand SVG marks (or Globe fallback) inside every
 * safe external anchor (`a.blog-ext-link` or `a[href^="http"]`) within a
 * sanitized rich-text container, keeping the original text hyperlink intact.
 */
export function hydrateExternalLinkLogos(container: HTMLElement | null): void {
  if (!container || typeof document === 'undefined') return;
  const anchors = container.querySelectorAll<HTMLAnchorElement>(
    'a.blog-ext-link, a[href^="http://"], a[href^="https://"]'
  );
  anchors.forEach((anchor) => {
    const href = (anchor.getAttribute('href') || '').trim();
    if (!/^https?:\/\//i.test(href)) return;
    anchor.querySelectorAll('.blog-link-logo').forEach((node) => node.remove());
    const platform = detectLinkPlatform(href, anchor.getAttribute('data-platform'));
    anchor.setAttribute('data-platform', platform);
    anchor.classList.add('blog-ext-link');
    anchor.insertBefore(createPlatformLogoSvgElement(platform), anchor.firstChild);
  });
}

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

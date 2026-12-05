const SUPABASE_PORTFOLIO_ASSET_RE =
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/portfolio-assets\/(.+)$/i;

const B2_PROXY_FN_RE =
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/b2-storage(?:\/([^?]+)|\?key=([^&]+))$/i;

export function toMaskedMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/media/')) return trimmed;
  const match = trimmed.match(SUPABASE_PORTFOLIO_ASSET_RE);
  if (match && match[1]) {
    const cleanPath = match[1].replace(/^\/+/, '');
    return `/media/${cleanPath}`;
  }
  const b2Match = trimmed.match(B2_PROXY_FN_RE);
  if (b2Match) {
    const rawKey = decodeURIComponent(b2Match[1] || b2Match[2] || '').replace(/^\/+/, '');
    if (rawKey.startsWith('blog/')) {
      return `/media/b2/${rawKey}`;
    }
  }
  return trimmed;
}

export function isMaskedMediaUrl(url?: string | null): boolean {
  return Boolean(url && url.trim().startsWith('/media/'));
}

export function isPdfAssetUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\.pdf(?:$|[?#])/i.test(url.trim());
}

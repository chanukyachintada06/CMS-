import {
  detectLinkPlatform,
  getPlatformLabel,
  getPlatformSvgSpec,
  type LinkPlatformId,
} from '@/lib/linkPlatforms';

interface PlatformLogoMarkProps {
  url?: string | null;
  platform?: LinkPlatformId | string | null;
  className?: string;
}

/**
 * Crisp inline brand SVG mark rendered beside external hyperlinks at text height.
 * Falls back to a Globe icon for `live`, `website`, or any unrecognized site.
 * 100% CSP-safe: zero external favicon requests, zero data: URIs, no monogram chips.
 */
export function PlatformLogoMark({
  url,
  platform,
  className = 'inline-block h-[1em] w-[1em] shrink-0 align-[-0.14em]',
}: PlatformLogoMarkProps) {
  const resolved = detectLinkPlatform(url, platform);
  const label = getPlatformLabel(resolved);
  const spec = getPlatformSvgSpec(resolved);

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={spec.mode === 'fill' ? 'currentColor' : 'none'}
      stroke={spec.mode === 'stroke' ? 'currentColor' : 'none'}
      strokeWidth={spec.mode === 'stroke' ? 2 : undefined}
      strokeLinecap={spec.mode === 'stroke' ? 'round' : undefined}
      strokeLinejoin={spec.mode === 'stroke' ? 'round' : undefined}
      role="img"
      aria-label={label}
    >
      {spec.paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
}

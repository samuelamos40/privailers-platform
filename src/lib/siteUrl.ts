export const CANONICAL_SITE_URL = 'https://www.privailers.com';

/**
 * Returns the canonical public origin for metadata, sitemaps, and SEO redirects.
 * Ignores accidental `.vercel.app` values in `NEXT_PUBLIC_SITE_URL`.
 */
export function getCanonicalSiteUrl(): string {
    const envUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
    if (envUrl && !envUrl.toLowerCase().includes('.vercel.app')) {
        return envUrl;
    }
    return CANONICAL_SITE_URL;
}

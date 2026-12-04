import type { MetadataRoute } from 'next';
import { getCanonicalSiteUrl } from '@/lib/siteUrl';

export default function robots(): MetadataRoute.Robots {
    const baseUrl = getCanonicalSiteUrl();

    return {
        rules: [
            {
                userAgent: '*',
                allow: ['/', '/about', '/services', '/courses', '/contact', '/register', '/login', '/privacy', '/terms', '/refund-policy'],
                disallow: ['/admin', '/admin-login', '/admin-register', '/instructor', '/student', '/classroom', '/checkout', '/api'],
            },
        ],
        sitemap: `${baseUrl}/sitemap.xml`,
    };
}

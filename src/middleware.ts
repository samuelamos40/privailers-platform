import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getCanonicalSiteUrl } from '@/lib/siteUrl';

export function middleware(request: NextRequest) {
    const host = (request.headers.get('host') || '').toLowerCase().split(':')[0];

    if (host.endsWith('.vercel.app')) {
        // Redirect production *.vercel.app requests permanently to the canonical custom domain
        if (process.env.VERCEL_ENV !== 'preview') {
            const targetUrl = new URL(
                `${request.nextUrl.pathname}${request.nextUrl.search}`,
                getCanonicalSiteUrl()
            );
            const response = NextResponse.redirect(targetUrl, 308);
            response.headers.set('X-Robots-Tag', 'noindex, nofollow');
            return response;
        }

        // Keep preview deployments unindexed
        const response = NextResponse.next();
        response.headers.set('X-Robots-Tag', 'noindex, nofollow');
        return response;
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|map|woff|woff2|ttf)).*)',
    ],
};

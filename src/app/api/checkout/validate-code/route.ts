import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { validatePromoCodeServer } from '@/lib/checkoutPromo';

export async function POST(request: Request) {
    try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!supabaseUrl || !serviceRoleKey) {
            return NextResponse.json({ valid: false, error: 'Server configuration error.' }, { status: 500 });
        }

        const body = await request.json();
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false }
        });

        const result = await validatePromoCodeServer(supabaseAdmin, {
            code: body.code || '',
            checkoutType: body.checkoutType || null,
            itemId: body.itemId || null,
            itemCourseId: body.itemCourseId || null,
            itemPrice: Number(body.itemPrice || 0)
        });

        if (!result.valid) {
            return NextResponse.json({ valid: false, error: result.error }, { status: result.status });
        }

        return NextResponse.json({
            valid: true,
            source: result.source,
            referralCode: result.referralCode,
            discountPercent: result.discountPercent
        });
    } catch (err: any) {
        return NextResponse.json({ valid: false, error: err.message || 'Validation failed.' }, { status: 500 });
    }
}

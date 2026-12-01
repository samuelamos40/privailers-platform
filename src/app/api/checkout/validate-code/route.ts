import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function POST(request: Request) {
    try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!supabaseUrl || !serviceRoleKey) {
            return NextResponse.json({ valid: false, error: 'Server configuration error.' }, { status: 500 });
        }

        const body = await request.json();
        const code = (body.code || '').trim().toUpperCase().replace(/\s/g, '');
        const checkoutType = body.checkoutType || null;
        const itemId = body.itemId || null;
        const itemCourseId = body.itemCourseId || null;
        const itemPrice = Number(body.itemPrice || 0);

        if (!code) {
            return NextResponse.json({ valid: false, error: 'Please enter a referral or coupon code.' }, { status: 400 });
        }

        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false }
        });

        // 1. Check active ambassadors
        const { data: amb } = await supabaseAdmin
            .from('ambassadors')
            .select('id, referral_code, discount_value, cohort_id, course_id, is_active')
            .eq('referral_code', code)
            .eq('is_active', true)
            .maybeSingle();

        if (amb) {
            if (amb.cohort_id && !(checkoutType === 'cohort' && itemId === amb.cohort_id)) {
                const { data: tc } = await supabaseAdmin.from('cohorts').select('name').eq('id', amb.cohort_id).maybeSingle();
                return NextResponse.json({
                    valid: false,
                    error: `This code is only valid for the ${tc?.name || 'assigned'} cohort.`
                }, { status: 400 });
            }

            const matchesCourse =
                (checkoutType === 'course' && itemId === amb.course_id) ||
                (checkoutType === 'cohort' && itemCourseId === amb.course_id);
            if (amb.course_id && !matchesCourse) {
                const { data: tcr } = await supabaseAdmin.from('courses').select('title').eq('id', amb.course_id).maybeSingle();
                return NextResponse.json({
                    valid: false,
                    error: `This code is only valid for ${tcr?.title || 'the assigned course'}.`
                }, { status: 400 });
            }

            return NextResponse.json({
                valid: true,
                source: 'ambassador',
                referralCode: amb.referral_code,
                discountPercent: parseFloat(amb.discount_value || 0)
            });
        }

        // 2. Fallback: check admin coupons table
        const { data: coupon } = await supabaseAdmin
            .from('coupons')
            .select('*')
            .eq('code', code)
            .eq('is_active', true)
            .maybeSingle();

        if (!coupon) {
            return NextResponse.json({
                valid: false,
                error: 'Invalid or expired code. Please check and try again.'
            }, { status: 404 });
        }

        if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
            return NextResponse.json({
                valid: false,
                error: 'This coupon code has expired.'
            }, { status: 400 });
        }

        const matchesCouponCourse =
            (checkoutType === 'course' && itemId === coupon.course_id) ||
            (checkoutType === 'cohort' && itemCourseId === coupon.course_id);
        if (coupon.course_id && !matchesCouponCourse) {
            return NextResponse.json({
                valid: false,
                error: 'This coupon code is not valid for this program.'
            }, { status: 400 });
        }

        const pct = coupon.discount_type === 'percentage'
            ? parseFloat(coupon.discount_value || 0)
            : (itemPrice > 0 ? Math.min(100, (parseFloat(coupon.discount_value || 0) / itemPrice) * 100) : 0);

        return NextResponse.json({
            valid: true,
            source: 'coupon',
            referralCode: coupon.code,
            discountPercent: pct
        });
    } catch (err: any) {
        return NextResponse.json({ valid: false, error: err.message || 'Validation failed.' }, { status: 500 });
    }
}

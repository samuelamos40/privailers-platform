import type { SupabaseClient } from '@supabase/supabase-js';

export type PromoValidationResult =
    | {
          valid: true;
          source: 'ambassador' | 'coupon';
          referralCode: string;
          discountPercent: number;
          couponId?: string;
      }
    | {
          valid: false;
          status: number;
          error: string;
      };

interface ValidatePromoParams {
    code: string;
    checkoutType: string | null;
    itemId: string | null;
    itemCourseId: string | null;
    itemPrice: number;
}

/**
 * Validates an ambassador referral code or admin coupon server-side,
 * enforcing active status, expiration, and optional cohort/course restrictions.
 */
export async function validatePromoCodeServer(
    supabaseAdmin: SupabaseClient,
    params: ValidatePromoParams
): Promise<PromoValidationResult> {
    const code = (params.code || '').trim().toUpperCase().replace(/\s/g, '');
    const { checkoutType, itemId, itemCourseId, itemPrice } = params;

    if (!code) {
        return { valid: false, status: 400, error: 'Please enter a referral or coupon code.' };
    }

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
            return {
                valid: false,
                status: 400,
                error: `This code is only valid for the ${tc?.name || 'assigned'} cohort.`
            };
        }

        const matchesCourse =
            (checkoutType === 'course' && itemId === amb.course_id) ||
            (checkoutType === 'cohort' && itemCourseId === amb.course_id);
        if (amb.course_id && !matchesCourse) {
            const { data: tcr } = await supabaseAdmin.from('courses').select('title').eq('id', amb.course_id).maybeSingle();
            return {
                valid: false,
                status: 400,
                error: `This code is only valid for ${tcr?.title || 'the assigned course'}.`
            };
        }

        return {
            valid: true,
            source: 'ambassador',
            referralCode: amb.referral_code,
            discountPercent: parseFloat(amb.discount_value || 0)
        };
    }

    // 2. Fallback: check admin coupons table
    const { data: coupon } = await supabaseAdmin
        .from('coupons')
        .select('*')
        .eq('code', code)
        .eq('is_active', true)
        .maybeSingle();

    if (!coupon) {
        return {
            valid: false,
            status: 404,
            error: 'Invalid or expired code. Please check and try again.'
        };
    }

    if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
        return {
            valid: false,
            status: 400,
            error: 'This coupon code has expired.'
        };
    }

    const matchesCouponCourse =
        (checkoutType === 'course' && itemId === coupon.course_id) ||
        (checkoutType === 'cohort' && itemCourseId === coupon.course_id);
    if (coupon.course_id && !matchesCouponCourse) {
        return {
            valid: false,
            status: 400,
            error: 'This coupon code is not valid for this program.'
        };
    }

    const pct =
        coupon.discount_type === 'percentage'
            ? parseFloat(coupon.discount_value || 0)
            : itemPrice > 0
              ? Math.min(100, (parseFloat(coupon.discount_value || 0) / itemPrice) * 100)
              : 0;

    return {
        valid: true,
        source: 'coupon',
        referralCode: coupon.code,
        discountPercent: pct,
        couponId: coupon.id
    };
}

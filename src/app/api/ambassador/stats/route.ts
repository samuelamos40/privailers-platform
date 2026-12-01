import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function maskEmail(email?: string | null) {
    if (!email || !email.includes('@')) return 'Student';
    const [local, domain] = email.split('@');
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
}

export async function POST(request: Request) {
    try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!supabaseUrl || !serviceRoleKey) {
            return NextResponse.json({ error: 'Server configuration error.' }, { status: 500 });
        }

        const body = await request.json();
        const code = (body.code || '').trim().toUpperCase().replace(/\s/g, '');
        const email = (body.email || '').trim().toLowerCase();

        if (!code) {
            return NextResponse.json({ error: 'Please enter your ambassador referral code.' }, { status: 400 });
        }

        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false }
        });

        const { data: ambassador, error: ambErr } = await supabaseAdmin
            .from('ambassadors')
            .select('id, full_name, email, referral_code, commission_rate, discount_value, cohort_id, course_id, is_active, created_at')
            .eq('referral_code', code)
            .maybeSingle();

        if (ambErr) {
            return NextResponse.json({ error: ambErr.message }, { status: 400 });
        }

        if (!ambassador) {
            return NextResponse.json({ error: 'No ambassador found with that referral code.' }, { status: 404 });
        }

        // If the ambassador record has an email configured, require matching email verification
        if (ambassador.email && ambassador.email.trim() !== '') {
            if (!email) {
                return NextResponse.json({
                    requiresEmail: true,
                    error: 'Please enter the email address registered with this ambassador code.'
                }, { status: 401 });
            }
            if (ambassador.email.trim().toLowerCase() !== email) {
                return NextResponse.json({
                    requiresEmail: true,
                    error: 'Email does not match the registered email for this referral code.'
                }, { status: 403 });
            }
        }

        const { data: referrals, error: refErr } = await supabaseAdmin
            .from('referrals')
            .select('*')
            .eq('ambassador_id', ambassador.id)
            .order('created_at', { ascending: false });

        if (refErr) {
            return NextResponse.json({ error: refErr.message }, { status: 400 });
        }

        const rows = referrals || [];
        const userIds = Array.from(new Set(rows.map((r: any) => r.referred_user_id).filter(Boolean)));
        const courseIds = Array.from(new Set(rows.map((r: any) => r.course_id).filter(Boolean)));
        const cohortIds = Array.from(new Set(rows.map((r: any) => r.cohort_id).filter(Boolean)));

        const [usersRes, coursesRes, cohortsRes] = await Promise.all([
            userIds.length > 0 ? supabaseAdmin.from('users').select('id, full_name').in('id', userIds) : Promise.resolve({ data: [] }),
            courseIds.length > 0 ? supabaseAdmin.from('courses').select('id, title').in('id', courseIds) : Promise.resolve({ data: [] }),
            cohortIds.length > 0 ? supabaseAdmin.from('cohorts').select('id, name').in('id', cohortIds) : Promise.resolve({ data: [] })
        ]);

        const userMap = new Map((usersRes.data || []).map((u: any) => [u.id, u.full_name]));
        const courseMap = new Map((coursesRes.data || []).map((c: any) => [c.id, c.title]));
        const cohortMap = new Map((cohortsRes.data || []).map((c: any) => [c.id, c.name]));

        const formattedReferrals = rows.map((r: any) => ({
            id: r.id,
            created_at: r.created_at,
            student_name: userMap.get(r.referred_user_id) || 'Registered Student',
            student_email_masked: maskEmail(r.referred_email),
            program_name: cohortMap.get(r.cohort_id) || courseMap.get(r.course_id) || 'Academy Program',
            amount_paid: parseFloat(r.amount_paid || 0),
            commission_amount: parseFloat(r.commission_amount || 0),
            commission_paid: Boolean(r.commission_paid)
        }));

        const totalReferrals = formattedReferrals.length;
        const totalRevenue = formattedReferrals.reduce((s, r) => s + r.amount_paid, 0);
        const totalCommission = formattedReferrals.reduce((s, r) => s + r.commission_amount, 0);
        const paidCommission = formattedReferrals.filter(r => r.commission_paid).reduce((s, r) => s + r.commission_amount, 0);
        const unpaidCommission = formattedReferrals.filter(r => !r.commission_paid).reduce((s, r) => s + r.commission_amount, 0);

        let validFor = 'All Courses & Cohorts';
        if (ambassador.cohort_id) {
            const { data: tc } = await supabaseAdmin.from('cohorts').select('name').eq('id', ambassador.cohort_id).maybeSingle();
            validFor = tc?.name ? `Cohort: ${tc.name}` : 'Specific Cohort';
        } else if (ambassador.course_id) {
            const { data: tcr } = await supabaseAdmin.from('courses').select('title').eq('id', ambassador.course_id).maybeSingle();
            validFor = tcr?.title ? `Course: ${tcr.title}` : 'Specific Course';
        }

        return NextResponse.json({
            ambassador: {
                full_name: ambassador.full_name,
                referral_code: ambassador.referral_code,
                commission_rate: parseFloat(ambassador.commission_rate || 0),
                discount_value: parseFloat(ambassador.discount_value || 0),
                cohort_id: ambassador.cohort_id || null,
                course_id: ambassador.course_id || null,
                valid_for: validFor,
                is_active: ambassador.is_active
            },
            stats: {
                totalReferrals,
                totalRevenue,
                totalCommission,
                paidCommission,
                unpaidCommission
            },
            referrals: formattedReferrals
        });
    } catch (err: any) {
        return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
    }
}

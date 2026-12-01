import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { getPaymentReceiptEmail } from '@/lib/emailTemplates';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const resend = new Resend(process.env.RESEND_API_KEY || 're_123_dummy_build_key');

export async function POST(req: Request) {
    try {
        const body = await req.json();
        const { reference, courseId, userId, cohortId, studentEmail: bodyEmail, studentName: bodyName, referralCode } = body;

        if (!reference || !userId) {
            return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
        }

        // Verify with Paystack
        let isSuccess = false;
        let amountPaid = 0;
        let customerEmail = '';

        if (process.env.PAYSTACK_SECRET_KEY?.includes('mock_paystack')) {
            console.log("Mock Paystack Verification Passed for ref:", reference);
            isSuccess = true;
            amountPaid = 50000;
        } else {
            const paystackResponse = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
                },
            });

            const paystackData = await paystackResponse.json();
            if (paystackData.status && paystackData.data.status === 'success') {
                isSuccess = true;
                // Paystack returns amount in kobo (1 NGN = 100 kobo)
                amountPaid = (paystackData.data.amount || 0) / 100;
                customerEmail = paystackData.data.customer?.email || '';
            }
        }

        if (isSuccess) {
            // Ensure user record exists in public.users before creating foreign-key linked enrollment
            const { data: existingProfile } = await supabase
                .from('users')
                .select('id, full_name, email')
                .eq('id', userId)
                .maybeSingle();

            if (!existingProfile && (bodyEmail || customerEmail)) {
                await supabase.from('users').upsert([{
                    id: userId,
                    email: bodyEmail || customerEmail,
                    full_name: bodyName || 'Student',
                    role: 'student'
                }], { onConflict: 'id', ignoreDuplicates: true });
            }

            // Check if enrollment exists (pending)
            const { data: existing } = await supabase
                .from('enrollments')
                .select('*')
                .eq('user_id', userId)
                .match(cohortId ? { cohort_id: cohortId } : { course_id: courseId })
                .maybeSingle();

            if (existing) {
                await supabase.from('enrollments').update({ status: 'active' }).eq('id', existing.id);
            } else {
                await supabase.from('enrollments').insert([{
                    user_id: userId,
                    course_id: courseId || null,
                    cohort_id: cohortId || null,
                    status: 'active',
                    progress: 0
                }]);
            }

            // Record ambassador referral atomically on verified payment
            const cleanRefCode = (referralCode || '').trim().toUpperCase();
            if (cleanRefCode && amountPaid > 0) {
                try {
                    const { data: amb } = await supabase
                        .from('ambassadors')
                        .select('*')
                        .eq('referral_code', cleanRefCode)
                        .eq('is_active', true)
                        .maybeSingle();

                    if (amb) {
                        const cohortMatches = !amb.cohort_id || amb.cohort_id === cohortId;
                        const courseMatches = !amb.course_id || amb.course_id === courseId;
                        if (cohortMatches && courseMatches) {
                            const commissionAmount = Math.round(amountPaid * (parseFloat(amb.commission_rate || 0) / 100));
                            await supabase.from('referrals').insert([{
                                ambassador_id: amb.id,
                                referred_user_id: userId,
                                referred_email: bodyEmail || customerEmail || '',
                                course_id: courseId || null,
                                cohort_id: cohortId || null,
                                amount_paid: amountPaid,
                                commission_amount: commissionAmount,
                                commission_paid: false
                            }]);

                            await supabase.from('ambassadors').update({
                                total_referrals: (amb.total_referrals || 0) + 1,
                                total_earned: parseFloat(amb.total_earned || 0) + commissionAmount
                            }).eq('id', amb.id);
                        }
                    }
                } catch (refErr) {
                    console.error("Non-blocking referral logging error:", refErr);
                }
            }

            // Attempt to send branded payment receipt email asynchronously
            try {
                // Fetch student and course metadata
                const { data: userProfile } = await supabase
                    .from('users')
                    .select('full_name, email')
                    .eq('id', userId)
                    .single();

                const studentEmail = userProfile?.email || customerEmail;
                const studentName = userProfile?.full_name || 'Valued Student';

                let itemName = 'Data Analytics Program';
                if (courseId) {
                    const { data: c } = await supabase.from('courses').select('title, price').eq('id', courseId).single();
                    if (c?.title) {
                        itemName = c.title;
                        if (!amountPaid && c.price) amountPaid = c.price;
                    }
                } else if (cohortId) {
                    const { data: co } = await supabase.from('cohorts').select('name').eq('id', cohortId).single();
                    if (co?.name) itemName = co.name;
                }

                if (studentEmail) {
                    const fromAddress = process.env.EMAIL_FROM || 'Privailers Academy <info@privailers.com>';
                    const emailTemplate = getPaymentReceiptEmail({
                        studentName,
                        courseName: itemName,
                        amountPaid: amountPaid || 0,
                        reference,
                        classroomUrl: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://www.privailers.com'}/student/courses`,
                        whatsappGroupUrl: cohortId ? 'https://chat.whatsapp.com/Ihon2APJRQ20rEOEuK99mJ?s=cl&p=a&iam=2' : undefined
                    });

                    await resend.emails.send({
                        from: fromAddress,
                        to: [studentEmail],
                        subject: emailTemplate.subject,
                        html: emailTemplate.html,
                    });
                }
            } catch (emailErr) {
                // Fail gracefully so email delivery issues never interrupt enrollment activation
                console.error("Non-blocking receipt email dispatch error:", emailErr);
            }

            return NextResponse.json({ success: true });
        } else {
            return NextResponse.json({ error: 'Payment verification failed' }, { status: 400 });
        }

    } catch (error: any) {
        console.error("Checkout verification error:", error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

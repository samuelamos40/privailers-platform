import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { getPaymentReceiptEmail, getCourseEnrollmentEmail, DEFAULT_WHATSAPP_GROUP_URL } from '@/lib/emailTemplates';
import { validatePromoCodeServer } from '@/lib/checkoutPromo';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const resend = new Resend(process.env.RESEND_API_KEY || 're_123_dummy_build_key');

export async function POST(req: Request) {
    try {
        const body = await req.json();
        const { reference, courseId, userId, cohortId, studentEmail: bodyEmail, studentName: bodyName, pendingPassword, referralCode, isFreeCheckout } = body;

        if ((!reference && !isFreeCheckout) || (!userId && !bodyEmail)) {
            return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
        }

        // Verify payment via Paystack, or verify server-side that a 100% promo/free item genuinely totals ₦0
        let isSuccess = false;
        let amountPaid = 0;
        let customerEmail = '';

        if (isFreeCheckout || (typeof reference === 'string' && reference.startsWith('FREE_'))) {
            let dbPrice = 0;
            let resolvedCourseIdForPromo = courseId || null;

            if (cohortId) {
                const { data: coh } = await supabase.from('cohorts').select('price, course_id').eq('id', cohortId).maybeSingle();
                dbPrice = Number(coh?.price || 0);
                if (!resolvedCourseIdForPromo && coh?.course_id) {
                    resolvedCourseIdForPromo = coh.course_id;
                }
            } else if (courseId) {
                const { data: crs } = await supabase.from('courses').select('price').eq('id', courseId).maybeSingle();
                dbPrice = Number(crs?.price || 0);
            } else {
                return NextResponse.json({ error: 'Invalid enrollment target' }, { status: 400 });
            }

            if (dbPrice <= 0) {
                isSuccess = true;
                amountPaid = 0;
            } else if (referralCode) {
                const promoResult = await validatePromoCodeServer(supabase, {
                    code: referralCode,
                    checkoutType: cohortId ? 'cohort' : 'course',
                    itemId: cohortId || courseId,
                    itemCourseId: cohortId ? resolvedCourseIdForPromo : null,
                    itemPrice: dbPrice
                });

                if (!promoResult.valid) {
                    return NextResponse.json({ error: promoResult.error }, { status: 400 });
                }

                const discountAmount = Math.round(dbPrice * (promoResult.discountPercent / 100));
                if (dbPrice - discountAmount <= 0) {
                    isSuccess = true;
                    amountPaid = 0;
                } else {
                    return NextResponse.json({ error: 'This enrollment still has a balance due and requires payment.' }, { status: 400 });
                }
            } else {
                return NextResponse.json({ error: 'This enrollment requires payment.' }, { status: 400 });
            }
        } else if (process.env.PAYSTACK_SECRET_KEY?.includes('mock_paystack')) {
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
            // Resolve or create the student account ONLY after Paystack payment is confirmed
            let resolvedUserId = userId;
            const resolvedEmail = (bodyEmail || customerEmail || '').trim().toLowerCase();

            if (!resolvedUserId && resolvedEmail) {
                if (pendingPassword) {
                    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
                        email: resolvedEmail,
                        password: pendingPassword,
                        email_confirm: true,
                        user_metadata: {
                            full_name: bodyName || 'Student',
                            role: 'student'
                        }
                    });
                    if (!createErr && created?.user?.id) {
                        resolvedUserId = created.user.id;
                    }
                }
                if (!resolvedUserId) {
                    const { data: existingUsers } = await supabase.auth.admin.listUsers({ perPage: 1000 });
                    const matched = existingUsers?.users?.find((u: any) => (u.email || '').toLowerCase() === resolvedEmail);
                    if (matched?.id) {
                        resolvedUserId = matched.id;
                    }
                }
            }

            if (!resolvedUserId) {
                return NextResponse.json({ error: 'Could not resolve or create student account after payment.' }, { status: 400 });
            }

            // Ensure user record exists in public.users before creating foreign-key linked enrollment
            const { data: existingProfile } = await supabase
                .from('users')
                .select('id, full_name, email')
                .eq('id', resolvedUserId)
                .maybeSingle();

            if (!existingProfile && resolvedEmail) {
                await supabase.from('users').upsert([{
                    id: resolvedUserId,
                    email: resolvedEmail,
                    full_name: bodyName || 'Student',
                    role: 'student'
                }], { onConflict: 'id', ignoreDuplicates: true });
            }

            // Check if enrollment exists (pending)
            const { data: existing } = await supabase
                .from('enrollments')
                .select('*')
                .eq('user_id', resolvedUserId)
                .match(cohortId ? { cohort_id: cohortId } : { course_id: courseId })
                .maybeSingle();

            if (existing) {
                await supabase.from('enrollments').update({ status: 'active' }).eq('id', existing.id);
            } else {
                await supabase.from('enrollments').insert([{
                    user_id: resolvedUserId,
                    course_id: courseId || null,
                    cohort_id: cohortId || null,
                    status: 'active',
                    progress: 0
                }]);
            }

            // Record ambassador referral atomically on verified enrollment
            const cleanRefCode = (referralCode || '').trim().toUpperCase();
            if (cleanRefCode) {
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
                                referred_user_id: resolvedUserId,
                                referred_email: resolvedEmail,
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
                    .eq('id', resolvedUserId)
                    .maybeSingle();

                const studentEmail = userProfile?.email || resolvedEmail || customerEmail;
                const studentName = userProfile?.full_name || bodyName || 'Valued Student';

                let itemName = 'Data Analytics Program';
                if (courseId) {
                    const { data: c } = await supabase.from('courses').select('title, price').eq('id', courseId).maybeSingle();
                    if (c?.title) {
                        itemName = c.title;
                        if (!amountPaid && !isFreeCheckout && c.price) amountPaid = c.price;
                    }
                } else if (cohortId) {
                    const { data: co } = await supabase.from('cohorts').select('name').eq('id', cohortId).maybeSingle();
                    if (co?.name) itemName = co.name;
                }

                if (studentEmail) {
                    const fromAddress = process.env.EMAIL_FROM || 'Privailers Academy <info@privailers.com>';
                    const classroomUrl = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://www.privailers.com'}/student/courses`;
                    const emailTemplate = amountPaid > 0
                        ? getPaymentReceiptEmail({
                            studentName,
                            courseName: itemName,
                            amountPaid,
                            reference: reference || `FREE_${Date.now()}`,
                            classroomUrl,
                            whatsappGroupUrl: DEFAULT_WHATSAPP_GROUP_URL
                        })
                        : getCourseEnrollmentEmail({
                            studentName,
                            courseName: itemName,
                            classroomUrl,
                            whatsappGroupUrl: DEFAULT_WHATSAPP_GROUP_URL
                        });

                    const { error: sendError } = await resend.emails.send({
                        from: fromAddress,
                        to: [studentEmail],
                        subject: emailTemplate.subject,
                        html: emailTemplate.html,
                    });
                    if (sendError) {
                        console.error("Resend receipt email error:", sendError);
                    }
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

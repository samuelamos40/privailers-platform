"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/layout/Navbar";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { usePaystackPayment } from "react-paystack";

export default function CheckoutClient() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [item, setItem] = useState<any>(null);
    const [user, setUser] = useState<any>(null);
    const [type, setType] = useState<string | null>(null);

    // Ambassador / Promo Code
    const [promoCode, setPromoCode] = useState(searchParams.get('ref') || '');
    const [promoStatus, setPromoStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
    const [promoError, setPromoError] = useState('');
    const [ambassador, setAmbassador] = useState<any>(null);
    const [discountPercent, setDiscountPercent] = useState(0);

    useEffect(() => {
        const fetchItem = async () => {
            const checkoutType = searchParams.get('type');
            const id = searchParams.get('id');
            setType(checkoutType);

            if (!id) {
                router.push('/');
                return;
            }

            const paramUid = searchParams.get('uid');
            const paramEmail = searchParams.get('email');
            const paramName = searchParams.get('name');

            let pendingReg: any = null;
            try {
                const rawPending = sessionStorage.getItem('privailers_pending_registration');
                if (rawPending) pendingReg = JSON.parse(rawPending);
            } catch {}

            const { data: { user: sessionUser } } = await supabase.auth.getUser();
            if (pendingReg?.email && pendingReg?.password) {
                setUser({
                    id: null,
                    email: pendingReg.email,
                    full_name: pendingReg.fullName || 'Student',
                    pendingPassword: pendingReg.password
                });
            } else if (paramUid && paramEmail) {
                setUser({
                    id: paramUid,
                    email: paramEmail,
                    full_name: paramName || sessionUser?.user_metadata?.full_name || 'Student'
                });
            } else if (sessionUser) {
                setUser({
                    id: sessionUser.id,
                    email: sessionUser.email,
                    full_name: sessionUser.user_metadata?.full_name || ''
                });
            } else {
                const currentUrl = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/checkout';
                router.push(`/login?redirectTo=${encodeURIComponent(currentUrl)}`);
                return;
            }

            let fetchedItem: any = null;
            let fetchError;
            if (checkoutType === 'cohort') {
                const { data, error } = await supabase.from('cohorts').select('*, course:courses(title)').eq('id', id).single();
                fetchedItem = data;
                setItem(data);
                fetchError = error;
            } else {
                const { data, error } = await supabase.from('courses').select('*').eq('id', id).single();
                fetchedItem = data;
                setItem(data);
                fetchError = error;
            }

            if (fetchError || !fetchedItem) {
                // handle error
            }
            setLoading(false);

            // Auto-apply ref code from URL
            const refCode = searchParams.get('ref');
            if (refCode) {
                applyPromoCode(refCode, { checkoutType, id, fetchedItem });
            }
        };
        fetchItem();
    }, [searchParams]);

    const applyPromoCode = async (code?: string, ctx?: { checkoutType: string | null; id: string | null; fetchedItem: any }) => {
        const codeToCheck = (code || promoCode).trim().toUpperCase();
        if (!codeToCheck) return;

        setPromoStatus('checking');
        setPromoError('');

        let { data, error } = await supabase
            .from('ambassadors')
            .select('*, course:courses(title), cohort:cohorts(name)')
            .eq('referral_code', codeToCheck)
            .eq('is_active', true)
            .single();

        if (error && error.message?.includes('relationship')) {
            const fb = await supabase
                .from('ambassadors')
                .select('*')
                .eq('referral_code', codeToCheck)
                .eq('is_active', true)
                .single();
            data = fb.data;
            error = fb.error;
        }

        if (error || !data) {
            // Also check standard admin coupons table
            const { data: coupon } = await supabase
                .from('coupons')
                .select('*')
                .eq('code', codeToCheck)
                .eq('is_active', true)
                .maybeSingle();

            if (!coupon) {
                setPromoStatus('invalid');
                setPromoError('Invalid or expired code. Please check and try again.');
                setAmbassador(null);
                setDiscountPercent(0);
                return;
            }

            if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
                setPromoStatus('invalid');
                setPromoError('This coupon code has expired.');
                setAmbassador(null);
                setDiscountPercent(0);
                return;
            }

            const activeTypeC = ctx ? ctx.checkoutType : type;
            const activeIdC = ctx ? ctx.id : searchParams.get('id');
            const activeItemC = ctx ? ctx.fetchedItem : item;
            if (coupon.course_id && !((activeTypeC === 'course' && activeIdC === coupon.course_id) || (activeTypeC === 'cohort' && activeItemC?.course_id === coupon.course_id))) {
                setPromoStatus('invalid');
                setPromoError('This coupon code is not valid for this program.');
                setAmbassador(null);
                setDiscountPercent(0);
                return;
            }

            const origPrice = Number(activeItemC?.price || 0);
            const pct = coupon.discount_type === 'percentage'
                ? parseFloat(coupon.discount_value || 0)
                : (origPrice > 0 ? Math.min(100, (parseFloat(coupon.discount_value || 0) / origPrice) * 100) : 0);
            setPromoStatus('valid');
            setAmbassador(null);
            setDiscountPercent(pct);
            return;
        }

        const activeType = ctx ? ctx.checkoutType : type;
        const activeId = ctx ? ctx.id : searchParams.get('id');
        const activeItem = ctx ? ctx.fetchedItem : item;

        // Enforce optional cohort/course restriction
        if (data.cohort_id && !(activeType === 'cohort' && activeId === data.cohort_id)) {
            setPromoStatus('invalid');
            setPromoError(`This code is only valid for the ${data.cohort?.name || 'assigned'} cohort.`);
            setAmbassador(null);
            setDiscountPercent(0);
            return;
        }

        const matchesCourse =
            (activeType === 'course' && activeId === data.course_id) ||
            (activeType === 'cohort' && activeItem?.course_id === data.course_id);
        if (data.course_id && !matchesCourse) {
            setPromoStatus('invalid');
            setPromoError(`This code is only valid for ${data.course?.title || 'the assigned course'}.`);
            setAmbassador(null);
            setDiscountPercent(0);
            return;
        }

        setPromoStatus('valid');
        setAmbassador(data);
        setDiscountPercent(parseFloat(data.discount_value || 0));
    };

    const removePromo = () => {
        setPromoCode('');
        setPromoStatus('idle');
        setPromoError('');
        setAmbassador(null);
        setDiscountPercent(0);
    };

    const originalPrice = item?.price || 0;
    const discountAmount = Math.round(originalPrice * (discountPercent / 100));
    const finalPrice = originalPrice - discountAmount;

    const config = {
        reference: `PS_${new Date().getTime()}`,
        email: user?.email || "",
        amount: Math.round(finalPrice * 100),
        publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || "pk_live_4aa6c110ab8627130647a1328f3cbb9c212897f9",
        channels: ['card', 'bank', 'ussd', 'qr', 'mobile_money']
    };

    const initializePayment = usePaystackPayment(config as any);

    const handleSuccess = async (reference: any) => {
        // 1. Verify payment, enroll & record ambassador referral on server
        const res = await fetch('/api/checkout/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                reference: reference.reference || reference.transaction,
                courseId: type === 'cohort' ? item.course_id : item.id,
                cohortId: type === 'cohort' ? item.id : null,
                userId: user.id || null,
                studentEmail: user.email,
                studentName: user.full_name,
                pendingPassword: user.pendingPassword || null,
                referralCode: ambassador ? ambassador.referral_code : (promoStatus === 'valid' ? promoCode.trim().toUpperCase() : null)
            })
        });

        const data = await res.json();

        if (data.success) {
            try {
                if (user.pendingPassword && user.email) {
                    sessionStorage.removeItem('privailers_pending_registration');
                    await supabase.auth.signInWithPassword({
                        email: user.email,
                        password: user.pendingPassword
                    });
                }
            } catch {}

            alert("Payment successful! Welcome to the classroom 🎓");
            if (type === 'cohort') {
                if (item.course_id) {
                    window.location.href = `/student/courses/${item.course_id}?cohortId=${item.id}`;
                } else {
                    window.location.href = `/student/courses/${item.id}`;
                }
            } else {
                window.location.href = `/student/courses/${item.id}`;
            }
        } else {
            alert("Payment verification failed: " + data.error);
        }
    };

    if (loading) return <div style={{ padding: '8rem', textAlign: 'center' }}>Initializing Secure Checkout...</div>;

    if (!item) return <div style={{ padding: '8rem', textAlign: 'center' }}>Error: Item not found.</div>;

    return (
        <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc' }}>
            <Navbar />
            <div className="container" style={{ maxWidth: '600px', margin: '4rem auto', padding: '0 1rem' }}>
                <Card padding="lg">
                    <h1 style={{ fontSize: '1.75rem', fontWeight: 800, marginBottom: '0.25rem' }}>Secure Checkout</h1>
                    <p style={{ color: '#64748b', marginBottom: '1.25rem' }}>Complete your enrollment for the mentored batch.</p>

                    {/* Enrolling Student Banner */}
                    {user && (
                        <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '0.75rem 1rem', borderRadius: '0.75rem', marginBottom: '1.25rem', fontSize: '0.85rem', color: '#1e3a8a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <div>
                                👤 Enrolling Account: <strong>{user.full_name ? `${user.full_name} (${user.email})` : user.email}</strong>
                            </div>
                        </div>
                    )}

                    {/* Order Summary */}
                    <div style={{ backgroundColor: '#f1f5f9', padding: '1.5rem', borderRadius: '1rem', marginBottom: '1.5rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontWeight: 700, fontSize: '1.1rem' }}>{item.name || item.title}</div>
                                <div style={{ fontSize: '0.85rem', color: '#475569' }}>{type === 'cohort' ? 'Instructor-Led Batch' : 'Self-Paced Course'}</div>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                                {discountPercent > 0 ? (
                                    <>
                                        <div style={{ fontSize: '0.85rem', color: '#94a3b8', textDecoration: 'line-through' }}>₦{originalPrice.toLocaleString()}</div>
                                        <div style={{ fontWeight: 800, fontSize: '1.25rem', color: '#059669' }}>₦{finalPrice.toLocaleString()}</div>
                                    </>
                                ) : (
                                    <div style={{ fontWeight: 800, fontSize: '1.25rem' }}>₦{originalPrice.toLocaleString()}</div>
                                )}
                            </div>
                        </div>
                        {discountPercent > 0 && (
                            <div style={{ marginTop: '0.75rem', padding: '0.5rem 0.75rem', backgroundColor: '#dcfce7', borderRadius: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.85rem', color: '#166534', fontWeight: 600 }}>
                                    🎉 {discountPercent}% discount applied — You save ₦{discountAmount.toLocaleString()}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Promo Code Section */}
                    <div style={{ marginBottom: '1.5rem', padding: '1rem', border: '1px dashed #cbd5e1', borderRadius: '0.75rem', backgroundColor: '#fafbfc' }}>
                        <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '0.5rem' }}>
                            🎟️ Have a referral or promo code?
                        </label>
                        {promoStatus === 'valid' ? (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', backgroundColor: '#f0fdf4', borderRadius: '0.5rem', border: '1px solid #bbf7d0' }}>
                                <div>
                                    <span style={{ fontWeight: 700, color: '#166534', letterSpacing: '1px' }}>{promoCode.toUpperCase()}</span>
                                    <span style={{ fontSize: '0.8rem', color: '#059669', marginLeft: '0.5rem' }}>✓ Applied ({discountPercent}% off)</span>
                                </div>
                                <button onClick={removePromo} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>Remove</button>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                <input
                                    type="text"
                                    value={promoCode}
                                    onChange={e => { setPromoCode(e.target.value.toUpperCase()); setPromoStatus('idle'); }}
                                    placeholder="Enter code (e.g. DAVE20)"
                                    style={{ flex: 1, padding: '0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}
                                />
                                <Button variant="outline" onClick={() => applyPromoCode()} disabled={!promoCode.trim() || promoStatus === 'checking'}>
                                    {promoStatus === 'checking' ? '...' : 'Apply'}
                                </Button>
                            </div>
                        )}
                        {promoStatus === 'invalid' && (
                            <p style={{ fontSize: '0.8rem', color: '#ef4444', marginTop: '0.5rem', fontWeight: 500 }}>
                                {promoError || 'Invalid or expired code. Please check and try again.'}
                            </p>
                        )}
                    </div>

                    {/* Pay Button */}
                    <div style={{ display: 'grid', gap: '1rem' }}>
                        <Button 
                            variant="primary" 
                            size="lg" 
                            style={{ width: '100%', justifyContent: 'center', height: '60px', fontSize: '1.1rem', fontWeight: 700 }}
                            onClick={() => initializePayment({ onSuccess: handleSuccess, onClose: () => {} })}
                        >
                            Pay ₦{finalPrice.toLocaleString()} Now
                        </Button>
                        <p style={{ textAlign: 'center', fontSize: '0.75rem', color: '#94a3b8' }}>
                            Secured by Paystack. Card, Bank, and USSD supported.
                        </p>
                    </div>
                </Card>
            </div>
        </div>
    );
}

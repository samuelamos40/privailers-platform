"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Navbar from "@/components/layout/Navbar";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

function AmbassadorPortalContent() {
    const searchParams = useSearchParams();
    const initialCode = (searchParams.get('code') || '').toUpperCase();

    const [code, setCode] = useState(initialCode);
    const [email, setEmail] = useState('');
    const [needsEmail, setNeedsEmail] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [infoNotice, setInfoNotice] = useState('');
    const [copied, setCopied] = useState(false);
    const [portalData, setPortalData] = useState<any>(null);

    const fetchPortal = async (lookupCode: string, lookupEmail: string, isAutoLoad = false) => {
        if (!lookupCode.trim()) return;
        setLoading(true);
        setError('');
        setInfoNotice('');
        try {
            const res = await fetch('/api/ambassador/stats', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: lookupCode, email: lookupEmail })
            });
            const data = await res.json();
            if (!res.ok) {
                if (data.requiresEmail) setNeedsEmail(true);
                if (isAutoLoad && data.requiresEmail) {
                    setInfoNotice(`Enter your registered ambassador email to unlock the ${lookupCode.toUpperCase()} dashboard.`);
                } else {
                    setError(data.error || 'Could not load ambassador stats.');
                }
                setPortalData(null);
            } else {
                setPortalData(data);
            }
        } catch (err: any) {
            setError(err.message || 'Network error.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (initialCode) {
            fetchPortal(initialCode, '', true);
        }
    }, [initialCode]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        fetchPortal(code, email);
    };

    const copyReferralLink = () => {
        if (!portalData?.ambassador?.referral_code) return;
        const a = portalData.ambassador;
        const url = a.cohort_id
            ? `${window.location.origin}/register?cohortId=${a.cohort_id}&ref=${a.referral_code}`
            : a.course_id
                ? `${window.location.origin}/courses/${a.course_id}?ref=${a.referral_code}`
                : `${window.location.origin}/register?ref=${a.referral_code}`;
        navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc' }}>
            <Navbar />
            <div className="container" style={{ maxWidth: '1000px', margin: '0 auto', padding: '3rem 1rem 5rem' }}>
                <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
                    <span style={{
                        display: 'inline-block',
                        padding: '0.3rem 0.9rem',
                        borderRadius: '99px',
                        backgroundColor: 'rgba(0, 168, 156, 0.12)',
                        color: '#00877d',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        marginBottom: '0.75rem'
                    }}>
                        Ambassador Transparency Portal
                    </span>
                    <h1 style={{ fontSize: 'clamp(1.75rem, 4vw, 2.5rem)', fontWeight: 800, color: '#061e48', margin: '0 0 0.5rem 0' }}>
                        Track Your Referrals &amp; Commissions
                    </h1>
                    <p style={{ color: '#64748b', fontSize: '1rem', margin: 0 }}>
                        Enter your ambassador referral code to view live student signups, discounts applied, and payout status.
                    </p>
                </div>

                {!portalData ? (
                    <Card padding="lg" style={{ maxWidth: '460px', margin: '0 auto' }}>
                        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            <Input
                                label="Ambassador Referral Code"
                                placeholder="e.g. DAVE20"
                                value={code}
                                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
                                required
                            />
                            {(needsEmail || email.length > 0) && (
                                <Input
                                    label="Registered Ambassador Email"
                                    type="email"
                                    placeholder="you@example.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required={needsEmail}
                                />
                            )}
                            {infoNotice && (
                                <div style={{ padding: '0.75rem', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', borderRadius: '0.5rem', fontSize: '0.875rem' }}>
                                    {infoNotice}
                                </div>
                            )}
                            {error && (
                                <div style={{ padding: '0.75rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '0.5rem', fontSize: '0.875rem' }}>
                                    {error}
                                </div>
                            )}
                            <Button type="submit" variant="primary" size="lg" disabled={loading} style={{ width: '100%', justifyContent: 'center' }}>
                                {loading ? 'Checking...' : 'View My Ambassador Dashboard →'}
                            </Button>
                        </form>
                    </Card>
                ) : (
                    <div>
                        {/* Header & Share Link */}
                        <Card style={{ marginBottom: '1.5rem', borderLeft: '6px solid #00a89c' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                                <div>
                                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                                        Welcome, Ambassador
                                    </div>
                                    <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#061e48', margin: '0.2rem 0' }}>
                                        {portalData.ambassador.full_name}
                                    </h2>
                                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.85rem', marginTop: '0.4rem' }}>
                                        <span style={{ backgroundColor: '#faf5ff', color: '#7c3aed', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '0.4rem' }}>
                                            Code: {portalData.ambassador.referral_code}
                                        </span>
                                        <span style={{ backgroundColor: '#eff6ff', color: '#2563eb', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '0.4rem' }}>
                                            Your Cut: {portalData.ambassador.commission_rate}%
                                        </span>
                                        <span style={{ backgroundColor: '#f0fdf4', color: '#059669', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '0.4rem' }}>
                                            Student Discount: {portalData.ambassador.discount_value}% Off
                                        </span>
                                        <span style={{ backgroundColor: '#e0f2fe', color: '#0369a1', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '0.4rem' }}>
                                            Valid For: {portalData.ambassador.valid_for || 'All Courses & Cohorts'}
                                        </span>
                                        <span style={{
                                            backgroundColor: portalData.ambassador.is_active ? '#dcfce7' : '#fee2e2',
                                            color: portalData.ambassador.is_active ? '#166534' : '#991b1b',
                                            fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '0.4rem'
                                        }}>
                                            {portalData.ambassador.is_active ? 'ACTIVE' : 'INACTIVE'}
                                        </span>
                                    </div>
                                </div>

                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                    <Button variant="primary" size="sm" onClick={copyReferralLink}>
                                        {copied ? '✓ Referral Link Copied!' : '📋 Copy Student Invite Link'}
                                    </Button>
                                    <Button variant="outline" size="sm" onClick={() => { setPortalData(null); setEmail(''); setNeedsEmail(false); }}>
                                        Switch Code
                                    </Button>
                                </div>
                            </div>
                        </Card>

                        {/* Stats Summary */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '1rem', marginBottom: '2rem' }}>
                            <Card style={{ textAlign: 'center', padding: '1.25rem' }}>
                                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#7c3aed' }}>{portalData.stats.totalReferrals}</div>
                                <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Students Referred</div>
                            </Card>
                            <Card style={{ textAlign: 'center', padding: '1.25rem' }}>
                                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#061e48' }}>₦{portalData.stats.totalRevenue.toLocaleString()}</div>
                                <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Total Sales Generated</div>
                            </Card>
                            <Card style={{ textAlign: 'center', padding: '1.25rem' }}>
                                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#059669' }}>₦{portalData.stats.totalCommission.toLocaleString()}</div>
                                <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Total Commission Earned</div>
                            </Card>
                            <Card style={{ textAlign: 'center', padding: '1.25rem', border: portalData.stats.unpaidCommission > 0 ? '2px solid #f59e0b' : undefined }}>
                                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#d97706' }}>₦{portalData.stats.unpaidCommission.toLocaleString()}</div>
                                <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>Pending Payout (Paid: ₦{portalData.stats.paidCommission.toLocaleString()})</div>
                            </Card>
                        </div>

                        {/* Referrals Table */}
                        <Card padding="none">
                            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#061e48' }}>
                                    Students Who Used Your Code ({portalData.referrals.length})
                                </h3>
                                <Button variant="ghost" size="sm" onClick={() => fetchPortal(portalData.ambassador.referral_code, email)}>
                                    ↻ Refresh
                                </Button>
                            </div>
                            {portalData.referrals.length === 0 ? (
                                <div style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8' }}>
                                    No students have used your referral code yet. Share your invite link to get started!
                                </div>
                            ) : (
                                <div className="table-container">
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                                        <thead>
                                            <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left', backgroundColor: '#f8fafc' }}>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Date</th>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Student</th>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Program / Cohort</th>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Paid</th>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Your Cut</th>
                                                <th style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>Payout Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {portalData.referrals.map((r: any) => (
                                                <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                                    <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>
                                                        {new Date(r.created_at).toLocaleDateString()}
                                                    </td>
                                                    <td style={{ padding: '0.85rem 1rem' }}>
                                                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{r.student_name}</div>
                                                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.student_email_masked}</div>
                                                    </td>
                                                    <td style={{ padding: '0.85rem 1rem', color: '#334155', fontWeight: 500 }}>
                                                        {r.program_name}
                                                    </td>
                                                    <td style={{ padding: '0.85rem 1rem', fontWeight: 600, color: '#059669' }}>
                                                        ₦{r.amount_paid.toLocaleString()}
                                                    </td>
                                                    <td style={{ padding: '0.85rem 1rem', fontWeight: 700, color: '#d97706' }}>
                                                        ₦{r.commission_amount.toLocaleString()}
                                                    </td>
                                                    <td style={{ padding: '0.85rem 1rem' }}>
                                                        <span style={{
                                                            fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '1rem',
                                                            backgroundColor: r.commission_paid ? '#dcfce7' : '#fef3c7',
                                                            color: r.commission_paid ? '#166534' : '#92400e'
                                                        }}>
                                                            {r.commission_paid ? '✓ PAID' : '⏳ PENDING'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </Card>
                    </div>
                )}
            </div>
        </div>
    );
}

export default function AmbassadorPortalPage() {
    return (
        <Suspense fallback={<div style={{ padding: '4rem', textAlign: 'center' }}>Loading Ambassador Portal...</div>}>
            <AmbassadorPortalContent />
        </Suspense>
    );
}

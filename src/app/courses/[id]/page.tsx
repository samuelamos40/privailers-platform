"use client";

import { useEffect, useState, use } from "react";
import { supabase } from "@/lib/supabase";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Button from "@/components/ui/Button";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import LoginModal from "@/components/ui/LoginModal";
import WhatsAppFloat from "@/components/ui/WhatsAppFloat";

export default function CourseDetailsPage({ params }: { params: Promise<{ id: string }> }) {
    const { user } = useAuth();
    const resolvedParams = use(params);
    const courseId = resolvedParams.id;
    
    const [course, setCourse] = useState<any>(null);
    const [modules, setModules] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
    const [refCode, setRefCode] = useState('');
    const [discountPercent, setDiscountPercent] = useState(0);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const paramRef = new URLSearchParams(window.location.search).get('ref');
            if (paramRef) setRefCode(paramRef.toUpperCase());
        }
    }, []);

    useEffect(() => {
        const coursePrice = Number(course?.price || 0);
        if (!refCode || !course?.id || course?.tier !== 'paid' || coursePrice <= 0) {
            setDiscountPercent(0);
            return;
        }
        let cancelled = false;
        fetch('/api/checkout/validate-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                code: refCode,
                checkoutType: 'course',
                itemId: course.id,
                itemCourseId: null,
                itemPrice: coursePrice
            })
        })
            .then(r => r.json())
            .then(data => {
                if (!cancelled && data?.valid) {
                    setDiscountPercent(Number(data.discountPercent || 0));
                } else if (!cancelled) {
                    setDiscountPercent(0);
                }
            })
            .catch(() => {
                if (!cancelled) setDiscountPercent(0);
            });
        return () => { cancelled = true; };
    }, [refCode, course?.id, course?.tier, course?.price]);

    const rawCoursePrice = Number(course?.price || 0);
    const finalCoursePrice = Math.max(0, rawCoursePrice - Math.round(rawCoursePrice * (discountPercent / 100)));

    useEffect(() => {
        let isMounted = true;
        const fetchCourseData = async () => {
            try {
                // Parallel fetch for 2x faster load times
                const [courseRes, moduleRes] = await Promise.all([
                    supabase
                        .from('courses')
                        .select('id, title, description, price, tier, instructor_id, published')
                        .eq('id', courseId)
                        .single(),
                    supabase
                        .from('modules')
                        .select('id, title, order')
                        .eq('course_id', courseId)
                        .order('order', { ascending: true })
                ]);
                    
                if (courseError(courseRes.error)) throw courseRes.error;
                if (isMounted) {
                    setCourse(courseRes.data);
                    setModules(moduleRes.data || []);
                }
            } catch (err) {
                console.error("Error fetching course details:", err);
                if (isMounted) setCourse(null);
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        function courseError(err: any) {
            return err && err.code !== 'PGRST116' ? err : null;
        }

        fetchCourseData();
        return () => { isMounted = false; };
    }, [courseId]);


    if (loading) return <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--primary-blue)' }}><Navbar /><div style={{ padding: '8rem 2rem', textAlign: 'center', flex: 1, color: 'var(--accent-teal)', fontSize: '1.25rem', fontWeight: 600 }}>Loading premium course content...</div><Footer /></div>;
    if (!course) return <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--primary-blue)' }}><Navbar /><div style={{ padding: '8rem 2rem', textAlign: 'center', flex: 1, color: '#cbd5e1', fontSize: '1.25rem' }}>Course not found. (ID mismatch or deleted)</div><Footer /></div>;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: '#f8fafc' }}>
            <Navbar />
            
            {/* Header / Hero */}
            <header style={{ 
                background: 'radial-gradient(circle at top right, #0a2e6b 0%, #061e48 100%)', 
                color: 'white', 
                padding: 'clamp(3rem, 6vw, 6rem) 1rem 3rem',
                borderBottom: '4px solid var(--accent-teal)'
            }}>
                <div className="container" style={{ maxWidth: '1000px', margin: '0 auto' }}>
                    <div style={{ marginBottom: '1.5rem', display: 'flex', gap: '0.5rem' }}>
                        <span style={{
                            fontSize: '0.875rem', fontWeight: 600,
                            padding: '0.25rem 0.75rem', borderRadius: '4px',
                            backgroundColor: course.tier === 'paid' ? 'rgba(245, 158, 11, 0.2)' : 'rgba(0, 168, 156, 0.2)',
                            color: course.tier === 'paid' ? '#fcd34d' : '#86efac'
                        }}>
                            {course.tier === 'paid' ? 'PREMIUM COURSE' : 'FREE COURSE'}
                        </span>
                    </div>
                    <h1 style={{ fontSize: 'clamp(2rem, 5vw, 3.5rem)', fontWeight: 800, marginBottom: '1.5rem', lineHeight: 1.15, wordBreak: 'break-word' }}>
                        {course.title}
                    </h1>
                    <p style={{ fontSize: '1.15rem', color: '#cbd5e1', maxWidth: '800px', lineHeight: 1.6, marginBottom: '2.5rem' }}>
                        {course.description}
                    </p>
                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        {user ? (
                            <Link href={course.tier === 'paid' ? `/checkout?type=course&id=${course.id}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ''}` : `/student/courses/${course.id}`}>
                                <Button variant="accent" size="lg" style={{ fontWeight: 700, padding: '1rem 2.5rem', fontSize: '1.1rem', boxShadow: '0 10px 15px -3px rgba(0, 168, 156, 0.3)' }}>
                                    {course.tier === 'paid'
                                        ? (discountPercent > 0
                                            ? `Enroll for ₦${finalCoursePrice.toLocaleString()} (${discountPercent}% Off)`
                                            : `Enroll for ₦${course.price?.toLocaleString() || '0'}`)
                                        : 'Enroll for Free'}
                                </Button>
                            </Link>
                        ) : (
                            <Button 
                                onClick={() => setIsLoginModalOpen(true)}
                                variant="accent" 
                                size="lg" 
                                style={{ fontWeight: 700, padding: '1rem 2.5rem', fontSize: '1.1rem', boxShadow: '0 10px 15px -3px rgba(0, 168, 156, 0.3)' }}
                            >
                                {course.tier === 'paid'
                                    ? (discountPercent > 0
                                        ? `Enroll for ₦${finalCoursePrice.toLocaleString()} (${discountPercent}% Off)`
                                        : `Enroll for ₦${course.price?.toLocaleString() || '0'}`)
                                    : 'Enroll for Free'}
                            </Button>
                        )}
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="container" style={{ maxWidth: '1000px', margin: '0 auto', padding: 'clamp(2rem, 4vw, 4rem) 1rem', flex: 1 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '2.5rem' }}>
                    
                    {/* Left Column: Curriculum */}
                    <div style={{ flex: 2 }}>
                        <h2 style={{ fontSize: '2rem', fontWeight: 700, color: '#1e293b', marginBottom: '2rem' }}>
                            Course Curriculum
                        </h2>
                        
                        {modules.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                {modules.map((mod, index) => (
                                    <div key={mod.id} style={{ 
                                        backgroundColor: 'white', 
                                        padding: '1.5rem', 
                                        borderRadius: '0.75rem',
                                        border: '1px solid #e2e8f0',
                                        display: 'flex',
                                        gap: '1.5rem',
                                        alignItems: 'flex-start'
                                    }}>
                                        <div style={{ 
                                            width: '40px', height: '40px', 
                                            backgroundColor: '#f1f5f9', 
                                            color: '#64748b',
                                            borderRadius: '50%',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            fontWeight: 700, flexShrink: 0
                                        }}>
                                            {index + 1}
                                        </div>
                                        <div>
                                            <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: '#334155', marginBottom: '0.5rem' }}>
                                                {mod.title}
                                            </h3>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p style={{ color: '#64748b', fontStyle: 'italic' }}>Curriculum is still being updated for this course.</p>
                        )}
                    </div>

                    {/* Right Column: Key Details */}
                    <div style={{ flex: 1 }}>
                        <div style={{ 
                            backgroundColor: 'white', 
                            padding: '2rem', 
                            borderRadius: '1rem',
                            border: '1px solid #e2e8f0',
                            position: 'sticky',
                            top: '2rem'
                        }}>
                            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#1e293b', marginBottom: '1.5rem' }}>
                                Course Features
                            </h3>
                            <ul style={{ listStyle: 'none', padding: 0, margin: 0, color: '#475569', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                <li style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <span style={{ fontSize: '1.25rem' }}>📹</span> High-quality video lessons
                                </li>
                                <li style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <span style={{ fontSize: '1.25rem' }}>💻</span> Hands-on projects
                                </li>
                                <li style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <span style={{ fontSize: '1.25rem' }}>📱</span> Access on mobile and desktop
                                </li>
                                <li style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <span style={{ fontSize: '1.25rem' }}>🏆</span> Certificate of completion
                                </li>
                            </ul>
                            
                            <hr style={{ margin: '2rem 0', borderColor: '#e2e8f0' }} />
                            
                            <div style={{ fontWeight: 700, fontSize: '2rem', color: '#0f172a', marginBottom: '1rem', textAlign: 'center' }}>
                                {course.tier === 'paid' ? (
                                    discountPercent > 0 ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem' }}>
                                            <div style={{ fontSize: '1rem', color: '#94a3b8', textDecoration: 'line-through', fontWeight: 500 }}>
                                                ₦{rawCoursePrice.toLocaleString()}
                                            </div>
                                            <div style={{ color: '#059669' }}>
                                                ₦{finalCoursePrice.toLocaleString()}
                                            </div>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 700, backgroundColor: '#dcfce7', color: '#166534', padding: '0.2rem 0.65rem', borderRadius: '9999px' }}>
                                                🎟️ {discountPercent}% Off ({refCode})
                                            </span>
                                        </div>
                                    ) : (
                                        `₦${course.price?.toLocaleString() || '0'}`
                                    )
                                ) : 'Free'}
                            </div>
                            
                            {user ? (
                                <Link href={course.tier === 'paid' ? `/checkout?type=course&id=${course.id}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ''}` : `/student/courses/${course.id}`} style={{ display: 'block' }}>
                                    <Button variant="primary" style={{ width: '100%', justifyContent: 'center', padding: '1rem', fontSize: '1.1rem' }}>
                                        {course.tier === 'paid' ? 'Proceed to Payment' : 'Start Learning'}
                                    </Button>
                                </Link>
                            ) : (
                                <Button 
                                    onClick={() => setIsLoginModalOpen(true)}
                                    variant="primary" 
                                    style={{ width: '100%', justifyContent: 'center', padding: '1rem', fontSize: '1.1rem' }}
                                >
                                    {course.tier === 'paid' ? 'Proceed to Payment' : 'Start Learning'}
                                </Button>
                            )}
                        </div>
                    </div>

                </div>
            </main>

            <WhatsAppFloat />
            <Footer />

            <LoginModal 
                isOpen={isLoginModalOpen} 
                onClose={() => setIsLoginModalOpen(false)}
                redirectAfterAuth={
                    course?.tier === 'paid' 
                        ? `/checkout?type=course&id=${course.id}${refCode ? `&ref=${encodeURIComponent(refCode)}` : ''}` 
                        : `/student/courses/${course.id}`
                }
            />
        </div>
    );
}

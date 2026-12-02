"use client";

import { useEffect, useState, use } from "react";
import { usePaystackPayment } from 'react-paystack';
import { supabase } from "@/lib/supabase";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import Certificate from "@/components/ui/Certificate";
import CommentsSection from "@/components/ui/CommentsSection";
import Input from "@/components/ui/Input";
import { DEFAULT_WHATSAPP_GROUP_URL, getCourseEnrollmentEmail, sendClientEmail } from "@/lib/emailTemplates";

export default function CoursePlayerPage({ params }: { params: Promise<{ id: string }> }) {
    const { user } = useAuth();
    const router = useRouter();
    const resolvedParams = use(params);
    const searchParams = useSearchParams();
    const courseId = resolvedParams.id;
    const targetCohortId = searchParams.get('cohortId');

    // --- STATE MANAGEMENT ---

    // Course Data
    const [course, setCourse] = useState<any>(null);
    const [modules, setModules] = useState<any[]>([]);
    const [projects, setProjects] = useState<any[]>([]);
    const [submissions, setSubmissions] = useState<any[]>([]);
    const [activeModuleIndex, setActiveModuleIndex] = useState(0);
    const [enrollment, setEnrollment] = useState<any>(null);
    const [availableCohorts, setAvailableCohorts] = useState<any[]>([]);
    const [cohortClasses, setCohortClasses] = useState<any[]>([]);
    const [courseLiveClasses, setCourseLiveClasses] = useState<any[]>([]);
    const [cohortAnnouncements, setCohortAnnouncements] = useState<any[]>([]);
    const [targetCohort, setTargetCohort] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    // Access & Progress
    const [hasAccess, setHasAccess] = useState(false);
    const [completedModuleIds, setCompletedModuleIds] = useState<Set<string>>(new Set());
    const [showCertificate, setShowCertificate] = useState(false);
    const [userProfile, setUserProfile] = useState<any>(null);

    // UI State
    const [isPlaying, setIsPlaying] = useState(false);
    const [couponCode, setCouponCode] = useState('');
    const [appliedCoupon, setAppliedCoupon] = useState<any>(null);
    const [couponError, setCouponError] = useState('');

    // --- EFFECTS ---

    useEffect(() => {
        if (user) {
            fetchData();
        }
    }, [courseId, user]);

    // Reset video state when changing modules
    useEffect(() => {
        setIsPlaying(false);
    }, [activeModuleIndex]);

    // --- DATA FETCHING ---

    const fetchData = async () => {
        setLoading(true);

        let actualCourseId = courseId;
        let actualCourseData: any = null;

        // 1. Try to fetch Course Details directly
        if (courseId && courseId !== 'standalone' && courseId !== 'undefined') {
            const { data: courseData } = await supabase
                .from('courses')
                .select('*')
                .eq('id', courseId)
                .maybeSingle();
            
            if (courseData) {
                actualCourseData = courseData;
            }
        }

        // If not found by courseId, check if courseId is actually a cohort ID or if targetCohortId is provided
        const cohortLookupId = actualCourseData ? targetCohortId : (targetCohortId || courseId);
        if (cohortLookupId && cohortLookupId !== 'standalone' && cohortLookupId !== 'undefined') {
            const { data: tCohort } = await supabase
                .from('cohorts')
                .select('*, course:courses(*), instructor:users(full_name)')
                .eq('id', cohortLookupId)
                .maybeSingle();

            if (tCohort) {
                setTargetCohort(tCohort);
                if (!actualCourseData) {
                    if (tCohort.course) {
                        actualCourseData = tCohort.course;
                        actualCourseId = tCohort.course.id;
                    } else {
                        // The cohort is a live-only batch (no pre-recorded course video modules)
                        actualCourseData = {
                            id: tCohort.id,
                            title: tCohort.name,
                            description: `Live Mentored Batch for ${tCohort.name}. Attend live virtual classes, download materials, and complete assignments.`,
                            tier: 'cohort',
                            price: tCohort.price || 0,
                            isCohortOnly: true
                        };
                    }
                }
            }
        }

        setCourse(actualCourseData);

        // 2. Fetch Modules for the resolved course
        let moduleData: any[] = [];
        if (actualCourseId && actualCourseId !== 'standalone' && actualCourseId !== 'undefined') {
            const { data: mData } = await supabase
                .from('modules')
                .select('*')
                .eq('course_id', actualCourseId)
                .order('order', { ascending: true });
            moduleData = mData || [];
        }
        setModules(moduleData);

        // 3. Fetch Projects (linked to course OR cohort)
        let projectData: any[] = [];
        const hasCourse = actualCourseId && actualCourseId !== 'standalone' && actualCourseId !== 'undefined';
        const hasCohort = cohortLookupId && cohortLookupId !== 'standalone' && cohortLookupId !== 'undefined';
        if (hasCourse || hasCohort) {
            let projQuery = supabase.from('projects').select('*');
            if (hasCourse && hasCohort) {
                projQuery = projQuery.or(`course_id.eq.${actualCourseId},cohort_id.eq.${cohortLookupId}`);
            } else if (hasCourse) {
                projQuery = projQuery.eq('course_id', actualCourseId);
            } else if (hasCohort) {
                projQuery = projQuery.eq('cohort_id', cohortLookupId);
            }
            const { data: pData, error: pErr } = await projQuery;
            if (!pErr && pData) {
                projectData = pData;
            } else if (hasCourse) {
                const { data: fallback } = await supabase.from('projects').select('*').eq('course_id', actualCourseId);
                projectData = fallback || [];
            }
        }
        setProjects(projectData);

        // 3.5 Fetch Submissions
        if (user && projectData.length > 0) {
            const { data: submissionData } = await supabase
                .from('project_submissions')
                .select('*')
                .eq('user_id', user.id)
                .in('project_id', projectData.map((p: any) => p.id));
            setSubmissions(submissionData || []);
        } else {
            setSubmissions([]);
        }

        // 4. Fetch Enrollment & Access
        let enrollmentData = null;
        if (user) {
            // Check by course_id or cohort_id
            let enrollQuery = supabase
                .from('enrollments')
                .select('*')
                .eq('user_id', user.id);

            if (actualCourseId && cohortLookupId) {
                enrollQuery = enrollQuery.or(`course_id.eq.${actualCourseId},cohort_id.eq.${cohortLookupId}`);
            } else if (actualCourseId) {
                enrollQuery = enrollQuery.eq('course_id', actualCourseId);
            } else if (cohortLookupId) {
                enrollQuery = enrollQuery.eq('cohort_id', cohortLookupId);
            }

            const { data: eData } = await enrollQuery.maybeSingle();
            enrollmentData = eData;
        }

        setEnrollment(enrollmentData);

        // Fetch User Profile for Real Name & Role
        let fetchedProfile = null;
        if (user) {
            const { data } = await supabase
                .from('users')
                .select('full_name, role')
                .eq('id', user.id)
                .maybeSingle();
            fetchedProfile = data;
            setUserProfile(data);
        }

        // 5. Fetch Module Progress
        if (user && moduleData.length > 0) {
            const { data: progressData } = await supabase
                .from('module_progress')
                .select('module_id')
                .eq('user_id', user.id)
                .eq('completed', true)
                .in('module_id', moduleData.map((m: any) => m.id));

            const completedSet = new Set((progressData || []).map((p: any) => p.module_id));
            setCompletedModuleIds(completedSet);
        } else {
            setCompletedModuleIds(new Set());
        }

        // Determine Access (Admins bypass enrollment)
        const isAdmin = fetchedProfile?.role === 'admin' || (user as any)?.user_metadata?.role === 'admin';
        const canAccess = isAdmin || (enrollmentData && enrollmentData.status === 'active');
        setHasAccess(!!canAccess);

        // 6. Fetch Available Cohorts for this course
        if (actualCourseId && actualCourseId !== 'standalone' && actualCourseId !== 'undefined') {
            const { data: cohortData } = await supabase
                .from('cohorts')
                .select('*')
                .eq('course_id', actualCourseId)
                .eq('status', 'open');
            setAvailableCohorts(cohortData || []);
        }

        // 7. If in a cohort, fetch classroom data
        const activeCohortId = enrollmentData?.cohort_id || (targetCohort?.id);
        if (activeCohortId) {
            const { data: cClasses } = await supabase
                .from('cohort_classes')
                .select('*')
                .eq('cohort_id', activeCohortId)
                .order('scheduled_at', { ascending: true });
            
            const { data: cAnn } = await supabase
                .from('cohort_announcements')
                .select('*')
                .eq('cohort_id', activeCohortId)
                .order('created_at', { ascending: false });
            
            setCohortClasses(cClasses || []);
            setCohortAnnouncements(cAnn || []);
        }

        // 8. Fetch Course-Specific Live Classes (for self-paced & cohort students)
        if (actualCourseId && actualCourseId !== 'standalone' && actualCourseId !== 'undefined') {
            const { data: liveData } = await supabase
                .from('live_classes')
                .select('*')
                .eq('course_id', actualCourseId)
                .in('status', ['scheduled', 'ongoing', 'live', 'completed'])
                .order('scheduled_at', { ascending: true });
            setCourseLiveClasses(liveData || []);
        }

        setLoading(false);
    };

    // --- HANDLERS ---

    const handleMarkComplete = async () => {
        if (!user || !activeModule) return;

        try {
            // 1. Mark Module as Complete in DB
            const { error: progressError } = await supabase
                .from('module_progress')
                .upsert({
                    user_id: user.id,
                    module_id: activeModule.id,
                    completed: true,
                    completed_at: new Date().toISOString()
                }, { onConflict: 'user_id, module_id' });

            if (progressError) throw progressError;

            // 2. Update Local State
            const newCompletedSet = new Set(completedModuleIds);
            newCompletedSet.add(activeModule.id);
            setCompletedModuleIds(newCompletedSet);

            // 3. Recalculate Overall Progress
            const completedCount = newCompletedSet.size;
            const totalCount = modules.length;
            const newPercentage = Math.round((completedCount / totalCount) * 100);

            // 4. Update Enrollment Progress
            await supabase
                .from('enrollments')
                .update({
                    progress: newPercentage,
                    last_accessed: new Date().toISOString()
                })
                .eq('user_id', user.id)
                .eq('course_id', courseId);

            // Refresh enrollment data locally
            setEnrollment((prev: any) => ({ ...prev, progress: newPercentage }));

        } catch (e: any) {
            alert("Error saving progress: " + e.message);
        }
    };

    const notifyEnrollmentConfirmed = async (enrolledTitle: string, cohortQueryId?: string | null) => {
        if (!user?.email || !course) return;
        const emailContent = getCourseEnrollmentEmail({
            studentName: userProfile?.full_name || user.full_name || 'Student',
            courseName: enrolledTitle,
            classroomUrl: `${window.location.origin}/student/courses/${course.id}${cohortQueryId ? `?cohortId=${cohortQueryId}` : ''}`,
            whatsappGroupUrl: DEFAULT_WHATSAPP_GROUP_URL
        });
        await sendClientEmail({
            to: user.email,
            subject: emailContent.subject,
            html: emailContent.html
        });
    };

    const handleEnroll = async () => {
        if (!user || !course) return;

        const requiredPrice = Number(targetCohort?.price || course.price || 0);
        if (requiredPrice > 0 || course.tier === 'paid') {
            router.push(`/checkout?type=${targetCohort || course.isCohortOnly ? 'cohort' : 'course'}&id=${targetCohort?.id || course.id}`);
            return;
        }

        try {
            const { error } = await supabase
                .from('enrollments')
                .insert([{
                    user_id: user.id,
                    course_id: course.isCohortOnly ? null : course.id,
                    cohort_id: targetCohort?.id || (course.isCohortOnly ? course.id : null),
                    status: 'active',
                    progress: 0
                }]);

            if (error) throw error;
            await notifyEnrollmentConfirmed(course.title || targetCohort?.name || 'Course', targetCohort?.id);
            await fetchData();
            alert("Successfully enrolled!");
        } catch (e: any) {
            alert("Error enrolling: " + e.message);
        }
    };

    const [pendingCohort, setPendingCohort] = useState<any>(null);

    const handleMigrateToCohort = async (cohort: any) => {
        if (!user || !course) return;

        // Calculate price
        const cohortPrice = parseFloat(cohort.price || course.price || "0");
        
        // If they already have an enrollment, calculate the upgrade fee
        const userPricePaid = enrollment ? parseFloat(course.price || "0") : 0;
        const currentUpgradeFee = Math.max(0, cohortPrice - userPricePaid);

        if (currentUpgradeFee > 0) {
            if (!enrollment) {
                router.push(`/checkout?type=cohort&id=${cohort.id}`);
                return;
            }
            setPendingCohort(cohort);
            // The payment trigger is in an effect watching pendingCohort
        } else {
            // Free or already covered
            try {
                if (enrollment) {
                    await supabase
                        .from('enrollments')
                        .update({ cohort_id: cohort.id, status: 'active' })
                        .eq('id', enrollment.id);
                } else {
                    await supabase
                        .from('enrollments')
                        .insert([{
                            user_id: user.id,
                            course_id: course.id,
                            cohort_id: cohort.id,
                            status: 'active',
                            progress: 0
                        }]);
                }
                await notifyEnrollmentConfirmed(cohort.name || course.title || 'Live Batch', cohort.id);
                alert("Successfully joined the batch!");
                fetchData();
            } catch (e: any) {
                alert("Error joining batch: " + e.message);
            }
        }
    };

    const handleApplyCoupon = async () => {
        setCouponError('');
        if (!couponCode) return;

        const { data, error } = await supabase
            .from('coupons')
            .select('*')
            .eq('code', couponCode.toUpperCase())
            .eq('is_active', true)
            .single();

        if (error || !data) {
            setCouponError('Invalid or expired coupon code.');
            setAppliedCoupon(null);
            return;
        }

        // Check date
        if (data.expires_at && new Date(data.expires_at) < new Date()) {
            setCouponError('This coupon has expired.');
            return;
        }

        // Check uses
        if (data.used_count >= data.max_uses) {
            setCouponError('This coupon has reached its maximum usage.');
            return;
        }

        setAppliedCoupon(data);
        alert(`Success! ${data.discount_type === 'percentage' ? data.discount_value + '%' : '₦' + data.discount_value} discount applied.`);
    };

    const calculateDiscountedPrice = () => {
        if (!course?.price) return 0;
        if (!appliedCoupon) return course.price;

        if (appliedCoupon.discount_type === 'percentage') {
            return course.price * (1 - appliedCoupon.discount_value / 100);
        } else {
            return Math.max(0, course.price - appliedCoupon.discount_value);
        }
    };

    const discountedPrice = calculateDiscountedPrice();

    const paystackConfig = {
        reference: `PS_${typeof window !== 'undefined' ? new Date().getTime() : ''}`,
        email: user?.email || "student@example.com",
        amount: Math.round(discountedPrice * 100), 
        publicKey: process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || "pk_live_4aa6c110ab8627130647a1328f3cbb9c212897f9",
        channels: ['card', 'bank', 'ussd', 'qr', 'mobile_money'] // EXPLICITLY ENABLED CHANNELS
    };
    
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const initializePayment = usePaystackPayment(paystackConfig as any);

    // Dynamic Upgrade Payment
    const userPaidAmt = enrollment ? parseFloat(course?.price || "0") : 0;
    const upgradeFee = pendingCohort ? Math.max(0, parseFloat(pendingCohort.price || course?.price || "0") - userPaidAmt) : 0;
    const upgradeConfig = {
        ...paystackConfig,
        amount: Math.round(upgradeFee * 100),
        reference: `UG_${new Date().getTime()}`,
    };
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const initializeUpgrade = usePaystackPayment(upgradeConfig as any);

    const handlePurchase = () => {
        if (!user || !course) return;

        const onSuccess = async (reference: any) => {
            try {
                // Verify the transaction with our backend
                const res = await fetch('/api/checkout/verify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        reference: reference.reference || reference.transaction,
                        courseId: course.id,
                        userId: user.id
                    })
                });

                const data = await res.json();
                
                if (data.success) {
                    // Update coupon count if used
                    if (appliedCoupon) {
                        await supabase.rpc('increment_coupon_usage', { coupon_id: appliedCoupon.id });
                    }
                    alert("Payment successful! Welcome to the course 🎓");
                    await fetchData(); // Refresh data to unlock content
                } else {
                    alert("Payment verification failed: " + data.error);
                }
            } catch (err: any) {
                 alert("An error occurred during verification: " + err.message);
            }
        };

        const onClose = () => {
            console.log("Paystack dialog closed.");
        };

        initializePayment({ onSuccess: onSuccess as any, onClose: onClose as any } as any);
    };

    useEffect(() => {
        if (pendingCohort && upgradeFee > 0) {
            const onSuccess = async () => {
                if (enrollment) {
                    await supabase.from('enrollments').update({ cohort_id: pendingCohort.id, status: 'active' }).eq('id', enrollment.id);
                } else {
                    await supabase.from('enrollments').insert([{
                        user_id: user?.id,
                        course_id: course.id,
                        cohort_id: pendingCohort.id,
                        status: 'active',
                        progress: 0
                    }]);
                }
                await notifyEnrollmentConfirmed(pendingCohort.name || course.title || 'Live Batch', pendingCohort.id);
                alert("Welcome to the batch! Your enrollment is confirmed.");
                setPendingCohort(null);
                fetchData();
            };
            const onClose = () => setPendingCohort(null);
            initializeUpgrade({ onSuccess: onSuccess as any, onClose: onClose as any } as any);
        }
    }, [pendingCohort]);

    const handleModuleClick = (index: number) => {
        if (!hasAccess) return;
        setActiveModuleIndex(index);
    };

    const getVideoEmbedUrl = (url: string, autoplay = false) => {
        if (!url) return null;
        const autoParam = autoplay ? '&autoplay=1' : '';
        try {
            if (url.includes('youtube.com') || url.includes('youtu.be')) {
                const videoId = url.split('v=')[1]?.split('&')[0] || url.split('/').pop();
                return `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&iv_load_policy=3&showinfo=0${autoParam}`;
            }
            if (url.includes('vimeo.com')) {
                const videoId = url.split('/').pop()?.split('?')[0];
                return `https://player.vimeo.com/video/${videoId}?title=0&byline=0&portrait=0&badge=0${autoParam}`;
            }
            if (url.includes('cloudinary') || url.match(/\.(mp4|mov|webm)$/i)) {
                return "DIRECT_VIDEO";
            }
        } catch (e) { return null; }
        return url;
    };

    const activeModule = modules[activeModuleIndex];
    const isModuleCompleted = activeModule && completedModuleIds.has(activeModule.id);
    const allModulesDone = modules.length > 0 && completedModuleIds.size >= modules.length;
    const allProjectsGraded = projects.length === 0 || projects.every(p => 
        submissions.find(s => s.project_id === p.id && s.status === 'graded')
    );
    const isCourseCompleted = allModulesDone && allProjectsGraded;

    if (loading) return <div style={{ padding: '2rem' }}>Loading course player...</div>;
    
    if (!course && !targetCohort) {
        return (
            <div style={{ padding: '4rem 2rem', maxWidth: '600px', margin: '0 auto', textAlign: 'center' }}>
                <div style={{ fontSize: '3.5rem', marginBottom: '1.5rem' }}>🎓</div>
                <h2 style={{ fontSize: '1.75rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.75rem' }}>
                    Course or Batch Not Found
                </h2>
                <p style={{ color: '#64748b', marginBottom: '2rem', lineHeight: 1.6 }}>
                    We couldn't find the curriculum or cohort batch you're looking for. It might have been moved or updated.
                </p>
                <Button onClick={() => router.push('/student/courses')} variant="primary">
                    Return to My Courses
                </Button>
            </div>
        );
    }

    return (
        <div className="course-player-grid">
            <style jsx>{`
                .course-player-grid {
                    display: grid;
                    grid-template-columns: 1fr 350px;
                    min-height: 100vh;
                }
                @media (max-width: 1024px) {
                    .course-player-grid {
                        grid-template-columns: 1fr !important;
                    }
                    .player-left {
                        padding: 1rem !important;
                        border-right: none !important;
                    }
                    .classroom-grid {
                        grid-template-columns: 1fr !important;
                        gap: 1.5rem !important;
                    }
                }
            `}</style>

            {/* LEFT: Main Content Area (Video) */}
            <div className="player-left" style={{ padding: '2rem', backgroundColor: '#f8fafc', borderRight: '1px solid #e2e8f0' }}>
                <div style={{ marginBottom: '1rem' }}>
                    <Link href="/student/courses" style={{ color: '#64748b', fontSize: '0.875rem', textDecoration: 'none', fontWeight: 500 }}>
                        ← Back to My Courses
                    </Link>
                </div>

                {hasAccess ? (
                    <div>
                        {activeModule ? (
                            <>
                                {/* Video Player Container */}
                                <div style={{
                                    aspectRatio: '16/9',
                                    backgroundColor: '#000',
                                    borderRadius: '0.75rem',
                                    overflow: 'hidden',
                                    marginBottom: '1.5rem',
                                    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
                                    position: 'relative'
                                }}>
                                    {!isPlaying ? (
                                        <div
                                            onClick={() => setIsPlaying(true)}
                                            style={{
                                                width: '100%',
                                                height: '100%',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                cursor: 'pointer',
                                                background: 'linear-gradient(to bottom right, #1e293b, #0f172a)',
                                                color: 'white'
                                            }}
                                        >
                                            <div style={{
                                                width: '80px',
                                                height: '80px',
                                                borderRadius: '50%',
                                                backgroundColor: 'rgba(255,255,255,0.1)',
                                                backdropFilter: 'blur(4px)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                border: '1px solid rgba(255,255,255,0.2)',
                                                marginBottom: '1rem',
                                                transition: 'transform 0.2s',
                                            }}>
                                                <div style={{
                                                    width: 0,
                                                    height: 0,
                                                    borderTop: '15px solid transparent',
                                                    borderBottom: '15px solid transparent',
                                                    borderLeft: '25px solid white',
                                                    marginLeft: '5px'
                                                }} />
                                            </div>
                                            <span style={{ fontWeight: 500, color: '#e2e8f0' }}>Click to Play</span>
                                        </div>
                                    ) : (
                                        (() => {
                                            if (!activeModule.video_url) return (
                                                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>
                                                    No video content for this module.
                                                </div>
                                            );

                                            const embedUrl = getVideoEmbedUrl(activeModule.video_url, true);

                                            if (embedUrl === "DIRECT_VIDEO") {
                                                return (
                                                    <video
                                                        width="100%"
                                                        height="100%"
                                                        src={activeModule.video_url}
                                                        controls
                                                        autoPlay
                                                        style={{ objectFit: 'contain' }}
                                                    />
                                                );
                                            }

                                            return (
                                                <iframe
                                                    width="100%"
                                                    height="100%"
                                                    src={embedUrl!}
                                                    title={activeModule.title}
                                                    frameBorder="0"
                                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                                    allowFullScreen
                                                />
                                            );
                                        })()
                                    )}
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
                                    <h1 style={{ fontSize: 'clamp(1.4rem, 3vw, 2rem)', fontWeight: 700, color: '#1e293b', margin: 0, wordBreak: 'break-word', flex: '1 1 260px' }}>
                                        {activeModule.title}
                                    </h1>
                                    <Button
                                        onClick={handleMarkComplete}
                                        variant={isModuleCompleted ? 'ghost' : 'primary'}
                                        style={isModuleCompleted ? { color: '#059669', borderColor: '#059669', backgroundColor: '#ecfdf5' } : {}}
                                    >
                                        {isModuleCompleted ? '✓ Completed' : 'Mark as Complete'}
                                    </Button>
                                </div>
                                <Card style={{ lineHeight: '1.7', color: '#475569' }}>
                                    {(activeModule.content || "").split('\n').map((line: string, i: number) => (
                                        <p key={i} style={{ marginBottom: '1em' }}>{line}</p>
                                    ))}
                                </Card>

                                {/* Lesson Q&A Component */}
                                <CommentsSection 
                                    moduleId={activeModule.id} 
                                    isAdmin={userProfile?.role === 'admin' || (user as any)?.user_metadata?.role === 'admin'} 
                                />

                                {/* COURSE LIVE SESSIONS / OFFICE HOURS (FOR ALL STUDENTS IN THIS COURSE) */}
                                {courseLiveClasses.length > 0 && (
                                    <div style={{ marginTop: '3rem', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '1rem', padding: '1.5rem' }}>
                                        <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#166534', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                            📹 Course Live Sessions & Office Hours
                                        </h2>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '1rem' }}>
                                            {courseLiveClasses.map(cls => {
                                                const startTime = new Date(cls.scheduled_at).getTime();
                                                const now = new Date().getTime();
                                                const isLive = cls.status === 'live' || cls.status === 'ongoing' || (cls.status !== 'completed' && now >= startTime && now <= startTime + (2 * 60 * 60 * 1000));
                                                const isExternal = cls.meeting_url && cls.meeting_url !== 'internal_platform_room' && cls.meeting_url.startsWith('http');
                                                return (
                                                    <div key={cls.id} style={{ backgroundColor: 'white', borderRadius: '0.75rem', padding: '1.25rem', border: isLive ? '2px solid #ef4444' : '1px solid #dcfce7', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                                            <h4 style={{ fontWeight: 700, color: '#1e293b', margin: 0 }}>{cls.title}</h4>
                                                            {isLive && (
                                                                <span style={{ fontSize: '0.65rem', fontWeight: 800, color: 'white', backgroundColor: '#ef4444', padding: '0.1rem 0.4rem', borderRadius: '4px', animation: 'pulse 2s infinite' }}>LIVE</span>
                                                            )}
                                                        </div>
                                                        <div style={{ fontSize: '0.8rem', color: '#15803d', marginBottom: '0.5rem' }}>
                                                            🗓️ {new Date(cls.scheduled_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                                        </div>
                                                        {cls.description && <p style={{ fontSize: '0.85rem', color: '#475569', marginBottom: '1rem' }}>{cls.description}</p>}
                                                        {isLive ? (
                                                            isExternal ? (
                                                                <a href={cls.meeting_url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                                                                    <Button size="sm" variant="primary" style={{ width: '100%', justifyContent: 'center', backgroundColor: '#2563eb' }}>
                                                                        Join via Google Meet / Zoom →
                                                                    </Button>
                                                                </a>
                                                            ) : (
                                                                <a href={`/student/live-classes/room/${cls.id}`} style={{ textDecoration: 'none' }}>
                                                                    <Button size="sm" variant="primary" style={{ width: '100%', justifyContent: 'center', backgroundColor: '#ef4444' }}>
                                                                        Join Live Room →
                                                                    </Button>
                                                                </a>
                                                            )
                                                        ) : cls.recording_url ? (
                                                            <a href={cls.recording_url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
                                                                <Button size="sm" variant="outline" style={{ width: '100%', justifyContent: 'center', color: '#7c3aed', borderColor: '#7c3aed' }}>
                                                                    🎥 Watch Recording
                                                                </Button>
                            </a>
                                                        ) : (
                                                            <Button size="sm" variant="outline" disabled style={{ width: '100%', justifyContent: 'center', opacity: 0.6 }}>
                                                                Starts at {new Date(cls.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                            </Button>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* BATCH CLASSROOM (ONLY FOR COHORT STUDENTS) */}
                                {enrollment?.cohort_id && (
                                    <div style={{ marginTop: '3rem' }}>
                                        <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                            🏫 My Batch Classroom
                                        </h2>
                                        
                                        <div className="classroom-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                                            {/* Announcements */}
                                            <div style={{ backgroundColor: '#fdf2f8', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #fbcfe8' }}>
                                                <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#9d174d', marginBottom: '1rem' }}>📢 Bulletin Board</h3>
                                                {cohortAnnouncements.length > 0 ? (
                                                    cohortAnnouncements.map(ann => (
                                                        <div key={ann.id} style={{ marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid #fce7f3' }}>
                                                            <div style={{ fontWeight: 700, color: '#831843' }}>{ann.title}</div>
                                                            <p style={{ fontSize: '0.85rem', color: '#be185d', margin: '0.25rem 0' }}>{ann.content}</p>
                                                            <div style={{ fontSize: '0.7rem', color: '#f472b6' }}>{new Date(ann.created_at).toLocaleDateString()}</div>
                                                        </div>
                                                    ))
                                                ) : <p style={{ fontSize: '0.85rem', color: '#be185d' }}>No updates yet.</p>}
                                            </div>

                                            {/* Classes */}
                                            <div style={{ backgroundColor: '#f0f9ff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #bae6fd' }}>
                                                <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#075985', marginBottom: '1rem' }}>📅 Live Classes</h3>
                                                {cohortClasses.length > 0 ? (
                                                    cohortClasses.map(cls => (
                                                        <div key={cls.id} style={{ marginBottom: '1rem', padding: '1rem', backgroundColor: 'white', borderRadius: '0.75rem', border: '1px solid #e0f2fe' }}>
                                                            <div style={{ fontWeight: 700, color: '#0369a1' }}>{cls.title}</div>
                                                            <div style={{ fontSize: '0.8rem', color: '#0284c7', margin: '0.25rem 0' }}>
                                                                🕒 {new Date(cls.scheduled_at).toLocaleString()}
                                                            </div>
                                                            {cls.use_internal_room !== false ? (
                                                                <button 
                                                                    onClick={() => router.push(`/classroom/${cls.id}`)}
                                                                    style={{ display: 'inline-block', marginTop: '0.5rem', padding: '0.4rem 0.8rem', backgroundColor: '#6366f1', color: 'white', border: 'none', borderRadius: '0.4rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                                                                >
                                                                    Join Live Room on Platform →
                                                                </button>
                                                            ) : cls.meeting_link && (
                                                                <a 
                                                                    href={cls.meeting_link} 
                                                                    target="_blank" 
                                                                    style={{ display: 'inline-block', marginTop: '0.5rem', padding: '0.4rem 0.8rem', backgroundColor: '#0ea5e9', color: 'white', textDecoration: 'none', borderRadius: '0.4rem', fontSize: '0.75rem', fontWeight: 700 }}
                                                                >
                                                                    Open External Class Link →
                                                                </a>
                                                            )}
                                                            {cls.assignment_details && (
                                                                <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: '#64748b', borderTop: '1px dashed #e2e8f0', paddingTop: '0.5rem' }}>
                                                                    <strong>Assignment:</strong> {cls.assignment_details}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))
                                                ) : <p style={{ fontSize: '0.85rem', color: '#0369a1' }}>No upcoming classes.</p>}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* UPGRADE / MIGRATE TO COHORT SECTION */}
                                {enrollment && !enrollment.cohort_id && availableCohorts.length > 0 && (
                                    <div style={{ marginTop: '3rem', padding: '2rem', border: '2px dashed #0284c7', backgroundColor: '#f0f9ff', borderRadius: '1.5rem' }}>
                                        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                                            <h3 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0369a1' }}>🚀 Upgrade to Mentored Batch</h3>
                                            <p style={{ color: '#0284c7' }}>Get live help, assignments, and peer motivation by joining a batch.</p>
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap: '1.5rem' }}>
                                            {availableCohorts.map(batch => (
                                                <div key={batch.id} style={{ backgroundColor: 'white', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #bae6fd', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)' }}>
                                                    <div style={{ fontWeight: 800, color: '#1e3a8a', fontSize: '1rem' }}>{batch.name}</div>
                                                    <div style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.5rem 0' }}>📅 Starts: {new Date(batch.start_date).toLocaleDateString()}</div>
                                                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: '1rem 0' }}>₦{batch.price?.toLocaleString()}</div>
                                                    <Button 
                                                        size="sm" 
                                                        variant="primary" 
                                                        style={{ width: '100%', borderRadius: '0.5rem' }}
                                                        onClick={() => handleMigrateToCohort(batch)}
                                                    >
                                                        Join This Batch
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div style={{ marginTop: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                                    <Button
                                        variant="outline"
                                        disabled={activeModuleIndex === 0}
                                        onClick={() => handleModuleClick(activeModuleIndex - 1)}
                                    >
                                        ← Previous Lesson
                                    </Button>

                                    {activeModuleIndex < modules.length - 1 ? (
                                        <Button
                                            variant="primary"
                                            onClick={() => handleModuleClick(activeModuleIndex + 1)}
                                        >
                                            Next Lesson →
                                        </Button>
                                    ) : allModulesDone ? (
                                        <Button
                                            variant="primary"
                                            style={{ backgroundColor: '#10b981', borderColor: '#10b981', color: 'white', fontWeight: 700 }}
                                            onClick={() => {
                                                if (allProjectsGraded) {
                                                    setShowCertificate(true);
                                                } else {
                                                    alert("All lessons completed! Submit and get your assignments graded to view your certificate.");
                                                }
                                            }}
                                        >
                                            {allProjectsGraded ? '🏆 Course Completed • View Certificate' : '✓ All Lessons Completed'}
                                        </Button>
                                    ) : (
                                        <Button
                                            variant="primary"
                                            onClick={handleMarkComplete}
                                            disabled={isModuleCompleted}
                                            style={isModuleCompleted ? { opacity: 0.6, cursor: 'not-allowed' } : {}}
                                        >
                                            {isModuleCompleted ? '✓ Course Completed' : 'Complete Final Lesson ✓'}
                                        </Button>
                                    )}
                                </div>
                            </>
                        ) : (
                            <div>
                                <div style={{ backgroundColor: 'white', padding: '2rem', borderRadius: '1rem', border: '1px solid #e2e8f0', marginBottom: '2rem', boxShadow: '0 2px 4px rgba(0,0,0,0.03)' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                            <div style={{ width: '48px', height: '48px', borderRadius: '12px', backgroundColor: '#e0f2fe', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem' }}>
                                                👨‍🏫
                                            </div>
                                            <div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                                                        {targetCohort?.name || course?.title}
                                                    </h1>
                                                    <span style={{ backgroundColor: '#e0f2fe', color: '#0369a1', fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '1rem', textTransform: 'uppercase' }}>
                                                        Live Mentored Batch
                                                    </span>
                                                </div>
                                                <p style={{ color: '#64748b', fontSize: '0.875rem', margin: '0.25rem 0 0 0' }}>
                                                    Welcome to your live cohort classroom. Join live interactive sessions, complete assignments, and follow announcements below.
                                                </p>
                                            </div>
                                        </div>
                                        <Button 
                                            variant="outline" 
                                            size="sm"
                                            onClick={() => router.push('/student/live-classes')}
                                        >
                                            📅 Live Schedule
                                        </Button>
                                    </div>
                                </div>

                                {/* BATCH CLASSROOM COMPONENT */}
                                <div className="classroom-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '1.5rem' }}>
                                    {/* Live Classes */}
                                    <div style={{ backgroundColor: '#f0f9ff', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #bae6fd' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                                            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#075985', margin: 0 }}>
                                                📅 Scheduled Live Classes
                                            </h3>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0284c7', backgroundColor: '#e0f2fe', padding: '0.2rem 0.5rem', borderRadius: '0.5rem' }}>
                                                {cohortClasses.length} Sessions
                                            </span>
                                        </div>

                                        {cohortClasses.length > 0 ? (
                                            cohortClasses.map(cls => (
                                                <div key={cls.id} style={{ marginBottom: '1rem', padding: '1rem', backgroundColor: 'white', borderRadius: '0.75rem', border: '1px solid #e0f2fe', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}>
                                                    <div style={{ fontWeight: 700, color: '#0369a1', fontSize: '0.95rem' }}>{cls.title}</div>
                                                    <div style={{ fontSize: '0.8rem', color: '#0284c7', margin: '0.35rem 0 0.5rem 0' }}>
                                                        🕒 {new Date(cls.scheduled_at).toLocaleString()}
                                                    </div>
                                                    {cls.use_internal_room !== false ? (
                                                        <button 
                                                            onClick={() => router.push(`/classroom/${cls.id}`)}
                                                            style={{ display: 'inline-block', padding: '0.45rem 0.9rem', backgroundColor: 'var(--primary-blue)', color: 'white', border: 'none', borderRadius: '0.4rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
                                                        >
                                                            Join Live Room on Platform →
                                                        </button>
                                                    ) : cls.meeting_link && (
                                                        <a 
                                                            href={cls.meeting_link} 
                                                            target="_blank" 
                                                            rel="noopener noreferrer"
                                                            style={{ display: 'inline-block', padding: '0.45rem 0.9rem', backgroundColor: '#0ea5e9', color: 'white', textDecoration: 'none', borderRadius: '0.4rem', fontSize: '0.8rem', fontWeight: 700 }}
                                                        >
                                                            Open External Class Link →
                                                        </a>
                                                    )}
                                                    {cls.assignment_details && (
                                                        <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: '#64748b', borderTop: '1px dashed #e2e8f0', paddingTop: '0.5rem' }}>
                                                            <strong>Assignment:</strong> {cls.assignment_details}
                                                        </div>
                                                    )}
                                                </div>
                                            ))
                                        ) : (
                                            <div style={{ backgroundColor: 'white', padding: '1.5rem', borderRadius: '0.75rem', textAlign: 'center', color: '#64748b', border: '1px dashed #cbd5e1' }}>
                                                <p style={{ margin: '0 0 0.5rem 0', fontWeight: 600 }}>No live classes currently scheduled.</p>
                                                <p style={{ fontSize: '0.8rem', margin: 0 }}>Your instructor will post the upcoming session schedule soon.</p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Bulletin Board */}
                                    <div style={{ backgroundColor: '#fdf2f8', padding: '1.5rem', borderRadius: '1rem', border: '1px solid #fbcfe8' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                                            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#9d174d', margin: 0 }}>
                                                📢 Batch Bulletin Board
                                            </h3>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#be185d', backgroundColor: '#fce7f3', padding: '0.2rem 0.5rem', borderRadius: '0.5rem' }}>
                                                {cohortAnnouncements.length} Updates
                                            </span>
                                        </div>

                                        {cohortAnnouncements.length > 0 ? (
                                            cohortAnnouncements.map(ann => (
                                                <div key={ann.id} style={{ marginBottom: '1rem', padding: '1rem', backgroundColor: 'white', borderRadius: '0.75rem', border: '1px solid #fce7f3' }}>
                                                    <div style={{ fontWeight: 700, color: '#831843', fontSize: '0.95rem' }}>{ann.title}</div>
                                                    <p style={{ fontSize: '0.85rem', color: '#475569', margin: '0.35rem 0 0.5rem 0', lineHeight: 1.5 }}>{ann.content}</p>
                                                    <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{new Date(ann.created_at).toLocaleDateString()}</div>
                                                </div>
                                            ))
                                        ) : (
                                            <div style={{ backgroundColor: 'white', padding: '1.5rem', borderRadius: '0.75rem', textAlign: 'center', color: '#64748b', border: '1px dashed #fbcfe8' }}>
                                                <p style={{ margin: '0 0 0.5rem 0', fontWeight: 600 }}>No announcements yet.</p>
                                                <p style={{ fontSize: '0.8rem', margin: 0 }}>Instructor announcements will appear here.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    // --- ACCESS DENIED ---
                    <div style={{
                        minHeight: '400px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: '#1e293b',
                        color: 'white',
                        borderRadius: '0.75rem',
                        textAlign: 'center',
                        padding: '3rem'
                    }}>
                        {targetCohort ? (
                            <>
                                <div style={{ fontSize: '3rem', marginBottom: '1.5rem' }}>🚀</div>
                                <h2 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '0.5rem' }}>
                                    Join {targetCohort.name}
                                </h2>
                                <p style={{ maxWidth: '500px', color: '#94a3b8', marginBottom: '2.5rem', fontSize: '1.1rem' }}>
                                    You've been invited to join this exclusive mentored batch for <strong>{course.title}</strong>.
                                </p>
                                
                                <Button 
                                    variant="primary" 
                                    size="lg" 
                                    onClick={() => handleMigrateToCohort(targetCohort)} 
                                    style={{ padding: '1rem 3rem', fontSize: '1.1rem' }}
                                >
                                    {parseFloat(targetCohort.price || course.price || "0") > 0 ? (
                                        `Join Batch for ₦${parseFloat(targetCohort.price || course.price).toLocaleString()}`
                                    ) : 'Join Batch for Free'}
                                </Button>
                                
                                <div style={{ marginTop: '2rem', color: '#64748b', fontSize: '0.9rem' }}>
                                    Or <button onClick={() => setTargetCohort(null)} style={{ background: 'none', border: 'none', color: '#3b82f6', cursor: 'pointer', fontWeight: 600 }}>view standard course options</button>
                                </div>
                            </>
                        ) : (course.tier === 'paid' || Number(course.price || 0) > 0) ? (
                            <>
                                <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🔒</div>
                                <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                                    Content Locked
                                </h2>
                                <p style={{ maxWidth: '400px', color: '#94a3b8', marginBottom: '2rem' }}>
                                    {course.isCohortOnly
                                        ? 'Payment is required to unlock this mentored batch.'
                                        : <>This is a <strong>Premium Course</strong>. You need to purchase it to access the video content.</>}
                                </p>
                                <Button
                                    variant="primary"
                                    size="lg"
                                    onClick={() => router.push(`/checkout?type=${course.isCohortOnly ? 'cohort' : 'course'}&id=${course.id}`)}
                                    style={{ marginBottom: '1rem' }}
                                >
                                    Proceed to Checkout (₦{Number(course.price || 0).toLocaleString()}) →
                                </Button>
                                <p style={{ fontSize: '0.85rem', color: '#94a3b8', margin: 0 }}>
                                    Have a referral or coupon code? Enter it on the checkout page.
                                </p>
                            </>
                        ) : (
                            <>
                                <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🎓</div>
                                <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                                    Enroll in this Course
                                </h2>
                                <Button variant="primary" size="lg" onClick={handleEnroll}>
                                    Enroll for Free
                                </Button>
                            </>
                        )}
                    </div>
                )}
            </div>

            {/* RIGHT: Sidebar */}
            <div style={{ backgroundColor: 'white', borderLeft: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: '1.5rem', borderBottom: '1px solid #e2e8f0' }}>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: '#1e293b' }}>
                        {modules.length > 0 ? 'Course Content' : 'Cohort Overview'}
                    </h3>
                    <p style={{ fontSize: '0.875rem', color: '#64748b' }}>
                        {modules.length > 0 
                            ? `${modules.length} Lessons • ${projects.length} Assignments`
                            : `Live Batch • ${cohortClasses.length} Live Sessions`}
                    </p>
                </div>

                {/* Certificate Button (Course 100% complete OR Standalone Cohort completed, plus all projects graded) */}
                {(() => {
                    const isStandaloneCohortCompleted = Boolean(course?.isCohortOnly && targetCohort?.status === 'completed');
                    const allModulesDone = (modules.length > 0 && completedModuleIds.size === modules.length) || isStandaloneCohortCompleted;
                    const allProjectsGraded = projects.length === 0 || projects.every(p => 
                        submissions.find(s => s.project_id === p.id && s.status === 'graded')
                    );
                    
                    if (allModulesDone && allProjectsGraded) {
                        return (
                            <div style={{ padding: '1.5rem', borderBottom: '1px solid #eab308', backgroundColor: '#fefce8' }}>
                                <Button 
                                    variant="primary" 
                                    style={{ width: '100%', justifyContent: 'center', backgroundColor: '#eab308', color: '#854d0e', border: 'none', boxShadow: '0 4px 6px -1px rgba(234, 179, 8, 0.4)', fontWeight: 700, fontSize: '1rem' }}
                                    onClick={() => setShowCertificate(true)}
                                >
                                    🏆 View Your Certificate
                                </Button>
                            </div>
                        );
                    }
                    
                    // Optional: Show a "Progress" indicator if modules/cohort are done but projects aren't
                    if (allModulesDone && !allProjectsGraded) {
                        return (
                            <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid #cbd5e1', backgroundColor: '#f8fafc' }}>
                                <div style={{ fontSize: '0.85rem', color: '#475569', fontWeight: 600, textAlign: 'center' }}>
                                    🔒 Certificate locked until all projects are graded.
                                </div>
                            </div>
                        );
                    }
                    
                    return null;
                })()}

                <div style={{ flex: 1, overflowY: 'auto' }}>
                    {modules.length === 0 && (
                        <div style={{ padding: '1.5rem' }}>
                            <div style={{ backgroundColor: '#f8fafc', padding: '1.25rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', marginBottom: '1.25rem' }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
                                    Cohort Details
                                </div>
                                <div style={{ fontSize: '0.85rem', color: '#334155', marginBottom: '0.5rem' }}>
                                    📅 <strong>Start Date:</strong> {targetCohort?.start_date ? new Date(targetCohort.start_date).toLocaleDateString() : 'Active'}
                                </div>
                                <div style={{ fontSize: '0.85rem', color: '#334155', marginBottom: '0.5rem' }}>
                                    👨‍🏫 <strong>Instructor:</strong> {targetCohort?.instructor?.full_name || 'Privailers Faculty'}
                                </div>
                                <div style={{ fontSize: '0.85rem', color: '#334155' }}>
                                    👥 <strong>Format:</strong> Live Interactive Sessions
                                </div>
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    style={{ width: '100%', justifyContent: 'center' }}
                                    onClick={() => router.push('/student/live-classes')}
                                >
                                    📅 Live Class Schedule
                                </Button>
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    style={{ width: '100%', justifyContent: 'center' }}
                                    onClick={() => router.push('/student/resources')}
                                >
                                    📁 Learning Resources
                                </Button>
                            </div>
                        </div>
                    )}
                    {modules.map((mod, index) => (
                        <div
                            key={mod.id}
                            onClick={() => handleModuleClick(index)}
                            style={{
                                padding: '1rem 1.5rem',
                                borderBottom: '1px solid #f1f5f9',
                                cursor: hasAccess ? 'pointer' : 'not-allowed',
                                backgroundColor: index === activeModuleIndex ? '#e0f2fe' : 'white',
                                borderLeft: index === activeModuleIndex ? '4px solid #0284c7' : '4px solid transparent',
                                opacity: hasAccess ? 1 : 0.6
                            }}
                            className="hover:bg-slate-50"
                        >
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '0.25rem', display: 'flex', justifyContent: 'space-between' }}>
                                <span>Lesson {index + 1}</span>
                                {!hasAccess && <span>🔒</span>}
                            </div>
                            <div style={{ fontWeight: 500, color: index === activeModuleIndex ? '#0369a1' : '#334155' }}>
                                {mod.title}
                            </div>
                        </div>
                    ))}

                    {/* Projects Section */}
                    {projects.length > 0 && hasAccess && (
                        <div style={{ marginTop: '1rem', borderTop: '4px solid #f1f5f9' }}>
                            <div style={{ padding: '1rem 1.5rem', backgroundColor: '#f8fafc', fontWeight: 700, fontSize: '0.85rem', color: '#475569', textTransform: 'uppercase' }}>
                                Class Projects
                            </div>
                            {projects.map(project => (
                                <Link href={`/student/projects/${project.id}`} key={project.id} style={{ textDecoration: 'none' }}>
                                    <div style={{
                                        padding: '1rem 1.5rem',
                                        borderBottom: '1px solid #f1f5f9',
                                        cursor: 'pointer',
                                        backgroundColor: 'white',
                                        transition: 'background 0.2s'
                                    }}
                                        className="hover:bg-slate-50"
                                    >
                                        <div style={{ fontSize: '0.75rem', color: '#3b82f6', marginBottom: '0.25rem', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                                            <span>ASSIGNMENT</span>
                                            {(() => {
                                                const sub = submissions.find(s => s.project_id === project.id);
                                                if (sub?.status === 'graded') return <span style={{ color: '#059669' }}>Graded: {sub.grade}%</span>;
                                                if (sub) return <span style={{ color: '#d97706' }}>Submitted</span>;
                                                return null;
                                            })()}
                                        </div>
                                        <div style={{ fontWeight: 500, color: '#334155', fontSize: '0.95rem' }}>
                                            {project.title}
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Certificate Modal */}
            {showCertificate && user && course && (
                <Certificate 
                    studentName={userProfile?.full_name || (user as any).user_metadata?.full_name || user.email?.split('@')[0] || 'Student'}
                    courseName={course.title}
                    date={new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
                    onClose={() => setShowCertificate(false)}
                />
            )}

        </div>
    );
}

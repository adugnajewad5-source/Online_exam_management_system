import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  UserRole,
  type ApiSuccess,
  type EnrollmentDto,
  type StudentExamDiscoveryResponseDto,
  type StudentExamResultsResponseDto,
  type UserProfileDto,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { useAuthStore } from '../../store/authStore';
import { PortalIcon } from '../../components/ui/PortalIcons';
import { UserAvatar } from '../../components/auth/UserAvatar';
import { ProfilePhotoModal } from '../../components/auth/ProfilePhotoModal';
import { studentSections } from './studentNavigation';
import './StudentDashboard.css';

export default function StudentDashboardPage() {
  const authUser = useAuthStore((s) => s.user);
  const [copyFeedback, setCopyFeedback] = useState('');
  const [profilePhotoOpen, setProfilePhotoOpen] = useState(false);
  const photoTriggerRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  // 1. Authenticated profile
  const profileQuery = useQuery({
    queryKey: ['auth', 'me', authUser?.id],
    queryFn: async () => {
      const expectedUserId = authUser?.id;
      const { data } = await apiClient.get<ApiSuccess<{ user: UserProfileDto }>>(
        '/auth/me',
      );
      if (expectedUserId && data.data.user.id === expectedUserId) {
        useAuthStore
          .getState()
          .updateProfilePhoto(data.data.user.profilePhoto, expectedUserId);
      }
      return data.data.user;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.STUDENT,
    initialData:
      authUser?.id && authUser.role === UserRole.STUDENT && authUser.name
        ? {
            id: authUser.id,
            name: authUser.name,
            email: authUser.email ?? '',
            role: authUser.role,
            status: authUser.status,
            applicationStatus: authUser.applicationStatus,
            studentFid: authUser.studentFid,
            createdAt: authUser.createdAt,
            ...(authUser.profilePhoto ? { profilePhoto: authUser.profilePhoto } : {}),
          }
        : undefined,
    initialDataUpdatedAt: 0,
  });

  // 2. Enrolled courses
  const enrollmentsQuery = useQuery({
    queryKey: ['student', 'my-enrollments', authUser?.id],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: EnrollmentDto[] }>>(
        '/academic/my-enrollments',
      );
      return data.data.items;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.STUDENT,
  });

  // 3. Assigned exams
  const examsQuery = useQuery({
    queryKey: ['student', 'my-exams', authUser?.id],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<StudentExamDiscoveryResponseDto>>(
        '/exams/student/my-exams',
      );
      return data.data.items;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.STUDENT,
  });

  // 4. Published results
  const resultsQuery = useQuery({
    queryKey: ['student', 'my-results', authUser?.id],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<StudentExamResultsResponseDto>>(
        '/exams/student/my-results',
      );
      return data.data.items;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.STUDENT,
  });

  const student = profileQuery.data;
  const enrollments = enrollmentsQuery.data ?? [];
  const scheduledExams = examsQuery.data ?? [];
  const publishedResults = resultsQuery.data ?? [];

  const handleCopyFid = async (fid?: string) => {
    if (!fid) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    try {
      await navigator.clipboard.writeText(fid);
      if (!isMountedRef.current) return;
      setCopyFeedback('FID copied!');
    } catch {
      if (!isMountedRef.current) return;
      setCopyFeedback('Copy failed');
    }
    copyTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setCopyFeedback('');
      }
      copyTimerRef.current = null;
    }, 2500);
  };

  return (
    <>
      <section className="student-hero" aria-labelledby="student-welcome-title">
        <div className="student-hero__intro">
          <span className="student-hero__eyebrow">Student Workspace</span>
          <h1 id="student-welcome-title">Welcome, {student?.name || 'Student'}</h1>
          <p>
            Track your registered courses, attend scheduled examinations, review official
            published grades, and inspect cumulative transcripts.
          </p>
        </div>

        <div className="student-hero__card student-hero__fid-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '12px' }}>
            <UserAvatar
              photoUrl={authUser?.profilePhoto?.url}
              name={student?.name ?? authUser?.name}
              fallbackInitial="S"
              size="lg"
              decorative
            />
            <div style={{ minWidth: 0 }}>
              <span className="student-hero__card-label student-hero__fid-label">
                Institutional FID
              </span>
              <div
                className="student-hero__card-value student-hero__fid-value"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
              >
                <span>{student?.studentFid || 'Pending Assignment'}</span>
                {student?.studentFid && (
                  <button
                    type="button"
                    onClick={() => void handleCopyFid(student.studentFid)}
                    className="student-hero__fid-copy"
                    aria-label="Copy student FID"
                  >
                    Copy
                  </button>
                )}
              </div>
              {copyFeedback && (
                <div style={{ fontSize: '11px', color: '#34d399', marginTop: '4px' }}>
                  {copyFeedback}
                </div>
              )}
              <div
                className="student-hero__card-email student-hero__fid-note"
                style={{ wordBreak: 'break-all' }}
              >
                {student?.email}
              </div>
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <span className="student-status-badge student-status-badge--active">
              <span className="status-dot" aria-hidden="true" />
              {student?.applicationStatus === 'approved' ? 'Application Approved' : 'Active Account'}
            </span>
            <button
              ref={photoTriggerRef}
              type="button"
              className="student-hero__fid-copy"
              style={{ fontSize: '12px', padding: '5px 10px' }}
              onClick={() => setProfilePhotoOpen(true)}
            >
              Manage photo
            </button>
          </div>
        </div>
      </section>

      <ProfilePhotoModal
        isOpen={profilePhotoOpen}
        onClose={() => setProfilePhotoOpen(false)}
        restoreFocusRef={photoTriggerRef}
      />

      {/* Metrics Grid */}
      <section className="student-metrics-grid" aria-label="Student overview metrics">
        <div className="student-metric-card">
          <span className="student-metric-card__label">Enrolled Courses</span>
          <span className="student-metric-card__value">
            {enrollmentsQuery.isPending ? '…' : enrollments.length}
          </span>
          <span className="student-metric-card__subtext">
            {enrollments.length === 1 ? '1 active registration' : `${enrollments.length} active registrations`}
          </span>
        </div>

        <div className="student-metric-card">
          <span className="student-metric-card__label">Scheduled Exams</span>
          <span className="student-metric-card__value">
            {examsQuery.isPending ? '…' : scheduledExams.length}
          </span>
          <span className="student-metric-card__subtext">
            {scheduledExams.length === 1 ? '1 assessment in calendar' : `${scheduledExams.length} assessments in calendar`}
          </span>
        </div>

        <div className="student-metric-card">
          <span className="student-metric-card__label">Published Results</span>
          <span className="student-metric-card__value">
            {resultsQuery.isPending ? '…' : publishedResults.length}
          </span>
          <span className="student-metric-card__subtext">
            {publishedResults.length === 1 ? '1 official grade report' : `${publishedResults.length} official grade reports`}
          </span>
        </div>

        <div className="student-metric-card">
          <span className="student-metric-card__label">Academic Standing</span>
          <span className="student-metric-card__value">Good</span>
          <span className="student-metric-card__subtext">Active matriculation</span>
        </div>
      </section>

      {/* Feature Navigation Grid */}
      <section className="admin-page-intro" style={{ marginTop: '32px' }}>
        <span className="admin-page-intro__eyebrow">Navigation</span>
        <h2>Student Workspace Modules</h2>
        <p>Access your course details, active examination room, published grades, and transcripts.</p>
      </section>

      <section className="admin-feature-grid" aria-label="Student workspace modules">
        {studentSections.map((section) => (
          <Link
            key={section.key}
            to={section.path}
            className="admin-feature-card"
          >
            <span className="admin-feature-card__icon">
              <PortalIcon name={section.icon} />
            </span>
            <span className="admin-feature-card__status admin-feature-card__status--available">
              <span className="status-dot" aria-hidden="true" />
              Connected
            </span>
            <span className="admin-feature-card__title">{section.label}</span>
            <span className="admin-feature-card__description">{section.description}</span>
            <span className="admin-feature-card__link">
              Open {section.shortLabel} <span aria-hidden="true">→</span>
            </span>
          </Link>
        ))}
      </section>

      {/* Academic Conduct & Integrity */}
      <section
        className="student-section-panel"
        aria-labelledby="student-conduct-heading"
        style={{ marginTop: '32px' }}
      >
        <div className="student-section-panel__header">
          <div>
            <h2 id="student-conduct-heading">Academic Conduct &amp; Examination Integrity</h2>
            <p>Guidelines for participating in online and invigilated examinations.</p>
          </div>
        </div>
        <div className="student-section-panel__body">
          <div className="student-conduct-list">
            <div className="student-conduct-card">
              <strong>1. Individual Effort</strong>
              <p>
                All examinations must be completed independently without unauthorized assistance,
                external materials, or collaboration.
              </p>
            </div>
            <div className="student-conduct-card">
              <strong>2. Environmental Monitoring</strong>
              <p>
                Session telemetry and browser activity events are monitored throughout examination
                sessions to ensure integrity.
              </p>
            </div>
            <div className="student-conduct-card">
              <strong>3. Submission Deadlines</strong>
              <p>
                Examinations must be submitted within the allotted duration. Unsubmitted answers
                are automatically saved when time expires.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

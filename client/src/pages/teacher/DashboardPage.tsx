import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ExamStatus,
  UserRole,
  type ApiSuccess,
  type ClassDto,
  type ExamDto,
  type UserProfileDto,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { useAuthStore } from '../../store/authStore';
import { PortalIcon } from '../../components/ui/PortalIcons';
import { UserAvatar } from '../../components/auth/UserAvatar';
import { ProfilePhotoModal } from '../../components/auth/ProfilePhotoModal';
import { teacherSections } from './teacherNavigation';
import { formatTeacherRole } from './teacherDashboard.utils';
import './TeacherDashboard.css';

export default function TeacherDashboardPage() {
  const authUser = useAuthStore((s) => s.user);
  const [profilePhotoOpen, setProfilePhotoOpen] = useState(false);
  const photoTriggerRef = useRef<HTMLButtonElement>(null);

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
    enabled: !!authUser?.id && authUser.role === UserRole.TEACHER,
    initialData:
      authUser?.id && authUser.role === UserRole.TEACHER && authUser.name
        ? {
            id: authUser.id,
            name: authUser.name,
            email: authUser.email ?? '',
            role: authUser.role,
            ...(authUser.profilePhoto ? { profilePhoto: authUser.profilePhoto } : {}),
          }
        : undefined,
  });

  const classesQuery = useQuery({
    queryKey: ['teacher', 'my-classes', authUser?.id],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ClassDto[] }>>(
        '/academic/my-classes',
      );
      return data.data.items;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.TEACHER,
  });

  const examsQuery = useQuery({
    queryKey: ['teacher', 'exams', authUser?.id],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ExamDto[] }>>(
        '/exams/my-assigned',
      );
      return data.data.items;
    },
    enabled: !!authUser?.id && authUser.role === UserRole.TEACHER,
  });

  const teacher = profileQuery.data;
  const activePhoto = authUser?.profilePhoto;
  const roleLabel = formatTeacherRole(teacher?.role);

  const assignedClasses = classesQuery.data ?? [];
  const allExams = examsQuery.data ?? [];
  const activeExamsCount = allExams.filter((e) => e.status === ExamStatus.ACTIVE).length;
  const pendingGradingCount = allExams.filter((e) => e.status === ExamStatus.CLOSED).length;

  return (
    <>
      <section className="teacher-hero" aria-labelledby="teacher-welcome-title">
        <div className="teacher-hero__intro">
          <span className="teacher-hero__eyebrow">Faculty Workspace</span>
          <h1 id="teacher-welcome-title">Welcome, {teacher?.name || 'Faculty Member'}</h1>
          <p>
            Manage your academic course offerings, prepare assessments, manage examination
            sessions, evaluate student submissions, and analyze cohort performance.
          </p>
        </div>

        <div className="teacher-hero__card">
          <div className="teacher-hero__card-top">
            <UserAvatar
              photoUrl={activePhoto?.url}
              name={teacher?.name ?? authUser?.name}
              fallbackInitial="T"
              size="lg"
              decorative
            />
            <div style={{ minWidth: 0 }}>
              <span className="teacher-hero__card-label">Faculty Account</span>
              <div className="teacher-hero__card-value">
                {teacher?.name || 'Authenticated User'}
              </div>
              <div className="teacher-hero__card-email">
                {teacher?.email || 'Faculty Session'}
              </div>
            </div>
          </div>
          <div className="teacher-hero__card-actions">
            <span className="teacher-status-badge teacher-status-badge--active">
              <span className="status-dot" aria-hidden="true" />
              Active Session
            </span>
            <button
              ref={photoTriggerRef}
              type="button"
              className="teacher-btn-secondary"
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
      <section className="teacher-metrics-grid" aria-label="Faculty overview metrics">
        <div className="teacher-metric-card">
          <span className="teacher-metric-card__label">Account Standing</span>
          <span className="teacher-metric-card__value">{roleLabel}</span>
          <span className="teacher-metric-card__subtext">Authenticated</span>
        </div>

        <div className="teacher-metric-card">
          <span className="teacher-metric-card__label">Assigned Classes</span>
          <span className="teacher-metric-card__value">
            {classesQuery.isPending ? '…' : assignedClasses.length}
          </span>
          <span className="teacher-metric-card__subtext">
            {assignedClasses.length === 1 ? '1 section assigned' : `${assignedClasses.length} sections assigned`}
          </span>
        </div>

        <div className="teacher-metric-card">
          <span className="teacher-metric-card__label">Active Exams</span>
          <span className="teacher-metric-card__value">
            {examsQuery.isPending ? '…' : activeExamsCount}
          </span>
          <span className="teacher-metric-card__subtext">
            {activeExamsCount === 1 ? '1 active assessment' : `${activeExamsCount} active assessments`}
          </span>
        </div>

        <div className="teacher-metric-card">
          <span className="teacher-metric-card__label">Grading Pipeline</span>
          <span className="teacher-metric-card__value">
            {examsQuery.isPending ? '…' : pendingGradingCount}
          </span>
          <span className="teacher-metric-card__subtext">
            {pendingGradingCount === 1 ? '1 awaiting review' : `${pendingGradingCount} awaiting review`}
          </span>
        </div>
      </section>

      {/* Feature Navigation Grid */}
      <section className="admin-page-intro" style={{ marginTop: '32px' }}>
        <span className="admin-page-intro__eyebrow">Navigation</span>
        <h2>Faculty Management Areas</h2>
        <p>Explore your course assignments, assessment creator, question bank, and grading tools.</p>
      </section>

      <section className="admin-feature-grid" aria-label="Faculty workspace modules">
        {teacherSections.map((section) => (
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

      {/* Academic Guidelines */}
      <section
        className="teacher-section-panel"
        aria-labelledby="teacher-guidelines-heading"
        style={{ marginTop: '32px' }}
      >
        <div className="teacher-section-panel__header">
          <div>
            <h2 id="teacher-guidelines-heading">Academic Guidelines &amp; Assessment Standards</h2>
            <p>Institutional policies governing examination conduct and grading integrity.</p>
          </div>
        </div>
        <div className="teacher-section-panel__body">
          <div className="teacher-guidelines-list">
            <div className="teacher-guideline-card">
              <strong>1. Assessment Confidentiality</strong>
              <p>
                Exam questions and answer keys must remain strictly confidential prior to official examination release windows.
              </p>
            </div>
            <div className="teacher-guideline-card">
              <strong>2. Identity Verification</strong>
              <p>
                Ensure all students present their official institutional FID card prior to commencing any examination session.
              </p>
            </div>
            <div className="teacher-guideline-card">
              <strong>3. Grade Submission Timeline</strong>
              <p>
                Final grade rosters must be finalized and submitted within five business days following the conclusion of each examination cycle.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import { ContentState } from '../../components/ui/ContentState';
import { PortalIcon } from '../../components/ui/PortalIcons';
import { getTeacherSection } from './teacherNavigation';
import {
  filterTeacherClasses,
  formatCreditHours,
  formatOccupancy,
  formatTeacherRole,
} from './teacherDashboard.utils';
import { ClassRosterModal } from './ClassRosterModal';
import { TeacherExamsSection } from './exams/TeacherExamsSection';
import { TeacherQuestionBankSection } from './questionBank/TeacherQuestionBankSection';
import { TeacherGradingModal } from './exams/TeacherGradingModal';
import { TeacherExamAnalyticsView } from './exams/TeacherExamAnalyticsView';
import { ChangePasswordModal } from '../../components/auth/ChangePasswordModal';
import { ProfilePhotoControl } from '../../components/auth/ProfilePhotoControl';
import { UserAvatar } from '../../components/auth/UserAvatar';
import './TeacherDashboard.css';

export default function TeacherSectionPage() {
  const { section: sectionParam } = useParams();
  const section = getTeacherSection(sectionParam);

  const authUser = useAuthStore((s) => s.user);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassForRoster, setSelectedClassForRoster] = useState<ClassDto | null>(null);
  const [selectedExamForGrading, setSelectedExamForGrading] = useState<ExamDto | null>(null);
  const [selectedExamForAnalyticsId, setSelectedExamForAnalyticsId] = useState<string>('');
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  // 1. Authenticated teacher profile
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

  // 2. Assigned classes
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

  // 3. Assigned exams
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
  const assignedClasses = classesQuery.data ?? [];
  const assignedExams = examsQuery.data ?? [];
  const filteredClasses = filterTeacherClasses(assignedClasses, searchQuery);

  const selectedAnalyticsExam = assignedExams.find(
    (e) => e.id === selectedExamForAnalyticsId,
  ) ?? assignedExams[0];

  if (!section) {
    return (
      <ContentState
        kind="unavailable"
        title="This faculty page was not found"
        message="Choose an area from the faculty workspace navigation."
      >
        <Link className="admin-text-link" to="/teacher">
          Return to overview
        </Link>
      </ContentState>
    );
  }

  return (
    <div className="teacher-section-container">
      <section className="admin-page-intro" aria-labelledby="teacher-section-title">
        <span className="admin-page-intro__eyebrow">Faculty Workspace</span>
        <h2 id="teacher-section-title">{section.label}</h2>
        <p>{section.description}</p>
      </section>

      {/* Profile Section */}
      {section.key === 'profile' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '20px',
              marginBottom: '24px',
            }}
          >
            <UserAvatar
              photoUrl={authUser?.profilePhoto?.url}
              name={teacher?.name ?? authUser?.name}
              fallbackInitial="T"
              size="lg"
            />
            <div>
              <h3 style={{ margin: 0, fontSize: '20px', color: '#1e293b' }}>
                {teacher?.name || 'Faculty Member'}
              </h3>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>
                {teacher?.email || 'Authenticated Faculty'}
              </p>
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <ProfilePhotoControl
              userId={authUser?.id}
              userName={teacher?.name ?? authUser?.name}
              fallbackInitial="T"
              currentPhoto={authUser?.profilePhoto}
            />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              marginBottom: '24px',
            }}
          >
            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Role Standing</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {formatTeacherRole(teacher?.role)}
              </div>
            </div>
            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Assigned Classes</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {assignedClasses.length} Section{assignedClasses.length === 1 ? '' : 's'}
              </div>
            </div>
            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Managed Examinations</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {assignedExams.length} Assessment{assignedExams.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="admin-form-btn admin-form-btn--primary"
            onClick={() => setChangePasswordOpen(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <PortalIcon name="settings" size={16} />
            Change Account Password
          </button>
        </div>
      )}

      {/* Courses Section */}
      {section.key === 'courses' && (
        <div className="admin-panel">
          <div className="admin-panel__heading" style={{ padding: '18px 24px', borderBottom: '1px solid #f1f5f9' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', color: '#1e293b' }}>
                Assigned Teaching Schedule
              </h3>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '13px' }}>
                Academic courses and laboratory sections under your direct supervision.
              </p>
            </div>
          </div>

          <div style={{ padding: '20px 24px' }}>
            {classesQuery.isPending && (
              <ContentState
                kind="loading"
                title="Loading assigned courses"
                message="Retrieving your assigned course offerings and class sections."
              />
            )}
            {classesQuery.isError && (
              <ContentState
                kind="error"
                title="Could not load courses"
                message="Unable to fetch your teaching assignments. Check your connection and try again."
                onRetry={() => void classesQuery.refetch()}
              />
            )}
            {classesQuery.isSuccess && assignedClasses.length === 0 && (
              <ContentState
                kind="empty"
                title="No course sections currently assigned"
                message="You have no assigned class offerings for the active academic term."
              />
            )}
            {classesQuery.isSuccess && assignedClasses.length > 0 && (
              <>
                <div style={{ marginBottom: '16px' }}>
                  <input
                    type="search"
                    className="admin-form-input"
                    placeholder="Search by course code, title, section, or term…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ maxWidth: '360px' }}
                  />
                </div>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th scope="col">Course Code</th>
                        <th scope="col">Course Title</th>
                        <th scope="col">Section</th>
                        <th scope="col">Term</th>
                        <th scope="col">Credits</th>
                        <th scope="col">Occupancy</th>
                        <th scope="col">Status</th>
                        <th scope="col">Roster</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClasses.map((item) => (
                        <tr key={item.id}>
                          <td className="admin-table__primary">{item.course?.code ?? '—'}</td>
                          <td>
                            <strong>{item.course?.title ?? 'Course Title Unavailable'}</strong>
                            {item.course?.department && (
                              <small style={{ display: 'block', color: '#64748b' }}>
                                {item.course.department}
                              </small>
                            )}
                          </td>
                          <td>
                            <span className="teacher-section-badge">{item.sectionCode}</span>
                          </td>
                          <td>{item.term?.name ?? item.term?.code ?? '—'}</td>
                          <td>{formatCreditHours(item.course?.creditHours)}</td>
                          <td>{formatOccupancy(item.enrolledCount, item.capacity)}</td>
                          <td>
                            <span className={`teacher-status-pill teacher-status-pill--${item.status}`}>
                              <span className="status-dot" aria-hidden="true" />
                              {item.status === 'active' ? 'Active' : 'Archived'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="admin-table-action"
                              onClick={() => setSelectedClassForRoster(item)}
                            >
                              View Roster
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Students / Class Lists Section */}
      {section.key === 'students' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: '18px', color: '#1e293b' }}>
            Class Roster Oversight
          </h3>
          <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: '14px' }}>
            Select any of your assigned class sections to view registered students and institutional FIDs.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '16px',
            }}
          >
            {assignedClasses.map((item) => (
              <div
                key={item.id}
                style={{
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#4f46e5' }}>
                      {item.course?.code}
                    </span>
                    <span className="teacher-section-badge">Section {item.sectionCode}</span>
                  </div>
                  <h4 style={{ margin: '8px 0 4px', fontSize: '15px', color: '#1e293b' }}>
                    {item.course?.title}
                  </h4>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>
                    Term: {item.term?.name ?? item.term?.code ?? 'Current'}
                  </div>
                  <div style={{ fontSize: '13px', color: '#334155', marginTop: '10px' }}>
                    Enrolled Students: <strong>{item.enrolledCount ?? 0}</strong> / {item.capacity}
                  </div>
                </div>

                <button
                  type="button"
                  className="admin-form-btn admin-form-btn--secondary"
                  onClick={() => setSelectedClassForRoster(item)}
                  style={{ marginTop: '16px', width: '100%', justifyContent: 'center' }}
                >
                  Inspect Class Roster
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Exams Section */}
      {section.key === 'exams' && (
        <TeacherExamsSection assignedClasses={assignedClasses} />
      )}

      {/* Question Bank Section */}
      {section.key === 'question-bank' && (
        <TeacherQuestionBankSection
          assignedClasses={assignedClasses}
          currentUserId={teacher?.id}
        />
      )}

      {/* Grading Section */}
      {section.key === 'grading' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
              Examination Submissions &amp; Grading Evaluation
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
              Review submitted candidate sessions, score subjective responses, and finalize grade rosters for administrative publication.
            </p>
          </div>

          {examsQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading grading queue"
              message="Fetching assigned examinations and candidate submission records."
            />
          )}

          {examsQuery.isSuccess && assignedExams.length === 0 && (
            <ContentState
              kind="empty"
              title="No examinations created yet"
              message="Create and schedule course assessments in the Examinations module to receive student submissions for grading."
            />
          )}

          {examsQuery.isSuccess && assignedExams.length > 0 && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Assessment Title</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Total Marks</th>
                    <th scope="col">Pass Marks</th>
                    <th scope="col">Grading Action</th>
                  </tr>
                </thead>
                <tbody>
                  {assignedExams.map((exam) => (
                    <tr key={exam.id}>
                      <td className="admin-table__primary">
                        <strong>{exam.title}</strong>
                        <small style={{ display: 'block', color: '#64748b' }}>
                          {exam.durationMinutes} minutes • {exam.questionCount ?? 0} questions
                        </small>
                      </td>
                      <td>{exam.type}</td>
                      <td>
                        <span className={`teacher-status-pill teacher-status-pill--${exam.status}`}>
                          <span className="status-dot" aria-hidden="true" />
                          {exam.status}
                        </span>
                      </td>
                      <td>{exam.totalMarks}</td>
                      <td>{exam.passingMarks}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-form-btn admin-form-btn--primary"
                          onClick={() => setSelectedExamForGrading(exam)}
                          style={{ padding: '6px 12px', fontSize: '12px' }}
                        >
                          Evaluate Submissions
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Performance Analytics Section */}
      {section.key === 'analytics' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
                Class Performance Analytics
              </h3>
              <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
                Statistical distributions, item difficulty discrimination, and cohort achievement.
              </p>
            </div>

            {assignedExams.length > 0 && (
              <div style={{ minWidth: '240px' }}>
                <label htmlFor="analytics-exam-select" className="sr-only">
                  Select assessment
                </label>
                <select
                  id="analytics-exam-select"
                  className="admin-form-input"
                  value={selectedAnalyticsExam?.id ?? ''}
                  onChange={(e) => setSelectedExamForAnalyticsId(e.target.value)}
                >
                  {assignedExams.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title} ({e.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {assignedExams.length === 0 ? (
            <ContentState
              kind="empty"
              title="No examinations available for analytics"
              message="Analytics require completed student examination sessions to calculate accuracy and cohort performance."
            />
          ) : selectedAnalyticsExam ? (
            <TeacherExamAnalyticsView
              examId={selectedAnalyticsExam.id}
              examTitle={selectedAnalyticsExam.title}
              totalMarks={selectedAnalyticsExam.totalMarks}
            />
          ) : null}
        </div>
      )}

      {/* Notifications Section */}
      {section.key === 'notifications' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '18px', color: '#1e293b' }}>
            Faculty Announcements &amp; Notifications
          </h3>
          <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: '14px' }}>
            Review institutional notifications, exam scheduling updates, and system alerts. Use the notification bell in the top navigation bar for live unread notices.
          </p>
          <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <PortalIcon name="notifications" size={24} />
              <div>
                <strong>Notification Service Active</strong>
                <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: '13px' }}>
                  Real-time push alerts and unread indicators are synchronized with your authenticated session.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Settings Section */}
      {section.key === 'settings' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: '18px', color: '#1e293b' }}>
            Account &amp; Security Settings
          </h3>
          <p style={{ margin: '0 0 24px', color: '#64748b', fontSize: '14px' }}>
            Manage your faculty account credentials, password requirements, and active session security.
          </p>

          <div style={{ maxWidth: '500px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Signed in as</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b', marginTop: '4px' }}>
                {teacher?.name} ({teacher?.email})
              </div>
            </div>

            <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Password Security</div>
              <p style={{ margin: '4px 0 12px', fontSize: '13px', color: '#64748b' }}>
                Passwords must contain at least 8 characters, including uppercase, lowercase, numbers, and symbols.
              </p>
              <button
                type="button"
                className="admin-form-btn admin-form-btn--primary"
                onClick={() => setChangePasswordOpen(true)}
              >
                Change Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <ClassRosterModal
        isOpen={Boolean(selectedClassForRoster)}
        classSection={selectedClassForRoster}
        onClose={() => setSelectedClassForRoster(null)}
      />

      <TeacherGradingModal
        isOpen={Boolean(selectedExamForGrading)}
        exam={selectedExamForGrading}
        onClose={() => setSelectedExamForGrading(null)}
        onStatusChanged={() => {
          void examsQuery.refetch();
        }}
      />

      <ChangePasswordModal
        isOpen={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}

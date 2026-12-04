import { useState, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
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
import { ContentState } from '../../components/ui/ContentState';
import { PortalIcon } from '../../components/ui/PortalIcons';
import { getStudentSection } from './studentNavigation';
import {
  filterStudentEnrollments,
  filterStudentResults,
  formatScorePercentage,
  formatStudentEnrollmentDate,
  getStudentEnrollmentBadgeClass,
  getStudentEnrollmentStatusLabel,
  getStudentExamSittingAction,
  getStudentExamStatusBadgeClass,
  getStudentExamStatusLabel,
  getStudentResultBadgeClass,
  getStudentResultStatusLabel,
} from './studentDashboard.utils';
import { StudentExamResultModal } from './StudentExamResultModal';
import { StudentAcademicHistorySection } from './StudentAcademicHistorySection';
import { ChangePasswordModal } from '../../components/auth/ChangePasswordModal';
import { ProfilePhotoControl } from '../../components/auth/ProfilePhotoControl';
import { UserAvatar } from '../../components/auth/UserAvatar';
import './StudentDashboard.css';

export default function StudentSectionPage() {
  const { section: sectionParam } = useParams();
  const section = getStudentSection(sectionParam);
  const navigate = useNavigate();

  const authUser = useAuthStore((s) => s.user);
  const [coursesSearch, setCoursesSearch] = useState('');
  const [resultsSearch, setResultsSearch] = useState('');
  const [selectedResultExamId, setSelectedResultExamId] = useState<string | null>(null);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState('');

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

  const filteredEnrollments = useMemo(() => {
    return filterStudentEnrollments(enrollments, coursesSearch);
  }, [enrollments, coursesSearch]);

  const filteredResults = useMemo(() => {
    return filterStudentResults(publishedResults, resultsSearch);
  }, [publishedResults, resultsSearch]);

  const handleCopyFid = async (fid?: string) => {
    if (!fid) return;
    try {
      await navigator.clipboard.writeText(fid);
      setCopyFeedback('FID copied to clipboard!');
      setTimeout(() => setCopyFeedback(''), 3000);
    } catch {
      setCopyFeedback('Failed to copy FID.');
      setTimeout(() => setCopyFeedback(''), 3000);
    }
  };

  if (!section) {
    return (
      <ContentState
        kind="unavailable"
        title="This student page was not found"
        message="Choose an area from the student workspace navigation."
      >
        <Link className="admin-text-link" to="/student">
          Return to overview
        </Link>
      </ContentState>
    );
  }

  return (
    <div className="student-section-container">
      <section className="admin-page-intro" aria-labelledby="student-section-title">
        <span className="admin-page-intro__eyebrow">Student Workspace</span>
        <h2 id="student-section-title">{section.label}</h2>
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
              name={student?.name ?? authUser?.name}
              fallbackInitial="S"
              size="lg"
            />
            <div>
              <h3 style={{ margin: 0, fontSize: '20px', color: '#1e293b' }}>
                {student?.name || 'Registered Student'}
              </h3>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>
                {student?.email || 'Student Account'}
              </p>
            </div>
          </div>

          <div style={{ marginBottom: '24px' }}>
            <ProfilePhotoControl
              userId={authUser?.id}
              userName={student?.name ?? authUser?.name}
              fallbackInitial="S"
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
            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Student FID</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <span style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b' }}>
                  {student?.studentFid || 'Not assigned'}
                </span>
                {student?.studentFid && (
                  <button
                    type="button"
                    className="admin-table-action"
                    onClick={() => void handleCopyFid(student.studentFid)}
                    style={{ fontSize: '11px', padding: '2px 8px' }}
                  >
                    Copy
                  </button>
                )}
              </div>
              {copyFeedback && (
                <div style={{ fontSize: '11px', color: '#16a34a', marginTop: '4px' }}>{copyFeedback}</div>
              )}
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Application Status</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#065f46', marginTop: '4px' }}>
                {student?.applicationStatus === 'approved'
                  ? 'Approved'
                  : student?.applicationStatus ?? 'Active'}
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Account Status</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {student?.status === 'active' ? 'Active' : student?.status ?? 'Active'}
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Registered On</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {student?.createdAt ? formatStudentEnrollmentDate(student.createdAt) : 'Recorded'}
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Enrolled Courses</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {enrollments.length} Course{enrollments.length === 1 ? '' : 's'}
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Published Results</div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginTop: '4px' }}>
                {publishedResults.length} Assessment{publishedResults.length === 1 ? '' : 's'}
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
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
              Active Course Registrations
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
              Official courses and class sections you are enrolled in for the current academic period.
            </p>
          </div>

          {enrollmentsQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading enrolled courses"
              message="Fetching your official course registrations from the academic service."
            />
          )}

          {enrollmentsQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load courses"
              message="Unable to retrieve your enrollments. Please check your network connection and try again."
              onRetry={() => void enrollmentsQuery.refetch()}
            />
          )}

          {enrollmentsQuery.isSuccess && enrollments.length === 0 && (
            <ContentState
              kind="empty"
              title="No enrolled courses"
              message="You are not currently enrolled in any academic courses for this term."
            />
          )}

          {enrollmentsQuery.isSuccess && enrollments.length > 0 && (
            <>
              <div style={{ marginBottom: '16px' }}>
                <input
                  type="search"
                  className="admin-form-input"
                  placeholder="Search enrolled courses by title, code, or section…"
                  value={coursesSearch}
                  onChange={(e) => setCoursesSearch(e.target.value)}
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
                      <th scope="col">Capacity</th>
                      <th scope="col">Standing</th>
                      <th scope="col">Enrolled Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEnrollments.map((enr) => (
                      <tr key={enr.id}>
                        <td className="admin-table__primary">
                          {enr.class?.courseCode ?? '—'}
                        </td>
                        <td>
                          <strong>{enr.class?.courseTitle ?? 'Course Title Unavailable'}</strong>
                          {enr.class?.department && (
                            <small style={{ display: 'block', color: '#64748b' }}>
                              {enr.class.department}
                            </small>
                          )}
                        </td>
                        <td>
                          <span className="teacher-section-badge">
                            {enr.class?.sectionCode ?? 'A'}
                          </span>
                        </td>
                        <td>{enr.class?.termName ?? enr.class?.termCode ?? 'Current'}</td>
                        <td>{enr.class?.capacity ? `${enr.class.enrolledCount} / ${enr.class.capacity}` : '—'}</td>
                        <td>
                          <span className={getStudentEnrollmentBadgeClass(enr.status)}>
                            <span className="status-dot" aria-hidden="true" />
                            {getStudentEnrollmentStatusLabel(enr.status)}
                          </span>
                        </td>
                        <td>{formatStudentEnrollmentDate(enr.enrolledAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Exams Section */}
      {section.key === 'exams' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
              Scheduled &amp; Active Examinations
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
              Exams scheduled for your enrolled courses. Click &quot;Start Examination&quot; or &quot;Resume Examination&quot; during an active examination window.
            </p>
          </div>

          {examsQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading examinations"
              message="Checking for scheduled, active, and upcoming assessments."
            />
          )}

          {examsQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load examinations"
              message="Unable to fetch scheduled exams. Check your connection and try again."
              onRetry={() => void examsQuery.refetch()}
            />
          )}

          {examsQuery.isSuccess && scheduledExams.length === 0 && (
            <ContentState
              kind="empty"
              title="No examinations scheduled"
              message="There are currently no examinations scheduled for your enrolled courses."
            />
          )}

          {examsQuery.isSuccess && scheduledExams.length > 0 && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Assessment Title</th>
                    <th scope="col">Course</th>
                    <th scope="col">Window / Schedule</th>
                    <th scope="col">Duration</th>
                    <th scope="col">Marks</th>
                    <th scope="col">Status</th>
                    <th scope="col">Sitting Action</th>
                  </tr>
                </thead>
                <tbody>
                  {scheduledExams.map((item) => {
                    const action = getStudentExamSittingAction(item.sittingStatus);
                    return (
                      <tr key={item.id}>
                        <td className="admin-table__primary">
                          <strong>{item.title}</strong>
                          <small style={{ display: 'block', color: '#64748b' }}>
                            {item.type} • {item.questionCount ?? 0} questions
                          </small>
                        </td>
                        <td>
                          <strong>{item.course?.code ?? '—'}</strong>
                          {item.course?.title && (
                            <small style={{ display: 'block', color: '#64748b' }}>
                              {item.course.title}
                            </small>
                          )}
                        </td>
                        <td>
                          {formatStudentEnrollmentDate(item.availableFrom)}
                        </td>
                        <td>{item.durationMinutes} mins</td>
                        <td>{item.totalMarks} pts</td>
                        <td>
                          <span className={getStudentExamStatusBadgeClass(item.sittingStatus)}>
                            <span className="status-dot" aria-hidden="true" />
                            {getStudentExamStatusLabel(item.sittingStatus)}
                          </span>
                        </td>
                        <td>
                          {action.enabled ? (
                            <button
                              type="button"
                              className="admin-form-btn admin-form-btn--primary"
                              onClick={() => navigate(`/student/exams/${item.id}`)}
                              style={{ padding: '6px 12px', fontSize: '12px' }}
                            >
                              {action.label}
                            </button>
                          ) : (
                            <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                              {action.label}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Grades & Results Section */}
      {section.key === 'results' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
              Published Grades &amp; Examination Results
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
              Officially published scores, marks, percentages, letter grades, and printable result slips.
            </p>
          </div>

          {resultsQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading grades and results"
              message="Retrieving your official published examination results."
            />
          )}

          {resultsQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load results"
              message="Unable to fetch published grades. Please check your connection and try again."
              onRetry={() => void resultsQuery.refetch()}
            />
          )}

          {resultsQuery.isSuccess && publishedResults.length === 0 && (
            <ContentState
              kind="empty"
              title="No published results yet"
              message="Your examination grades will appear here once faculty complete grading and administrators approve publication."
            />
          )}

          {resultsQuery.isSuccess && publishedResults.length > 0 && (
            <>
              <div style={{ marginBottom: '16px' }}>
                <input
                  type="search"
                  className="admin-form-input"
                  placeholder="Search published results by course title, code, or exam…"
                  value={resultsSearch}
                  onChange={(e) => setResultsSearch(e.target.value)}
                  style={{ maxWidth: '360px' }}
                />
              </div>

              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">Examination</th>
                      <th scope="col">Course</th>
                      <th scope="col">Score / Marks</th>
                      <th scope="col">Percentage</th>
                      <th scope="col">Letter Grade</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Published Date</th>
                      <th scope="col">Result Slip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResults.map((result) => (
                      <tr key={result.examId}>
                        <td className="admin-table__primary">
                          <strong>{result.examTitle}</strong>
                        </td>
                        <td>
                          <strong>{result.courseCode ?? '—'}</strong>
                          {result.courseTitle && (
                            <small style={{ display: 'block', color: '#64748b' }}>
                              {result.courseTitle}
                            </small>
                          )}
                        </td>
                        <td>
                          <strong>{result.totalScore}</strong> / {result.totalPossibleMarks}
                        </td>
                        <td>
                          {formatScorePercentage(result.totalScore, result.totalPossibleMarks, result.percentage)}
                        </td>
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                              background: '#f1f5f9',
                              color: '#334155',
                            }}
                          >
                            {result.letterGrade || '—'}
                          </span>
                        </td>
                        <td>
                          <span className={getStudentResultBadgeClass(result.passed)}>
                            <span className="status-dot" aria-hidden="true" />
                            {getStudentResultStatusLabel(result.passed)}
                          </span>
                        </td>
                        <td>{formatStudentEnrollmentDate(result.publishedAt)}</td>
                        <td>
                          <button
                            type="button"
                            className="admin-table-action"
                            onClick={() => setSelectedResultExamId(result.examId)}
                          >
                            View Slip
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
      )}

      {/* Academic History Section */}
      {section.key === 'history' && (
        <StudentAcademicHistorySection />
      )}

      {/* Result Slips Section */}
      {section.key === 'result-slips' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '18px', color: '#1e293b' }}>
              Official Institutional Result Slips
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
              Generate, preview, and print official result slips for any of your completed and published examinations.
            </p>
          </div>

          {publishedResults.length === 0 ? (
            <ContentState
              kind="empty"
              title="No result slips available"
              message="Result slips are generated only for officially published exam results. Once your grades are approved and published, slips can be generated here."
            />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '16px',
              }}
            >
              {publishedResults.map((result) => (
                <div
                  key={result.examId}
                  style={{
                    background: 'white',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#4f46e5' }}>
                        {result.courseCode}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          background: result.passed ? '#dcfce7' : '#fee2e2',
                          color: result.passed ? '#166534' : '#991b1b',
                          fontWeight: 600,
                        }}
                      >
                        Grade: {result.letterGrade || '—'}
                      </span>
                    </div>

                    <h4 style={{ margin: '10px 0 6px', fontSize: '16px', color: '#1e293b' }}>
                      {result.examTitle}
                    </h4>
                    <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#64748b' }}>
                      {result.courseTitle}
                    </p>

                    <div style={{ fontSize: '13px', color: '#334155' }}>
                      Score: <strong>{result.totalScore}</strong> / {result.totalPossibleMarks} (
                      {formatScorePercentage(result.totalScore, result.totalPossibleMarks, result.percentage)})
                    </div>
                  </div>

                  <button
                    type="button"
                    className="admin-form-btn admin-form-btn--primary"
                    onClick={() => setSelectedResultExamId(result.examId)}
                    style={{ marginTop: '16px', justifyContent: 'center' }}
                  >
                    Print / Inspect Result Slip
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Notifications Section */}
      {section.key === 'notifications' && (
        <div className="admin-panel" style={{ padding: '24px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '18px', color: '#1e293b' }}>
            Student Announcements &amp; Notifications
          </h3>
          <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: '14px' }}>
            Official notices regarding published results, exam schedules, and institutional announcements.
          </p>
          <div style={{ background: '#f8fafc', padding: '20px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <PortalIcon name="notifications" size={24} />
              <div>
                <strong>Notifications Synchronized</strong>
                <p style={{ margin: '2px 0 0', color: '#64748b', fontSize: '13px' }}>
                  Your account receives real-time notifications when examination results are published or schedules are updated.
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
            Manage your student credentials, institutional identification, and password security.
          </p>

          <div style={{ maxWidth: '500px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Signed in as</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b', marginTop: '4px' }}>
                {student?.name} ({student?.email})
              </div>
              <div style={{ fontSize: '13px', color: '#4f46e5', fontWeight: 600, marginTop: '2px' }}>
                FID: {student?.studentFid || 'Not assigned'}
              </div>
            </div>

            <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>Password Security</div>
              <p style={{ margin: '4px 0 12px', fontSize: '13px', color: '#64748b' }}>
                Protect your examination access. Passwords must be at least 8 characters with letters, numbers, and symbols.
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

      {/* Result Slip Modal */}
      <StudentExamResultModal
        examId={selectedResultExamId}
        isOpen={Boolean(selectedResultExamId)}
        onClose={() => setSelectedResultExamId(null)}
      />

      <ChangePasswordModal
        isOpen={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}

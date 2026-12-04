import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { ApiSuccess } from '@exam-system/shared';
import { Link, useParams } from 'react-router-dom';
import { AdminModuleIcon } from '../../components/admin/AdminFeatureCard';
import { ContentState } from '../../components/ui/ContentState';
import { apiClient } from '../../lib/axios';
import { adminSections, getAdminSection } from './adminNavigation';
import { AcademicManagementSection } from './academic/AcademicManagementSection';
import { TeacherManagementSection } from './teachers/TeacherManagementSection';
import { AdminExamsSection } from './exams/AdminExamsSection';
import { AdminQuestionBankSection } from './questionBank/AdminQuestionBankSection';
import { AdminResultsSection } from './results/AdminResultsSection';
import { StudentRegistrationPortalSection } from './portal/StudentRegistrationPortalSection';

interface PendingApplicant {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

interface DecisionResponse {
  id: string;
  applicationStatus: string;
  studentFid?: string;
}

function formattedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export default function AdminSectionPage() {
  const { section: sectionParam } = useParams();
  const section =
    getAdminSection(sectionParam) ??
    adminSections.find((item) => item.key === sectionParam);
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [activeDecision, setActiveDecision] = useState<{
    id: string;
    decision: 'approved' | 'rejected';
  } | null>(null);

  const applications = useQuery({
    queryKey: ['admin', 'pending-applications'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: PendingApplicant[] }>>(
        '/users/students/pending',
      );
      return data.data.items;
    },
    enabled: section?.key === 'applications',
  });

  const decisionMutation = useMutation({
    mutationFn: async ({
      studentId,
      decision,
    }: {
      studentId: string;
      decision: 'approved' | 'rejected';
      studentName: string;
    }) => {
      const { data } = await apiClient.patch<ApiSuccess<DecisionResponse>>(
        `/users/students/${studentId}/decision`,
        { decision },
      );
      return data.data;
    },
    onMutate: ({ studentId, decision }) => {
      setActiveDecision({ id: studentId, decision });
    },
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'pending-applications'],
      });
      if (variables.decision === 'approved') {
        const fidDetail = data.studentFid ? ` Assigned FID: ${data.studentFid}.` : '';
        setFeedback({
          type: 'success',
          message: `Application for ${variables.studentName} approved.${fidDetail}`,
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: `Application for ${variables.studentName} rejected.`,
      });
    },
    onError: (error) => {
      let message = 'Could not process decision. Try again.';
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 409) {
          message = 'This application was already decided by another administrator.';
          void queryClient.invalidateQueries({
            queryKey: ['admin', 'pending-applications'],
          });
        } else if (
          error.response?.data &&
          typeof error.response.data === 'object' &&
          'error' in error.response.data
        ) {
          const apiError = (error.response.data as { error?: { message?: string } })
            .error;
          if (apiError?.message) message = apiError.message;
        }
      }
      setFeedback({ type: 'error', message });
    },
    onSettled: () => {
      setActiveDecision(null);
    },
  });

  if (!section) {
    return (
      <ContentState
        kind="unavailable"
        title="This admin page was not found"
        message="Choose an area from the administration navigation."
      >
        <Link className="admin-text-link" to="/admin">Return to overview</Link>
      </ContentState>
    );
  }

  return (
    <>
      <section className="admin-page-intro" aria-labelledby="admin-section-title">
        <span className="admin-page-intro__eyebrow">Administration</span>
        <h2 id="admin-section-title">{section.label}</h2>
        <p>{section.description}</p>
      </section>

      <section className="admin-panel admin-section-panel">
        <div className="admin-panel__heading">
          <div className="admin-section-heading">
            <span className="admin-feature-card__icon">
              <AdminModuleIcon name={section.icon} />
            </span>
            <div>
              <h2>{section.label}</h2>
              <p>
                {section.available
                  ? section.key === 'applications'
                    ? 'Pending student applications from the account service.'
                    : section.key === 'registration-portal'
                      ? 'Configure whether new students can submit registration applications.'
                      : section.key === 'teachers'
                      ? 'Teacher directory and account management from the user service.'
                      : section.key === 'courses'
                        ? 'Course catalog, academic terms, and class sections.'
                        : section.key === 'question-bank'
                          ? 'Institutional question bank oversight, course curation, and version audit.'
                          : section.key === 'results' || section.key === 'grading'
                            ? 'Review completed gradings and approve publication of student results.'
                            : 'Examination oversight, schedule review, and session monitoring.'
                  : 'This area is shown for navigation, but its data service is not available yet.'}
              </p>
            </div>
          </div>
          <span
            className={`admin-feature-card__status ${
              section.available
                ? 'admin-feature-card__status--available'
                : 'admin-feature-card__status--unavailable'
            }`}
          >
            <span className="status-dot" aria-hidden="true" />
            {section.available ? 'Connected' : 'Not connected'}
          </span>
        </div>

        {feedback && (
          <div
            className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
            role={feedback.type === 'error' ? 'alert' : 'status'}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              className="admin-feedback-banner__close"
              aria-label="Dismiss notification"
              onClick={() => setFeedback(null)}
            >
              ×
            </button>
          </div>
        )}

        {!section.available && (
          <ContentState
            kind="unavailable"
            title={`${section.label} is not available yet`}
            message="There is no backend endpoint for this module yet. No sample data or actions are shown."
          />
        )}

        {section.key === 'registration-portal' && <StudentRegistrationPortalSection />}
        {section.key === 'teachers' && <TeacherManagementSection />}
        {section.key === 'courses' && <AcademicManagementSection />}
        {section.key === 'exams' && <AdminExamsSection />}
        {section.key === 'question-bank' && <AdminQuestionBankSection />}
        {(section.key === 'results' || section.key === 'grading') && <AdminResultsSection />}

        {section.key === 'applications' && (
          <StudentRegistrationPortalSection embedded />
        )}

        {section.key === 'applications' && applications.isPending && (
          <ContentState
            kind="loading"
            title="Loading applications"
            message="Fetching the latest pending applications."
          />
        )}
        {section.key === 'applications' && applications.isError && (
          <ContentState
            kind="error"
            title="Could not load applications"
            message="Check your connection and administrator session, then try again."
            onRetry={() => void applications.refetch()}
          />
        )}
        {section.key === 'applications' && applications.isSuccess && applications.data.length === 0 && (
          <ContentState
            kind="empty"
            title="No pending applications"
            message="There are currently no student applications waiting for review."
          />
        )}
        {section.key === 'applications' && applications.isSuccess && applications.data.length > 0 && (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="admin-table__caption">
                Pending student applications
              </caption>
              <thead>
                <tr>
                  <th scope="col">Applicant</th>
                  <th scope="col">University email</th>
                  <th scope="col">Applied</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {applications.data.map((applicant) => {
                  const isCurrentApproving =
                    activeDecision?.id === applicant.id &&
                    activeDecision.decision === 'approved';
                  const isCurrentRejecting =
                    activeDecision?.id === applicant.id &&
                    activeDecision.decision === 'rejected';
                  const isRowDisabled = decisionMutation.isPending;

                  return (
                    <tr key={applicant.id}>
                      <td className="admin-table__primary">{applicant.name}</td>
                      <td>{applicant.email}</td>
                      <td>{formattedDate(applicant.createdAt)}</td>
                      <td>
                        <span className="admin-status-pill">
                          <span className="status-dot" aria-hidden="true" />
                          Pending review
                        </span>
                      </td>
                      <td>
                        <div className="admin-table__actions">
                          <button
                            type="button"
                            className="admin-btn-action admin-btn-action--approve"
                            disabled={isRowDisabled}
                            aria-label={`Approve ${applicant.name}`}
                            onClick={() =>
                              decisionMutation.mutate({
                                studentId: applicant.id,
                                decision: 'approved',
                                studentName: applicant.name,
                              })
                            }
                          >
                            {isCurrentApproving ? 'Approving…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn-action admin-btn-action--reject"
                            disabled={isRowDisabled}
                            aria-label={`Reject ${applicant.name}`}
                            onClick={() =>
                              decisionMutation.mutate({
                                studentId: applicant.id,
                                decision: 'rejected',
                                studentName: applicant.name,
                              })
                            }
                          >
                            {isCurrentRejecting ? 'Rejecting…' : 'Reject'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

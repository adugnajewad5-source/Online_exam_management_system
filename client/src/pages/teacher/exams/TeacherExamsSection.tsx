import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ExamStatus,
  type ClassDto,
  type ExamDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { ContentState } from '../../../components/ui/ContentState';
import {
  filterTeacherExams,
  formatExamDate,
  formatExamDuration,
  getExamErrorMessage,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
} from './teacherExams.utils';
import { CreateExamModal } from './CreateExamModal';
import { EditExamModal } from './EditExamModal';
import { QuestionManagerModal } from './QuestionManagerModal';
import { ScheduleExamModal } from './ScheduleExamModal';
import { DeleteExamModal } from './DeleteExamModal';
import { TeacherGradingModal } from './TeacherGradingModal';

interface TeacherExamsSectionProps {
  assignedClasses: ClassDto[];
}

export function TeacherExamsSection({ assignedClasses }: TeacherExamsSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedExamForEdit, setSelectedExamForEdit] = useState<ExamDto | null>(null);
  const [selectedExamForQuestions, setSelectedExamForQuestions] = useState<ExamDto | null>(null);
  const [selectedExamForSchedule, setSelectedExamForSchedule] = useState<ExamDto | null>(null);
  const [selectedExamForDelete, setSelectedExamForDelete] = useState<ExamDto | null>(null);
  const [selectedExamForGrading, setSelectedExamForGrading] = useState<ExamDto | null>(null);

  // Success toast or banner
  const [notification, setNotification] = useState<string | null>(null);

  const examsQuery = useQuery({
    queryKey: ['teacher', 'exams'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ExamDto[] }>>(
        '/exams/my-assigned',
      );
      return data.data.items;
    },
  });

  const allExams = useMemo(() => examsQuery.data ?? [], [examsQuery.data]);

  const filteredExams = useMemo(
    () => filterTeacherExams(allExams, searchQuery, statusFilter, classFilter),
    [allExams, searchQuery, statusFilter, classFilter],
  );

  const activeClasses = useMemo(
    () => assignedClasses.filter((c) => c.status === 'active'),
    [assignedClasses],
  );

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification((curr) => (curr === msg ? null : curr));
    }, 6000);
  };

  return (
    <section
      className="teacher-section-panel"
      aria-labelledby="teacher-exams-heading"
    >
      <div className="teacher-section-panel__header">
        <div>
          <h2 id="teacher-exams-heading">Examination Administration &amp; Assessment</h2>
          <p>Prepare assessment papers, manage question banks, schedule sittings, and view examination rosters.</p>
        </div>
        <button
          type="button"
          className="teacher-btn-primary"
          onClick={() => setIsCreateOpen(true)}
          disabled={activeClasses.length === 0}
          title={activeClasses.length === 0 ? 'You need at least one assigned class section to create exams' : undefined}
        >
          + Create Examination
        </button>
      </div>

      <div className="teacher-section-panel__body">
        {notification && (
          <div className="teacher-success-banner" role="status">
            <span>✓</span> {notification}
          </div>
        )}

        {examsQuery.isPending && (
          <ContentState
            kind="loading"
            title="Loading examinations"
            message="Retrieving your scheduled assessments and question banks from the institutional service."
          />
        )}

        {examsQuery.isError && (
          <ContentState
            kind="error"
            title="Unable to load examinations"
            message={getExamErrorMessage(examsQuery.error, 'Could not retrieve faculty examinations.')}
            onRetry={() => void examsQuery.refetch()}
            actionLabel="Retry"
          />
        )}

        {examsQuery.isSuccess && allExams.length === 0 && (
          <ContentState
            kind="empty"
            title="No examinations created yet"
            message="You have not created any examinations or quizzes for your assigned classes. Click '+ Create Examination' to draft your first assessment paper."
          />
        )}

        {examsQuery.isSuccess && allExams.length > 0 && (
          <>
            {/* Filter and Search Toolbar */}
            <div className="teacher-exams-toolbar" role="region" aria-label="Examination filters and search">
              <div className="teacher-exams-toolbar__search">
                <label htmlFor="teacher-exam-search" className="sr-only">
                  Search examinations
                </label>
                <input
                  id="teacher-exam-search"
                  type="search"
                  className="teacher-search-input"
                  placeholder="Search by assessment title, course code, title, or section…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="teacher-exams-toolbar__filters">
                <label htmlFor="teacher-exam-status-filter" className="sr-only">
                  Filter by examination status
                </label>
                <select
                  id="teacher-exam-status-filter"
                  className="teacher-filter-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">All Statuses ({allExams.length})</option>
                  <option value={ExamStatus.DRAFT}>Draft</option>
                  <option value={ExamStatus.SCHEDULED}>Scheduled</option>
                  <option value={ExamStatus.ACTIVE}>In Progress</option>
                  <option value={ExamStatus.CLOSED}>Closed</option>
                  <option value={ExamStatus.GRADING_COMPLETE}>Grading Complete</option>
                  <option value={ExamStatus.PUBLISHED}>Published</option>
                </select>

                <label htmlFor="teacher-exam-class-filter" className="sr-only">
                  Filter by assigned class section
                </label>
                <select
                  id="teacher-exam-class-filter"
                  className="teacher-filter-select"
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                >
                  <option value="all">All Classes</option>
                  {activeClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.course?.code ?? 'Course'} · Sec {cls.sectionCode}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredExams.length === 0 ? (
              <ContentState
                kind="empty"
                title="No matching examinations"
                message="No examinations match your current search and filter criteria. Try clearing or relaxing your filters."
              />
            ) : (
              <div className="teacher-table-wrap">
                <table className="teacher-table">
                  <caption className="teacher-table__caption">
                    Faculty Assessment Papers ({filteredExams.length} shown)
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Assessment Title</th>
                      <th scope="col">Course &amp; Section</th>
                      <th scope="col">Type</th>
                      <th scope="col">Schedule Window</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Questions</th>
                      <th scope="col">Marks</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExams.map((item) => {
                      const isDraft = item.status === ExamStatus.DRAFT;
                      return (
                        <tr key={item.id}>
                          <td className="teacher-table__primary">
                            <div>
                              <strong>{item.title}</strong>
                              {item.instructions && (
                                <small className="teacher-table__subtext" title={item.instructions}>
                                  {item.instructions.length > 60
                                    ? `${item.instructions.slice(0, 60)}…`
                                    : item.instructions}
                                </small>
                              )}
                            </div>
                          </td>
                          <td>
                            <div>
                              <span>{item.course?.code ?? '—'}</span>{' '}
                              <span className="teacher-section-badge">
                                Sec {item.class?.sectionCode ?? '—'}
                              </span>
                              <small className="teacher-table__subtext">
                                {item.course?.title ?? 'Class Offering'}
                              </small>
                            </div>
                          </td>
                          <td>
                            <span className="teacher-type-pill">
                              {getExamTypeLabel(item.type)}
                            </span>
                          </td>
                          <td>
                            <div className="teacher-schedule-cell">
                              <div>
                                <small>From:</small> {formatExamDate(item.availableFrom)}
                              </div>
                              <div>
                                <small>To:</small> {formatExamDate(item.availableTo)}
                              </div>
                            </div>
                          </td>
                          <td>{formatExamDuration(item.durationMinutes)}</td>
                          <td>
                            <button
                              type="button"
                              className="teacher-btn-link"
                              onClick={() => setSelectedExamForQuestions(item)}
                              title="Open question bank"
                            >
                              <strong>{item.questionCount ?? 0}</strong> item{item.questionCount === 1 ? '' : 's'}
                            </button>
                          </td>
                          <td>
                            <strong>{item.totalMarks}</strong> pts
                            {item.passingMarks && (
                              <small className="teacher-table__subtext">
                                Pass: {item.passingMarks}
                              </small>
                            )}
                          </td>
                          <td>
                            <span className={getExamStatusBadgeClass(item.status)}>
                              <span className="status-dot" aria-hidden="true" />
                              {getExamStatusLabel(item.status)}
                            </span>
                          </td>
                          <td>
                            <div className="teacher-row-actions">
                              <button
                                type="button"
                                className="teacher-btn-action"
                                onClick={() => setSelectedExamForQuestions(item)}
                                aria-label={`Manage questions for ${item.title}`}
                              >
                                📋 Questions
                              </button>

                              {isDraft ? (
                                <>
                                  <button
                                    type="button"
                                    className="teacher-btn-action"
                                    onClick={() => setSelectedExamForEdit(item)}
                                    aria-label={`Edit ${item.title}`}
                                  >
                                    ✏️ Edit
                                  </button>
                                  <button
                                    type="button"
                                    className="teacher-btn-action teacher-btn-action--schedule"
                                    onClick={() => setSelectedExamForSchedule(item)}
                                    aria-label={`Schedule ${item.title}`}
                                  >
                                    🚀 Schedule
                                  </button>
                                  <button
                                    type="button"
                                    className="teacher-btn-action teacher-btn-action--danger"
                                    onClick={() => setSelectedExamForDelete(item)}
                                    aria-label={`Delete ${item.title}`}
                                  >
                                    🗑️
                                  </button>
                                </>
                              ) : (
                                <>
                                  {(item.status === ExamStatus.CLOSED ||
                                    item.status === ExamStatus.GRADING_COMPLETE ||
                                    item.status === ExamStatus.PUBLISHED) && (
                                    <button
                                      type="button"
                                      className="teacher-btn-action teacher-btn-action--schedule"
                                      onClick={() => setSelectedExamForGrading(item)}
                                      aria-label={`Grade sittings for ${item.title}`}
                                    >
                                      📝 Grading
                                    </button>
                                  )}
                                  <span className="teacher-locked-notice" title="Examination locked once scheduled">
                                    🔒 Locked
                                  </span>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Modals ─────────────────────────────────────────────────── */}
      <CreateExamModal
        isOpen={isCreateOpen}
        assignedClasses={assignedClasses}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(created) => {
          showNotification(`Draft examination "${created.title}" created successfully.`);
          setSelectedExamForQuestions(created);
        }}
      />

      <EditExamModal
        isOpen={Boolean(selectedExamForEdit)}
        exam={selectedExamForEdit}
        onClose={() => setSelectedExamForEdit(null)}
        onSuccess={() => {
          showNotification('Examination settings updated successfully.');
        }}
      />

      <QuestionManagerModal
        isOpen={Boolean(selectedExamForQuestions)}
        exam={selectedExamForQuestions}
        onClose={() => setSelectedExamForQuestions(null)}
      />

      <ScheduleExamModal
        isOpen={Boolean(selectedExamForSchedule)}
        exam={selectedExamForSchedule}
        onClose={() => setSelectedExamForSchedule(null)}
        onSuccess={(sched) => {
          showNotification(`Examination "${sched.title ?? 'Assessment'}" scheduled successfully.`);
        }}
      />

      <DeleteExamModal
        isOpen={Boolean(selectedExamForDelete)}
        exam={selectedExamForDelete}
        onClose={() => setSelectedExamForDelete(null)}
        onSuccess={() => {
          showNotification('Examination draft and associated questions were deleted.');
        }}
      />

      <TeacherGradingModal
        isOpen={Boolean(selectedExamForGrading)}
        exam={selectedExamForGrading}
        onClose={() => setSelectedExamForGrading(null)}
        onStatusChanged={(newStatus) => {
          showNotification(`Examination status updated to ${newStatus}.`);
          void examsQuery.refetch();
        }}
      />
    </section>
  );
}


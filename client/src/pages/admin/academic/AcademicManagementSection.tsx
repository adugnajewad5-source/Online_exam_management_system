import { useState } from 'react';
import { CoursesTab } from './courses/CoursesTab';
import { TermsTab } from './terms/TermsTab';
import { SectionsTab } from './sections/SectionsTab';
import { EnrollmentsTab } from './enrollments/EnrollmentsTab';

type AcademicTab = 'courses' | 'terms' | 'classes' | 'enrollments';

export function AcademicManagementSection() {
  const [activeTab, setActiveTab] = useState<AcademicTab>('courses');

  return (
    <div className="admin-academic-workspace">
      <div
        role="tablist"
        aria-label="Academic management modules"
        className="admin-tabs"
      >
        <button
          type="button"
          role="tab"
          id="tab-courses"
          aria-selected={activeTab === 'courses'}
          aria-controls="panel-courses"
          className={`admin-tab ${activeTab === 'courses' ? 'admin-tab--active' : ''}`}
          onClick={() => setActiveTab('courses')}
        >
          Courses
        </button>
        <button
          type="button"
          role="tab"
          id="tab-terms"
          aria-selected={activeTab === 'terms'}
          aria-controls="panel-terms"
          className={`admin-tab ${activeTab === 'terms' ? 'admin-tab--active' : ''}`}
          onClick={() => setActiveTab('terms')}
        >
          Academic Terms
        </button>
        <button
          type="button"
          role="tab"
          id="tab-classes"
          aria-selected={activeTab === 'classes'}
          aria-controls="panel-classes"
          className={`admin-tab ${activeTab === 'classes' ? 'admin-tab--active' : ''}`}
          onClick={() => setActiveTab('classes')}
        >
          Class Sections
        </button>
        <button
          type="button"
          role="tab"
          id="tab-enrollments"
          aria-selected={activeTab === 'enrollments'}
          aria-controls="panel-enrollments"
          className={`admin-tab ${activeTab === 'enrollments' ? 'admin-tab--active' : ''}`}
          onClick={() => setActiveTab('enrollments')}
        >
          Student Enrollments
        </button>
      </div>

      <div
        role="tabpanel"
        id="panel-courses"
        aria-labelledby="tab-courses"
        hidden={activeTab !== 'courses'}
      >
        {activeTab === 'courses' && <CoursesTab />}
      </div>

      <div
        role="tabpanel"
        id="panel-terms"
        aria-labelledby="tab-terms"
        hidden={activeTab !== 'terms'}
      >
        {activeTab === 'terms' && <TermsTab />}
      </div>

      <div
        role="tabpanel"
        id="panel-classes"
        aria-labelledby="tab-classes"
        hidden={activeTab !== 'classes'}
      >
        {activeTab === 'classes' && <SectionsTab />}
      </div>

      <div
        role="tabpanel"
        id="panel-enrollments"
        aria-labelledby="tab-enrollments"
        hidden={activeTab !== 'enrollments'}
      >
        {activeTab === 'enrollments' && <EnrollmentsTab />}
      </div>
    </div>
  );
}

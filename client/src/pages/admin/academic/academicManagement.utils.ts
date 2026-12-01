import type { AcademicTermDto, CourseDto, ClassDto, AcademicStatus } from '@exam-system/shared';

export interface ClassSectionFormInput {
  courseId: string;
  termId: string;
  sectionCode: string;
  teacherId: string;
  capacity: number | string;
}

export interface ClassSectionFormErrors {
  courseId?: string;
  termId?: string;
  sectionCode?: string;
  teacherId?: string;
  capacity?: string;
}

export function validateClassSectionInput(
  input: ClassSectionFormInput,
  currentEnrolled = 0,
): {
  isValid: boolean;
  errors: ClassSectionFormErrors;
} {
  const errors: ClassSectionFormErrors = {};
  const trimmedSection = input.sectionCode.trim();

  if (!input.courseId) {
    errors.courseId = 'Course selection is required.';
  }

  if (!input.termId) {
    errors.termId = 'Academic term selection is required.';
  }

  if (!trimmedSection) {
    errors.sectionCode = 'Section code is required.';
  } else if (trimmedSection.length > 30) {
    errors.sectionCode = 'Section code must not exceed 30 characters.';
  }

  if (!input.teacherId) {
    errors.teacherId = 'Instructor assignment is required.';
  }

  const cap = Number(input.capacity);
  if (input.capacity === '' || Number.isNaN(cap)) {
    errors.capacity = 'Capacity is required.';
  } else if (!Number.isInteger(cap) || cap < 1) {
    errors.capacity = 'Capacity must be a positive integer.';
  } else if (cap < currentEnrolled) {
    errors.capacity = `Capacity cannot be lower than currently enrolled students (${currentEnrolled}).`;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface TermFormInput {
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
}

export interface TermFormErrors {
  code?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
}

export interface CourseFormInput {
  code: string;
  title: string;
  department: string;
  creditHours: number | string;
}

export interface CourseFormErrors {
  code?: string;
  title?: string;
  department?: string;
  creditHours?: string;
}

export function validateTermInput(input: TermFormInput): {
  isValid: boolean;
  errors: TermFormErrors;
} {
  const errors: TermFormErrors = {};
  const trimmedCode = input.code.trim();
  const trimmedName = input.name.trim();

  if (!trimmedCode) {
    errors.code = 'Term code is required.';
  } else if (trimmedCode.length > 30) {
    errors.code = 'Term code must not exceed 30 characters.';
  }

  if (!trimmedName) {
    errors.name = 'Term name is required.';
  } else if (trimmedName.length > 120) {
    errors.name = 'Term name must not exceed 120 characters.';
  }

  if (!input.startDate) {
    errors.startDate = 'Start date is required.';
  }

  if (!input.endDate) {
    errors.endDate = 'End date is required.';
  }

  if (input.startDate && input.endDate) {
    const start = new Date(input.startDate).getTime();
    const end = new Date(input.endDate).getTime();
    if (Number.isNaN(start)) {
      errors.startDate = 'Invalid start date format.';
    }
    if (Number.isNaN(end)) {
      errors.endDate = 'Invalid end date format.';
    }
    if (!Number.isNaN(start) && !Number.isNaN(end) && end <= start) {
      errors.endDate = 'End date must be after start date.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateCourseInput(input: CourseFormInput): {
  isValid: boolean;
  errors: CourseFormErrors;
} {
  const errors: CourseFormErrors = {};
  const trimmedCode = input.code.trim();
  const trimmedTitle = input.title.trim();
  const trimmedDept = input.department.trim();

  if (!trimmedCode) {
    errors.code = 'Course code is required.';
  } else if (trimmedCode.length > 30) {
    errors.code = 'Course code must not exceed 30 characters.';
  }

  if (!trimmedTitle) {
    errors.title = 'Course title is required.';
  } else if (trimmedTitle.length > 150) {
    errors.title = 'Course title must not exceed 150 characters.';
  }

  if (!trimmedDept) {
    errors.department = 'Department is required.';
  } else if (trimmedDept.length > 100) {
    errors.department = 'Department must not exceed 100 characters.';
  }

  const credits = Number(input.creditHours);
  if (input.creditHours === '' || Number.isNaN(credits)) {
    errors.creditHours = 'Credit hours is required.';
  } else if (!Number.isInteger(credits) || credits < 1 || credits > 12) {
    errors.creditHours = 'Credit hours must be an integer between 1 and 12.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function filterCourses(
  items: CourseDto[],
  searchQuery: string,
  statusFilter: string,
  departmentFilter: string,
): CourseDto[] {
  const query = searchQuery.trim().toLowerCase();
  return items.filter((course) => {
    const matchesQuery =
      !query ||
      course.code.toLowerCase().includes(query) ||
      course.title.toLowerCase().includes(query) ||
      course.department.toLowerCase().includes(query);
    const matchesStatus =
      !statusFilter || statusFilter === 'all' || course.status === statusFilter;
    const matchesDept =
      !departmentFilter || departmentFilter === 'all' || course.department === departmentFilter;
    return matchesQuery && matchesStatus && matchesDept;
  });
}

export function filterTerms(
  items: AcademicTermDto[],
  searchQuery: string,
  statusFilter: string,
): AcademicTermDto[] {
  const query = searchQuery.trim().toLowerCase();
  return items.filter((term) => {
    const matchesQuery =
      !query ||
      term.code.toLowerCase().includes(query) ||
      term.name.toLowerCase().includes(query);
    const matchesStatus =
      !statusFilter || statusFilter === 'all' || term.status === statusFilter;
    return matchesQuery && matchesStatus;
  });
}

export function formatTermDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', dateStyle: 'medium' }).format(date);
}

export function formatTermDateRange(startDate: string, endDate: string): string {
  const start = formatTermDate(startDate);
  const end = formatTermDate(endDate);
  if (start === 'Date unavailable' || end === 'Date unavailable') return 'Dates unavailable';
  return `${start} – ${end}`;
}

export function getAcademicStatusBadgeClass(status: AcademicStatus | string): string {
  switch (status) {
    case 'active':
      return 'admin-status-pill admin-status-pill--active';
    case 'archived':
      return 'admin-status-pill admin-status-pill--archived';
    default:
      return 'admin-status-pill';
  }
}

export function getAcademicStatusLabel(status: AcademicStatus | string): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'archived':
      return 'Archived';
    default:
      return status;
  }
}

export function filterClassSections(
  items: ClassDto[],
  searchQuery: string,
  termFilter?: string,
  courseFilter?: string,
  statusFilter?: string,
): ClassDto[] {
  const query = searchQuery.trim().toLowerCase();
  return items.filter((item) => {
    const matchesQuery =
      !query ||
      item.sectionCode.toLowerCase().includes(query) ||
      (item.course?.code.toLowerCase().includes(query) ?? false) ||
      (item.course?.title.toLowerCase().includes(query) ?? false) ||
      (item.teacher?.name.toLowerCase().includes(query) ?? false) ||
      (item.term?.name.toLowerCase().includes(query) ?? false);

    const matchesTerm = !termFilter || termFilter === 'all' || item.termId === termFilter;
    const matchesCourse = !courseFilter || courseFilter === 'all' || item.courseId === courseFilter;
    const matchesStatus = !statusFilter || statusFilter === 'all' || item.status === statusFilter;

    return matchesQuery && matchesTerm && matchesCourse && matchesStatus;
  });
}


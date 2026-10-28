import { AcademicStatus, UserStatus } from './statuses';

export interface AcademicTermDto {
  id: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  status: AcademicStatus;
  createdAt: string;
}

export interface CourseDto {
  id: string;
  code: string;
  title: string;
  department: string;
  creditHours: number;
  status: AcademicStatus;
  createdAt: string;
}

export interface ClassDto {
  id: string;
  courseId: string;
  termId: string;
  sectionCode: string;
  teacherId: string;
  capacity: number;
  status: AcademicStatus;
  createdAt: string;
  course?: {
    id: string;
    code: string;
    title: string;
  };
  term?: {
    id: string;
    code: string;
    name: string;
  };
  teacher?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface TeacherSummaryDto {
  id: string;
  name: string;
  email: string;
  status: UserStatus;
  createdAt: string;
  assignedClassCount: number;
}

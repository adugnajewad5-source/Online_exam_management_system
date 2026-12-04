import type { AdminStudentAccountDto } from '@exam-system/shared';

export function filterStudentsByQuery(
  students: AdminStudentAccountDto[],
  searchQuery: string,
  statusFilter: string,
): AdminStudentAccountDto[] {
  const query = searchQuery.trim().toLowerCase();
  return students.filter((student) => {
    const matchesQuery =
      !query ||
      student.name.toLowerCase().includes(query) ||
      student.email.toLowerCase().includes(query) ||
      (student.studentFid ? student.studentFid.toLowerCase().includes(query) : false);
    const matchesStatus =
      !statusFilter || statusFilter === 'all' || student.status === statusFilter;
    return matchesQuery && matchesStatus;
  });
}

export type VerificationMethod =
  | 'student_fid_and_email'
  | 'institutional_email_and_id'
  | 'in_person_id_verified';

export function getVerificationMethodOptions(role: 'student' | 'teacher'): Array<{
  value: VerificationMethod;
  label: string;
}> {
  if (role === 'student') {
    return [
      {
        value: 'student_fid_and_email',
        label: 'Student FID and institutional email verified',
      },
      {
        value: 'in_person_id_verified',
        label: 'In-person student ID card verified',
      },
      {
        value: 'institutional_email_and_id',
        label: 'Institutional identity documents verified',
      },
    ];
  }
  return [
    {
      value: 'institutional_email_and_id',
      label: 'Faculty email and institutional ID verified',
    },
    {
      value: 'in_person_id_verified',
      label: 'In-person faculty ID verification completed',
    },
  ];
}

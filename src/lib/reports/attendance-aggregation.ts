import type { AttendanceStatus } from '@/types/database';

export interface StatusCounts {
  H: number;
  T: number;
  S: number;
  I: number;
  A: number;
}

export interface StudentRecapRow {
  studentId: string;
  nis: string;
  fullName: string;
  className: string;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
}

export function createEmptyCounts(): StatusCounts {
  return { H: 0, T: 0, S: 0, I: 0, A: 0 };
}

/**
 * Rumus resmi: (Hadir + Terlambat) / Total Sesi Presensi Tercatat × 100%
 * Jika total sesi tercatat 0, mengembalikan null (ditampilkan sebagai "-").
 */
export function calculateAttendancePercentage(
  hadir: number,
  terlambat: number,
  totalRecorded: number
): number | null {
  if (totalRecorded <= 0) return null;
  return Math.round(((hadir + terlambat) / totalRecorded) * 1000) / 10;
}

export function formatAttendancePercentage(value: number | null): string {
  if (value === null) return '-';
  return `${value.toFixed(1)}%`;
}

export function getMonthDateRange(
  year: number,
  month: number
): { startDate: string; endDate: string } {
  const paddedMonth = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${year}-${paddedMonth}-01`,
    endDate: `${year}-${paddedMonth}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function getSemesterDateRange(
  academicYear: { start_date: string; end_date: string },
  semester: 'ganjil' | 'genap'
): { startDate: string; endDate: string; label: string } {
  const startYear = Number.parseInt(academicYear.start_date.slice(0, 4), 10);
  const decEnd = `${startYear}-12-31`;
  const janStart = `${startYear + 1}-01-01`;

  if (semester === 'ganjil') {
    const startDate = academicYear.start_date;
    const endDate =
      decEnd <= academicYear.end_date ? decEnd : academicYear.end_date;
    return {
      startDate,
      endDate: endDate >= startDate ? endDate : startDate,
      label: 'Semester Ganjil (Juli – Desember)',
    };
  }

  const startDate =
    janStart >= academicYear.start_date ? janStart : academicYear.start_date;
  const endDate = academicYear.end_date;
  return {
    startDate: startDate <= endDate ? startDate : endDate,
    endDate,
    label: 'Semester Genap (Januari – Juni)',
  };
}

export const INDONESIAN_MONTHS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
] as const;

export function aggregateStudentAttendance(params: {
  students: Array<{
    id: string;
    nis: string;
    full_name: string;
    class_name: string;
  }>;
  records: Array<{
    student_id: string;
    status: AttendanceStatus;
  }>;
}): StudentRecapRow[] {
  const countsByStudent = new Map<string, StatusCounts>();

  for (const rec of params.records) {
    const current = countsByStudent.get(rec.student_id) ?? createEmptyCounts();
    current[rec.status] += 1;
    countsByStudent.set(rec.student_id, current);
  }

  return params.students.map((st) => {
    const counts = countsByStudent.get(st.id) ?? createEmptyCounts();
    const totalRecorded =
      counts.H + counts.T + counts.S + counts.I + counts.A;
    return {
      studentId: st.id,
      nis: st.nis,
      fullName: st.full_name,
      className: st.class_name,
      counts,
      totalRecorded,
      attendancePercent: calculateAttendancePercentage(
        counts.H,
        counts.T,
        totalRecorded
      ),
    };
  });
}

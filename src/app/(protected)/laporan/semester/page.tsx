import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecapReportView } from '@/components/reports/RecapReportView';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { getSemesterDateRange } from '@/lib/reports/attendance-aggregation';
import {
  fetchPeriodAttendanceReport,
  fetchReportContext,
} from '@/lib/reports/report-queries';
import { formatJakartaDateTime, getJakartaDateISO } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Rekap Semester',
};

interface SemesterReportPageProps {
  searchParams: Promise<{
    tp?: string;
    semester?: string;
    kelas?: string;
    status?: string;
  }>;
}

function ReportSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-24 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

const VALID_STATUSES: AttendanceStatus[] = ['H', 'T', 'S', 'I', 'A'];

async function SemesterReportContent({
  searchParams,
}: SemesterReportPageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const currentMonth = Number.parseInt(todayIso.slice(5, 7), 10);

  const { classes, academicYears, activeAcademicYear } =
    await fetchReportContext();

  const selectedYear =
    (isValidUuid(sp.tp)
      ? academicYears.find((y) => y.id === sp.tp)
      : undefined) ??
    activeAcademicYear ??
    academicYears[0];

  const selectedSemester: 'ganjil' | 'genap' =
    sp.semester === 'ganjil' || sp.semester === 'genap'
      ? sp.semester
      : currentMonth >= 7
        ? 'ganjil'
        : 'genap';

  const requestedClass = sp.kelas?.trim() ?? '';
  const selectedClassId =
    requestedClass === 'ALL' && classes.length > 1
      ? 'ALL'
      : isValidUuid(requestedClass) &&
          classes.some((c) => c.id === requestedClass)
        ? requestedClass
        : (classes[0]?.id ?? 'ALL');

  const statusFilter: AttendanceStatus | 'ALL' = VALID_STATUSES.includes(
    sp.status as AttendanceStatus
  )
    ? (sp.status as AttendanceStatus)
    : 'ALL';

  const range = selectedYear
    ? getSemesterDateRange(selectedYear, selectedSemester)
    : {
        startDate: todayIso,
        endDate: todayIso,
        label: 'Belum Ada Tahun Pelajaran',
      };

  const reportData = await fetchPeriodAttendanceReport({
    classes,
    classId: selectedClassId,
    startDate: range.startDate,
    endDate: range.endDate,
    statusFilter,
  });

  return (
    <RecapReportView
      mode="semester"
      title="Rekap Presensi Semester"
      subtitle="Rekap kehadiran siswa per semester sesuai tahun pelajaran madrasah."
      periodLabel={range.label}
      academicYearName={selectedYear?.year_name ?? '—'}
      classes={classes}
      academicYears={academicYears}
      selectedClassId={selectedClassId}
      selectedYearId={selectedYear?.id ?? ''}
      selectedMonth={currentMonth}
      selectedCalYear={Number.parseInt(todayIso.slice(0, 4), 10)}
      selectedSemester={selectedSemester}
      selectedRangeType="semester"
      startDate={range.startDate}
      endDate={range.endDate}
      statusFilter={statusFilter}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={auth.user.profile.full_name}
      reportData={reportData}
      isAdmin={auth.user.profile.role === 'admin'}
    />
  );
}

export default function SemesterReportPage(props: SemesterReportPageProps) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <SemesterReportContent searchParams={props.searchParams} />
    </Suspense>
  );
}

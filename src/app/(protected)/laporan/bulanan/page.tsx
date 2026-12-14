import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecapReportView } from '@/components/reports/RecapReportView';
import { requireStaffServerAuth } from '@/lib/auth/session';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
} from '@/lib/reports/attendance-aggregation';
import {
  fetchPeriodAttendanceReport,
  fetchReportContext,
} from '@/lib/reports/report-queries';
import { formatJakartaDateTime, getJakartaDateISO } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Rekap Bulanan',
};

interface MonthlyReportPageProps {
  searchParams: Promise<{
    bulan?: string;
    tahun?: string;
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

async function MonthlyReportContent({
  searchParams,
}: MonthlyReportPageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const defaultYear = Number.parseInt(todayIso.slice(0, 4), 10);
  const defaultMonth = Number.parseInt(todayIso.slice(5, 7), 10);

  const parsedMonth = Number.parseInt(sp.bulan ?? '', 10);
  const selectedMonth =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : defaultMonth;

  const parsedYear = Number.parseInt(sp.tahun ?? '', 10);
  const selectedCalYear =
    Number.isFinite(parsedYear) && parsedYear >= 2020 && parsedYear <= 2100
      ? parsedYear
      : defaultYear;

  const { classes, academicYears, activeAcademicYear } =
    await fetchReportContext();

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

  const { startDate, endDate } = getMonthDateRange(
    selectedCalYear,
    selectedMonth
  );
  const monthLabel =
    INDONESIAN_MONTHS.find((m) => m.value === selectedMonth)?.label ?? '';

  const reportData = await fetchPeriodAttendanceReport({
    classes,
    classId: selectedClassId,
    startDate,
    endDate,
    statusFilter,
  });

  return (
    <RecapReportView
      mode="monthly"
      title="Rekap Presensi Bulanan"
      subtitle="Rekap kehadiran siswa per bulan berdasarkan sesi presensi yang tercatat."
      periodLabel={`${monthLabel} ${selectedCalYear}`}
      academicYearName={activeAcademicYear?.year_name ?? '—'}
      classes={classes}
      academicYears={academicYears}
      selectedClassId={selectedClassId}
      selectedYearId={activeAcademicYear?.id ?? ''}
      selectedMonth={selectedMonth}
      selectedCalYear={selectedCalYear}
      selectedSemester="ganjil"
      selectedRangeType="monthly"
      startDate={startDate}
      endDate={endDate}
      statusFilter={statusFilter}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={auth.user.profile.full_name}
      reportData={reportData}
      isAdmin={auth.user.profile.role === 'admin'}
    />
  );
}

export default function MonthlyReportPage(props: MonthlyReportPageProps) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <MonthlyReportContent searchParams={props.searchParams} />
    </Suspense>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RecapReportView } from '@/components/reports/RecapReportView';
import { requireStaffServerAuth } from '@/lib/auth/session';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
  getSemesterDateRange,
} from '@/lib/reports/attendance-aggregation';
import {
  fetchPeriodAttendanceReport,
  fetchReportContext,
} from '@/lib/reports/report-queries';
import { formatJakartaDateTime, getJakartaDateISO } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Unduh Laporan',
};

interface HubReportPageProps {
  searchParams: Promise<{
    jenis?: string;
    bulan?: string;
    tahun?: string;
    tp?: string;
    semester?: string;
    dari?: string;
    sampai?: string;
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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES: AttendanceStatus[] = ['H', 'T', 'S', 'I', 'A'];

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function HubReportContent({ searchParams }: HubReportPageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const defaultYear = Number.parseInt(todayIso.slice(0, 4), 10);
  const defaultMonth = Number.parseInt(todayIso.slice(5, 7), 10);

  const selectedRangeType:
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'semester'
    | 'custom' =
    sp.jenis === 'daily' ||
    sp.jenis === 'weekly' ||
    sp.jenis === 'monthly' ||
    sp.jenis === 'semester' ||
    sp.jenis === 'custom'
      ? sp.jenis
      : 'monthly';

  const { classes, academicYears, activeAcademicYear } =
    await fetchReportContext();

  const selectedYear =
    (isValidUuid(sp.tp)
      ? academicYears.find((y) => y.id === sp.tp)
      : undefined) ??
    activeAcademicYear ??
    academicYears[0];

  const parsedMonth = Number.parseInt(sp.bulan ?? '', 10);
  const selectedMonth =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : defaultMonth;

  const parsedCalYear = Number.parseInt(sp.tahun ?? '', 10);
  const selectedCalYear =
    Number.isFinite(parsedCalYear) &&
    parsedCalYear >= 2020 &&
    parsedCalYear <= 2100
      ? parsedCalYear
      : defaultYear;

  const selectedSemester: 'ganjil' | 'genap' =
    sp.semester === 'ganjil' || sp.semester === 'genap'
      ? sp.semester
      : defaultMonth >= 7
        ? 'ganjil'
        : 'genap';

  let startDate = todayIso;
  let endDate = todayIso;
  let periodLabel = `Harian (${todayIso})`;
  let title = 'Unduh Laporan Presensi';

  if (selectedRangeType === 'daily') {
    const d = sp.dari && ISO_DATE_RE.test(sp.dari) ? sp.dari : todayIso;
    startDate = d;
    endDate = d;
    periodLabel = `Harian (${d})`;
    title = 'Laporan Presensi Harian';
  } else if (selectedRangeType === 'weekly') {
    const start =
      sp.dari && ISO_DATE_RE.test(sp.dari) ? sp.dari : addDaysIso(todayIso, -6);
    startDate = start;
    endDate = addDaysIso(start, 6);
    periodLabel = `Mingguan (${startDate} s.d. ${endDate})`;
    title = 'Laporan Presensi Mingguan';
  } else if (selectedRangeType === 'monthly') {
    const r = getMonthDateRange(selectedCalYear, selectedMonth);
    startDate = r.startDate;
    endDate = r.endDate;
    const mName =
      INDONESIAN_MONTHS.find((m) => m.value === selectedMonth)?.label ?? '';
    periodLabel = `${mName} ${selectedCalYear}`;
    title = 'Laporan Presensi Bulanan';
  } else if (selectedRangeType === 'semester') {
    if (selectedYear) {
      const r = getSemesterDateRange(selectedYear, selectedSemester);
      startDate = r.startDate;
      endDate = r.endDate;
      periodLabel = r.label;
    }
    title = 'Laporan Presensi Semester';
  } else {
    const from = sp.dari && ISO_DATE_RE.test(sp.dari) ? sp.dari : todayIso;
    const to = sp.sampai && ISO_DATE_RE.test(sp.sampai) ? sp.sampai : from;
    startDate = from <= to ? from : to;
    endDate = from <= to ? to : from;
    periodLabel = `Periode ${startDate} s.d. ${endDate}`;
    title = 'Laporan Presensi Periode Khusus';
  }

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

  const reportData = await fetchPeriodAttendanceReport({
    classes,
    classId: selectedClassId,
    startDate,
    endDate,
    statusFilter,
  });

  return (
    <RecapReportView
      mode="hub"
      title={title}
      subtitle="Ekspor laporan presensi resmi ke format Excel (.xlsx) dan PDF (A4 Landscape) sesuai hak akses Anda."
      periodLabel={periodLabel}
      academicYearName={selectedYear?.year_name ?? '—'}
      classes={classes}
      academicYears={academicYears}
      selectedClassId={selectedClassId}
      selectedYearId={selectedYear?.id ?? ''}
      selectedMonth={selectedMonth}
      selectedCalYear={selectedCalYear}
      selectedSemester={selectedSemester}
      selectedRangeType={selectedRangeType}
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

export default function DownloadReportsPage(props: HubReportPageProps) {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <HubReportContent searchParams={props.searchParams} />
    </Suspense>
  );
}

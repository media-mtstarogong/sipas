import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SchoolDailyRecapReportView } from '@/components/reports/SchoolDailyRecapReportView';
import { requireServerCapability } from '@/lib/auth/session';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
  getSemesterDateRange,
} from '@/lib/reports/attendance-aggregation';
import { fetchReportContext } from '@/lib/reports/report-queries';
import { fetchSchoolDailyRecapReport } from '@/lib/reports/subject-report-queries';
import {
  formatJakartaDateTime,
  getJakartaDateISO,
  getSchoolWeekRange,
} from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';

export const metadata: Metadata = {
  title: 'Rekapitulasi Harian Sekolah',
};

interface SchoolDailyPageProps {
  searchParams: Promise<{
    jenis?: string;
    tanggal?: string;
    bulan?: string;
    tahunKal?: string;
    tahun?: string;
    semester?: string;
    kelas?: string;
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function SchoolDailyContent({ searchParams }: SchoolDailyPageProps) {
  const { user } = await requireServerCapability(
    (c) => c.isAdmin || c.isPrincipal || c.isWaliKelas
  );

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester' =
    sp.jenis === 'daily' ||
    sp.jenis === 'weekly' ||
    sp.jenis === 'monthly' ||
    sp.jenis === 'semester'
      ? sp.jenis
      : 'daily';

  const { classes, academicYears, activeAcademicYear } =
    await fetchReportContext();

  const currentMonth = Number.parseInt(todayIso.slice(5, 7), 10);
  const currentCalYear = Number.parseInt(todayIso.slice(0, 4), 10);

  const selectedDate =
    sp.tanggal && ISO_DATE_RE.test(sp.tanggal) ? sp.tanggal : todayIso;
  const parsedMonth = Number.parseInt(sp.bulan ?? '', 10);
  const selectedMonth =
    parsedMonth >= 1 && parsedMonth <= 12 ? parsedMonth : currentMonth;
  const parsedCalYear = Number.parseInt(sp.tahunKal ?? '', 10);
  const selectedCalYear =
    parsedCalYear >= 2020 && parsedCalYear <= 2100
      ? parsedCalYear
      : currentCalYear;

  const selectedYear =
    (isValidUuid(sp.tahun)
      ? academicYears.find((y) => y.id === sp.tahun)
      : undefined) ??
    activeAcademicYear ??
    academicYears[0] ??
    null;

  const selectedSemester: 'ganjil' | 'genap' =
    sp.semester === 'genap'
      ? 'genap'
      : sp.semester === 'ganjil'
        ? 'ganjil'
        : currentMonth >= 7
          ? 'ganjil'
          : 'genap';

  let startDate = todayIso;
  let endDate = todayIso;
  let periodLabel = todayIso;

  if (selectedRangeType === 'daily') {
    startDate = selectedDate;
    endDate = selectedDate;
    periodLabel = `Harian (${selectedDate})`;
  } else if (selectedRangeType === 'weekly') {
    const wk = getSchoolWeekRange(selectedDate);
    startDate = wk.startDate;
    endDate = wk.endDate;
    periodLabel = `Mingguan (${wk.startDate} s.d. ${wk.endDate})`;
  } else if (selectedRangeType === 'monthly') {
    const m = getMonthDateRange(selectedCalYear, selectedMonth);
    startDate = m.startDate;
    endDate = m.endDate;
    const mLabel =
      INDONESIAN_MONTHS.find((x) => x.value === selectedMonth)?.label ?? '';
    periodLabel = `${mLabel} ${selectedCalYear}`;
  } else if (selectedYear) {
    const s = getSemesterDateRange(selectedYear, selectedSemester);
    startDate = s.startDate;
    endDate = s.endDate;
    periodLabel = s.label;
  }

  const requestedClass = sp.kelas?.trim() ?? '';
  const selectedClassId =
    requestedClass === 'ALL' && classes.length > 1
      ? 'ALL'
      : isValidUuid(requestedClass) &&
          classes.some((c) => c.id === requestedClass)
        ? requestedClass
        : (classes[0]?.id ?? 'ALL');

  const reportData = await fetchSchoolDailyRecapReport({
    classes,
    classId: selectedClassId,
    startDate,
    endDate,
  });

  return (
    <SchoolDailyRecapReportView
      title="Rekapitulasi Kehadiran Harian Sekolah"
      subtitle="Catatan kehadiran resmi madrasah yang menggabungkan seluruh sesi mata pelajaran per hari tanpa menyamakan jumlah jam dengan jumlah hari."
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
      selectedDate={selectedDate}
      isSingleDayMode={startDate === endDate}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={user.profile.full_name}
      reportData={reportData}
    />
  );
}

export default function SchoolDailyRecapPage(props: SchoolDailyPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
      }
    >
      <SchoolDailyContent searchParams={props.searchParams} />
    </Suspense>
  );
}

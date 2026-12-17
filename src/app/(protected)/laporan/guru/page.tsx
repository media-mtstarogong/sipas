import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TeacherRecapReportView } from '@/components/reports/TeacherRecapReportView';
import { requireServerCapability } from '@/lib/auth/session';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
  getSemesterDateRange,
} from '@/lib/reports/attendance-aggregation';
import { fetchReportContext } from '@/lib/reports/report-queries';
import { fetchTeacherMonitoringReport } from '@/lib/reports/teacher-monitoring-report';
import { createClient } from '@/lib/supabase/server';
import {
  formatJakartaDateTime,
  getJakartaDateISO,
  getSchoolWeekRange,
} from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';

export const metadata: Metadata = {
  title: 'Rekap Kehadiran Guru',
};

interface TeacherReportPageProps {
  searchParams: Promise<{
    jenis?: string;
    tanggal?: string;
    bulan?: string;
    tahunKal?: string;
    tahun?: string;
    semester?: string;
    kelas?: string;
    mapel?: string;
    guru?: string;
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function TeacherReportContent({ searchParams }: TeacherReportPageProps) {
  const { user } = await requireServerCapability(
    (c) => c.isAdmin || c.isPrincipal || c.isGuruPiket
  );

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester' =
    sp.jenis === 'daily' ||
    sp.jenis === 'weekly' ||
    sp.jenis === 'monthly' ||
    sp.jenis === 'semester'
      ? sp.jenis
      : 'monthly';

  const supabase = await createClient();
  const [
    { classes, academicYears, activeAcademicYear },
    { data: subjectRows },
    { data: staffRows },
  ] = await Promise.all([
    fetchReportContext(),
    supabase
      .from('subjects')
      .select('id, subject_code, subject_name')
      .order('subject_name', { ascending: true }),
    supabase.rpc('list_active_staff_names'),
  ]);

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

  const subjects = subjectRows ?? [];
  const teachers = (
    (staffRows ?? []) as Array<{ id: string; full_name: string }>
  ).map((t) => ({ id: t.id, full_name: t.full_name }));

  const selectedClassId =
    isValidUuid(sp.kelas) && classes.some((c) => c.id === sp.kelas)
      ? sp.kelas.trim()
      : 'ALL';
  const selectedSubjectId =
    isValidUuid(sp.mapel) && subjects.some((s) => s.id === sp.mapel)
      ? sp.mapel.trim()
      : 'ALL';
  const selectedTeacherId =
    isValidUuid(sp.guru) && teachers.some((t) => t.id === sp.guru)
      ? sp.guru.trim()
      : 'ALL';

  const reportData = await fetchTeacherMonitoringReport({
    startDate,
    endDate,
    classId: selectedClassId,
    subjectId: selectedSubjectId,
    teacherId: selectedTeacherId,
  });

  return (
    <TeacherRecapReportView
      title="Rekapitulasi Kehadiran Guru"
      subtitle="Laporan kehadiran mengajar guru berdasarkan hasil pemeriksaan Guru Piket (siap untuk administrasi madrasah tanpa perhitungan honorarium otomatis)."
      periodLabel={periodLabel}
      academicYearName={selectedYear?.year_name ?? '—'}
      classes={classes}
      subjects={subjects}
      teachers={teachers}
      academicYears={academicYears}
      selectedClassId={selectedClassId}
      selectedSubjectId={selectedSubjectId}
      selectedTeacherId={selectedTeacherId}
      selectedYearId={selectedYear?.id ?? ''}
      selectedMonth={selectedMonth}
      selectedCalYear={selectedCalYear}
      selectedSemester={selectedSemester}
      selectedRangeType={selectedRangeType}
      selectedDate={selectedDate}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={user.profile.full_name}
      reportData={reportData}
    />
  );
}

export default function TeacherReportPage(props: TeacherReportPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
      }
    >
      <TeacherReportContent searchParams={props.searchParams} />
    </Suspense>
  );
}

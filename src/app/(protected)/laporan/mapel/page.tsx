import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SubjectRecapReportView } from '@/components/reports/SubjectRecapReportView';
import { requireServerCapability } from '@/lib/auth/session';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
  getSemesterDateRange,
} from '@/lib/reports/attendance-aggregation';
import { fetchReportContext } from '@/lib/reports/report-queries';
import { fetchSubjectAttendanceReport } from '@/lib/reports/subject-report-queries';
import { createClient } from '@/lib/supabase/server';
import {
  formatJakartaDateTime,
  getJakartaDateISO,
  getSchoolWeekRange,
} from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';

export const metadata: Metadata = {
  title: 'Rekap Per Mata Pelajaran',
};

interface SubjectRecapPageProps {
  searchParams: Promise<{
    jenis?: string;
    tanggal?: string;
    bulan?: string;
    tahunKal?: string;
    tahun?: string;
    semester?: string;
    kelas?: string;
    mapel?: string;
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function SubjectRecapContent({ searchParams }: SubjectRecapPageProps) {
  const { user, capabilities } = await requireServerCapability(
    (c) => c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas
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

  const [{ classes, academicYears, activeAcademicYear }, { data: subjectRows }] =
    await Promise.all([
      fetchReportContext(),
      (await createClient())
        .from('subjects')
        .select('id, subject_code, subject_name')
        .order('subject_name', { ascending: true }),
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

  const requestedClass = sp.kelas?.trim() ?? '';
  const selectedClassId =
    requestedClass === 'ALL' && classes.length > 1
      ? 'ALL'
      : isValidUuid(requestedClass) &&
          classes.some((c) => c.id === requestedClass)
        ? requestedClass
        : classes.length > 1
          ? 'ALL'
          : (classes[0]?.id ?? 'ALL');

  const requestedSubject = sp.mapel?.trim() ?? '';
  let subjects = subjectRows ?? [];

  if (
    !capabilities.isAdmin &&
    !capabilities.isPrincipal &&
    !capabilities.isWaliKelas
  ) {
    // Untuk Guru Mata Pelajaran murni, tampilkan hanya mata pelajaran yang pernah dijadwalkan/diampu oleh dirinya
    const supabase = await createClient();
    const [{ data: mySchedSubs }, { data: mySesSubs }] = await Promise.all([
      supabase
        .from('lesson_schedules')
        .select('subject_id')
        .eq('teacher_id', user.id)
        .eq('is_active', true),
      supabase
        .from('subject_attendance_sessions')
        .select('subject_id')
        .or(`scheduled_teacher_id.eq.${user.id},taken_by.eq.${user.id}`),
    ]);
    const allowedSubIds = new Set<string>([
      ...(mySchedSubs ?? []).map((x) => x.subject_id),
      ...(mySesSubs ?? []).map((x) => x.subject_id),
    ]);
    if (allowedSubIds.size > 0) {
      subjects = subjects.filter((s) => allowedSubIds.has(s.id));
    }
  }

  const selectedSubjectId =
    requestedSubject !== 'ALL' &&
    isValidUuid(requestedSubject) &&
    subjects.some((s) => s.id === requestedSubject)
      ? requestedSubject
      : 'ALL';

  // Jika pengguna adalah Guru Mapel murni (bukan Admin/Kepala/Wali di kelas itu),
  // RLS & filter memastikan hanya mapel yang diampu dirinya yang tampil.
  const canSeeAllTeachersInClass =
    capabilities.isAdmin ||
    capabilities.isPrincipal ||
    (selectedClassId !== 'ALL' &&
      capabilities.homeroomClassIds.includes(selectedClassId));

  const teacherFilterId =
    capabilities.isAdmin || capabilities.isPrincipal || canSeeAllTeachersInClass
      ? null
      : capabilities.isWaliKelas
        ? null // RLS di Supabase sudah membatasi ke kelas wali + jadwal mengajarnya sendiri
        : user.id;

  const reportData = await fetchSubjectAttendanceReport({
    classes,
    classId: selectedClassId,
    subjectId: selectedSubjectId,
    teacherFilterId,
    startDate,
    endDate,
  });

  return (
    <SubjectRecapReportView
      title="Rekapitulasi Presensi Per Mata Pelajaran"
      subtitle="Pegangan Guru Mata Pelajaran, Wali Kelas, dan Kepala Madrasah untuk memantau kehadiran siswa per mata pelajaran."
      periodLabel={periodLabel}
      academicYearName={selectedYear?.year_name ?? '—'}
      classes={classes}
      subjects={subjects}
      academicYears={academicYears}
      selectedClassId={selectedClassId}
      selectedSubjectId={selectedSubjectId}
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

export default function SubjectRecapPage(props: SubjectRecapPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
      }
    >
      <SubjectRecapContent searchParams={props.searchParams} />
    </Suspense>
  );
}

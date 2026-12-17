import {
  calculateAttendancePercentage,
  createEmptyCounts,
  type StatusCounts,
} from '@/lib/reports/attendance-aggregation';
import type {
  AttendanceStatus,
  SessionStatus,
  TeacherMonitoringStatus,
} from '@/types/database';

export type DailySchoolStatus =
  | 'HADIR'
  | 'TERLAMBAT'
  | 'IZIN'
  | 'SAKIT'
  | 'ALPA'
  | 'BELUM_FINAL';

export const DAILY_SCHOOL_STATUS_META: Record<
  DailySchoolStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  HADIR: {
    label: 'Hadir',
    shortLabel: 'Hadir',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  TERLAMBAT: {
    label: 'Terlambat',
    shortLabel: 'Terlambat',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-800',
  },
  IZIN: {
    label: 'Izin',
    shortLabel: 'Izin',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  SAKIT: {
    label: 'Sakit',
    shortLabel: 'Sakit',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  ALPA: {
    label: 'Alpa',
    shortLabel: 'Alpa',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  BELUM_FINAL: {
    label: 'Belum Final',
    shortLabel: 'Belum Final',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
  },
};

export interface SubjectStudentRecapRow {
  studentId: string;
  nis: string;
  fullName: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
}

export interface SubjectSessionDetailRow {
  sessionId: string;
  attendanceDate: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  takenByName: string;
  isSubstitute: boolean;
  sessionStatus: SessionStatus;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
}

export interface StudentSubjectSlotTrace {
  scheduleId: string;
  periodNumber: number;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  status: AttendanceStatus | null;
  sessionStatus: SessionStatus | 'belum_dibuka';
  monitoringStatus: TeacherMonitoringStatus | null;
}

export interface StudentDailyEvaluatedResult {
  date: string;
  scheduledJp: number;
  finalizedJp: number;
  counts: StatusCounts;
  unmarkedJp: number;
  dailyStatus: DailySchoolStatus;
  isPartial: boolean;
  statusNote: string;
  subjectTrace: StudentSubjectSlotTrace[];
}

export interface DailySchoolStudentRow {
  studentId: string;
  nis: string;
  fullName: string;
  classId: string;
  className: string;
  // Rincian Jam Pelajaran (JP)
  scheduledJp: number;
  jpCounts: StatusCounts;
  unmarkedJp: number;
  // Rincian Hari Sekolah Resmi (terpisah dari jumlah JP!)
  evaluatedDays: number;
  finalizedDays: number;
  hadirDays: number;
  terlambatDays: number;
  sakitDays: number;
  izinDays: number;
  alpaDays: number;
  belumFinalDays: number;
  attendancePercent: number | null;
  // Untuk tampilan 1 hari (mode harian) atau ringkasan terbaru
  latestDailyStatus: DailySchoolStatus | null;
  latestStatusNote: string;
  latestSubjectTrace: StudentSubjectSlotTrace[];
}

/**
 * Menentukan Status Kehadiran Harian Sekolah untuk 1 siswa pada 1 hari efektif
 * berdasarkan seluruh jam pelajaran wajib (tidak dibatalkan / tidak jam kosong).
 */
export function computeStudentDailyStatus(params: {
  date: string;
  compulsorySchedules: Array<{
    scheduleId: string;
    periodNumber: number;
    subjectCode: string;
    subjectName: string;
    teacherName: string;
    sessionStatus: SessionStatus | 'belum_dibuka';
    studentStatus: AttendanceStatus | null;
    monitoringStatus: TeacherMonitoringStatus | null;
  }>;
}): StudentDailyEvaluatedResult | null {
  const { date, compulsorySchedules } = params;
  if (compulsorySchedules.length === 0) {
    return null;
  }

  const counts = createEmptyCounts();
  let finalizedJp = 0;
  let unmarkedJp = 0;
  let hasUnfinishedSession = false;

  const subjectTrace: StudentSubjectSlotTrace[] = compulsorySchedules
    .slice()
    .sort((a, b) => a.periodNumber - b.periodNumber)
    .map((slot) => {
      if (slot.sessionStatus === 'finalized') {
        finalizedJp += 1;
      } else {
        hasUnfinishedSession = true;
      }

      if (slot.studentStatus) {
        counts[slot.studentStatus] += 1;
      } else {
        unmarkedJp += 1;
      }

      return {
        scheduleId: slot.scheduleId,
        periodNumber: slot.periodNumber,
        subjectCode: slot.subjectCode,
        subjectName: slot.subjectName,
        teacherName: slot.teacherName,
        status: slot.studentStatus,
        sessionStatus: slot.sessionStatus,
        monitoringStatus: slot.monitoringStatus,
      };
    });

  // Aturan 2C #4: Jangan menentukan status harian jika masih ada sesi wajib yang belum diselesaikan
  if (hasUnfinishedSession || unmarkedJp > 0) {
    return {
      date,
      scheduledJp: compulsorySchedules.length,
      finalizedJp,
      counts,
      unmarkedJp,
      dailyStatus: 'BELUM_FINAL',
      isPartial: false,
      statusNote: `${finalizedJp}/${compulsorySchedules.length} JP sesi sudah final`,
      subjectTrace,
    };
  }

  const totalJp = compulsorySchedules.length;
  const { H, T, S, I, A } = counts;

  // 1. Datang terlambat tapi mengikuti pembelajaran
  if (T > 0) {
    const partialNotes: string[] = [];
    if (S > 0) partialNotes.push(`${S} JP Sakit`);
    if (I > 0) partialNotes.push(`${I} JP Izin`);
    if (A > 0) partialNotes.push(`${A} JP Alpa`);
    return {
      date,
      scheduledJp: totalJp,
      finalizedJp,
      counts,
      unmarkedJp: 0,
      dailyStatus: 'TERLAMBAT',
      isPartial: partialNotes.length > 0,
      statusNote:
        partialNotes.length > 0
          ? `Terlambat (${H + T} JP ikut, ${partialNotes.join(', ')})`
          : 'Terlambat lalu mengikuti pelajaran',
      subjectTrace,
    };
  }

  // 2. Hadir penuh atau hadir sebagian jam (Aturan A3: tetap HADIR dengan rincian)
  if (H > 0) {
    const partialNotes: string[] = [];
    if (S > 0) partialNotes.push(`${S} JP Sakit`);
    if (I > 0) partialNotes.push(`${I} JP Izin`);
    if (A > 0) partialNotes.push(`${A} JP Alpa`);
    const isPartial = partialNotes.length > 0;
    return {
      date,
      scheduledJp: totalJp,
      finalizedJp,
      counts,
      unmarkedJp: 0,
      dailyStatus: 'HADIR',
      isPartial,
      statusNote: isPartial
        ? `Hadir sebagian (${H} JP Hadir, ${partialNotes.join(', ')})`
        : 'Mengikuti seluruh jam pelajaran',
      subjectTrace,
    };
  }

  // 3. Tidak mengikuti satu pun jam pelajaran (H=0, T=0)
  if (S > 0 && I === 0 && A === 0) {
    return {
      date,
      scheduledJp: totalJp,
      finalizedJp,
      counts,
      unmarkedJp: 0,
      dailyStatus: 'SAKIT',
      isPartial: false,
      statusNote: 'Sakit seluruh jam pelajaran',
      subjectTrace,
    };
  }

  if (I > 0 && S === 0 && A === 0) {
    return {
      date,
      scheduledJp: totalJp,
      finalizedJp,
      counts,
      unmarkedJp: 0,
      dailyStatus: 'IZIN',
      isPartial: false,
      statusNote: 'Izin seluruh jam pelajaran',
      subjectTrace,
    };
  }

  if (S > 0 || I > 0) {
    const dominant = S >= I ? 'SAKIT' : 'IZIN';
    return {
      date,
      scheduledJp: totalJp,
      finalizedJp,
      counts,
      unmarkedJp: 0,
      dailyStatus: dominant,
      isPartial: A > 0,
      statusNote: `Tidak hadir dengan keterangan (${S} JP Sakit, ${I} JP Izin${A > 0 ? `, ${A} JP Alpa` : ''})`,
      subjectTrace,
    };
  }

  return {
    date,
    scheduledJp: totalJp,
    finalizedJp,
    counts,
    unmarkedJp: 0,
    dailyStatus: 'ALPA',
    isPartial: false,
    statusNote: 'Tidak hadir tanpa keterangan sepanjang hari',
    subjectTrace,
  };
}

/**
 * Menghitung ringkasan baris siswa pada Rekap Harian Sekolah
 * untuk rentang 1 hari maupun multi-hari (mingguan/bulanan/semester).
 */
export function buildDailySchoolStudentSummary(params: {
  studentId: string;
  nis: string;
  fullName: string;
  classId: string;
  className: string;
  dailyResults: StudentDailyEvaluatedResult[];
}): DailySchoolStudentRow {
  const jpCounts = createEmptyCounts();
  let scheduledJp = 0;
  let unmarkedJp = 0;
  let hadirDays = 0;
  let terlambatDays = 0;
  let sakitDays = 0;
  let izinDays = 0;
  let alpaDays = 0;
  let belumFinalDays = 0;

  const sorted = params.dailyResults
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));

  for (const day of sorted) {
    scheduledJp += day.scheduledJp;
    unmarkedJp += day.unmarkedJp;
    jpCounts.H += day.counts.H;
    jpCounts.T += day.counts.T;
    jpCounts.S += day.counts.S;
    jpCounts.I += day.counts.I;
    jpCounts.A += day.counts.A;

    switch (day.dailyStatus) {
      case 'HADIR':
        hadirDays += 1;
        break;
      case 'TERLAMBAT':
        terlambatDays += 1;
        break;
      case 'SAKIT':
        sakitDays += 1;
        break;
      case 'IZIN':
        izinDays += 1;
        break;
      case 'ALPA':
        alpaDays += 1;
        break;
      case 'BELUM_FINAL':
        belumFinalDays += 1;
        break;
    }
  }

  const finalizedDays =
    hadirDays + terlambatDays + sakitDays + izinDays + alpaDays;

  const latest = sorted[0] ?? null;

  return {
    studentId: params.studentId,
    nis: params.nis,
    fullName: params.fullName,
    classId: params.classId,
    className: params.className,
    scheduledJp,
    jpCounts,
    unmarkedJp,
    evaluatedDays: sorted.length,
    finalizedDays,
    hadirDays,
    terlambatDays,
    sakitDays,
    izinDays,
    alpaDays,
    belumFinalDays,
    attendancePercent: calculateAttendancePercentage(
      hadirDays,
      terlambatDays,
      finalizedDays
    ),
    latestDailyStatus: latest?.dailyStatus ?? null,
    latestStatusNote: latest?.statusNote ?? '',
    latestSubjectTrace: latest?.subjectTrace ?? [],
  };
}

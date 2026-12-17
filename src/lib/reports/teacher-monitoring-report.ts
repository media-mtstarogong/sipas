import { calculateAttendancePercentage } from '@/lib/reports/attendance-aggregation';
import { createClient } from '@/lib/supabase/server';
import type { TeacherMonitoringStatus, UserRole } from '@/types/database';

export interface TeacherMonitoringCounts {
  hadir: number;
  terlambat: number;
  tidak_hadir: number;
  digantikan: number;
  kosong: number;
  dibatalkan: number;
}

export function createEmptyTeacherCounts(): TeacherMonitoringCounts {
  return {
    hadir: 0,
    terlambat: 0,
    tidak_hadir: 0,
    digantikan: 0,
    kosong: 0,
    dibatalkan: 0,
  };
}

export interface TeacherRecapSummaryRow {
  teacherId: string;
  teacherName: string;
  role: UserRole;
  counts: TeacherMonitoringCounts;
  substitutedOthersCount: number; // Berapa kali guru ini menjadi pengganti guru lain
  totalChecked: number;
  attendancePercent: number | null; // (hadir + terlambat) / total wajib (tidak menghitung dibatalkan) * 100
}

export interface SubjectMonitoringSummaryRow {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  counts: TeacherMonitoringCounts;
  totalChecked: number;
}

export interface TeacherMonitoringDetailItem {
  id: string;
  monitoringDate: string;
  periodNumber: number;
  className: string;
  subjectCode: string;
  subjectName: string;
  scheduledTeacherId: string;
  scheduledTeacherName: string;
  status: TeacherMonitoringStatus;
  substituteTeacherId: string | null;
  substituteTeacherName: string | null;
  checkedByName: string;
  checkedAt: string;
  notes: string;
}

export interface TeacherMonitoringReportData {
  perTeacher: TeacherRecapSummaryRow[];
  perSubject: SubjectMonitoringSummaryRow[];
  details: TeacherMonitoringDetailItem[];
  lateDetails: TeacherMonitoringDetailItem[];
  absentDetails: TeacherMonitoringDetailItem[];
  substituteDetails: TeacherMonitoringDetailItem[];
  emptyOrCanceledDetails: TeacherMonitoringDetailItem[];
  overallCounts: TeacherMonitoringCounts;
  totalChecked: number;
  overallAttendancePercent: number | null;
}

interface JoinedMonitoringRow {
  id: string;
  schedule_id: string;
  class_id: string;
  subject_id: string;
  scheduled_teacher_id: string;
  monitoring_date: string;
  period_number: number;
  status: TeacherMonitoringStatus;
  substitute_teacher_id: string | null;
  notes: string | null;
  checked_by: string;
  checked_at: string;
  classes: { class_name: string } | { class_name: string }[] | null;
  subjects:
    | { subject_code: string; subject_name: string }
    | { subject_code: string; subject_name: string }[]
    | null;
}

export async function fetchTeacherMonitoringReport(params: {
  startDate: string;
  endDate: string;
  teacherId?: string;
  subjectId?: string;
  classId?: string;
}): Promise<TeacherMonitoringReportData> {
  const supabase = await createClient();

  let query = supabase
    .from('teacher_monitoring_records')
    .select(
      'id, schedule_id, class_id, subject_id, scheduled_teacher_id, monitoring_date, period_number, status, substitute_teacher_id, notes, checked_by, checked_at, classes(class_name), subjects(subject_code, subject_name)'
    )
    .gte('monitoring_date', params.startDate)
    .lte('monitoring_date', params.endDate)
    .order('monitoring_date', { ascending: false })
    .order('period_number', { ascending: true });

  if (params.teacherId && params.teacherId !== 'ALL') {
    query = query.or(
      `scheduled_teacher_id.eq.${params.teacherId},substitute_teacher_id.eq.${params.teacherId}`
    );
  }
  if (params.subjectId && params.subjectId !== 'ALL') {
    query = query.eq('subject_id', params.subjectId);
  }
  if (params.classId && params.classId !== 'ALL') {
    query = query.eq('class_id', params.classId);
  }

  const [{ data: rawRows }, { data: staffRows }] = await Promise.all([
    query,
    supabase.rpc('list_active_staff_names'),
  ]);

  const staffMap = new Map(
    (
      (staffRows ?? []) as Array<{
        id: string;
        full_name: string;
        role: UserRole;
      }>
    ).map((s) => [s.id, s])
  );

  const overallCounts = createEmptyTeacherCounts();
  const teacherMap = new Map<string, TeacherRecapSummaryRow>();
  const subjectMap = new Map<string, SubjectMonitoringSummaryRow>();
  const substituteActingCount = new Map<string, number>();

  const ensureTeacher = (id: string) => {
    const existing = teacherMap.get(id);
    if (existing) return existing;
    const st = staffMap.get(id);
    const created: TeacherRecapSummaryRow = {
      teacherId: id,
      teacherName: st?.full_name ?? 'Guru',
      role: st?.role ?? 'guru',
      counts: createEmptyTeacherCounts(),
      substitutedOthersCount: 0,
      totalChecked: 0,
      attendancePercent: null,
    };
    teacherMap.set(id, created);
    return created;
  };

  const details: TeacherMonitoringDetailItem[] = (
    (rawRows ?? []) as JoinedMonitoringRow[]
  ).map((r) => {
    const cls = Array.isArray(r.classes) ? r.classes[0] : r.classes;
    const sub = Array.isArray(r.subjects) ? r.subjects[0] : r.subjects;
    const tName = staffMap.get(r.scheduled_teacher_id)?.full_name ?? 'Guru';
    const subTeacherName = r.substitute_teacher_id
      ? staffMap.get(r.substitute_teacher_id)?.full_name ?? 'Guru Pengganti'
      : null;
    const checkedByName = staffMap.get(r.checked_by)?.full_name ?? 'Guru Piket';

    overallCounts[r.status] += 1;

    const tBucket = ensureTeacher(r.scheduled_teacher_id);
    tBucket.counts[r.status] += 1;
    tBucket.totalChecked += 1;

    if (r.status === 'digantikan' && r.substitute_teacher_id) {
      substituteActingCount.set(
        r.substitute_teacher_id,
        (substituteActingCount.get(r.substitute_teacher_id) ?? 0) + 1
      );
      ensureTeacher(r.substitute_teacher_id);
    }

    const sBucket = subjectMap.get(r.subject_id) ?? {
      subjectId: r.subject_id,
      subjectCode: sub?.subject_code ?? '-',
      subjectName: sub?.subject_name ?? '—',
      counts: createEmptyTeacherCounts(),
      totalChecked: 0,
    };
    sBucket.counts[r.status] += 1;
    sBucket.totalChecked += 1;
    subjectMap.set(r.subject_id, sBucket);

    return {
      id: r.id,
      monitoringDate: r.monitoring_date,
      periodNumber: r.period_number,
      className: cls?.class_name ?? '—',
      subjectCode: sub?.subject_code ?? '-',
      subjectName: sub?.subject_name ?? '—',
      scheduledTeacherId: r.scheduled_teacher_id,
      scheduledTeacherName: tName,
      status: r.status,
      substituteTeacherId: r.substitute_teacher_id,
      substituteTeacherName: subTeacherName,
      checkedByName,
      checkedAt: r.checked_at,
      notes: r.notes ?? '',
    };
  });

  const perTeacher: TeacherRecapSummaryRow[] = Array.from(teacherMap.values())
    .map((t) => {
      const effectiveSlots =
        t.counts.hadir +
        t.counts.terlambat +
        t.counts.tidak_hadir +
        t.counts.digantikan +
        t.counts.kosong;
      return {
        ...t,
        substitutedOthersCount: substituteActingCount.get(t.teacherId) ?? 0,
        attendancePercent: calculateAttendancePercentage(
          t.counts.hadir,
          t.counts.terlambat,
          effectiveSlots
        ),
      };
    })
    .sort((a, b) => a.teacherName.localeCompare(b.teacherName));

  const perSubject = Array.from(subjectMap.values()).sort((a, b) =>
    a.subjectName.localeCompare(b.subjectName)
  );

  const totalEffective =
    overallCounts.hadir +
    overallCounts.terlambat +
    overallCounts.tidak_hadir +
    overallCounts.digantikan +
    overallCounts.kosong;

  return {
    perTeacher,
    perSubject,
    details,
    lateDetails: details.filter((d) => d.status === 'terlambat'),
    absentDetails: details.filter(
      (d) =>
        d.status === 'tidak_hadir' ||
        d.status === 'digantikan' ||
        d.status === 'kosong'
    ),
    substituteDetails: details.filter((d) => d.status === 'digantikan'),
    emptyOrCanceledDetails: details.filter(
      (d) => d.status === 'kosong' || d.status === 'dibatalkan'
    ),
    overallCounts,
    totalChecked: details.length,
    overallAttendancePercent: calculateAttendancePercentage(
      overallCounts.hadir,
      overallCounts.terlambat,
      totalEffective
    ),
  };
}

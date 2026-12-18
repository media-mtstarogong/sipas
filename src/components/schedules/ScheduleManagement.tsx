'use client';

import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coffee,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useMemo, useState, type FormEvent } from 'react';
import {
  deleteLessonScheduleAction,
  saveScheduleSettingsAction,
  syncTeacherPiketDaysAction,
  toggleScheduleActiveAction,
  upsertLessonScheduleAction,
  upsertSubjectAction,
} from '@/app/(protected)/jadwal/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import {
  ROLE_LABELS,
  SCHOOL_DAY_LABELS,
  SCHOOL_DAY_OPTIONS,
} from '@/lib/auth/constants';
import {
  downloadScheduleImportTemplate,
  exportSchedulesToExcel,
} from '@/lib/reports/schedule-excel';
import {
  calculateScheduleTimeWindow,
  detectScheduleConflict,
  formatDurationMinutes,
  suggestNextStartTime,
  timeToMinutes,
  type ScheduleSettingsView,
} from '@/lib/schedules/time-calculator';
import { cn } from '@/lib/utils/cn';
import { formatTimeShort } from '@/lib/utils/date';
import type { ScheduleBreakConfig, UserRole } from '@/types/database';

export interface ScheduleAcademicYearOption {
  id: string;
  year_name: string;
  is_active: boolean;
}

export interface ScheduleClassOption {
  id: string;
  class_name: string;
  grade: number;
}

export interface ScheduleSubjectOption {
  id: string;
  subject_code: string;
  subject_name: string;
  is_active: boolean;
}

export interface ScheduleStaffOption {
  id: string;
  full_name: string;
  role: UserRole;
  piketDays: number[];
}

export interface ScheduleRowItem {
  id: string;
  academic_year_id: string;
  academic_year_name: string;
  class_id: string;
  class_name: string;
  subject_id: string;
  subject_code: string;
  subject_name: string;
  teacher_id: string;
  teacher_name: string;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  period_number: number;
  jp_count: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

interface ScheduleManagementProps {
  isAdmin: boolean;
  currentUserId: string;
  todayIso: string;
  todayDayOfWeek: number;
  nowTimeHHMM: string;
  printedAtLabel: string;
  printedByName: string;
  academicYears: ScheduleAcademicYearOption[];
  classes: ScheduleClassOption[];
  subjects: ScheduleSubjectOption[];
  staffList: ScheduleStaffOption[];
  schedules: ScheduleRowItem[];
  initialSettings: ScheduleSettingsView;
}

export function ScheduleManagement({
  isAdmin,
  currentUserId,
  todayIso,
  todayDayOfWeek,
  nowTimeHHMM,
  printedAtLabel,
  printedByName,
  academicYears,
  classes,
  subjects,
  staffList,
  schedules,
  initialSettings,
}: ScheduleManagementProps) {
  const router = useRouter();
  const defaultYearId =
    academicYears.find((y) => y.is_active)?.id ?? academicYears[0]?.id ?? '';

  const [activeTab, setActiveTab] = useState<
    'jadwal' | 'pengaturan' | 'guru' | 'mapel' | 'piket'
  >('jadwal');
  const [selectedYearId, setSelectedYearId] = useState<string>(defaultYearId);
  const [selectedDay, setSelectedDay] = useState<string>(
    todayDayOfWeek >= 1 && todayDayOfWeek <= 5
      ? String(todayDayOfWeek)
      : '1'
  );
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes[0]?.id ?? 'ALL'
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('ALL');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('ALL');
  const [onlyMySchedules, setOnlyMySchedules] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);

  // State Pengaturan Durasi & Istirahat
  const [jpDuration, setJpDuration] = useState<number>(
    initialSettings.jp_duration_minutes
  );
  const [schoolStartTime, setSchoolStartTime] = useState<string>(
    initialSettings.school_start_time
  );
  const [breaksList, setBreaksList] = useState<ScheduleBreakConfig[]>(
    initialSettings.breaks
  );
  const [recalcOnSave, setRecalcOnSave] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Modal Jadwal (Sederhana: Hari, Kelas, Mapel, Guru, Jam Mulai, Jumlah JP)
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRowItem | null>(
    null
  );
  const [formYearId, setFormYearId] = useState(defaultYearId);
  const [formClassId, setFormClassId] = useState(classes[0]?.id ?? '');
  const [formSubjectId, setFormSubjectId] = useState(subjects[0]?.id ?? '');
  const [formTeacherId, setFormTeacherId] = useState(staffList[0]?.id ?? '');
  const [formDay, setFormDay] = useState<number>(1);
  const [formJpCount, setFormJpCount] = useState<number>(2);
  const [formStartTime, setFormStartTime] = useState(
    initialSettings.school_start_time
  );
  const [formActive, setFormActive] = useState(true);
  const [keepAddingNext, setKeepAddingNext] = useState(true);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<ScheduleRowItem | null>(
    null
  );
  const [deletingSchedule, setDeletingSchedule] = useState(false);

  // Modal Mapel
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] =
    useState<ScheduleSubjectOption | null>(null);
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subActive, setSubActive] = useState(true);
  const [savingSubject, setSavingSubject] = useState(false);

  // Modal Piket
  const [piketModalStaff, setPiketModalStaff] =
    useState<ScheduleStaffOption | null>(null);
  const [piketDaysDraft, setPiketDaysDraft] = useState<number[]>([]);
  const [savingPiket, setSavingPiket] = useState(false);

  const liveSettings: ScheduleSettingsView = useMemo(
    () => ({
      jp_duration_minutes: jpDuration,
      school_start_time: schoolStartTime,
      breaks: breaksList,
    }),
    [jpDuration, schoolStartTime, breaksList]
  );

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules
      .filter((s) => {
        if (selectedYearId && s.academic_year_id !== selectedYearId) return false;
        if (!showInactive && !s.is_active) return false;
        if (selectedDay !== 'ALL' && String(s.day_of_week) !== selectedDay)
          return false;
        if (selectedClassId !== 'ALL' && s.class_id !== selectedClassId)
          return false;
        if (selectedSubjectId !== 'ALL' && s.subject_id !== selectedSubjectId)
          return false;
        if (selectedTeacherId !== 'ALL' && s.teacher_id !== selectedTeacherId)
          return false;
        if (onlyMySchedules && s.teacher_id !== currentUserId) return false;
        if (!q) return true;
        return (
          s.subject_name.toLowerCase().includes(q) ||
          s.subject_code.toLowerCase().includes(q) ||
          s.teacher_name.toLowerCase().includes(q) ||
          s.class_name.toLowerCase().includes(q)
        );
      })
      .slice()
      .sort((a, b) => {
        if (a.day_of_week !== b.day_of_week) {
          return a.day_of_week - b.day_of_week;
        }
        const sa = timeToMinutes(a.start_time) ?? 0;
        const sb = timeToMinutes(b.start_time) ?? 0;
        if (sa !== sb) return sa - sb;
        return a.class_name.localeCompare(b.class_name);
      });
  }, [
    schedules,
    selectedYearId,
    showInactive,
    selectedDay,
    selectedClassId,
    selectedSubjectId,
    selectedTeacherId,
    onlyMySchedules,
    currentUserId,
    searchQuery,
  ]);

  // Ringkasan Total JP, Total Waktu Efektif, dan Perkiraan Jam Selesai untuk jadwal yang ditampilkan
  const scheduleSummary = useMemo(() => {
    const activeRows = filteredSchedules.filter((r) => r.is_active);
    if (activeRows.length === 0) return null;

    const totalJp = activeRows.reduce(
      (acc, r) => acc + Math.max(1, r.jp_count),
      0
    );
    const totalLearningMinutes = totalJp * initialSettings.jp_duration_minutes;

    let minStart = Number.POSITIVE_INFINITY;
    let maxEnd = 0;
    for (const r of activeRows) {
      const sMin = timeToMinutes(r.start_time);
      const eMin = timeToMinutes(r.end_time);
      if (sMin !== null && sMin < minStart) minStart = sMin;
      if (eMin !== null && eMin > maxEnd) maxEnd = eMin;
    }

    const activeBreaksInsideSpan =
      selectedDay !== 'ALL' && selectedClassId !== 'ALL'
        ? initialSettings.breaks.filter((b) => {
            if (!b.is_active) return false;
            const bs = timeToMinutes(b.start_time);
            const be = timeToMinutes(b.end_time);
            if (bs === null || be === null) return false;
            return bs >= minStart && be <= maxEnd;
          })
        : [];

    const totalBreakMinutes = activeBreaksInsideSpan.reduce((acc, b) => {
      const bs = timeToMinutes(b.start_time) ?? 0;
      const be = timeToMinutes(b.end_time) ?? 0;
      return acc + Math.max(0, be - bs);
    }, 0);

    return {
      subjectCount: activeRows.length,
      totalJp,
      totalLearningMinutes,
      totalBreakMinutes,
      firstStart: activeRows[0] ? formatTimeShort(activeRows[0].start_time) : '-',
      estimatedFinish:
        maxEnd > 0
          ? `${String(Math.floor(maxEnd / 60)).padStart(2, '0')}:${String(
              maxEnd % 60
            ).padStart(2, '0')}`
          : '-',
      activeBreaksInsideSpan,
    };
  }, [
    filteredSchedules,
    initialSettings,
    selectedDay,
    selectedClassId,
  ]);

  // Pratinjau otomatis + cek bentrok real-time di Modal Tambah/Edit Jadwal
  const formCalculation = useMemo(() => {
    return calculateScheduleTimeWindow({
      startTime: formStartTime,
      jpCount: formJpCount,
      jpDurationMinutes: initialSettings.jp_duration_minutes,
      breaks: initialSettings.breaks,
    });
  }, [formStartTime, formJpCount, initialSettings]);

  const formConflictMessage = useMemo(() => {
    if (!scheduleModalOpen || !formActive || !formCalculation.ok) return null;
    if (!formYearId || !formClassId || !formTeacherId) return null;

    return detectScheduleConflict({
      academicYearId: formYearId,
      classId: formClassId,
      teacherId: formTeacherId,
      dayOfWeek: formDay,
      startTime: formCalculation.effectiveStartTime,
      endTime: formCalculation.endTime,
      existingSchedules: schedules.map((s) => ({
        id: s.id,
        academic_year_id: s.academic_year_id,
        class_id: s.class_id,
        class_name: s.class_name,
        subject_name: s.subject_name,
        teacher_id: s.teacher_id,
        teacher_name: s.teacher_name,
        day_of_week: s.day_of_week,
        start_time: s.start_time,
        end_time: s.end_time,
        is_active: s.is_active,
      })),
      ignoreScheduleId: editingSchedule?.id,
    });
  }, [
    scheduleModalOpen,
    formActive,
    formCalculation,
    formYearId,
    formClassId,
    formTeacherId,
    formDay,
    schedules,
    editingSchedule?.id,
  ]);

  const teacherLoadSummaries = useMemo(() => {
    const activeYearSchedules = schedules.filter(
      (s) =>
        s.is_active && (!selectedYearId || s.academic_year_id === selectedYearId)
    );
    return staffList
      .map((st) => {
        const own = activeYearSchedules.filter((s) => s.teacher_id === st.id);
        const subjectList = Array.from(
          new Set(own.map((o) => `${o.subject_name} (${o.subject_code})`))
        ).sort((a, b) => a.localeCompare(b));
        const classList = Array.from(new Set(own.map((o) => o.class_name))).sort(
          (a, b) => a.localeCompare(b)
        );
        const totalJp = own.reduce(
          (acc, o) => acc + Math.max(1, Number(o.jp_count || 1)),
          0
        );
        return {
          teacherId: st.id,
          teacherName: st.full_name,
          role: st.role,
          subjects: subjectList,
          classes: classList,
          teachesAllClasses:
            classes.length > 0 && classList.length >= classes.length,
          totalJp,
        };
      })
      .filter((t) => t.totalJp > 0);
  }, [schedules, selectedYearId, staffList, classes.length]);

  const activeYearName =
    academicYears.find((y) => y.id === selectedYearId)?.year_name ??
    academicYears[0]?.year_name ??
    '—';

  function isLiveNow(row: ScheduleRowItem): boolean {
    if (!row.is_active || row.day_of_week !== todayDayOfWeek) return false;
    const st = formatTimeShort(row.start_time);
    const en = formatTimeShort(row.end_time);
    return nowTimeHHMM >= st && nowTimeHHMM <= en;
  }

  function suggestStartFor(yearId: string, classId: string, day: number) {
    const classDayRows = schedules.filter(
      (s) =>
        s.academic_year_id === yearId &&
        s.class_id === classId &&
        s.day_of_week === day
    );
    return suggestNextStartTime({
      existingClassDaySchedules: classDayRows,
      settings: initialSettings,
    });
  }

  function openAddSchedule() {
    const yearId = selectedYearId || defaultYearId;
    const clsId =
      selectedClassId !== 'ALL' ? selectedClassId : classes[0]?.id ?? '';
    const dayNum = selectedDay !== 'ALL' ? Number(selectedDay) : 1;

    setEditingSchedule(null);
    setFormYearId(yearId);
    setFormClassId(clsId);
    setFormDay(dayNum);
    setFormSubjectId(
      selectedSubjectId !== 'ALL'
        ? selectedSubjectId
        : subjects.find((s) => s.is_active)?.id ?? subjects[0]?.id ?? ''
    );
    setFormTeacherId(
      selectedTeacherId !== 'ALL' ? selectedTeacherId : staffList[0]?.id ?? ''
    );
    setFormJpCount(2);
    setFormStartTime(suggestStartFor(yearId, clsId, dayNum));
    setFormActive(true);
    setScheduleModalOpen(true);
  }

  function openEditSchedule(row: ScheduleRowItem) {
    setEditingSchedule(row);
    setFormYearId(row.academic_year_id);
    setFormClassId(row.class_id);
    setFormSubjectId(row.subject_id);
    setFormTeacherId(row.teacher_id);
    setFormDay(row.day_of_week);
    setFormJpCount(Math.max(1, row.jp_count));
    setFormStartTime(formatTimeShort(row.start_time));
    setFormActive(row.is_active);
    setScheduleModalOpen(true);
  }

  async function handleSaveSchedule(e: FormEvent) {
    e.preventDefault();
    if (formConflictMessage) return;
    setSavingSchedule(true);
    setFeedback(null);

    const res = await upsertLessonScheduleAction({
      id: editingSchedule?.id,
      academic_year_id: formYearId,
      class_id: formClassId,
      subject_id: formSubjectId,
      teacher_id: formTeacherId,
      day_of_week: formDay,
      jp_count: formJpCount,
      start_time: formStartTime,
      is_active: formActive,
    });

    setSavingSchedule(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      if (!editingSchedule && keepAddingNext && res.nextStartTime) {
        // Otomatis majukan jam mulai ke jam selesai jadwal yang baru disimpan (lewati istirahat bila kena)
        const nextSuggested = suggestNextStartTime({
          existingClassDaySchedules: [
            {
              start_time: formStartTime,
              end_time: res.nextStartTime,
              is_active: true,
            },
          ],
          settings: initialSettings,
        });
        setFormStartTime(nextSuggested);
      } else {
        setScheduleModalOpen(false);
      }
      router.refresh();
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    const res = await saveScheduleSettingsAction({
      jp_duration_minutes: jpDuration,
      school_start_time: schoolStartTime,
      breaks: breaksList,
      recalculateExisting: recalcOnSave,
    });
    setSavingSettings(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      setRecalcOnSave(false);
      router.refresh();
    }
  }

  function addBreakRow() {
    setBreaksList((prev) => [
      ...prev,
      {
        id: `break-${Date.now()}`,
        label: 'Istirahat Tambahan',
        type: 'istirahat',
        start_time: '10:50',
        end_time: '11:05',
        is_active: true,
      },
    ]);
  }

  function updateBreakRow(
    id: string,
    patch: Partial<ScheduleBreakConfig>
  ) {
    setBreaksList((prev) =>
      prev.map((b) => (b.id === id ? { ...b, ...patch } : b))
    );
  }

  function removeBreakRow(id: string) {
    setBreaksList((prev) => prev.filter((b) => b.id !== id));
  }

  async function handleToggleSchedule(row: ScheduleRowItem) {
    setFeedback(null);
    const res = await toggleScheduleActiveAction(row.id, !row.is_active);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) router.refresh();
  }

  async function handleConfirmDeleteSchedule() {
    if (!deleteTarget) return;
    setDeletingSchedule(true);
    const res = await deleteLessonScheduleAction(deleteTarget.id);
    setDeletingSchedule(false);
    setDeleteTarget(null);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) router.refresh();
  }

  function openAddSubject() {
    setEditingSubject(null);
    setSubCode('');
    setSubName('');
    setSubActive(true);
    setSubjectModalOpen(true);
  }

  function openEditSubject(sub: ScheduleSubjectOption) {
    setEditingSubject(sub);
    setSubCode(sub.subject_code);
    setSubName(sub.subject_name);
    setSubActive(sub.is_active);
    setSubjectModalOpen(true);
  }

  async function handleSaveSubject(e: FormEvent) {
    e.preventDefault();
    setSavingSubject(true);
    const res = await upsertSubjectAction({
      id: editingSubject?.id,
      subject_code: subCode,
      subject_name: subName,
      is_active: subActive,
    });
    setSavingSubject(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      setSubjectModalOpen(false);
      router.refresh();
    }
  }

  function openEditPiket(staff: ScheduleStaffOption) {
    setPiketModalStaff(staff);
    setPiketDaysDraft(staff.piketDays);
  }

  async function handleSavePiket(e: FormEvent) {
    e.preventDefault();
    if (!piketModalStaff) return;
    setSavingPiket(true);
    const res = await syncTeacherPiketDaysAction(
      piketModalStaff.id,
      piketDaysDraft
    );
    setSavingPiket(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      setPiketModalStaff(null);
      router.refresh();
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    try {
      const dayLabel =
        selectedDay === 'ALL'
          ? 'Semua Hari (Senin–Jumat)'
          : SCHOOL_DAY_LABELS[Number(selectedDay)] ?? 'Semua Hari';
      const classLabel =
        selectedClassId === 'ALL'
          ? 'Semua Kelas'
          : `Kelas ${classes.find((c) => c.id === selectedClassId)?.class_name ?? ''}`;
      await exportSchedulesToExcel({
        academicYearName: activeYearName,
        filterSummary: `${dayLabel} • ${classLabel} • 1 JP = ${initialSettings.jp_duration_minutes} menit`,
        printedAtLabel,
        printedByName,
        items: filteredSchedules.map((s) => ({
          academicYearName: s.academic_year_name,
          dayLabel: SCHOOL_DAY_LABELS[s.day_of_week] ?? '-',
          periodNumber: s.period_number,
          jpCount: s.jp_count,
          startTime: s.start_time,
          endTime: s.end_time,
          className: s.class_name,
          subjectCode: s.subject_code,
          subjectName: s.subject_name,
          teacherName: s.teacher_name,
          isActive: s.is_active,
        })),
      });
    } finally {
      setExporting(false);
    }
  }

  function handleDownloadTemplate() {
    downloadScheduleImportTemplate({
      activeYearName,
      academicYears,
      classes,
      subjects,
      teachers: staffList.map((s) => ({
        full_name: s.full_name,
        role: ROLE_LABELS[s.role],
      })),
      settings: initialSettings,
    });
  }

  const piketByDay = useMemo(() => {
    const map = new Map<number, ScheduleStaffOption[]>();
    for (const d of SCHOOL_DAY_OPTIONS) {
      map.set(
        d.value,
        staffList.filter(
          (st) =>
            st.piketDays.includes(d.value) ||
            (st.role === 'piket' && st.piketDays.length === 0)
        )
      );
    }
    return map;
  }, [staffList]);

  // Helper untuk menampilkan jeda istirahat di antara dua slot dalam daftar jadwal kelas & hari tunggal
  function getBreaksBetween(prevEnd: string | null, currStart: string) {
    if (selectedDay === 'ALL' || selectedClassId === 'ALL') return [];
    const prevMin = prevEnd ? timeToMinutes(prevEnd) : 0;
    const currMin = timeToMinutes(currStart);
    if (currMin === null) return [];
    return initialSettings.breaks.filter((b) => {
      if (!b.is_active) return false;
      const bs = timeToMinutes(b.start_time);
      const be = timeToMinutes(b.end_time);
      if (bs === null || be === null) return false;
      return prevEnd !== null && bs >= (prevMin ?? 0) && be <= currMin;
    });
  }

  function getBreaksCrossedInside(startTime: string, endTime: string) {
    const sMin = timeToMinutes(startTime);
    const eMin = timeToMinutes(endTime);
    if (sMin === null || eMin === null) return [];
    return initialSettings.breaks.filter((b) => {
      if (!b.is_active) return false;
      const bs = timeToMinutes(b.start_time);
      const be = timeToMinutes(b.end_time);
      if (bs === null || be === null) return false;
      return bs >= sMin && be <= eMin;
    });
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Jadwal Pelajaran &amp; Pengaturan Waktu
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Durasi aktif <strong>1 JP = {initialSettings.jp_duration_minutes} menit</strong> • Mulai{' '}
            <strong>{initialSettings.school_start_time} WIB</strong> • Perhitungan jam selesai &amp; istirahat otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || filteredSchedules.length === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Menyiapkan...' : 'Ekspor Jadwal Excel'}
          </button>

          {isAdmin ? (
            <>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                Unduh Template Excel
              </button>
              <Link
                href="/jadwal/import"
                className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Upload className="h-4 w-4" />
                Impor Jadwal Excel
              </Link>
              <button
                type="button"
                onClick={openAddSchedule}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
              >
                <Plus className="h-4 w-4" />
                Tambah Jadwal
              </button>
            </>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab('jadwal')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
            activeTab === 'jadwal'
              ? 'bg-[#0f294a] text-white'
              : 'text-slate-600 hover:bg-slate-50'
          )}
        >
          <CalendarClock className="h-4 w-4" />
          Jadwal Pelajaran ({filteredSchedules.length})
        </button>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => setActiveTab('pengaturan')}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
              activeTab === 'pengaturan'
                ? 'bg-[#0f294a] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <Settings2 className="h-4 w-4" />
            Pengaturan Durasi &amp; Istirahat
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setActiveTab('guru')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
            activeTab === 'guru'
              ? 'bg-[#0f294a] text-white'
              : 'text-slate-600 hover:bg-slate-50'
          )}
        >
          <Users className="h-4 w-4" />
          Mapel &amp; Kelas per Guru ({teacherLoadSummaries.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('piket')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
            activeTab === 'piket'
              ? 'bg-[#0f294a] text-white'
              : 'text-slate-600 hover:bg-slate-50'
          )}
        >
          <ShieldCheck className="h-4 w-4" />
          Jadwal Guru Piket
        </button>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => setActiveTab('mapel')}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
              activeTab === 'mapel'
                ? 'bg-[#0f294a] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <BookOpen className="h-4 w-4" />
            Mata Pelajaran ({subjects.length})
          </button>
        ) : null}
      </div>

      {/* TAB 1: JADWAL PELAJARAN */}
      {activeTab === 'jadwal' ? (
        <>
          {/* Filter Bar */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Tahun Pelajaran
                </label>
                <select
                  value={selectedYearId}
                  onChange={(e) => setSelectedYearId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.year_name}
                      {y.is_active ? ' (Aktif)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Hari Belajar
                </label>
                <select
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="ALL">Semua Hari (Senin–Jumat)</option>
                  {SCHOOL_DAY_OPTIONS.map((d) => (
                    <option key={d.value} value={String(d.value)}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Kelas
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="ALL">Semua Kelas</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.class_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Mata Pelajaran
                </label>
                <select
                  value={selectedSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="ALL">Semua Mata Pelajaran</option>
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.subject_code} — {sub.subject_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Guru Pengampu
                </label>
                <select
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="ALL">Semua Guru</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Cari Mapel / Guru / Kelas
                </label>
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Matematika, 7A, guru..."
                    className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={onlyMySchedules}
                    onChange={(e) => setOnlyMySchedules(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Tampilkan jadwal mengajar saya saja
                </label>

                {isAdmin ? (
                  <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={showInactive}
                      onChange={(e) => setShowInactive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    Tampilkan jadwal nonaktif
                  </label>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                {initialSettings.breaks
                  .filter((b) => b.is_active)
                  .map((b) => (
                    <span
                      key={b.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-900"
                    >
                      <Coffee className="h-3 w-3" />
                      {b.label}: {b.start_time}–{b.end_time}
                    </span>
                  ))}
              </div>
            </div>
          </section>

          {/* Ringkasan Total Waktu & Perkiraan Jam Selesai Otomatis */}
          {scheduleSummary ? (
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Mapel &amp; JP
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {scheduleSummary.subjectCount} Mapel • {scheduleSummary.totalJp} JP
                </p>
              </div>
              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-800">
                  Total Waktu Belajar
                </p>
                <p className="mt-1 text-lg font-bold text-sky-950">
                  {formatDurationMinutes(scheduleSummary.totalLearningMinutes)}
                </p>
                <p className="text-[11px] text-sky-700">
                  ({scheduleSummary.totalJp} JP × {initialSettings.jp_duration_minutes} menit)
                </p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                  Waktu Istirahat
                </p>
                <p className="mt-1 text-lg font-bold text-amber-950">
                  {scheduleSummary.totalBreakMinutes > 0
                    ? formatDurationMinutes(scheduleSummary.totalBreakMinutes)
                    : 'Tidak melewati istirahat'}
                </p>
                <p className="text-[11px] text-amber-800">
                  Tidak dihitung sebagai JP
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                  Perkiraan Jam Selesai
                </p>
                <p className="mt-1 text-lg font-bold text-emerald-950">
                  {scheduleSummary.estimatedFinish} WIB
                </p>
                <p className="text-[11px] text-emerald-800">
                  Mulai {scheduleSummary.firstStart} WIB
                </p>
              </div>
            </section>
          ) : null}

          {/* Daftar Jadwal */}
          {filteredSchedules.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="Belum ada jadwal pelajaran yang cocok"
              description={
                isAdmin
                  ? 'Klik "Tambah Jadwal" (cukup pilih Hari, Kelas, Mapel, Guru, Jam Mulai, dan Jumlah JP) atau unggah file Excel jadwal.'
                  : 'Belum ada jadwal pelajaran yang terdaftar pada filter hari/kelas ini.'
              }
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-3 lg:hidden">
                {filteredSchedules.map((row, idx) => {
                  const prevRow = idx > 0 ? filteredSchedules[idx - 1] : null;
                  const betweenBreaks = getBreaksBetween(
                    prevRow ? prevRow.end_time : null,
                    row.start_time
                  );
                  const insideBreaks = getBreaksCrossedInside(
                    row.start_time,
                    row.end_time
                  );
                  const live = isLiveNow(row);
                  const canAbsenHere =
                    row.is_active &&
                    row.day_of_week === todayDayOfWeek &&
                    (isAdmin || row.teacher_id === currentUserId);
                  return (
                    <div key={row.id} className="space-y-2">
                      {betweenBreaks.map((br) => (
                        <div
                          key={`${row.id}-${br.id}`}
                          className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Coffee className="h-3.5 w-3.5" />
                            {br.label}
                          </span>
                          <span>
                            {br.start_time} – {br.end_time} WIB
                          </span>
                        </div>
                      ))}

                      <div
                        className={cn(
                          'rounded-2xl border bg-white p-4 shadow-xs',
                          live
                            ? 'border-emerald-300 ring-1 ring-emerald-200'
                            : 'border-slate-200',
                          !row.is_active && 'opacity-65'
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-lg bg-[#0f294a] px-2.5 py-0.5 text-xs font-bold text-white">
                              {SCHOOL_DAY_LABELS[row.day_of_week]} • Kelas{' '}
                              {row.class_name}
                            </span>
                            <span className="rounded-lg bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900">
                              {row.jp_count} JP (
                              {row.jp_count * initialSettings.jp_duration_minutes}{' '}
                              mnt)
                            </span>
                          </div>
                          {live ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                              Berlangsung
                            </span>
                          ) : null}
                        </div>

                        <h3 className="mt-2 text-base font-bold text-slate-900">
                          {row.subject_name}{' '}
                          <span className="text-xs font-medium text-slate-500">
                            ({row.subject_code})
                          </span>
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-700">
                          Guru: <strong>{row.teacher_name}</strong>
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                          <Clock className="h-3.5 w-3.5 text-sky-700" />
                          {formatTimeShort(row.start_time)} –{' '}
                          {formatTimeShort(row.end_time)} WIB
                        </p>
                        {insideBreaks.length > 0 ? (
                          <p className="mt-1 text-[11px] font-medium text-amber-800">
                            Melewati{' '}
                            {insideBreaks
                              .map(
                                (b) =>
                                  `${b.label} (${b.start_time}–${b.end_time})`
                              )
                              .join(', ')}
                          </p>
                        ) : null}

                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          {canAbsenHere ? (
                            <Link
                              href={`/absensi?tanggal=${todayIso}&jadwal=${row.id}`}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              Buka Presensi
                            </Link>
                          ) : null}
                          {isAdmin ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditSchedule(row)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleSchedule(row)}
                                className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
                              >
                                {row.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(row)}
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Hapus
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:block">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Hari &amp; Kelas
                        </th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Mata Pelajaran
                        </th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Guru Pengampu
                        </th>
                        <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Jumlah JP
                        </th>
                        <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Jam Mulai
                        </th>
                        <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Jam Selesai
                        </th>
                        <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Status
                        </th>
                        <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredSchedules.map((row, idx) => {
                        const prevRow =
                          idx > 0 ? filteredSchedules[idx - 1] : null;
                        const betweenBreaks = getBreaksBetween(
                          prevRow ? prevRow.end_time : null,
                          row.start_time
                        );
                        const insideBreaks = getBreaksCrossedInside(
                          row.start_time,
                          row.end_time
                        );
                        const live = isLiveNow(row);
                        const canAbsenHere =
                          row.is_active &&
                          row.day_of_week === todayDayOfWeek &&
                          (isAdmin || row.teacher_id === currentUserId);
                        return (
                          <Fragment key={row.id}>
                            {betweenBreaks.map((br) => (
                              <tr
                                key={`${row.id}-brk-${br.id}`}
                                className="bg-amber-50/80"
                              >
                                <td
                                  colSpan={8}
                                  className="px-4 py-2 text-xs font-semibold text-amber-900"
                                >
                                  <span className="inline-flex items-center gap-2">
                                    <Coffee className="h-3.5 w-3.5 text-amber-700" />
                                    {br.label} ({br.start_time} – {br.end_time}{' '}
                                    WIB • Tidak dihitung sebagai JP)
                                  </span>
                                </td>
                              </tr>
                            ))}
                            <tr
                              className={cn(
                                'hover:bg-slate-50/70',
                                live && 'bg-emerald-50/40',
                                !row.is_active && 'opacity-60'
                              )}
                            >
                              <td className="px-4 py-3">
                                <div className="font-semibold text-slate-900">
                                  {SCHOOL_DAY_LABELS[row.day_of_week]}
                                </div>
                                <span className="mt-0.5 inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                                  Kelas {row.class_name}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-slate-900">
                                  {row.subject_name}
                                </div>
                                <div className="text-xs text-slate-500">
                                  Kode: {row.subject_code}
                                  {insideBreaks.length > 0
                                    ? ` • Melewati ${insideBreaks.map((b) => b.label).join(', ')}`
                                    : ''}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-800">
                                {row.teacher_name}
                              </td>
                              <td className="px-4 py-3 text-center">
                                <span className="inline-flex rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-900">
                                  {row.jp_count} JP
                                </span>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {row.jp_count *
                                    initialSettings.jp_duration_minutes}{' '}
                                  menit
                                </div>
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-xs font-bold text-slate-900">
                                {formatTimeShort(row.start_time)} WIB
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-xs font-bold text-emerald-800">
                                {formatTimeShort(row.end_time)} WIB
                              </td>
                              <td className="px-4 py-3 text-center">
                                {live ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                                    Berlangsung
                                  </span>
                                ) : row.is_active ? (
                                  <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                                    Aktif
                                  </span>
                                ) : (
                                  <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                                    Nonaktif
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {canAbsenHere ? (
                                    <Link
                                      href={`/absensi?tanggal=${todayIso}&jadwal=${row.id}`}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                                    >
                                      <ClipboardCheck className="h-3.5 w-3.5" />
                                      Presensi
                                    </Link>
                                  ) : null}
                                  {isAdmin ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openEditSchedule(row)}
                                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                                        title="Edit Jadwal"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleToggleSchedule(row)
                                        }
                                        className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                      >
                                        {row.is_active ? 'Nonaktif' : 'Aktifkan'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(row)}
                                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                        title="Hapus Jadwal"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      ) : null}

      {/* TAB 2: PENGATURAN DURASI & WAKTU ISTIRAHAT (ADMIN) */}
      {activeTab === 'pengaturan' && isAdmin ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-5">
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">
              Pengaturan Durasi Jam Pelajaran &amp; Waktu Istirahat
            </h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Ubah durasi 1 JP, jam mulai belajar, serta jadwal istirahat &amp;
              istirahat salat kapan saja. Sistem menggunakan pengaturan ini untuk
              menghitung jam selesai secara otomatis.
            </p>
          </div>

          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Durasi 1 Jam Pelajaran (Menit)
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    type="number"
                    min={10}
                    max={120}
                    value={jpDuration}
                    onChange={(e) =>
                      setJpDuration(Number(e.target.value) || 35)
                    }
                    required
                    className="w-28 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-bold text-slate-900"
                  />
                  <span className="text-sm text-slate-600">
                    menit / JP (default 35 menit)
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  Waktu Mulai Pelajaran Harian (WIB)
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    type="time"
                    value={schoolStartTime}
                    onChange={(e) => setSchoolStartTime(e.target.value)}
                    required
                    className="w-36 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base font-bold text-slate-900"
                  />
                  <span className="text-sm text-slate-600">
                    Contoh: 07:00 WIB
                  </span>
                </div>
              </div>
            </div>

            {/* Daftar Waktu Istirahat & Istirahat Salat */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Daftar Waktu Istirahat &amp; Istirahat Salat
                  </h3>
                  <p className="text-xs text-slate-500">
                    Jika pelajaran melewati jam istirahat di bawah ini, sistem
                    otomatis melewati durasi istirahat dan tidak menghitungnya
                    sebagai JP.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addBreakRow}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Waktu Istirahat
                </button>
              </div>

              <div className="space-y-3">
                {breaksList.map((br) => (
                  <div
                    key={br.id}
                    className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 sm:grid-cols-12 sm:items-end"
                  >
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Nama Istirahat
                      </label>
                      <input
                        type="text"
                        value={br.label}
                        onChange={(e) =>
                          updateBreakRow(br.id, { label: e.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Jenis
                      </label>
                      <select
                        value={br.type}
                        onChange={(e) =>
                          updateBreakRow(br.id, {
                            type:
                              e.target.value === 'salat' ? 'salat' : 'istirahat',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
                      >
                        <option value="istirahat">Istirahat</option>
                        <option value="salat">Istirahat Salat</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Mulai
                      </label>
                      <input
                        type="time"
                        value={br.start_time}
                        onChange={(e) =>
                          updateBreakRow(br.id, { start_time: e.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold uppercase text-slate-500">
                        Selesai
                      </label>
                      <input
                        type="time"
                        value={br.end_time}
                        onChange={(e) =>
                          updateBreakRow(br.id, { end_time: e.target.value })
                        }
                        required
                        className="mt-1 w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={br.is_active}
                          onChange={(e) =>
                            updateBreakRow(br.id, {
                              is_active: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        Aktif
                      </label>
                      <button
                        type="button"
                        onClick={() => removeBreakRow(br.id)}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                        title="Hapus slot istirahat"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Simulasi langsung */}
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-xs text-sky-900">
              <p className="font-bold">
                Simulasi Perhitungan Otomatis dengan Pengaturan di Atas:
              </p>
              {(() => {
                const ex1 = calculateScheduleTimeWindow({
                  startTime: schoolStartTime,
                  jpCount: 2,
                  jpDurationMinutes: jpDuration,
                  breaks: liveSettings.breaks,
                });
                const ex2 = calculateScheduleTimeWindow({
                  startTime: schoolStartTime,
                  jpCount: 6,
                  jpDurationMinutes: jpDuration,
                  breaks: liveSettings.breaks,
                });
                return (
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      Mapel <strong>2 JP</strong> mulai {schoolStartTime} WIB →
                      selesai pukul{' '}
                      <strong>{ex1.ok ? ex1.endTime : '-'} WIB</strong> (
                      {2 * jpDuration} menit efektif)
                    </li>
                    <li>
                      Total <strong>6 JP</strong> berurutan dari{' '}
                      {schoolStartTime} WIB → perkiraan selesai pukul{' '}
                      <strong>{ex2.ok ? ex2.endTime : '-'} WIB</strong>
                      {ex2.ok && ex2.breakMinutesSkipped > 0
                        ? ` (sudah melewati ${ex2.breakMinutesSkipped} menit waktu istirahat)`
                        : ''}
                    </li>
                  </ul>
                );
              })()}
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={recalcOnSave}
                onChange={(e) => setRecalcOnSave(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
              <span>
                <strong>Hitung ulang otomatis jam mulai &amp; selesai seluruh jadwal aktif yang sudah ada</strong>{' '}
                secara berurutan per kelas berdasarkan pengaturan durasi &amp;
                istirahat baru ini. (Jika tidak dicentang, pengaturan berlaku untuk
                jadwal baru/edit berikutnya.)
              </span>
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {savingSettings
                  ? 'Menyimpan Pengaturan...'
                  : 'Simpan Pengaturan Jadwal'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* TAB 3: MAPEL & KELAS PER GURU */}
      {activeTab === 'guru' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Ringkasan Beban Mengajar Guru ({activeYearName})
            </h2>
            <p className="text-xs text-slate-500">
              Satu guru dapat mengajar di seluruh kelas (7A–9B) pada jam yang
              tidak bentrok serta mengampu lebih dari satu mata pelajaran.
            </p>
          </div>

          {teacherLoadSummaries.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Belum ada beban mengajar terjadwal"
              description="Tambahkan jadwal pelajaran terlebih dahulu secara manual atau lewat impor Excel."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {teacherLoadSummaries.map((item) => (
                <div
                  key={item.teacherId}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {item.teacherName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {ROLE_LABELS[item.role]} • {item.totalJp} JP/Minggu (
                          {formatDurationMinutes(
                            item.totalJp * initialSettings.jp_duration_minutes
                          )}
                          )
                        </p>
                      </div>
                      {item.teachesAllClasses ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          Seluruh Kelas ({item.classes.length})
                        </span>
                      ) : (
                        <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-semibold text-sky-900">
                          {item.classes.length} Kelas
                        </span>
                      )}
                    </div>

                    <div className="mt-3 space-y-1.5 text-xs">
                      <p className="text-slate-700">
                        <strong className="text-slate-900">
                          Mata Pelajaran ({item.subjects.length}):
                        </strong>{' '}
                        {item.subjects.join(', ')}
                      </p>
                      <p className="text-slate-700">
                        <strong className="text-slate-900">Kelas Diajar:</strong>{' '}
                        {item.classes.join(', ')}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex justify-end border-t border-slate-200/80 pt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeacherId(item.teacherId);
                        setSelectedClassId('ALL');
                        setSelectedDay('ALL');
                        setActiveTab('jadwal');
                      }}
                      className="rounded-xl border border-sky-200 bg-white px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50"
                    >
                      Lihat Semua Jadwal Guru Ini →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 4: JADWAL GURU PIKET */}
      {activeTab === 'piket' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {SCHOOL_DAY_OPTIONS.map((day) => {
              const assigned = piketByDay.get(day.value) ?? [];
              const isToday = day.value === todayDayOfWeek;
              return (
                <div
                  key={day.value}
                  className={cn(
                    'rounded-2xl border bg-white p-4 shadow-xs',
                    isToday
                      ? 'border-amber-300 ring-1 ring-amber-200'
                      : 'border-slate-200'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      {day.label}
                    </h3>
                    {isToday ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Hari Ini
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-3 space-y-2">
                    {assigned.length === 0 ? (
                      <p className="text-xs italic text-slate-400">
                        Belum ada petugas piket terjadwal
                      </p>
                    ) : (
                      assigned.map((st) => (
                        <div
                          key={st.id}
                          className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                        >
                          <p className="text-xs font-semibold text-slate-900">
                            {st.full_name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {ROLE_LABELS[st.role]}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isAdmin ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="mb-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Atur Penugasan Hari Piket per Akun Guru / Staf
                </h2>
                <p className="text-xs text-slate-500">
                  Satu akun Guru atau Wali Kelas dapat langsung ditugaskan
                  menjadi Guru Piket pada hari tertentu (Senin–Jumat) tanpa
                  membuat akun ganda.
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {staffList.map((st) => (
                  <div
                    key={st.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {st.full_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABELS[st.role]} •{' '}
                        {st.piketDays.length > 0
                          ? `Piket: ${st.piketDays
                              .map((d) => SCHOOL_DAY_LABELS[d])
                              .join(', ')}`
                          : st.role === 'piket'
                            ? 'Semua hari aktif (Senin–Jumat)'
                            : 'Tidak ada tugas piket'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditPiket(st)}
                      className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Atur Hari Piket
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* TAB 5: MATA PELAJARAN */}
      {activeTab === 'mapel' && isAdmin ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Daftar Mata Pelajaran
              </h2>
              <p className="text-xs text-slate-500">
                Data master mata pelajaran yang digunakan pada dropdown pengisian
                jadwal.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddSubject}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f294a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
            >
              <Plus className="h-4 w-4" />
              Tambah Mapel
            </button>
          </div>

          {subjects.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="Belum ada mata pelajaran"
              description="Klik Tambah Mapel agar tersedia pilihan mata pelajaran saat mengisi jadwal."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900">
                        {sub.subject_code}
                      </span>
                      {!sub.is_active ? (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          Nonaktif
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {sub.subject_name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditSubject(sub)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                    title="Edit Mata Pelajaran"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* MODAL TAMBAH / EDIT JADWAL (OTOMATIS JAM SELESAI & ANTI-BENTROK) */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => !savingSchedule && setScheduleModalOpen(false)}
        title={
          editingSchedule ? 'Edit Jadwal Pelajaran' : 'Tambah Jadwal Pelajaran'
        }
      >
        <form onSubmit={(e) => void handleSaveSchedule(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Tahun Pelajaran
              </label>
              <select
                value={formYearId}
                onChange={(e) => setFormYearId(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.year_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Hari
              </label>
              <select
                value={formDay}
                onChange={(e) => {
                  const nextDay = Number(e.target.value);
                  setFormDay(nextDay);
                  if (!editingSchedule) {
                    setFormStartTime(
                      suggestStartFor(formYearId, formClassId, nextDay)
                    );
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {SCHOOL_DAY_OPTIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kelas
              </label>
              <select
                value={formClassId}
                onChange={(e) => {
                  const nextClass = e.target.value;
                  setFormClassId(nextClass);
                  if (!editingSchedule) {
                    setFormStartTime(
                      suggestStartFor(formYearId, nextClass, formDay)
                    );
                  }
                }}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.class_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Mata Pelajaran (Data Master)
            </label>
            <select
              value={formSubjectId}
              onChange={(e) => setFormSubjectId(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.subject_code} — {sub.subject_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Guru Pengampu (Data Master Akun Staf)
            </label>
            <select
              value={formTeacherId}
              onChange={(e) => setFormTeacherId(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name} ({ROLE_LABELS[st.role]})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Jam Mulai (WIB)
              </label>
              <input
                type="time"
                value={formStartTime}
                onChange={(e) => setFormStartTime(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Jumlah JP (1 JP = {initialSettings.jp_duration_minutes} mnt)
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={formJpCount}
                onChange={(e) =>
                  setFormJpCount(
                    Math.max(1, Math.min(12, Number(e.target.value) || 1))
                  )
                }
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          {/* Pratinjau Perhitungan Waktu Otomatis */}
          {formCalculation.ok ? (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sky-950">
                  Jam Pelajaran Otomatis:
                </span>
                <span className="rounded-lg bg-[#0f294a] px-2.5 py-1 font-mono text-xs font-bold text-white">
                  {formCalculation.effectiveStartTime} –{' '}
                  {formCalculation.endTime} WIB
                </span>
              </div>
              <p className="mt-1.5 text-sky-900">
                Durasi belajar efektif:{' '}
                <strong>
                  {formCalculation.instructionalMinutes} menit ({formCalculation.jpCount} JP)
                </strong>
                {formCalculation.effectiveStartTime !== formStartTime
                  ? ` • Mulai digeser dari ${formStartTime} ke ${formCalculation.effectiveStartTime} karena bertepatan dengan waktu istirahat.`
                  : ''}
              </p>
              {formCalculation.crossedBreaks.length > 0 ? (
                <p className="mt-1 font-semibold text-amber-900">
                  Otomatis melewati:{' '}
                  {formCalculation.crossedBreaks
                    .map(
                      (b) =>
                        `${b.label} (${b.start_time}–${b.end_time}, ${b.durationMinutes} mnt)`
                    )
                    .join(' & ')}
                </p>
              ) : null}
            </div>
          ) : (
            <Alert variant="error">{formCalculation.message}</Alert>
          )}

          {/* Peringatan Bentrok Langsung */}
          {formConflictMessage ? (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-semibold text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{formConflictMessage}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={formActive}
                onChange={(e) => setFormActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Jadwal berstatus Aktif
            </label>

            {!editingSchedule ? (
              <label className="flex items-center gap-2 text-xs font-medium text-sky-800">
                <input
                  type="checkbox"
                  checked={keepAddingNext}
                  onChange={(e) => setKeepAddingNext(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Lanjut tambah jadwal berikutnya (jam mulai otomatis bersambung)
              </label>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingSchedule}
              onClick={() => setScheduleModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={
                savingSchedule ||
                !formCalculation.ok ||
                Boolean(formConflictMessage)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {savingSchedule ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah / Edit Mapel */}
      <Modal
        open={subjectModalOpen}
        onClose={() => !savingSubject && setSubjectModalOpen(false)}
        title={
          editingSubject ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran Baru'
        }
      >
        <form onSubmit={(e) => void handleSaveSubject(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Kode Mata Pelajaran (2–24 karakter)
            </label>
            <input
              type="text"
              value={subCode}
              onChange={(e) => setSubCode(e.target.value.toUpperCase())}
              placeholder="Contoh: MTK, BIN, IPS"
              required
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Nama Mata Pelajaran
            </label>
            <input
              type="text"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="Contoh: Ilmu Pengetahuan Sosial"
              required
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={subActive}
              onChange={(e) => setSubActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Aktif digunakan
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingSubject}
              onClick={() => setSubjectModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingSubject}
              className="rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              {savingSubject ? 'Menyimpan...' : 'Simpan Mapel'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Hari Piket */}
      <Modal
        open={Boolean(piketModalStaff)}
        onClose={() => !savingPiket && setPiketModalStaff(null)}
        title={`Atur Hari Piket: ${piketModalStaff?.full_name ?? ''}`}
      >
        <form onSubmit={(e) => void handleSavePiket(e)} className="space-y-4">
          <p className="text-xs text-slate-600">
            Centang hari-hari ketika akun ini bertugas menjadi{' '}
            <strong>Guru Piket</strong>. Hak akses monitoring guru otomatis
            digabungkan ke akun yang sama.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SCHOOL_DAY_OPTIONS.map((d) => {
              const checked = piketDaysDraft.includes(d.value);
              return (
                <label
                  key={d.value}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold',
                    checked
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setPiketDaysDraft((prev) =>
                        prev.includes(d.value)
                          ? prev.filter((x) => x !== d.value)
                          : [...prev, d.value].sort((a, b) => a - b)
                      )
                    }
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  {d.label}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingPiket}
              onClick={() => setPiketModalStaff(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPiket}
              className="rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
            >
              {savingPiket ? 'Menyimpan...' : 'Simpan Tugas Piket'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Jadwal Pelajaran?"
        description={
          deleteTarget
            ? `Jadwal ${deleteTarget.subject_name} (${SCHOOL_DAY_LABELS[deleteTarget.day_of_week]} ${formatTimeShort(deleteTarget.start_time)}–${formatTimeShort(deleteTarget.end_time)}, Kelas ${deleteTarget.class_name}) akan dihapus permanen jika belum memiliki riwayat presensi/monitoring.`
            : ''
        }
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        variant="danger"
        loading={deletingSchedule}
        onConfirm={() => void handleConfirmDeleteSchedule()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

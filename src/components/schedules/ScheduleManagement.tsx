'use client';

import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';
import {
  batchCreateLessonSchedulesAction,
  deleteLessonScheduleAction,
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
import { cn } from '@/lib/utils/cn';
import { formatTimeShort } from '@/lib/utils/date';
import type { UserRole } from '@/types/database';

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
}: ScheduleManagementProps) {
  const router = useRouter();
  const defaultYearId =
    academicYears.find((y) => y.is_active)?.id ?? academicYears[0]?.id ?? '';

  const [activeTab, setActiveTab] = useState<'jadwal' | 'guru' | 'mapel' | 'piket'>(
    'jadwal'
  );
  const [selectedYearId, setSelectedYearId] = useState<string>(defaultYearId);
  const [selectedDay, setSelectedDay] = useState<string>(
    todayDayOfWeek >= 1 && todayDayOfWeek <= 5
      ? String(todayDayOfWeek)
      : 'ALL'
  );
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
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

  // Modal Jadwal
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRowItem | null>(
    null
  );
  const [formYearId, setFormYearId] = useState(defaultYearId);
  const [formClassId, setFormClassId] = useState(classes[0]?.id ?? '');
  const [formClassIds, setFormClassIds] = useState<string[]>(
    classes[0]?.id ? [classes[0].id] : []
  );
  const [keepAddingNext, setKeepAddingNext] = useState(false);
  const [formSubjectId, setFormSubjectId] = useState(subjects[0]?.id ?? '');
  const [formTeacherId, setFormTeacherId] = useState(staffList[0]?.id ?? '');
  const [formDay, setFormDay] = useState<number>(1);
  const [formPeriod, setFormPeriod] = useState<number>(1);
  const [formStartTime, setFormStartTime] = useState('07:00');
  const [formEndTime, setFormEndTime] = useState('07:40');
  const [formActive, setFormActive] = useState(true);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Delete / Toggle confirmation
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

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedules.filter((s) => {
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

  const teacherLoadSummaries = useMemo(() => {
    const activeYearSchedules = schedules.filter(
      (s) => s.is_active && (!selectedYearId || s.academic_year_id === selectedYearId)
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
        return {
          teacherId: st.id,
          teacherName: st.full_name,
          role: st.role,
          subjects: subjectList,
          classes: classList,
          teachesAllClasses:
            classes.length > 0 && classList.length >= classes.length,
          totalJp: own.length,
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

  function openAddSchedule() {
    setEditingSchedule(null);
    setFormYearId(selectedYearId || defaultYearId);
    const defaultCls =
      selectedClassId !== 'ALL' ? selectedClassId : classes[0]?.id ?? '';
    setFormClassId(defaultCls);
    setFormClassIds(defaultCls ? [defaultCls] : []);
    setFormSubjectId(
      selectedSubjectId !== 'ALL'
        ? selectedSubjectId
        : subjects.find((s) => s.is_active)?.id ?? subjects[0]?.id ?? ''
    );
    setFormTeacherId(
      selectedTeacherId !== 'ALL' ? selectedTeacherId : staffList[0]?.id ?? ''
    );
    setFormDay(selectedDay !== 'ALL' ? Number(selectedDay) : 1);
    setFormPeriod(1);
    setFormStartTime('07:00');
    setFormEndTime('07:40');
    setFormActive(true);
    setScheduleModalOpen(true);
  }

  function openEditSchedule(row: ScheduleRowItem) {
    setEditingSchedule(row);
    setFormYearId(row.academic_year_id);
    setFormClassId(row.class_id);
    setFormClassIds([row.class_id]);
    setFormSubjectId(row.subject_id);
    setFormTeacherId(row.teacher_id);
    setFormDay(row.day_of_week);
    setFormPeriod(row.period_number);
    setFormStartTime(formatTimeShort(row.start_time));
    setFormEndTime(formatTimeShort(row.end_time));
    setFormActive(row.is_active);
    setScheduleModalOpen(true);
  }

  async function handleSaveSchedule(e: FormEvent) {
    e.preventDefault();
    setSavingSchedule(true);
    setFeedback(null);
    const res = editingSchedule
      ? await upsertLessonScheduleAction({
          id: editingSchedule.id,
          academic_year_id: formYearId,
          class_id: formClassId,
          subject_id: formSubjectId,
          teacher_id: formTeacherId,
          day_of_week: formDay,
          period_number: formPeriod,
          start_time: formStartTime,
          end_time: formEndTime,
          is_active: formActive,
        })
      : await batchCreateLessonSchedulesAction({
          academic_year_id: formYearId,
          class_ids: formClassIds,
          subject_id: formSubjectId,
          teacher_id: formTeacherId,
          day_of_week: formDay,
          period_number: formPeriod,
          start_time: formStartTime,
          end_time: formEndTime,
          is_active: formActive,
        });
    setSavingSchedule(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      if (!editingSchedule && keepAddingNext) {
        setFormPeriod((p) => (p < 12 ? p + 1 : 1));
      } else {
        setScheduleModalOpen(false);
      }
      router.refresh();
    }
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
        filterSummary: `${dayLabel} • ${classLabel}`,
        printedAtLabel,
        printedByName,
        items: filteredSchedules.map((s) => ({
          academicYearName: s.academic_year_name,
          dayLabel: SCHOOL_DAY_LABELS[s.day_of_week] ?? '-',
          periodNumber: s.period_number,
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Jadwal Pelajaran &amp; Penugasan Piket
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pengaturan jadwal pembelajaran Senin–Jumat per mata pelajaran, guru
            pengampu, serta jadwal Guru Piket MTs Muhammadiyah Tarogong.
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
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
            activeTab === 'jadwal'
              ? 'bg-[#0f294a] text-white'
              : 'text-slate-600 hover:bg-slate-50'
          )}
        >
          <CalendarClock className="h-4 w-4" />
          Jadwal Pelajaran ({filteredSchedules.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('guru')}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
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
            'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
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
              'inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:flex-none sm:text-sm',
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
                    placeholder="Matematika, 7A, nama guru..."
                    className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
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
          </section>

          {/* Schedule List */}
          {filteredSchedules.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="Belum ada jadwal pelajaran yang cocok"
              description={
                isAdmin
                  ? 'Tambahkan jadwal pelajaran secara manual atau unggah melalui menu Impor Jadwal Excel menggunakan template resmi.'
                  : 'Belum ada jadwal pelajaran yang terdaftar pada filter hari/kelas ini.'
              }
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-3 lg:hidden">
                {filteredSchedules.map((row) => {
                  const live = isLiveNow(row);
                  const canAbsenHere =
                    row.is_active &&
                    row.day_of_week === todayDayOfWeek &&
                    (isAdmin || row.teacher_id === currentUserId);
                  return (
                    <div
                      key={row.id}
                      className={cn(
                        'rounded-2xl border bg-white p-4 shadow-xs',
                        live
                          ? 'border-emerald-300 ring-1 ring-emerald-200'
                          : 'border-slate-200',
                        !row.is_active && 'opacity-65'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-lg bg-[#0f294a] px-2 py-0.5 text-xs font-bold text-white">
                              {SCHOOL_DAY_LABELS[row.day_of_week]} • JP{' '}
                              {row.period_number}
                            </span>
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                              Kelas {row.class_name}
                            </span>
                            {live ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
                                Sedang Berlangsung
                              </span>
                            ) : null}
                          </div>
                          <h3 className="mt-2 text-base font-bold text-slate-900">
                            {row.subject_name}{' '}
                            <span className="text-xs font-medium text-slate-500">
                              ({row.subject_code})
                            </span>
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-600">
                            Guru: <strong>{row.teacher_name}</strong>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Waktu: {formatTimeShort(row.start_time)} –{' '}
                            {formatTimeShort(row.end_time)} WIB
                          </p>
                        </div>
                      </div>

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
                          Hari &amp; Jam
                        </th>
                        <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Kelas
                        </th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Mata Pelajaran
                        </th>
                        <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Guru Pengampu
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
                      {filteredSchedules.map((row) => {
                        const live = isLiveNow(row);
                        const canAbsenHere =
                          row.is_active &&
                          row.day_of_week === todayDayOfWeek &&
                          (isAdmin || row.teacher_id === currentUserId);
                        return (
                          <tr
                            key={row.id}
                            className={cn(
                              'hover:bg-slate-50/70',
                              live && 'bg-emerald-50/40',
                              !row.is_active && 'opacity-60'
                            )}
                          >
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">
                                {SCHOOL_DAY_LABELS[row.day_of_week]} • Jam ke-
                                {row.period_number}
                              </div>
                              <div className="text-xs text-slate-500">
                                {formatTimeShort(row.start_time)} –{' '}
                                {formatTimeShort(row.end_time)} WIB
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span className="inline-flex rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800">
                                {row.class_name}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">
                                {row.subject_name}
                              </div>
                              <div className="text-xs text-slate-500">
                                Kode: {row.subject_code}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-800">
                              {row.teacher_name}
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

      {/* Tab Mapel & Kelas per Guru */}
      {activeTab === 'guru' ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Ringkasan Beban Mengajar Guru ({activeYearName})
            </h2>
            <p className="text-xs text-slate-500">
              Satu guru dapat mengajar seluruh kelas (7A–9B) dan mengampu lebih
              dari satu mata pelajaran. Klik &ldquo;Lihat Jadwal&rdquo; untuk
              memfilter jadwal guru tersebut.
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
                          {ROLE_LABELS[item.role]} • {item.totalJp} JP/Minggu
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

      {/* Tab Jadwal Guru Piket */}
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
                  Satu akun Guru atau Wali Kelas dapat langsung ditugaskan menjadi
                  Guru Piket pada hari tertentu (Senin–Jumat) tanpa membuat akun
                  ganda.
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

      {/* Tab Mata Pelajaran */}
      {activeTab === 'mapel' && isAdmin ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Daftar Mata Pelajaran
              </h2>
              <p className="text-xs text-slate-500">
                Kelola kode dan nama mata pelajaran resmi untuk jadwal pelajaran.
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
              description="Klik Tambah Mapel atau langsung impor Jadwal Pelajaran Excel untuk membuat mata pelajaran secara otomatis."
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

      {/* Modal Tambah / Edit Jadwal */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => !savingSchedule && setScheduleModalOpen(false)}
        title={
          editingSchedule ? 'Edit Jadwal Pelajaran' : 'Tambah Jadwal Pelajaran'
        }
      >
        <form onSubmit={(e) => void handleSaveSchedule(e)} className="space-y-4">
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

          {editingSchedule ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kelas
              </label>
              <select
                value={formClassId}
                onChange={(e) => setFormClassId(e.target.value)}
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
          ) : (
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  Pilih Kelas (Bisa 1, beberapa, atau seluruh kelas)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setFormClassIds(
                      formClassIds.length === classes.length
                        ? []
                        : classes.map((c) => c.id)
                    )
                  }
                  className="text-[11px] font-semibold text-sky-700 hover:underline"
                >
                  {formClassIds.length === classes.length
                    ? 'Kosongkan'
                    : 'Pilih Semua Kelas'}
                </button>
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {classes.map((c) => {
                  const checked = formClassIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={cn(
                        'flex cursor-pointer items-center justify-center rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition',
                        checked
                          ? 'border-[#0f294a] bg-[#0f294a] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setFormClassIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id]
                          )
                        }
                        className="sr-only"
                      />
                      {c.class_name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Hari
              </label>
              <select
                value={formDay}
                onChange={(e) => setFormDay(Number(e.target.value))}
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
                Jam Pelajaran Ke-
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={formPeriod}
                onChange={(e) => setFormPeriod(Number(e.target.value))}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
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
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Jam Selesai (WIB)
              </label>
              <input
                type="time"
                value={formEndTime}
                onChange={(e) => setFormEndTime(e.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Mata Pelajaran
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
              Guru Pengampu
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
                Lanjut tambah jam/mapel berikutnya setelah simpan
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
                savingSchedule || (!editingSchedule && formClassIds.length === 0)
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
              placeholder="Contoh: MTK, BIN, PAI"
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
              placeholder="Contoh: Matematika"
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
            ? `Jadwal ${deleteTarget.subject_name} (${SCHOOL_DAY_LABELS[deleteTarget.day_of_week]} JP ${deleteTarget.period_number}, Kelas ${deleteTarget.class_name}) akan dihapus permanen jika belum memiliki riwayat presensi/monitoring.`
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

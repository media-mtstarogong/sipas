'use client';

import {
  AlertTriangle,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  Lock,
  Pencil,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  adminCorrectSubjectRecordAction,
  adminDeleteSingleSubjectRecordAction,
  adminDeleteSubjectSessionAction,
  finalizeSubjectSessionAction,
  saveSubjectDraftAttendanceAction,
  takeOverSubjectSessionAction,
} from '@/app/(protected)/absensi/subject-actions';
import {
  QrCameraScanner,
  type QrScanFeedback,
} from '@/components/attendance/QrCameraScanner';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import {
  ATTENDANCE_STATUS_META,
  SCHOOL_DAY_LABELS,
  TEACHER_MONITORING_STATUS_META,
} from '@/lib/auth/constants';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime, formatTimeShort } from '@/lib/utils/date';
import type {
  AttendanceStatus,
  SessionStatus,
  TeacherMonitoringStatus,
  UserRole,
} from '@/types/database';

export interface SubjectScheduleSlotOption {
  scheduleId: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  dayOfWeek: number;
  periodNumber: number;
  startTime: string;
  endTime: string;
  canWriteDirectly: boolean;
  isLiveNow: boolean;
  sessionStatus: SessionStatus | null;
  monitoringStatus: TeacherMonitoringStatus | null;
  substituteTeacherId: string | null;
  substituteTeacherName: string | null;
}

export interface SubjectSessionInfoView {
  id: string;
  sessionStatus: SessionStatus;
  takenById: string;
  takenByName: string;
  isSubstitute: boolean;
  substituteReason: string | null;
  takenOverAt: string | null;
  finalizedAt: string | null;
  updatedAt: string;
}

export interface SubjectAttendanceStudentRow {
  studentId: string;
  nis: string;
  fullName: string;
  gender: 'L' | 'P' | null;
  recordId: string | null;
  status: AttendanceStatus | null;
  notes: string;
}

export interface SubjectSessionLogItem {
  id: string;
  action: string;
  reason: string | null;
  changedByName: string;
  changedAt: string;
  studentName: string | null;
}

interface SubjectAttendanceBoardProps {
  role: UserRole;
  currentUserId: string;
  selectedDate: string;
  selectedDayOfWeek: number;
  selectedScheduleId: string;
  scheduleSlots: SubjectScheduleSlotOption[];
  sessionInfo: SubjectSessionInfoView | null;
  initialRows: SubjectAttendanceStudentRow[];
  auditLogs: SubjectSessionLogItem[];
}

type StatusFilterKey = 'ALL' | 'UNMARKED' | AttendanceStatus;

const STATUS_BUTTON_LIST: AttendanceStatus[] = ['H', 'T', 'S', 'I', 'A'];

export function SubjectAttendanceBoard({
  role,
  currentUserId,
  selectedDate,
  selectedDayOfWeek,
  selectedScheduleId,
  scheduleSlots,
  sessionInfo,
  initialRows,
  auditLogs,
}: SubjectAttendanceBoardProps) {
  const router = useRouter();
  const [isNavPending, startNavTransition] = useTransition();

  const contextKey = `${selectedDate}|${selectedScheduleId}`;
  const [draftState, setDraftState] = useState<{
    key: string;
    edits: Record<string, { status?: AttendanceStatus; notes?: string }>;
  }>({ key: contextKey, edits: {} });

  const activeEdits = useMemo(
    () => (draftState.key === contextKey ? draftState.edits : {}),
    [draftState, contextKey]
  );

  const rows = useMemo<SubjectAttendanceStudentRow[]>(
    () =>
      initialRows.map((r) => {
        const patch = activeEdits[r.studentId];
        if (!patch) return r;
        return {
          ...r,
          status: patch.status !== undefined ? patch.status : r.status,
          notes: patch.notes !== undefined ? patch.notes : r.notes,
        };
      }),
    [initialRows, activeEdits]
  );

  const [slotClassFilter, setSlotClassFilter] = useState<string>('ALL');
  const [slotSubjectFilter, setSlotSubjectFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('ALL');
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);

  // Modal Pengambilalihan Guru Pengganti
  const [takeOverOpen, setTakeOverOpen] = useState(false);
  const [takeOverReason, setTakeOverReason] = useState('');
  const [takingOver, setTakingOver] = useState(false);

  // Modal Koreksi Admin
  const [correctRow, setCorrectRow] =
    useState<SubjectAttendanceStudentRow | null>(null);
  const [correctStatus, setCorrectStatus] = useState<AttendanceStatus>('H');
  const [correctNotes, setCorrectNotes] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [correcting, setCorrecting] = useState(false);

  // Modal Hapus 1 Siswa & Hapus Sesi
  const [deleteRowTarget, setDeleteRowTarget] =
    useState<SubjectAttendanceStudentRow | null>(null);
  const [deleteRowReason, setDeleteRowReason] = useState('');
  const [deletingRow, setDeletingRow] = useState(false);

  const [deleteSessionOpen, setDeleteSessionOpen] = useState(false);
  const [deleteSessionReason, setDeleteSessionReason] = useState('');
  const [deletingSession, setDeletingSession] = useState(false);

  const isAdmin = role === 'admin';
  const activeSlot =
    scheduleSlots.find((s) => s.scheduleId === selectedScheduleId) ?? null;

  const isBlockedByPiket =
    activeSlot?.monitoringStatus === 'dibatalkan' ||
    activeSlot?.monitoringStatus === 'kosong';

  const canTakeOver =
    Boolean(activeSlot) &&
    !isBlockedByPiket &&
    role !== 'kepala' &&
    role !== 'siswa' &&
    sessionInfo?.sessionStatus !== 'finalized';

  const isWriter =
    !isBlockedByPiket &&
    Boolean(
      isAdmin ||
        activeSlot?.canWriteDirectly ||
        (sessionInfo &&
          sessionInfo.isSubstitute &&
          sessionInfo.takenById === currentUserId &&
          sessionInfo.sessionStatus === 'draft')
    );

  const isFinalized = sessionInfo?.sessionStatus === 'finalized';
  const canEditDraft = Boolean(activeSlot) && isWriter && !isFinalized;

  function navigateWithParams(nextDate: string, nextScheduleId?: string) {
    const params = new URLSearchParams();
    params.set('tanggal', nextDate);
    if (nextScheduleId) params.set('jadwal', nextScheduleId);
    startNavTransition(() => {
      router.push(`/absensi?${params.toString()}`);
    });
  }

  const stats = useMemo(() => {
    const res = {
      total: rows.length,
      unmarked: 0,
      H: 0,
      T: 0,
      S: 0,
      I: 0,
      A: 0,
    };
    for (const r of rows) {
      if (r.status === null) res.unmarked += 1;
      else res[r.status] += 1;
    }
    return res;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'UNMARKED' && r.status !== null) return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'UNMARKED' &&
        r.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) || r.nis.toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, statusFilter]);

  function updateRowStatus(studentId: string, status: AttendanceStatus) {
    if (!canEditDraft) return;
    setDraftState((prev) => {
      const base = prev.key === contextKey ? prev.edits : {};
      return {
        key: contextKey,
        edits: {
          ...base,
          [studentId]: { ...base[studentId], status },
        },
      };
    });
  }

  function updateRowNotes(studentId: string, notes: string) {
    if (!canEditDraft) return;
    setDraftState((prev) => {
      const base = prev.key === contextKey ? prev.edits : {};
      return {
        key: contextKey,
        edits: {
          ...base,
          [studentId]: { ...base[studentId], notes },
        },
      };
    });
  }

  async function handleQrScanToken(token: string): Promise<QrScanFeedback> {
    if (!activeSlot) {
      return { ok: false, message: 'Jadwal pelajaran belum dipilih.' };
    }
    const response = await fetch('/api/absensi/scan-qr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        scheduleId: activeSlot.scheduleId,
        attendanceDate: selectedDate,
      }),
    });

    const data = (await response.json()) as {
      ok?: boolean;
      alreadyRecorded?: boolean;
      status?: AttendanceStatus;
      notes?: string;
      student?: { id: string; nis: string; full_name: string };
      message?: string;
      error?: string;
    };

    if (!response.ok || !data.ok || !data.student) {
      return {
        ok: false,
        message: data.error ?? 'Gagal memproses QR Code.',
      };
    }

    const scannedId = data.student.id;
    const scannedStatus = data.status ?? 'H';
    const scannedNotes = data.notes ?? '';
    setDraftState((prev) => {
      const base = prev.key === contextKey ? prev.edits : {};
      return {
        key: contextKey,
        edits: {
          ...base,
          [scannedId]: {
            ...base[scannedId],
            status: scannedStatus,
            notes: scannedNotes || base[scannedId]?.notes,
          },
        },
      };
    });

    if (!data.alreadyRecorded) {
      router.refresh();
    }

    return {
      ok: true,
      alreadyRecorded: data.alreadyRecorded,
      studentName: data.student.full_name,
      studentNis: data.student.nis,
      message: data.message ?? `${data.student.full_name} tercatat Hadir (H).`,
    };
  }

  async function handleSaveDraft() {
    if (!activeSlot) return;
    setSavingDraft(true);
    setFeedback(null);
    const res = await saveSubjectDraftAttendanceAction({
      scheduleId: activeSlot.scheduleId,
      attendanceDate: selectedDate,
      records: rows.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        notes: r.notes,
      })),
    });
    setSavingDraft(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      setDraftState({ key: contextKey, edits: {} });
      router.refresh();
    }
  }

  async function handleFinalizeConfirmed() {
    if (!activeSlot) return;
    setFinalizing(true);
    setFeedback(null);
    const res = await finalizeSubjectSessionAction({
      scheduleId: activeSlot.scheduleId,
      attendanceDate: selectedDate,
      records: rows.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        notes: r.notes,
      })),
    });
    setFinalizing(false);
    setFinalizeConfirmOpen(false);
    setFeedback({ variant: res.ok ? 'success' : 'error', message: res.message });
    if (res.ok) {
      setDraftState({ key: contextKey, edits: {} });
      router.refresh();
    }
  }

  async function handleTakeOver() {
    if (!activeSlot) return;
    setTakingOver(true);
    setFeedback(null);
    const res = await takeOverSubjectSessionAction({
      scheduleId: activeSlot.scheduleId,
      attendanceDate: selectedDate,
      reason: takeOverReason,
    });
    setTakingOver(false);
    if (res.ok) {
      setTakeOverOpen(false);
      setTakeOverReason('');
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } else {
      setFeedback({ variant: 'error', message: res.message });
    }
  }

  async function handleSubmitCorrection() {
    if (!correctRow?.recordId) return;
    setCorrecting(true);
    setFeedback(null);
    const res = await adminCorrectSubjectRecordAction({
      recordId: correctRow.recordId,
      newStatus: correctStatus,
      newNotes: correctNotes,
      reason: correctReason,
    });
    setCorrecting(false);
    if (res.ok) {
      setCorrectRow(null);
      setCorrectReason('');
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } else {
      setFeedback({ variant: 'error', message: res.message });
    }
  }

  async function handleSubmitDeleteRow() {
    if (!deleteRowTarget?.recordId) return;
    setDeletingRow(true);
    const res = await adminDeleteSingleSubjectRecordAction({
      recordId: deleteRowTarget.recordId,
      reason: deleteRowReason,
    });
    setDeletingRow(false);
    if (res.ok) {
      setDeleteRowTarget(null);
      setDeleteRowReason('');
      setDraftState({ key: contextKey, edits: {} });
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } else {
      setFeedback({ variant: 'error', message: res.message });
    }
  }

  async function handleSubmitDeleteSession() {
    if (!activeSlot) return;
    setDeletingSession(true);
    const res = await adminDeleteSubjectSessionAction({
      classId: activeSlot.classId,
      subjectId: activeSlot.subjectId,
      attendanceDate: selectedDate,
      reason: deleteSessionReason,
    });
    setDeletingSession(false);
    if (res.ok) {
      setDeleteSessionOpen(false);
      setDeleteSessionReason('');
      setDraftState({ key: contextKey, edits: {} });
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } else {
      setFeedback({ variant: 'error', message: res.message });
    }
  }

  const slotClassOptions = useMemo(
    () =>
      Array.from(new Set(scheduleSlots.map((s) => s.className))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [scheduleSlots]
  );

  const slotSubjectOptions = useMemo(
    () =>
      Array.from(
        new Map(
          scheduleSlots.map((s) => [
            s.subjectId,
            { id: s.subjectId, name: s.subjectName },
          ])
        ).values()
      ).sort((a, b) => a.name.localeCompare(b.name)),
    [scheduleSlots]
  );

  const visibleScheduleSlots = useMemo(() => {
    return scheduleSlots.filter((s) => {
      if (slotClassFilter !== 'ALL' && s.className !== slotClassFilter) {
        return false;
      }
      if (slotSubjectFilter !== 'ALL' && s.subjectId !== slotSubjectFilter) {
        return false;
      }
      return true;
    });
  }, [scheduleSlots, slotClassFilter, slotSubjectFilter]);

  const isWeekend = selectedDayOfWeek === 6 || selectedDayOfWeek === 7;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Presensi Siswa Per Mata Pelajaran
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pilih jadwal mata pelajaran sesuai jam mengajar, pindai QR Code
            kartu siswa dengan kamera, lalu selesaikan sesi sebelum finalisasi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/jadwal"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Clock className="h-4 w-4 text-sky-700" />
            Lihat Jadwal Lengkap
          </Link>
          {isAdmin ? (
            <Link
              href="/absensi/hapus"
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Hapus Presensi (Arsip/Mapel)
            </Link>
          ) : null}
        </div>
      </div>

      {/* Filter Tanggal & Daftar Jadwal Hari Ini */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="w-full sm:max-w-xs">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tanggal Pelajaran ({SCHOOL_DAY_LABELS[selectedDayOfWeek] ?? '-'})
            </label>
            <div className="relative mt-1.5">
              <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                disabled={isNavPending}
                onChange={(e) => {
                  if (e.target.value) navigateWithParams(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm font-medium text-slate-900"
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Menampilkan <strong>{scheduleSlots.length}</strong> jadwal mata
            pelajaran sesuai hak akses Anda pada hari{' '}
            <strong>{SCHOOL_DAY_LABELS[selectedDayOfWeek]}</strong>.
          </p>
        </div>

        {isWeekend ? (
          <Alert variant="warning">
            Tanggal {selectedDate} adalah hari{' '}
            <strong>{SCHOOL_DAY_LABELS[selectedDayOfWeek]}</strong>. Jadwal
            pembelajaran efektif MTs Muhammadiyah Tarogong berlangsung hari
            Senin–Jumat.
          </Alert>
        ) : scheduleSlots.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title="Tidak ada jadwal mata pelajaran"
            description="Belum ada jadwal pelajaran yang ditugaskan kepada Anda atau kelas Anda pada hari ini. Admin dapat mengisi jadwal melalui menu Jadwal Pelajaran."
          />
        ) : (
          <div className="space-y-3">
            {scheduleSlots.length > 3 ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                <select
                  aria-label="Filter kelas jadwal"
                  value={slotClassFilter}
                  onChange={(e) => setSlotClassFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  <option value="ALL">Semua Kelas ({slotClassOptions.length})</option>
                  {slotClassOptions.map((c) => (
                    <option key={c} value={c}>
                      Kelas {c}
                    </option>
                  ))}
                </select>
                {slotSubjectOptions.length > 1 ? (
                  <select
                    aria-label="Filter mapel jadwal"
                    value={slotSubjectFilter}
                    onChange={(e) => setSlotSubjectFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  >
                    <option value="ALL">
                      Semua Mapel ({slotSubjectOptions.length})
                    </option>
                    {slotSubjectOptions.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleScheduleSlots.map((slot) => {
              const selected = slot.scheduleId === selectedScheduleId;
              const monMeta = slot.monitoringStatus
                ? TEACHER_MONITORING_STATUS_META[slot.monitoringStatus]
                : null;
              return (
                <button
                  key={slot.scheduleId}
                  type="button"
                  disabled={isNavPending}
                  onClick={() =>
                    navigateWithParams(selectedDate, slot.scheduleId)
                  }
                  className={cn(
                    'flex flex-col rounded-2xl border p-3.5 text-left transition',
                    selected
                      ? 'border-[#0f294a] bg-[#0f294a] text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50/70 text-slate-900 hover:border-sky-300 hover:bg-sky-50/40'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        'rounded-lg px-2 py-0.5 text-[11px] font-bold',
                        selected
                          ? 'bg-white/15 text-emerald-300'
                          : 'bg-sky-100 text-sky-900'
                      )}
                    >
                      JP {slot.periodNumber} • {formatTimeShort(slot.startTime)}–
                      {formatTimeShort(slot.endTime)}
                    </span>
                    <span
                      className={cn(
                        'rounded-lg px-2 py-0.5 text-[11px] font-bold',
                        selected
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'bg-slate-200 text-slate-800'
                      )}
                    >
                      Kelas {slot.className}
                    </span>
                  </div>

                  <p className="mt-2 text-sm font-bold leading-snug">
                    {slot.subjectName}
                  </p>
                  <p
                    className={cn(
                      'mt-0.5 text-xs',
                      selected ? 'text-sky-100' : 'text-slate-600'
                    )}
                  >
                    Guru: {slot.teacherName}
                    {slot.substituteTeacherName
                      ? ` → Pengganti: ${slot.substituteTeacherName}`
                      : ''}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {slot.isLiveNow ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                        Sedang Berlangsung
                      </span>
                    ) : null}
                    {slot.sessionStatus === 'finalized' ? (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                          selected
                            ? 'bg-emerald-400/20 text-emerald-200'
                            : 'bg-emerald-100 text-emerald-800'
                        )}
                      >
                        Sesi Final
                      </span>
                    ) : slot.sessionStatus === 'draft' ? (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                          selected
                            ? 'bg-amber-400/20 text-amber-200'
                            : 'bg-amber-100 text-amber-800'
                        )}
                      >
                        Draft
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                          selected
                            ? 'bg-white/15 text-sky-100'
                            : 'bg-slate-200 text-slate-700'
                        )}
                      >
                        Belum Diabsen
                      </span>
                    )}
                    {monMeta ? (
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                          selected
                            ? 'border-white/25 bg-white/10 text-white'
                            : monMeta.badgeClass
                        )}
                      >
                        Piket: {monMeta.shortLabel}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
            </div>
          </div>
        )}
      </section>

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      {activeSlot ? (
        <>
          {/* Header Sesi Terpilih */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-[#0f294a] px-2.5 py-1 text-xs font-bold text-white">
                    Kelas {activeSlot.className}
                  </span>
                  <span className="rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-900">
                    {activeSlot.subjectCode} — {activeSlot.subjectName}
                  </span>
                  <span className="text-xs font-semibold text-slate-600">
                    JP ke-{activeSlot.periodNumber} (
                    {formatTimeShort(activeSlot.startTime)}–
                    {formatTimeShort(activeSlot.endTime)} WIB)
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  Guru Pengampu: <strong>{activeSlot.teacherName}</strong>
                  {sessionInfo ? (
                    <>
                      {' '}
                      • Pencatat: <strong>{sessionInfo.takenByName}</strong>
                      {sessionInfo.isSubstitute ? (
                        <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">
                          Guru Pengganti
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {sessionInfo?.sessionStatus === 'finalized' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                    <Lock className="h-3.5 w-3.5" />
                    Final
                  </span>
                ) : sessionInfo?.sessionStatus === 'draft' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">
                    Draft Terbuka
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                    Belum Dibuka
                  </span>
                )}

                {canTakeOver && !isWriter ? (
                  <button
                    type="button"
                    onClick={() => setTakeOverOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Ambil Alih Guru Pengganti
                  </button>
                ) : null}

                {isAdmin && sessionInfo ? (
                  <button
                    type="button"
                    onClick={() => setDeleteSessionOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Sesi Mapel
                  </button>
                ) : null}
              </div>
            </div>

            {isBlockedByPiket ? (
              <Alert variant="warning" className="mt-3">
                Jadwal pelajaran ini telah dicatat oleh Guru Piket sebagai{' '}
                <strong>
                  {activeSlot.monitoringStatus === 'dibatalkan'
                    ? 'Jadwal Dibatalkan'
                    : 'Jam Pelajaran Kosong'}
                </strong>
                . Presensi siswa dinonaktifkan dan tidak akan dihitung sebagai
                Alpa.
              </Alert>
            ) : !isWriter ? (
              <Alert variant="info" className="mt-3">
                Anda melihat sesi ini dalam mode <strong>baca saja</strong>{' '}
                (Wali Kelas / Kepala Madrasah).
              </Alert>
            ) : null}
          </section>

          {/* Pemindai Kamera QR */}
          {canEditDraft ? (
            <QrCameraScanner
              disabled={!canEditDraft}
              onScanToken={handleQrScanToken}
            />
          ) : null}

          {/* Ringkasan & Kontrol Filter */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { key: 'ALL', label: `Semua (${stats.total})` },
                  { key: 'UNMARKED', label: `Belum Diabsen (${stats.unmarked})` },
                  { key: 'H', label: `Hadir (${stats.H})` },
                  { key: 'T', label: `Terlambat (${stats.T})` },
                  { key: 'S', label: `Sakit (${stats.S})` },
                  { key: 'I', label: `Izin (${stats.I})` },
                  { key: 'A', label: `Alpa (${stats.A})` },
                ] as Array<{ key: StatusFilterKey; label: string }>
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={cn(
                    'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                    statusFilter === tab.key
                      ? 'border-[#0f294a] bg-[#0f294a] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau NIS siswa..."
                  className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
                />
              </div>

              {canEditDraft ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingDraft || finalizing}
                    onClick={() => void handleSaveDraft()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    {savingDraft ? 'Menyimpan...' : 'Simpan Draft'}
                  </button>
                  <button
                    type="button"
                    disabled={savingDraft || finalizing || stats.unmarked > 0}
                    onClick={() => setFinalizeConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    title={
                      stats.unmarked > 0
                        ? 'Lengkapi seluruh siswa sebelum finalisasi'
                        : 'Finalisasi sesi presensi'
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Selesaikan &amp; Finalisasi
                  </button>
                </div>
              ) : null}
            </div>

            {canEditDraft && stats.unmarked > 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Masih ada <strong>{stats.unmarked} siswa</strong> berstatus{' '}
                  <strong>Belum Diabsen</strong>. Lengkapi status seluruh siswa
                  sebelum menekan tombol Finalisasi.
                </span>
              </div>
            ) : null}

            {/* Daftar Siswa Mobile Cards */}
            <div className="space-y-3 lg:hidden">
              {filteredRows.map((row, idx) => (
                <div
                  key={row.studentId}
                  className="rounded-2xl border border-slate-200 bg-slate-50/40 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">
                        #{idx + 1} • NIS {row.nis}
                      </p>
                      <p className="text-sm font-bold text-slate-900">
                        {row.fullName}
                      </p>
                    </div>
                    {row.status ? (
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-xs font-bold',
                          ATTENDANCE_STATUS_META[row.status].bgClass
                        )}
                      >
                        {ATTENDANCE_STATUS_META[row.status].label}
                      </span>
                    ) : (
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                        Belum Diabsen
                      </span>
                    )}
                  </div>

                  {canEditDraft ? (
                    <div className="mt-3 space-y-2">
                      <div className="grid grid-cols-5 gap-1.5">
                        {STATUS_BUTTON_LIST.map((st) => {
                          const active = row.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateRowStatus(row.studentId, st)}
                              className={cn(
                                'rounded-xl border py-2 text-xs font-bold transition',
                                active
                                  ? 'border-[#0f294a] bg-[#0f294a] text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              )}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={row.notes}
                        onChange={(e) =>
                          updateRowNotes(row.studentId, e.target.value)
                        }
                        placeholder="Catatan (opsional)..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      />
                    </div>
                  ) : row.notes ? (
                    <p className="mt-2 text-xs text-slate-600">
                      Catatan: {row.notes}
                    </p>
                  ) : null}

                  {isAdmin && row.recordId ? (
                    <div className="mt-2.5 flex gap-2 border-t border-slate-200 pt-2">
                      {isFinalized ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCorrectRow(row);
                            setCorrectStatus(row.status ?? 'H');
                            setCorrectNotes(row.notes);
                            setCorrectReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
                        >
                          <Pencil className="h-3 w-3" />
                          Koreksi
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteRowTarget(row);
                          setDeleteRowReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" />
                        Hapus
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            {/* Daftar Siswa Desktop Table */}
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-slate-500">
                      No
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-slate-500">
                      NIS
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-slate-500">
                      Nama Siswa
                    </th>
                    <th className="px-3 py-2.5 text-center text-xs font-semibold text-slate-500">
                      Status Kehadiran
                    </th>
                    <th className="px-3 py-2.5 text-left text-xs font-semibold text-slate-500">
                      Catatan
                    </th>
                    {isAdmin ? (
                      <th className="px-3 py-2.5 text-right text-xs font-semibold text-slate-500">
                        Aksi Admin
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredRows.map((row, idx) => (
                    <tr key={row.studentId} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2.5 text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                        {row.nis}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {row.fullName}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {canEditDraft ? (
                          <div className="inline-flex gap-1">
                            {STATUS_BUTTON_LIST.map((st) => {
                              const active = row.status === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    updateRowStatus(row.studentId, st)
                                  }
                                  title={ATTENDANCE_STATUS_META[st].label}
                                  className={cn(
                                    'h-8 w-8 rounded-lg border text-xs font-bold transition',
                                    active
                                      ? 'border-[#0f294a] bg-[#0f294a] text-white'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  )}
                                >
                                  {st}
                                </button>
                              );
                            })}
                          </div>
                        ) : row.status ? (
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold',
                              ATTENDANCE_STATUS_META[row.status].bgClass
                            )}
                          >
                            {ATTENDANCE_STATUS_META[row.status].label}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Belum Diabsen
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {canEditDraft ? (
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) =>
                              updateRowNotes(row.studentId, e.target.value)
                            }
                            placeholder="Catatan..."
                            className="w-full min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                          />
                        ) : (
                          <span className="text-xs text-slate-600">
                            {row.notes || '—'}
                          </span>
                        )}
                      </td>
                      {isAdmin ? (
                        <td className="px-3 py-2.5 text-right">
                          {row.recordId ? (
                            <div className="inline-flex gap-1">
                              {isFinalized ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCorrectRow(row);
                                    setCorrectStatus(row.status ?? 'H');
                                    setCorrectNotes(row.notes);
                                    setCorrectReason('');
                                  }}
                                  className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800"
                                >
                                  Koreksi
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteRowTarget(row);
                                  setDeleteRowReason('');
                                }}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700"
                              >
                                Hapus
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Jejak Audit Sesi (Admin / Kepala) */}
          {auditLogs.length > 0 ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserCheck className="h-4 w-4 text-sky-700" />
                Catatan Audit Sesi Mata Pelajaran
              </h2>
              <div className="space-y-2 text-xs">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col justify-between gap-1 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 sm:flex-row sm:items-center"
                  >
                    <div>
                      <span className="font-bold text-slate-800">
                        {log.action}
                      </span>
                      {log.studentName ? ` • ${log.studentName}` : ''}
                      {log.reason ? (
                        <span className="text-slate-600"> — {log.reason}</span>
                      ) : null}
                    </div>
                    <div className="text-slate-500">
                      {log.changedByName} •{' '}
                      {formatJakartaDateTime(log.changedAt)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      <ConfirmDialog
        open={finalizeConfirmOpen}
        title="Selesaikan & Finalisasi Sesi?"
        description="Setelah difinalisasi, seluruh status presensi siswa pada mata pelajaran ini akan terkunci dan hanya dapat dikoreksi oleh Administrator dengan alasan audit."
        confirmLabel="Ya, Finalisasi"
        cancelLabel="Periksa Lagi"
        loading={finalizing}
        onConfirm={() => void handleFinalizeConfirmed()}
        onCancel={() => setFinalizeConfirmOpen(false)}
      />

      <Modal
        open={takeOverOpen}
        onClose={() => !takingOver && setTakeOverOpen(false)}
        title="Ambil Alih Sesi sebagai Guru Pengganti"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Pengambilalihan sesi akan dicatat secara permanen ke audit log
            bersama nama dan alasan Anda.
          </p>
          <textarea
            rows={3}
            value={takeOverReason}
            onChange={(e) => setTakeOverReason(e.target.value)}
            placeholder="Contoh: Menggantikan guru pengampu yang sedang dinas luar..."
            className="w-full rounded-xl border border-slate-200 p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={takingOver}
              onClick={() => setTakeOverOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={takingOver || takeOverReason.trim().length < 3}
              onClick={() => void handleTakeOver()}
              className="rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {takingOver ? 'Memproses...' : 'Ambil Alih Sesi'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(correctRow)}
        onClose={() => !correcting && setCorrectRow(null)}
        title={`Koreksi Presensi: ${correctRow?.fullName ?? ''}`}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Status Baru
            </label>
            <select
              value={correctStatus}
              onChange={(e) =>
                setCorrectStatus(e.target.value as AttendanceStatus)
              }
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {STATUS_BUTTON_LIST.map((st) => (
                <option key={st} value={st}>
                  {st} — {ATTENDANCE_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Catatan
            </label>
            <input
              type="text"
              value={correctNotes}
              onChange={(e) => setCorrectNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Alasan Koreksi (Wajib Audit Log)
            </label>
            <textarea
              rows={2}
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Minimal 3 karakter..."
              className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={correcting}
              onClick={() => setCorrectRow(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={correcting || correctReason.trim().length < 3}
              onClick={() => void handleSubmitCorrection()}
              className="rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {correcting ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteRowTarget)}
        onClose={() => !deletingRow && setDeleteRowTarget(null)}
        title={`Hapus Catatan Presensi: ${deleteRowTarget?.fullName ?? ''}`}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Siswa akan kembali berstatus <strong>Belum Diabsen</strong> pada
            jam pelajaran ini.
          </p>
          <textarea
            rows={2}
            value={deleteRowReason}
            onChange={(e) => setDeleteRowReason(e.target.value)}
            placeholder="Alasan penghapusan (wajib minimal 3 karakter)..."
            className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteRowTarget(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingRow || deleteRowReason.trim().length < 3}
              onClick={() => void handleSubmitDeleteRow()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {deletingRow ? 'Menghapus...' : 'Hapus Catatan'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteSessionOpen}
        onClose={() => !deletingSession && setDeleteSessionOpen(false)}
        title="Hapus Seluruh Sesi Mata Pelajaran Ini?"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Seluruh catatan presensi siswa untuk mata pelajaran ini pada tanggal{' '}
            <strong>{selectedDate}</strong> akan dihapus beserta sesinya.
          </p>
          <textarea
            rows={2}
            value={deleteSessionReason}
            onChange={(e) => setDeleteSessionReason(e.target.value)}
            placeholder="Alasan penghapusan sesi (wajib minimal 3 karakter)..."
            className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteSessionOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingSession || deleteSessionReason.trim().length < 3}
              onClick={() => void handleSubmitDeleteSession()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {deletingSession ? 'Menghapus...' : 'Ya, Hapus Sesi'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

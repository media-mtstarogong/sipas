'use client';

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  History,
  Lock,
  Pencil,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition, type FormEvent } from 'react';
import {
  correctFinalAttendanceRecordAction,
  deleteAttendanceScopeAction,
  deleteSingleAttendanceRecordAction,
  finalizeAttendanceSessionAction,
  saveDraftAttendanceAction,
  takeOverSubstituteSessionAction,
} from '@/app/(protected)/absensi/actions';
import {
  QrCameraScanner,
  type QrScanFeedback,
} from '@/components/attendance/QrCameraScanner';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ATTENDANCE_STATUS_META } from '@/lib/auth/constants';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateLong, formatJakartaDateTime } from '@/lib/utils/date';
import type { AttendanceStatus, SessionStatus, UserRole } from '@/types/database';

export interface AttendanceClassOption {
  id: string;
  class_name: string;
  grade: number;
  canWriteDirectly: boolean;
}

export interface AttendanceStudentRow {
  studentId: string;
  nis: string;
  fullName: string;
  gender: 'L' | 'P' | null;
  recordId: string | null;
  status: AttendanceStatus | null;
  notes: string;
}

export interface SessionInfoView {
  id: string;
  sessionStatus: SessionStatus;
  takenById: string | null;
  takenByName: string;
  isSubstitute: boolean;
  substituteReason: string | null;
  takenOverAt: string | null;
  finalizedAt: string | null;
  updatedAt: string;
}

export interface SessionLogItem {
  id: string;
  action: string;
  reason: string | null;
  changedByName: string;
  changedAt: string;
  studentName: string | null;
}

interface DailyAttendanceBoardProps {
  role: UserRole;
  currentUserId: string;
  selectedDate: string;
  selectedClassId: string;
  accessibleClasses: AttendanceClassOption[];
  allClassesForSubstitute: Array<{ id: string; class_name: string; grade: number }>;
  sessionInfo: SessionInfoView | null;
  initialRows: AttendanceStudentRow[];
  auditLogs: SessionLogItem[];
}

type StatusFilter = 'all' | 'unmarked' | AttendanceStatus;
const STATUS_BUTTONS: AttendanceStatus[] = ['H', 'T', 'S', 'I', 'A'];

export function DailyAttendanceBoard({
  role,
  currentUserId,
  selectedDate,
  selectedClassId,
  accessibleClasses,
  allClassesForSubstitute,
  sessionInfo,
  initialRows,
  auditLogs,
}: DailyAttendanceBoardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [navPending, startTransition] = useTransition();

  const [rows, setRows] = useState<AttendanceStudentRow[]>(initialRows);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error' | 'info' | 'warning';
    message: string;
  } | null>(null);

  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);

  // Modal Pengambilalihan Guru Pengganti
  const [substituteModalOpen, setSubstituteModalOpen] = useState(false);
  const [subClassId, setSubClassId] = useState(
    selectedClassId || allClassesForSubstitute[0]?.id || ''
  );
  const [subReason, setSubReason] = useState('');
  const [subError, setSubError] = useState<string | null>(null);

  // Modal Koreksi Khusus Admin
  const [correctTarget, setCorrectTarget] =
    useState<AttendanceStudentRow | null>(null);
  const [correctStatus, setCorrectStatus] = useState<AttendanceStatus>('H');
  const [correctNotes, setCorrectNotes] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [correctError, setCorrectError] = useState<string | null>(null);

  // Modal Hapus 1 Catatan Siswa (Khusus Admin)
  const [deleteRecordTarget, setDeleteRecordTarget] =
    useState<AttendanceStudentRow | null>(null);
  const [deleteRecordReason, setDeleteRecordReason] = useState('');
  const [deleteRecordError, setDeleteRecordError] = useState<string | null>(
    null
  );

  // Modal Hapus Seluruh Sesi Hari Ini (Khusus Admin)
  const [deleteSessionOpen, setDeleteSessionOpen] = useState(false);
  const [deleteSessionReason, setDeleteSessionReason] = useState('');
  const [deleteSessionError, setDeleteSessionError] = useState<string | null>(
    null
  );

  // Sinkronkan state lokal ketika server merender props baru
  const [lastPropSignature, setLastPropSignature] = useState(
    `${selectedDate}|${selectedClassId}|${initialRows.map((r) => `${r.studentId}:${r.status ?? ''}`).join(',')}`
  );
  const currentPropSignature = `${selectedDate}|${selectedClassId}|${initialRows.map((r) => `${r.studentId}:${r.status ?? ''}`).join(',')}`;
  if (currentPropSignature !== lastPropSignature) {
    setLastPropSignature(currentPropSignature);
    setRows(initialRows);
  }

  const activeClass = accessibleClasses.find((c) => c.id === selectedClassId);
  const isAdmin = role === 'admin';
  const canSubstituteTakeover =
    role === 'admin' || role === 'guru' || role === 'wali';
  const isSubstituteActiveWriter = Boolean(
    sessionInfo &&
      sessionInfo.isSubstitute &&
      sessionInfo.takenById === currentUserId &&
      sessionInfo.sessionStatus === 'draft'
  );
  const canEditSession =
    sessionInfo?.sessionStatus !== 'finalized' &&
    Boolean(activeClass?.canWriteDirectly || isSubstituteActiveWriter || isAdmin);

  const counts = useMemo(() => {
    const result = {
      total: rows.length,
      unmarked: 0,
      H: 0,
      T: 0,
      S: 0,
      I: 0,
      A: 0,
    };
    for (const r of rows) {
      if (!r.status) {
        result.unmarked += 1;
      } else {
        result[r.status] += 1;
      }
    }
    return result;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'unmarked' && r.status !== null) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'unmarked' &&
        r.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) || r.nis.toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  function navigateSelection(nextDate: string, nextClassId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tanggal', nextDate);
    if (nextClassId) {
      params.set('kelas', nextClassId);
    } else {
      params.delete('kelas');
    }
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }

  function updateRowStatus(studentId: string, nextStatus: AttendanceStatus | null) {
    setRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, status: nextStatus } : row
      )
    );
  }

  function updateRowNotes(studentId: string, notes: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, notes } : row
      )
    );
  }

  async function handleQrScanToken(token: string): Promise<QrScanFeedback> {
    if (!selectedClassId) {
      return { ok: false, message: 'Pilih kelas terlebih dahulu.' };
    }

    try {
      const response = await fetch('/api/absensi/scan-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          classId: selectedClassId,
          attendanceDate: selectedDate,
        }),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        alreadyRecorded?: boolean;
        student?: { id: string; nis: string; full_name: string };
        status?: AttendanceStatus;
        notes?: string;
        message?: string;
        error?: string;
      };

      if (!response.ok || !data.ok || !data.student) {
        const errorMessage = data.error ?? 'Gagal memproses QR Code siswa.';
        setFeedback({
          variant: 'error',
          message: errorMessage,
        });
        return { ok: false, message: errorMessage };
      }

      const scannedStudentId = data.student.id;
      const recordedStatus = data.status ?? 'H';
      setRows((prev) =>
        prev.map((row) =>
          row.studentId === scannedStudentId
            ? { ...row, status: recordedStatus }
            : row
        )
      );

      const okMessage = data.message ?? 'Presensi siswa berhasil dicatat.';
      setFeedback({
        variant: data.alreadyRecorded ? 'info' : 'success',
        message: okMessage,
      });
      router.refresh();
      return {
        ok: true,
        alreadyRecorded: data.alreadyRecorded,
        message: okMessage,
      };
    } catch {
      const networkError =
        'Gagal terhubung ke server saat memproses QR Code. Periksa koneksi internet Anda.';
      setFeedback({
        variant: 'error',
        message: networkError,
      });
      return { ok: false, message: networkError };
    }
  }

  async function handleSaveDraft() {
    if (!selectedClassId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await saveDraftAttendanceAction({
        classId: selectedClassId,
        attendanceDate: selectedDate,
        records: rows.map((r) => ({
          studentId: r.studentId,
          status: r.status,
          notes: r.notes,
        })),
      });
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmFinalize() {
    if (!selectedClassId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await finalizeAttendanceSessionAction({
        classId: selectedClassId,
        attendanceDate: selectedDate,
        records: rows.map((r) => ({
          studentId: r.studentId,
          status: r.status,
          notes: r.notes,
        })),
      });
      setFinalizeConfirmOpen(false);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitSubstituteTakeover(event: FormEvent) {
    event.preventDefault();
    setSubError(null);
    setBusy(true);
    try {
      const res = await takeOverSubstituteSessionAction({
        classId: subClassId,
        attendanceDate: selectedDate,
        reason: subReason,
      });
      if (!res.ok) {
        setSubError(res.message);
        return;
      }
      setSubstituteModalOpen(false);
      setSubReason('');
      setFeedback({ variant: 'success', message: res.message });
      if (subClassId !== selectedClassId) {
        navigateSelection(selectedDate, subClassId);
      } else {
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  function openCorrectionModal(row: AttendanceStudentRow) {
    setCorrectTarget(row);
    setCorrectStatus(row.status ?? 'H');
    setCorrectNotes(row.notes);
    setCorrectReason('');
    setCorrectError(null);
  }

  async function handleSubmitCorrection(event: FormEvent) {
    event.preventDefault();
    if (!correctTarget?.recordId) return;
    setCorrectError(null);
    setBusy(true);
    try {
      const res = await correctFinalAttendanceRecordAction({
        recordId: correctTarget.recordId,
        newStatus: correctStatus,
        newNotes: correctNotes,
        reason: correctReason,
      });
      if (!res.ok) {
        setCorrectError(res.message);
        return;
      }
      setCorrectTarget(null);
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDeleteRecord(event: FormEvent) {
    event.preventDefault();
    if (!deleteRecordTarget?.recordId) return;
    setDeleteRecordError(null);
    setBusy(true);
    try {
      const res = await deleteSingleAttendanceRecordAction({
        recordId: deleteRecordTarget.recordId,
        reason: deleteRecordReason,
      });
      if (!res.ok) {
        setDeleteRecordError(res.message);
        return;
      }
      setDeleteRecordTarget(null);
      setDeleteRecordReason('');
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDeleteTodaySession(event: FormEvent) {
    event.preventDefault();
    if (!selectedClassId) return;
    setDeleteSessionError(null);
    setBusy(true);
    try {
      const res = await deleteAttendanceScopeAction({
        startDate: selectedDate,
        endDate: selectedDate,
        classId: selectedClassId,
        reason: deleteSessionReason,
      });
      if (!res.ok) {
        setDeleteSessionError(res.message);
        return;
      }
      setDeleteSessionOpen(false);
      setDeleteSessionReason('');
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Presensi Hari Ini
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {formatJakartaDateLong(selectedDate)} (Zona Waktu Asia/Jakarta).
            Satu sesi presensi per kelas setiap hari pada jam pertama.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <Link
              href="/absensi/hapus"
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Hapus Presensi (Harian/Bulanan/Semester)
            </Link>
          ) : null}
          {canSubstituteTakeover && allClassesForSubstitute.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSubClassId(
                  selectedClassId || allClassesForSubstitute[0]?.id || ''
                );
                setSubError(null);
                setSubstituteModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              <UserPlus className="h-4 w-4" />
              Ambil Alih Guru Pengganti
            </button>
          ) : null}
        </div>
      </div>

      {/* Selector Tanggal & Kelas */}
      <section className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-12 sm:p-5">
        <div className="sm:col-span-4">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Tanggal Presensi
          </label>
          <input
            type="date"
            value={selectedDate}
            disabled={navPending}
            onChange={(event) =>
              navigateSelection(event.target.value, selectedClassId)
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-5">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Kelas
          </label>
          <select
            value={selectedClassId}
            disabled={navPending || accessibleClasses.length === 0}
            onChange={(event) =>
              navigateSelection(selectedDate, event.target.value)
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
          >
            {accessibleClasses.length === 0 ? (
              <option value="">Belum ada kelas ditugaskan</option>
            ) : (
              accessibleClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.class_name} (Tingkat {cls.grade})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex flex-col justify-end gap-2 sm:col-span-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="text-slate-500">Status Sesi: </span>
            {sessionInfo?.sessionStatus === 'finalized' ? (
              <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                <Lock className="h-3.5 w-3.5" />
                Final (Terkunci)
              </span>
            ) : sessionInfo ? (
              <span className="font-bold text-sky-700">Draft / Terbuka</span>
            ) : (
              <span className="font-semibold text-slate-600">
                Belum Dimulai
              </span>
            )}
          </div>
          {isAdmin && sessionInfo ? (
            <button
              type="button"
              onClick={() => {
                setDeleteSessionReason('');
                setDeleteSessionError(null);
                setDeleteSessionOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Sesi Hari Ini
            </button>
          ) : null}
        </div>
      </section>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={
            feedback.variant === 'success'
              ? 'Berhasil'
              : feedback.variant === 'error'
                ? 'Perhatian'
                : 'Informasi'
          }
        >
          {feedback.message}
        </Alert>
      ) : null}

      {sessionInfo ? (
        <Alert
          variant={sessionInfo.isSubstitute ? 'warning' : 'info'}
          title={
            sessionInfo.isSubstitute
              ? `Diambil Alih Guru Pengganti: ${sessionInfo.takenByName}`
              : `Petugas Presensi: ${sessionInfo.takenByName}`
          }
        >
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span>
              Terakhir diperbarui: {formatJakartaDateTime(sessionInfo.updatedAt)}
            </span>
            {sessionInfo.finalizedAt ? (
              <span>
                Difinalisasi: {formatJakartaDateTime(sessionInfo.finalizedAt)}
              </span>
            ) : null}
            {sessionInfo.isSubstitute && sessionInfo.substituteReason ? (
              <span>Alasan pengambilalihan: {sessionInfo.substituteReason}</span>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {!canEditSession && activeClass ? (
        <Alert variant="info" title="Mode Hanya Baca (Read-Only)">
          {sessionInfo?.sessionStatus === 'finalized'
            ? 'Sesi presensi ini sudah difinalisasi. Perubahan hanya dapat dilakukan melalui mekanisme koreksi khusus Administrator.'
            : 'Anda melihat presensi kelas ini secara read-only sesuai penugasan Anda.'}
        </Alert>
      ) : null}

      {accessibleClasses.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Belum ada kelas yang dapat diakses"
          description="Akun Anda belum memiliki penugasan kelas. Jika Anda bertugas sebagai guru pengganti hari ini, gunakan tombol Ambil Alih Guru Pengganti di atas."
        />
      ) : (
        <>
          {/* QR Camera Scanner untuk Guru Tugas / Pengganti / Admin saat sesi belum final */}
          {canEditSession ? (
            <QrCameraScanner
              disabled={busy}
              onScanToken={handleQrScanToken}
            />
          ) : null}

          {/* Ringkasan Status Counter */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-semibold uppercase text-slate-500">
                Belum Diabsen
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {counts.unmarked}
              </p>
            </div>
            {STATUS_BUTTONS.map((st) => {
              const meta = ATTENDANCE_STATUS_META[st];
              return (
                <div
                  key={st}
                  className={cn('rounded-xl border px-3.5 py-3', meta.bgClass)}
                >
                  <p className="text-[11px] font-semibold uppercase">
                    {meta.label} ({st})
                  </p>
                  <p className="mt-1 text-xl font-bold">{counts[st]}</p>
                </div>
              );
            })}
          </section>

          {/* Search + Filter Status + Action Buttons */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari nama siswa atau NIS..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {canEditSession ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || rows.length === 0}
                    onClick={handleSaveDraft}
                    className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900 transition hover:bg-sky-100 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    Simpan Draft
                  </button>
                  <button
                    type="button"
                    disabled={busy || rows.length === 0}
                    onClick={() => {
                      if (counts.unmarked > 0) {
                        setFeedback({
                          variant: 'warning',
                          message: `Masih ada ${counts.unmarked} siswa berstatus "Belum Diabsen". Seluruh siswa aktif wajib ditentukan statusnya sebelum finalisasi.`,
                        });
                        return;
                      }
                      setFinalizeConfirmOpen(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Finalisasi Sesi
                  </button>
                </div>
              ) : null}
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'all', label: `Semua (${counts.total})` },
                  {
                    key: 'unmarked',
                    label: `Belum Diabsen (${counts.unmarked})`,
                  },
                  { key: 'H', label: `Hadir (${counts.H})` },
                  { key: 'T', label: `Terlambat (${counts.T})` },
                  { key: 'S', label: `Sakit (${counts.S})` },
                  { key: 'I', label: `Izin (${counts.I})` },
                  { key: 'A', label: `Alpa (${counts.A})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setStatusFilter(chip.key)}
                  className={cn(
                    'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                    statusFilter === chip.key
                      ? 'bg-[#0f294a] text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Daftar Siswa */}
            {filteredRows.length === 0 ? (
              <EmptyState
                icon={UserCheck}
                title="Tidak ada siswa pada daftar ini"
                description={
                  rows.length === 0
                    ? 'Kelas ini belum memiliki siswa aktif.'
                    : 'Ubah kata kunci pencarian atau filter status untuk melihat siswa lain.'
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">NIS & Nama Siswa</th>
                      <th className="px-4 py-3">Status Kehadiran</th>
                      <th className="px-4 py-3">Catatan</th>
                      {isAdmin && sessionInfo ? (
                        <th className="px-4 py-3 text-right">Aksi Admin</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredRows.map((row) => (
                      <tr key={row.studentId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {row.fullName}
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            NIS {row.nis}
                          </p>
                        </td>

                        <td className="px-4 py-3">
                          {canEditSession ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {STATUS_BUTTONS.map((code) => {
                                const selected = row.status === code;
                                return (
                                  <button
                                    key={code}
                                    type="button"
                                    onClick={() =>
                                      updateRowStatus(
                                        row.studentId,
                                        selected ? null : code
                                      )
                                    }
                                    className={cn(
                                      'rounded-lg border px-2.5 py-1.5 text-xs font-bold transition',
                                      selected
                                        ? code === 'H'
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : code === 'T'
                                            ? 'border-orange-500 bg-orange-500 text-white'
                                            : code === 'S'
                                              ? 'border-amber-500 bg-amber-500 text-white'
                                              : code === 'I'
                                                ? 'border-sky-600 bg-sky-600 text-white'
                                                : 'border-rose-600 bg-rose-600 text-white'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                                    )}
                                  >
                                    {code}
                                  </button>
                                );
                              })}
                              {!row.status ? (
                                <span className="ml-1 text-xs italic text-slate-400">
                                  Belum Diabsen
                                </span>
                              ) : null}
                            </div>
                          ) : row.status ? (
                            <span
                              className={cn(
                                'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                                ATTENDANCE_STATUS_META[row.status].bgClass
                              )}
                            >
                              {ATTENDANCE_STATUS_META[row.status].label} (
                              {row.status})
                            </span>
                          ) : (
                            <span className="text-xs italic text-slate-400">
                              Belum Diabsen
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          {canEditSession ? (
                            <input
                              type="text"
                              value={row.notes}
                              onChange={(event) =>
                                updateRowNotes(row.studentId, event.target.value)
                              }
                              placeholder="Catatan opsional..."
                              className="w-full min-w-[160px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
                            />
                          ) : (
                            <span className="text-xs text-slate-600">
                              {row.notes || '—'}
                            </span>
                          )}
                        </td>

                        {isAdmin && sessionInfo ? (
                          <td className="px-4 py-3 text-right">
                            {row.recordId ? (
                              <div className="inline-flex items-center gap-1.5">
                                {sessionInfo.sessionStatus === 'finalized' ? (
                                  <button
                                    type="button"
                                    onClick={() => openCorrectionModal(row)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Koreksi
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteRecordTarget(row);
                                    setDeleteRecordReason('');
                                    setDeleteRecordError(null);
                                  }}
                                  title="Hapus catatan presensi siswa ini"
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Hapus
                                </button>
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Riwayat Audit Log (Admin & Kepala Madrasah) */}
          {auditLogs.length > 0 ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-sky-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  Audit Log Perubahan Sesi Ini
                </h2>
              </div>
              <div className="mt-3 space-y-2">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col justify-between gap-1 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                  >
                    <div>
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono font-bold text-slate-800">
                        {log.action}
                      </span>{' '}
                      <span className="font-semibold text-slate-900">
                        {log.changedByName}
                      </span>
                      {log.studentName ? (
                        <span className="text-slate-600">
                          {' '}
                          — {log.studentName}
                        </span>
                      ) : null}
                      {log.reason ? (
                        <p className="mt-1 text-slate-600">
                          Alasan: <em>{log.reason}</em>
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-slate-500">
                      {formatJakartaDateTime(log.changedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      {/* Konfirmasi Finalisasi */}
      <ConfirmDialog
        open={finalizeConfirmOpen}
        title="Finalisasi Sesi Presensi?"
        description={`Seluruh ${counts.total} siswa aktif pada kelas ini sudah memiliki status (H:${counts.H}, T:${counts.T}, S:${counts.S}, I:${counts.I}, A:${counts.A}). Setelah difinalisasi, presensi akan terkunci dan hanya dapat dikoreksi oleh Administrator dengan alasan audit log.`}
        confirmLabel="Ya, Finalisasi Sekarang"
        loading={busy}
        onConfirm={handleConfirmFinalize}
        onCancel={() => setFinalizeConfirmOpen(false)}
      />

      {/* Modal Pengambilalihan Guru Pengganti */}
      <Modal
        open={substituteModalOpen}
        onClose={() => !busy && setSubstituteModalOpen(false)}
        title="Pengambilalihan Presensi oleh Guru Pengganti"
        subtitle="Tindakan ini akan dicatat permanen pada audit log dan informasi sesi kelas."
        maxWidth="md"
      >
        <form onSubmit={handleSubmitSubstituteTakeover} className="space-y-4">
          {subError ? <Alert variant="error">{subError}</Alert> : null}

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Pilih Kelas yang Diambil Alih
            </label>
            <select
              value={subClassId}
              onChange={(event) => setSubClassId(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
            >
              {allClassesForSubstitute.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.class_name} (Tingkat {cls.grade})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Alasan / Keterangan Pengambilalihan{' '}
              <span className="text-rose-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={subReason}
              onChange={(event) => setSubReason(event.target.value)}
              placeholder="Contoh: Menggantikan Ustadz Ahmad yang sedang izin dinas luar pada jam pertama."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setSubstituteModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {busy ? 'Memproses...' : 'Ambil Alih Sesi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Koreksi Khusus Admin */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => !busy && setCorrectTarget(null)}
        title={`Koreksi Presensi Final: ${correctTarget?.fullName ?? ''}`}
        subtitle="Khusus Administrator. Alasan koreksi wajib diisi dan tersimpan permanen di audit log."
        maxWidth="md"
      >
        <form onSubmit={handleSubmitCorrection} className="space-y-4">
          {correctError ? <Alert variant="error">{correctError}</Alert> : null}

          <Alert variant="warning">
            <div className="flex items-center gap-2 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Status saat ini:{' '}
                <strong>{correctTarget?.status ?? '—'}</strong>
              </span>
            </div>
          </Alert>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Status Baru <span className="text-rose-600">*</span>
            </label>
            <select
              value={correctStatus}
              onChange={(event) =>
                setCorrectStatus(event.target.value as AttendanceStatus)
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
            >
              {STATUS_BUTTONS.map((code) => (
                <option key={code} value={code}>
                  {ATTENDANCE_STATUS_META[code].label} ({code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={correctNotes}
              onChange={(event) => setCorrectNotes(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Alasan Koreksi <span className="text-rose-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={correctReason}
              onChange={(event) => setCorrectReason(event.target.value)}
              placeholder="Contoh: Ralat status Alpa menjadi Sakit berdasarkan surat dokter dari orang tua."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setCorrectTarget(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Hapus Catatan Presensi 1 Siswa (Khusus Admin) */}
      <Modal
        open={Boolean(deleteRecordTarget)}
        onClose={() => !busy && setDeleteRecordTarget(null)}
        title={`Hapus Presensi Siswa: ${deleteRecordTarget?.fullName ?? ''}`}
        subtitle="Catatan presensi siswa ini pada sesi tanggal terpilih akan dihapus sehingga statusnya kembali ke Belum Diabsen. Tercatat di audit log."
        maxWidth="md"
      >
        <form onSubmit={handleSubmitDeleteRecord} className="space-y-4">
          {deleteRecordError ? (
            <Alert variant="error">{deleteRecordError}</Alert>
          ) : null}

          <Alert variant="warning">
            <div className="flex items-center gap-2 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Status saat ini:{' '}
                <strong>{deleteRecordTarget?.status ?? '—'}</strong> • Tanggal{' '}
                <strong>{selectedDate}</strong>
              </span>
            </div>
          </Alert>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Alasan Penghapusan <span className="text-rose-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={deleteRecordReason}
              onChange={(event) => setDeleteRecordReason(event.target.value)}
              placeholder="Contoh: Salah pindai QR / salah pilih siswa saat presensi."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteRecordTarget(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {busy ? 'Menghapus...' : 'Ya, Hapus Catatan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Hapus Seluruh Sesi Hari Ini (Khusus Admin) */}
      <Modal
        open={deleteSessionOpen}
        onClose={() => !busy && setDeleteSessionOpen(false)}
        title={`Hapus Sesi Presensi Kelas ${activeClass?.class_name ?? ''}`}
        subtitle={`Tanggal ${selectedDate}. Seluruh catatan siswa pada sesi ini akan ikut dihapus agar tanggal ini kembali bersih.`}
        maxWidth="md"
      >
        <form onSubmit={handleSubmitDeleteTodaySession} className="space-y-4">
          {deleteSessionError ? (
            <Alert variant="error">{deleteSessionError}</Alert>
          ) : null}

          <Alert variant="warning">
            <div className="flex items-center gap-2 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Tindakan ini menghapus sesi{' '}
                <strong>
                  {sessionInfo?.sessionStatus === 'finalized' ? 'Final' : 'Draft'}
                </strong>{' '}
                beserta semua catatan presensinya pada tanggal tersebut.
              </span>
            </div>
          </Alert>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Alasan Penghapusan Sesi <span className="text-rose-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={deleteSessionReason}
              onChange={(event) => setDeleteSessionReason(event.target.value)}
              placeholder="Contoh: Guru salah input pada hari libur sekolah / salah memilih tanggal."
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteSessionOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {busy ? 'Menghapus...' : 'Ya, Hapus Sesi Ini'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

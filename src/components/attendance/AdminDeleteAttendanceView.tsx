'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  deleteAttendanceScopeAction,
  deleteSubjectAttendanceScopeAction,
  previewDeleteAttendanceScopeAction,
  previewDeleteSubjectAttendanceScopeAction,
} from '@/app/(protected)/absensi/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  INDONESIAN_MONTHS,
  getMonthDateRange,
  getSemesterDateRange,
} from '@/lib/reports/attendance-aggregation';
import { cn } from '@/lib/utils/cn';

export interface DeleteClassOption {
  id: string;
  class_name: string;
  grade: number;
}

export interface DeleteStudentOption {
  id: string;
  nis: string;
  full_name: string;
  class_id: string;
  class_name: string;
}

export interface DeleteAcademicYearOption {
  id: string;
  year_name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

interface AdminDeleteAttendanceViewProps {
  todayIso: string;
  classes: DeleteClassOption[];
  students: DeleteStudentOption[];
  academicYears: DeleteAcademicYearOption[];
}

type PeriodMode = 'daily' | 'monthly' | 'semester' | 'custom';
type TargetMode = 'class' | 'student';
type SourceMode = 'subject' | 'legacy';

export function AdminDeleteAttendanceView({
  todayIso,
  classes,
  students,
  academicYears,
}: AdminDeleteAttendanceViewProps) {
  const router = useRouter();

  const defaultYear = Number.parseInt(todayIso.slice(0, 4), 10) || 2026;
  const defaultMonth = Number.parseInt(todayIso.slice(5, 7), 10) || 1;
  const activeAy =
    academicYears.find((y) => y.is_active) ?? academicYears[0] ?? null;

  const [sourceMode, setSourceMode] = useState<SourceMode>('subject');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('daily');
  const [targetMode, setTargetMode] = useState<TargetMode>('class');

  // Pilihan Periode
  const [dailyDate, setDailyDate] = useState(todayIso);
  const [month, setMonth] = useState(defaultMonth);
  const [calYear, setCalYear] = useState(defaultYear);
  const [yearId, setYearId] = useState(activeAy?.id ?? '');
  const [semester, setSemester] = useState<'ganjil' | 'genap'>(
    defaultMonth >= 7 ? 'ganjil' : 'genap'
  );
  const [customStart, setCustomStart] = useState(todayIso);
  const [customEnd, setCustomEnd] = useState(todayIso);

  // Pilihan Target (Kelas / Siswa)
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    students[0]?.id ?? ''
  );
  const [studentSearch, setStudentSearch] = useState('');
  const [reason, setReason] = useState('');

  // Pratinjau & Status
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    startDate: string;
    endDate: string;
    recordCount: number;
    sessionCount: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const computedRange = useMemo(() => {
    if (periodMode === 'daily') {
      return { startDate: dailyDate, endDate: dailyDate };
    }
    if (periodMode === 'monthly') {
      return getMonthDateRange(calYear, month);
    }
    if (periodMode === 'semester') {
      const ay =
        academicYears.find((y) => y.id === yearId) ??
        activeAy ?? {
          start_date: `${defaultYear}-07-01`,
          end_date: `${defaultYear + 1}-06-30`,
        };
      const sem = getSemesterDateRange(ay, semester);
      return { startDate: sem.startDate, endDate: sem.endDate };
    }
    return { startDate: customStart, endDate: customEnd };
  }, [
    periodMode,
    dailyDate,
    calYear,
    month,
    academicYears,
    yearId,
    activeAy,
    defaultYear,
    semester,
    customStart,
    customEnd,
  ]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (selectedClassId !== 'ALL' && s.class_id !== selectedClassId) {
        return false;
      }
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q)
      );
    });
  }, [students, selectedClassId, studentSearch]);

  const effectiveStudentId = useMemo(() => {
    if (targetMode !== 'student') return null;
    if (filteredStudents.some((s) => s.id === selectedStudentId)) {
      return selectedStudentId;
    }
    return filteredStudents[0]?.id ?? '';
  }, [targetMode, filteredStudents, selectedStudentId]);

  const selectedStudentObj = students.find((s) => s.id === effectiveStudentId);
  const selectedClassObj = classes.find((c) => c.id === selectedClassId);

  const yearChoices = Array.from(
    new Set([defaultYear - 1, defaultYear, defaultYear + 1])
  );

  function resetPreview() {
    setPreviewResult(null);
  }

  async function handlePreview() {
    setFeedback(null);
    setPreviewResult(null);

    if (targetMode === 'student' && !effectiveStudentId) {
      setFeedback({
        variant: 'error',
        message: 'Pilih siswa terlebih dahulu pada daftar siswa.',
      });
      return;
    }

    setLoadingPreview(true);
    try {
      const payload = {
        startDate: computedRange.startDate,
        endDate: computedRange.endDate,
        classId: selectedClassId === 'ALL' ? null : selectedClassId,
        studentId: targetMode === 'student' ? effectiveStudentId : null,
      };
      const res =
        sourceMode === 'subject'
          ? await previewDeleteSubjectAttendanceScopeAction(payload)
          : await previewDeleteAttendanceScopeAction(payload);

      if (!res.ok) {
        setFeedback({
          variant: 'error',
          message: res.message ?? 'Gagal memuat pratinjau.',
        });
        return;
      }

      setPreviewResult({
        startDate: computedRange.startDate,
        endDate: computedRange.endDate,
        recordCount: res.recordCount,
        sessionCount: res.sessionCount,
      });
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirmDelete() {
    if (!previewResult) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const payload = {
        startDate: previewResult.startDate,
        endDate: previewResult.endDate,
        classId: selectedClassId === 'ALL' ? null : selectedClassId,
        studentId: targetMode === 'student' ? effectiveStudentId : null,
        reason,
      };
      const res =
        sourceMode === 'subject'
          ? await deleteSubjectAttendanceScopeAction(payload)
          : await deleteAttendanceScopeAction(payload);

      setConfirmOpen(false);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        setPreviewResult(null);
        setReason('');
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  const targetSummaryText =
    targetMode === 'student'
      ? `Siswa ${selectedStudentObj?.full_name ?? ''} (NIS ${selectedStudentObj?.nis ?? ''})`
      : selectedClassId === 'ALL'
        ? 'Seluruh Kelas'
        : `Kelas ${selectedClassObj?.class_name ?? ''}`;

  const canOpenConfirm =
    Boolean(previewResult) &&
    (previewResult!.recordCount > 0 || previewResult!.sessionCount > 0) &&
    reason.trim().length >= 3;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/absensi"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:text-sky-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Presensi Hari Ini
          </Link>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Hapus Data Presensi (Khusus Admin)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Bersihkan catatan atau sesi presensi yang keliru dicatat guru
            berdasarkan periode harian, bulanan, maupun semester.
          </p>
        </div>
      </div>

      <Alert variant="warning" title="Perhatian & Audit Log">
        <p className="text-xs">
          Penghapusan data presensi bersifat permanen agar tidak terhitung lagi
          pada dashboard dan laporan Excel/PDF. Setiap penghapusan{' '}
          <strong>wajib menyertakan alasan</strong> dan otomatis dicatat pada
          tabel audit log sistem.
        </p>
      </Alert>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={
            feedback.variant === 'success'
              ? 'Berhasil Dihapus'
              : feedback.variant === 'error'
                ? 'Gagal'
                : 'Informasi'
          }
        >
          {feedback.message}
        </Alert>
      ) : null}

      {/* Form Filter Periode & Target */}
      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {/* 0. Sumber Data Presensi */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            0. Sumber Data Presensi
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSourceMode('subject');
                resetPreview();
              }}
              className={cn(
                'rounded-xl px-3.5 py-2 text-xs font-semibold transition',
                sourceMode === 'subject'
                  ? 'bg-[#0f294a] text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              )}
            >
              Presensi Per Mata Pelajaran (Aktif)
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('legacy');
                resetPreview();
              }}
              className={cn(
                'rounded-xl px-3.5 py-2 text-xs font-semibold transition',
                sourceMode === 'legacy'
                  ? 'bg-[#0f294a] text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              )}
            >
              Presensi Jam Pertama (Arsip Lama)
            </button>
          </div>
        </div>

        {/* 1. Pilih Jenis Periode */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            1. Pilih Periode Presensi yang Akan Dihapus
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(
              [
                { key: 'daily', label: 'Harian (1 Tanggal)' },
                { key: 'monthly', label: 'Bulanan' },
                { key: 'semester', label: 'Per Semester' },
                { key: 'custom', label: 'Rentang Tanggal Kustom' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setPeriodMode(tab.key);
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition',
                  periodMode === tab.key
                    ? 'bg-[#0f294a] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                )}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {periodMode === 'daily' ? (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Tanggal Presensi
                </label>
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(event) => {
                    setDailyDate(event.target.value);
                    resetPreview();
                  }}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
            ) : null}

            {periodMode === 'monthly' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Bulan
                  </label>
                  <select
                    value={month}
                    onChange={(event) => {
                      setMonth(Number(event.target.value));
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {INDONESIAN_MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Tahun
                  </label>
                  <select
                    value={calYear}
                    onChange={(event) => {
                      setCalYear(Number(event.target.value));
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {yearChoices.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : null}

            {periodMode === 'semester' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Tahun Pelajaran
                  </label>
                  <select
                    value={yearId}
                    onChange={(event) => {
                      setYearId(event.target.value);
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        {ay.year_name}
                        {ay.is_active ? ' (Aktif)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Semester
                  </label>
                  <select
                    value={semester}
                    onChange={(event) => {
                      setSemester(event.target.value as 'ganjil' | 'genap');
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="ganjil">Semester Ganjil (Jul–Des)</option>
                    <option value="genap">Semester Genap (Jan–Jun)</option>
                  </select>
                </div>
              </>
            ) : null}

            {periodMode === 'custom' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Dari Tanggal
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(event) => {
                      setCustomStart(event.target.value);
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Sampai Tanggal
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(event) => {
                      setCustomEnd(event.target.value);
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </>
            ) : null}

            <div className="flex items-end">
              <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                Rentang aktif:{' '}
                <strong className="font-mono text-slate-900">
                  {computedRange.startDate} s.d. {computedRange.endDate}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Pilih Sasaran (Kelas atau Siswa Tertentu) */}
        <div className="border-t border-slate-100 pt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            2. Pilih Sasaran Data yang Akan Dihapus
          </p>
          <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium text-slate-700">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="targetMode"
                checked={targetMode === 'class'}
                onChange={() => {
                  setTargetMode('class');
                  resetPreview();
                }}
              />
              Seluruh Siswa &amp; Sesi pada Kelas Terpilih
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="targetMode"
                checked={targetMode === 'student'}
                onChange={() => {
                  setTargetMode('student');
                  resetPreview();
                }}
              />
              Hanya 1 Siswa Tertentu (Catatan siswa lain tidak terganggu)
            </label>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Filter Kelas
              </label>
              <select
                value={selectedClassId}
                onChange={(event) => {
                  setSelectedClassId(event.target.value);
                  resetPreview();
                }}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="ALL">Semua Kelas</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    Kelas {cls.class_name} (Tingkat {cls.grade})
                  </option>
                ))}
              </select>
            </div>

            {targetMode === 'student' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Cari Siswa (NIS / Nama)
                  </label>
                  <div className="relative mt-1.5">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(event) => {
                        setStudentSearch(event.target.value);
                        resetPreview();
                      }}
                      placeholder="Ketik nama atau NIS..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Pilih Siswa
                  </label>
                  <select
                    value={effectiveStudentId ?? ''}
                    onChange={(event) => {
                      setSelectedStudentId(event.target.value);
                      resetPreview();
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {filteredStudents.length === 0 ? (
                      <option value="">Tidak ada siswa sesuai filter</option>
                    ) : (
                      filteredStudents.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.nis} — {st.full_name} ({st.class_name})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* 3. Tombol Pratinjau */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-600">
            Sasaran saat ini: <strong>{targetSummaryText}</strong> (
            {computedRange.startDate} s.d. {computedRange.endDate})
          </p>
          <button
            type="button"
            disabled={loadingPreview || deleting}
            onClick={() => void handlePreview()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a8a] disabled:opacity-50"
          >
            {loadingPreview ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Memeriksa Data...
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                Cek Jumlah Data yang Akan Dihapus
              </>
            )}
          </button>
        </div>
      </section>

      {/* Hasil Pratinjau + Alasan & Eksekusi */}
      {previewResult ? (
        <section className="space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                3. Hasil Pratinjau Penghapusan
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                Ditemukan{' '}
                <strong className="text-rose-700">
                  {previewResult.recordCount} catatan presensi siswa
                </strong>
                {targetMode === 'class' ? (
                  <>
                    {' '}
                    dan{' '}
                    <strong className="text-rose-700">
                      {previewResult.sessionCount} sesi presensi
                    </strong>
                  </>
                ) : null}{' '}
                untuk <strong>{targetSummaryText}</strong> pada periode{' '}
                <strong className="font-mono">
                  {previewResult.startDate} s.d. {previewResult.endDate}
                </strong>
                .
              </p>
            </div>
          </div>

          {previewResult.recordCount === 0 && previewResult.sessionCount === 0 ? (
            <Alert variant="info">
              Tidak ada data presensi pada rentang tanggal dan sasaran ini.
            </Alert>
          ) : (
            <div className="space-y-4 border-t border-slate-100 pt-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Alasan Penghapusan (Wajib untuk Audit Log){' '}
                  <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Contoh: Guru salah mengabsen siswa kelas 7A pada bulan uji coba sebelum sekolah efektif."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!canOpenConfirm || deleting}
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Hapus Permanen Data Terpilih
                </button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Konfirmasi Hapus Permanen Data Presensi?"
        description={`Anda akan menghapus permanen ${previewResult?.recordCount ?? 0} catatan presensi${targetMode === 'class' ? ` dan ${previewResult?.sessionCount ?? 0} sesi presensi` : ''} untuk ${targetSummaryText} (${previewResult?.startDate ?? ''} s.d. ${previewResult?.endDate ?? ''}). Tindakan ini tercatat di audit log dan tidak bisa dibatalkan.`}
        confirmLabel="Ya, Hapus Permanen"
        variant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => !deleting && setConfirmOpen(false)}
      />
    </div>
  );
}

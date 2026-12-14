'use client';

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckSquare,
  GraduationCap,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  deleteClassWithDataAction,
  promoteStudentsAction,
  purgeGraduatedStudentsAction,
} from '@/app/(protected)/kelas/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/utils/cn';

export interface PromotionClassOption {
  id: string;
  class_name: string;
  grade: 7 | 8 | 9;
}

export interface PromotionStudentItem {
  id: string;
  nis: string;
  full_name: string;
  class_id: string;
  is_active: boolean;
  has_account: boolean;
}

interface ClassPromotionManagerProps {
  classes: PromotionClassOption[];
  students: PromotionStudentItem[];
}

function suggestTargetClassId(
  sourceClass: PromotionClassOption | undefined,
  classes: PromotionClassOption[]
): string {
  if (!sourceClass) return '';
  const targetGrade = sourceClass.grade === 7 ? 8 : sourceClass.grade === 8 ? 9 : null;
  if (!targetGrade) {
    return classes.find((c) => c.id !== sourceClass.id)?.id ?? '';
  }
  const suffix = sourceClass.class_name.slice(1);
  const matchingSuffix = classes.find(
    (c) => c.grade === targetGrade && c.class_name.slice(1) === suffix
  );
  if (matchingSuffix) return matchingSuffix.id;
  return (
    classes.find((c) => c.grade === targetGrade)?.id ??
    classes.find((c) => c.id !== sourceClass.id)?.id ??
    ''
  );
}

export function ClassPromotionManager({
  classes,
  students,
}: ClassPromotionManagerProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'promote' | 'graduate'>('promote');
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // State Tab Naik Kelas
  const initialSource = classes.find((c) => c.grade === 8) ?? classes[0];
  const [sourceClassId, setSourceClassId] = useState(initialSource?.id ?? '');
  const [targetClassId, setTargetClassId] = useState(() =>
    suggestTargetClassId(initialSource, classes)
  );
  const [promoteSearch, setPromoteSearch] = useState('');
  const [selectedPromoteIds, setSelectedPromoteIds] = useState<string[]>(() =>
    students.filter((s) => s.class_id === (initialSource?.id ?? '')).map((s) => s.id)
  );
  const [confirmPromoteOpen, setConfirmPromoteOpen] = useState(false);

  // State Tab Kelulusan & Hapus Kelas
  const initialGradClass =
    classes.find((c) => c.grade === 9) ?? classes[classes.length - 1];
  const [gradClassId, setGradClassId] = useState(initialGradClass?.id ?? '');
  const [gradSearch, setGradSearch] = useState('');
  const [selectedGradStudentIds, setSelectedGradStudentIds] = useState<string[]>(
    () =>
      students
        .filter((s) => s.class_id === (initialGradClass?.id ?? ''))
        .map((s) => s.id)
  );
  const [confirmPurgeStudentsOpen, setConfirmPurgeStudentsOpen] =
    useState(false);

  const [deleteClassId, setDeleteClassId] = useState(
    initialGradClass?.id ?? ''
  );
  const [confirmDeleteClassOpen, setConfirmDeleteClassOpen] = useState(false);

  const sourceStudents = useMemo(
    () => students.filter((s) => s.class_id === sourceClassId),
    [students, sourceClassId]
  );

  const filteredSourceStudents = useMemo(() => {
    const q = promoteSearch.trim().toLowerCase();
    if (!q) return sourceStudents;
    return sourceStudents.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q)
    );
  }, [sourceStudents, promoteSearch]);

  const gradStudents = useMemo(
    () => students.filter((s) => s.class_id === gradClassId),
    [students, gradClassId]
  );

  const filteredGradStudents = useMemo(() => {
    const q = gradSearch.trim().toLowerCase();
    if (!q) return gradStudents;
    return gradStudents.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q)
    );
  }, [gradStudents, gradSearch]);

  const sourceClassObj = classes.find((c) => c.id === sourceClassId);
  const targetClassObj = classes.find((c) => c.id === targetClassId);
  const gradClassObj = classes.find((c) => c.id === gradClassId);
  const deleteClassObj = classes.find((c) => c.id === deleteClassId);
  const deleteClassStudentCount = useMemo(
    () => students.filter((s) => s.class_id === deleteClassId).length,
    [students, deleteClassId]
  );

  function handleChangeSourceClass(nextId: string) {
    setSourceClassId(nextId);
    setPromoteSearch('');
    const nextClass = classes.find((c) => c.id === nextId);
    const suggested = suggestTargetClassId(nextClass, classes);
    setTargetClassId(suggested);
    setSelectedPromoteIds(
      students.filter((s) => s.class_id === nextId).map((s) => s.id)
    );
  }

  function handleChangeGradClass(nextId: string) {
    setGradClassId(nextId);
    setGradSearch('');
    setSelectedGradStudentIds(
      students.filter((s) => s.class_id === nextId).map((s) => s.id)
    );
  }

  function toggleId(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  async function handleConfirmPromote() {
    if (!targetClassId || selectedPromoteIds.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await promoteStudentsAction({
        studentIds: selectedPromoteIds,
        targetClassId,
      });
      setConfirmPromoteOpen(false);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        setSelectedPromoteIds([]);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPurgeStudents() {
    if (selectedGradStudentIds.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await purgeGraduatedStudentsAction({
        studentIds: selectedGradStudentIds,
      });
      setConfirmPurgeStudentsOpen(false);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        setSelectedGradStudentIds([]);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteClass() {
    if (!deleteClassId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await deleteClassWithDataAction({ classId: deleteClassId });
      setConfirmDeleteClassOpen(false);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        const remaining = classes.filter((c) => c.id !== deleteClassId);
        const nextFallback = remaining[remaining.length - 1]?.id ?? '';
        setDeleteClassId(nextFallback);
        if (gradClassId === deleteClassId) {
          handleChangeGradClass(nextFallback);
        }
        if (sourceClassId === deleteClassId) {
          handleChangeSourceClass(remaining[0]?.id ?? '');
        }
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/kelas"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:text-sky-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Data Kelas
          </Link>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Kenaikan Kelas &amp; Hapus Data Lulus
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Naikkan siswa ke tingkat berikutnya secara massal atau hapus data
            siswa dan kelas yang telah lulus.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('promote')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition',
              activeTab === 'promote'
                ? 'bg-[#0f294a] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Naik Kelas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('graduate')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition',
              activeTab === 'graduate'
                ? 'bg-rose-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            )}
          >
            <GraduationCap className="h-3.5 w-3.5" />
            Lulus &amp; Hapus Data
          </button>
        </div>
      </div>

      {/* Panduan Urutan Tahunan */}
      <Alert variant="info" title="Urutan Aman Saat Pergantian Tahun Ajaran">
        <ol className="list-decimal space-y-1 pl-4 text-xs">
          <li>
            <strong>Luluskan &amp; hapus</strong> siswa kelas 9 (atau hapus
            kelasnya) terlebih dahulu di tab <strong>Lulus &amp; Hapus Data</strong>.
          </li>
          <li>
            Naikkan siswa <strong>Kelas 8 → Kelas 9</strong>, lalu{' '}
            <strong>Kelas 7 → Kelas 8</strong> (lepaskan centang jika ada siswa
            yang tinggal kelas). QR Code dan akun login siswa/orang tua tetap
            terjaga otomatis.
          </li>
          <li>
            Tambahkan Tahun Pelajaran baru di menu{' '}
            <strong>Tahun Pelajaran</strong> dan impor siswa baru Kelas 7 di
            menu <strong>Data Siswa</strong>.
          </li>
        </ol>
      </Alert>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={feedback.variant === 'success' ? 'Berhasil' : 'Gagal'}
        >
          {feedback.message}
        </Alert>
      ) : null}

      {classes.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="Belum ada data kelas"
          description="Tambahkan kelas terlebih dahulu di menu Data Kelas."
        />
      ) : activeTab === 'promote' ? (
        /* TAB 1: NAIK KELAS */
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Dari Kelas Asal
              </label>
              <select
                value={sourceClassId}
                disabled={busy}
                onChange={(event) => handleChangeSourceClass(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
              >
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    Kelas {cls.class_name} (Tingkat {cls.grade})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Naik / Pindah ke Kelas Tujuan
              </label>
              <select
                value={targetClassId}
                disabled={busy}
                onChange={(event) => setTargetClassId(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
              >
                <option value="">— Pilih kelas tujuan —</option>
                {classes
                  .filter((c) => c.id !== sourceClassId)
                  .map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Kelas {cls.class_name} (Tingkat {cls.grade})
                    </option>
                  ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <button
                type="button"
                disabled={
                  busy ||
                  !targetClassId ||
                  targetClassId === sourceClassId ||
                  selectedPromoteIds.length === 0
                }
                onClick={() => setConfirmPromoteOpen(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowRightLeft className="h-4 w-4" />
                Naikkan {selectedPromoteIds.length} Siswa Terpilih
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={promoteSearch}
                onChange={(event) => setPromoteSearch(event.target.value)}
                placeholder="Cari siswa di kelas asal..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm text-slate-900"
              />
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setSelectedPromoteIds(sourceStudents.map((s) => s.id))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Pilih Semua ({sourceStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedPromoteIds([])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
              >
                <Square className="h-3.5 w-3.5" />
                Batal Semua
              </button>
            </div>
          </div>

          {filteredSourceStudents.length === 0 ? (
            <EmptyState
              icon={ArrowRightLeft}
              title={`Tidak ada siswa di Kelas ${sourceClassObj?.class_name ?? ''}`}
              description="Pilih kelas asal lain yang masih memiliki siswa terdaftar."
            />
          ) : (
            <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="w-12 px-3 py-2.5 text-center">Pilih</th>
                    <th className="px-3 py-2.5">NIS</th>
                    <th className="px-3 py-2.5">Nama Siswa</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredSourceStudents.map((st) => {
                    const checked = selectedPromoteIds.includes(st.id);
                    return (
                      <tr
                        key={st.id}
                        onClick={() =>
                          setSelectedPromoteIds((prev) => toggleId(prev, st.id))
                        }
                        className={cn(
                          'cursor-pointer transition',
                          checked ? 'bg-sky-50/50' : 'hover:bg-slate-50'
                        )}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => undefined}
                            className="h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-900">
                          {st.nis}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">
                          {st.full_name}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {st.is_active ? 'Aktif' : 'Nonaktif'}
                          {st.has_account ? ' • Akun Ortu Aktif' : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* TAB 2: KELULUSAN & HAPUS DATA */
        <div className="space-y-6">
          {/* Bagian A: Hapus Siswa Lulus (Kelas Dipertahankan) */}
          <section className="space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  A. Hapus Siswa yang Telah Lulus (Kelas Tetap Dipertahankan)
                </h2>
                <p className="text-xs text-slate-600">
                  Cocok jika kelas (mis. 9A / 9B) tetap dipakai untuk angkatan
                  berikutnya, namun data siswa yang lulus langsung dihapus.
                </p>
              </div>
              <button
                type="button"
                disabled={busy || selectedGradStudentIds.length === 0}
                onClick={() => setConfirmPurgeStudentsOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Hapus {selectedGradStudentIds.length} Siswa Lulus
              </button>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={gradClassId}
                  disabled={busy}
                  onChange={(event) => handleChangeGradClass(event.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      Kelas {cls.class_name} (Tingkat {cls.grade})
                    </option>
                  ))}
                </select>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={gradSearch}
                    onChange={(event) => setGradSearch(event.target.value)}
                    placeholder="Cari siswa..."
                    className="rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedGradStudentIds(gradStudents.map((s) => s.id))
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Pilih Semua ({gradStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedGradStudentIds([])}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal Semua
                </button>
              </div>
            </div>

            {filteredGradStudents.length === 0 ? (
              <EmptyState
                icon={GraduationCap}
                title={`Kelas ${gradClassObj?.class_name ?? ''} sudah kosong`}
                description="Belum atau tidak ada lagi siswa di kelas ini."
              />
            ) : (
              <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="w-12 px-3 py-2.5 text-center">Pilih</th>
                      <th className="px-3 py-2.5">NIS</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      <th className="px-3 py-2.5">Akun Login</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredGradStudents.map((st) => {
                      const checked = selectedGradStudentIds.includes(st.id);
                      return (
                        <tr
                          key={st.id}
                          onClick={() =>
                            setSelectedGradStudentIds((prev) =>
                              toggleId(prev, st.id)
                            )
                          }
                          className={cn(
                            'cursor-pointer transition',
                            checked ? 'bg-rose-50/50' : 'hover:bg-slate-50'
                          )}
                        >
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => undefined}
                              className="h-4 w-4 rounded border-slate-300 text-rose-600"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-900">
                            {st.nis}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {st.full_name}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-600">
                            {st.has_account
                              ? 'Ada (ikut dihapus jika tidak tertaut ke adik)'
                              : 'Tidak ada'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Bagian B: Hapus Kelas Lulus Sekaligus */}
          <section className="rounded-2xl border border-rose-300 bg-rose-50/40 p-5 shadow-xs sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h2 className="text-base font-bold text-rose-950">
                  B. Hapus Kelas Lulus Beserta Seluruh Datanya
                </h2>
                <p className="mt-0.5 text-xs text-rose-800">
                  Menghapus kelas terpilih sekaligus seluruh siswa di dalamnya,
                  sesi &amp; catatan presensi kelas tersebut, QR Code, serta akun
                  login orang tua/siswa yang hanya tertaut ke kelas ini.
                </p>

                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <select
                    value={deleteClassId}
                    disabled={busy}
                    onChange={(event) => setDeleteClassId(event.target.value)}
                    className="rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900"
                  >
                    {classes.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        Kelas {cls.class_name} (Tingkat {cls.grade})
                      </option>
                    ))}
                  </select>

                  <span className="text-xs font-semibold text-rose-900">
                    Saat ini berisi {deleteClassStudentCount} siswa
                  </span>

                  <button
                    type="button"
                    disabled={busy || !deleteClassId}
                    onClick={() => setConfirmDeleteClassOpen(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Hapus Kelas {deleteClassObj?.class_name ?? ''} Permanen
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Dialog Konfirmasi Naik Kelas */}
      <ConfirmDialog
        open={confirmPromoteOpen}
        title={`Naikkan ${selectedPromoteIds.length} Siswa ke Kelas ${targetClassObj?.class_name ?? ''}?`}
        description={`Siswa terpilih dari Kelas ${sourceClassObj?.class_name ?? ''} akan dipindahkan ke Kelas ${targetClassObj?.class_name ?? ''}. Kartu QR Code, akun login orang tua, dan riwayat presensi lama tetap terjaga.`}
        confirmLabel="Ya, Naikkan Kelas"
        loading={busy}
        onConfirm={() => void handleConfirmPromote()}
        onCancel={() => setConfirmPromoteOpen(false)}
      />

      {/* Dialog Konfirmasi Hapus Siswa Lulus */}
      <ConfirmDialog
        open={confirmPurgeStudentsOpen}
        title={`Hapus Permanen ${selectedGradStudentIds.length} Siswa Lulus?`}
        description="Data siswa terpilih, riwayat presensi mereka, QR Code, dan akun login orang tua/siswa yang hanya tertaut ke siswa ini akan dihapus permanen dan tidak dapat dikembalikan."
        confirmLabel="Ya, Hapus Permanen"
        variant="danger"
        loading={busy}
        onConfirm={() => void handleConfirmPurgeStudents()}
        onCancel={() => setConfirmPurgeStudentsOpen(false)}
      />

      {/* Dialog Konfirmasi Hapus Kelas Lulus */}
      <ConfirmDialog
        open={confirmDeleteClassOpen}
        title={`Hapus Permanen Kelas ${deleteClassObj?.class_name ?? ''}?`}
        description={`Tindakan ini akan menghapus Kelas ${deleteClassObj?.class_name ?? ''} beserta ${deleteClassStudentCount} siswa di dalamnya, seluruh riwayat presensi kelas ini, QR Code, dan akun login siswa terkait. Pastikan siswa aktif sudah dipindahkan terlebih dahulu jika masih bersekolah.`}
        confirmLabel="Ya, Hapus Kelas & Data"
        variant="danger"
        loading={busy}
        onConfirm={() => void handleConfirmDeleteClass()}
        onCancel={() => setConfirmDeleteClassOpen(false)}
      />
    </div>
  );
}

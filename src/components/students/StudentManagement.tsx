'use client';

import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import {
  createStudentAction,
  setStudentActiveStatusAction,
  updateStudentAction,
} from '@/app/(protected)/siswa/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { downloadStudentImportTemplate } from '@/lib/reports/student-template';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime } from '@/lib/utils/date';
import type { StudentGender, UserRole } from '@/types/database';

export interface StudentRowItem {
  id: string;
  nis: string;
  nisnDisplay: string;
  nisnRaw: string | null;
  full_name: string;
  gender: StudentGender | null;
  class_id: string;
  class_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClassOption {
  id: string;
  class_name: string;
  grade: number;
}

interface StudentManagementProps {
  role: UserRole;
  students: StudentRowItem[];
  classes: ClassOption[];
  totalCount: number;
  page: number;
  pageSize: number;
  initialQuery: string;
  initialClassId: string;
  initialStatus: string;
}

interface StudentFormState {
  nis: string;
  nisn: string;
  full_name: string;
  gender: '' | 'L' | 'P';
  class_id: string;
  is_active: boolean;
}

export function StudentManagement({
  role,
  students,
  classes,
  totalCount,
  page,
  pageSize,
  initialQuery,
  initialClassId,
  initialStatus,
}: StudentManagementProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isAdmin = role === 'admin';

  const [isPending, startTransition] = useTransition();
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Modal Form (Tambah / Edit)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRowItem | null>(
    null
  );
  const [formState, setFormState] = useState<StudentFormState>({
    nis: '',
    nisn: '',
    full_name: '',
    gender: '',
    class_id: classes[0]?.id ?? '',
    is_active: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Detail Modal
  const [detailStudent, setDetailStudent] = useState<StudentRowItem | null>(
    null
  );

  // Confirm Nonaktifkan / Aktifkan
  const [toggleTarget, setToggleTarget] = useState<StudentRowItem | null>(null);
  const [toggling, setToggling] = useState(false);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  function navigateWithParams(updates: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(updates).forEach(([key, value]) => {
      if (!value) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    });
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    navigateWithParams({
      q: searchInput.trim() || null,
      page: '1',
    });
  }

  function openCreateModal() {
    setEditingStudent(null);
    setFormState({
      nis: '',
      nisn: '',
      full_name: '',
      gender: '',
      class_id: initialClassId || classes[0]?.id || '',
      is_active: true,
    });
    setFormError(null);
    setFormModalOpen(true);
  }

  function openEditModal(student: StudentRowItem) {
    setEditingStudent(student);
    setFormState({
      nis: student.nis,
      nisn: student.nisnRaw ?? '',
      full_name: student.full_name,
      gender: student.gender ?? '',
      class_id: student.class_id,
      is_active: student.is_active,
    });
    setFormError(null);
    setFormModalOpen(true);
  }

  async function handleSaveStudent(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      const payload = {
        nis: formState.nis,
        nisn: formState.nisn || null,
        full_name: formState.full_name,
        gender: formState.gender || null,
        class_id: formState.class_id,
        is_active: formState.is_active,
      };

      const res = editingStudent
        ? await updateStudentAction(editingStudent.id, payload)
        : await createStudentAction(payload);

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setFormModalOpen(false);
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmToggleStatus() {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextActive = !toggleTarget.is_active;
      const res = await setStudentActiveStatusAction(toggleTarget.id, nextActive);
      setToggleTarget(null);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Manajemen Data Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Total data sesuai filter:{' '}
            <span className="font-semibold text-slate-900">{totalCount}</span>{' '}
            siswa. NIS dan NISN disimpan sebagai teks agar nol di depan terjaga.
          </p>
        </div>

        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/siswa/qr"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900 transition hover:bg-sky-100"
            >
              <QrCode className="h-4 w-4" />
              QR Code & Kartu
            </Link>
            <Link
              href="/kelas/kenaikan"
              className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              <Users className="h-4 w-4" />
              Naik Kelas &amp; Lulus
            </Link>
            <Link
              href="/pengguna/import-siswa"
              className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm font-semibold text-teal-900 transition hover:bg-teal-100"
            >
              <UserCheck className="h-4 w-4" />
              Akun Orang Tua / Siswa
            </Link>
            <button
              type="button"
              onClick={() => downloadStudentImportTemplate(classes)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-sky-700" />
              Unduh Template Excel
            </button>
            <Link
              href="/siswa/import"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Impor Excel
            </Link>
            <button
              type="button"
              onClick={openCreateModal}
              disabled={classes.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Tambah Siswa
            </button>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={feedback.variant === 'success' ? 'Berhasil' : 'Gagal'}
        >
          {feedback.message}
        </Alert>
      ) : null}

      {/* Filter & Search Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-3 md:grid-cols-12"
        >
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Cari NIS, NISN, atau nama siswa..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter berdasarkan kelas"
              value={initialClassId}
              onChange={(event) =>
                navigateWithParams({
                  kelas: event.target.value || null,
                  page: '1',
                })
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            >
              <option value="">Semua Kelas</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.class_name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter berdasarkan status"
              value={initialStatus}
              onChange={(event) =>
                navigateWithParams({
                  status: event.target.value === 'all' ? null : event.target.value,
                  page: '1',
                })
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </div>

          <div className="flex gap-2 md:col-span-2">
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 rounded-xl bg-sky-600 px-3.5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              Cari
            </button>
            {initialQuery || initialClassId || initialStatus !== 'all' ? (
              <button
                type="button"
                title="Reset filter"
                onClick={() => {
                  setSearchInput('');
                  navigateWithParams({
                    q: null,
                    kelas: null,
                    status: null,
                    page: null,
                  });
                }}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-slate-600 transition hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </form>
      </section>

      {/* Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {students.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title="Belum ada data siswa"
              description={
                initialQuery || initialClassId || initialStatus !== 'all'
                  ? 'Tidak ditemukan siswa yang sesuai dengan kata kunci atau filter yang dipilih.'
                  : 'Tambahkan data siswa satu per satu atau gunakan fitur Impor Excel untuk memasukkan data sekitar 300 siswa sekaligus.'
              }
              action={
                isAdmin && !initialQuery && !initialClassId ? (
                  <div className="flex flex-wrap justify-center gap-2.5">
                    <Link
                      href="/siswa/import"
                      className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      Impor Excel
                    </Link>
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1e3a8a]"
                    >
                      <Plus className="h-4 w-4" />
                      Tambah Siswa
                    </button>
                  </div>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3.5">NIS</th>
                    <th className="px-4 py-3.5">NISN</th>
                    <th className="px-4 py-3.5">Nama Siswa</th>
                    <th className="px-4 py-3.5 text-center">JK</th>
                    <th className="px-4 py-3.5">Kelas</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody
                  className={cn(
                    'divide-y divide-slate-100 bg-white',
                    isPending && 'opacity-60'
                  )}
                >
                  {students.map((student) => (
                    <tr key={student.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {student.nis}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">
                        {student.nisnDisplay}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {student.full_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-center text-slate-600">
                        {student.gender ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                          {student.class_name}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold',
                            student.is_active
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                          )}
                        >
                          {student.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailStudent(student)}
                            title="Detail siswa"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {isAdmin ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(student)}
                                title="Edit siswa"
                                className="rounded-lg border border-slate-200 p-1.5 text-sky-700 transition hover:bg-sky-50"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setToggleTarget(student)}
                                title={
                                  student.is_active
                                    ? 'Nonaktifkan siswa'
                                    : 'Aktifkan siswa'
                                }
                                className={cn(
                                  'rounded-lg border border-slate-200 p-1.5 transition',
                                  student.is_active
                                    ? 'text-rose-600 hover:bg-rose-50'
                                    : 'text-emerald-700 hover:bg-emerald-50'
                                )}
                              >
                                {student.is_active ? (
                                  <UserX className="h-4 w-4" />
                                ) : (
                                  <UserCheck className="h-4 w-4" />
                                )}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3.5 text-xs text-slate-600 sm:flex-row">
              <p>
                Halaman <span className="font-semibold text-slate-900">{page}</span>{' '}
                dari{' '}
                <span className="font-semibold text-slate-900">{totalPages}</span>{' '}
                ({totalCount} siswa)
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || isPending}
                  onClick={() =>
                    navigateWithParams({ page: String(page - 1) })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || isPending}
                  onClick={() =>
                    navigateWithParams({ page: String(page + 1) })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
                >
                  Berikutnya
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Modal Tambah / Edit Siswa */}
      <Modal
        open={formModalOpen}
        onClose={() => !saving && setFormModalOpen(false)}
        title={editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
        subtitle="Pastikan NIS sesuai buku induk madrasah dan disimpan sebagai teks."
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                NIS <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={formState.nis}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, nis: event.target.value }))
                }
                placeholder="Contoh: 00125"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                NISN (Opsional)
              </label>
              <input
                type="text"
                value={formState.nisn}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    nisn: event.target.value,
                  }))
                }
                placeholder="Contoh: 0123456789"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Nama Lengkap Siswa <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={formState.full_name}
              onChange={(event) =>
                setFormState((prev) => ({
                  ...prev,
                  full_name: event.target.value,
                }))
              }
              placeholder="Nama sesuai ijazah / rapor"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Jenis Kelamin
              </label>
              <select
                value={formState.gender}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    gender: event.target.value as '' | 'L' | 'P',
                  }))
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
              >
                <option value="">— Belum diisi —</option>
                <option value="L">L (Laki-laki)</option>
                <option value="P">P (Perempuan)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                Kelas <span className="text-rose-600">*</span>
              </label>
              <select
                required
                value={formState.class_id}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    class_id: event.target.value,
                  }))
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
              >
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    Kelas {cls.class_name} (Tingkat {cls.grade})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {editingStudent ? (
            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={formState.is_active}
                onChange={(event) =>
                  setFormState((prev) => ({
                    ...prev,
                    is_active: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-sky-600"
              />
              Siswa berstatus aktif
            </label>
          ) : null}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setFormModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Data'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Detail Siswa */}
      <Modal
        open={Boolean(detailStudent)}
        onClose={() => setDetailStudent(null)}
        title="Detail Data Siswa"
        maxWidth="md"
      >
        {detailStudent ? (
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">NIS</dt>
              <dd className="font-mono font-semibold text-slate-900">
                {detailStudent.nis}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">NISN</dt>
              <dd className="font-mono text-slate-900">
                {detailStudent.nisnDisplay}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Nama Lengkap</dt>
              <dd className="text-right font-semibold text-slate-900">
                {detailStudent.full_name}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Jenis Kelamin</dt>
              <dd className="text-slate-900">
                {detailStudent.gender === 'L'
                  ? 'Laki-laki (L)'
                  : detailStudent.gender === 'P'
                    ? 'Perempuan (P)'
                    : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Kelas Saat Ini</dt>
              <dd className="font-semibold text-sky-800">
                {detailStudent.class_name}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Status</dt>
              <dd className="font-semibold">
                {detailStudent.is_active ? 'Aktif' : 'Nonaktif'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Dibuat</dt>
              <dd className="text-xs text-slate-600">
                {formatJakartaDateTime(detailStudent.created_at)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Diperbarui</dt>
              <dd className="text-xs text-slate-600">
                {formatJakartaDateTime(detailStudent.updated_at)}
              </dd>
            </div>
          </dl>
        ) : null}
      </Modal>

      {/* Dialog Konfirmasi Nonaktifkan / Aktifkan */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.is_active
            ? 'Nonaktifkan Siswa?'
            : 'Aktifkan Kembali Siswa?'
        }
        description={
          toggleTarget?.is_active
            ? `Siswa "${toggleTarget.full_name}" (NIS ${toggleTarget.nis}) tidak akan muncul pada pengisian presensi harian baru, namun riwayat presensi lamanya tetap tersimpan.`
            : `Siswa "${toggleTarget?.full_name}" akan diaktifkan kembali dan muncul pada daftar presensi kelas ${toggleTarget?.class_name}.`
        }
        confirmLabel={toggleTarget?.is_active ? 'Nonaktifkan' : 'Aktifkan'}
        variant={toggleTarget?.is_active ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}

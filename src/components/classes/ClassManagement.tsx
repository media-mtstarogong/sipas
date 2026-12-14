'use client';

import {
  ArrowRightLeft,
  ArrowUpRight,
  Pencil,
  Plus,
  School,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  createClassAction,
  deleteClassWithDataAction,
  updateClassAction,
} from '@/app/(protected)/kelas/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils/cn';
import type { StudentGender, UserRole } from '@/types/database';

export interface ClassStudentPreview {
  id: string;
  nis: string;
  full_name: string;
  gender: StudentGender | null;
  is_active: boolean;
}

export interface ClassCardItem {
  id: string;
  class_name: string;
  grade: 7 | 8 | 9;
  homeroom_teacher_id: string | null;
  homeroom_teacher_name: string | null;
  teacher_names: string[];
  active_count: number;
  total_count: number;
  students: ClassStudentPreview[];
}

export interface TeacherOption {
  id: string;
  full_name: string;
  role: UserRole;
}

interface ClassManagementProps {
  role: UserRole;
  classes: ClassCardItem[];
  homeroomCandidates: TeacherOption[];
}

export function ClassManagement({
  role,
  classes,
  homeroomCandidates,
}: ClassManagementProps) {
  const router = useRouter();
  const isAdmin = role === 'admin';

  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassCardItem | null>(null);
  const [className, setClassName] = useState('');
  const [grade, setGrade] = useState<7 | 8 | 9>(7);
  const [homeroomId, setHomeroomId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [viewingClass, setViewingClass] = useState<ClassCardItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassCardItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openCreateModal() {
    setEditingClass(null);
    setClassName('');
    setGrade(7);
    setHomeroomId('');
    setFormError(null);
    setFormModalOpen(true);
  }

  function openEditModal(item: ClassCardItem) {
    setEditingClass(item);
    setClassName(item.class_name);
    setGrade(item.grade);
    setHomeroomId(item.homeroom_teacher_id ?? '');
    setFormError(null);
    setFormModalOpen(true);
  }

  async function handleSaveClass(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      const payload = {
        class_name: className,
        grade,
        homeroom_teacher_id: homeroomId || null,
      };
      const res = editingClass
        ? await updateClassAction(editingClass.id, payload)
        : await createClassAction(payload);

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

  async function handleConfirmDeleteClass() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteClassWithDataAction({ classId: deleteTarget.id });
      setDeleteTarget(null);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Manajemen Data Kelas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Kelola rombongan belajar MTs Muhammadiyah Tarogong beserta wali
            kelas dan daftar siswa di setiap kelas.
          </p>
        </div>

        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/kelas/kenaikan"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
            >
              <ArrowRightLeft className="h-4 w-4" />
              Naik Kelas &amp; Hapus Lulus
            </Link>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a]"
            >
              <Plus className="h-4 w-4" />
              Tambah Kelas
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

      {classes.length === 0 ? (
        <EmptyState
          icon={School}
          title="Belum ada data kelas"
          description="Belum ada kelas yang tersedia untuk akun Anda atau belum ditambahkan oleh Administrator."
        />
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {classes.map((cls) => (
            <article
              key={cls.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0f294a] text-base font-bold text-white">
                      {cls.class_name}
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Kelas {cls.class_name}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Tingkat {cls.grade}
                      </p>
                    </div>
                  </div>

                  {isAdmin ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(cls)}
                        title="Edit kelas"
                        className="rounded-lg border border-slate-200 p-1.5 text-sky-700 transition hover:bg-sky-50"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cls)}
                        title="Hapus kelas & data lulus"
                        className="rounded-lg border border-slate-200 p-1.5 text-rose-600 transition hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}
                </div>

                <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Siswa Aktif</dt>
                    <dd className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <UserCheck className="h-3.5 w-3.5" />
                      {cls.active_count} dari {cls.total_count} siswa
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Wali Kelas</dt>
                    <dd className="text-right font-medium text-slate-800">
                      {cls.homeroom_teacher_name ?? 'Belum ditetapkan'}
                    </dd>
                  </div>
                  {cls.teacher_names.length > 0 ? (
                    <div className="flex items-start justify-between gap-2">
                      <dt className="shrink-0 text-slate-500">Guru Pengajar</dt>
                      <dd className="text-right text-slate-700">
                        {cls.teacher_names.join(', ')}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setViewingClass(cls)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <Users className="h-3.5 w-3.5" />
                  Daftar Siswa ({cls.total_count})
                </button>
                <Link
                  href={`/siswa?kelas=${cls.id}`}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                >
                  Kelola
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Modal Tambah / Edit Kelas */}
      <Modal
        open={formModalOpen}
        onClose={() => !saving && setFormModalOpen(false)}
        title={
          editingClass
            ? `Edit Kelas ${editingClass.class_name}`
            : 'Tambah Kelas Baru'
        }
        maxWidth="md"
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Nama Kelas <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={className}
              onChange={(event) => setClassName(event.target.value)}
              placeholder="Contoh: 7C"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm uppercase text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Tingkat <span className="text-rose-600">*</span>
            </label>
            <select
              value={grade}
              onChange={(event) =>
                setGrade(Number(event.target.value) as 7 | 8 | 9)
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            >
              <option value={7}>Kelas 7</option>
              <option value={8}>Kelas 8</option>
              <option value={9}>Kelas 9</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Wali Kelas (Opsional)
            </label>
            <select
              value={homeroomId}
              onChange={(event) => setHomeroomId(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
            >
              <option value="">— Belum ditetapkan —</option>
              {homeroomCandidates.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.full_name} ({teacher.role})
                </option>
              ))}
            </select>
          </div>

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
              {saving ? 'Menyimpan...' : 'Simpan Kelas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Daftar Siswa per Kelas */}
      <Modal
        open={Boolean(viewingClass)}
        onClose={() => setViewingClass(null)}
        title={
          viewingClass ? `Daftar Siswa Kelas ${viewingClass.class_name}` : ''
        }
        subtitle={
          viewingClass
            ? `${viewingClass.active_count} siswa aktif dari ${viewingClass.total_count} siswa terdaftar`
            : undefined
        }
        maxWidth="2xl"
      >
        {viewingClass ? (
          viewingClass.students.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Belum ada siswa di kelas ini"
              description="Tambahkan siswa atau lakukan pemindahan kelas melalui menu Data Siswa."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">NIS</th>
                    <th className="px-3 py-2.5">Nama Siswa</th>
                    <th className="px-3 py-2.5 text-center">JK</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {viewingClass.students.map((st, idx) => (
                    <tr key={st.id}>
                      <td className="px-3 py-2 text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                        {st.nis}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {st.full_name}
                      </td>
                      <td className="px-3 py-2 text-center text-slate-600">
                        {st.gender ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-0.5 font-semibold',
                            st.is_active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          )}
                        >
                          {st.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </Modal>

      {/* Dialog Konfirmasi Hapus Kelas Beserta Data Lulus */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Hapus Permanen Kelas ${deleteTarget?.class_name ?? ''}?`}
        description={`Menghapus Kelas ${deleteTarget?.class_name ?? ''} akan menghapus permanen ${deleteTarget?.total_count ?? 0} siswa di kelas ini, seluruh sesi & catatan presensi kelas ini, QR Code siswa, serta akun login siswa/orang tua yang hanya tertaut ke kelas ini. Pastikan siswa yang naik kelas sudah dipindahkan terlebih dahulu!`}
        confirmLabel="Ya, Hapus Kelas & Data"
        variant="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDeleteClass()}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}

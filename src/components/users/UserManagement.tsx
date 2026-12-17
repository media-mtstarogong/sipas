'use client';

import {
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent } from 'react';
import {
  createUserAction,
  toggleUserActiveAction,
  updateUserAction,
} from '@/app/(protected)/pengguna/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import {
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  SCHOOL_DAY_LABELS,
  SCHOOL_DAY_OPTIONS,
  STUDENT_INTERNAL_EMAIL_DOMAIN,
} from '@/lib/auth/constants';
import { cn } from '@/lib/utils/cn';
import type { UserRole } from '@/types/database';

export interface UserRowItem {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  teachingClassIds: string[];
  teachingClassNames: string[];
  homeroomClassIds: string[];
  homeroomClassNames: string[];
  piketDays: number[];
  subjectNames: string[];
  scheduleClassNames: string[];
}

export interface ClassRefOption {
  id: string;
  class_name: string;
  grade: number;
  homeroom_teacher_id: string | null;
}

interface UserManagementProps {
  currentUserId: string;
  users: UserRowItem[];
  classes: ClassRefOption[];
}

export function UserManagement({
  currentUserId,
  users,
  classes,
}: UserManagementProps) {
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRowItem | null>(null);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('guru');
  const [isActive, setIsActive] = useState(true);
  const [teachingIds, setTeachingIds] = useState<string[]>([]);
  const [homeroomIds, setHomeroomIds] = useState<string[]>([]);
  const [piketDays, setPiketDays] = useState<number[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<UserRowItem | null>(null);
  const [toggling, setToggling] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  function toggleIdInList(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  function openCreateModal() {
    setEditingUser(null);
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('guru');
    setIsActive(true);
    setTeachingIds([]);
    setHomeroomIds([]);
    setPiketDays([]);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: UserRowItem) {
    setEditingUser(item);
    setEmail(item.email);
    setFullName(item.full_name);
    setPassword('');
    setRole(item.role);
    setIsActive(item.is_active);
    setTeachingIds(item.teachingClassIds);
    setHomeroomIds(item.homeroomClassIds);
    setPiketDays(item.piketDays);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);

    try {
      const res = editingUser
        ? await updateUserAction(editingUser.id, {
            full_name: fullName,
            role,
            is_active: isActive,
            new_password: password || undefined,
            teachingClassIds: teachingIds,
            homeroomClassIds: homeroomIds,
            piketDays,
          })
        : await createUserAction({
            email,
            full_name: fullName,
            password,
            role,
            is_active: isActive,
            teachingClassIds: teachingIds,
            homeroomClassIds: homeroomIds,
            piketDays,
          });

      if (!res.ok) {
        setFormError(res.message);
        return;
      }

      setModalOpen(false);
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmToggle() {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const res = await toggleUserActiveAction(
        toggleTarget.id,
        !toggleTarget.is_active
      );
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Manajemen Pengguna & Penugasan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Buat akun Admin, Guru, Wali Kelas, dan Kepala Madrasah serta atur
            penugasan kelas tanpa pendaftaran publik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/pengguna/import-siswa"
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 shadow-xs transition hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Impor Akun Siswa (Excel)
          </Link>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a]"
          >
            <Plus className="h-4 w-4" />
            Buat Akun Pengguna
          </button>
        </div>
      </div>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={feedback.variant === 'success' ? 'Berhasil' : 'Gagal'}
        >
          {feedback.message}
        </Alert>
      ) : null}

      {/* Filter */}
      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-12 sm:p-5">
        <div className="relative sm:col-span-8">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari nama atau email pengguna..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
          />
        </div>
        <div className="sm:col-span-4">
          <select
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(event.target.value as 'all' | UserRole)
            }
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15"
          >
            <option value="all">Semua Role</option>
            <option value="admin">Administrator</option>
            <option value="guru">Guru Mata Pelajaran</option>
            <option value="wali">Wali Kelas</option>
            <option value="piket">Guru Piket</option>
            <option value="kepala">Kepala Madrasah</option>
            <option value="siswa">Siswa / Orang Tua</option>
          </select>
        </div>
      </section>

      {/* Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {filteredUsers.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={UserCog}
              title="Tidak ada pengguna ditemukan"
              description="Belum ada akun yang sesuai filter atau tambahkan akun guru, wali kelas, dan kepala madrasah baru."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3.5">Nama & Email</th>
                  <th className="px-4 py-3.5">Role</th>
                  <th className="px-4 py-3.5">Penugasan Kelas</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredUsers.map((user) => {
                  const isSelf = user.id === currentUserId;
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {user.full_name}
                          {isSelf ? (
                            <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                              Anda
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {user.email.endsWith(`@${STUDENT_INTERNAL_EMAIL_DOMAIN}`)
                            ? `Login NIS: ${user.email.slice(0, user.email.indexOf('@'))}`
                            : user.email}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                            ROLE_BADGE_CLASSES[user.role]
                          )}
                        >
                          {ROLE_LABELS[user.role]}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {user.role === 'admin' || user.role === 'kepala' ? (
                          <span className="text-slate-500">Seluruh kelas</span>
                        ) : user.role === 'siswa' ? (
                          <span className="text-teal-700 font-medium">
                            Portal Kehadiran Anak (Read-Only)
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {user.homeroomClassNames.length > 0 ? (
                              <p>
                                <span className="font-semibold text-emerald-700">
                                  Wali:
                                </span>{' '}
                                {user.homeroomClassNames.join(', ')}
                              </p>
                            ) : null}
                            {user.subjectNames.length > 0 ? (
                              <p>
                                <span className="font-semibold text-indigo-700">
                                  Mapel ({user.subjectNames.length}):
                                </span>{' '}
                                {user.subjectNames.join(', ')}
                              </p>
                            ) : null}
                            {user.scheduleClassNames.length > 0 ? (
                              <p>
                                <span className="font-semibold text-sky-700">
                                  Kelas Jadwal:
                                </span>{' '}
                                {user.scheduleClassNames.length >= classes.length &&
                                classes.length > 0
                                  ? `Seluruh Kelas (${user.scheduleClassNames.join(', ')})`
                                  : user.scheduleClassNames.join(', ')}
                              </p>
                            ) : user.teachingClassNames.length > 0 ? (
                              <p>
                                <span className="font-semibold text-sky-700">
                                  Kelas Arsip:
                                </span>{' '}
                                {user.teachingClassNames.join(', ')}
                              </p>
                            ) : null}
                            {user.piketDays.length > 0 || user.role === 'piket' ? (
                              <p>
                                <span className="font-semibold text-amber-700">
                                  Piket:
                                </span>{' '}
                                {user.piketDays.length > 0
                                  ? user.piketDays
                                      .map((d) => SCHOOL_DAY_LABELS[d])
                                      .join(', ')
                                  : 'Senin–Jumat'}
                              </p>
                            ) : null}
                            {user.homeroomClassNames.length === 0 &&
                            user.teachingClassNames.length === 0 &&
                            user.subjectNames.length === 0 &&
                            user.piketDays.length === 0 &&
                            user.role !== 'piket' ? (
                              <span className="text-slate-500">
                                Penugasan jadwal diatur di menu Jadwal Pelajaran
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                            user.is_active
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                          )}
                        >
                          {user.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(user)}
                            title="Edit pengguna & penugasan"
                            className="rounded-lg border border-slate-200 p-1.5 text-sky-700 hover:bg-sky-50"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          {!isSelf ? (
                            <button
                              type="button"
                              onClick={() => setToggleTarget(user)}
                              title={
                                user.is_active
                                  ? 'Nonaktifkan akun'
                                  : 'Aktifkan akun'
                              }
                              className={cn(
                                'rounded-lg border border-slate-200 p-1.5 transition',
                                user.is_active
                                  ? 'text-rose-600 hover:bg-rose-50'
                                  : 'text-emerald-700 hover:bg-emerald-50'
                              )}
                            >
                              {user.is_active ? (
                                <UserX className="h-4 w-4" />
                              ) : (
                                <UserCheck className="h-4 w-4" />
                              )}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Tambah / Edit Pengguna */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={
          editingUser
            ? `Edit Akun: ${editingUser.full_name}`
            : 'Buat Akun Pengguna Baru'
        }
        maxWidth="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Email <span className="text-rose-600">*</span>
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingUser)}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="guru@mtsmuhtarogong.sch.id"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Contoh: Ustadz Ahmad Fauzi"
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Role Pengguna <span className="text-rose-600">*</span>
              </label>
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as UserRole)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
              >
                <option value="admin">Administrator</option>
                <option value="guru">Guru Mata Pelajaran</option>
                <option value="wali">Wali Kelas</option>
                <option value="piket">Guru Piket</option>
                <option value="kepala">Kepala Madrasah</option>
                {editingUser?.role === 'siswa' ? (
                  <option value="siswa">Siswa / Orang Tua</option>
                ) : null}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                {editingUser
                  ? 'Kata Sandi Baru (Opsional)'
                  : 'Kata Sandi Awal *'}
              </label>
              <input
                type="password"
                required={!editingUser}
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  editingUser
                    ? 'Kosongkan jika tidak diubah'
                    : 'Minimal 8 karakter'
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          {role === 'guru' || role === 'wali' || role === 'piket' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                  Penugasan Hari Piket (Guru Piket)
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Satu akun dapat merangkap Guru Mata Pelajaran, Wali Kelas, dan
                  Guru Piket. Pilih hari tugas piket (Senin–Jumat).
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {SCHOOL_DAY_OPTIONS.map((d) => {
                    const checked = piketDays.includes(d.value);
                    return (
                      <label
                        key={d.value}
                        className={cn(
                          'flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition',
                          checked
                            ? 'border-amber-500 bg-amber-100 text-amber-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setPiketDays((prev) =>
                              prev.includes(d.value)
                                ? prev.filter((x) => x !== d.value)
                                : [...prev, d.value].sort((a, b) => a - b)
                            )
                          }
                          className="sr-only"
                        />
                        {d.label}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-sky-900">
                  Penugasan Kelas (Kompatibilitas Arsip)
                </p>
                <p className="mt-0.5 text-xs text-sky-800">
                  Untuk jadwal mengajar per mata pelajaran, atur langsung di menu
                  Jadwal Pelajaran atau Impor Excel Jadwal.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {classes.map((cls) => {
                    const checked = teachingIds.includes(cls.id);
                    return (
                      <label
                        key={cls.id}
                        className={cn(
                          'flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition',
                          checked
                            ? 'border-sky-500 bg-sky-100 text-sky-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setTeachingIds((prev) =>
                              toggleIdInList(prev, cls.id)
                            )
                          }
                          className="sr-only"
                        />
                        {cls.class_name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
                  Penugasan Wali Kelas (Dashboard & Laporan Read-Only)
                </p>
                <p className="mt-0.5 text-xs text-emerald-800">
                  Satu akun dapat merangkap sebagai Guru sekaligus Wali Kelas.
                  Kelas perwalian bersifat read-only kecuali juga ditugaskan di
                  atas.
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {classes.map((cls) => {
                    const checked = homeroomIds.includes(cls.id);
                    const hasOtherHomeroom =
                      Boolean(cls.homeroom_teacher_id) &&
                      cls.homeroom_teacher_id !== editingUser?.id;
                    return (
                      <label
                        key={cls.id}
                        title={
                          hasOtherHomeroom
                            ? 'Kelas ini sudah memiliki wali kelas lain; mencentang akan menggantinya.'
                            : undefined
                        }
                        className={cn(
                          'flex cursor-pointer flex-col items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold transition',
                          checked
                            ? 'border-emerald-500 bg-emerald-100 text-emerald-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setHomeroomIds((prev) =>
                              toggleIdInList(prev, cls.id)
                            )
                          }
                          className="sr-only"
                        />
                        <span>{cls.class_name}</span>
                        {hasOtherHomeroom && !checked ? (
                          <span className="mt-0.5 text-[10px] font-normal text-amber-700">
                            Terisi
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600"
            />
            Akun berstatus aktif (dapat masuk ke aplikasi)
          </label>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.is_active
            ? 'Nonaktifkan Akun Pengguna?'
            : 'Aktifkan Akun Pengguna?'
        }
        description={
          toggleTarget?.is_active
            ? `Akun "${toggleTarget.full_name}" tidak akan dapat mengakses SIPAS sampai diaktifkan kembali oleh Administrator.`
            : `Akun "${toggleTarget?.full_name}" akan diaktifkan kembali dan dapat masuk sesuai role ${ROLE_LABELS[toggleTarget?.role ?? 'guru']}.`
        }
        confirmLabel={toggleTarget?.is_active ? 'Nonaktifkan' : 'Aktifkan'}
        variant={toggleTarget?.is_active ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleConfirmToggle}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}

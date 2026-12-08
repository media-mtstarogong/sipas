'use client';

import { CalendarRange, CheckCircle2, Pencil, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import {
  createAcademicYearAction,
  setActiveAcademicYearAction,
  updateAcademicYearAction,
} from '@/app/(protected)/tahun-pelajaran/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils/cn';
import type { AcademicYear } from '@/types/database';

interface AcademicYearManagementProps {
  academicYears: AcademicYear[];
}

export function AcademicYearManagement({
  academicYears,
}: AcademicYearManagementProps) {
  const router = useRouter();

  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AcademicYear | null>(null);
  const [yearName, setYearName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [activateTarget, setActivateTarget] = useState<AcademicYear | null>(
    null
  );
  const [activating, setActivating] = useState(false);

  function openCreateModal() {
    setEditing(null);
    setYearName('');
    setStartDate('');
    setEndDate('');
    setIsActive(academicYears.length === 0);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(item: AcademicYear) {
    setEditing(item);
    setYearName(item.year_name);
    setStartDate(item.start_date);
    setEndDate(item.end_date);
    setIsActive(item.is_active);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        year_name: yearName,
        start_date: startDate,
        end_date: endDate,
        is_active: isActive,
      };
      const res = editing
        ? await updateAcademicYearAction(editing.id, payload)
        : await createAcademicYearAction(payload);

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

  async function handleConfirmActivate() {
    if (!activateTarget) return;
    setActivating(true);
    try {
      const res = await setActiveAcademicYearAction(activateTarget.id);
      setActivateTarget(null);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Tahun Pelajaran
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Atur rentang tanggal kalender pendidikan madrasah. Hanya satu tahun
            pelajaran yang aktif pada satu waktu.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e3a8a]"
        >
          <Plus className="h-4 w-4" />
          Tambah Tahun Pelajaran
        </button>
      </div>

      {feedback ? (
        <Alert
          variant={feedback.variant}
          title={feedback.variant === 'success' ? 'Berhasil' : 'Gagal'}
        >
          {feedback.message}
        </Alert>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {academicYears.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CalendarRange}
              title="Belum ada tahun pelajaran"
              description="Tambahkan tahun pelajaran agar sesi presensi harian dapat dicatat sesuai kalender madrasah."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3.5">Tahun Pelajaran</th>
                  <th className="px-4 py-3.5">Tanggal Mulai</th>
                  <th className="px-4 py-3.5">Tanggal Akhir</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {academicYears.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3.5 font-semibold text-slate-900">
                      {item.year_name}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                      {item.start_date}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                      {item.end_date}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          item.is_active
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {item.is_active ? 'Aktif' : 'Arsip'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {!item.is_active ? (
                          <button
                            type="button"
                            onClick={() => setActivateTarget(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Aktifkan
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="rounded-lg border border-slate-200 p-1.5 text-sky-700 hover:bg-sky-50"
                          title="Edit tahun pelajaran"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? 'Edit Tahun Pelajaran' : 'Tambah Tahun Pelajaran'}
        maxWidth="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError ? <Alert variant="error">{formError}</Alert> : null}

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Nama Tahun Pelajaran <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={yearName}
              onChange={(event) => setYearName(event.target.value)}
              placeholder="Contoh: 2026/2027"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Tanggal Mulai <span className="text-rose-600">*</span>
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                Tanggal Akhir <span className="text-rose-600">*</span>
              </label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600"
            />
            Jadikan tahun pelajaran aktif saat ini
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
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(activateTarget)}
        title="Aktifkan Tahun Pelajaran?"
        description={`Tahun pelajaran "${activateTarget?.year_name}" akan diaktifkan sebagai periode presensi berjalan dan tahun pelajaran aktif sebelumnya akan otomatis dinonaktifkan.`}
        confirmLabel="Aktifkan"
        loading={activating}
        onConfirm={handleConfirmActivate}
        onCancel={() => setActivateTarget(null)}
      />
    </div>
  );
}

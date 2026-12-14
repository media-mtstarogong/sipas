'use client';

import {
  CalendarCheck2,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  QrCode,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { ATTENDANCE_STATUS_META } from '@/lib/auth/constants';
import {
  formatAttendancePercentage,
  type StatusCounts,
} from '@/lib/reports/attendance-aggregation';
import { exportStudentDetailToExcel } from '@/lib/reports/export-excel';
import { exportStudentDetailToPdf } from '@/lib/reports/export-pdf';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime } from '@/lib/utils/date';
import type { AttendanceStatus } from '@/types/database';

export interface ParentStudentChildInfo {
  id: string;
  nis: string;
  fullName: string;
  classId: string;
  className: string;
  homeroomTeacherName: string;
  academicYearName: string;
  qrDataUrl: string | null;
}

export interface ParentTodayStatusInfo {
  status: AttendanceStatus | null;
  notes: string;
  sessionStatus: 'draft' | 'finalized' | 'none';
  takenByName: string | null;
  isSubstitute: boolean;
  sessionTimeIso: string | null;
}

export interface ParentDailyHistoryRow {
  id: string;
  attendanceDate: string;
  className: string;
  status: AttendanceStatus;
  notes: string;
  sessionStatus: 'draft' | 'finalized';
  takenByName: string;
  isSubstitute: boolean;
}

interface ParentStudentPortalProps {
  accountOwnerName: string;
  todayIso: string;
  todayLabel: string;
  printedAtLabel: string;
  startDate: string;
  endDate: string;
  monthStartIso: string;
  semesterStartIso: string;
  childrenList: ParentStudentChildInfo[];
  selectedStudent: ParentStudentChildInfo | null;
  todayStatus: ParentTodayStatusInfo;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
  dailyRows: ParentDailyHistoryRow[];
}

export function ParentStudentPortal({
  accountOwnerName,
  todayIso,
  todayLabel,
  printedAtLabel,
  startDate,
  endDate,
  monthStartIso,
  semesterStartIso,
  childrenList,
  selectedStudent,
  todayStatus,
  counts,
  totalRecorded,
  attendancePercent,
  dailyRows,
}: ParentStudentPortalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [showQrCard, setShowQrCard] = useState(false);

  function updateQuery(updates: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(updates).forEach(([k, v]) => {
      if (!v) params.delete(k);
      else params.set(k, v);
    });
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `${pathname}?${qs}` : pathname);
    });
  }

  function buildExportRows() {
    return dailyRows.map((r) => ({
      attendanceDate: r.attendanceDate,
      className: r.className,
      status: `${ATTENDANCE_STATUS_META[r.status].label} (${r.status})`,
      notes: r.notes || '-',
      sessionStatus: r.sessionStatus === 'finalized' ? 'Final' : 'Draft',
      takenByName: r.isSubstitute
        ? `${r.takenByName} (Pengganti)`
        : r.takenByName,
    }));
  }

  async function handleExportExcel() {
    if (!selectedStudent) return;
    await exportStudentDetailToExcel(
      {
        studentName: selectedStudent.fullName,
        nis: selectedStudent.nis,
        className: selectedStudent.className,
        periodLabel: `${startDate} s.d. ${endDate}`,
        printedAtLabel,
        printedByName: accountOwnerName,
        counts,
        totalRecorded,
        percent: attendancePercent,
      },
      buildExportRows(),
      `Kehadiran_${selectedStudent.nis}_${startDate}_${endDate}.xlsx`
    );
  }

  async function handleExportPdf() {
    if (!selectedStudent) return;
    await exportStudentDetailToPdf(
      {
        studentName: selectedStudent.fullName,
        nis: selectedStudent.nis,
        className: selectedStudent.className,
        periodLabel: `${startDate} s.d. ${endDate}`,
        printedAtLabel,
        printedByName: accountOwnerName,
        counts,
        totalRecorded,
        percent: attendancePercent,
      },
      buildExportRows(),
      `Kehadiran_${selectedStudent.nis}_${startDate}_${endDate}.pdf`
    );
  }

  if (!selectedStudent) {
    return (
      <EmptyState
        icon={GraduationCap}
        title="Akun Belum Terhubung ke Data Siswa"
        description="Akun Anda sudah aktif, namun belum ditautkan ke data siswa oleh Administrator madrasah. Silakan hubungi pihak sekolah / tata usaha."
      />
    );
  }

  const statusMeta = todayStatus.status
    ? ATTENDANCE_STATUS_META[todayStatus.status]
    : null;

  return (
    <div className="space-y-6">
      {/* Banner Sambutan & Identitas Siswa */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0f294a] via-[#143763] to-[#1e3a8a] p-6 text-white shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-sky-100">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              Portal Orang Tua &amp; Siswa • Akses Terbatas Hanya Data Anak
            </div>
            <h1 className="mt-3 text-xl font-bold tracking-tight sm:text-2xl">
              {selectedStudent.fullName}
            </h1>
            <p className="mt-1 text-sm text-sky-100/90">
              NIS:{' '}
              <span className="font-mono font-semibold text-white">
                {selectedStudent.nis}
              </span>{' '}
              • Kelas{' '}
              <strong className="text-white">
                {selectedStudent.className}
              </strong>{' '}
              • Wali Kelas:{' '}
              <strong className="text-white">
                {selectedStudent.homeroomTeacherName}
              </strong>{' '}
              • Tahun Pelajaran {selectedStudent.academicYearName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {childrenList.length > 1 ? (
              <select
                value={selectedStudent.id}
                disabled={isPending}
                onChange={(event) => updateQuery({ siswa: event.target.value })}
                className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white"
              >
                {childrenList.map((child) => (
                  <option
                    key={child.id}
                    value={child.id}
                    className="text-slate-900"
                  >
                    {child.fullName} ({child.className})
                  </option>
                ))}
              </select>
            ) : null}

            {selectedStudent.qrDataUrl ? (
              <button
                type="button"
                onClick={() => setShowQrCard((prev) => !prev)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                <QrCode className="h-4 w-4 text-emerald-300" />
                {showQrCard ? 'Tutup Kartu QR Digital' : 'Lihat Kartu QR Anak'}
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Kartu QR Digital Siswa (Opsional saat kartu fisik tertinggal) */}
      {showQrCard && selectedStudent.qrDataUrl ? (
        <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-xs">
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-slate-200 p-4 sm:flex-row">
            <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedStudent.qrDataUrl}
                alt={`QR Code ${selectedStudent.fullName}`}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="text-center sm:text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-sky-800">
                Kartu QR Digital SIPAS
              </p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {selectedStudent.fullName}
              </p>
              <p className="text-xs text-slate-600">
                NIS:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {selectedStudent.nis}
                </span>{' '}
                • Kelas {selectedStudent.className}
              </p>
              <p className="mt-2 text-[11px] text-slate-500">
                Dapat ditunjukkan ke guru jam pertama saat kartu cetak tertinggal.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Status Kehadiran Hari Ini */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <CalendarCheck2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Status Presensi Hari Ini • {todayLabel}
              </p>
              {statusMeta ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                  <span
                    className={cn(
                      'inline-flex rounded-full border px-3 py-1 text-sm font-bold',
                      statusMeta.bgClass
                    )}
                  >
                    {statusMeta.label} ({todayStatus.status})
                  </span>
                  <span className="text-xs text-slate-600">
                    Sesi:{' '}
                    <strong>
                      {todayStatus.sessionStatus === 'finalized'
                        ? 'Final'
                        : 'Draft / Terbuka'}
                    </strong>
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-base font-bold text-slate-700">
                  {todayStatus.sessionStatus === 'none'
                    ? 'Belum ada sesi presensi hari ini'
                    : 'Belum Diabsen pada sesi hari ini'}
                </p>
              )}
              {todayStatus.notes ? (
                <p className="mt-1.5 text-xs text-slate-700">
                  Catatan guru: <strong>{todayStatus.notes}</strong>
                </p>
              ) : null}
            </div>
          </div>

          {todayStatus.takenByName ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <UserCheck className="h-3.5 w-3.5 text-sky-700" />
                {todayStatus.takenByName}
                {todayStatus.isSubstitute ? ' (Pengganti)' : ''}
              </div>
              {todayStatus.sessionTimeIso ? (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Diperbarui: {formatJakartaDateTime(todayStatus.sessionTimeIso)}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* Filter Periode & Tombol Unduh */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={startDate}
                disabled={isPending}
                onChange={(event) => updateQuery({ dari: event.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={endDate}
                disabled={isPending}
                onChange={(event) => updateQuery({ sampai: event.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() =>
                  updateQuery({ dari: monthStartIso, sampai: todayIso })
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Bulan Ini
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() =>
                  updateQuery({ dari: semesterStartIso, sampai: todayIso })
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Tahun Pelajaran Ini
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Unduh Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
            >
              <FileText className="h-4 w-4" />
              Unduh PDF (Kop Surat)
            </button>
          </div>
        </div>

        {/* Ringkasan Statistik */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-emerald-700">Hadir (H)</p>
            <p className="mt-0.5 text-lg font-bold text-emerald-950">
              {counts.H}
            </p>
          </div>
          <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-orange-700">
              Terlambat (T)
            </p>
            <p className="mt-0.5 text-lg font-bold text-orange-950">
              {counts.T}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-amber-700">Sakit (S)</p>
            <p className="mt-0.5 text-lg font-bold text-amber-950">
              {counts.S}
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-sky-700">Izin (I)</p>
            <p className="mt-0.5 text-lg font-bold text-sky-950">{counts.I}</p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-rose-700">Alpa (A)</p>
            <p className="mt-0.5 text-lg font-bold text-rose-950">{counts.A}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-600">Total Sesi</p>
            <p className="mt-0.5 text-lg font-bold text-slate-900">
              {totalRecorded}
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
            <p className="text-[11px] font-semibold text-sky-800">Kehadiran</p>
            <p className="mt-0.5 text-lg font-bold text-sky-950">
              {formatAttendancePercentage(attendancePercent)}
            </p>
          </div>
        </div>
      </section>

      {/* Tabel Riwayat Harian */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            Riwayat Kehadiran Harian ({startDate} s.d. {endDate})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Hari libur atau tanggal tanpa sesi presensi tidak dihitung sebagai
            ketidakhadiran (Alpa).
          </p>
        </div>

        {dailyRows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CalendarDays}
              title="Belum ada catatan presensi pada periode ini"
              description="Riwayat presensi akan muncul secara otomatis setelah guru kelas mencatat presensi."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
              <thead className="bg-[#0f294a] text-xs font-semibold uppercase tracking-wider text-white">
                <tr>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Kelas</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Catatan Guru</th>
                  <th className="px-4 py-3">Status Sesi</th>
                  <th className="px-4 py-3">Petugas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {dailyRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                      {row.attendanceDate}
                    </td>
                    <td className="px-4 py-3 font-semibold text-sky-800">
                      {row.className}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                          ATTENDANCE_STATUS_META[row.status].bgClass
                        )}
                      >
                        {ATTENDANCE_STATUS_META[row.status].label} ({row.status})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {row.notes || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {row.sessionStatus === 'finalized' ? 'Final' : 'Draft'}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {row.takenByName}
                      {row.isSubstitute ? ' (Pengganti)' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

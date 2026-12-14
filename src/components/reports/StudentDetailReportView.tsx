'use client';

import { FileSpreadsheet, FileText, Trash2, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { ReportPrintKop } from '@/components/reports/ReportPrintKop';
import { EmptyState } from '@/components/ui/EmptyState';
import { ATTENDANCE_STATUS_META } from '@/lib/auth/constants';
import {
  formatAttendancePercentage,
  type StatusCounts,
} from '@/lib/reports/attendance-aggregation';
import { exportStudentDetailToExcel } from '@/lib/reports/export-excel';
import { exportStudentDetailToPdf } from '@/lib/reports/export-pdf';
import { cn } from '@/lib/utils/cn';
import type { AttendanceStatus } from '@/types/database';

export interface StudentOptionItem {
  id: string;
  nis: string;
  fullName: string;
  classId: string;
  className: string;
}

export interface StudentDailyHistoryRow {
  id: string;
  attendanceDate: string;
  className: string;
  status: AttendanceStatus;
  notes: string;
  sessionStatus: 'draft' | 'finalized';
  takenByName: string;
  isSubstitute: boolean;
}

interface StudentDetailReportViewProps {
  classes: Array<{ id: string; class_name: string }>;
  students: StudentOptionItem[];
  selectedClassId: string;
  selectedStudentId: string;
  startDate: string;
  endDate: string;
  printedAtLabel: string;
  printedByName: string;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
  dailyRows: StudentDailyHistoryRow[];
  isAdmin?: boolean;
}

export function StudentDetailReportView({
  classes,
  students,
  selectedClassId,
  selectedStudentId,
  startDate,
  endDate,
  printedAtLabel,
  printedByName,
  counts,
  totalRecorded,
  attendancePercent,
  dailyRows,
  isAdmin = false,
}: StudentDetailReportViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const selectedStudent = students.find((s) => s.id === selectedStudentId);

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

  function buildDailyExportRows() {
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
        printedByName,
        counts,
        totalRecorded,
        percent: attendancePercent,
      },
      buildDailyExportRows(),
      `Detail_Presensi_${selectedStudent.nis}_${startDate}_${endDate}.xlsx`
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
        printedByName,
        counts,
        totalRecorded,
        percent: attendancePercent,
      },
      buildDailyExportRows(),
      `Detail_Presensi_${selectedStudent.nis}_${startDate}_${endDate}.pdf`
    );
  }

  return (
    <div className="space-y-6">
      <ReportPrintKop reportTitle="LAPORAN DETAIL PRESENSI SISWA" />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Detail Presensi Siswa
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Riwayat kehadiran harian lengkap per siswa beserta catatan guru dan
            status sesi.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isAdmin ? (
            <Link
              href="/absensi/hapus"
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Hapus Presensi
            </Link>
          ) : null}
          <button
            type="button"
            disabled={!selectedStudent}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Unduh Excel
          </button>
          <button
            type="button"
            disabled={!selectedStudent}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            Unduh PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Kelas
          </label>
          <select
            value={selectedClassId}
            disabled={isPending}
            onChange={(event) =>
              updateQuery({ kelas: event.target.value, siswa: null })
            }
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                Kelas {cls.class_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Pilih Siswa
          </label>
          <select
            value={selectedStudentId}
            disabled={isPending || students.length === 0}
            onChange={(event) => updateQuery({ siswa: event.target.value })}
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
          >
            {students.length === 0 ? (
              <option value="">Belum ada siswa</option>
            ) : (
              students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.nis} — {st.fullName}
                </option>
              ))
            )}
          </select>
        </div>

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
      </section>

      {selectedStudent ? (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedStudent.fullName}
                </h2>
                <p className="text-xs text-slate-600">
                  NIS: <span className="font-mono font-semibold">{selectedStudent.nis}</span>{' '}
                  • Kelas {selectedStudent.className} • Periode {startDate} s.d.{' '}
                  {endDate}
                </p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-right">
                <p className="text-[11px] font-semibold uppercase text-sky-800">
                  Kehadiran
                </p>
                <p className="text-xl font-bold text-sky-950">
                  {formatAttendancePercentage(attendancePercent)}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-6">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                <p className="text-[11px] text-emerald-700">Hadir (H)</p>
                <p className="text-lg font-bold text-emerald-950">{counts.H}</p>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
                <p className="text-[11px] text-orange-700">Terlambat (T)</p>
                <p className="text-lg font-bold text-orange-950">{counts.T}</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="text-[11px] text-amber-700">Sakit (S)</p>
                <p className="text-lg font-bold text-amber-950">{counts.S}</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
                <p className="text-[11px] text-sky-700">Izin (I)</p>
                <p className="text-lg font-bold text-sky-950">{counts.I}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
                <p className="text-[11px] text-rose-700">Alpa (A)</p>
                <p className="text-lg font-bold text-rose-950">{counts.A}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] text-slate-600">Total Sesi</p>
                <p className="text-lg font-bold text-slate-900">
                  {totalRecorded}
                </p>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {dailyRows.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={UserSearch}
                  title="Belum ada riwayat presensi pada rentang ini"
                  description="Tanggal tanpa sesi presensi tidak dicatat sebagai Alpa."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Tanggal</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Catatan</th>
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
                            {ATTENDANCE_STATUS_META[row.status].label} (
                            {row.status})
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.notes || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">
                          {row.sessionStatus === 'finalized'
                            ? 'Final'
                            : 'Draft'}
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
        </>
      ) : (
        <EmptyState
          icon={UserSearch}
          title="Belum ada siswa pada kelas ini"
          description="Pilih kelas lain yang sudah memiliki siswa terdaftar."
        />
      )}
    </div>
  );
}

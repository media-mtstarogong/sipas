'use client';

import {
  CalendarDays,
  FileSpreadsheet,
  FileText,
  Printer,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { ReportPrintKop } from '@/components/reports/ReportPrintKop';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  INDONESIAN_MONTHS,
  formatAttendancePercentage,
} from '@/lib/reports/attendance-aggregation';
import { exportRecapToExcel } from '@/lib/reports/export-excel';
import { exportRecapToPdf } from '@/lib/reports/export-pdf';
import type {
  PeriodReportData,
  ReportAcademicYearOption,
  ReportClassOption,
} from '@/lib/reports/report-queries';
import { cn } from '@/lib/utils/cn';
import type { AttendanceStatus } from '@/types/database';

export type RecapReportMode = 'monthly' | 'semester' | 'hub';

interface RecapReportViewProps {
  mode: RecapReportMode;
  title: string;
  subtitle: string;
  periodLabel: string;
  academicYearName: string;
  classes: ReportClassOption[];
  academicYears: ReportAcademicYearOption[];
  selectedClassId: string;
  selectedYearId: string;
  selectedMonth: number;
  selectedCalYear: number;
  selectedSemester: 'ganjil' | 'genap';
  selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester' | 'custom';
  startDate: string;
  endDate: string;
  statusFilter: AttendanceStatus | 'ALL';
  printedAtLabel: string;
  printedByName: string;
  reportData: PeriodReportData;
  isAdmin?: boolean;
}

export function RecapReportView({
  mode,
  title,
  subtitle,
  periodLabel,
  academicYearName,
  classes,
  academicYears,
  selectedClassId,
  selectedYearId,
  selectedMonth,
  selectedCalYear,
  selectedSemester,
  selectedRangeType,
  startDate,
  endDate,
  statusFilter,
  printedAtLabel,
  printedByName,
  reportData,
  isAdmin = false,
}: RecapReportViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const activeClass =
    selectedClassId === 'ALL'
      ? null
      : classes.find((c) => c.id === selectedClassId) ?? null;

  const classLabel =
    selectedClassId === 'ALL'
      ? 'Semua Kelas dalam Hak Akses'
      : activeClass
        ? `Kelas ${activeClass.class_name}`
        : '—';

  const homeroomTeacherName =
    selectedClassId === 'ALL'
      ? 'Masing-masing Wali Kelas'
      : activeClass?.homeroom_teacher_name ?? '—';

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

  function buildExportMeta() {
    return {
      title,
      periodLabel,
      academicYearName,
      classLabel,
      homeroomTeacherName,
      printedAtLabel,
      printedByName,
      overallCounts: reportData.overallCounts,
      totalRecorded: reportData.totalRecorded,
      overallPercent: reportData.overallPercent,
      totalSessionCount: reportData.totalSessionCount,
      dailySessions: reportData.dailySessions,
    };
  }

  async function handleExportExcel() {
    const safeSlug = classLabel.replace(/[^a-zA-Z0-9]+/g, '_');
    await exportRecapToExcel(
      buildExportMeta(),
      reportData.rows,
      `SIPAS_${safeSlug}_${startDate}_sd_${endDate}.xlsx`
    );
  }

  async function handleExportPdf() {
    const safeSlug = classLabel.replace(/[^a-zA-Z0-9]+/g, '_');
    await exportRecapToPdf(
      buildExportMeta(),
      reportData.rows,
      `SIPAS_${safeSlug}_${startDate}_sd_${endDate}.pdf`
    );
  }

  const currentYearNum = Number.parseInt(startDate.slice(0, 4), 10) || 2026;
  const yearChoices = Array.from(
    new Set([currentYearNum - 1, currentYearNum, currentYearNum + 1])
  );

  return (
    <div className="space-y-6">
      <ReportPrintKop reportTitle={title} />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            {title}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <Link
              href="/absensi/hapus"
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Hapus Presensi
            </Link>
          ) : null}
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Unduh Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a8a] disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            Unduh PDF (A4 Landscape)
          </button>
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 print:hidden">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {mode === 'hub' ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Jenis Periode
              </label>
              <select
                value={selectedRangeType}
                disabled={isPending}
                onChange={(event) =>
                  updateQuery({ jenis: event.target.value })
                }
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="daily">Harian</option>
                <option value="weekly">Mingguan (7 Hari)</option>
                <option value="monthly">Bulanan</option>
                <option value="semester">Semester</option>
                <option value="custom">Rentang Tanggal Kustom</option>
              </select>
            </div>
          ) : null}

          {mode === 'monthly' ||
          (mode === 'hub' && selectedRangeType === 'monthly') ? (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Bulan
                </label>
                <select
                  value={selectedMonth}
                  disabled={isPending}
                  onChange={(event) =>
                    updateQuery({ bulan: event.target.value })
                  }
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
                  value={selectedCalYear}
                  disabled={isPending}
                  onChange={(event) =>
                    updateQuery({ tahun: event.target.value })
                  }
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

          {mode === 'semester' ||
          (mode === 'hub' && selectedRangeType === 'semester') ? (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Tahun Pelajaran
                </label>
                <select
                  value={selectedYearId}
                  disabled={isPending}
                  onChange={(event) => updateQuery({ tp: event.target.value })}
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
                  value={selectedSemester}
                  disabled={isPending}
                  onChange={(event) =>
                    updateQuery({ semester: event.target.value })
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="ganjil">Semester Ganjil (Jul–Des)</option>
                  <option value="genap">Semester Genap (Jan–Jun)</option>
                </select>
              </div>
            </>
          ) : null}

          {mode === 'hub' &&
          (selectedRangeType === 'daily' ||
            selectedRangeType === 'weekly' ||
            selectedRangeType === 'custom') ? (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Tanggal Mulai
                </label>
                <input
                  type="date"
                  value={startDate}
                  disabled={isPending}
                  onChange={(event) =>
                    updateQuery({ dari: event.target.value })
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              {selectedRangeType === 'custom' ? (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Tanggal Akhir
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    disabled={isPending}
                    onChange={(event) =>
                      updateQuery({ sampai: event.target.value })
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              ) : null}
            </>
          ) : null}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Kelas
            </label>
            <select
              value={selectedClassId}
              disabled={isPending || classes.length === 0}
              onChange={(event) => updateQuery({ kelas: event.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {classes.length > 1 ? (
                <option value="ALL">Semua Kelas dalam Hak Akses</option>
              ) : null}
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.class_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Filter Status
            </label>
            <select
              value={statusFilter}
              disabled={isPending}
              onChange={(event) =>
                updateQuery({
                  status:
                    event.target.value === 'ALL' ? null : event.target.value,
                })
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="ALL">Semua Status (H/T/S/I/A)</option>
              <option value="H">Hadir (H)</option>
              <option value="T">Terlambat (T)</option>
              <option value="S">Sakit (S)</option>
              <option value="I">Izin (I)</option>
              <option value="A">Alpa (A)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Ringkasan Identitas & Statistik */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-sky-800">
              MTs Muhammadiyah Tarogong
            </p>
            <h2 className="text-lg font-bold text-slate-900">
              {title} — {classLabel}
            </h2>
            <p className="text-xs text-slate-600">
              Periode: <strong>{periodLabel}</strong> ({startDate} s.d.{' '}
              {endDate}) • Tahun Pelajaran: <strong>{academicYearName}</strong>{' '}
              • Wali Kelas: <strong>{homeroomTeacherName}</strong>
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-right">
            <p className="text-[11px] font-semibold uppercase text-sky-800">
              Persentase Kehadiran
            </p>
            <p className="text-2xl font-bold text-sky-950">
              {formatAttendancePercentage(reportData.overallPercent)}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              Sesi Tercatat
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {reportData.totalSessionCount}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-emerald-700">
              Hadir (H)
            </p>
            <p className="mt-1 text-lg font-bold text-emerald-950">
              {reportData.overallCounts.H}
            </p>
          </div>
          <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-orange-700">
              Terlambat (T)
            </p>
            <p className="mt-1 text-lg font-bold text-orange-950">
              {reportData.overallCounts.T}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-amber-700">Sakit (S)</p>
            <p className="mt-1 text-lg font-bold text-amber-950">
              {reportData.overallCounts.S}
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-sky-700">Izin (I)</p>
            <p className="mt-1 text-lg font-bold text-sky-950">
              {reportData.overallCounts.I}
            </p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
            <p className="text-[11px] font-medium text-rose-700">Alpa (A)</p>
            <p className="mt-1 text-lg font-bold text-rose-950">
              {reportData.overallCounts.A}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">
              Total Catatan
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {reportData.totalRecorded}
            </p>
          </div>
        </div>
      </section>

      {/* Tabel Rekap Siswa */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {reportData.rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CalendarDays}
              title="Belum ada data siswa atau catatan presensi"
              description="Data laporan akan terisi setelah siswa aktif tersedia dan sesi presensi pada periode ini dicatat."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
              <thead className="bg-[#0f294a] text-xs font-semibold uppercase tracking-wider text-white">
                <tr>
                  <th className="px-3.5 py-3 text-center">No</th>
                  <th className="px-3.5 py-3">NIS</th>
                  <th className="px-3.5 py-3">Nama Siswa</th>
                  <th className="px-3.5 py-3 text-center">Kelas</th>
                  <th className="px-2.5 py-3 text-center">H</th>
                  <th className="px-2.5 py-3 text-center">T</th>
                  <th className="px-2.5 py-3 text-center">S</th>
                  <th className="px-2.5 py-3 text-center">I</th>
                  <th className="px-2.5 py-3 text-center">A</th>
                  <th className="px-3.5 py-3 text-center">Total Sesi</th>
                  <th className="px-3.5 py-3 text-right">Kehadiran</th>
                </tr>
              </thead>
              <tbody
                className={cn(
                  'divide-y divide-slate-100 bg-white',
                  isPending && 'opacity-60'
                )}
              >
                {reportData.rows.map((row, idx) => (
                  <tr key={row.studentId} className="hover:bg-slate-50/80">
                    <td className="px-3.5 py-2.5 text-center text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-xs font-semibold text-slate-900">
                      {row.nis}
                    </td>
                    <td className="px-3.5 py-2.5 font-medium text-slate-900">
                      {row.fullName}
                    </td>
                    <td className="px-3.5 py-2.5 text-center font-semibold text-sky-800">
                      {row.className}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-emerald-700 font-semibold">
                      {row.counts.H}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-orange-700 font-semibold">
                      {row.counts.T}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-amber-700 font-semibold">
                      {row.counts.S}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-sky-700 font-semibold">
                      {row.counts.I}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-rose-700 font-semibold">
                      {row.counts.A}
                    </td>
                    <td className="px-3.5 py-2.5 text-center font-semibold text-slate-800">
                      {row.totalRecorded}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-900">
                      {formatAttendancePercentage(row.attendancePercent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Detail Sesi Harian pada Periode Terpilih */}
      {reportData.dailySessions.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs print:hidden">
          <h3 className="text-sm font-bold text-slate-900">
            Rincian Sesi Presensi Harian pada Periode Ini
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Hanya tanggal yang memiliki sesi presensi yang tercatat pada tabel
            ini. Hari libur dan tanggal tanpa sesi tidak dihitung sebagai Alpa.
          </p>

          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Kelas</th>
                  <th className="px-3 py-2.5">Petugas</th>
                  <th className="px-3 py-2.5">Status Sesi</th>
                  <th className="px-2 py-2.5 text-center">H</th>
                  <th className="px-2 py-2.5 text-center">T</th>
                  <th className="px-2 py-2.5 text-center">S</th>
                  <th className="px-2 py-2.5 text-center">I</th>
                  <th className="px-2 py-2.5 text-center">A</th>
                  <th className="px-3 py-2.5 text-right">% Hadir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {reportData.dailySessions.map((ses) => (
                  <tr key={ses.sessionId}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      {ses.attendanceDate}
                    </td>
                    <td className="px-3 py-2 font-semibold">{ses.className}</td>
                    <td className="px-3 py-2 text-slate-700">
                      {ses.takenByName}
                      {ses.isSubstitute ? ' (Pengganti)' : ''}
                    </td>
                    <td className="px-3 py-2">
                      {ses.sessionStatus === 'finalized' ? 'Final' : 'Draft'}
                    </td>
                    <td className="px-2 py-2 text-center">{ses.counts.H}</td>
                    <td className="px-2 py-2 text-center">{ses.counts.T}</td>
                    <td className="px-2 py-2 text-center">{ses.counts.S}</td>
                    <td className="px-2 py-2 text-center">{ses.counts.I}</td>
                    <td className="px-2 py-2 text-center">{ses.counts.A}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {formatAttendancePercentage(ses.attendancePercent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

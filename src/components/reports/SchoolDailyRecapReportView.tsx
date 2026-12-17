'use client';

import {
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useMemo, useState, useTransition } from 'react';
import { ReportPrintKop } from '@/components/reports/ReportPrintKop';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  INDONESIAN_MONTHS,
  formatAttendancePercentage,
} from '@/lib/reports/attendance-aggregation';
import {
  exportSchoolDailyToExcel,
  exportSchoolDailyToPdf,
} from '@/lib/reports/export-subject-reports';
import type {
  ReportAcademicYearOption,
  ReportClassOption,
} from '@/lib/reports/report-queries';
import { DAILY_SCHOOL_STATUS_META } from '@/lib/reports/subject-aggregation';
import type { SchoolDailyPeriodReportData } from '@/lib/reports/subject-report-queries';
import { cn } from '@/lib/utils/cn';

interface SchoolDailyRecapReportViewProps {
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
  selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester';
  selectedDate: string;
  isSingleDayMode: boolean;
  printedAtLabel: string;
  printedByName: string;
  reportData: SchoolDailyPeriodReportData;
}

export function SchoolDailyRecapReportView({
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
  selectedDate,
  isSingleDayMode,
  printedAtLabel,
  printedByName,
  reportData,
}: SchoolDailyRecapReportViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(
    null
  );
  const [exporting, setExporting] = useState(false);

  const activeClass =
    selectedClassId === 'ALL'
      ? null
      : classes.find((c) => c.id === selectedClassId) ?? null;

  const classLabel =
    selectedClassId === 'ALL'
      ? 'Semua Kelas dalam Hak Akses'
      : `Kelas ${activeClass?.class_name ?? '—'}`;
  const homeroomTeacherName =
    activeClass?.homeroom_teacher_name ?? 'Seluruh Wali Kelas';

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reportData.rows;
    return reportData.rows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.nis.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
    );
  }, [reportData.rows, searchQuery]);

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

  async function handleExportExcel() {
    setExporting(true);
    try {
      await exportSchoolDailyToExcel(
        {
          title,
          periodLabel,
          academicYearName,
          classLabel,
          homeroomTeacherName,
          printedAtLabel,
          printedByName,
          isSingleDayMode,
          evaluatedDateCount: reportData.evaluatedDateCount,
          totals: reportData.totals,
        },
        filteredRows
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleExportPdf() {
    setExporting(true);
    try {
      await exportSchoolDailyToPdf(
        {
          title,
          periodLabel,
          academicYearName,
          classLabel,
          homeroomTeacherName,
          printedAtLabel,
          printedByName,
          isSingleDayMode,
          evaluatedDateCount: reportData.evaluatedDateCount,
          totals: reportData.totals,
        },
        filteredRows
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <ReportPrintKop reportTitle={title} />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            {title}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || filteredRows.length === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Unduh Excel
          </button>
          <button
            type="button"
            disabled={exporting || filteredRows.length === 0}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50 sm:text-sm"
          >
            <FileText className="h-4 w-4" />
            Unduh PDF
          </button>
          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:text-sm"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* Filters */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 print:hidden">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Periode Laporan
            </label>
            <select
              value={selectedRangeType}
              disabled={isPending}
              onChange={(e) => updateQuery({ jenis: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="daily">Harian (1 Hari)</option>
              <option value="weekly">Mingguan (Senin–Jumat)</option>
              <option value="monthly">Bulanan</option>
              <option value="semester">Semester</option>
            </select>
          </div>

          {selectedRangeType === 'daily' || selectedRangeType === 'weekly' ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                {selectedRangeType === 'daily' ? 'Tanggal' : 'Acuan Minggu'}
              </label>
              <input
                type="date"
                value={selectedDate}
                disabled={isPending}
                onChange={(e) => updateQuery({ tanggal: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          ) : null}

          {selectedRangeType === 'monthly' ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Bulan &amp; Tahun
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  value={selectedMonth}
                  disabled={isPending}
                  onChange={(e) => updateQuery({ bulan: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
                >
                  {INDONESIAN_MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={selectedCalYear}
                  min={2020}
                  max={2100}
                  onChange={(e) => updateQuery({ tahunKal: e.target.value })}
                  className="w-24 rounded-xl border border-slate-200 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
          ) : null}

          {selectedRangeType === 'semester' ? (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Tahun &amp; Semester
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  value={selectedYearId}
                  disabled={isPending}
                  onChange={(e) => updateQuery({ tahun: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
                >
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.year_name}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedSemester}
                  disabled={isPending}
                  onChange={(e) => updateQuery({ semester: e.target.value })}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="ganjil">Ganjil</option>
                  <option value="genap">Genap</option>
                </select>
              </div>
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Kelas
            </label>
            <select
              value={selectedClassId}
              disabled={isPending}
              onChange={(e) => updateQuery({ kelas: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              {classes.length > 1 ? (
                <option value="ALL">Semua Kelas</option>
              ) : null}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.class_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Cari Siswa
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nama atau NIS..."
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Ringkasan Resmi Sekolah (Memisahkan Jumlah Hari vs Jumlah JP) */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-slate-500">
            Hari Efektif Tercatat
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {reportData.evaluatedDateCount} hari
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-emerald-700">
            Hadir (Hari)
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-900">
            {reportData.totals.hadirDays}
          </p>
        </div>
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-orange-700">
            Terlambat (Hari)
          </p>
          <p className="mt-1 text-xl font-bold text-orange-900">
            {reportData.totals.terlambatDays}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-amber-700">
            Sakit (Hari)
          </p>
          <p className="mt-1 text-xl font-bold text-amber-900">
            {reportData.totals.sakitDays}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-sky-700">
            Izin (Hari)
          </p>
          <p className="mt-1 text-xl font-bold text-sky-900">
            {reportData.totals.izinDays}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-rose-700">
            Alpa (Hari)
          </p>
          <p className="mt-1 text-xl font-bold text-rose-900">
            {reportData.totals.alpaDays}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase text-indigo-700">
            % Harian Resmi
          </p>
          <p className="mt-1 text-xl font-bold text-indigo-900">
            {formatAttendancePercentage(reportData.totals.attendancePercent)}
          </p>
        </div>
      </section>

      <div className="rounded-2xl border border-sky-200 bg-sky-50/60 px-4 py-3 text-xs text-sky-900">
        <strong>Aturan Perhitungan Resmi Sekolah:</strong> Perhitungan{' '}
        <strong>Jumlah Hari Kehadiran</strong> dipisahkan dari{' '}
        <strong>Jumlah Jam Pelajaran (JP)</strong>. Status harian hanya
        ditetapkan bila seluruh jam pelajaran wajib hari tersebut sudah{' '}
        <strong>Final</strong> (jadwal dibatalkan/jam kosong oleh Guru Piket
        tidak dihitung Alpa). Siswa yang hadir sebagian jam tetap dicatat hadir
        beserta rincian mapelnya.
      </div>

      {filteredRows.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Belum ada data rekap harian sekolah"
          description="Pastikan jadwal pelajaran dan sesi presensi per mata pelajaran sudah tercatat pada periode ini."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Siswa
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-500">
                    Kelas
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-500">
                    JP Jadwal
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-emerald-700">
                    JP H
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-orange-700">
                    JP T
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-amber-700">
                    JP S
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-sky-700">
                    JP I
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-rose-700">
                    JP A
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-600">
                    Belum Diabsen
                  </th>
                  {isSingleDayMode ? (
                    <th className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                      Status Harian
                    </th>
                  ) : (
                    <>
                      <th className="px-2 py-3 text-center text-xs font-semibold text-slate-700">
                        Hari (H/T/S/I/A)
                      </th>
                      <th className="px-2 py-3 text-center text-xs font-semibold text-slate-700">
                        Belum Final
                      </th>
                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                        % Hari
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRows.map((row) => {
                  const isExpanded = expandedStudentId === row.studentId;
                  const meta = row.latestDailyStatus
                    ? DAILY_SCHOOL_STATUS_META[row.latestDailyStatus]
                    : null;
                  return (
                    <Fragment key={row.studentId}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStudentId(
                                isExpanded ? null : row.studentId
                              )
                            }
                            className="flex items-start gap-1.5 text-left"
                          >
                            {row.latestSubjectTrace.length > 0 ? (
                              isExpanded ? (
                                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                              )
                            ) : null}
                            <div>
                              <div className="font-semibold text-slate-900">
                                {row.fullName}
                              </div>
                              <div className="font-mono text-xs text-slate-500">
                                NIS {row.nis}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="px-2 py-2.5 text-center font-semibold text-slate-700">
                          {row.className}
                        </td>
                        <td className="px-2 py-2.5 text-center font-semibold text-slate-800">
                          {row.scheduledJp}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-emerald-700">
                          {row.jpCounts.H}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-orange-700">
                          {row.jpCounts.T}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-amber-700">
                          {row.jpCounts.S}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-sky-700">
                          {row.jpCounts.I}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-rose-700">
                          {row.jpCounts.A}
                        </td>
                        <td className="px-2 py-2.5 text-center text-xs font-semibold text-slate-600">
                          {row.unmarkedJp}
                        </td>
                        {isSingleDayMode ? (
                          <td className="px-3 py-2.5 text-center">
                            {meta ? (
                              <div>
                                <span
                                  className={cn(
                                    'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold',
                                    meta.badgeClass
                                  )}
                                >
                                  {meta.label}
                                </span>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {row.latestStatusNote}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Tanpa Jadwal
                              </span>
                            )}
                          </td>
                        ) : (
                          <>
                            <td className="px-2 py-2.5 text-center font-mono text-xs font-bold text-slate-800">
                              {row.hadirDays}/{row.terlambatDays}/
                              {row.sakitDays}/{row.izinDays}/{row.alpaDays}
                            </td>
                            <td className="px-2 py-2.5 text-center text-xs font-semibold text-amber-700">
                              {row.belumFinalDays}
                            </td>
                            <td className="px-3 py-2.5 text-center font-bold text-slate-900">
                              {formatAttendancePercentage(
                                row.attendancePercent
                              )}
                            </td>
                          </>
                        )}
                      </tr>

                      {isExpanded && row.latestSubjectTrace.length > 0 ? (
                        <tr className="bg-slate-50/80">
                          <td
                            colSpan={isSingleDayMode ? 10 : 12}
                            className="px-4 py-3"
                          >
                            <p className="mb-2 text-xs font-bold text-slate-700">
                              Rincian Status Per Mata Pelajaran (Hari Terakhir
                              Tercatat):
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {row.latestSubjectTrace.map((tr) => (
                                <span
                                  key={tr.scheduleId}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs"
                                >
                                  <span className="font-bold text-slate-800">
                                    JP {tr.periodNumber} {tr.subjectCode}
                                  </span>
                                  <span className="text-slate-500">
                                    ({tr.teacherName}):
                                  </span>
                                  <strong className="text-slate-900">
                                    {tr.status ?? 'Belum Diabsen'}
                                  </strong>
                                  <span className="text-[10px] text-slate-400">
                                    [
                                    {tr.sessionStatus === 'finalized'
                                      ? 'Final'
                                      : tr.sessionStatus === 'draft'
                                        ? 'Draft'
                                        : 'Belum dibuka'}
                                    ]
                                  </span>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

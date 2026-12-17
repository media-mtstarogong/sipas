'use client';

import {
  BookOpenCheck,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { ReportPrintKop } from '@/components/reports/ReportPrintKop';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  INDONESIAN_MONTHS,
  formatAttendancePercentage,
} from '@/lib/reports/attendance-aggregation';
import { exportSubjectRecapToExcel, exportSubjectRecapToPdf } from '@/lib/reports/export-subject-reports';
import type {
  ReportAcademicYearOption,
  ReportClassOption,
} from '@/lib/reports/report-queries';
import type {
  SubjectFilterOption,
  SubjectPeriodReportData,
} from '@/lib/reports/subject-report-queries';
import { formatTimeShort } from '@/lib/utils/date';

interface SubjectRecapReportViewProps {
  title: string;
  subtitle: string;
  periodLabel: string;
  academicYearName: string;
  classes: ReportClassOption[];
  subjects: SubjectFilterOption[];
  academicYears: ReportAcademicYearOption[];
  selectedClassId: string;
  selectedSubjectId: string;
  selectedYearId: string;
  selectedMonth: number;
  selectedCalYear: number;
  selectedSemester: 'ganjil' | 'genap';
  selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester';
  selectedDate: string;
  printedAtLabel: string;
  printedByName: string;
  reportData: SubjectPeriodReportData;
}

export function SubjectRecapReportView({
  title,
  subtitle,
  periodLabel,
  academicYearName,
  classes,
  subjects,
  academicYears,
  selectedClassId,
  selectedSubjectId,
  selectedYearId,
  selectedMonth,
  selectedCalYear,
  selectedSemester,
  selectedRangeType,
  selectedDate,
  printedAtLabel,
  printedByName,
  reportData,
}: SubjectRecapReportViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'siswa' | 'sesi'>('siswa');
  const [exporting, setExporting] = useState(false);

  const classLabel =
    selectedClassId === 'ALL'
      ? 'Semua Kelas dalam Hak Akses'
      : `Kelas ${classes.find((c) => c.id === selectedClassId)?.class_name ?? '—'}`;

  const subjectLabel =
    selectedSubjectId === 'ALL'
      ? 'Semua Mata Pelajaran dalam Hak Akses'
      : subjects.find((s) => s.id === selectedSubjectId)?.subject_name ?? '—';

  const filteredStudentRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reportData.studentRows;
    return reportData.studentRows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.nis.toLowerCase().includes(q) ||
        r.subjectName.toLowerCase().includes(q) ||
        r.teacherName.toLowerCase().includes(q)
    );
  }, [reportData.studentRows, searchQuery]);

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
      await exportSubjectRecapToExcel(
        {
          title,
          periodLabel,
          academicYearName,
          classLabel,
          subjectLabel,
          printedAtLabel,
          printedByName,
          overallCounts: reportData.overallCounts,
          totalRecorded: reportData.totalRecorded,
          overallPercent: reportData.overallPercent,
        },
        filteredStudentRows,
        reportData.sessionDetails
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleExportPdf() {
    setExporting(true);
    try {
      await exportSubjectRecapToPdf(
        {
          title,
          periodLabel,
          academicYearName,
          classLabel,
          subjectLabel,
          printedAtLabel,
          printedByName,
          overallCounts: reportData.overallCounts,
          totalRecorded: reportData.totalRecorded,
          overallPercent: reportData.overallPercent,
        },
        filteredStudentRows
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
            disabled={exporting || filteredStudentRows.length === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Unduh Excel
          </button>
          <button
            type="button"
            disabled={exporting || filteredStudentRows.length === 0}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50 sm:text-sm"
          >
            <FileText className="h-4 w-4" />
            Unduh PDF
          </button>
          <button
            type="button"
            disabled={filteredStudentRows.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:text-sm"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 print:hidden">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Periode
            </label>
            <select
              value={selectedRangeType}
              disabled={isPending}
              onChange={(e) => updateQuery({ jenis: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="daily">Harian</option>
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
              Mata Pelajaran
            </label>
            <select
              value={selectedSubjectId}
              disabled={isPending}
              onChange={(e) => updateQuery({ mapel: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">Semua Mata Pelajaran</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.subject_code} — {sub.subject_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Cari Siswa / Mapel
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nama, NIS, mapel..."
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Summary Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-slate-500">
            Total Sesi JP
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {reportData.totalSessionCount}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-emerald-700">
            Hadir (H)
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-900">
            {reportData.overallCounts.H}
          </p>
        </div>
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-orange-700">
            Terlambat (T)
          </p>
          <p className="mt-1 text-xl font-bold text-orange-900">
            {reportData.overallCounts.T}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-amber-700">
            Sakit (S)
          </p>
          <p className="mt-1 text-xl font-bold text-amber-900">
            {reportData.overallCounts.S}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-sky-700">
            Izin (I)
          </p>
          <p className="mt-1 text-xl font-bold text-sky-900">
            {reportData.overallCounts.I}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-rose-700">
            Alpa (A)
          </p>
          <p className="mt-1 text-xl font-bold text-rose-900">
            {reportData.overallCounts.A}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase text-indigo-700">
            % Kehadiran
          </p>
          <p className="mt-1 text-xl font-bold text-indigo-900">
            {formatAttendancePercentage(reportData.overallPercent)}
          </p>
        </div>
      </section>

      {/* Switch Tabs */}
      <div className="flex gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('siswa')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'siswa'
              ? 'bg-[#0f294a] text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          Rekap per Siswa &amp; Mapel ({filteredStudentRows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sesi')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'sesi'
              ? 'bg-[#0f294a] text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          Rincian Tanggal &amp; Jam Pelajaran ({reportData.sessionDetails.length})
        </button>
      </div>

      {activeTab === 'siswa' ? (
        filteredStudentRows.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title="Belum ada data rekap mata pelajaran"
            description="Belum terdapat sesi presensi mata pelajaran pada periode dan filter yang dipilih."
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      No
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      NIS
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      Nama Siswa
                    </th>
                    <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500">
                      Kelas
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      Mata Pelajaran &amp; Guru
                    </th>
                    <th className="px-2 py-3 text-center text-xs font-semibold text-emerald-700">
                      H
                    </th>
                    <th className="px-2 py-3 text-center text-xs font-semibold text-orange-700">
                      T
                    </th>
                    <th className="px-2 py-3 text-center text-xs font-semibold text-amber-700">
                      S
                    </th>
                    <th className="px-2 py-3 text-center text-xs font-semibold text-sky-700">
                      I
                    </th>
                    <th className="px-2 py-3 text-center text-xs font-semibold text-rose-700">
                      A
                    </th>
                    <th className="px-3 py-3 text-center text-xs font-semibold text-slate-600">
                      Total
                    </th>
                    <th className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                      % Hadir
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredStudentRows.map((row, idx) => (
                    <tr
                      key={`${row.studentId}-${row.subjectCode}-${row.teacherName}`}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-3 py-2.5 text-xs text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                        {row.nis}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {row.fullName}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-slate-700">
                        {row.className}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {row.subjectName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.teacherName}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold text-emerald-700">
                        {row.counts.H}
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold text-orange-700">
                        {row.counts.T}
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold text-amber-700">
                        {row.counts.S}
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold text-sky-700">
                        {row.counts.I}
                      </td>
                      <td className="px-2 py-2.5 text-center font-bold text-rose-700">
                        {row.counts.A}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-slate-700">
                        {row.totalRecorded}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-slate-900">
                        {formatAttendancePercentage(row.attendancePercent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Tanggal &amp; JP
                  </th>
                  <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500">
                    Kelas
                  </th>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Mata Pelajaran
                  </th>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Guru &amp; Pencatat
                  </th>
                  <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500">
                    H / T / S / I / A
                  </th>
                  <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {reportData.sessionDetails.map((s) => (
                  <tr key={s.sessionId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">
                        {s.attendanceDate}
                      </div>
                      <div className="text-xs text-slate-500">
                        JP ke-{s.periodNumber} ({formatTimeShort(s.startTime)}–
                        {formatTimeShort(s.endTime)})
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-slate-800">
                      {s.className}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">
                      {s.subjectName}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-xs font-semibold text-slate-800">
                        {s.teacherName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Dicatat: {s.takenByName}
                        {s.isSubstitute ? ' (Pengganti)' : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-xs font-semibold">
                      {s.counts.H} / {s.counts.T} / {s.counts.S} /{' '}
                      {s.counts.I} / {s.counts.A}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          s.sessionStatus === 'finalized'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {s.sessionStatus === 'finalized' ? 'Final' : 'Draft'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

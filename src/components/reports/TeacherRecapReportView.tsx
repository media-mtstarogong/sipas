'use client';

import {
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { ReportPrintKop } from '@/components/reports/ReportPrintKop';
import { EmptyState } from '@/components/ui/EmptyState';
import { TEACHER_MONITORING_STATUS_META } from '@/lib/auth/constants';
import {
  INDONESIAN_MONTHS,
  formatAttendancePercentage,
} from '@/lib/reports/attendance-aggregation';
import {
  exportTeacherReportToExcel,
  exportTeacherReportToPdf,
} from '@/lib/reports/export-teacher-reports';
import type {
  ReportAcademicYearOption,
  ReportClassOption,
} from '@/lib/reports/report-queries';
import type { TeacherMonitoringReportData } from '@/lib/reports/teacher-monitoring-report';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime } from '@/lib/utils/date';

interface TeacherRecapReportViewProps {
  title: string;
  subtitle: string;
  periodLabel: string;
  academicYearName: string;
  classes: ReportClassOption[];
  subjects: Array<{ id: string; subject_code: string; subject_name: string }>;
  teachers: Array<{ id: string; full_name: string }>;
  academicYears: ReportAcademicYearOption[];
  selectedClassId: string;
  selectedSubjectId: string;
  selectedTeacherId: string;
  selectedYearId: string;
  selectedMonth: number;
  selectedCalYear: number;
  selectedSemester: 'ganjil' | 'genap';
  selectedRangeType: 'daily' | 'weekly' | 'monthly' | 'semester';
  selectedDate: string;
  printedAtLabel: string;
  printedByName: string;
  reportData: TeacherMonitoringReportData;
}

type TeacherReportTab =
  | 'guru'
  | 'mapel'
  | 'terlambat'
  | 'tidakhadir'
  | 'pengganti'
  | 'kosong';

export function TeacherRecapReportView({
  title,
  subtitle,
  periodLabel,
  academicYearName,
  classes,
  subjects,
  teachers,
  academicYears,
  selectedClassId,
  selectedSubjectId,
  selectedTeacherId,
  selectedYearId,
  selectedMonth,
  selectedCalYear,
  selectedSemester,
  selectedRangeType,
  selectedDate,
  printedAtLabel,
  printedByName,
  reportData,
}: TeacherRecapReportViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<TeacherReportTab>('guru');
  const [searchQuery, setSearchQuery] = useState('');
  const [exporting, setExporting] = useState(false);

  const filteredTeachers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reportData.perTeacher;
    return reportData.perTeacher.filter((t) =>
      t.teacherName.toLowerCase().includes(q)
    );
  }, [reportData.perTeacher, searchQuery]);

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
      await exportTeacherReportToExcel(
        {
          title,
          periodLabel,
          academicYearName,
          printedAtLabel,
          printedByName,
        },
        reportData
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleExportPdf() {
    setExporting(true);
    try {
      await exportTeacherReportToPdf(
        {
          title,
          periodLabel,
          academicYearName,
          printedAtLabel,
          printedByName,
        },
        reportData
      );
    } finally {
      setExporting(false);
    }
  }

  const incidentRows =
    activeTab === 'terlambat'
      ? reportData.lateDetails
      : activeTab === 'tidakhadir'
        ? reportData.absentDetails
        : activeTab === 'pengganti'
          ? reportData.substituteDetails
          : reportData.emptyOrCanceledDetails;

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
            disabled={exporting || reportData.totalChecked === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Unduh Excel
          </button>
          <button
            type="button"
            disabled={exporting || reportData.totalChecked === 0}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50 sm:text-sm"
          >
            <FileText className="h-4 w-4" />
            Unduh PDF
          </button>
          <button
            type="button"
            disabled={reportData.totalChecked === 0}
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
              Guru
            </label>
            <select
              value={selectedTeacherId}
              disabled={isPending}
              onChange={(e) => updateQuery({ guru: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">Semua Guru</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Mata Pelajaran &amp; Kelas
            </label>
            <div className="mt-1.5 flex gap-2">
              <select
                value={selectedSubjectId}
                disabled={isPending}
                onChange={(e) => updateQuery({ mapel: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
              >
                <option value="ALL">Semua Mapel</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.subject_code} — {s.subject_name}
                  </option>
                ))}
              </select>
              <select
                value={selectedClassId}
                disabled={isPending}
                onChange={(e) => updateQuery({ kelas: e.target.value })}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
              >
                <option value="ALL">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.class_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Cari Nama Guru
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nama guru..."
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Ringkasan KPI Guru */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <p className="text-[11px] font-semibold uppercase text-slate-500">
            Total JP Diperiksa
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {reportData.totalChecked}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-emerald-700">
            Hadir
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-900">
            {reportData.overallCounts.hadir}
          </p>
        </div>
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-orange-700">
            Terlambat
          </p>
          <p className="mt-1 text-xl font-bold text-orange-900">
            {reportData.overallCounts.terlambat}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-rose-700">
            Tidak Hadir
          </p>
          <p className="mt-1 text-xl font-bold text-rose-900">
            {reportData.overallCounts.tidak_hadir}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-sky-700">
            Digantikan
          </p>
          <p className="mt-1 text-xl font-bold text-sky-900">
            {reportData.overallCounts.digantikan}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
          <p className="text-[11px] font-semibold uppercase text-amber-700">
            Jam Kosong
          </p>
          <p className="mt-1 text-xl font-bold text-amber-900">
            {reportData.overallCounts.kosong}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase text-indigo-700">
            % Hadir Guru
          </p>
          <p className="mt-1 text-xl font-bold text-indigo-900">
            {formatAttendancePercentage(reportData.overallAttendancePercent)}
          </p>
        </div>
      </section>

      {/* Tabs Sub-Laporan Guru */}
      <div className="flex flex-wrap gap-2 print:hidden">
        {(
          [
            { key: 'guru', label: `Per Guru (${filteredTeachers.length})` },
            {
              key: 'mapel',
              label: `Per Mapel (${reportData.perSubject.length})`,
            },
            {
              key: 'terlambat',
              label: `Keterlambatan (${reportData.lateDetails.length})`,
            },
            {
              key: 'tidakhadir',
              label: `Ketidakhadiran (${reportData.absentDetails.length})`,
            },
            {
              key: 'pengganti',
              label: `Guru Pengganti (${reportData.substituteDetails.length})`,
            },
            {
              key: 'kosong',
              label: `Kosong / Dibatalkan (${reportData.emptyOrCanceledDetails.length})`,
            },
          ] as Array<{ key: TeacherReportTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
              activeTab === tab.key
                ? 'border-[#0f294a] bg-[#0f294a] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {reportData.totalChecked === 0 ? (
        <EmptyState
          icon={FileBarChart2}
          title="Belum ada hasil pemeriksaan Guru Piket"
          description="Data rekap kehadiran guru akan otomatis muncul setelah Guru Piket mencatat pemeriksaan di menu Monitoring Kehadiran Guru."
        />
      ) : activeTab === 'guru' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    No
                  </th>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Nama Guru (Tertaut Akun)
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-emerald-700">
                    Hadir
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-orange-700">
                    Terlambat
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-rose-700">
                    Tidak Hadir
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-sky-700">
                    Digantikan
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-amber-700">
                    Kosong
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-600">
                    Dibatalkan
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-indigo-700">
                    Menggantikan
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-600">
                    Total JP
                  </th>
                  <th className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                    % Hadir
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredTeachers.map((t, idx) => (
                  <tr key={t.teacherId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {t.teacherName}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-emerald-700">
                      {t.counts.hadir}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-orange-700">
                      {t.counts.terlambat}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-rose-700">
                      {t.counts.tidak_hadir}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-sky-700">
                      {t.counts.digantikan}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-amber-700">
                      {t.counts.kosong}
                    </td>
                    <td className="px-2 py-2.5 text-center text-slate-600">
                      {t.counts.dibatalkan}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-indigo-700">
                      {t.substitutedOthersCount} JP
                    </td>
                    <td className="px-2 py-2.5 text-center font-semibold text-slate-800">
                      {t.totalChecked}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-slate-900">
                      {formatAttendancePercentage(t.attendancePercent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'mapel' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                    Mata Pelajaran
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-emerald-700">
                    Hadir
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-orange-700">
                    Terlambat
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-rose-700">
                    Tidak Hadir
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-sky-700">
                    Digantikan
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-amber-700">
                    Kosong
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-semibold text-slate-600">
                    Dibatalkan
                  </th>
                  <th className="px-3 py-3 text-center text-xs font-semibold text-slate-700">
                    Total JP
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {reportData.perSubject.map((s) => (
                  <tr key={s.subjectId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-slate-900">
                        {s.subjectName}
                      </span>{' '}
                      <span className="text-xs text-slate-500">
                        ({s.subjectCode})
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-emerald-700">
                      {s.counts.hadir}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-orange-700">
                      {s.counts.terlambat}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-rose-700">
                      {s.counts.tidak_hadir}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-sky-700">
                      {s.counts.digantikan}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold text-amber-700">
                      {s.counts.kosong}
                    </td>
                    <td className="px-2 py-2.5 text-center text-slate-600">
                      {s.counts.dibatalkan}
                    </td>
                    <td className="px-3 py-2.5 text-center font-semibold">
                      {s.totalChecked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {incidentRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Tidak ada catatan pada kategori ini untuk periode terpilih.
            </div>
          ) : (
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
                      Guru &amp; Mapel
                    </th>
                    <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500">
                      Status
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      Guru Pengganti &amp; Keterangan
                    </th>
                    <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500">
                      Pemeriksa
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {incidentRows.map((d) => {
                    const meta = TEACHER_MONITORING_STATUS_META[d.status];
                    return (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {d.monitoringDate}
                          </div>
                          <div className="text-xs text-slate-500">
                            JP ke-{d.periodNumber}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-bold text-slate-800">
                          {d.className}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {d.scheduledTeacherName}
                          </div>
                          <div className="text-xs text-slate-600">
                            {d.subjectName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold',
                              meta.badgeClass
                            )}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {d.substituteTeacherName ? (
                            <p className="font-semibold text-sky-900">
                              Pengganti: {d.substituteTeacherName}
                            </p>
                          ) : null}
                          <p className="text-slate-600">{d.notes || '—'}</p>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          <div className="font-semibold text-slate-800">
                            {d.checkedByName}
                          </div>
                          <div>{formatJakartaDateTime(d.checkedAt)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

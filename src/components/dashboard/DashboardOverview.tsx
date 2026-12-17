import {
  BarChart3,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Lock,
  School,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { ATTENDANCE_STATUS_META, ROLE_LABELS } from '@/lib/auth/constants';
import { formatAttendancePercentage } from '@/lib/reports/attendance-aggregation';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime } from '@/lib/utils/date';
import type { AttendanceStatus, SessionStatus, UserRole } from '@/types/database';
import { StatCard } from './StatCard';

export interface ClassDailySummaryItem {
  classId: string;
  className: string;
  grade: number;
  activeStudents: number;
  unmarkedCount: number;
  sessionStatus: SessionStatus | 'none';
  takenByName: string | null;
  isSubstitute: boolean;
  sessionTimeIso: string | null;
  counts: Record<AttendanceStatus, number>;
  attendancePercent: number | null;
}

export interface HomeroomDashboardDetail {
  classId: string;
  className: string;
  teacherName: string;
  totalActiveStudents: number;
  unmarkedCount: number;
  sessionStatus: SessionStatus | 'none';
  takenByName: string | null;
  isSubstitute: boolean;
  substituteReason: string | null;
  sessionTimeIso: string | null;
  counts: Record<AttendanceStatus, number>;
  attendancePercent: number | null;
  students: Array<{
    id: string;
    nis: string;
    fullName: string;
    status: AttendanceStatus | null;
    notes: string;
  }>;
}

export interface MyTodayScheduleDashboardItem {
  scheduleId: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  isLiveNow: boolean;
  sessionStatus: SessionStatus | 'none';
}

export interface PiketDashboardSummary {
  totalSchedules: number;
  checked: number;
  unchecked: number;
  hadir: number;
  terlambat: number;
  tidakHadir: number;
  digantikan: number;
  kosong: number;
  dibatalkan: number;
  canMonitorToday: boolean;
}

export interface DashboardSummaryData {
  totalStudents: number;
  activeStudents: number;
  totalClasses: number;
  attendanceRatePercent: number | null;
  todayCounts: Record<AttendanceStatus, number>;
  todayUnmarkedCount: number;
  todaySubjectSessionsCount?: number;
  classSummaries: ClassDailySummaryItem[];
  homeroomDetails: HomeroomDashboardDetail[];
  teachingClasses: Array<{ id: string; className: string }>;
  myTodaySchedules?: MyTodayScheduleDashboardItem[];
  piketSummary?: PiketDashboardSummary | null;
  isGuruPiket?: boolean;
}

interface DashboardOverviewProps {
  userName: string;
  role: UserRole;
  todayIso: string;
  todayLabel: string;
  isSupabaseConfigured: boolean;
  summary: DashboardSummaryData;
}

const STATUS_ORDER: AttendanceStatus[] = ['H', 'T', 'S', 'I', 'A'];

export function DashboardOverview({
  userName,
  role,
  todayIso,
  todayLabel,
  isSupabaseConfigured,
  summary,
}: DashboardOverviewProps) {
  const canTakeAnyAttendance =
    role === 'admin' ||
    summary.teachingClasses.length > 0 ||
    (summary.myTodaySchedules?.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f294a] via-[#153661] to-[#1e3a8a] p-6 text-white shadow-sm sm:p-7">
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-sky-100 ring-1 ring-white/15">
              <CalendarClock className="h-3.5 w-3.5 text-emerald-300" />
              <span>{todayLabel} (WIB)</span>
            </div>
            <h1 className="mt-3 text-xl font-bold tracking-tight sm:text-2xl">
              Selamat datang, {userName}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-sky-100/85">
              Peran utama:{' '}
              <span className="font-semibold text-white">
                {ROLE_LABELS[role]}
              </span>
              {summary.homeroomDetails.length > 0
                ? ` • Wali Kelas ${summary.homeroomDetails.map((h) => h.className).join(', ')}`
                : ''}
              {(summary.myTodaySchedules?.length ?? 0) > 0
                ? ` • ${summary.myTodaySchedules!.length} Jam Mengajar Hari Ini`
                : summary.teachingClasses.length > 0
                  ? ` • Guru (${summary.teachingClasses.map((t) => t.className).join(', ')})`
                  : ''}
              {summary.isGuruPiket && role !== 'piket' ? ' • Guru Piket' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {canTakeAnyAttendance ? (
              <Link
                href="/absensi"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-600"
              >
                <ClipboardCheck className="h-4 w-4" />
                Presensi Per Mapel
              </Link>
            ) : null}
            {summary.piketSummary ? (
              <Link
                href="/monitoring-guru"
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-600"
              >
                <UserCheck className="h-4 w-4" />
                Monitoring Guru
              </Link>
            ) : null}
            <Link
              href={role === 'piket' ? '/laporan/guru' : '/laporan/mapel'}
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
            >
              <Download className="h-4 w-4" />
              {role === 'piket' ? 'Rekap Guru' : 'Rekap Mapel'}
            </Link>
          </div>
        </div>
      </section>

      {!isSupabaseConfigured ? (
        <Alert variant="info" title="Konfigurasi Supabase Belum Terisi">
          Lengkapi `.env.local` agar Dashboard menampilkan data riil dari
          Supabase.
        </Alert>
      ) : null}

      {/* Jadwal Mengajar Hari Ini (Guru Mapel / Admin) */}
      {(summary.myTodaySchedules?.length ?? 0) > 0 ? (
        <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Jadwal Mengajar Anda Hari Ini
              </h2>
              <p className="text-xs text-slate-500">
                Klik &ldquo;Buka Presensi&rdquo; pada jam pelajaran yang
                berlangsung untuk memindai QR siswa.
              </p>
            </div>
            <Link
              href="/jadwal"
              className="text-xs font-semibold text-sky-700 hover:underline"
            >
              Lihat Semua Jadwal →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {summary.myTodaySchedules!.map((item) => (
              <div
                key={item.scheduleId}
                className={cn(
                  'flex flex-col justify-between rounded-xl border p-3.5',
                  item.isLiveNow
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-slate-200 bg-slate-50/50'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-[#0f294a] px-2 py-0.5 text-[11px] font-bold text-white">
                      Kelas {item.className} • JP {item.periodNumber}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {item.startTime.slice(0, 5)}–{item.endTime.slice(0, 5)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-bold text-slate-900">
                    {item.subjectName}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {item.sessionStatus === 'finalized'
                      ? 'Sesi Final'
                      : item.sessionStatus === 'draft'
                        ? 'Draft Terbuka'
                        : 'Belum Diabsen'}
                  </span>
                  <Link
                    href={`/absensi?tanggal=${todayIso}&jadwal=${item.scheduleId}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Buka Presensi
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Monitoring Kehadiran Guru Hari Ini (Guru Piket / Kepala / Admin) */}
      {summary.piketSummary ? (
        <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-200">
                Monitoring Guru Piket Hari Ini
              </span>
              <h2 className="mt-1.5 text-base font-bold text-slate-900">
                Status Kehadiran Guru di Kelas ({summary.piketSummary.checked}/
                {summary.piketSummary.totalSchedules} JP Diperiksa)
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/monitoring-guru"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                <UserCheck className="h-3.5 w-3.5" />
                {summary.piketSummary.canMonitorToday
                  ? 'Periksa Guru Sekarang'
                  : 'Lihat Monitoring'}
              </Link>
              <Link
                href="/laporan/guru"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Rekap Guru
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-[11px] text-slate-500">Belum Diperiksa</p>
              <p className="text-lg font-bold text-slate-900">
                {summary.piketSummary.unchecked}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
              <p className="text-[11px] text-emerald-700">Hadir</p>
              <p className="text-lg font-bold text-emerald-900">
                {summary.piketSummary.hadir}
              </p>
            </div>
            <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2">
              <p className="text-[11px] text-orange-700">Terlambat</p>
              <p className="text-lg font-bold text-orange-900">
                {summary.piketSummary.terlambat}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
              <p className="text-[11px] text-rose-700">Tidak Hadir</p>
              <p className="text-lg font-bold text-rose-900">
                {summary.piketSummary.tidakHadir}
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2">
              <p className="text-[11px] text-sky-700">Digantikan</p>
              <p className="text-lg font-bold text-sky-900">
                {summary.piketSummary.digantikan}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="text-[11px] text-amber-700">Jam Kosong</p>
              <p className="text-lg font-bold text-amber-900">
                {summary.piketSummary.kosong}
              </p>
            </div>
            <div className="rounded-xl border border-slate-300 bg-slate-100 px-3 py-2">
              <p className="text-[11px] text-slate-600">Dibatalkan</p>
              <p className="text-lg font-bold text-slate-800">
                {summary.piketSummary.dibatalkan}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Dashboard Khusus Wali Kelas (juga tampil bila akun guru merangkap wali kelas) */}
      {summary.homeroomDetails.map((homeroom) => (
        <section
          key={homeroom.classId}
          className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs sm:p-6"
        >
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                Dashboard Wali Kelas (Read-Only)
              </span>
              <h2 className="mt-2 text-lg font-bold text-slate-900">
                Kelas {homeroom.className} — Wali Kelas: {homeroom.teacherName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Tanggal: {todayLabel} ({todayIso})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/laporan/harian-sekolah?kelas=${homeroom.classId}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Rekap Harian Sekolah
              </Link>
              <Link
                href={`/laporan/mapel?kelas=${homeroom.classId}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Rekap Mapel
              </Link>
              <Link
                href={`/laporan?kelas=${homeroom.classId}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f294a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Excel / PDF
              </Link>
            </div>
          </div>

          {/* Info Sesi & Guru Pengabsen */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
            <div>
              <p className="text-slate-500">Guru yang Melakukan Presensi</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {homeroom.takenByName ?? 'Belum ada presensi hari ini'}
                {homeroom.isSubstitute ? ' (Guru Pengganti)' : ''}
              </p>
              {homeroom.isSubstitute && homeroom.substituteReason ? (
                <p className="mt-0.5 text-amber-800">
                  Keterangan: {homeroom.substituteReason}
                </p>
              ) : null}
            </div>
            <div>
              <p className="text-slate-500">Status Sesi Presensi</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {homeroom.sessionStatus === 'finalized' ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <Lock className="h-3.5 w-3.5" />
                    Final
                  </span>
                ) : homeroom.sessionStatus === 'draft' ? (
                  <span className="text-sky-700">Draft / Terbuka</span>
                ) : (
                  'Belum ada sesi hari ini'
                )}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Waktu Sesi Tercatat</p>
              <p className="mt-0.5 font-semibold text-slate-900">
                {homeroom.sessionTimeIso
                  ? formatJakartaDateTime(homeroom.sessionTimeIso)
                  : '—'}
              </p>
            </div>
          </div>

          {/* Ringkasan Angka Wali Kelas */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">
                Total Siswa
              </p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {homeroom.totalActiveStudents}
              </p>
            </div>
            {STATUS_ORDER.map((st) => (
              <div
                key={st}
                className={cn(
                  'rounded-xl border px-3 py-2.5',
                  ATTENDANCE_STATUS_META[st].bgClass
                )}
              >
                <p className="text-[11px] font-medium">
                  {ATTENDANCE_STATUS_META[st].label}
                </p>
                <p className="mt-1 text-lg font-bold">{homeroom.counts[st]}</p>
              </div>
            ))}
            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
              <p className="text-[11px] font-medium text-slate-500">
                Belum Diabsen
              </p>
              <p className="mt-1 text-lg font-bold text-slate-700">
                {homeroom.unmarkedCount}
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
              <p className="text-[11px] font-medium text-sky-800">Kehadiran</p>
              <p className="mt-1 text-lg font-bold text-sky-950">
                {formatAttendancePercentage(homeroom.attendancePercent)}
              </p>
            </div>
          </div>

          {/* Daftar Siswa & Status Hari Ini */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">No</th>
                  <th className="px-3.5 py-2.5">NIS</th>
                  <th className="px-3.5 py-2.5">Nama Siswa</th>
                  <th className="px-3.5 py-2.5">Status Hari Ini</th>
                  <th className="px-3.5 py-2.5">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {homeroom.students.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-slate-500"
                    >
                      Belum ada siswa aktif di kelas ini.
                    </td>
                  </tr>
                ) : (
                  homeroom.students.map((st, idx) => (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono font-semibold text-slate-900">
                        {st.nis}
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-slate-900">
                        {st.fullName}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {st.status ? (
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2 py-0.5 font-semibold',
                              ATTENDANCE_STATUS_META[st.status].bgClass
                            )}
                          >
                            {ATTENDANCE_STATUS_META[st.status].label} (
                            {st.status})
                          </span>
                        ) : (
                          <span className="italic text-slate-400">
                            Belum Diabsen
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600">
                        {st.notes || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {/* Main KPI Cards */}
      <section aria-label="Ringkasan statistik utama">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Total Siswa"
            value={summary.totalStudents}
            subtitle="Sesuai cakupan akses Anda"
            icon={Users}
            tone="navy"
          />
          <StatCard
            title="Siswa Aktif"
            value={summary.activeStudents}
            subtitle="Siswa aktif tercatat"
            icon={UserCheck}
            tone="emerald"
          />
          <StatCard
            title="Jumlah Kelas"
            value={summary.totalClasses}
            subtitle="Kelas dalam cakupan akses"
            icon={School}
            tone="sky"
          />
          <StatCard
            title="Kehadiran Hari Ini"
            value={formatAttendancePercentage(summary.attendanceRatePercent)}
            subtitle={`(H + T) / Total tercatat • ${todayIso}`}
            icon={CheckCircle2}
            tone="amber"
          />
        </div>
      </section>

      {/* Today Status Breakdown */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Rekap Status Presensi Hari Ini
            </h2>
            <p className="text-xs text-slate-500">
              Rincian kode status H, T, S, I, A serta siswa yang belum diabsen (
              {summary.todayUnmarkedCount} siswa).
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500">
            Zona waktu: Asia/Jakarta
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {STATUS_ORDER.map((status) => {
            const meta = ATTENDANCE_STATUS_META[status];
            return (
              <div
                key={status}
                className={cn(
                  'rounded-xl border px-4 py-3.5 transition',
                  meta.bgClass
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    {meta.label}
                  </span>
                  <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-xs font-bold">
                    {meta.shortLabel}
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold">
                  {summary.todayCounts[status]}
                </p>
              </div>
            );
          })}
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Aturan resmi: Hari libur, hari Minggu, dan tanggal tanpa sesi presensi
          tidak dihitung sebagai Alpa. Persentase kehadiran = (Hadir +
          Terlambat) / Total Sesi Presensi Tercatat × 100%.
        </p>
      </section>

      {/* Grafik Statistik + Ringkasan per Kelas */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Statistik Kehadiran per Kelas
              </h2>
              <p className="text-xs text-slate-500">
                Persentase kehadiran hari ini berdasarkan sesi tercatat
              </p>
            </div>
            <BarChart3 className="h-5 w-5 text-sky-700" />
          </div>

          {summary.classSummaries.every((c) => c.attendancePercent === null) ? (
            <EmptyState
              icon={BarChart3}
              title="Belum ada catatan presensi hari ini"
              description="Grafik persentase kehadiran per kelas akan tampil otomatis setelah guru jam pertama atau Admin mencatat presensi hari ini."
            />
          ) : (
            <div className="space-y-3.5">
              {summary.classSummaries.map((cls) => {
                const pct = cls.attendancePercent ?? 0;
                return (
                  <div key={cls.classId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">
                        Kelas {cls.className}
                      </span>
                      <span className="font-mono font-semibold text-slate-700">
                        {formatAttendancePercentage(cls.attendancePercent)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          cls.attendancePercent === null
                            ? 'bg-slate-200'
                            : pct >= 90
                              ? 'bg-emerald-500'
                              : pct >= 75
                                ? 'bg-sky-500'
                                : 'bg-amber-500'
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Ringkasan Presensi Hari Ini per Kelas
              </h2>
              <p className="text-xs text-slate-500">
                Status sesi, petugas pengabsen, dan jumlah H / T / S / I / A
              </p>
            </div>
            <BookOpenCheck className="h-5 w-5 text-emerald-700" />
          </div>

          {summary.classSummaries.length === 0 ? (
            <EmptyState
              icon={School}
              title="Belum ada data kelas dalam cakupan"
              description="Hubungi Administrator untuk penugasan kelas atau periksa data kelas pada menu Data Kelas."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-3 py-3">Kelas</th>
                    <th className="px-3 py-3">Siswa</th>
                    <th className="px-3 py-3">Status Sesi</th>
                    <th className="px-2 py-3 text-center">H</th>
                    <th className="px-2 py-3 text-center">T</th>
                    <th className="px-2 py-3 text-center">S</th>
                    <th className="px-2 py-3 text-center">I</th>
                    <th className="px-2 py-3 text-center">A</th>
                    <th className="px-3 py-3 text-right">% Hadir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {summary.classSummaries.map((item) => (
                    <tr key={item.classId} className="hover:bg-slate-50/80">
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        {item.className}
                        {item.takenByName ? (
                          <p className="text-[11px] font-normal text-slate-500">
                            {item.takenByName}
                            {item.isSubstitute ? ' (Pengganti)' : ''}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {item.activeStudents}
                      </td>
                      <td className="px-3 py-3 text-xs font-medium">
                        {item.sessionStatus === 'finalized' ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            Final
                          </span>
                        ) : item.sessionStatus === 'draft' ? (
                          <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-700">
                            Draft
                          </span>
                        ) : (
                          <span className="text-slate-400">Belum ada</span>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center">{item.counts.H}</td>
                      <td className="px-2 py-3 text-center">{item.counts.T}</td>
                      <td className="px-2 py-3 text-center">{item.counts.S}</td>
                      <td className="px-2 py-3 text-center">{item.counts.I}</td>
                      <td className="px-2 py-3 text-center">{item.counts.A}</td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-slate-800">
                        {formatAttendancePercentage(item.attendancePercent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

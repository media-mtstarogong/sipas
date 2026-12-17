'use client';

import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileBarChart2,
  Pencil,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { recordTeacherMonitoringAction } from '@/app/(protected)/monitoring-guru/actions';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import {
  SCHOOL_DAY_LABELS,
  TEACHER_MONITORING_STATUS_META,
} from '@/lib/auth/constants';
import { cn } from '@/lib/utils/cn';
import { formatJakartaDateTime, formatTimeShort } from '@/lib/utils/date';
import type { TeacherMonitoringStatus } from '@/types/database';

export interface MonitoringSlotRow {
  scheduleId: string;
  classId: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  scheduledTeacherId: string;
  scheduledTeacherName: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  isLiveNow: boolean;
  monitoringId: string | null;
  status: TeacherMonitoringStatus | null;
  substituteTeacherId: string | null;
  substituteTeacherName: string | null;
  notes: string;
  checkedByName: string | null;
  checkedAt: string | null;
}

export interface MonitoringLogItem {
  id: string;
  action: string;
  reason: string | null;
  changedByName: string;
  changedAt: string;
  teacherName: string;
  className: string;
  periodNumber: number;
  newStatusLabel: string;
}

interface StaffOption {
  id: string;
  full_name: string;
}

interface TeacherMonitoringBoardProps {
  selectedDate: string;
  selectedDayOfWeek: number;
  canWriteForDate: boolean;
  isReadOnlyPrincipal: boolean;
  todayPiketNames: string[];
  staffList: StaffOption[];
  slots: MonitoringSlotRow[];
  auditLogs: MonitoringLogItem[];
}

const ALL_STATUSES: TeacherMonitoringStatus[] = [
  'hadir',
  'terlambat',
  'tidak_hadir',
  'digantikan',
  'kosong',
  'dibatalkan',
];

type FilterKey = 'ALL' | 'UNCHECKED' | 'CHECKED' | TeacherMonitoringStatus;

export function TeacherMonitoringBoard({
  selectedDate,
  selectedDayOfWeek,
  canWriteForDate,
  isReadOnlyPrincipal,
  todayPiketNames,
  staffList,
  slots,
  auditLogs,
}: TeacherMonitoringBoardProps) {
  const router = useRouter();
  const [isNavPending, startNavTransition] = useTransition();

  const [filterStatus, setFilterStatus] = useState<FilterKey>('ALL');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  // Modal pencatatan / koreksi
  const [activeSlot, setActiveSlot] = useState<MonitoringSlotRow | null>(null);
  const [modalStatus, setModalStatus] =
    useState<TeacherMonitoringStatus>('hadir');
  const [modalSubstituteId, setModalSubstituteId] = useState<string>('');
  const [modalNotes, setModalNotes] = useState('');
  const [modalReason, setModalReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const classOptions = useMemo(
    () =>
      Array.from(new Set(slots.map((s) => s.className))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [slots]
  );

  const stats = useMemo(() => {
    const res = {
      total: slots.length,
      checked: 0,
      unchecked: 0,
      hadir: 0,
      terlambat: 0,
      tidak_hadir: 0,
      digantikan: 0,
      kosong: 0,
      dibatalkan: 0,
    };
    for (const s of slots) {
      if (!s.status) res.unchecked += 1;
      else {
        res.checked += 1;
        res[s.status] += 1;
      }
    }
    return res;
  }, [slots]);

  const filteredSlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return slots.filter((s) => {
      if (filterStatus === 'UNCHECKED' && s.status !== null) return false;
      if (filterStatus === 'CHECKED' && s.status === null) return false;
      if (
        filterStatus !== 'ALL' &&
        filterStatus !== 'UNCHECKED' &&
        filterStatus !== 'CHECKED' &&
        s.status !== filterStatus
      ) {
        return false;
      }
      if (selectedClass !== 'ALL' && s.className !== selectedClass) return false;
      if (!q) return true;
      return (
        s.scheduledTeacherName.toLowerCase().includes(q) ||
        s.subjectName.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        (s.substituteTeacherName ?? '').toLowerCase().includes(q)
      );
    });
  }, [slots, filterStatus, selectedClass, searchQuery]);

  function changeDate(nextDate: string) {
    startNavTransition(() => {
      router.push(`/monitoring-guru?tanggal=${nextDate}`);
    });
  }

  function openModal(slot: MonitoringSlotRow) {
    setActiveSlot(slot);
    setModalStatus(slot.status ?? 'hadir');
    setModalSubstituteId(slot.substituteTeacherId ?? '');
    setModalNotes(slot.notes);
    setModalReason('');
  }

  async function handleSaveMonitoring() {
    if (!activeSlot) return;
    const isCorrection = Boolean(activeSlot.monitoringId);
    setSubmitting(true);
    setFeedback(null);
    const res = await recordTeacherMonitoringAction({
      scheduleId: activeSlot.scheduleId,
      monitoringDate: selectedDate,
      status: modalStatus,
      substituteTeacherId:
        modalStatus === 'digantikan' ? modalSubstituteId : null,
      notes: modalNotes,
      reason: modalReason,
      isCorrection,
    });
    setSubmitting(false);
    if (res.ok) {
      setActiveSlot(null);
      setFeedback({ variant: 'success', message: res.message });
      router.refresh();
    } else {
      setFeedback({ variant: 'error', message: res.message });
    }
  }

  const isWeekend = selectedDayOfWeek === 6 || selectedDayOfWeek === 7;
  const availableSubstitutes = activeSlot
    ? staffList.filter((st) => st.id !== activeSlot.scheduledTeacherId)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Monitoring Kehadiran Guru (Guru Piket)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pemeriksaan langsung keberadaan guru pengampu di kelas setiap jam
            pelajaran oleh Guru Piket bertugas.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/laporan/guru"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a]"
          >
            <FileBarChart2 className="h-4 w-4" />
            Lihat Rekap Kehadiran Guru
          </Link>
        </div>
      </div>

      {/* Info Piket & Filter Tanggal */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tanggal Pemeriksaan ({SCHOOL_DAY_LABELS[selectedDayOfWeek] ?? '-'}
              )
            </label>
            <div className="relative mt-1.5">
              <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                disabled={isNavPending}
                onChange={(e) => {
                  if (e.target.value) changeDate(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm font-medium"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Kelas
            </label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">Semua Kelas</option>
              {classOptions.map((c) => (
                <option key={c} value={c}>
                  Kelas {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Cari Guru / Mapel
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nama guru atau mapel..."
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-amber-600" />
            <span>
              Guru Piket Hari {SCHOOL_DAY_LABELS[selectedDayOfWeek]}:{' '}
              <strong>
                {todayPiketNames.length > 0
                  ? todayPiketNames.join(', ')
                  : 'Belum dijadwalkan khusus'}
              </strong>
            </span>
          </div>
          {isReadOnlyPrincipal ? (
            <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800">
              Mode Pantau Kepala Madrasah (Baca Saja)
            </span>
          ) : !canWriteForDate ? (
            <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
              Anda tidak terjadwal piket pada tanggal ini (Baca Saja)
            </span>
          ) : (
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
              Petugas Pemeriksa Aktif
            </span>
          )}
        </div>
      </section>

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      {/* Ringkasan Statistik Cepat (Clickable Filter Tabs) */}
      <section className="flex flex-wrap gap-2">
        {(
          [
            { key: 'ALL', label: `Semua Jadwal (${stats.total})` },
            { key: 'UNCHECKED', label: `Belum Diperiksa (${stats.unchecked})` },
            { key: 'CHECKED', label: `Sudah Diperiksa (${stats.checked})` },
            { key: 'hadir', label: `Hadir (${stats.hadir})` },
            { key: 'terlambat', label: `Terlambat (${stats.terlambat})` },
            {
              key: 'tidak_hadir',
              label: `Tidak Hadir (${stats.tidak_hadir})`,
            },
            { key: 'digantikan', label: `Digantikan (${stats.digantikan})` },
            { key: 'kosong', label: `Jam Kosong (${stats.kosong})` },
            { key: 'dibatalkan', label: `Dibatalkan (${stats.dibatalkan})` },
          ] as Array<{ key: FilterKey; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterStatus(tab.key)}
            className={cn(
              'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
              filterStatus === tab.key
                ? 'border-[#0f294a] bg-[#0f294a] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            )}
          >
            {tab.label}
          </button>
        ))}
      </section>

      {/* Daftar Pemeriksaan */}
      {isWeekend ? (
        <Alert variant="warning">
          Tanggal {selectedDate} adalah hari{' '}
          <strong>{SCHOOL_DAY_LABELS[selectedDayOfWeek]}</strong>. Monitoring
          jadwal mengajar berlangsung pada hari Senin–Jumat.
        </Alert>
      ) : filteredSlots.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title="Tidak ada jadwal guru pada filter ini"
          description="Pilih tanggal Senin–Jumat atau pastikan Jadwal Pelajaran sudah terisi oleh Admin."
        />
      ) : (
        <>
          {/* Mobile Cards (Dioptimalkan untuk Guru Piket berkeliling kelas dengan HP) */}
          <div className="space-y-3 lg:hidden">
            {filteredSlots.map((slot) => {
              const meta = slot.status
                ? TEACHER_MONITORING_STATUS_META[slot.status]
                : null;
              return (
                <div
                  key={slot.scheduleId}
                  className={cn(
                    'rounded-2xl border bg-white p-4 shadow-xs',
                    slot.isLiveNow
                      ? 'border-sky-300 ring-1 ring-sky-200'
                      : 'border-slate-200'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-lg bg-[#0f294a] px-2 py-0.5 text-xs font-bold text-white">
                        Kelas {slot.className}
                      </span>
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                        JP {slot.periodNumber} ({formatTimeShort(slot.startTime)}
                        –{formatTimeShort(slot.endTime)})
                      </span>
                      {slot.isLiveNow ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                          <Clock className="h-3 w-3" />
                          Jam Sekarang
                        </span>
                      ) : null}
                    </div>

                    {meta ? (
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
                          meta.badgeClass
                        )}
                      >
                        {meta.shortLabel}
                      </span>
                    ) : (
                      <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        Belum Diperiksa
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-sm font-bold text-slate-900">
                    {slot.scheduledTeacherName}
                  </p>
                  <p className="text-xs text-slate-600">
                    {slot.subjectName} ({slot.subjectCode})
                  </p>

                  {slot.substituteTeacherName ? (
                    <p className="mt-1 rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-900">
                      Digantikan oleh:{' '}
                      <strong>{slot.substituteTeacherName}</strong>
                    </p>
                  ) : null}

                  {slot.notes ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Catatan: {slot.notes}
                    </p>
                  ) : null}

                  {slot.checkedByName && slot.checkedAt ? (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Diperiksa oleh <strong>{slot.checkedByName}</strong> •{' '}
                      {formatJakartaDateTime(slot.checkedAt)}
                    </p>
                  ) : null}

                  {canWriteForDate ? (
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => openModal(slot)}
                        className={cn(
                          'inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold',
                          slot.status
                            ? 'border border-amber-200 bg-amber-50 text-amber-900'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        )}
                      >
                        {slot.status ? (
                          <>
                            <Pencil className="h-3.5 w-3.5" />
                            Koreksi Status Pemeriksaan
                          </>
                        ) : (
                          <>
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Catat Pemeriksaan Guru
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:block">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500">
                      Jam &amp; Kelas
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500">
                      Guru Terjadwal &amp; Mapel
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-semibold text-slate-500">
                      Status Pemeriksaan
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500">
                      Petugas &amp; Waktu Periksa
                    </th>
                    {canWriteForDate ? (
                      <th className="px-4 py-3 text-right text-xs font-semibold text-slate-500">
                        Aksi Piket
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredSlots.map((slot) => {
                    const meta = slot.status
                      ? TEACHER_MONITORING_STATUS_META[slot.status]
                      : null;
                    return (
                      <tr
                        key={slot.scheduleId}
                        className={cn(
                          'hover:bg-slate-50/70',
                          slot.isLiveNow && 'bg-sky-50/30'
                        )}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="rounded-lg bg-[#0f294a] px-2 py-0.5 text-xs font-bold text-white">
                              {slot.className}
                            </span>
                            <span className="font-semibold text-slate-900">
                              JP ke-{slot.periodNumber}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {formatTimeShort(slot.startTime)}–
                            {formatTimeShort(slot.endTime)} WIB
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">
                            {slot.scheduledTeacherName}
                          </div>
                          <div className="text-xs text-slate-600">
                            {slot.subjectName} ({slot.subjectCode})
                          </div>
                          {slot.substituteTeacherName ? (
                            <div className="mt-0.5 text-xs font-semibold text-sky-800">
                              Pengganti: {slot.substituteTeacherName}
                            </div>
                          ) : null}
                          {slot.notes ? (
                            <div className="mt-0.5 text-xs italic text-slate-500">
                              &ldquo;{slot.notes}&rdquo;
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-center">
                          {meta ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold',
                                meta.badgeClass
                              )}
                            >
                              <span
                                className={cn('h-2 w-2 rounded-full', meta.dotClass)}
                              />
                              {meta.label}
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                              Belum Diperiksa
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {slot.checkedByName && slot.checkedAt ? (
                            <>
                              <div className="font-semibold text-slate-800">
                                {slot.checkedByName}
                              </div>
                              <div>{formatJakartaDateTime(slot.checkedAt)}</div>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        {canWriteForDate ? (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openModal(slot)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold',
                                slot.status
                                  ? 'border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
                              )}
                            >
                              {slot.status ? (
                                <>
                                  <Pencil className="h-3.5 w-3.5" />
                                  Koreksi
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Catat
                                </>
                              )}
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Riwayat & Audit Log Pemeriksaan */}
      {auditLogs.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Riwayat &amp; Audit Log Pemeriksaan Guru
          </h2>
          <div className="space-y-2 text-xs">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-1 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 sm:flex-row sm:items-center"
              >
                <div>
                  <span className="font-bold text-slate-900">{log.action}</span>{' '}
                  • Kelas {log.className} (JP {log.periodNumber}) •{' '}
                  {log.teacherName} → <strong>{log.newStatusLabel}</strong>
                  {log.reason ? (
                    <span className="text-slate-600"> — {log.reason}</span>
                  ) : null}
                </div>
                <div className="text-slate-500">
                  {log.changedByName} • {formatJakartaDateTime(log.changedAt)}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Modal Pencatatan / Koreksi */}
      <Modal
        open={Boolean(activeSlot)}
        onClose={() => !submitting && setActiveSlot(null)}
        title={
          activeSlot?.monitoringId
            ? `Koreksi Kehadiran Guru — Kelas ${activeSlot?.className}`
            : `Catat Kehadiran Guru — Kelas ${activeSlot?.className}`
        }
      >
        {activeSlot ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              <p>
                <strong>{activeSlot.scheduledTeacherName}</strong> •{' '}
                {activeSlot.subjectName}
              </p>
              <p className="mt-0.5 text-slate-500">
                Tanggal {selectedDate} • JP ke-{activeSlot.periodNumber} (
                {formatTimeShort(activeSlot.startTime)}–
                {formatTimeShort(activeSlot.endTime)} WIB)
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Status Kehadiran Guru
              </label>
              <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ALL_STATUSES.map((st) => {
                  const meta = TEACHER_MONITORING_STATUS_META[st];
                  const selected = modalStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setModalStatus(st)}
                      className={cn(
                        'flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition',
                        selected
                          ? 'border-[#0f294a] bg-[#0f294a] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      <span
                        className={cn(
                          'h-2.5 w-2.5 rounded-full',
                          selected ? 'bg-emerald-300' : meta.dotClass
                        )}
                      />
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {modalStatus === 'digantikan' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Pilih Guru Pengganti (Otomatis mendapat akses presensi siswa)
                </label>
                <select
                  value={modalSubstituteId}
                  onChange={(e) => setModalSubstituteId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih guru pengganti --</option>
                  {availableSubstitutes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Keterangan Tambahan (Opsional)
              </label>
              <input
                type="text"
                value={modalNotes}
                onChange={(e) => setModalNotes(e.target.value)}
                placeholder="Contoh: Terlambat 10 menit, atau tugas piket diberikan..."
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            {activeSlot.monitoringId ? (
              <div>
                <label className="block text-xs font-semibold text-rose-700">
                  Alasan Koreksi Status (Wajib min. 3 karakter untuk audit log)
                </label>
                <textarea
                  rows={2}
                  value={modalReason}
                  onChange={(e) => setModalReason(e.target.value)}
                  placeholder="Contoh: Guru ternyata hadir terlambat setelah rapat..."
                  className="mt-1 w-full rounded-xl border border-rose-200 p-2.5 text-sm"
                />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setActiveSlot(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  submitting ||
                  (modalStatus === 'digantikan' && !modalSubstituteId) ||
                  (Boolean(activeSlot.monitoringId) &&
                    modalReason.trim().length < 3)
                }
                onClick={() => void handleSaveMonitoring()}
                className="rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Pemeriksaan'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

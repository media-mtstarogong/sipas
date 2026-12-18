'use client';

import {
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { ROLE_LABELS } from '@/lib/auth/constants';
import { downloadScheduleImportTemplate } from '@/lib/reports/schedule-excel';
import {
  DEFAULT_SCHEDULE_SETTINGS,
  type ScheduleSettingsView,
} from '@/lib/schedules/time-calculator';
import { cn } from '@/lib/utils/cn';
import {
  autoGuessScheduleColumnMapping,
  validateScheduleImportRows,
  type ExistingScheduleLookup,
  type ScheduleImportColumnMapping,
  type ScheduleImportDuplicateMode,
  type ScheduleLookupAcademicYear,
  type ScheduleLookupClass,
  type ScheduleLookupSubject,
  type ScheduleLookupTeacher,
} from '@/lib/validations/schedule-import';
import {
  MAX_IMPORT_FILE_BYTES,
  parseExcelBuffer,
  type ParsedExcelSheet,
} from '@/lib/validations/student-import';
import type { UserRole } from '@/types/database';

interface ScheduleImportWizardProps {
  academicYears: ScheduleLookupAcademicYear[];
  classes: ScheduleLookupClass[];
  subjects: ScheduleLookupSubject[];
  teachers: Array<ScheduleLookupTeacher & { role: UserRole }>;
  existingSchedules: ExistingScheduleLookup[];
  scheduleSettings?: ScheduleSettingsView;
}

export function ScheduleImportWizard({
  academicYears,
  classes,
  subjects,
  teachers,
  existingSchedules,
  scheduleSettings = DEFAULT_SCHEDULE_SETTINGS,
}: ScheduleImportWizardProps) {
  const router = useRouter();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedExcelSheet | null>(null);
  const [mapping, setMapping] = useState<ScheduleImportColumnMapping>({
    academic_year_name: '',
    day_name: '',
    jp_count: '',
    period_number: '',
    start_time: '',
    end_time: '',
    class_name: '',
    subject_code: '',
    subject_name: '',
    teacher_name: '',
    is_active: '',
  });
  const [duplicateMode, setDuplicateMode] =
    useState<ScheduleImportDuplicateMode>('update');
  const [autoCreateSubjects, setAutoCreateSubjects] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    updated: number;
    skipped: number;
    errors: number;
    createdSubjects: number;
  } | null>(null);

  const activeYearName =
    academicYears.find((y) => y.is_active)?.year_name ??
    academicYears[0]?.year_name ??
    '2026/2027';

  async function handleFileSelect(file: File | undefined) {
    setErrorMsg(null);
    setImportResult(null);
    if (!file) return;
    if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
      setErrorMsg('Ukuran file harus antara 1 byte s.d. 5 MB.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const sheet = parseExcelBuffer(buf);
      setSelectedFile(file);
      setParsed(sheet);
      setMapping(autoGuessScheduleColumnMapping(sheet.headers));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membaca file Excel.'
      );
    }
  }

  async function handleSheetChange(sheetName: string) {
    if (!selectedFile) return;
    try {
      const buf = await selectedFile.arrayBuffer();
      const sheet = parseExcelBuffer(buf, sheetName);
      setParsed(sheet);
      setMapping(autoGuessScheduleColumnMapping(sheet.headers));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal membaca worksheet.'
      );
    }
  }

  const validation = useMemo(() => {
    if (!parsed) return null;
    return validateScheduleImportRows({
      rows: parsed.rows,
      mapping,
      academicYears,
      classes,
      subjects,
      teachers,
      existingSchedules,
      duplicateMode,
      autoCreateSubjects,
      scheduleSettings,
    });
  }, [
    parsed,
    mapping,
    academicYears,
    classes,
    subjects,
    teachers,
    existingSchedules,
    duplicateMode,
    autoCreateSubjects,
    scheduleSettings,
  ]);

  async function handleSubmitImport() {
    if (!selectedFile || !parsed || !validation) return;
    if (validation.counts.insert + validation.counts.update === 0) {
      setErrorMsg('Tidak ada baris jadwal yang valid untuk disimpan.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('sheetName', parsed.selectedSheet);
      fd.append('duplicateMode', duplicateMode);
      fd.append('autoCreateSubjects', String(autoCreateSubjects));
      fd.append('mapping', JSON.stringify(mapping));

      const res = await fetch('/api/import-jadwal', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        inserted?: number;
        updated?: number;
        skipped?: number;
        errors?: number;
        createdSubjects?: number;
      };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error ?? 'Gagal mengimpor jadwal.');
        return;
      }

      setImportResult({
        inserted: json.inserted ?? 0,
        updated: json.updated ?? 0,
        skipped: json.skipped ?? 0,
        errors: json.errors ?? 0,
        createdSubjects: json.createdSubjects ?? 0,
      });
      router.refresh();
    } catch {
      setErrorMsg('Terjadi kesalahan jaringan saat mengimpor jadwal.');
    } finally {
      setSubmitting(false);
    }
  }

  const mappingFields: Array<{
    key: keyof ScheduleImportColumnMapping;
    label: string;
    required?: boolean;
  }> = [
    { key: 'day_name', label: 'Hari (Senin–Jumat)', required: true },
    { key: 'start_time', label: 'Jam Mulai (HH:MM)', required: true },
    { key: 'jp_count', label: 'Jumlah JP (1–12)', required: true },
    { key: 'end_time', label: 'Jam Selesai (Opsional/Otomatis)' },
    { key: 'class_name', label: 'Kelas (7A–9B)', required: true },
    { key: 'subject_name', label: 'Nama Mata Pelajaran', required: true },
    { key: 'subject_code', label: 'Kode Mapel (Opsional)' },
    { key: 'teacher_name', label: 'Nama Guru Pengampu', required: true },
    { key: 'academic_year_name', label: 'Tahun Pelajaran (Opsional)' },
    { key: 'is_active', label: 'Status Aktif (Opsional)' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/jadwal"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Jadwal Pelajaran
          </Link>
          <h1 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">
            Impor Jadwal Pelajaran dari Excel
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unggah jadwal mengajar per kelas dan hari menggunakan{' '}
            <strong>Jam Mulai</strong> dan <strong>Jumlah JP</strong> (saat ini
            1 JP = {scheduleSettings.jp_duration_minutes} menit). Jam selesai
            otomatis dihitung dan melewati waktu istirahat serta mencegah
            bentrok guru atau kelas.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadScheduleImportTemplate({
              activeYearName,
              academicYears,
              classes,
              subjects,
              teachers: teachers.map((t) => ({
                full_name: t.full_name,
                role: ROLE_LABELS[t.role],
              })),
              settings: scheduleSettings,
            })
          }
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Unduh Template Jadwal (.xlsx)
        </button>
      </div>

      {errorMsg ? <Alert variant="error">{errorMsg}</Alert> : null}

      {importResult ? (
        <Alert variant="success">
          Impor jadwal selesai: <strong>{importResult.inserted}</strong> jadwal
          baru ditambahkan, <strong>{importResult.updated}</strong> diperbarui,{' '}
          <strong>{importResult.createdSubjects}</strong> mata pelajaran baru
          dibuat otomatis, <strong>{importResult.skipped}</strong> dilewati, dan{' '}
          <strong>{importResult.errors}</strong> baris dilewati karena tidak valid.
        </Alert>
      ) : null}

      {/* Upload Box */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/40 px-4 py-8 text-center transition hover:border-sky-400">
          <Upload className="h-8 w-8 text-sky-700" />
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {selectedFile
              ? `File dipilih: ${selectedFile.name}`
              : 'Klik untuk memilih file Excel Jadwal (.xlsx / .xls)'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Gunakan Template Jadwal SIPAS agar kolom terdeteksi otomatis.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => void handleFileSelect(e.target.files?.[0])}
          />
        </label>
      </section>

      {parsed ? (
        <>
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">
                Pemetaan Kolom &amp; Opsi Impor
              </h2>
              {parsed.sheetNames.length > 1 ? (
                <select
                  value={parsed.selectedSheet}
                  onChange={(e) => void handleSheetChange(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold"
                >
                  {parsed.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      Sheet: {name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {mappingFields.map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-semibold text-slate-600">
                    {field.label}{' '}
                    {field.required ? (
                      <span className="text-rose-600">*</span>
                    ) : null}
                  </label>
                  <select
                    value={mapping[field.key]}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Tidak dipilih --</option>
                    {parsed.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">
                  Jika slot jadwal sudah ada:
                </span>
                <select
                  value={duplicateMode}
                  onChange={(e) =>
                    setDuplicateMode(
                      e.target.value === 'skip' ? 'skip' : 'update'
                    )
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                >
                  <option value="update">Perbarui Jadwal</option>
                  <option value="skip">Lewati (Skip)</option>
                </select>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoCreateSubjects}
                  onChange={(e) => setAutoCreateSubjects(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Buat mata pelajaran baru secara otomatis jika belum terdaftar
              </label>
            </div>
          </section>

          {validation ? (
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="rounded-lg bg-slate-100 px-3 py-1 text-slate-800">
                    Total: {validation.counts.total}
                  </span>
                  <span className="rounded-lg bg-emerald-50 px-3 py-1 text-emerald-800">
                    Baru: {validation.counts.insert}
                  </span>
                  <span className="rounded-lg bg-sky-50 px-3 py-1 text-sky-800">
                    Perbarui: {validation.counts.update}
                  </span>
                  <span className="rounded-lg bg-amber-50 px-3 py-1 text-amber-800">
                    Lewati: {validation.counts.skip}
                  </span>
                  <span className="rounded-lg bg-rose-50 px-3 py-1 text-rose-800">
                    Error: {validation.counts.error}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={
                    submitting ||
                    validation.counts.insert + validation.counts.update === 0
                  }
                  onClick={() => void handleSubmitImport()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting
                    ? 'Menyimpan ke Database...'
                    : `Impor ${validation.counts.insert + validation.counts.update} Jadwal Valid`}
                </button>
              </div>

              <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Baris
                      </th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Hari / JP
                      </th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Kelas
                      </th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Mata Pelajaran
                      </th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Guru
                      </th>
                      <th className="px-3 py-2 text-left font-semibold text-slate-600">
                        Status Validasi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.rows.slice(0, 120).map((r) => (
                      <tr
                        key={r.rowNumber}
                        className={cn(
                          r.status === 'error' && 'bg-rose-50/60',
                          r.status === 'update' && 'bg-sky-50/40'
                        )}
                      >
                        <td className="px-3 py-2 font-medium text-slate-600">
                          {r.rowNumber}
                        </td>
                        <td className="px-3 py-2">
                          {r.day_label} • {r.jp_count ?? '-'} JP (
                          {r.start_time ?? '--'}–{r.end_time ?? '--'})
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          {r.class_name}
                        </td>
                        <td className="px-3 py-2">
                          {r.subject_name}{' '}
                          {r.will_create_subject ? (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              +Mapel Baru
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">{r.teacher_name}</td>
                        <td className="px-3 py-2">
                          {r.status === 'error' ? (
                            <span className="font-semibold text-rose-700">
                              {r.errors.join(' ')}
                            </span>
                          ) : r.status === 'insert' ? (
                            <span className="font-semibold text-emerald-700">
                              Siap ditambah
                            </span>
                          ) : r.status === 'update' ? (
                            <span className="font-semibold text-sky-700">
                              Siap diperbarui
                            </span>
                          ) : (
                            <span className="font-semibold text-amber-700">
                              Dilewati (sudah ada)
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

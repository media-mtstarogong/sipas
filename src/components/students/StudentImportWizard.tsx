'use client';

import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { downloadStudentImportTemplate } from '@/lib/reports/student-template';
import { cn } from '@/lib/utils/cn';
import {
  MAX_IMPORT_FILE_BYTES,
  autoDetectColumnMapping,
  parseExcelBuffer,
  validateImportRows,
  type ClassLookupItem,
  type ExistingStudentLookup,
  type ImportColumnMapping,
  type ImportDuplicateMode,
  type ParsedExcelSheet,
  type ValidatedImportRow,
} from '@/lib/validations/student-import';

interface StudentImportWizardProps {
  classes: ClassLookupItem[];
  existingStudents: ExistingStudentLookup[];
}

interface ImportApiResponse {
  summary: {
    totalRows: number;
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
    failedCount: number;
  };
  runtimeErrors: Array<{ rowNumber: number; nis: string; message: string }>;
  rows: ValidatedImportRow[];
}

export function StudentImportWizard({
  classes,
  existingStudents,
}: StudentImportWizardProps) {
  const router = useRouter();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [parsedSheet, setParsedSheet] = useState<ParsedExcelSheet | null>(null);
  const [mapping, setMapping] = useState<ImportColumnMapping>({
    nis: '',
    nisn: '',
    full_name: '',
    gender: '',
    class_name: '',
  });
  const [duplicateMode, setDuplicateMode] =
    useState<ImportDuplicateMode>('update');
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'error'>(
    'all'
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportApiResponse | null>(
    null
  );

  const validation = useMemo(() => {
    if (!parsedSheet || !mapping.nis || !mapping.full_name || !mapping.class_name) {
      return null;
    }
    return validateImportRows({
      rows: parsedSheet.rows,
      mapping,
      classes,
      existingStudents,
      duplicateMode,
    });
  }, [parsedSheet, mapping, classes, existingStudents, duplicateMode]);

  const filteredPreviewRows = useMemo(() => {
    if (!validation) return [];
    if (previewFilter === 'error') {
      return validation.rows.filter((r) => r.status === 'error');
    }
    if (previewFilter === 'valid') {
      return validation.rows.filter(
        (r) => r.status === 'insert' || r.status === 'update'
      );
    }
    return validation.rows;
  }, [validation, previewFilter]);

  function handleDownloadTemplate() {
    downloadStudentImportTemplate(classes);
  }

  function handleDownloadValidationReport(rows: ValidatedImportRow[]) {
    const wb = XLSX.utils.book_new();
    const dataRows = rows.map((row) => ({
      Baris: row.rowNumber,
      NIS: row.nis,
      NISN: row.nisn ?? '',
      'Nama Siswa': row.full_name,
      JK: row.gender ?? '',
      Kelas: row.class_name,
      Status:
        row.status === 'insert'
          ? 'Valid (Baru)'
          : row.status === 'update'
            ? 'Valid (Perbarui)'
            : row.status === 'skip'
              ? 'Dilewati'
              : 'Bermasalah',
      Keterangan: row.errors.join('; ') || 'Siap diimpor',
    }));

    const ws = XLSX.utils.json_to_sheet(dataRows);
    XLSX.utils.book_append_sheet(wb, ws, 'Hasil_Validasi');
    XLSX.writeFile(wb, 'Hasil_Validasi_Impor_Siswa.xlsx');
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setParseError(null);
    setSubmitError(null);
    setImportResult(null);

    const file = event.target.files?.[0];
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setParseError('Format file harus .xlsx atau .xls.');
      return;
    }

    if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
      setParseError('Ukuran file maksimal 5 MB.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseExcelBuffer(buffer);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setParseError('File Excel tidak memiliki header atau baris data.');
        return;
      }

      setSelectedFile(file);
      setFileBuffer(buffer);
      setParsedSheet(parsed);
      setMapping(autoDetectColumnMapping(parsed.headers));
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel.'
      );
    }
  }

  function handleSheetChange(sheetName: string) {
    if (!fileBuffer) return;
    try {
      const parsed = parseExcelBuffer(fileBuffer, sheetName);
      setParsedSheet(parsed);
      setMapping(autoDetectColumnMapping(parsed.headers));
      setImportResult(null);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca worksheet.'
      );
    }
  }

  async function handleConfirmImport() {
    if (!selectedFile || !parsedSheet || !validation) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const body = new FormData();
      body.append('file', selectedFile);
      body.append('sheetName', parsedSheet.selectedSheet);
      body.append('mapping', JSON.stringify(mapping));
      body.append('duplicateMode', duplicateMode);

      const response = await fetch('/api/import-siswa', {
        method: 'POST',
        body,
      });

      const payload = (await response.json()) as Partial<ImportApiResponse> & {
        error?: string;
      };

      if (!response.ok || !payload.summary) {
        setSubmitError(payload.error ?? 'Gagal memproses impor di server.');
        setConfirmOpen(false);
        return;
      }

      setImportResult(payload as ImportApiResponse);
      setConfirmOpen(false);
      router.refresh();
    } catch {
      setSubmitError('Gagal menghubungi server saat mengimpor data siswa.');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  const readyCount = validation
    ? validation.counts.insert + validation.counts.update
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/siswa"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Data Siswa
          </Link>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Impor Data Siswa dari Excel
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Unggah file <code className="font-mono text-xs">.xlsx</code>,
            petakan kolom, tinjau validasi, lalu konfirmasi impor ke server. Data
            siswa lama tidak akan dihapus.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
        >
          <Download className="h-4 w-4" />
          Unduh Template Excel
        </button>
      </div>

      {parseError ? (
        <Alert variant="error" title="Gagal Membaca File">
          {parseError}
        </Alert>
      ) : null}

      {submitError ? (
        <Alert variant="error" title="Impor Gagal">
          {submitError}
        </Alert>
      ) : null}

      {importResult ? (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold text-emerald-950">
                  Ringkasan Hasil Impor Selesai
                </h2>
                <p className="mt-1 text-sm text-emerald-900">
                  Total baris diproses: {importResult.summary.totalRows} •
                  Ditambahkan:{' '}
                  <strong>{importResult.summary.insertedCount}</strong> •
                  Diperbarui:{' '}
                  <strong>{importResult.summary.updatedCount}</strong> •
                  Dilewati:{' '}
                  <strong>{importResult.summary.skippedCount}</strong> •
                  Bermasalah/Gagal:{' '}
                  <strong>{importResult.summary.failedCount}</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadValidationReport(importResult.rows)}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50"
              >
                <Download className="h-4 w-4" />
                Unduh Laporan Hasil
              </button>
              <Link
                href="/siswa"
                className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1e3a8a]"
              >
                Lihat Daftar Siswa
              </Link>
            </div>
          </div>

          {importResult.runtimeErrors.length > 0 ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-white p-4 text-xs text-rose-800">
              <p className="font-semibold">
                Detail kendala penyimpanan di database:
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {importResult.runtimeErrors.map((err) => (
                  <li key={`${err.rowNumber}-${err.nis}`}>
                    Baris {err.rowNumber} (NIS {err.nis}): {err.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Step 1: Upload File */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">
          1. Pilih File Excel (.xlsx / .xls)
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Ukuran maksimal 5 MB. Pastikan kolom NIS dan NISN berformat teks agar
          angka nol di depan tidak hilang.
        </p>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
          <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-dashed border-sky-300 bg-sky-50/70 px-5 py-3 text-sm font-semibold text-sky-900 transition hover:bg-sky-100">
            <Upload className="h-4 w-4 text-sky-700" />
            <span>
              {selectedFile ? selectedFile.name : 'Pilih File Excel Siswa'}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {parsedSheet && parsedSheet.sheetNames.length > 1 ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600">
                Worksheet:
              </span>
              <select
                value={parsedSheet.selectedSheet}
                onChange={(event) => handleSheetChange(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {parsedSheet.sheetNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </section>

      {/* Step 2: Column Mapping */}
      {parsedSheet ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">
            2. Pemetaan Kolom & Aturan Duplikat NIS
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Cocokkan kolom wajib (NIS, Nama Siswa, Kelas) dan kolom opsional
            (NISN, Jenis Kelamin).
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {(
              [
                { key: 'nis', label: 'Kolom NIS *' },
                { key: 'nisn', label: 'Kolom NISN' },
                { key: 'full_name', label: 'Kolom Nama Siswa *' },
                { key: 'gender', label: 'Kolom JK (L/P)' },
                { key: 'class_name', label: 'Kolom Kelas *' },
              ] as const
            ).map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-semibold text-slate-700">
                  {field.label}
                </label>
                <select
                  value={mapping[field.key]}
                  onChange={(event) =>
                    setMapping((prev) => ({
                      ...prev,
                      [field.key]: event.target.value,
                    }))
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                >
                  <option value="">— Pilih Kolom —</option>
                  {parsedSheet.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Jika NIS sudah terdaftar di database:
            </span>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="radio"
                  name="duplicateMode"
                  checked={duplicateMode === 'update'}
                  onChange={() => setDuplicateMode('update')}
                />
                Perbarui data siswa (nama / kelas)
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700">
                <input
                  type="radio"
                  name="duplicateMode"
                  checked={duplicateMode === 'skip'}
                  onChange={() => setDuplicateMode('skip')}
                />
                Lewati baris
              </label>
            </div>
          </div>
        </section>
      ) : (
        <EmptyState
          icon={FileSpreadsheet}
          title="Belum ada file Excel yang dipilih"
          description="Unggah file .xlsx daftar siswa untuk melihat preview, validasi otomatis, dan pemetaan kolom."
        />
      )}

      {/* Step 3: Preview & Validation */}
      {validation ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                3. Preview & Validasi Data ({validation.counts.total} baris)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Data bermasalah tidak akan dimasukkan; Anda dapat memperbaikinya
                di Excel atau tetap mengimpor baris yang valid saja.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadValidationReport(validation.rows)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Hasil Validasi
              </button>
              <button
                type="button"
                disabled={readyCount === 0 || submitting}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Mengimpor...
                  </>
                ) : (
                  `Konfirmasi Impor (${readyCount} Siswa)`
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <p className="text-xs font-medium text-emerald-700">Siswa Baru</p>
              <p className="mt-1 text-xl font-bold text-emerald-950">
                {validation.counts.insert}
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
              <p className="text-xs font-medium text-sky-700">Diperbarui</p>
              <p className="mt-1 text-xl font-bold text-sky-950">
                {validation.counts.update}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs font-medium text-slate-600">Dilewati</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {validation.counts.skip}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
              <p className="text-xs font-medium text-rose-700">Bermasalah</p>
              <p className="mt-1 text-xl font-bold text-rose-950">
                {validation.counts.error}
              </p>
            </div>
          </div>

          {/* Filter Preview Tabs */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: `Semua (${validation.counts.total})` },
                { id: 'valid', label: `Siap Impor (${readyCount})` },
                {
                  id: 'error',
                  label: `Bermasalah (${validation.counts.error})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPreviewFilter(tab.id)}
                className={cn(
                  'rounded-xl px-3.5 py-1.5 text-xs font-semibold transition',
                  previewFilter === tab.id
                    ? 'bg-[#0f294a] text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Baris</th>
                  <th className="px-3 py-2.5">NIS</th>
                  <th className="px-3 py-2.5">NISN</th>
                  <th className="px-3 py-2.5">Nama Siswa</th>
                  <th className="px-3 py-2.5">JK</th>
                  <th className="px-3 py-2.5">Kelas</th>
                  <th className="px-3 py-2.5">Status & Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredPreviewRows.slice(0, 350).map((row) => (
                  <tr
                    key={`${row.rowNumber}-${row.nis}`}
                    className={row.status === 'error' ? 'bg-rose-50/40' : undefined}
                  >
                    <td className="px-3 py-2 text-slate-500">
                      {row.rowNumber}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      {row.nis || '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {row.nisn ?? '—'}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {row.full_name || '—'}
                    </td>
                    <td className="px-3 py-2">{row.gender ?? '—'}</td>
                    <td className="px-3 py-2 font-semibold">
                      {row.class_name || '—'}
                    </td>
                    <td className="px-3 py-2">
                      {row.status === 'error' ? (
                        <span className="font-medium text-rose-700">
                          {row.errors.join(' ')}
                        </span>
                      ) : row.status === 'insert' ? (
                        <span className="font-semibold text-emerald-700">
                          Valid (Baru)
                        </span>
                      ) : row.status === 'update' ? (
                        <span className="font-semibold text-sky-700">
                          Valid (Perbarui via NIS)
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          Dilewati (NIS sudah ada)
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

      <ConfirmDialog
        open={confirmOpen}
        title="Konfirmasi Impor Data Siswa?"
        description={`Sebanyak ${validation?.counts.insert ?? 0} siswa baru akan ditambahkan dan ${validation?.counts.update ?? 0} data siswa akan diperbarui melalui server. Baris bermasalah (${validation?.counts.error ?? 0}) tidak akan dimasukkan, dan siswa lama di database tidak akan dihapus.`}
        confirmLabel="Ya, Jalankan Impor"
        loading={submitting}
        onConfirm={handleConfirmImport}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

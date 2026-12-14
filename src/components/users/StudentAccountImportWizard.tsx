'use client';

import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ChangeEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import {
  downloadImportedAccountSummary,
  downloadStudentAccountTemplate,
  type ImportedAccountSummaryRow,
} from '@/lib/reports/student-account-template';
import { cn } from '@/lib/utils/cn';
import {
  guessAccountColumnMapping,
  validateStudentAccountImportRows,
  type AccountColumnMapping,
  type ExistingAuthEmailLookup,
  type StudentAccountTargetLookup,
} from '@/lib/validations/student-account-import';
import {
  MAX_IMPORT_FILE_BYTES,
  parseExcelBuffer,
  type ImportDuplicateMode,
  type ParsedExcelSheet,
} from '@/lib/validations/student-import';

interface StudentAccountImportWizardProps {
  students: StudentAccountTargetLookup[];
  existingUsers: ExistingAuthEmailLookup[];
}

export function StudentAccountImportWizard({
  students,
  existingUsers,
}: StudentAccountImportWizardProps) {
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [parsedBuffer, setParsedBuffer] = useState<ArrayBuffer | null>(null);
  const [sheet, setSheet] = useState<ParsedExcelSheet | null>(null);
  const [mapping, setMapping] = useState<AccountColumnMapping>({
    nis: '',
    full_name: '',
    email: '',
    password: '',
  });
  const [duplicateMode, setDuplicateMode] =
    useState<ImportDuplicateMode>('skip');
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    summary: {
      total: number;
      created: number;
      updated: number;
      skipped: number;
      failed: number;
    };
    rowErrors: Array<{ rowNumber: number; nis: string; reason: string }>;
    summaryRows: ImportedAccountSummaryRow[];
  } | null>(null);

  const studentsWithoutAccount = useMemo(
    () =>
      students
        .filter((s) => s.is_active && !s.account_user_id)
        .map((s) => ({
          nis: s.nis,
          full_name: s.full_name,
          class_name: s.class_name,
        })),
    [students]
  );

  const activeStudentsCount = useMemo(
    () => students.filter((s) => s.is_active).length,
    [students]
  );
  const linkedStudentsCount = activeStudentsCount - studentsWithoutAccount.length;

  const existingUsersByEmail = useMemo(() => {
    const map = new Map<string, ExistingAuthEmailLookup>();
    for (const u of existingUsers) {
      map.set(u.email.toLowerCase(), u);
    }
    return map;
  }, [existingUsers]);

  const validation = useMemo(() => {
    if (!sheet || !mapping.nis || !mapping.password) {
      return null;
    }
    return validateStudentAccountImportRows({
      rawRows: sheet.rows,
      mapping,
      students,
      existingUsersByEmail,
      duplicateMode,
    });
  }, [sheet, mapping, students, existingUsersByEmail, duplicateMode]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    setParseError(null);
    setSubmitResult(null);

    if (!picked) return;
    if (picked.size === 0 || picked.size > MAX_IMPORT_FILE_BYTES) {
      setParseError('Ukuran file maksimal 5 MB dan tidak boleh kosong.');
      return;
    }

    try {
      const buf = await picked.arrayBuffer();
      const parsed = parseExcelBuffer(buf);
      setFile(picked);
      setParsedBuffer(buf);
      setSheet(parsed);
      setMapping(guessAccountColumnMapping(parsed.headers));
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel.'
      );
      setFile(null);
      setParsedBuffer(null);
      setSheet(null);
    }
  }

  function handleChangeSheet(nextSheetName: string) {
    if (!parsedBuffer) return;
    try {
      const parsed = parseExcelBuffer(parsedBuffer, nextSheetName);
      setSheet(parsed);
      setMapping(guessAccountColumnMapping(parsed.headers));
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Gagal mengganti worksheet.'
      );
    }
  }

  async function handleRunImport() {
    if (!file || !sheet || !validation) return;
    setSubmitting(true);
    setParseError(null);

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sheetName', sheet.selectedSheet);
      fd.append('duplicateMode', duplicateMode);
      fd.append('mapping', JSON.stringify(mapping));

      const response = await fetch('/api/import-akun-siswa', {
        method: 'POST',
        body: fd,
      });

      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        summary?: {
          total: number;
          created: number;
          updated: number;
          skipped: number;
          failed: number;
        };
        rowErrors?: Array<{ rowNumber: number; nis: string; reason: string }>;
        summaryRows?: ImportedAccountSummaryRow[];
      };

      if (!response.ok || !data.ok || !data.summary) {
        setParseError(
          data.error ?? 'Terjadi kesalahan saat membuat akun dari Excel.'
        );
        return;
      }

      setSubmitResult({
        summary: data.summary,
        rowErrors: data.rowErrors ?? [],
        summaryRows: data.summaryRows ?? [],
      });
      router.refresh();
    } catch {
      setParseError('Gagal terhubung ke server saat memproses impor akun.');
    } finally {
      setSubmitting(false);
    }
  }

  const readyToProcess =
    Boolean(validation) &&
    ((validation?.counts.create ?? 0) > 0 ||
      (validation?.counts.update ?? 0) > 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/pengguna"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 hover:text-sky-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Manajemen Pengguna
          </Link>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Impor Akun Siswa &amp; Orang Tua (Excel)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Buat akun login khusus Siswa / Orang Tua secara massal. Orang tua
            hanya dapat memantau kehadiran anaknya sendiri (read-only).
          </p>
        </div>

        <button
          type="button"
          onClick={() => downloadStudentAccountTemplate(studentsWithoutAccount)}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900 shadow-xs transition hover:bg-emerald-100"
        >
          <Download className="h-4 w-4" />
          Unduh Template Excel (.xlsx)
        </button>
      </div>

      {/* Ringkasan Kondisi Akun Siswa Saat Ini */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Siswa Aktif</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {activeStudentsCount}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-xs">
          <p className="text-xs font-medium text-emerald-800">
            Sudah Memiliki Akun Login
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-950">
            {linkedStudentsCount}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-xs">
          <p className="text-xs font-medium text-amber-800">
            Belum Memiliki Akun Login
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-950">
            {studentsWithoutAccount.length}
          </p>
        </div>
      </section>

      <Alert variant="info" title="Cara Kerja Template & Login Orang Tua">
        <ul className="list-disc space-y-1 pl-4 text-xs">
          <li>
            Saat Anda mengklik <strong>Unduh Template Excel</strong>, sistem
            otomatis mengisi daftar{' '}
            <strong>NIS &amp; Nama siswa yang belum punya akun</strong> — Anda
            tinggal mengisi kolom <strong>Password Awal</strong> (min. 8
            karakter).
          </li>
          <li>
            Kolom <strong>Email Login</strong> bersifat{' '}
            <strong>opsional</strong>. Jika dikosongkan, orang tua login
            cukup mengetik <strong>NIS anak</strong> dan kata sandi di halaman
            masuk.
          </li>
        </ul>
      </Alert>

      {parseError ? (
        <Alert variant="error" title="Kendala Impor">
          {parseError}
        </Alert>
      ) : null}

      {/* Langkah 1: Unggah File Excel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Pilih File Excel Akun Siswa (.xlsx / .xls)
              </h2>
              <p className="text-xs text-slate-600">
                Pastikan siswa sudah terdaftar di menu Data Siswa terlebih
                dahulu.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a8a]">
            <Upload className="h-4 w-4" />
            {file ? 'Ganti File Excel' : 'Unggah File Excel'}
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(event) => void handleFileSelect(event)}
              className="sr-only"
            />
          </label>
        </div>

        {file && sheet ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <div>
              <span className="text-slate-500">File terpilih: </span>
              <span className="font-semibold text-slate-900">{file.name}</span>
              <span className="ml-2 text-slate-500">
                ({sheet.rows.length} baris data)
              </span>
            </div>

            {sheet.sheetNames.length > 1 ? (
              <div className="flex items-center gap-2">
                <span className="text-slate-600">Worksheet:</span>
                <select
                  value={sheet.selectedSheet}
                  onChange={(event) => handleChangeSheet(event.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                >
                  {sheet.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Langkah 2: Pemetaan Kolom & Mode Duplikat */}
      {sheet ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">
            2. Pemetaan Kolom &amp; Penanganan Akun yang Sudah Ada
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { key: 'nis' as const, label: 'Kolom NIS *' },
              {
                key: 'full_name' as const,
                label: 'Kolom Nama Akun (Opsional)',
              },
              {
                key: 'email' as const,
                label: 'Kolom Email Login (Opsional)',
              },
              { key: 'password' as const, label: 'Kolom Password Awal *' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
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
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">— Tidak dipilih —</option>
                  {sheet.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">
              Jika siswa sudah memiliki akun:
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="dupMode"
                checked={duplicateMode === 'skip'}
                onChange={() => setDuplicateMode('skip')}
              />
              Lewati (pertahankan akun yang ada)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="dupMode"
                checked={duplicateMode === 'update'}
                onChange={() => setDuplicateMode('update')}
              />
              Perbarui nama, email, atau password baru
            </label>
          </div>
        </section>
      ) : null}

      {/* Langkah 3: Preview Validasi */}
      {validation ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                3. Pratinjau Validasi ({validation.counts.total} Baris)
              </h2>
              <div className="mt-1.5 flex flex-wrap gap-2 text-xs font-semibold">
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                  Akun Baru: {validation.counts.create}
                </span>
                <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-700">
                  Diperbarui: {validation.counts.update}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
                  Dilewati: {validation.counts.skip}
                </span>
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700">
                  Error: {validation.counts.error}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={!readyToProcess || submitting}
              onClick={() => void handleRunImport()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Membuat Akun Siswa...
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" />
                  Proses Buat{' '}
                  {validation.counts.create + validation.counts.update} Akun
                </>
              )}
            </button>
          </div>

          <div className="mt-4 max-h-96 overflow-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Baris</th>
                  <th className="px-3 py-2.5">NIS</th>
                  <th className="px-3 py-2.5">Siswa &amp; Kelas</th>
                  <th className="px-3 py-2.5">Cara Login</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {validation.rows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={row.status === 'error' ? 'bg-rose-50/50' : ''}
                  >
                    <td className="px-3 py-2 font-mono text-slate-500">
                      {row.rowNumber}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                      {row.nis || '—'}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {row.studentName} ({row.className})
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {row.loginLabel}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold',
                          row.status === 'create'
                            ? 'bg-emerald-50 text-emerald-700'
                            : row.status === 'update'
                              ? 'bg-sky-50 text-sky-700'
                              : row.status === 'skip'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-rose-100 text-rose-700'
                        )}
                      >
                        {row.status === 'create'
                          ? 'Akun Baru'
                          : row.status === 'update'
                            ? 'Perbarui'
                            : row.status === 'skip'
                              ? 'Lewati'
                              : 'Error'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {row.errors.length > 0 ? (
                        <span className="font-medium text-rose-700">
                          {row.errors.join(' ')}
                        </span>
                      ) : row.password ? (
                        'Password siap'
                      ) : (
                        'Pertahankan password lama'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Hasil Eksekusi */}
      {submitResult ? (
        <Alert variant="success" title="Pembuatan Akun Siswa Selesai">
          <div className="space-y-3 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span>
                  Akun baru dibuat: <strong>{submitResult.summary.created}</strong>,{' '}
                  diperbarui: <strong>{submitResult.summary.updated}</strong>,{' '}
                  dilewati: <strong>{submitResult.summary.skipped}</strong>,{' '}
                  gagal: <strong>{submitResult.summary.failed}</strong>.
                </span>
              </div>

              {submitResult.summaryRows.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    downloadImportedAccountSummary(submitResult.summaryRows)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh Ringkasan Login (.xlsx)
                </button>
              ) : null}
            </div>

            {submitResult.rowErrors.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-xs text-rose-800">
                {submitResult.rowErrors.map((err, idx) => (
                  <li key={`${err.rowNumber}-${idx}`}>
                    Baris {err.rowNumber} (NIS {err.nis || '—'}): {err.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Alert>
      ) : null}
    </div>
  );
}

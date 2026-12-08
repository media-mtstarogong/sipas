'use client';

import {
  ArrowLeft,
  Download,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldOff,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  generateMissingQrTokensAction,
  regenerateStudentQrTokenAction,
  revokeStudentQrTokenAction,
} from '@/app/(protected)/siswa/qr/actions';
import { Alert } from '@/components/ui/Alert';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/utils/cn';

export interface StudentQrItem {
  studentId: string;
  nis: string;
  fullName: string;
  classId: string;
  className: string;
  hasActiveQr: boolean;
  qrDataUrl: string | null;
  qrCreatedAt: string | null;
}

export interface QrClassOption {
  id: string;
  class_name: string;
}

interface StudentQrManagementProps {
  items: StudentQrItem[];
  classes: QrClassOption[];
}

export function StudentQrManagement({
  items,
  classes,
}: StudentQrManagementProps) {
  const router = useRouter();
  const [selectedClassId, setSelectedClassId] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    type: 'regenerate' | 'revoke';
    item: StudentQrItem;
  } | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedClassId && item.classId !== selectedClassId) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.nis.toLowerCase().includes(q)
      );
    });
  }, [items, selectedClassId, search]);

  const missingInFilterCount = useMemo(
    () => filteredItems.filter((i) => !i.hasActiveQr).length,
    [filteredItems]
  );

  const activeInFilterCount = useMemo(
    () => filteredItems.filter((i) => i.hasActiveQr).length,
    [filteredItems]
  );

  async function handleGenerateMissing() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await generateMissingQrTokensAction(
        selectedClassId || undefined
      );
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmTokenAction() {
    if (!confirmAction) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res =
        confirmAction.type === 'regenerate'
          ? await regenerateStudentQrTokenAction(confirmAction.item.studentId)
          : await revokeStudentQrTokenAction(confirmAction.item.studentId);

      setConfirmAction(null);
      setFeedback({
        variant: res.ok ? 'success' : 'error',
        message: res.message,
      });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls (disembunyikan saat cetak kartu) */}
      <div className="space-y-4 print:hidden">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Link
              href="/siswa"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Data Siswa
            </Link>
            <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              QR Code & Kartu Identitas Siswa
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Setiap QR Code hanya berisi token acak terverifikasi (tanpa NIS
              atau data pribadi di dalam isi QR).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || missingInFilterCount === 0}
              onClick={handleGenerateMissing}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              Buat QR ({missingInFilterCount} Belum Ada)
            </button>

            {selectedClassId ? (
              <a
                href={`/api/qr-siswa?scope=class&classId=${selectedClassId}`}
                className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm font-semibold text-sky-900 hover:bg-sky-100"
              >
                <Download className="h-4 w-4" />
                Unduh QR Kelas (ZIP)
              </a>
            ) : null}

            <a
              href="/api/qr-siswa?scope=all"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Unduh Semua QR (ZIP)
            </a>

            <button
              type="button"
              disabled={activeInFilterCount === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f294a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Cetak Kartu ({activeInFilterCount})
            </button>
          </div>
        </div>

        {feedback ? (
          <Alert
            variant={feedback.variant}
            title={feedback.variant === 'success' ? 'Berhasil' : 'Gagal'}
          >
            {feedback.message}
          </Alert>
        ) : null}

        {/* Filter */}
        <section className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-12">
          <div className="relative sm:col-span-7">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama atau NIS siswa..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <select
              value={selectedClassId}
              onChange={(event) => setSelectedClassId(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900"
            >
              <option value="">Semua Kelas ({items.length} siswa aktif)</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.class_name}
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>

      {/* Cards Grid (layar & mode cetak A4) */}
      {filteredItems.length === 0 ? (
        <EmptyState
          icon={QrCode}
          title="Belum ada siswa aktif pada filter ini"
          description="Tambahkan atau aktifkan data siswa terlebih dahulu untuk membuat QR Code kartu identitas."
        />
      ) : (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-3">
          {filteredItems.map((item) => (
            <article
              key={item.studentId}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs break-inside-avoid print:rounded-lg print:border-slate-300 print:shadow-none"
            >
              {/* Header Kartu Identitas */}
              <div className="bg-gradient-to-r from-[#0f294a] to-[#1e3a8a] px-4 py-2.5 text-white print:bg-[#0f294a]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white p-0.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/images/logo-mts.png"
                        alt="Logo MTs Muhammadiyah Tarogong"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div>
                      <span className="block text-xs font-bold leading-tight tracking-wide">
                        KARTU PRESENSI SIPAS
                      </span>
                      <span className="block text-[10px] text-sky-100/90">
                        MTs Muhammadiyah Tarogong
                      </span>
                    </div>
                  </div>
                  <span className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-bold">
                    {item.className}
                  </span>
                </div>
              </div>

              {/* Body Kartu */}
              <div className="flex items-center gap-4 p-4">
                <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                  {item.qrDataUrl ? (
                    // Data URL PNG dibuat langsung oleh server qrcode tanpa network external
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.qrDataUrl}
                      alt={`QR Code ${item.fullName}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center text-center text-[10px] text-slate-400">
                      <QrCode className="h-7 w-7 text-slate-300" />
                      <span className="mt-1">Belum dibuat</span>
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold leading-snug text-slate-900">
                    {item.fullName}
                  </p>
                  <p className="text-xs text-slate-600">
                    NIS:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {item.nis}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    Kelas:{' '}
                    <span className="font-semibold text-sky-800">
                      {item.className}
                    </span>
                  </p>
                  <span
                    className={cn(
                      'inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold print:hidden',
                      item.hasActiveQr
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    )}
                  >
                    {item.hasActiveQr ? 'QR Aktif' : 'Belum Ada QR'}
                  </span>
                </div>
              </div>

              {/* Aksi Admin per Siswa */}
              <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 print:hidden">
                {item.hasActiveQr ? (
                  <>
                    <a
                      href={`/api/qr-siswa?scope=student&studentId=${item.studentId}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh PNG
                    </a>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setConfirmAction({ type: 'regenerate', item })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Buat Ulang
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAction({ type: 'revoke', item })}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      Cabut
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setConfirmAction({ type: 'regenerate', item })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Buat QR Siswa Ini
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'revoke'
            ? 'Cabut QR Code Siswa?'
            : 'Buat / Buat Ulang QR Code?'
        }
        description={
          confirmAction?.type === 'revoke'
            ? `QR Code milik "${confirmAction.item.fullName}" akan dinonaktifkan sehingga tidak lagi berlaku saat dipindai.`
            : `Sistem akan membuat token QR acak baru untuk "${confirmAction?.item.fullName}". Jika sudah ada QR lama, QR lama otomatis dicabut dan tidak berlaku lagi.`
        }
        confirmLabel={
          confirmAction?.type === 'revoke' ? 'Ya, Cabut QR' : 'Ya, Buat QR Baru'
        }
        variant={confirmAction?.type === 'revoke' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={handleConfirmTokenAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

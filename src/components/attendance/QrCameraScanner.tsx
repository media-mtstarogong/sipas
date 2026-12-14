'use client';

import type { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  ImageUp,
  Loader2,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Alert } from '@/components/ui/Alert';

interface QrCameraScannerProps {
  disabled?: boolean;
  onScanToken: (token: string) => Promise<void>;
}

function formatCameraError(error: unknown): string {
  const raw =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';

  if (/NotAllowedError|PermissionDenied|permission dismissed/i.test(raw)) {
    return 'Izin akses kamera ditolak oleh browser. Klik ikon gembok/kamera di bilah alamat browser, pilih "Izinkan" untuk Kamera, lalu coba lagi.';
  }
  if (/NotFoundError|DevicesNotFound|requested device not found/i.test(raw)) {
    return 'Tidak ada kamera yang terdeteksi pada perangkat ini. Anda tetap bisa memakai tombol "Pindai Foto QR" atau absen manual di bawah.';
  }
  if (/NotReadableError|TrackStartError|Could not start video source/i.test(raw)) {
    return 'Kamera sedang digunakan oleh aplikasi lain (mis. Zoom, Meet, WhatsApp, atau tab browser lain). Tutup aplikasi tersebut lalu coba lagi.';
  }
  if (/OverconstrainedError/i.test(raw)) {
    return 'Kamera yang dipilih tidak mendukung pengaturan video. Silakan pilih kamera lain dari daftar atau klik "Aktifkan Kamera QR" ulang.';
  }
  if (/streaming not supported|insecure|https/i.test(raw)) {
    return 'Browser memblokir kamera karena halaman tidak diakses lewat HTTPS atau localhost. Buka lewat alamat Vercel (HTTPS) atau http://localhost:3000.';
  }

  return raw
    ? `Kamera gagal diaktifkan (${raw}). Pastikan izin kamera aktif atau gunakan tombol "Pindai Foto QR" / absen manual di bawah.`
    : 'Kamera gagal diaktifkan. Pastikan perangkat memiliki kamera dan izin browser aktif.';
}

async function waitForVisibleRegion(elementId: string): Promise<HTMLElement> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    const el = document.getElementById(elementId);
    if (el && el.clientWidth > 0) {
      return el;
    }
  }
  throw new Error('Area tampilan kamera belum siap di layar.');
}

export function QrCameraScanner({
  disabled = false,
  onScanToken,
}: QrCameraScannerProps) {
  const rawReactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const regionId = `sipas-qr-reader-${rawReactId || 'main'}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ token: string; at: number }>({
    token: '',
    at: 0,
  });
  const processingRef = useRef(false);
  const onScanRef = useRef(onScanToken);

  useEffect(() => {
    onScanRef.current = onScanToken;
  }, [onScanToken]);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanningFile, setScanningFile] = useState(false);
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>(
    []
  );
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);

  async function stopCamera() {
    const inst = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    if (inst) {
      try {
        await inst.stop();
      } catch {
        // abaikan jika kamera belum/sudah berhenti
      }
      try {
        inst.clear();
      } catch {
        // abaikan
      }
    }
  }

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  async function handleDecodedToken(decodedText: string) {
    const cleanToken = decodedText.trim();
    if (!cleanToken) return;

    const now = Date.now();
    if (
      lastScanRef.current.token === cleanToken &&
      now - lastScanRef.current.at < 2800
    ) {
      return;
    }
    if (processingRef.current) return;

    lastScanRef.current = { token: cleanToken, at: now };
    processingRef.current = true;
    try {
      await onScanRef.current(cleanToken);
    } finally {
      processingRef.current = false;
    }
  }

  async function startCamera(explicitCameraId?: string) {
    if (disabled || starting || scanningFile) return;
    setCameraError(null);

    if (typeof window === 'undefined') return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        `Browser memblokir akses kamera pada alamat ${window.location.origin} karena bukan HTTPS/localhost. Gunakan alamat HTTPS (Vercel) atau http://localhost:3000.`
      );
      return;
    }

    setStarting(true);

    try {
      await stopCamera();

      // Pastikan wadah video sudah tampil dan memiliki lebar > 0 sebelum Html5Qrcode mengukur clientWidth
      await waitForVisibleRegion(regionId);

      const { Html5Qrcode: Html5QrcodeCtor, Html5QrcodeSupportedFormats } =
        await import('html5-qrcode');

      const scanConfig = {
        fps: 10,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          const size = Math.max(120, Math.min(240, Math.floor(minEdge * 0.72)));
          return { width: size, height: size };
        },
        disableFlip: false,
      };

      const targets: Array<string | MediaTrackConstraints> = [];
      const chosenId = explicitCameraId || selectedCameraId;
      if (chosenId) {
        targets.push(chosenId);
      }
      targets.push({ facingMode: 'environment' });
      targets.push({ facingMode: 'user' });

      let lastError: unknown = null;
      let startedInstance: Html5Qrcode | null = null;

      for (const target of targets) {
        const instance = new Html5QrcodeCtor(regionId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        try {
          await instance.start(
            target,
            scanConfig,
            (decodedText) => {
              void handleDecodedToken(decodedText);
            },
            undefined
          );
          startedInstance = instance;
          break;
        } catch (err) {
          lastError = err;
          try {
            await instance.stop();
          } catch {
            // abaikan
          }
          try {
            instance.clear();
          } catch {
            // abaikan
          }
        }
      }

      // Fallback terakhir: coba seluruh perangkat kamera satu per satu
      if (!startedInstance) {
        try {
          const detected = await Html5QrcodeCtor.getCameras();
          setCameras(detected);
          // Prioritaskan kamera belakang / non-IR & non-virtual terlebih dahulu
          const sorted = [...detected].sort((a, b) => {
            const score = (lbl: string) => {
              if (/back|rear|environment|belakang/i.test(lbl)) return 0;
              if (/ir\s*camera|infrared|virtual|obs/i.test(lbl)) return 2;
              return 1;
            };
            return score(a.label) - score(b.label);
          });

          for (const cam of sorted) {
            if (cam.id === chosenId) continue;
            const instance = new Html5QrcodeCtor(regionId, {
              formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
              verbose: false,
            });
            try {
              await instance.start(
                cam.id,
                scanConfig,
                (decodedText) => {
                  void handleDecodedToken(decodedText);
                },
                undefined
              );
              startedInstance = instance;
              setSelectedCameraId(cam.id);
              break;
            } catch (err) {
              lastError = err;
              try {
                await instance.stop();
              } catch {
                // abaikan
              }
              try {
                instance.clear();
              } catch {
                // abaikan
              }
            }
          }
        } catch (enumErr) {
          lastError = lastError ?? enumErr;
        }
      }

      if (!startedInstance) {
        throw lastError ?? new Error('Kamera tidak tersedia.');
      }

      scannerRef.current = startedInstance;
      setCameraActive(true);

      // Muat daftar kamera untuk dropdown switch setelah izin kamera berhasil didapat
      try {
        const list = await Html5QrcodeCtor.getCameras();
        setCameras(list);
        const activeDeviceId = startedInstance.getRunningTrackSettings().deviceId;
        if (activeDeviceId) {
          setSelectedCameraId(activeDeviceId);
        } else if (list.length > 0 && !chosenId) {
          setSelectedCameraId(list[0].id);
        }
      } catch {
        // Daftar kamera opsional; kamera sudah berjalan
      }
    } catch (err) {
      await stopCamera();
      setCameraError(formatCameraError(err));
    } finally {
      setStarting(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || disabled || scanningFile) return;

    setCameraError(null);
    setScanningFile(true);
    try {
      await stopCamera();
      const { Html5Qrcode: Html5QrcodeCtor, Html5QrcodeSupportedFormats } =
        await import('html5-qrcode');
      const instance = new Html5QrcodeCtor(regionId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      try {
        const decoded = await instance.scanFile(file, false);
        await onScanRef.current(decoded.trim());
      } finally {
        try {
          instance.clear();
        } catch {
          // abaikan
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/No MultiFormat Readers were able to detect/i.test(msg)) {
        setCameraError(
          'QR Code tidak terbaca pada foto tersebut. Pastikan gambar QR jelas, cukup cahaya, dan tidak terpotong.'
        );
      } else {
        setCameraError(
          'Gagal membaca QR Code dari gambar. Silakan coba foto ulang atau lakukan presensi manual di bawah.'
        );
      }
    } finally {
      setScanningFile(false);
    }
  }

  const isViewportVisible = cameraActive || starting;

  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0f294a] text-emerald-300">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Pemindai QR Code Kamera
            </h3>
            <p className="text-xs text-slate-600">
              Pindai kartu QR siswa dengan kamera HP, tablet, atau laptop untuk
              mencatat Hadir (H) otomatis.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cameras.length > 1 ? (
            <select
              aria-label="Pilih kamera"
              value={selectedCameraId}
              disabled={starting || scanningFile}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedCameraId(nextId);
                if (cameraActive) {
                  void startCamera(nextId);
                }
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
            >
              {cameras.map((cam, idx) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label || `Kamera ${idx + 1}`}
                </option>
              ))}
            </select>
          ) : null}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => void handleFileChange(event)}
          />

          <button
            type="button"
            disabled={disabled || starting || scanningFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {scanningFile ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Membaca QR...
              </>
            ) : (
              <>
                <ImageUp className="h-4 w-4" />
                Pindai Foto QR
              </>
            )}
          </button>

          {cameraActive ? (
            <>
              <button
                type="button"
                disabled={starting}
                onClick={() => void startCamera(selectedCameraId)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50"
                title="Muat ulang kamera"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Ulangi
              </button>
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <CameraOff className="h-4 w-4" />
                Matikan Kamera
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={disabled || starting || scanningFile}
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {starting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menghubungkan Kamera...
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" />
                  Aktifkan Kamera QR
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {cameraError ? (
        <Alert variant="warning" className="mt-3">
          {cameraError}
        </Alert>
      ) : null}

      <div
        className={
          isViewportVisible
            ? 'mx-auto mt-4 w-full max-w-sm overflow-hidden rounded-xl border border-slate-300 bg-slate-900'
            : 'hidden'
        }
      >
        <div id={regionId} className="w-full min-h-[240px]" />
      </div>
    </div>
  );
}

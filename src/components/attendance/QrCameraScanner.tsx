'use client';

import type { QRCode as JsQrResult } from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  ImageUp,
  Loader2,
  QrCode,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Alert } from '@/components/ui/Alert';

export interface QrScanFeedback {
  ok: boolean;
  alreadyRecorded?: boolean;
  message: string;
}

interface QrCameraScannerProps {
  disabled?: boolean;
  onScanToken: (token: string) => Promise<QrScanFeedback>;
}

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap
  ) => Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

type JsQrFn = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: 'dontInvert' | 'onlyInvert' | 'attemptBoth' | 'invertFirst' }
) => JsQrResult | null;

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
    return 'Kamera yang dipilih tidak mendukung resolusi yang diminta. Silakan pilih kamera lain dari daftar atau muat ulang kamera.';
  }
  if (/streaming not supported|insecure|https/i.test(raw)) {
    return 'Browser memblokir kamera karena halaman tidak diakses lewat HTTPS atau localhost. Buka lewat alamat Vercel (HTTPS) atau http://localhost:3000.';
  }

  return raw
    ? `Kamera gagal diaktifkan (${raw}). Pastikan izin kamera aktif atau gunakan tombol "Pindai Foto QR" / absen manual di bawah.`
    : 'Kamera gagal diaktifkan. Pastikan perangkat memiliki kamera dan izin browser aktif.';
}

async function resolveJsQrDecoder(): Promise<JsQrFn> {
  const mod = (await import('jsqr')) as unknown as {
    default?: JsQrFn | { default?: JsQrFn };
    jsQR?: JsQrFn;
  };
  const fn =
    typeof mod.jsQR === 'function'
      ? mod.jsQR
      : typeof mod.default === 'function'
        ? mod.default
        : mod.default?.default;
  if (!fn) {
    throw new Error('Dekoder QR (jsQR) gagal dimuat.');
  }
  return fn;
}

async function createNativeQrDetector(): Promise<NativeBarcodeDetector | null> {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    BarcodeDetector?: NativeBarcodeDetectorCtor;
  };
  const Ctor = win.BarcodeDetector;
  if (!Ctor) return null;

  try {
    if (Ctor.getSupportedFormats) {
      const supported = await Ctor.getSupportedFormats();
      if (!supported.includes('qr_code')) return null;
    }
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function playBeepSound(success: boolean) {
  try {
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(success ? 960 : 340, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 220);
  } catch {
    // Abaikan jika browser memblokir AudioContext
  }
}

function decodeCanvasWithJsQr(
  jsQR: JsQrFn,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): string | null {
  const fullImage = ctx.getImageData(0, 0, width, height);
  const fullHit = jsQR(fullImage.data, width, height, {
    inversionAttempts: 'attemptBoth',
  });
  if (fullHit?.data) return fullHit.data;

  // Coba area tengah jika frame beresolusi besar dan kartu QR agak kecil
  if (width >= 560 && height >= 420) {
    const cropSize = Math.floor(Math.min(width, height) * 0.65);
    const sx = Math.floor((width - cropSize) / 2);
    const sy = Math.floor((height - cropSize) / 2);
    const centerImg = ctx.getImageData(sx, sy, cropSize, cropSize);
    const centerHit = jsQR(centerImg.data, cropSize, cropSize, {
      inversionAttempts: 'attemptBoth',
    });
    if (centerHit?.data) return centerHit.data;
  }

  return null;
}

export function QrCameraScanner({
  disabled = false,
  onScanToken,
}: QrCameraScannerProps) {
  const rawReactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fallbackRegionId = `sipas-qr-fallback-${rawReactId || 'main'}`;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const jsQrRef = useRef<JsQrFn | null>(null);
  const nativeDetectorRef = useRef<NativeBarcodeDetector | null>(null);

  const lastScanRef = useRef<{ token: string; at: number }>({
    token: '',
    at: 0,
  });
  const processingRef = useRef(false);
  const activeRunIdRef = useRef(0);
  const onScanRef = useRef(onScanToken);

  useEffect(() => {
    onScanRef.current = onScanToken;
  }, [onScanToken]);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanningFile, setScanningFile] = useState(false);
  const [processingScan, setProcessingScan] = useState(false);
  const [cameras, setCameras] = useState<Array<{ deviceId: string; label: string }>>(
    []
  );
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [streamInfo, setStreamInfo] = useState<string>('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanResultBanner, setScanResultBanner] = useState<QrScanFeedback | null>(
    null
  );

  function stopStreamOnly() {
    activeRunIdRef.current += 1;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }

    const currentStream = streamRef.current;
    streamRef.current = null;
    if (currentStream) {
      currentStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // abaikan
        }
      });
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setTorchSupported(false);
    setTorchOn(false);
    setStreamInfo('');
    setCameraActive(false);
  }

  useEffect(() => {
    return () => {
      stopStreamOnly();
    };
  }, []);

  async function submitDecodedToken(decodedText: string) {
    const cleanToken = decodedText.trim();
    if (!cleanToken) return;

    const now = Date.now();
    if (
      lastScanRef.current.token === cleanToken &&
      now - lastScanRef.current.at < 2600
    ) {
      return;
    }
    if (processingRef.current) return;

    lastScanRef.current = { token: cleanToken, at: now };
    processingRef.current = true;
    setProcessingScan(true);
    try {
      const result = await onScanRef.current(cleanToken);
      setScanResultBanner(result);
      playBeepSound(result.ok);
    } catch {
      const errRes: QrScanFeedback = {
        ok: false,
        message: 'Koneksi gagal saat mengirim hasil pindai QR ke server.',
      };
      setScanResultBanner(errRes);
      playBeepSound(false);
    } finally {
      processingRef.current = false;
      setProcessingScan(false);
    }
  }

  async function refreshVideoDevices(activeId?: string) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Kamera ${idx + 1}`,
        }));
      setCameras(videoInputs);
      if (activeId) {
        setSelectedCameraId(activeId);
      } else if (videoInputs.length > 0 && !selectedCameraId) {
        setSelectedCameraId(videoInputs[0].deviceId);
      }
    } catch {
      // daftar kamera bersifat opsional
    }
  }

  function scheduleScanLoop(runId: number) {
    const tick = async () => {
      if (activeRunIdRef.current !== runId) return;

      const video = videoRef.current;
      if (
        video &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        !processingRef.current
      ) {
        let detectedText: string | null = null;

        // 1. Coba native hardware-accelerated BarcodeDetector langsung pada frame HD <video>
        if (nativeDetectorRef.current) {
          try {
            const found = await nativeDetectorRef.current.detect(video);
            if (found && found.length > 0 && found[0]?.rawValue) {
              detectedText = found[0].rawValue;
            }
          } catch {
            // lanjut ke dekoder jsQR
          }
        }

        // 2. Dekoder universal jsQR pada frame penuh (resolusi hingga 960px, bukan crop kecil 240px)
        if (!detectedText && jsQrRef.current) {
          try {
            if (!canvasRef.current) {
              canvasRef.current = document.createElement('canvas');
            }
            const canvas = canvasRef.current;
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
            const targetW = Math.max(1, Math.floor(video.videoWidth * scale));
            const targetH = Math.max(1, Math.floor(video.videoHeight * scale));

            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }

            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              detectedText = decodeCanvasWithJsQr(
                jsQrRef.current,
                ctx,
                targetW,
                targetH
              );
            }
          } catch {
            // abaikan error per-frame dan lanjutkan frame berikutnya
          }
        }

        if (detectedText && activeRunIdRef.current === runId) {
          await submitDecodedToken(detectedText);
        }
      }

      if (activeRunIdRef.current === runId) {
        scanTimerRef.current = window.setTimeout(() => {
          void tick();
        }, 120);
      }
    };

    scanTimerRef.current = window.setTimeout(() => {
      void tick();
    }, 150);
  }

  async function acquireCameraStream(explicitCameraId?: string): Promise<MediaStream> {
    const candidates: MediaTrackConstraints[] = [];
    const chosenId = explicitCameraId || selectedCameraId;

    if (chosenId) {
      candidates.push({
        deviceId: { exact: chosenId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
      candidates.push({ deviceId: { exact: chosenId } });
    }

    candidates.push({
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    });
    candidates.push({ facingMode: 'environment' });
    candidates.push({
      facingMode: 'user',
      width: { ideal: 1280 },
      height: { ideal: 720 },
    });

    let lastErr: unknown = null;
    for (const videoConstraint of candidates) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: videoConstraint,
        });
      } catch (err) {
        lastErr = err;
      }
    }

    // Fallback terakhir dengan constraint video paling longgar
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
    } catch (err) {
      throw lastErr ?? err;
    }
  }

  async function startCamera(explicitCameraId?: string) {
    if (disabled || starting || scanningFile) return;
    setCameraError(null);
    setScanResultBanner(null);

    if (typeof window === 'undefined') return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        `Browser memblokir akses kamera pada alamat ${window.location.origin} karena bukan HTTPS/localhost. Buka lewat alamat HTTPS (Vercel) atau http://localhost:3000.`
      );
      return;
    }

    setStarting(true);

    try {
      stopStreamOnly();
      const runId = activeRunIdRef.current;

      const [jsQR, nativeDetector, stream] = await Promise.all([
        jsQrRef.current ? Promise.resolve(jsQrRef.current) : resolveJsQrDecoder(),
        nativeDetectorRef.current !== null
          ? Promise.resolve(nativeDetectorRef.current)
          : createNativeQrDetector(),
        acquireCameraStream(explicitCameraId),
      ]);

      if (activeRunIdRef.current !== runId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      jsQrRef.current = jsQR;
      nativeDetectorRef.current = nativeDetector;
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        throw new Error('Elemen video kamera tidak ditemukan.');
      }

      video.srcObject = stream;
      await video.play();

      const primaryTrack = stream.getVideoTracks()[0];
      if (primaryTrack) {
        const settings = primaryTrack.getSettings();
        const caps = primaryTrack.getCapabilities?.() as
          | (MediaTrackCapabilities & {
              focusMode?: string[];
              torch?: boolean;
            })
          | undefined;

        if (caps?.focusMode?.includes('continuous')) {
          try {
            await primaryTrack.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            });
          } catch {
            // abaikan jika perangkat tidak mendukung focusMode
          }
        }

        setTorchSupported(Boolean(caps?.torch));
        if (settings.width && settings.height) {
          setStreamInfo(`${settings.width}×${settings.height}`);
        }
        await refreshVideoDevices(settings.deviceId);
      }

      setCameraActive(true);
      scheduleScanLoop(runId);
    } catch (err) {
      stopStreamOnly();
      setCameraError(formatCameraError(err));
    } finally {
      setStarting(false);
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || disabled || scanningFile) return;

    setCameraError(null);
    setScanResultBanner(null);
    setScanningFile(true);
    try {
      stopStreamOnly();

      let decodedText: string | null = null;
      const bitmapUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Gagal memuat gambar QR.'));
          el.src = bitmapUrl;
        });

        const canvas = document.createElement('canvas');
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.floor(img.width * scale));
        canvas.height = Math.max(1, Math.floor(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          const nativeDetector = await createNativeQrDetector();
          if (nativeDetector) {
            try {
              const found = await nativeDetector.detect(canvas);
              if (found[0]?.rawValue) decodedText = found[0].rawValue;
            } catch {
              // lanjut ke jsQR
            }
          }

          if (!decodedText) {
            const jsQR = await resolveJsQrDecoder();
            decodedText = decodeCanvasWithJsQr(
              jsQR,
              ctx,
              canvas.width,
              canvas.height
            );
          }
        }
      } finally {
        URL.revokeObjectURL(bitmapUrl);
      }

      if (!decodedText) {
        const { Html5Qrcode: Html5QrcodeCtor, Html5QrcodeSupportedFormats } =
          await import('html5-qrcode');
        const fallbackScanner = new Html5QrcodeCtor(fallbackRegionId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        try {
          decodedText = await fallbackScanner.scanFile(file, false);
        } finally {
          try {
            fallbackScanner.clear();
          } catch {
            // abaikan
          }
        }
      }

      if (decodedText) {
        await submitDecodedToken(decodedText);
      } else {
        setCameraError(
          'QR Code tidak terbaca pada foto tersebut. Pastikan gambar QR jelas, tidak buram, dan seluruh kotak QR masuk penuh.'
        );
      }
    } catch {
      setCameraError(
        'QR Code tidak terbaca pada foto tersebut. Silakan foto ulang dengan pencahayaan cukup atau lakukan presensi manual di bawah.'
      );
    } finally {
      setScanningFile(false);
    }
  }

  const showViewport = cameraActive || starting;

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
              {cameras.map((cam) => (
                <option key={cam.deviceId} value={cam.deviceId}>
                  {cam.label}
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
              {torchSupported ? (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  className={
                    torchOn
                      ? 'inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600'
                      : 'inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50'
                  }
                >
                  <Flashlight className="h-3.5 w-3.5" />
                  {torchOn ? 'Matikan Lampu' : 'Lampu'}
                </button>
              ) : null}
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
                onClick={stopStreamOnly}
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

      {/* Viewport Video Live Scanner */}
      <div
        className={
          showViewport
            ? 'mx-auto mt-4 w-full max-w-md overflow-hidden rounded-2xl border-2 border-sky-300 bg-slate-950 shadow-sm'
            : 'hidden'
        }
      >
        <div className="relative aspect-4/3 w-full bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover"
          />

          {/* Bingkai bidik visual (pemindaian tetap membaca seluruh layar penuh) */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.28)] sm:h-56 sm:w-56" />
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center px-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              {processingScan
                ? 'QR terdeteksi — mencatat ke server...'
                : `Kamera aktif${streamInfo ? ` (${streamInfo})` : ''} • Arahkan QR ke bingkai`}
            </span>
          </div>
        </div>
      </div>

      {/* Hasil Scan Terakhir langsung di bawah kamera agar terlihat tanpa scroll */}
      {scanResultBanner ? (
        <div
          className={
            scanResultBanner.ok
              ? 'mt-3 flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900'
              : 'mt-3 flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900'
          }
        >
          {scanResultBanner.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{scanResultBanner.message}</span>
        </div>
      ) : null}

      <div id={fallbackRegionId} className="hidden" />
    </div>
  );
}

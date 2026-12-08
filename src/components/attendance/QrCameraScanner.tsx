'use client';

import { Camera, CameraOff, Loader2, QrCode } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';

interface QrCameraScannerProps {
  disabled?: boolean;
  onScanToken: (token: string) => Promise<void>;
}

interface Html5QrcodeInstance {
  start: (
    cameraIdOrConfig: string | { facingMode: string },
    configuration: { fps: number; qrbox: { width: number; height: number } },
    qrCodeSuccessCallback: (decodedText: string) => void,
    qrCodeErrorCallback?: () => void
  ) => Promise<null>;
  stop: () => Promise<void>;
  clear: () => void;
}

export function QrCameraScanner({
  disabled = false,
  onScanToken,
}: QrCameraScannerProps) {
  const regionId = useId().replace(/:/g, '_');
  const scannerRef = useRef<Html5QrcodeInstance | null>(null);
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
        // abaikan jika sudah berhenti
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

  async function startCamera(explicitCameraId?: string) {
    if (disabled || starting) return;
    setCameraError(null);
    setStarting(true);

    try {
      await stopCamera();
      const { Html5Qrcode } = await import('html5-qrcode');

      let targetCamId = explicitCameraId || selectedCameraId;
      if (!targetCamId) {
        try {
          const detected = await Html5Qrcode.getCameras();
          setCameras(detected);
          if (detected.length > 0) {
            const backCam = detected.find((c) =>
              /back|rear|environment|belakang/i.test(c.label)
            );
            targetCamId = (backCam ?? detected[0]).id;
            setSelectedCameraId(targetCamId);
          }
        } catch {
          // fallback ke facingMode environment
        }
      }

      const instance = new Html5Qrcode(regionId) as unknown as Html5QrcodeInstance;
      scannerRef.current = instance;

      await instance.start(
        targetCamId || { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
        },
        async (decodedText) => {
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
      );

      setCameraActive(true);
    } catch (err) {
      await stopCamera();
      setCameraError(
        err instanceof Error
          ? `Tidak dapat mengakses kamera: ${err.message}. Pastikan izin kamera di browser aktif atau gunakan input manual di bawah.`
          : 'Kamera gagal diaktifkan. Pastikan perangkat memiliki kamera dan izin browser aktif.'
      );
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0f294a] text-emerald-300">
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

          {cameraActive ? (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <CameraOff className="h-4 w-4" />
              Matikan Kamera
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled || starting}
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
        id={regionId}
        className={
          cameraActive
            ? 'mx-auto mt-4 max-w-sm overflow-hidden rounded-xl border border-slate-300 bg-slate-900'
            : 'hidden'
        }
      />
    </div>
  );
}

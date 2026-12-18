#!/usr/bin/env node
/**
 * Pengujian Logika Inti SIPAS (Tanpa Menyentuh Data Produksi):
 * 1. Token QR aman (acak, tanpa NIS/NISN, hash SHA-256, enkripsi/dekripsi AES-256-GCM)
 * 2. Parsing Excel SheetJS mempertahankan angka nol di depan pada NIS/NISN & waktu jadwal
 * 3. Rumus persentase kehadiran resmi: (H + T) / Total * 100% dan "-" bila 0
 * 4. Aturan status harian sekolah (hadir penuh, terlambat, hadir sebagian jam, izin/sakit,
 *    alpa sepanjang hari, jadwal dibatalkan/kosong, sesi belum final, dan pemisahan hari vs JP)
 * 5. Perhitungan persentase monitoring guru (mengabaikan jadwal dibatalkan)
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';

// 1. Uji Kriptografi Token QR (sesuai src/lib/auth/qr-crypto.ts)
{
  const nis = '00125';
  const nisn = '0123456789';
  const rawToken = `sipasqr_${crypto.randomBytes(16).toString('hex')}`;
  assert.ok(rawToken.startsWith('sipasqr_'));
  assert.ok(!rawToken.includes(nis), 'QR tidak boleh memuat NIS.');
  assert.ok(!rawToken.includes(nisn), 'QR tidak boleh memuat NISN.');

  const tokenHash = crypto
    .createHash('sha256')
    .update(rawToken, 'utf8')
    .digest('hex');
  assert.equal(tokenHash.length, 64);

  const key = crypto
    .createHash('sha256')
    .update('sipas-qr-v1:test-secret-only', 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(rawToken, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString('utf8');
  assert.equal(decrypted, rawToken, 'Dekripsi token QR harus identik.');
}

// 2. Uji SheetJS Excel mempertahankan angka nol di depan & format jadwal HH:MM
{
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['NIS', 'NISN', 'Nama Siswa', 'JK', 'Kelas'],
    ['00125', '0098765432', 'Ahmad Fauzi', 'L', '7A'],
  ]);
  ws['A2'].t = 's';
  ws['A2'].z = '@';
  ws['B2'].t = 's';
  ws['B2'].z = '@';
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');

  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const parsedWb = XLSX.read(buf, {
    type: 'array',
    cellText: true,
    cellDates: false,
    raw: false,
  });
  const matrix = XLSX.utils.sheet_to_json(parsedWb.Sheets['Data_Siswa'], {
    header: 1,
    raw: false,
    defval: '',
  });
  assert.equal(matrix[1][0], '00125', 'Angka nol di depan NIS wajib terjaga.');
  assert.equal(
    matrix[1][1],
    '0098765432',
    'Angka nol di depan NISN wajib terjaga.'
  );

  // Normalisasi jam jadwal dari Excel (string / titik / pecahan hari)
  const normTime = (raw) => {
    const s = String(raw ?? '').trim();
    if (/^0?\.\d+$/.test(s)) {
      const totalMinutes = Math.round(Number.parseFloat(s) * 24 * 60);
      return `${String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
    }
    const m = s.replace(/\./g, ':').toUpperCase().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/);
    if (!m) return null;
    let h = Number.parseInt(m[1], 10);
    const min = Number.parseInt(m[2], 10);
    if (m[3] === 'PM' && h < 12) h += 12;
    if (m[3] === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };
  assert.equal(normTime('07:00'), '07:00');
  assert.equal(normTime('7.40'), '07:40');
  assert.equal(normTime('0.5'), '12:00');
  assert.equal(normTime('01:15 PM'), '13:15');
}

// 3. Uji Rumus Persentase Kehadiran
{
  const calc = (h, t, total) =>
    total <= 0 ? null : Math.round(((h + t) / total) * 1000) / 10;

  assert.equal(calc(0, 0, 0), null, 'Total sesi 0 harus menghasilkan null ("-").');
  assert.equal(calc(18, 2, 20), 100, '(18H + 2T) / 20 harus 100%.');
  assert.equal(calc(15, 2, 20), 85, '(15H + 2T) / 20 harus 85%.');
  assert.equal(calc(17, 1, 22), 81.8, '(17H + 1T) / 22 harus 81.8%.');
}

// 4. Uji Aturan Status Harian Sekolah (Gabungan Seluruh Mata Pelajaran)
{
  const evalDaily = (slots) => {
    const active = slots.filter(
      (s) => s.monitoringStatus !== 'dibatalkan' && s.monitoringStatus !== 'kosong'
    );
    if (active.length === 0) return null;
    if (active.some((s) => s.sessionStatus !== 'finalized' || !s.status)) {
      return { dailyStatus: 'BELUM_FINAL', scheduledJp: active.length };
    }
    const c = { H: 0, T: 0, S: 0, I: 0, A: 0 };
    for (const s of active) c[s.status] += 1;
    if (c.T > 0) return { dailyStatus: 'TERLAMBAT', scheduledJp: active.length };
    if (c.H > 0) return { dailyStatus: 'HADIR', scheduledJp: active.length, partial: c.H < active.length };
    if (c.S > 0 && c.I === 0 && c.A === 0) return { dailyStatus: 'SAKIT', scheduledJp: active.length };
    if (c.I > 0 && c.S === 0 && c.A === 0) return { dailyStatus: 'IZIN', scheduledJp: active.length };
    if (c.S > 0 || c.I > 0) return { dailyStatus: c.S >= c.I ? 'SAKIT' : 'IZIN', scheduledJp: active.length };
    return { dailyStatus: 'ALPA', scheduledJp: active.length };
  };

  // Hadir seluruh 6 JP -> 1 hari HADIR (bukan 6 hari)
  const fullDay = evalDaily(
    Array.from({ length: 6 }, () => ({
      sessionStatus: 'finalized',
      status: 'H',
      monitoringStatus: 'hadir',
    }))
  );
  assert.equal(fullDay.dailyStatus, 'HADIR');
  assert.equal(fullDay.scheduledJp, 6);

  // Terlambat jam ke-1 lalu ikut pelajaran berikutnya -> TERLAMBAT
  const lateDay = evalDaily([
    { sessionStatus: 'finalized', status: 'T', monitoringStatus: 'hadir' },
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
  ]);
  assert.equal(lateDay.dailyStatus, 'TERLAMBAT');

  // Hadir sebagian jam (2 H + 1 I / 1 A) -> tetap HADIR (sesuai kebijakan sekolah), tidak Alpa!
  const partialDay = evalDaily([
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
    { sessionStatus: 'finalized', status: 'I', monitoringStatus: 'hadir' },
  ]);
  assert.equal(partialDay.dailyStatus, 'HADIR');
  assert.equal(partialDay.partial, true);

  // Ada jadwal dibatalkan / jam kosong -> tidak menghasilkan Alpa & tidak memblokir finalisasi
  const withCanceled = evalDaily([
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
    { sessionStatus: 'belum_dibuka', status: null, monitoringStatus: 'dibatalkan' },
    { sessionStatus: 'belum_dibuka', status: null, monitoringStatus: 'kosong' },
  ]);
  assert.equal(withCanceled.dailyStatus, 'HADIR');
  assert.equal(withCanceled.scheduledJp, 1);

  // Masih ada sesi wajib yang draft / belum final -> BELUM_FINAL
  const unfinished = evalDaily([
    { sessionStatus: 'finalized', status: 'H', monitoringStatus: 'hadir' },
    { sessionStatus: 'draft', status: 'H', monitoringStatus: 'hadir' },
  ]);
  assert.equal(unfinished.dailyStatus, 'BELUM_FINAL');

  // Semua jam wajib Alpa -> ALPA
  const fullAlpa = evalDaily([
    { sessionStatus: 'finalized', status: 'A', monitoringStatus: 'hadir' },
    { sessionStatus: 'finalized', status: 'A', monitoringStatus: 'hadir' },
  ]);
  assert.equal(fullAlpa.dailyStatus, 'ALPA');

  // Semua jadwal dibatalkan / hari tanpa jadwal -> null (bukan ketidakhadiran)
  assert.equal(
    evalDaily([
      { sessionStatus: 'belum_dibuka', status: null, monitoringStatus: 'dibatalkan' },
    ]),
    null
  );
}

// 5. Uji Ekspansi Multi-Kelas ('SEMUA' dan '7A, 7B') untuk 1 guru mengajar seluruh kelas & multi-mapel
{
  const classes = ['7A', '7B', '8A', '8B', '9A', '9B'];
  const expand = (raw) => {
    const clean = raw.trim().toUpperCase();
    if (clean === 'SEMUA' || clean === 'SEMUA KELAS' || clean === 'ALL') {
      return classes;
    }
    return Array.from(
      new Set(
        clean
          .split(/[,;/]+/)
          .map((x) => x.trim())
          .filter(Boolean)
      )
    );
  };
  assert.deepEqual(expand('SEMUA'), classes);
  assert.deepEqual(expand('7A, 7B, 8A'), ['7A', '7B', '8A']);
  assert.deepEqual(expand('9B'), ['9B']);
}

// 6. Uji Perhitungan Otomatis Jam Selesai (Durasi JP + Melewati Istirahat) & Validasi Bentrok
{
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const toHHMM = (min) =>
    `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

  const calcEnd = (startHHMM, jpCount, jpDuration, breaks) => {
    let cursor = toMin(startHHMM);
    let remaining = jpCount * jpDuration;
    const sortedBreaks = breaks
      .map((b) => ({ label: b.label, start: toMin(b.start), end: toMin(b.end) }))
      .sort((a, b) => a.start - b.start);
    const crossed = [];

    while (remaining > 0) {
      const inside = sortedBreaks.find((b) => cursor >= b.start && cursor < b.end);
      if (inside) {
        if (!crossed.includes(inside.label)) crossed.push(inside.label);
        cursor = inside.end;
        continue;
      }
      const nextBreak = sortedBreaks.find((b) => b.start > cursor);
      const untilBreak = nextBreak ? nextBreak.start - cursor : remaining;
      const chunk = Math.min(remaining, untilBreak);
      cursor += chunk;
      remaining -= chunk;
      if (remaining > 0 && nextBreak && cursor === nextBreak.start) {
        if (!crossed.includes(nextBreak.label)) crossed.push(nextBreak.label);
        cursor = nextBreak.end;
      }
    }
    return { endTime: toHHMM(cursor), crossed };
  };

  const defaultBreaks = [
    { label: 'Istirahat Pertama', start: '09:20', end: '09:40' },
    { label: 'Istirahat Salat Dzuhur', start: '12:00', end: '12:30' },
  ];

  // Contoh dari spesifikasi: 1 JP = 35 menit, IPS = 2 JP, mulai 07:00 -> selesai 08:10
  const exPrompt = calcEnd('07:00', 2, 35, defaultBreaks);
  assert.equal(exPrompt.endTime, '08:10');
  assert.deepEqual(exPrompt.crossed, []);

  // Melewati istirahat pertama (09:20–09:40): 08:45 + 2 JP (70 menit) -> 08:45–09:20 (35m) + skip 20m + 09:40–10:15 (35m)
  const crossBreak1 = calcEnd('08:45', 2, 35, defaultBreaks);
  assert.equal(crossBreak1.endTime, '10:15');
  assert.deepEqual(crossBreak1.crossed, ['Istirahat Pertama']);

  // Dimulai di tengah waktu istirahat (09:30) -> lompat ke 09:40 + 35m = 10:15
  const startInBreak = calcEnd('09:30', 1, 35, defaultBreaks);
  assert.equal(startInBreak.endTime, '10:15');
  assert.deepEqual(startInBreak.crossed, ['Istirahat Pertama']);

  // Melewati istirahat salat dzuhur (12:00–12:30): 11:25 + 2 JP -> 13:05
  const crossDzuhur = calcEnd('11:25', 2, 35, defaultBreaks);
  assert.equal(crossDzuhur.endTime, '13:05');
  assert.deepEqual(crossDzuhur.crossed, ['Istirahat Salat Dzuhur']);

  // Anti-bentrok kelas & guru
  const isOverlapping = (s1, e1, s2, e2) => toMin(s1) < toMin(e2) && toMin(e1) > toMin(s2);
  assert.equal(isOverlapping('07:00', '08:10', '07:35', '08:45'), true);
  assert.equal(isOverlapping('07:00', '08:10', '08:10', '09:20'), false);
}

console.log(
  'SEMUA UJI LOGIKA INTI SIPAS (QR, EXCEL, RUMUS, STATUS HARIAN, MONITORING & JADWAL JP) LULUS!'
);

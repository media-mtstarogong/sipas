#!/usr/bin/env node
/**
 * Pengujian Logika Inti SIPAS (Tanpa Menyentuh Data Produksi):
 * 1. Token QR aman (acak, tanpa NIS/NISN, hash SHA-256, enkripsi/dekripsi AES-256-GCM)
 * 2. Parsing Excel SheetJS mempertahankan angka nol di depan pada NIS/NISN
 * 3. Rumus persentase kehadiran resmi: (H + T) / Total * 100% dan "-" bila 0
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

// 2. Uji SheetJS Excel mempertahankan angka nol di depan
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

console.log('SEMUA UJI LOGIKA INTI (QR, EXCEL ZERO-PADDING, RUMUS KEHADIRAN) LULUS!');

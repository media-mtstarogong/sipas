# SIPAS — Sistem Informasi Presensi Siswa
**MTs Muhammadiyah Tarogong**

Aplikasi presensi siswa berbasis web menggunakan Next.js App Router, TypeScript, Tailwind CSS, dan Supabase (PostgreSQL, Auth, Row Level Security).

## 1. Instalasi & Konfigurasi Environment

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Salin `.env.example` menjadi `.env.local`, lalu isi dari **Supabase Dashboard > Project Settings > API Keys**:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://PROJECT_ID.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
   SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_KEY
   # Opsional (disarankan untuk produksi):
   SIPAS_QR_SECRET=RANDOM_SECRET_STRING_MIN_32_CHARS
   ```
   > **Keamanan:** Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` atau `SIPAS_QR_SECRET` pada variabel berawalan `NEXT_PUBLIC_` atau mengunggah `.env.local` ke GitHub.

## 2. Migrasi Database & RLS

Jalankan seluruh file migrasi SQL berikut secara berurutan di **Supabase SQL Editor**:

1. `supabase/migrations/202612070001_sipas_schema.sql`
2. `supabase/migrations/202612070002_sipas_rls_and_functions.sql`
3. `supabase/migrations/202612070003_sipas_seed_initial_master.sql`
4. `supabase/migrations/202612070004_grant_service_role.sql`
5. `supabase/migrations/202612070005_sipas_qr_and_teacher_attendance.sql`

## 3. Bootstrap Akun Administrator Awal

Setelah `.env.local` terisi dan migrasi selesai:

```bash
npm run bootstrap:admin -- --email admin@madrasah.sch.id --name "Nama Administrator"
```

## 4. Pengujian & Verifikasi

```bash
# Uji logika inti (token QR terenkripsi/hash, SheetJS leading zeros, rumus kehadiran)
npm run test:logic

# Uji RLS lintas role ke Supabase
npm run verify:rls

# Pemeriksaan TypeScript, ESLint, dan Build Produksi
npx tsc --noEmit
npm run lint
npm run build
```

Untuk menguji alur lengkap Migrasi `0005` (Guru Jam Pertama, Wali Kelas read-only, akun gabungan, Guru Pengganti, QR RLS, dan Finalisasi) tanpa meninggalkan data uji di database, jalankan `supabase/tests/stage6_full_verification.sql` di Supabase SQL Editor.

## 5. Deployment ke Vercel

1. Simpan repository proyek ke **GitHub privat** (pastikan `.env.local` tidak ikut ter-commit).
2. Hubungkan repository GitHub tersebut di **Vercel** (`Add New Project`).
3. Tambahkan seluruh Environment Variables pada **Vercel > Project Settings > Environment Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SIPAS_QR_SECRET` (disarankan menggunakan string acak 32+ karakter)
4. Deploy proyek dan catat domain produksi (mis. `https://sipas-mts.vercel.app`).
5. Buka **Supabase Dashboard > Authentication > URL Configuration**, lalu tambahkan URL Vercel ke **Site URL** dan **Redirect URLs** (`https://domain-anda.vercel.app/**`).
6. Uji login dengan akun Admin, Guru, Wali Kelas, dan Kepala Madrasah serta uji pemindaian QR melalui kamera HP (HTTPS).

## 6. Operasional & Backup

- Aktifkan backup otomatis pada proyek Supabase sesuai paket yang digunakan.
- Lakukan uji pemulihan (restore) secara berkala.
- Jangan membagikan satu akun bersama; buat akun terpisah di menu **Pengguna** dan gunakan penugasan gabungan bila satu orang merangkap Guru dan Wali Kelas.

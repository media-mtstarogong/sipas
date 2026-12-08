# Dokumen Spesifikasi dan Rencana Implementasi SIPAS

## MTs Muhammadiyah Tarogong

**Versi:** 1.0\
**Status:** Spesifikasi awal untuk implementasi\
**IDE tujuan:** Antigravity IDE\
**Stack:** Next.js App Router, TypeScript, Tailwind CSS, Supabase
PostgreSQL/Auth, Vercel

------------------------------------------------------------------------

## 1. Tujuan Proyek

Bangun **SIPAS (Sistem Informasi Presensi Siswa)** berbasis web untuk
menggantikan absensi manual berbasis kertas di MTs Muhammadiyah
Tarogong.

Sistem awal melayani sekitar 300 siswa dalam enam kelas:

-   7A
-   7B
-   8A
-   8B
-   9A
-   9B

Aplikasi harus responsif dan dapat digunakan melalui komputer, tablet,
maupun telepon genggam.

### Sasaran versi pertama

1.  Admin mengelola data pengguna, kelas, tahun pelajaran, dan siswa.
2.  Admin mengimpor data siswa dari Excel.
3.  Admin mengisi absensi siswa satu kali setiap hari untuk setiap
    kelas.
4.  Guru dapat melihat absensi kelas yang ditugaskan kepadanya.
5.  Wali kelas dapat melihat absensi kelas perwaliannya.
6.  Kepala madrasah dapat melihat laporan seluruh kelas.
7.  Pengguna yang berwenang dapat melihat dan mengunduh laporan
    Excel/PDF sesuai hak akses.
8.  Perubahan data absensi tercatat dalam audit log.

**Aturan inti:** pada versi 1.0 hanya Administrator yang boleh membuat,
mengubah, menghapus, dan memfinalisasi data absensi. Guru, wali kelas,
dan kepala madrasah hanya memiliki akses baca sesuai kewenangannya.

------------------------------------------------------------------------

## 2. Teknologi yang Direkomendasikan

  -------------------------------------------------------------------------
  Bagian                  Teknologi                 Kegunaan
  ----------------------- ------------------------- -----------------------
  Bahasa                  TypeScript                Bahasa utama aplikasi

  Framework               Next.js App Router        Frontend dan
                                                    server-side logic

  UI                      Tailwind CSS              Tampilan responsif

  Database                Supabase PostgreSQL       Penyimpanan data

  Autentikasi             Supabase Auth             Login dan sesi pengguna

  Keamanan data           PostgreSQL RLS            Pembatasan akses di
                                                    database

  Integrasi Supabase      `@supabase/ssr`,          Koneksi browser/server
                          `@supabase/supabase-js`   

  Impor/ekspor Excel      `xlsx` (SheetJS)          Membaca dan membuat
                                                    file Excel

  PDF                     `jspdf`,                  Membuat laporan PDF
                          `jspdf-autotable`         

  Ikon                    `lucide-react`            Ikon antarmuka

  Version control         GitHub                    Penyimpanan source code

  Hosting                 Vercel                    Deployment aplikasi
  -------------------------------------------------------------------------

Gunakan versi paket stabil yang kompatibel pada saat implementasi.
Periksa dokumentasi resmi sebelum memasang atau memperbarui dependensi.

------------------------------------------------------------------------

## 3. Peran dan Hak Akses

Terdapat empat role:

  -----------------------------------------------------------------------------------
  Fitur                            Admin           Guru           Wali         Kepala
  ----------------------- -------------- -------------- -------------- --------------
  Dashboard                   Semua data      Ringkasan      Ringkasan      Ringkasan
                                             kelas yang          kelas    semua kelas
                                             ditugaskan      perwalian 

  Lihat siswa                      Semua     Kelas yang          Kelas          Semua
                                             ditugaskan      perwalian 

  Impor/kelola siswa                  Ya          Tidak          Tidak          Tidak

  Kelola kelas/tahun                  Ya          Tidak          Tidak          Tidak
  pelajaran                                                            

  Kelola akun dan                     Ya          Tidak          Tidak          Tidak
  penugasan                                                            

  Input/edit/finalisasi               Ya          Tidak          Tidak          Tidak
  absensi                                                              

  Lihat absensi                    Semua     Kelas yang          Kelas          Semua
                                             ditugaskan      perwalian 

  Laporan                          Semua     Kelas yang          Kelas          Semua
                                             ditugaskan      perwalian 
  -----------------------------------------------------------------------------------

### Aturan keamanan role

-   Tidak ada pendaftaran publik.
-   Pengguna tidak boleh memilih atau mengubah role sendiri.
-   Akun dibuat oleh admin melalui proses server yang aman atau Supabase
    Dashboard saat bootstrap.
-   Jangan pernah mengirim Supabase `service_role` atau Secret Key ke
    browser.
-   Role dan status aktif dibaca dari tabel `profiles` di database,
    bukan dipercaya dari input browser.
-   Semua pemeriksaan akses harus dilakukan di server dan ditegakkan
    kembali oleh RLS.

------------------------------------------------------------------------

## 4. Alur Operasional Absensi

1.  Admin login.
2.  Admin membuka menu **Absensi Harian**.
3.  Admin memilih tanggal dan kelas.
4.  Sistem mengambil siswa aktif pada kelas tersebut.
5.  Sistem menampilkan seluruh siswa dengan status awal **Hadir**
    sebagai nilai awal pada formulir, belum disimpan.
6.  Admin mengubah status siswa yang sakit, izin, alpa, atau terlambat.
7.  Sistem memvalidasi bahwa setiap siswa hanya memiliki satu catatan
    untuk satu sesi.
8.  Admin menyimpan absensi sebagai `draft`.
9.  Admin memeriksa rekap dan kemudian memilih **Finalisasi**.
10. Setelah finalisasi, catatan tidak dapat diedit melalui alur normal.
11. Koreksi setelah finalisasi harus melalui tindakan khusus admin,
    meminta alasan koreksi, dan selalu tercatat di audit log.

### Kode status kehadiran

  Kode   Status
  ------ -----------
  H      Hadir
  S      Sakit
  I      Izin
  A      Alpa
  T      Terlambat

### Aturan bisnis absensi

-   Satu sesi absensi per kelas per tanggal.
-   Satu siswa hanya satu catatan pada sesi tersebut.
-   Siswa harus aktif dan berada di kelas yang sama dengan sesi.
-   Sesi harus terkait dengan tahun pelajaran yang mencakup tanggal
    absensi.
-   Jangan menganggap tanggal tanpa sesi sebagai alpa.
-   Hari libur, hari Minggu, dan tanggal tanpa sesi tidak dihitung
    sebagai ketidakhadiran.
-   Jangan memasang constraint database yang melarang akhir pekan secara
    mutlak; kegiatan sekolah atau jadwal khusus dapat berubah.
-   Gunakan zona waktu `Asia/Jakarta` untuk tampilan tanggal dan waktu.
-   Data historis absensi harus tetap merujuk pada siswa dan kelas yang
    benar walaupun siswa pindah kelas. Untuk kebutuhan riwayat yang
    kuat, simpan `class_id` pada catatan absensi dan jangan mengubah
    catatan lama saat siswa dipindahkan.

------------------------------------------------------------------------

## 5. Rancangan Database

Gunakan skema `public` dan UUID sebagai primary key.

### 5.1 Tabel `profiles`

Profil akun aplikasi, terhubung satu-ke-satu dengan `auth.users`.

  Kolom          Tipe               Aturan
  -------------- ------------------ ----------------------------------------------
  `id`           uuid               PK, FK ke `auth.users.id`, ON DELETE CASCADE
  `full_name`    text               wajib
  `role`         enum `user_role`   `admin`, `guru`, `wali`, `kepala`
  `is_active`    boolean            default true
  `created_at`   timestamptz        default now()
  `updated_at`   timestamptz        default now()

### 5.2 Tabel `academic_years`

  Kolom          Tipe          Aturan
  -------------- ------------- ------------------------------------
  `id`           uuid          PK
  `year_name`    text          unik, contoh `2026/2027`
  `start_date`   date          wajib
  `end_date`     date          wajib, lebih besar dari start_date
  `is_active`    boolean       default false
  `created_at`   timestamptz   default now()

Pastikan maksimal satu tahun pelajaran aktif pada satu waktu.

### 5.3 Tabel `classes`

  Kolom                   Tipe               Aturan
  ----------------------- ------------------ -------------------------------
  `id`                    uuid               PK
  `class_name`            text               unik, contoh 7A
  `grade`                 smallint/integer   hanya 7, 8, atau 9
  `homeroom_teacher_id`   uuid               FK ke `profiles.id`, nullable
  `created_at`            timestamptz        default now()

### 5.4 Tabel `students`

  Kolom          Tipe          Aturan
  -------------- ------------- ---------------------------
  `id`           uuid          PK
  `nis`          text          wajib dan unik
  `nisn`         text          nullable, unik jika diisi
  `full_name`    text          wajib
  `gender`       text          `L`, `P`, atau nullable
  `class_id`     uuid          FK ke `classes.id`
  `is_active`    boolean       default true
  `created_at`   timestamptz   default now()
  `updated_at`   timestamptz   default now()

NIS/NISN harus disimpan sebagai teks agar angka nol di depan tidak
hilang.

### 5.5 Tabel `class_teachers`

Penugasan guru pada satu atau beberapa kelas.

  Kolom          Tipe          Aturan
  -------------- ------------- ---------------------
  `id`           uuid          PK
  `teacher_id`   uuid          FK ke `profiles.id`
  `class_id`     uuid          FK ke `classes.id`
  `created_at`   timestamptz   default now()

Tambahkan unique constraint pada pasangan `(teacher_id, class_id)`.

### 5.6 Tabel `attendance_sessions`

Satu sesi absensi harian untuk satu kelas.

  Kolom                Tipe          Aturan
  -------------------- ------------- ---------------------------
  `id`                 uuid          PK
  `class_id`           uuid          FK ke `classes.id`
  `academic_year_id`   uuid          FK ke `academic_years.id`
  `attendance_date`    date          wajib
  `created_by`         uuid          FK ke `profiles.id`
  `session_status`     enum          `draft`, `finalized`
  `created_at`         timestamptz   default now()
  `updated_at`         timestamptz   default now()

Unique constraint `(class_id, attendance_date)` dan unique
`(id, class_id)` untuk mendukung FK komposit dari catatan absensi.

### 5.7 Tabel `attendance_records`

  Kolom          Tipe          Aturan
  -------------- ------------- ----------------------------
  `id`           uuid          PK
  `session_id`   uuid          bagian FK komposit ke sesi
  `class_id`     uuid          bagian FK komposit ke sesi
  `student_id`   uuid          FK ke `students.id`
  `status`       enum          `H`, `S`, `I`, `A`, `T`
  `notes`        text          nullable
  `created_at`   timestamptz   default now()
  `updated_at`   timestamptz   default now()

Tambahkan: - FK `(session_id, class_id)` ke
`attendance_sessions(id, class_id)`. - Unique
`(session_id, student_id)`. - Validasi bahwa
`students.class_id = attendance_records.class_id` pada saat
pencatatan. - Validasi bahwa sesi masih `draft` saat
insert/update/delete.

### 5.8 Tabel `attendance_logs`

Audit log perubahan catatan absensi.

  -----------------------------------------------------------------------
  Kolom                   Tipe                    Aturan
  ----------------------- ----------------------- -----------------------
  `id`                    uuid                    PK

  `record_id`             uuid                    nullable, jangan
                                                  gunakan cascade yang
                                                  menghilangkan audit

  `session_id`            uuid                    nullable

  `student_id`            uuid                    nullable

  `action`                text                    INSERT, UPDATE, DELETE,
                                                  CORRECTION, FINALIZE

  `old_data`              jsonb                   nullable

  `new_data`              jsonb                   nullable

  `changed_by`            uuid                    FK ke profil jika
                                                  memungkinkan

  `reason`                text                    wajib untuk koreksi
                                                  setelah finalisasi

  `changed_at`            timestamptz             default now()
  -----------------------------------------------------------------------

Audit log harus bersifat append-only bagi pengguna aplikasi. Pengguna
biasa tidak boleh mengubah atau menghapus log.

------------------------------------------------------------------------

## 6. Relasi Antar Tabel

``` text
auth.users
    |
    | 1:1
    v
profiles
    |-----------------------------|
    |                             |
    v                             v
classes                    class_teachers
    |
    | 1:N
    v
students

academic_years
    |
    | 1:N
    v
attendance_sessions
    |
    | 1:N
    v
attendance_records
    |
    | perubahan dicatat
    v
attendance_logs
```

Relasi tambahan: - `classes.homeroom_teacher_id` mengarah ke
`profiles.id`. - `class_teachers.teacher_id` mengarah ke
`profiles.id`. - `attendance_sessions.class_id` mengarah ke
`classes.id`. - `attendance_records.student_id` mengarah ke
`students.id`.

------------------------------------------------------------------------

## 7. Kebijakan RLS dan Keamanan

Aktifkan Row Level Security pada seluruh tabel yang dapat diakses
melalui API Supabase.

### Matriks kebijakan

  -----------------------------------------------------------------------
  Tabel                   SELECT                  INSERT/UPDATE/DELETE
  ----------------------- ----------------------- -----------------------
  `profiles`              akun sendiri, admin,    admin melalui proses
                          kepala sesuai kebutuhan aman

  `academic_years`        pengguna terautentikasi admin

  `classes`               admin/kepala semua;     admin
                          guru/wali kelas terkait 

  `students`              sesuai akses kelas      admin

  `class_teachers`        admin/kepala dan guru   admin
                          terkait                 

  `attendance_sessions`   sesuai akses kelas      admin

  `attendance_records`    sesuai akses kelas      admin hanya jika sesi
                                                  draft

  `attendance_logs`       admin dan kepala sesuai trigger database saja
                          kebijakan               
  -----------------------------------------------------------------------

### Fungsi akses yang disarankan

Implementasikan fungsi SQL `SECURITY DEFINER` secara hati-hati, dengan
`search_path` yang dikunci, untuk:

-   `is_admin()`
-   `is_principal()`
-   `can_view_class(class_id)`
-   fungsi pemeriksaan status akun aktif.

`can_view_class(class_id)` mengembalikan true jika: - pengguna adalah
admin aktif; - pengguna adalah kepala aktif; atau - pengguna adalah wali
kelas untuk kelas tersebut; atau - pengguna tercatat pada
`class_teachers` untuk kelas tersebut.

### Ketentuan keamanan tambahan

1.  Aktifkan RLS pada semua tabel.
2.  Berikan hak SQL `GRANT` hanya sesuai kebutuhan role database.
3.  Jangan membuat policy `USING (true)` untuk data siswa atau absensi.
4.  Jangan menaruh secret/service-role key pada client.
5.  Validasi role dan status akun di server.
6.  Terapkan pembatasan akses di server dan database.
7.  Cegah pengguna non-admin mengubah role sendiri.
8.  Buat proses bootstrap admin pertama melalui Supabase Dashboard atau
    script server tepercaya.
9.  Audit semua perubahan absensi.
10. Uji RLS menggunakan akun dengan role berbeda, bukan hanya akun
    admin.
11. Jangan mengandalkan penyembunyian tombol UI sebagai pengamanan.
12. Buat prosedur koreksi absensi final melalui fungsi database/RPC
    khusus yang memvalidasi admin, meminta alasan, dan menulis audit log
    secara atomik.

**Catatan implementasi:** jangan menyalin policy SQL secara membabi buta
tanpa pengujian. Pastikan setiap referensi kolom pada policy tidak
ambigu, fungsi `SECURITY DEFINER` tidak dapat disalahgunakan, dan
validasi kelas/sesi diterapkan pada INSERT maupun UPDATE. Trigger harus
menolak perubahan catatan pada sesi final, kecuali melalui prosedur
koreksi resmi.

------------------------------------------------------------------------

## 8. Data Awal

Masukkan enam kelas berikut:

  Nama kelas     Tingkat
  ------------ ---------
  7A                   7
  7B                   7
  8A                   8
  8B                   8
  9A                   9
  9B                   9

Tahun pelajaran awal dapat diisi `2026/2027`, dengan tanggal mulai dan
akhir yang harus dikonfirmasi sesuai kalender pendidikan madrasah.

Jangan membuat akun guru atau wali kelas sebelum data nama dan
penugasannya tersedia.

------------------------------------------------------------------------

## 9. Impor Data Siswa dari Excel

Admin mengunggah file `.xlsx` melalui halaman **Data Siswa \> Import
Excel**.

### Format kolom Excel

  Kolom        Wajib   Contoh
  ------------ ------- -------------
  NIS          Ya      00125
  NISN         Tidak   1234567890
  Nama Siswa   Ya      Ahmad Fauzi
  JK           Tidak   L
  Kelas        Ya      7A

### Alur impor yang wajib dibuat

1.  Admin memilih file Excel.
2.  Sistem membaca worksheet dan memetakan header.
3.  Sistem menampilkan preview data.
4.  Sistem memvalidasi NIS duplikat, NISN duplikat, nama kosong, gender
    tidak valid, dan kelas yang tidak dikenal.
5.  Sistem menampilkan jumlah baris valid dan bermasalah.
6.  Admin mengonfirmasi impor.
7.  Server melakukan validasi ulang.
8.  Data disimpan dalam transaksi/batch yang aman.
9.  Sistem menampilkan ringkasan berhasil/gagal dan menyediakan file
    hasil validasi.

Ketentuan: - Jangan menghapus data siswa lama ketika mengimpor file
baru. - Gunakan NIS sebagai kunci pencocokan untuk pembaruan data. -
Perubahan kelas siswa harus diperlakukan sebagai pemindahan kelas, bukan
mengubah catatan absensi historis. - Jangan menganggap file Excel selalu
memiliki nama sheet atau urutan kolom yang sama. - Batasi ukuran file
dan validasi tipe file di server. - Hindari menampilkan NISN lengkap
kepada role yang tidak membutuhkannya.

------------------------------------------------------------------------

## 10. Halaman dan Navigasi Aplikasi

Gunakan desain profesional, sederhana, bersih, dan responsif. Identitas
aplikasi:

**SIPAS --- Sistem Informasi Presensi Siswa**\
**MTs Muhammadiyah Tarogong**

### Menu utama

1.  Dashboard
2.  Data Siswa
3.  Data Kelas
4.  Absensi Harian
5.  Rekap Absensi
6.  Pengguna
7.  Tahun Pelajaran
8.  Pengaturan

Tampilkan menu sesuai role. Semua halaman terlindungi harus memeriksa
sesi dan hak akses di server.

### Dashboard

Tampilkan: - jumlah siswa aktif; - jumlah kelas; - ringkasan kehadiran
pada tanggal yang dipilih; - total H, S, I, A, T; - statistik kehadiran
per kelas; - tautan cepat ke input absensi dan laporan.

Jangan menghitung tanggal tanpa sesi sebagai alpa.

### Halaman Absensi Harian

Fitur: - pemilih tanggal; - pemilih kelas; - pencarian siswa; - tombol
"Hadir Semua"; - status H/S/I/A/T untuk setiap siswa; - kolom catatan; -
simpan sebagai draft; - pratinjau rekap jumlah status; - finalisasi; -
koreksi khusus admin dengan alasan dan audit log.

Sebelum finalisasi, pastikan semua siswa aktif pada kelas tersebut telah
memiliki satu catatan.

### Halaman Laporan

Filter: - tahun pelajaran; - kelas; - rentang tanggal; - siswa; - status
kehadiran.

Sediakan: - rekap harian; - rekap bulanan; - rekap per siswa; - rekap
per kelas; - ekspor Excel; - ekspor PDF.

Laporan harus menggunakan data sesi yang benar-benar tersedia. Hari
tanpa sesi tidak boleh otomatis dihitung sebagai alpa.

------------------------------------------------------------------------

## 11. Rumus Rekapitulasi

Jumlahkan catatan berdasarkan status:

-   H = Hadir
-   S = Sakit
-   I = Izin
-   A = Alpa
-   T = Terlambat

Untuk persentase kehadiran, gunakan rumus yang disepakati sekolah.
Rekomendasi awal:

``` text
Persentase kehadiran =
(Hadir + Terlambat) / Total sesi yang tercatat untuk siswa
× 100%
```

Tampilkan juga persentase hadir murni jika diperlukan:

``` text
Persentase hadir murni =
Hadir / Total sesi yang tercatat untuk siswa
× 100%
```

Jangan memasukkan tanggal tanpa sesi ke penyebut. Pastikan definisi
"hari efektif" dan perlakuan status terlambat dikonfirmasi kepada pihak
madrasah sebelum laporan resmi digunakan.

### Format PDF

PDF harus memuat: - logo madrasah jika disediakan; - nama madrasah; -
judul laporan; - tahun pelajaran; - kelas dan periode; - tabel rekap; -
tanggal cetak; - nama petugas; - ruang tanda tangan wali kelas dan
kepala madrasah.

------------------------------------------------------------------------

## 12. Struktur Folder Next.js

Gunakan struktur App Router berikut:

``` text
sipas-mts/
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   │   └── login/page.tsx
│   │   ├── (protected)/
│   │   │   ├── dashboard/page.tsx
│   │   │   ├── siswa/page.tsx
│   │   │   ├── siswa/import/page.tsx
│   │   │   ├── kelas/page.tsx
│   │   │   ├── absensi/page.tsx
│   │   │   ├── laporan/page.tsx
│   │   │   ├── pengguna/page.tsx
│   │   │   ├── tahun-pelajaran/page.tsx
│   │   │   └── layout.tsx
│   │   ├── api/
│   │   │   └── import-siswa/route.ts
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── layout/
│   │   ├── dashboard/
│   │   ├── students/
│   │   ├── attendance/
│   │   └── reports/
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts
│   │   │   ├── server.ts
│   │   │   └── middleware.ts
│   │   ├── auth/
│   │   ├── validations/
│   │   └── reports/
│   ├── types/
│   │   └── database.ts
│   └── middleware.ts
├── supabase/
│   └── migrations/
├── public/
├── .env.local
└── package.json
```

Gunakan migrasi SQL yang tersimpan di repository (`supabase/migrations`)
agar perubahan database dapat dilacak dan diterapkan ulang secara
konsisten.

------------------------------------------------------------------------

## 13. Inisialisasi Project

Jalankan di terminal Antigravity IDE:

``` bash
npx create-next-app@latest sipas-mts
cd sipas-mts

npm install @supabase/supabase-js @supabase/ssr
npm install xlsx jspdf jspdf-autotable
npm install lucide-react

npm run dev
```

Pilih konfigurasi: - TypeScript: Yes - ESLint: Yes - Tailwind CSS: Yes -
App Router: Yes - `src/` directory: Yes - Import alias: `@/*`

Buat file `.env.local`:

``` env
NEXT_PUBLIC_SUPABASE_URL=https://PROJECT_ID.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Catatan: nama variabel `NEXT_PUBLIC_SUPABASE_ANON_KEY` di atas dipakai
sebagai nama variabel aplikasi untuk menampung Publishable Key. Jangan
masukkan Secret Key atau `service_role` ke variabel `NEXT_PUBLIC_`.

Tambahkan variabel yang sama pada Environment Variables di Vercel saat
deployment.

Gunakan pola SSR Supabase terbaru dengan `createBrowserClient` dan
`createServerClient` dari `@supabase/ssr`. Terapkan pemeriksaan sesi dan
refresh cookie sesuai dokumentasi Supabase SSR dan versi Next.js yang
dipakai.

------------------------------------------------------------------------

## 14. Tahapan Implementasi

Kerjakan bertahap. Jangan membuat semua fitur sekaligus sebelum fondasi
database dan autentikasi diuji.

### Tahap 1 --- Fondasi database

1.  Buat project Supabase.
2.  Buat migration untuk enum dan tabel.
3.  Buat foreign key, unique constraint, index, dan trigger.
4.  Buat fungsi helper RLS.
5.  Buat policy RLS.
6.  Masukkan enam kelas dan tahun pelajaran.
7.  Buat akun admin pertama dengan proses bootstrap aman.
8.  Uji akses menggunakan akun berbeda.

**Kriteria selesai:** database konsisten, RLS aktif, dan akun non-admin
tidak dapat mengubah data.

### Tahap 2 --- Kerangka aplikasi dan autentikasi

1.  Buat project Next.js.
2.  Konfigurasi Supabase SSR.
3.  Buat halaman login/logout.
4.  Buat layout terlindungi.
5.  Buat pemeriksaan profil, role, dan status aktif.
6.  Buat sidebar dan navigasi sesuai role.

**Kriteria selesai:** pengguna dapat login, logout, dan hanya melihat
menu sesuai role.

### Tahap 3 --- Data master

1.  CRUD kelas.
2.  CRUD siswa.
3.  Import Excel dengan preview dan validasi.
4.  Manajemen akun pengguna.
5.  Penugasan guru dan wali kelas.

**Kriteria selesai:** sekitar 300 siswa dapat dimasukkan dan dikelola
tanpa duplikasi.

### Tahap 4 --- Absensi harian

1.  Pilih tanggal dan kelas.
2.  Ambil daftar siswa aktif.
3.  Form status kehadiran.
4.  Simpan draft.
5.  Validasi kelengkapan.
6.  Finalisasi.
7.  Koreksi khusus admin.
8.  Audit log.

**Kriteria selesai:** admin dapat mengisi dan memfinalisasi absensi
setiap kelas tanpa duplikasi atau salah kelas.

### Tahap 5 --- Dashboard dan laporan

1.  Statistik dashboard.
2.  Rekap harian.
3.  Rekap bulanan.
4.  Rekap per siswa dan kelas.
5.  Ekspor Excel.
6.  Ekspor PDF.

**Kriteria selesai:** angka laporan cocok dengan data sumber dan tidak
menghitung hari tanpa sesi sebagai alpa.

### Tahap 6 --- Pengujian dan deployment

1.  Uji semua role.
2.  Uji RLS langsung melalui API.
3.  Uji impor Excel yang valid dan tidak valid.
4.  Uji data ganda.
5.  Uji finalisasi dan koreksi.
6.  Uji laporan.
7.  Siapkan backup dan prosedur pemulihan.
8.  Deploy ke Vercel.
9.  Uji aplikasi dari HP dan komputer.
10. Pelatihan pengguna.

Estimasi awal sekitar 2--4 minggu, bergantung pada pengalaman
pengembang, kesiapan data, dan hasil pengujian.

------------------------------------------------------------------------

## 15. Pengujian Penerimaan (Acceptance Criteria)

Aplikasi belum boleh dinyatakan siap produksi sebelum semua poin berikut
lulus.

### Autentikasi dan role

-   [ ] Admin dapat login dan mengelola data.
-   [ ] Guru hanya dapat melihat kelas yang ditugaskan.
-   [ ] Wali kelas hanya dapat melihat kelas perwaliannya.
-   [ ] Kepala madrasah dapat melihat seluruh laporan.
-   [ ] Akun nonaktif tidak dapat mengakses aplikasi.
-   [ ] Pengguna tidak dapat menaikkan role sendiri.

### Data siswa

-   [ ] Enam kelas tersedia.
-   [ ] Impor Excel mendukung sekitar 300 siswa.
-   [ ] NIS duplikat ditolak atau ditangani sesuai mode update.
-   [ ] NIS/NISN mempertahankan angka nol di depan.
-   [ ] Kelas yang tidak dikenal ditolak.
-   [ ] Pemindahan kelas tidak mengubah histori absensi lama.

### Absensi

-   [ ] Satu sesi per kelas per tanggal.
-   [ ] Satu catatan per siswa per sesi.
-   [ ] H/S/I/A/T tersimpan benar.
-   [ ] Siswa tidak dapat dicatat pada sesi kelas yang salah.
-   [ ] Sesi draft dapat diperbaiki admin.
-   [ ] Sesi final tidak dapat diubah melalui jalur normal.
-   [ ] Koreksi final memerlukan alasan dan menghasilkan audit log.
-   [ ] Tidak ada hari tanpa sesi yang otomatis dianggap alpa.

### Laporan

-   [ ] Rekap harian akurat.
-   [ ] Rekap bulanan akurat.
-   [ ] Filter kelas dan periode berfungsi.
-   [ ] Excel dapat dibuka.
-   [ ] PDF dapat dicetak.
-   [ ] Hak akses laporan mengikuti role.

### Operasional

-   [ ] Tampilan responsif.
-   [ ] Pesan error mudah dipahami.
-   [ ] Loading dan empty state tersedia.
-   [ ] Backup database dan prosedur pemulihan telah diuji.
-   [ ] Tidak ada secret key pada source code publik.

------------------------------------------------------------------------

## 16. Deployment Vercel

1.  Simpan project di GitHub.
2.  Hubungkan repository dengan Vercel.
3.  Tambahkan environment variables Supabase.
4.  Deploy aplikasi.
5.  Konfigurasikan URL aplikasi pada Supabase Auth redirect URLs.
6.  Uji login, logout, refresh sesi, dan akses halaman.
7.  Pertimbangkan domain sekolah sendiri jika tersedia.

Contoh alamat awal:

``` text
https://sipas-mts.vercel.app
```

Nama domain tersebut hanya contoh; periksa ketersediaannya sebelum
digunakan.

### Operasional dan backup

-   Atur backup sesuai paket Supabase dan kebutuhan madrasah.
-   Uji pemulihan backup secara berkala.
-   Simpan source code dan migration SQL di GitHub privat.
-   Batasi akses ke dashboard Supabase dan Vercel.
-   Gunakan akun admin khusus, bukan akun bersama.
-   Dokumentasikan prosedur pergantian admin.

------------------------------------------------------------------------

## 17. Instruksi Utama untuk Antigravity IDE

**Salin instruksi berikut sebagai prompt awal di Antigravity IDE setelah
dokumen ini tersedia di workspace.**

> Anda bertindak sebagai Senior Full-Stack Developer dan Database
> Engineer.
>
> Bangun aplikasi SIPAS (Sistem Informasi Presensi Siswa) untuk MTs
> Muhammadiyah Tarogong berdasarkan seluruh spesifikasi dalam dokumen
> `SIPAS-Specification.md`.
>
> Teknologi wajib: Next.js App Router, TypeScript, Tailwind CSS,
> Supabase PostgreSQL, Supabase Auth, Supabase RLS, dan Vercel.
>
> Ketentuan pengerjaan:
>
> 1.  Baca seluruh dokumen spesifikasi sebelum menulis kode.
> 2.  Periksa versi paket dan dokumentasi resmi yang sesuai dengan versi
>     yang digunakan.
> 3.  Buat rencana implementasi dan struktur file terlebih dahulu.
> 4.  Kerjakan per tahap, dimulai dari migration database dan keamanan
>     RLS.
> 5.  Jangan membuat seluruh aplikasi dalam satu langkah besar.
> 6.  Buat file migration SQL yang dapat diulang dan dilacak di folder
>     `supabase/migrations`.
> 7.  Implementasikan autentikasi SSR Supabase dengan benar.
> 8.  Tegakkan role dan hak akses di server serta RLS database.
> 9.  Hanya admin yang boleh menulis absensi pada versi pertama.
> 10. Implementasikan impor Excel dengan preview, validasi, dan
>     konfirmasi.
> 11. Implementasikan draft, finalisasi, koreksi khusus admin, dan audit
>     log.
> 12. Implementasikan laporan Excel dan PDF.
> 13. Jangan menggunakan data siswa palsu dalam lingkungan produksi.
> 14. Jangan menaruh secret key di browser atau repository.
> 15. Setelah setiap tahap, jalankan pemeriksaan TypeScript, lint, dan
>     pengujian yang tersedia; perbaiki error sebelum melanjutkan.
> 16. Buat README berisi instalasi, konfigurasi environment, migration,
>     bootstrap admin, pengujian, dan deployment.
> 17. Jika ada keputusan yang belum ditentukan, tanyakan sebelum membuat
>     asumsi yang memengaruhi keamanan atau aturan absensi.
>
> Mulai dengan menganalisis spesifikasi dan menyusun rencana tahap
> pertama. Jangan langsung melakukan deployment atau menghapus data yang
> sudah ada.

------------------------------------------------------------------------

## 18. Dokumentasi Resmi

Gunakan dokumentasi berikut sebagai rujukan teknis:

-   Next.js: https://nextjs.org/docs
-   Supabase: https://supabase.com/docs
-   Supabase Auth SSR:
    https://supabase.com/docs/guides/auth/server-side/nextjs
-   Supabase Row Level Security:
    https://supabase.com/docs/guides/database/postgres/row-level-security
-   Vercel: https://vercel.com/docs
-   SheetJS: https://docs.sheetjs.com/
-   jsPDF: https://github.com/parallax/jsPDF

------------------------------------------------------------------------

## 19. Keputusan yang Masih Perlu Dikonfirmasi Sebelum Produksi

1.  Apakah absensi dilakukan setiap hari sekolah atau hanya pada hari
    tertentu?
2.  Apakah status terlambat dihitung sebagai hadir dalam persentase
    kehadiran resmi?
3.  Apakah koreksi absensi setelah finalisasi memerlukan persetujuan
    kepala madrasah atau cukup admin dengan alasan?
4.  Siapa nama dan akun wali kelas serta guru yang akan dimasukkan?
5.  Apakah laporan resmi memerlukan logo, kop, dan format tanda tangan
    tertentu?

**Prinsip akhir:** bangun versi pertama yang aman dan stabil terlebih
dahulu. Setelah digunakan dan dievaluasi, fitur seperti QR Code,
notifikasi orang tua, dan portal orang tua dapat ditambahkan pada versi
berikutnya.

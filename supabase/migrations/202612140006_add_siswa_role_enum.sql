-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 6 (Aman & Non-Destruktif):
--   Menambahkan nilai role 'siswa' ke enum public.user_role.
--   Dipisahkan dalam file tersendiri agar nilai enum baru langsung ter-commit
--   sebelum dipakai di kebijakan RLS & fungsi pada Migrasi 7.
-- ============================================================================

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'siswa';

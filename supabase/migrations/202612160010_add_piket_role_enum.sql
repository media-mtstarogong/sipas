-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 10: Menambahkan nilai enum 'piket' pada public.user_role
-- CATATAN: Dipisah ke file tersendiri karena PostgreSQL mewajibkan COMMIT
--          sebelum nilai enum baru dipakai di fungsi/policy.
-- ============================================================================

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'piket';

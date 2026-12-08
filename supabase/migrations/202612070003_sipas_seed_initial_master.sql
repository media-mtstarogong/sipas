-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Tahap 2 - Migrasi 3: Data Awal Enam Kelas dan Tahun Pelajaran Awal
-- Catatan: Tidak memasukkan data siswa palsu atau akun guru/wali fiktif.
-- ============================================================================

INSERT INTO public.classes (class_name, grade)
VALUES
  ('7A', 7),
  ('7B', 7),
  ('8A', 8),
  ('8B', 8),
  ('9A', 9),
  ('9B', 9)
ON CONFLICT (class_name) DO NOTHING;

-- Tahun pelajaran awal 2026/2027 (tanggal dapat disesuaikan dari menu Tahun Pelajaran)
INSERT INTO public.academic_years (year_name, start_date, end_date, is_active)
SELECT '2026/2027', DATE '2026-07-13', DATE '2027-06-30', NOT EXISTS (
  SELECT 1 FROM public.academic_years WHERE is_active = true
)
WHERE NOT EXISTS (
  SELECT 1 FROM public.academic_years WHERE year_name = '2026/2027'
);

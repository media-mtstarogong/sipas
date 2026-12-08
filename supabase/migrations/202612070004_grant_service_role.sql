-- ============================================================================
-- SIPAS - Patch Hak Akses Schema & Tabel untuk service_role
-- Jalankan migrasi ini di Supabase SQL Editor agar API server (service_role)
-- memiliki izin penuh pada seluruh tabel, sequence, dan fungsi di schema public.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

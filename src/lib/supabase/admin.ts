import { createClient } from '@supabase/supabase-js';
import { getSupabasePublicEnv } from './config';

/**
 * Membuat Supabase client dengan hak service_role HANYA untuk eksekusi sisi server
 * (Route Handler / Server Action khusus Admin).
 * DILARANG keras mengimpor atau memanggil modul ini dari Client Component.
 */
export function createAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Pelanggaran keamanan: createAdminClient() hanya boleh dijalankan di sisi server.'
    );
  }

  const { url, isConfigured } = getSupabasePublicEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!isConfigured || !url) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL belum dikonfigurasi pada environment server.'
    );
  }

  if (!serviceRoleKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY belum diatur pada environment server (.env.local).'
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

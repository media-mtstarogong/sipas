import { createBrowserClient } from '@supabase/ssr';
import { getSupabasePublicEnv } from './config';

export function createClient() {
  const { url, anonKey, isConfigured } = getSupabasePublicEnv();

  if (!isConfigured || !url || !anonKey) {
    throw new Error(
      'Konfigurasi Supabase belum tersedia. Lengkapi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY di file .env.local.'
    );
  }

  return createBrowserClient(url, anonKey);
}

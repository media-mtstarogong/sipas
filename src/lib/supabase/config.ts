export interface SupabasePublicEnv {
  url: string | undefined;
  anonKey: string | undefined;
  isConfigured: boolean;
}

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Membaca konfigurasi publik Supabase dari environment variables tanpa menyimpan atau mengarang kredensial.
 */
export function getSupabasePublicEnv(): SupabasePublicEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const isConfigured = isValidHttpUrl(url) && Boolean(anonKey && anonKey.length > 0);

  return {
    url: isConfigured ? url : undefined,
    anonKey: isConfigured ? anonKey : undefined,
    isConfigured,
  };
}

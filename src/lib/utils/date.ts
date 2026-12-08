export const APP_TIMEZONE = 'Asia/Jakarta';

/**
 * Mengembalikan tanggal hari ini dalam format YYYY-MM-DD sesuai zona waktu Asia/Jakarta.
 */
export function getJakartaDateISO(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Memformat tanggal ke tampilan bahasa Indonesia yang mudah dibaca (contoh: Senin, 7 Desember 2026).
 */
export function formatJakartaDateLong(date: Date | string = new Date()): string {
  const target = typeof date === 'string' ? new Date(`${date}T00:00:00+07:00`) : date;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: APP_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(target);
}

/**
 * Memformat tanggal dan waktu ke zona waktu Asia/Jakarta (WIB).
 */
export function formatJakartaDateTime(date: Date | string): string {
  const target = typeof date === 'string' ? new Date(date) : date;
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(target)} WIB`;
}

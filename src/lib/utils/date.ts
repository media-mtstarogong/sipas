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
 * Mengembalikan jam saat ini dalam format HH:MM (24 jam) zona Asia/Jakarta.
 */
export function getJakartaTimeHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

/**
 * Mengembalikan nomor hari ISO (1=Senin, 2=Selasa, 3=Rabu, 4=Kamis, 5=Jumat, 6=Sabtu, 7=Minggu)
 * dari string tanggal YYYY-MM-DD pada zona Asia/Jakarta.
 */
export function getIsoDayOfWeek(isoDate: string): number {
  const dt = new Date(`${isoDate}T12:00:00+07:00`);
  const day = dt.getUTCDay(); // Karena T12:00+07:00 = 05:00 UTC pada tanggal yang sama
  return day === 0 ? 7 : day;
}

/**
 * Menambahkan/mengurangi hari pada string YYYY-MM-DD.
 */
export function addDaysToIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Mengembalikan rentang Senin..Jumat untuk minggu dari tanggal target.
 */
export function getSchoolWeekRange(isoDate: string): {
  startDate: string;
  endDate: string;
} {
  const dow = getIsoDayOfWeek(isoDate); // 1..7
  const diffToMonday = -(dow - 1);
  const monday = addDaysToIso(isoDate, diffToMonday);
  const friday = addDaysToIso(monday, 4);
  return { startDate: monday, endDate: friday };
}

/**
 * Memotong detik dari string waktu SQL `07:30:00` menjadi `07:30`.
 */
export function formatTimeShort(value: string | null | undefined): string {
  if (!value) return '--:--';
  return value.slice(0, 5);
}

/**
 * Memformat tanggal ke tampilan bahasa Indonesia yang mudah dibaca (contoh: Senin, 7 Desember 2026).
 */
export function formatJakartaDateLong(date: Date | string = new Date()): string {
  const target =
    typeof date === 'string' ? new Date(`${date}T00:00:00+07:00`) : date;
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

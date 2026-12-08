export const KOP_SURAT_DATA = {
  organizationLine1: 'MAJELIS PENDIDIKAN DASAR DAN MENENGAH MUHAMMADIYAH',
  organizationLine2: 'CABANG PANAWUAN-DAERAH GARUT',
  schoolName: 'MTs MUHAMMADIYAH TAROGONG',
  accreditationStatus: 'STATUS : TERAKREDITASI B',
  accreditationDecree:
    'Badan Akreditasi Nasional Sekolah/Madrasah Provinsi Jawa Barat Nomor : 555/BAN-SM/SK/2023',
  address:
    'Alamat : Kp. Panawuan No. 23 Tlp. (0262) 2800708 Kel. Sukajaya Tarogong Kidul-Garut',
  emblemPath: '/images/kop-emblem.jpg',
} as const;

let cachedEmblemDataUrl: string | null = null;

/**
 * Memuat gambar logo resmi kop surat (/images/kop-emblem.jpg) sebagai Data URL
 * dan base64 murni untuk dipakai bersama oleh ekspor PDF (jsPDF) & Excel (ExcelJS).
 */
export async function loadKopEmblem(): Promise<{
  dataUrl: string;
  base64: string;
} | null> {
  if (typeof window === 'undefined') return null;

  if (!cachedEmblemDataUrl) {
    try {
      const response = await fetch(KOP_SURAT_DATA.emblemPath);
      if (!response.ok) return null;
      const blob = await response.blob();
      cachedEmblemDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Gagal membaca logo kop surat'));
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }

  const commaIndex = cachedEmblemDataUrl.indexOf(',');
  const base64 =
    commaIndex >= 0
      ? cachedEmblemDataUrl.slice(commaIndex + 1)
      : cachedEmblemDataUrl;

  return {
    dataUrl: cachedEmblemDataUrl,
    base64,
  };
}

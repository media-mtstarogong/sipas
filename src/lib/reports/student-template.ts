import * as XLSX from 'xlsx';

export interface TemplateClassOption {
  class_name: string;
}

/**
 * Mengunduh file template Excel (.xlsx) resmi untuk impor siswa SIPAS.
 * Kolom NIS dan NISN diformat sebagai teks (@) agar angka nol di depan terjaga.
 */
export function downloadStudentImportTemplate(
  classes: TemplateClassOption[]
): void {
  const wb = XLSX.utils.book_new();
  const defaultClass = classes[0]?.class_name ?? '7A';

  const ws = XLSX.utils.aoa_to_sheet([
    ['NIS', 'NISN', 'Nama Siswa', 'JK', 'Kelas'],
    ['00125', '0123456789', 'Ahmad Fauzi (Contoh - Hapus atau ganti baris ini)', 'L', defaultClass],
  ]);

  // Format sel A2:B501 sebagai teks (@) agar angka nol di depan tidak hilang saat diketik di Excel
  for (let row = 2; row <= 501; row += 1) {
    for (const col of ['A', 'B'] as const) {
      const ref = `${col}${row}`;
      if (!ws[ref]) {
        ws[ref] = { t: 's', v: '', z: '@' };
      } else {
        ws[ref].t = 's';
        ws[ref].z = '@';
      }
    }
  }
  ws['!ref'] = 'A1:E501';
  ws['!cols'] = [
    { wch: 16 },
    { wch: 18 },
    { wch: 36 },
    { wch: 8 },
    { wch: 12 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');

  // Sheet kedua: Petunjuk pengisian & daftar kelas valid
  const guideRows: Array<[string, string, string]> = [
    ['Kolom', 'Wajib', 'Ketentuan Pengisian'],
    ['NIS', 'Ya', 'Nomor Induk Siswa unik (disimpan sebagai teks; nol di depan dipertahankan).'],
    ['NISN', 'Tidak', 'Nomor Induk Siswa Nasional unik jika diisi (teks).'],
    ['Nama Siswa', 'Ya', 'Nama lengkap siswa sesuai buku induk / ijazah.'],
    ['JK', 'Tidak', 'Isi L (Laki-laki) atau P (Perempuan).'],
    ['Kelas', 'Ya', 'Harus sama persis dengan daftar kelas aktif di bawah ini.'],
    ['', '', ''],
    ['Daftar Kelas Terdaftar', 'Tingkat / Catatan', ''],
    ...classes.map((c): [string, string, string] => [
      c.class_name,
      'Gunakan penulisan persis seperti kolom A',
      '',
    ]),
  ];

  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 62 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Petunjuk_&_Kelas');

  XLSX.writeFile(wb, 'Template_Impor_Siswa_SIPAS.xlsx');
}

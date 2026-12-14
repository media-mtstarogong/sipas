import * as XLSX from 'xlsx';

export interface AccountTemplateStudentRow {
  nis: string;
  full_name: string;
  class_name: string;
}

/**
 * Mengunduh template Excel (.xlsx) untuk pembuatan massal akun Siswa / Orang Tua.
 * Jika ada siswa aktif yang belum memiliki akun, daftar NIS & namanya langsung
 * diisikan otomatis agar Admin cukup melengkapi kolom Password Awal (dan Email opsional).
 */
export function downloadStudentAccountTemplate(
  studentsWithoutAccount: AccountTemplateStudentRow[]
): void {
  const wb = XLSX.utils.book_new();

  const headerRow = [
    'NIS',
    'Nama Pemilik Akun',
    'Email Login (Opsional)',
    'Password Awal',
  ];

  const dataRows =
    studentsWithoutAccount.length > 0
      ? studentsWithoutAccount.map((st) => [
          st.nis,
          `${st.full_name} (Kelas ${st.class_name})`,
          '',
          '',
        ])
      : [
          ['00125', 'Ahmad Fauzi (Contoh - Ganti NIS & Password)', '', 'Sipas12345'],
        ];

  const ws = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);

  const maxRow = Math.max(501, dataRows.length + 20);
  for (let row = 2; row <= maxRow; row += 1) {
    for (const col of ['A', 'C', 'D'] as const) {
      const ref = `${col}${row}`;
      if (!ws[ref]) {
        ws[ref] = { t: 's', v: '', z: '@' };
      } else {
        ws[ref].t = 's';
        ws[ref].z = '@';
      }
    }
  }
  ws['!ref'] = `A1:D${maxRow}`;
  ws['!cols'] = [
    { wch: 16 },
    { wch: 36 },
    { wch: 30 },
    { wch: 20 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Akun_Siswa');

  const guideRows = [
    ['PETUNJUK PENGISIAN TEMPLATE AKUN SISWA / ORANG TUA'],
    ['MTs Muhammadiyah Tarogong — SIPAS'],
    [],
    ['Kolom', 'Wajib?', 'Keterangan'],
    [
      'NIS',
      'Wajib',
      'Isi NIS sesuai data siswa aktif di SIPAS (angka 0 di depan dijaga otomatis).',
    ],
    [
      'Nama Pemilik Akun',
      'Opsional',
      'Nama tampilan pada akun (jika dikosongkan otomatis memakai nama siswa).',
    ],
    [
      'Email Login (Opsional)',
      'Opsional',
      'Boleh dikosongkan. Jika kosong, orang tua login cukup mengetik NIS anak. Jika diisi Gmail orang tua, orang tua dapat login memakai Gmail tersebut.',
    ],
    [
      'Password Awal',
      'Wajib (Akun Baru)',
      'Minimal 8 karakter (contoh: Mts2026#01). Saat memperbarui akun lama, boleh dikosongkan jika tidak mengganti password.',
    ],
  ];

  const guideWs = XLSX.utils.aoa_to_sheet(guideRows);
  guideWs['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 76 }];
  XLSX.utils.book_append_sheet(wb, guideWs, 'Petunjuk');

  XLSX.writeFile(wb, 'Template_Akun_Siswa_OrangTua_SIPAS.xlsx');
}

export interface ImportedAccountSummaryRow {
  nis: string;
  studentName: string;
  className: string;
  loginIdentifier: string;
  statusLabel: string;
  note: string;
}

export function downloadImportedAccountSummary(
  rows: ImportedAccountSummaryRow[]
): void {
  const wb = XLSX.utils.book_new();
  const sheetRows: Array<Array<string | number>> = [
    ['RINGKASAN HASIL PEMBUATAN AKUN SISWA / ORANG TUA - SIPAS MTs MUHAMMADIYAH TAROGONG'],
    [],
    ['No', 'NIS', 'Nama Siswa', 'Kelas', 'Login (NIS / Email)', 'Status', 'Keterangan'],
    ...rows.map((r, idx) => [
      idx + 1,
      r.nis,
      r.studentName,
      r.className,
      r.loginIdentifier,
      r.statusLabel,
      r.note,
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  for (let i = 0; i < rows.length; i += 1) {
    const cellRef = `B${4 + i}`;
    if (ws[cellRef]) {
      ws[cellRef].t = 's';
      ws[cellRef].z = '@';
    }
    const loginRef = `E${4 + i}`;
    if (ws[loginRef]) {
      ws[loginRef].t = 's';
      ws[loginRef].z = '@';
    }
  }
  ws['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 30 },
    { wch: 10 },
    { wch: 30 },
    { wch: 18 },
    { wch: 36 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Akun_Terdaftar');
  XLSX.writeFile(wb, 'Hasil_Akun_Siswa_OrangTua_SIPAS.xlsx');
}

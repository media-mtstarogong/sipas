import type * as ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { KOP_SURAT_DATA, loadKopEmblem } from '@/lib/reports/kop-surat';
import {
  calculateScheduleTimeWindow,
  DEFAULT_SCHEDULE_SETTINGS,
  type ScheduleSettingsView,
} from '@/lib/schedules/time-calculator';
import { formatTimeShort } from '@/lib/utils/date';

export interface ScheduleTemplateReferences {
  activeYearName: string;
  academicYears: Array<{ year_name: string; is_active: boolean }>;
  classes: Array<{ class_name: string }>;
  subjects: Array<{ subject_code: string; subject_name: string }>;
  teachers: Array<{ full_name: string; role: string }>;
  settings?: ScheduleSettingsView;
}

export interface ScheduleExportItem {
  academicYearName: string;
  dayLabel: string;
  periodNumber: number;
  jpCount?: number;
  startTime: string;
  endTime: string;
  className: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  isActive: boolean;
}

/**
 * Mengunduh Template Excel resmi untuk Impor Jadwal Pelajaran (Senin–Jumat).
 * Menggunakan Jumlah JP dan Jam Mulai agar Jam Selesai otomatis dihitung sesuai durasi & istirahat,
 * serta mencontohkan jadwal non-bentrok untuk 1 guru lintas kelas & multi-mapel.
 */
export function downloadScheduleImportTemplate(
  refs: ScheduleTemplateReferences
): void {
  const wb = XLSX.utils.book_new();
  const sampleYear = refs.activeYearName || '2026/2027';
  const settings = refs.settings ?? DEFAULT_SCHEDULE_SETTINGS;
  const jpDuration = settings.jp_duration_minutes || 35;
  const firstStart = settings.school_start_time || '07:00';

  const clsList =
    refs.classes.length > 0
      ? refs.classes.map((c) => c.class_name)
      : ['7A', '7B', '8A', '8B', '9A', '9B'];
  const sampleTeacher1 = refs.teachers[0]?.full_name ?? 'Ahmad Suryana, S.Pd';
  const sampleTeacher2 = refs.teachers[1]?.full_name ?? sampleTeacher1;
  const sampleSub1Code = refs.subjects[0]?.subject_code ?? 'IPS';
  const sampleSub1Name = refs.subjects[0]?.subject_name ?? 'Ilmu Pengetahuan Sosial';
  const sampleSub2Code = refs.subjects[1]?.subject_code ?? 'MTK';
  const sampleSub2Name = refs.subjects[1]?.subject_name ?? 'Matematika';

  const slot1 = calculateScheduleTimeWindow({
    startTime: firstStart,
    jpCount: 2,
    jpDurationMinutes: jpDuration,
    breaks: settings.breaks,
  });
  const slot1End = slot1.ok ? slot1.endTime : '08:10';

  const slot2 = calculateScheduleTimeWindow({
    startTime: slot1End,
    jpCount: 2,
    jpDurationMinutes: jpDuration,
    breaks: settings.breaks,
  });
  const slot2End = slot2.ok ? slot2.endTime : '09:40';

  const days = ['Senin', 'Selasa', 'Rabu'];
  const sampleRows: Array<Array<string | number>> = [
    [
      'Tahun Pelajaran',
      'Hari',
      'Jam Mulai',
      'Jumlah JP',
      'Jam Selesai',
      'Kelas',
      'Kode Mapel',
      'Nama Mata Pelajaran',
      'Nama Guru Pengampu',
      'Status',
    ],
  ];

  // Contoh 1 guru mengajar mapel pertama di seluruh kelas tanpa bentrok jam mengajar
  clsList.forEach((clsName, idx) => {
    const day = days[Math.floor(idx / 2) % days.length];
    const isFirstSlot = idx % 2 === 0;
    const start = isFirstSlot ? firstStart : slot1End;
    const end = isFirstSlot ? slot1End : slot2End;
    sampleRows.push([
      sampleYear,
      day,
      start,
      2,
      end,
      clsName,
      sampleSub1Code,
      sampleSub1Name,
      sampleTeacher1,
      'Aktif',
    ]);
  });

  // Contoh guru yang sama mengampu mapel kedua pada hari berbeda dan guru kedua di kelas lain
  sampleRows.push([
    sampleYear,
    'Kamis',
    firstStart,
    2,
    slot1End,
    clsList[0] ?? '7A',
    sampleSub2Code,
    sampleSub2Name,
    sampleTeacher1,
    'Aktif',
  ]);
  sampleRows.push([
    sampleYear,
    'Kamis',
    firstStart,
    2,
    slot1End,
    clsList[1] ?? clsList[0] ?? '7B',
    sampleSub2Code,
    sampleSub2Name,
    sampleTeacher2 === sampleTeacher1 ? 'Guru Kedua' : sampleTeacher2,
    'Aktif',
  ]);

  const ws = XLSX.utils.aoa_to_sheet(sampleRows);

  // Format kolom Tahun, Jam Mulai, dan Jam Selesai sebagai teks agar HH:MM tidak berubah
  for (let row = 2; row <= 501; row += 1) {
    for (const col of ['A', 'C', 'E'] as const) {
      const ref = `${col}${row}`;
      if (!ws[ref]) {
        ws[ref] = { t: 's', v: '', z: '@' };
      } else {
        ws[ref].t = 's';
        ws[ref].z = '@';
      }
    }
  }
  ws['!ref'] = 'A1:J501';
  ws['!cols'] = [
    { wch: 18 },
    { wch: 11 },
    { wch: 12 },
    { wch: 11 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 30 },
    { wch: 11 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Jadwal_Pelajaran');

  const breakSummary =
    settings.breaks.length > 0
      ? settings.breaks
          .map((b) => `${b.label} (${b.start_time}–${b.end_time})`)
          .join(', ')
      : 'Belum ada istirahat';

  const refRows: Array<[string, string, string]> = [
    ['Kolom Template', 'Wajib', 'Ketentuan Pengisian'],
    [
      'Tahun Pelajaran',
      'Opsional',
      'Kosongkan untuk memakai Tahun Pelajaran aktif, atau tulis persis sesuai daftar di bawah.',
    ],
    ['Hari', 'Ya', 'Isi salah satu: Senin, Selasa, Rabu, Kamis, atau Jumat.'],
    ['Jam Mulai', 'Ya', `Format 24 jam HH:MM (mulai default: ${firstStart}).`],
    [
      'Jumlah JP',
      'Ya',
      `Angka 1–12. Pengaturan saat ini: 1 JP = ${jpDuration} menit.`,
    ],
    [
      'Jam Selesai',
      'Opsional',
      `Boleh dikosongkan agar sistem otomatis menghitung dari Jam Mulai + Jumlah JP serta melewati waktu istirahat (${breakSummary}).`,
    ],
    [
      'Kelas',
      'Ya',
      'Tulis satu nama kelas per baris (mis. 7A). Sistem menolak jadwal bentrok untuk guru atau kelas yang sama pada jam yang sama.',
    ],
    [
      'Kode Mapel & Nama Mata Pelajaran',
      'Ya',
      'Satu guru boleh mengampu beberapa mata pelajaran berbeda pada jadwal yang tidak bentrok.',
    ],
    [
      'Nama Guru Pengampu',
      'Ya',
      'Satu guru dapat mengajar di seluruh kelas (7A–9B) pada jam yang berbeda. Tulis nama persis sesuai daftar staf di bawah.',
    ],
    ['Status', 'Opsional', 'Isi Aktif atau Nonaktif (default Aktif).'],
    ['', '', ''],
    ['=== DAFTAR KELAS ===', '=== TAHUN PELAJARAN ===', '=== MATA PELAJARAN TERDAFTAR ==='],
  ];

  const maxLen = Math.max(
    refs.classes.length,
    refs.academicYears.length,
    refs.subjects.length
  );

  for (let i = 0; i < maxLen; i += 1) {
    refRows.push([
      refs.classes[i]?.class_name ?? '',
      refs.academicYears[i]
        ? `${refs.academicYears[i].year_name}${refs.academicYears[i].is_active ? ' (Aktif)' : ''}`
        : '',
      refs.subjects[i]
        ? `${refs.subjects[i].subject_code} — ${refs.subjects[i].subject_name}`
        : '',
    ]);
  }

  refRows.push(['', '', '']);
  refRows.push(['=== DAFTAR NAMA GURU / STAF AKTIF ===', 'Peran Utama', '']);
  for (const t of refs.teachers) {
    refRows.push([t.full_name, t.role, '']);
  }

  const refWs = XLSX.utils.aoa_to_sheet(refRows);
  refWs['!cols'] = [{ wch: 36 }, { wch: 24 }, { wch: 76 }];
  XLSX.utils.book_append_sheet(wb, refWs, 'Referensi_Sistem');

  XLSX.writeFile(wb, 'Template_Jadwal_Pelajaran_SIPAS.xlsx');
}

/**
 * Mengekspor jadwal pelajaran aktif ke Excel (.xlsx) dengan Kop Surat resmi MTs Muhammadiyah Tarogong.
 */
export async function exportSchedulesToExcel(params: {
  academicYearName: string;
  filterSummary: string;
  printedAtLabel: string;
  printedByName: string;
  items: ScheduleExportItem[];
}): Promise<void> {
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => ExcelJS.Workbook;
    default?: { Workbook?: new () => ExcelJS.Workbook };
  };
  const WorkbookCtor = mod.Workbook ?? mod.default?.Workbook;
  if (!WorkbookCtor) throw new Error('ExcelJS gagal dimuat.');

  const wb = new WorkbookCtor();
  const ws = wb.addWorksheet('Jadwal_Pelajaran');
  const lastCol = 10;

  const emblem = await loadKopEmblem();
  if (emblem) {
    const imageId = wb.addImage({
      base64: emblem.base64,
      extension: 'jpeg',
    });
    ws.addImage(imageId, {
      tl: { col: 1.05, row: 0.2 },
      ext: { width: 76, height: 74 },
      editAs: 'oneCell',
    });
  }

  const kopRows = [
    { text: KOP_SURAT_DATA.organizationLine1, size: 11, height: 17, bold: false },
    { text: KOP_SURAT_DATA.organizationLine2, size: 11, height: 17, bold: false },
    { text: KOP_SURAT_DATA.schoolName, size: 16, height: 23, bold: true },
    { text: KOP_SURAT_DATA.accreditationStatus, size: 12, height: 18, bold: true },
    { text: KOP_SURAT_DATA.accreditationDecree, size: 9, height: 15, bold: false },
    { text: KOP_SURAT_DATA.address, size: 10, height: 18, bold: false },
  ];

  kopRows.forEach((item, idx) => {
    const r = idx + 1;
    const row = ws.getRow(r);
    row.height = item.height;
    ws.mergeCells(r, 1, r, lastCol);
    const cell = row.getCell(1);
    cell.value = item.text;
    cell.font = {
      name: 'Times New Roman',
      size: item.size,
      bold: item.bold,
      color: { argb: 'FF0F172A' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  for (let col = 1; col <= lastCol; col += 1) {
    ws.getCell(6, col).border = {
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
    };
  }
  ws.getRow(7).height = 8;

  ws.mergeCells(8, 1, 8, lastCol);
  const titleCell = ws.getCell(8, 1);
  titleCell.value = `JADWAL PELAJARAN RESMI — ${params.academicYearName}`;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(9, 1, 9, lastCol);
  const metaCell = ws.getCell(9, 1);
  metaCell.value = `Filter: ${params.filterSummary} | Dicetak: ${params.printedAtLabel} oleh ${params.printedByName}`;
  metaCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };

  const headerRow = ws.getRow(11);
  headerRow.height = 24;
  const headers = [
    'Tahun Pelajaran',
    'Hari',
    'Jumlah JP',
    'Jam Mulai',
    'Jam Selesai',
    'Kelas',
    'Kode Mapel',
    'Nama Mata Pelajaran',
    'Nama Guru Pengampu',
    'Status',
  ];
  headers.forEach((h, i) => {
    const c = headerRow.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  params.items.forEach((item, idx) => {
    const row = ws.getRow(12 + idx);
    row.height = 20;
    const vals = [
      item.academicYearName,
      item.dayLabel,
      `${item.jpCount ?? 1} JP`,
      formatTimeShort(item.startTime),
      formatTimeShort(item.endTime),
      item.className,
      item.subjectCode,
      item.subjectName,
      item.teacherName,
      item.isActive ? 'Aktif' : 'Nonaktif',
    ];
    vals.forEach((val, colIdx) => {
      const c = row.getCell(colIdx + 1);
      c.value = val;
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      c.alignment = {
        horizontal:
          colIdx === 1 || colIdx === 2 || colIdx === 3 || colIdx === 4 || colIdx === 5 || colIdx === 6 || colIdx === 9
            ? 'center'
            : 'left',
        vertical: 'middle',
      };
      c.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  });

  ws.columns = [
    { width: 17 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 9 },
    { width: 13 },
    { width: 28 },
    { width: 28 },
    { width: 11 },
  ];

  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Jadwal_Pelajaran_SIPAS_${params.academicYearName.replace(/\//g, '-')}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

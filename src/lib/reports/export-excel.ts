import type * as ExcelJS from 'exceljs';
import {
  formatAttendancePercentage,
  type StatusCounts,
  type StudentRecapRow,
} from '@/lib/reports/attendance-aggregation';
import type {
  ReportExportMeta,
  StudentDailyDetailExportRow,
} from '@/lib/reports/export-pdf';
import { KOP_SURAT_DATA, loadKopEmblem } from '@/lib/reports/kop-surat';

const THIN_BORDER: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FFCBD5E1' },
};

const CELL_GRID_BORDER: Partial<ExcelJS.Borders> = {
  top: THIN_BORDER,
  left: THIN_BORDER,
  bottom: THIN_BORDER,
  right: THIN_BORDER,
};

function getStatusExcelStyle(statusText: string): {
  fillArgb: string;
  fontArgb: string;
} {
  if (statusText.includes('(H)') || statusText === 'H') {
    return { fillArgb: 'FFECFDF5', fontArgb: 'FF047857' };
  }
  if (statusText.includes('(T)') || statusText === 'T') {
    return { fillArgb: 'FFFFF7ED', fontArgb: 'FFC2410C' };
  }
  if (statusText.includes('(S)') || statusText === 'S') {
    return { fillArgb: 'FFFFFBEB', fontArgb: 'FFB45309' };
  }
  if (statusText.includes('(I)') || statusText === 'I') {
    return { fillArgb: 'FFF0F9FF', fontArgb: 'FF0369A1' };
  }
  if (statusText.includes('(A)') || statusText === 'A') {
    return { fillArgb: 'FFFFF1F2', fontArgb: 'FFBE123C' };
  }
  return { fillArgb: 'FFFFFFFF', fontArgb: 'FF0F172A' };
}

async function createExcelWorkbook(): Promise<ExcelJS.Workbook> {
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => ExcelJS.Workbook;
    default?: { Workbook?: new () => ExcelJS.Workbook };
  };
  const WorkbookCtor = mod.Workbook ?? mod.default?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('Modul ExcelJS gagal dimuat di browser.');
  }
  return new WorkbookCtor();
}

async function downloadWorkbook(
  workbook: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Menambahkan Kop Surat resmi MTs Muhammadiyah Tarogong pada baris 1..6 sheet Excel
 * sesuai dokumen kop surat (logo Muhammadiyah + 6 baris teks tengah + garis bawah ganda).
 * Mengembalikan nomor baris berikutnya (baris 8).
 */
async function addOfficialKopToWorksheet(
  workbook: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  lastCol: number,
  options?: { textStartCol?: number; emblemColOffset?: number }
): Promise<number> {
  const emblem = await loadKopEmblem();
  if (emblem) {
    const imageId = workbook.addImage({
      base64: emblem.base64,
      extension: 'jpeg',
    });
    ws.addImage(imageId, {
      tl: { col: options?.emblemColOffset ?? 1.05, row: 0.2 },
      ext: { width: 76, height: 74 },
      editAs: 'oneCell',
    });
  }

  const startCol = options?.textStartCol ?? 1;
  const kopRows: Array<{
    text: string;
    size: number;
    bold?: boolean;
    height: number;
  }> = [
    { text: KOP_SURAT_DATA.organizationLine1, size: 11, height: 17 },
    { text: KOP_SURAT_DATA.organizationLine2, size: 11, height: 17 },
    { text: KOP_SURAT_DATA.schoolName, size: 16, bold: true, height: 23 },
    {
      text: KOP_SURAT_DATA.accreditationStatus,
      size: 12,
      bold: true,
      height: 18,
    },
    { text: KOP_SURAT_DATA.accreditationDecree, size: 9, height: 15 },
    { text: KOP_SURAT_DATA.address, size: 10, height: 18 },
  ];

  kopRows.forEach((item, idx) => {
    const rowNumber = idx + 1;
    const row = ws.getRow(rowNumber);
    row.height = item.height;

    ws.mergeCells(rowNumber, startCol, rowNumber, lastCol);
    const cell = row.getCell(startCol);
    cell.value = item.text;
    cell.font = {
      name: 'Times New Roman',
      size: item.size,
      bold: Boolean(item.bold),
      color: { argb: 'FF0F172A' },
    };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
    };
  });

  // Garis bawah ganda penuh selebar tabel penutup kop surat
  for (let col = 1; col <= lastCol; col += 1) {
    ws.getCell(6, col).border = {
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
    };
  }

  ws.getRow(7).height = 8;
  return 8;
}

function applyWorksheetPrintSetup(ws: ExcelJS.Worksheet): void {
  ws.views = [{ showGridLines: true }];
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.4,
      right: 0.4,
      top: 0.5,
      bottom: 0.5,
      header: 0.2,
      footer: 0.2,
    },
  };
}

export async function exportRecapToExcel(
  meta: ReportExportMeta,
  rows: StudentRecapRow[],
  filename: string
): Promise<void> {
  const workbook = await createExcelWorkbook();
  workbook.creator = 'SIPAS MTs Muhammadiyah Tarogong';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('Rekap_Presensi');
  applyWorksheetPrintSetup(ws);

  ws.columns = [
    { width: 6 },
    { width: 15 },
    { width: 32 },
    { width: 10 },
    { width: 11 },
    { width: 12 },
    { width: 11 },
    { width: 11 },
    { width: 11 },
    { width: 17 },
    { width: 18 },
  ];

  const LAST_COL = 11;
  let r = await addOfficialKopToWorksheet(workbook, ws, LAST_COL, {
    textStartCol: 1,
    emblemColOffset: 0.85,
  });

  // Judul Laporan
  ws.mergeCells(r, 1, r, LAST_COL);
  const titleCell = ws.getCell(r, 1);
  titleCell.value = meta.title.toUpperCase();
  titleCell.font = {
    name: 'Calibri',
    size: 13,
    bold: true,
    color: { argb: 'FF0F294A' },
  };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = 24;
  r += 1;

  // Kartu Metadata Laporan (menyerupai panel identitas di UI)
  const metaPairs: Array<[string, string, string, string]> = [
    ['Tahun Pelajaran', meta.academicYearName, 'Kelas', meta.classLabel],
    ['Periode', meta.periodLabel, 'Wali Kelas', meta.homeroomTeacherName],
    ['Tanggal Cetak', meta.printedAtLabel, 'Dicetak Oleh', meta.printedByName],
  ];

  for (const [leftLabel, leftVal, rightLabel, rightVal] of metaPairs) {
    const row = ws.getRow(r);
    row.height = 19;

    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 5);
    ws.mergeCells(r, 6, r, 7);
    ws.mergeCells(r, 8, r, LAST_COL);

    const cLeftLbl = row.getCell(1);
    cLeftLbl.value = leftLabel;
    cLeftLbl.font = { bold: true, size: 10, color: { argb: 'FF475569' } };

    const cLeftVal = row.getCell(3);
    cLeftVal.value = `: ${leftVal}`;
    cLeftVal.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };

    const cRightLbl = row.getCell(6);
    cRightLbl.value = rightLabel;
    cRightLbl.font = { bold: true, size: 10, color: { argb: 'FF475569' } };

    const cRightVal = row.getCell(8);
    cRightVal.value = `: ${rightVal}`;
    cRightVal.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };

    for (let c = 1; c <= LAST_COL; c += 1) {
      const cell = row.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      cell.border = CELL_GRID_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
    r += 1;
  }

  r += 1; // Spasi 1 baris

  // Kartu Ringkasan Statistik berwarna sesuai tampilan UI
  const statColumns: Array<{
    startCol: number;
    endCol: number;
    label: string;
    value: string | number;
    fillArgb: string;
    textArgb: string;
  }> = [
    {
      startCol: 1,
      endCol: 2,
      label: 'Sesi Tercatat',
      value: meta.totalSessionCount ?? 0,
      fillArgb: 'FFF8FAFC',
      textArgb: 'FF0F172A',
    },
    {
      startCol: 3,
      endCol: 3,
      label: 'Total Catatan',
      value: meta.totalRecorded,
      fillArgb: 'FFFFFFFF',
      textArgb: 'FF0F172A',
    },
    {
      startCol: 4,
      endCol: 5,
      label: 'Hadir (H)',
      value: meta.overallCounts.H,
      fillArgb: 'FFECFDF5',
      textArgb: 'FF047857',
    },
    {
      startCol: 6,
      endCol: 6,
      label: 'Terlambat (T)',
      value: meta.overallCounts.T,
      fillArgb: 'FFFFF7ED',
      textArgb: 'FFC2410C',
    },
    {
      startCol: 7,
      endCol: 7,
      label: 'Sakit (S)',
      value: meta.overallCounts.S,
      fillArgb: 'FFFFFBEB',
      textArgb: 'FFB45309',
    },
    {
      startCol: 8,
      endCol: 8,
      label: 'Izin (I)',
      value: meta.overallCounts.I,
      fillArgb: 'FFF0F9FF',
      textArgb: 'FF0369A1',
    },
    {
      startCol: 9,
      endCol: 9,
      label: 'Alpa (A)',
      value: meta.overallCounts.A,
      fillArgb: 'FFFFF1F2',
      textArgb: 'FFBE123C',
    },
    {
      startCol: 10,
      endCol: 11,
      label: 'Persentase Kehadiran',
      value: formatAttendancePercentage(meta.overallPercent),
      fillArgb: 'FFE0F2FE',
      textArgb: 'FF0C4A6E',
    },
  ];

  ws.getRow(r).height = 17;
  ws.getRow(r + 1).height = 22;

  for (const card of statColumns) {
    if (card.endCol > card.startCol) {
      ws.mergeCells(r, card.startCol, r, card.endCol);
      ws.mergeCells(r + 1, card.startCol, r + 1, card.endCol);
    }

    const labelCell = ws.getCell(r, card.startCol);
    labelCell.value = card.label;
    labelCell.font = { bold: true, size: 9, color: { argb: card.textArgb } };
    labelCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const valueCell = ws.getCell(r + 1, card.startCol);
    valueCell.value = card.value;
    valueCell.font = { bold: true, size: 12, color: { argb: card.textArgb } };
    valueCell.alignment = { horizontal: 'center', vertical: 'middle' };

    for (let c = card.startCol; c <= card.endCol; c += 1) {
      ws.getCell(r, c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: card.fillArgb },
      };
      ws.getCell(r, c).border = {
        top: THIN_BORDER,
        left: THIN_BORDER,
        right: THIN_BORDER,
      };
      ws.getCell(r + 1, c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: card.fillArgb },
      };
      ws.getCell(r + 1, c).border = {
        bottom: THIN_BORDER,
        left: THIN_BORDER,
        right: THIN_BORDER,
      };
    }
  }

  r += 3; // Spasi sebelum header tabel

  // Header Tabel Rekap Siswa (Navy #0F294A sesuai UI)
  const tableHeaders = [
    'NO',
    'NIS',
    'NAMA SISWA',
    'KELAS',
    'H',
    'T',
    'S',
    'I',
    'A',
    'TOTAL SESI',
    'KEHADIRAN (%)',
  ];
  const headerRow = ws.getRow(r);
  headerRow.height = 24;
  tableHeaders.forEach((hText, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = hText;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F294A' },
    };
    cell.alignment = {
      horizontal: idx === 2 ? 'left' : 'center',
      vertical: 'middle',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F294A' } },
      bottom: { style: 'medium', color: { argb: 'FF0F294A' } },
      left: { style: 'thin', color: { argb: 'FF1E3A8A' } },
      right: { style: 'thin', color: { argb: 'FF1E3A8A' } },
    };
  });
  r += 1;

  // Baris Data Siswa (zebra striping + warna status sesuai UI + NIS bertipe teks @)
  rows.forEach((item, idx) => {
    const row = ws.getRow(r);
    row.height = 20;
    const zebraFill = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';

    const values: Array<string | number> = [
      idx + 1,
      item.nis,
      item.fullName,
      item.className,
      item.counts.H,
      item.counts.T,
      item.counts.S,
      item.counts.I,
      item.counts.A,
      item.totalRecorded,
      formatAttendancePercentage(item.attendancePercent),
    ];

    values.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: zebraFill },
      };
      cell.border = CELL_GRID_BORDER;

      let fontColor = 'FF0F172A';
      let isBold = false;
      let horiz: ExcelJS.Alignment['horizontal'] = 'center';

      if (colIdx === 1) {
        cell.numFmt = '@';
        horiz = 'left';
        isBold = true;
      } else if (colIdx === 2) {
        horiz = 'left';
        isBold = true;
      } else if (colIdx === 3) {
        fontColor = 'FF0369A1';
        isBold = true;
      } else if (colIdx === 4) {
        fontColor = 'FF047857';
        isBold = true;
      } else if (colIdx === 5) {
        fontColor = 'FFC2410C';
        isBold = true;
      } else if (colIdx === 6) {
        fontColor = 'FFB45309';
        isBold = true;
      } else if (colIdx === 7) {
        fontColor = 'FF0369A1';
        isBold = true;
      } else if (colIdx === 8) {
        fontColor = 'FFBE123C';
        isBold = true;
      } else if (colIdx === 9) {
        isBold = true;
      } else if (colIdx === 10) {
        horiz = 'right';
        isBold = true;
      }

      cell.font = {
        size: 10,
        bold: isBold,
        color: { argb: fontColor },
      };
      cell.alignment = { horizontal: horiz, vertical: 'middle' };
    });

    r += 1;
  });

  // Baris Total Keseluruhan
  const totalRow = ws.getRow(r);
  totalRow.height = 22;
  ws.mergeCells(r, 1, r, 3);
  const totalValues: Array<{ col: number; val: string | number; align?: ExcelJS.Alignment['horizontal'] }> = [
    { col: 1, val: 'TOTAL KESELURUHAN', align: 'center' },
    { col: 4, val: meta.classLabel, align: 'center' },
    { col: 5, val: meta.overallCounts.H, align: 'center' },
    { col: 6, val: meta.overallCounts.T, align: 'center' },
    { col: 7, val: meta.overallCounts.S, align: 'center' },
    { col: 8, val: meta.overallCounts.I, align: 'center' },
    { col: 9, val: meta.overallCounts.A, align: 'center' },
    { col: 10, val: meta.totalRecorded, align: 'center' },
    {
      col: 11,
      val: formatAttendancePercentage(meta.overallPercent),
      align: 'right',
    },
  ];
  for (const item of totalValues) {
    const c = totalRow.getCell(item.col);
    c.value = item.val;
    c.alignment = { horizontal: item.align ?? 'center', vertical: 'middle' };
  }
  for (let c = 1; c <= LAST_COL; c += 1) {
    const cell = totalRow.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE0F2FE' },
    };
    cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F294A' } },
      bottom: { style: 'medium', color: { argb: 'FF0F294A' } },
      left: THIN_BORDER,
      right: THIN_BORDER,
    };
  }
  r += 2;

  // Catatan Rumus & Ruang Tanda Tangan
  ws.mergeCells(r, 1, r, LAST_COL);
  const noteCell = ws.getCell(r, 1);
  noteCell.value =
    'Rumus Persentase Kehadiran = (Hadir + Terlambat) / Total Sesi Presensi Tercatat × 100%. Tanggal tanpa sesi presensi tidak dihitung sebagai Alpa.';
  noteCell.font = { italic: true, size: 9, color: { argb: 'FF475569' } };
  r += 2;

  ws.mergeCells(r, 2, r, 4);
  ws.getCell(r, 2).value = 'Mengetahui,';
  ws.mergeCells(r + 1, 2, r + 1, 4);
  ws.getCell(r + 1, 2).value = 'Kepala Madrasah';
  ws.mergeCells(r + 5, 2, r + 5, 4);
  ws.getCell(r + 5, 2).value = '___________________________';

  ws.mergeCells(r, 8, r, 11);
  ws.getCell(r, 8).value = `Tarogong, ${meta.printedAtLabel.split(',')[0] ?? ''}`;
  ws.mergeCells(r + 1, 8, r + 1, 11);
  ws.getCell(r + 1, 8).value = 'Wali Kelas,';
  ws.mergeCells(r + 5, 8, r + 5, 11);
  ws.getCell(r + 5, 8).value =
    meta.homeroomTeacherName !== '—'
      ? meta.homeroomTeacherName
      : '___________________________';

  // Sheet 2: Rincian Sesi Presensi Harian (disesuaikan dengan tabel ke-2 di UI)
  if (meta.dailySessions && meta.dailySessions.length > 0) {
    const wsDaily = workbook.addWorksheet('Rincian_Sesi_Harian');
    applyWorksheetPrintSetup(wsDaily);
    wsDaily.columns = [
      { width: 15 },
      { width: 10 },
      { width: 32 },
      { width: 14 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 10 },
      { width: 14 },
    ];

    const DAILY_LAST_COL = 10;
    let dr = await addOfficialKopToWorksheet(workbook, wsDaily, DAILY_LAST_COL, {
      textStartCol: 1,
      emblemColOffset: 0.7,
    });

    wsDaily.mergeCells(dr, 1, dr, DAILY_LAST_COL);
    const dTitle = wsDaily.getCell(dr, 1);
    dTitle.value = `RINCIAN SESI PRESENSI HARIAN — ${meta.classLabel.toUpperCase()} (${meta.periodLabel})`;
    dTitle.font = { bold: true, size: 12, color: { argb: 'FF0F294A' } };
    dTitle.alignment = { horizontal: 'center', vertical: 'middle' };
    wsDaily.getRow(dr).height = 24;
    dr += 2;

    const dHeaders = [
      'TANGGAL',
      'KELAS',
      'PETUGAS',
      'STATUS SESI',
      'H',
      'T',
      'S',
      'I',
      'A',
      '% HADIR',
    ];
    const dHeadRow = wsDaily.getRow(dr);
    dHeadRow.height = 22;
    dHeaders.forEach((lbl, idx) => {
      const cell = dHeadRow.getCell(idx + 1);
      cell.value = lbl;
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F294A' },
      };
      cell.alignment = {
        horizontal: idx === 2 ? 'left' : 'center',
        vertical: 'middle',
      };
      cell.border = CELL_GRID_BORDER;
    });
    dr += 1;

    meta.dailySessions.forEach((ses, idx) => {
      const row = wsDaily.getRow(dr);
      row.height = 19;
      const zebra = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      const vals: Array<string | number> = [
        ses.attendanceDate,
        ses.className,
        ses.isSubstitute
          ? `${ses.takenByName} (Pengganti)`
          : ses.takenByName,
        ses.sessionStatus === 'finalized' ? 'Final' : 'Draft',
        ses.counts.H,
        ses.counts.T,
        ses.counts.S,
        ses.counts.I,
        ses.counts.A,
        formatAttendancePercentage(ses.attendancePercent),
      ];

      vals.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        cell.value = v;
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: zebra },
        };
        cell.border = CELL_GRID_BORDER;
        cell.font = {
          size: 10,
          bold: cIdx <= 1 || cIdx >= 4,
          color: {
            argb:
              cIdx === 4
                ? 'FF047857'
                : cIdx === 5
                  ? 'FFC2410C'
                  : cIdx === 6
                    ? 'FFB45309'
                    : cIdx === 7
                      ? 'FF0369A1'
                      : cIdx === 8
                        ? 'FFBE123C'
                        : 'FF0F172A',
          },
        };
        cell.alignment = {
          horizontal: cIdx === 2 ? 'left' : cIdx === 9 ? 'right' : 'center',
          vertical: 'middle',
        };
      });
      dr += 1;
    });
  }

  await downloadWorkbook(workbook, filename);
}

export async function exportStudentDetailToExcel(
  params: {
    studentName: string;
    nis: string;
    className: string;
    periodLabel: string;
    printedAtLabel: string;
    printedByName?: string;
    counts: StatusCounts;
    totalRecorded: number;
    percent: number | null;
  },
  dailyRows: StudentDailyDetailExportRow[],
  filename: string
): Promise<void> {
  const workbook = await createExcelWorkbook();
  workbook.creator = 'SIPAS MTs Muhammadiyah Tarogong';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('Detail_Presensi');
  applyWorksheetPrintSetup(ws);

  ws.columns = [
    { width: 6 },
    { width: 15 },
    { width: 11 },
    { width: 22 },
    { width: 34 },
    { width: 14 },
    { width: 28 },
  ];

  const LAST_COL = 7;
  let r = await addOfficialKopToWorksheet(workbook, ws, LAST_COL, {
    textStartCol: 1,
    emblemColOffset: 0.25,
  });

  ws.mergeCells(r, 1, r, LAST_COL);
  const titleCell = ws.getCell(r, 1);
  titleCell.value = 'LAPORAN DETAIL PRESENSI SISWA';
  titleCell.font = { bold: true, size: 13, color: { argb: 'FF0F294A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = 24;
  r += 1;

  // Kartu Identitas Siswa
  const studentMeta: Array<[string, string, string, string]> = [
    ['Nama Siswa', params.studentName, 'Kelas Saat Ini', params.className],
    ['NIS', params.nis, 'Periode', params.periodLabel],
    [
      'Tanggal Cetak',
      params.printedAtLabel,
      'Dicetak Oleh',
      params.printedByName ?? 'Petugas SIPAS',
    ],
  ];

  for (const [lLbl, lVal, rLbl, rVal] of studentMeta) {
    const row = ws.getRow(r);
    row.height = 19;
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 4);
    ws.mergeCells(r, 6, r, 7);

    row.getCell(1).value = lLbl;
    row.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF475569' } };
    row.getCell(3).value = `: ${lVal}`;
    row.getCell(3).font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    if (lLbl === 'NIS') {
      row.getCell(3).numFmt = '@';
    }
    row.getCell(5).value = rLbl;
    row.getCell(5).font = { bold: true, size: 10, color: { argb: 'FF475569' } };
    row.getCell(6).value = `: ${rVal}`;
    row.getCell(6).font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };

    for (let c = 1; c <= LAST_COL; c += 1) {
      const cell = row.getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      cell.border = CELL_GRID_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
    r += 1;
  }

  r += 1;

  // Strip Ringkasan 7 Kotak (H, T, S, I, A, Total Sesi, Kehadiran) sesuai UI
  const summaryCards: Array<{
    col: number;
    label: string;
    value: string | number;
    fillArgb: string;
    textArgb: string;
  }> = [
    {
      col: 1,
      label: 'Hadir (H)',
      value: params.counts.H,
      fillArgb: 'FFECFDF5',
      textArgb: 'FF047857',
    },
    {
      col: 2,
      label: 'Terlambat (T)',
      value: params.counts.T,
      fillArgb: 'FFFFF7ED',
      textArgb: 'FFC2410C',
    },
    {
      col: 3,
      label: 'Sakit (S)',
      value: params.counts.S,
      fillArgb: 'FFFFFBEB',
      textArgb: 'FFB45309',
    },
    {
      col: 4,
      label: 'Izin (I)',
      value: params.counts.I,
      fillArgb: 'FFF0F9FF',
      textArgb: 'FF0369A1',
    },
    {
      col: 5,
      label: 'Alpa (A)',
      value: params.counts.A,
      fillArgb: 'FFFFF1F2',
      textArgb: 'FFBE123C',
    },
    {
      col: 6,
      label: 'Total Sesi',
      value: params.totalRecorded,
      fillArgb: 'FFF8FAFC',
      textArgb: 'FF0F172A',
    },
    {
      col: 7,
      label: 'Kehadiran',
      value: formatAttendancePercentage(params.percent),
      fillArgb: 'FFE0F2FE',
      textArgb: 'FF0C4A6E',
    },
  ];

  ws.getRow(r).height = 17;
  ws.getRow(r + 1).height = 22;
  for (const card of summaryCards) {
    const lCell = ws.getCell(r, card.col);
    lCell.value = card.label;
    lCell.font = { bold: true, size: 9, color: { argb: card.textArgb } };
    lCell.alignment = { horizontal: 'center', vertical: 'middle' };
    lCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: card.fillArgb },
    };
    lCell.border = { top: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };

    const vCell = ws.getCell(r + 1, card.col);
    vCell.value = card.value;
    vCell.font = { bold: true, size: 12, color: { argb: card.textArgb } };
    vCell.alignment = { horizontal: 'center', vertical: 'middle' };
    vCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: card.fillArgb },
    };
    vCell.border = {
      bottom: THIN_BORDER,
      left: THIN_BORDER,
      right: THIN_BORDER,
    };
  }
  r += 3;

  // Header Tabel Riwayat Harian
  const headers = [
    'NO',
    'TANGGAL',
    'KELAS',
    'STATUS',
    'CATATAN',
    'STATUS SESI',
    'PETUGAS',
  ];
  const hRow = ws.getRow(r);
  hRow.height = 24;
  headers.forEach((hText, idx) => {
    const cell = hRow.getCell(idx + 1);
    cell.value = hText;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F294A' },
    };
    cell.alignment = {
      horizontal: idx === 4 || idx === 6 ? 'left' : 'center',
      vertical: 'middle',
    };
    cell.border = CELL_GRID_BORDER;
  });
  r += 1;

  dailyRows.forEach((item, idx) => {
    const row = ws.getRow(r);
    row.height = 20;
    const zebra = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const statusStyle = getStatusExcelStyle(item.status);

    const vals: Array<string | number> = [
      idx + 1,
      item.attendanceDate,
      item.className,
      item.status,
      item.notes || '—',
      item.sessionStatus,
      item.takenByName,
    ];

    vals.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = val;
      cell.border = CELL_GRID_BORDER;

      if (cIdx === 3) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: statusStyle.fillArgb },
        };
        cell.font = {
          bold: true,
          size: 10,
          color: { argb: statusStyle.fontArgb },
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: zebra },
        };
        cell.font = {
          size: 10,
          bold: cIdx === 1 || cIdx === 2,
          color: { argb: cIdx === 2 ? 'FF0369A1' : 'FF0F172A' },
        };
        cell.alignment = {
          horizontal: cIdx === 4 || cIdx === 6 ? 'left' : 'center',
          vertical: 'middle',
        };
      }
    });
    r += 1;
  });

  await downloadWorkbook(workbook, filename);
}

import type * as ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatAttendancePercentage, type StatusCounts } from '@/lib/reports/attendance-aggregation';
import { KOP_SURAT_DATA, loadKopEmblem } from '@/lib/reports/kop-surat';
import {
  DAILY_SCHOOL_STATUS_META,
  type DailySchoolStudentRow,
  type SubjectSessionDetailRow,
  type SubjectStudentRecapRow,
} from '@/lib/reports/subject-aggregation';
import { formatTimeShort } from '@/lib/utils/date';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY?: number };
};

export interface SubjectRecapExportMeta {
  title: string;
  periodLabel: string;
  academicYearName: string;
  classLabel: string;
  subjectLabel: string;
  printedAtLabel: string;
  printedByName: string;
  overallCounts: StatusCounts;
  totalRecorded: number;
  overallPercent: number | null;
}

export interface SchoolDailyExportMeta {
  title: string;
  periodLabel: string;
  academicYearName: string;
  classLabel: string;
  homeroomTeacherName: string;
  printedAtLabel: string;
  printedByName: string;
  isSingleDayMode: boolean;
  evaluatedDateCount: number;
  totals: {
    hadirDays: number;
    terlambatDays: number;
    sakitDays: number;
    izinDays: number;
    alpaDays: number;
    belumFinalDays: number;
    finalizedDays: number;
    scheduledJp: number;
    jpCounts: StatusCounts;
    unmarkedJp: number;
    attendancePercent: number | null;
  };
}

async function createExcelWb(): Promise<ExcelJS.Workbook> {
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => ExcelJS.Workbook;
    default?: { Workbook?: new () => ExcelJS.Workbook };
  };
  const Ctor = mod.Workbook ?? mod.default?.Workbook;
  if (!Ctor) throw new Error('Modul ExcelJS gagal dimuat.');
  return new Ctor();
}

async function triggerExcelDownload(
  wb: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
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

async function addKopToExcelSheet(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  lastCol: number
): Promise<number> {
  const emblem = await loadKopEmblem();
  if (emblem) {
    const imgId = wb.addImage({ base64: emblem.base64, extension: 'jpeg' });
    ws.addImage(imgId, {
      tl: { col: 1.05, row: 0.2 },
      ext: { width: 76, height: 74 },
      editAs: 'oneCell',
    });
  }

  const lines = [
    { text: KOP_SURAT_DATA.organizationLine1, size: 11, height: 17, bold: false },
    { text: KOP_SURAT_DATA.organizationLine2, size: 11, height: 17, bold: false },
    { text: KOP_SURAT_DATA.schoolName, size: 16, height: 23, bold: true },
    { text: KOP_SURAT_DATA.accreditationStatus, size: 12, height: 18, bold: true },
    { text: KOP_SURAT_DATA.accreditationDecree, size: 9, height: 15, bold: false },
    { text: KOP_SURAT_DATA.address, size: 10, height: 18, bold: false },
  ];

  lines.forEach((l, i) => {
    const r = i + 1;
    ws.getRow(r).height = l.height;
    ws.mergeCells(r, 1, r, lastCol);
    const cell = ws.getCell(r, 1);
    cell.value = l.text;
    cell.font = {
      name: 'Times New Roman',
      size: l.size,
      bold: l.bold,
      color: { argb: 'FF0F172A' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  for (let c = 1; c <= lastCol; c += 1) {
    ws.getCell(6, c).border = {
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
    };
  }
  ws.getRow(7).height = 8;
  return 8;
}

async function drawKopPdf(doc: jsPDF): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const emblem = await loadKopEmblem();
  const textCenterX = pageWidth / 2 + 12;

  if (emblem) {
    try {
      doc.addImage(
        emblem.dataUrl,
        'JPEG',
        textCenterX - 96,
        7.5,
        21,
        20
      );
    } catch {
      // Abaikan jika gagal decode gambar
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(KOP_SURAT_DATA.organizationLine1, textCenterX, 11.2, { align: 'center' });
  doc.text(KOP_SURAT_DATA.organizationLine2, textCenterX, 15.5, { align: 'center' });
  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.text(KOP_SURAT_DATA.schoolName, textCenterX, 21.2, { align: 'center' });
  doc.setFontSize(11.5);
  doc.text(KOP_SURAT_DATA.accreditationStatus, textCenterX, 25.8, { align: 'center' });
  doc.setFont('times', 'normal');
  doc.setFontSize(8.5);
  doc.text(KOP_SURAT_DATA.accreditationDecree, textCenterX, 29.5, { align: 'center' });
  doc.setFontSize(9.5);
  doc.text(KOP_SURAT_DATA.address, textCenterX, 33.2, { align: 'center' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.85);
  doc.line(marginX, 35.6, pageWidth - marginX, 35.6);
  doc.setLineWidth(0.25);
  doc.line(marginX, 36.8, pageWidth - marginX, 36.8);

  return 43;
}

function styleThinGrid(cell: ExcelJS.Cell) {
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
}

// === 1. EKSPOR REKAP PER MATA PELAJARAN (EXCEL & PDF) ===

export async function exportSubjectRecapToExcel(
  meta: SubjectRecapExportMeta,
  studentRows: SubjectStudentRecapRow[],
  sessionDetails: SubjectSessionDetailRow[]
): Promise<void> {
  const wb = await createExcelWb();

  // Sheet 1: Rekap Siswa per Mapel
  const ws = wb.addWorksheet('Rekap_Per_Mapel');
  const lastCol = 12;
  let r = await addKopToExcelSheet(wb, ws, lastCol);

  ws.mergeCells(r, 1, r, lastCol);
  ws.getCell(r, 1).value = meta.title.toUpperCase();
  ws.getCell(r, 1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r += 1;

  ws.mergeCells(r, 1, r, lastCol);
  ws.getCell(r, 1).value = `Periode: ${meta.periodLabel} | Tahun Pelajaran: ${meta.academicYearName} | Kelas: ${meta.classLabel} | Mapel: ${meta.subjectLabel}`;
  ws.getCell(r, 1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF334155' } };
  ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r += 2;

  const headers = [
    'No',
    'NIS',
    'Nama Siswa',
    'Kelas',
    'Mata Pelajaran',
    'Guru Pengampu',
    'H',
    'T',
    'S',
    'I',
    'A',
    'Kehadiran (%)',
  ];
  const hRow = ws.getRow(r);
  hRow.height = 24;
  headers.forEach((h, idx) => {
    const c = hRow.getCell(idx + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    styleThinGrid(c);
  });
  r += 1;

  studentRows.forEach((item, idx) => {
    const row = ws.getRow(r);
    row.height = 20;
    const vals = [
      idx + 1,
      item.nis,
      item.fullName,
      item.className,
      `${item.subjectName} (${item.subjectCode})`,
      item.teacherName,
      item.counts.H,
      item.counts.T,
      item.counts.S,
      item.counts.I,
      item.counts.A,
      formatAttendancePercentage(item.attendancePercent),
    ];
    vals.forEach((val, colIdx) => {
      const c = row.getCell(colIdx + 1);
      c.value = val;
      if (colIdx === 1) c.numFmt = '@';
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      c.alignment = {
        horizontal:
          colIdx === 2 || colIdx === 4 || colIdx === 5 ? 'left' : 'center',
        vertical: 'middle',
      };
      styleThinGrid(c);
    });
    r += 1;
  });

  ws.columns = [
    { width: 6 },
    { width: 14 },
    { width: 26 },
    { width: 9 },
    { width: 24 },
    { width: 24 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 14 },
  ];
  ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // Sheet 2: Rincian Sesi Pertemuan per Tanggal & Jam Pelajaran
  const ws2 = wb.addWorksheet('Rincian_Sesi_Mapel');
  let r2 = await addKopToExcelSheet(wb, ws2, 11);
  ws2.mergeCells(r2, 1, r2, 11);
  ws2.getCell(r2, 1).value = `RINCIAN PERTEMUAN MATA PELAJARAN — ${meta.periodLabel}`;
  ws2.getCell(r2, 1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F294A' } };
  ws2.getCell(r2, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r2 += 2;

  const h2 = ['Tanggal', 'JP & Jam', 'Kelas', 'Mata Pelajaran', 'Guru Pengampu', 'Pencatat', 'H', 'T', 'S', 'I', 'A'];
  const h2Row = ws2.getRow(r2);
  h2Row.height = 24;
  h2.forEach((h, idx) => {
    const c = h2Row.getCell(idx + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    styleThinGrid(c);
  });
  r2 += 1;

  sessionDetails.forEach((s, idx) => {
    const row = ws2.getRow(r2);
    row.height = 20;
    const vals = [
      s.attendanceDate,
      `JP ${s.periodNumber} (${formatTimeShort(s.startTime)}-${formatTimeShort(s.endTime)})`,
      s.className,
      s.subjectName,
      s.teacherName,
      s.isSubstitute ? `${s.takenByName} (Pengganti)` : s.takenByName,
      s.counts.H,
      s.counts.T,
      s.counts.S,
      s.counts.I,
      s.counts.A,
    ];
    vals.forEach((val, colIdx) => {
      const c = row.getCell(colIdx + 1);
      c.value = val;
      c.font = { name: 'Calibri', size: 10 };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      c.alignment = {
        horizontal: colIdx >= 6 || colIdx === 2 ? 'center' : 'left',
        vertical: 'middle',
      };
      styleThinGrid(c);
    });
    r2 += 1;
  });

  ws2.columns = [
    { width: 13 },
    { width: 18 },
    { width: 9 },
    { width: 24 },
    { width: 22 },
    { width: 22 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
    { width: 7 },
  ];
  ws2.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  await triggerExcelDownload(wb, `Rekap_Presensi_Mapel_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
}

export async function exportSubjectRecapToPdf(
  meta: SubjectRecapExportMeta,
  studentRows: SubjectStudentRecapRow[]
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  let y = await drawKopPdf(doc);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 41, 74);
  doc.text(meta.title.toUpperCase(), 148.5, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Periode: ${meta.periodLabel}  |  Kelas: ${meta.classLabel}  |  Mata Pelajaran: ${meta.subjectLabel}  |  Kehadiran Total: ${formatAttendancePercentage(meta.overallPercent)}`,
    148.5,
    y,
    { align: 'center' }
  );
  y += 5;

  autoTable(doc, {
    startY: y,
    head: [['No', 'NIS', 'Nama Siswa', 'Kelas', 'Mata Pelajaran', 'Guru Pengampu', 'H', 'T', 'S', 'I', 'A', 'Total', '% Hadir']],
    body: studentRows.map((r, i) => [
      i + 1,
      r.nis,
      r.fullName,
      r.className,
      `${r.subjectName} (${r.subjectCode})`,
      r.teacherName,
      r.counts.H,
      r.counts.T,
      r.counts.S,
      r.counts.I,
      r.counts.A,
      r.totalRecorded,
      formatAttendancePercentage(r.attendancePercent),
    ]),
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 41, 74], textColor: [255, 255, 255], halign: 'center' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { halign: 'center', cellWidth: 22 },
      3: { halign: 'center', cellWidth: 14 },
      6: { halign: 'center', cellWidth: 10 },
      7: { halign: 'center', cellWidth: 10 },
      8: { halign: 'center', cellWidth: 10 },
      9: { halign: 'center', cellWidth: 10 },
      10: { halign: 'center', cellWidth: 10 },
      11: { halign: 'center', cellWidth: 12 },
      12: { halign: 'center', cellWidth: 18 },
    },
    margin: { left: 14, right: 14 },
  });

  const afterY = (doc.lastAutoTable?.finalY ?? y + 30) + 8;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dicetak pada ${meta.printedAtLabel} oleh ${meta.printedByName}`, 14, Math.min(afterY, 198));

  doc.save(`Rekap_Mapel_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

// === 2. EKSPOR REKAP HARIAN SEKOLAH (EXCEL & PDF) ===

export async function exportSchoolDailyToExcel(
  meta: SchoolDailyExportMeta,
  rows: DailySchoolStudentRow[]
): Promise<void> {
  const wb = await createExcelWb();
  const ws = wb.addWorksheet('Rekap_Harian_Sekolah');
  const lastCol = meta.isSingleDayMode ? 12 : 16;
  let r = await addKopToExcelSheet(wb, ws, lastCol);

  ws.mergeCells(r, 1, r, lastCol);
  ws.getCell(r, 1).value = meta.title.toUpperCase();
  ws.getCell(r, 1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r += 1;

  ws.mergeCells(r, 1, r, lastCol);
  ws.getCell(r, 1).value = `Periode: ${meta.periodLabel} | Kelas: ${meta.classLabel} | Wali Kelas: ${meta.homeroomTeacherName} | Tahun Pelajaran: ${meta.academicYearName}`;
  ws.getCell(r, 1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF334155' } };
  ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r += 2;

  const headers = meta.isSingleDayMode
    ? [
        'No',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'JP Terjadwal',
        'JP Hadir',
        'JP Terlambat',
        'JP Sakit',
        'JP Izin',
        'JP Alpa',
        'JP Belum Diabsen',
        'Status Harian Sekolah',
      ]
    : [
        'No',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'Hari Hadir',
        'Hari Terlambat',
        'Hari Sakit',
        'Hari Izin',
        'Hari Alpa',
        'Hari Belum Final',
        'JP Terjadwal',
        'JP Hadir',
        'JP Terlambat',
        'JP Sakit/Izin',
        'JP Alpa',
        '% Kehadiran Harian',
      ];

  const hRow = ws.getRow(r);
  hRow.height = 26;
  headers.forEach((h, idx) => {
    const c = hRow.getCell(idx + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    styleThinGrid(c);
  });
  r += 1;

  rows.forEach((item, idx) => {
    const row = ws.getRow(r);
    row.height = 20;
    const statusLabel = item.latestDailyStatus
      ? DAILY_SCHOOL_STATUS_META[item.latestDailyStatus].label
      : 'Tidak Ada Jadwal';

    const vals = meta.isSingleDayMode
      ? [
          idx + 1,
          item.nis,
          item.fullName,
          item.className,
          item.scheduledJp,
          item.jpCounts.H,
          item.jpCounts.T,
          item.jpCounts.S,
          item.jpCounts.I,
          item.jpCounts.A,
          item.unmarkedJp,
          statusLabel,
        ]
      : [
          idx + 1,
          item.nis,
          item.fullName,
          item.className,
          item.hadirDays,
          item.terlambatDays,
          item.sakitDays,
          item.izinDays,
          item.alpaDays,
          item.belumFinalDays,
          item.scheduledJp,
          item.jpCounts.H,
          item.jpCounts.T,
          item.jpCounts.S + item.jpCounts.I,
          item.jpCounts.A,
          formatAttendancePercentage(item.attendancePercent),
        ];

    vals.forEach((val, colIdx) => {
      const c = row.getCell(colIdx + 1);
      c.value = val;
      if (colIdx === 1) c.numFmt = '@';
      c.font = { name: 'Calibri', size: 10 };
      c.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      c.alignment = {
        horizontal: colIdx === 2 ? 'left' : 'center',
        vertical: 'middle',
      };
      styleThinGrid(c);
    });
    r += 1;
  });

  ws.columns = meta.isSingleDayMode
    ? [
        { width: 6 },
        { width: 14 },
        { width: 28 },
        { width: 9 },
        { width: 12 },
        { width: 10 },
        { width: 12 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 14 },
        { width: 20 },
      ]
    : [
        { width: 6 },
        { width: 14 },
        { width: 26 },
        { width: 9 },
        { width: 10 },
        { width: 11 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 13 },
        { width: 11 },
        { width: 9 },
        { width: 11 },
        { width: 11 },
        { width: 9 },
        { width: 14 },
      ];
  ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  await triggerExcelDownload(wb, `Rekap_Harian_Sekolah_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
}

export async function exportSchoolDailyToPdf(
  meta: SchoolDailyExportMeta,
  rows: DailySchoolStudentRow[]
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  let y = await drawKopPdf(doc);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 41, 74);
  doc.text(meta.title.toUpperCase(), 148.5, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Periode: ${meta.periodLabel}  |  Kelas: ${meta.classLabel}  |  Wali Kelas: ${meta.homeroomTeacherName}  |  Kehadiran Harian Resmi: ${formatAttendancePercentage(meta.totals.attendancePercent)}`,
    148.5,
    y,
    { align: 'center' }
  );
  y += 5;

  const head = meta.isSingleDayMode
    ? [['No', 'NIS', 'Nama Siswa', 'Kelas', 'JP Jadwal', 'JP H', 'JP T', 'JP S', 'JP I', 'JP A', 'Belum Diabsen', 'Status Harian']]
    : [['No', 'NIS', 'Nama Siswa', 'Kelas', 'H (Hr)', 'T (Hr)', 'S (Hr)', 'I (Hr)', 'A (Hr)', 'Blm Final', 'JP Jadwal', 'JP H', 'JP T', 'JP S/I', 'JP A', '% Harian']];

  const body = rows.map((item, i) => {
    const stLabel = item.latestDailyStatus
      ? DAILY_SCHOOL_STATUS_META[item.latestDailyStatus].label
      : 'Tanpa Jadwal';
    return meta.isSingleDayMode
      ? [
          i + 1,
          item.nis,
          item.fullName,
          item.className,
          item.scheduledJp,
          item.jpCounts.H,
          item.jpCounts.T,
          item.jpCounts.S,
          item.jpCounts.I,
          item.jpCounts.A,
          item.unmarkedJp,
          stLabel,
        ]
      : [
          i + 1,
          item.nis,
          item.fullName,
          item.className,
          item.hadirDays,
          item.terlambatDays,
          item.sakitDays,
          item.izinDays,
          item.alpaDays,
          item.belumFinalDays,
          item.scheduledJp,
          item.jpCounts.H,
          item.jpCounts.T,
          item.jpCounts.S + item.jpCounts.I,
          item.jpCounts.A,
          formatAttendancePercentage(item.attendancePercent),
        ];
  });

  autoTable(doc, {
    startY: y,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 7.8, cellPadding: 1.8, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 41, 74], textColor: [255, 255, 255], halign: 'center' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { halign: 'center', cellWidth: 20 },
      3: { halign: 'center', cellWidth: 13 },
    },
    margin: { left: 14, right: 14 },
  });

  const afterY = (doc.lastAutoTable?.finalY ?? y + 30) + 8;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dicetak pada ${meta.printedAtLabel} oleh ${meta.printedByName}`, 14, Math.min(afterY, 198));

  doc.save(`Rekap_Harian_Sekolah_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

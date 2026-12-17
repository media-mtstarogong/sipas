import type * as ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { TEACHER_MONITORING_STATUS_META } from '@/lib/auth/constants';
import { formatAttendancePercentage } from '@/lib/reports/attendance-aggregation';
import { KOP_SURAT_DATA, loadKopEmblem } from '@/lib/reports/kop-surat';
import type { TeacherMonitoringReportData } from '@/lib/reports/teacher-monitoring-report';
import { formatJakartaDateTime } from '@/lib/utils/date';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY?: number };
};

export interface TeacherReportExportMeta {
  title: string;
  periodLabel: string;
  academicYearName: string;
  printedAtLabel: string;
  printedByName: string;
}

async function createExcelWb(): Promise<ExcelJS.Workbook> {
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => ExcelJS.Workbook;
    default?: { Workbook?: new () => ExcelJS.Workbook };
  };
  const Ctor = mod.Workbook ?? mod.default?.Workbook;
  if (!Ctor) throw new Error('ExcelJS gagal dimuat.');
  return new Ctor();
}

async function addKop(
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

function thinBorder(c: ExcelJS.Cell) {
  c.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
}

export async function exportTeacherReportToExcel(
  meta: TeacherReportExportMeta,
  data: TeacherMonitoringReportData
): Promise<void> {
  const wb = await createExcelWb();

  // Sheet 1: Rekap Per Guru
  const ws1 = wb.addWorksheet('Rekap_Per_Guru');
  let r1 = await addKop(wb, ws1, 11);
  ws1.mergeCells(r1, 1, r1, 11);
  ws1.getCell(r1, 1).value = `${meta.title.toUpperCase()} — REKAP PER GURU`;
  ws1.getCell(r1, 1).font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F294A' } };
  ws1.getCell(r1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r1 += 1;

  ws1.mergeCells(r1, 1, r1, 11);
  ws1.getCell(r1, 1).value = `Periode: ${meta.periodLabel} | Tahun Pelajaran: ${meta.academicYearName} | Dicetak: ${meta.printedAtLabel}`;
  ws1.getCell(r1, 1).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF334155' } };
  ws1.getCell(r1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r1 += 2;

  const h1 = ['No', 'Nama Guru', 'Hadir', 'Terlambat', 'Tidak Hadir', 'Digantikan', 'Jam Kosong', 'Dibatalkan', 'Menggantikan Lain', 'Total JP Diperiksa', '% Kehadiran'];
  const rowH1 = ws1.getRow(r1);
  rowH1.height = 26;
  h1.forEach((h, i) => {
    const c = rowH1.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    thinBorder(c);
  });
  r1 += 1;

  data.perTeacher.forEach((t, idx) => {
    const row = ws1.getRow(r1);
    row.height = 20;
    const vals = [
      idx + 1,
      t.teacherName,
      t.counts.hadir,
      t.counts.terlambat,
      t.counts.tidak_hadir,
      t.counts.digantikan,
      t.counts.kosong,
      t.counts.dibatalkan,
      t.substitutedOthersCount,
      t.totalChecked,
      formatAttendancePercentage(t.attendancePercent),
    ];
    vals.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10 };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' } };
      c.alignment = { horizontal: ci === 1 ? 'left' : 'center', vertical: 'middle' };
      thinBorder(c);
    });
    r1 += 1;
  });

  ws1.columns = [
    { width: 6 },
    { width: 28 },
    { width: 9 },
    { width: 11 },
    { width: 12 },
    { width: 11 },
    { width: 12 },
    { width: 11 },
    { width: 16 },
    { width: 15 },
    { width: 13 },
  ];
  ws1.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // Sheet 2: Rekap Per Mata Pelajaran
  const ws2 = wb.addWorksheet('Rekap_Per_Mapel');
  let r2 = await addKop(wb, ws2, 9);
  ws2.mergeCells(r2, 1, r2, 9);
  ws2.getCell(r2, 1).value = `REKAP KEHADIRAN GURU PER MATA PELAJARAN — ${meta.periodLabel}`;
  ws2.getCell(r2, 1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F294A' } };
  ws2.getCell(r2, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r2 += 2;

  const h2 = ['No', 'Kode', 'Mata Pelajaran', 'Hadir', 'Terlambat', 'Tidak Hadir', 'Digantikan', 'Jam Kosong', 'Dibatalkan'];
  const rowH2 = ws2.getRow(r2);
  rowH2.height = 24;
  h2.forEach((h, i) => {
    const c = rowH2.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    thinBorder(c);
  });
  r2 += 1;

  data.perSubject.forEach((s, idx) => {
    const row = ws2.getRow(r2);
    row.height = 20;
    [
      idx + 1,
      s.subjectCode,
      s.subjectName,
      s.counts.hadir,
      s.counts.terlambat,
      s.counts.tidak_hadir,
      s.counts.digantikan,
      s.counts.kosong,
      s.counts.dibatalkan,
    ].forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10 };
      c.alignment = { horizontal: ci === 2 ? 'left' : 'center', vertical: 'middle' };
      thinBorder(c);
    });
    r2 += 1;
  });
  ws2.columns = [
    { width: 6 },
    { width: 12 },
    { width: 28 },
    { width: 9 },
    { width: 11 },
    { width: 12 },
    { width: 11 },
    { width: 12 },
    { width: 11 },
  ];
  ws2.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // Sheet 3: Log Detail Pemeriksaan Piket
  const ws3 = wb.addWorksheet('Detail_Pemeriksaan_Piket');
  let r3 = await addKop(wb, ws3, 10);
  ws3.mergeCells(r3, 1, r3, 10);
  ws3.getCell(r3, 1).value = `LOG PEMERIKSAAN GURU PIKET — ${meta.periodLabel}`;
  ws3.getCell(r3, 1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F294A' } };
  ws3.getCell(r3, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  r3 += 2;

  const h3 = ['Tanggal', 'JP', 'Kelas', 'Mata Pelajaran', 'Guru Terjadwal', 'Status', 'Guru Pengganti', 'Petugas Piket', 'Waktu Periksa', 'Keterangan'];
  const rowH3 = ws3.getRow(r3);
  rowH3.height = 24;
  h3.forEach((h, i) => {
    const c = rowH3.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F294A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    thinBorder(c);
  });
  r3 += 1;

  data.details.forEach((d) => {
    const row = ws3.getRow(r3);
    row.height = 20;
    [
      d.monitoringDate,
      `JP ${d.periodNumber}`,
      d.className,
      d.subjectName,
      d.scheduledTeacherName,
      TEACHER_MONITORING_STATUS_META[d.status].label,
      d.substituteTeacherName ?? '-',
      d.checkedByName,
      formatJakartaDateTime(d.checkedAt),
      d.notes || '-',
    ].forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 9.5 };
      c.alignment = { horizontal: ci === 1 || ci === 2 ? 'center' : 'left', vertical: 'middle' };
      thinBorder(c);
    });
    r3 += 1;
  });
  ws3.columns = [
    { width: 12 },
    { width: 8 },
    { width: 8 },
    { width: 22 },
    { width: 24 },
    { width: 20 },
    { width: 22 },
    { width: 20 },
    { width: 22 },
    { width: 26 },
  ];
  ws3.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Rekap_Kehadiran_Guru_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportTeacherReportToPdf(
  meta: TeacherReportExportMeta,
  data: TeacherMonitoringReportData
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const emblem = await loadKopEmblem();
  const textCenterX = pageWidth / 2 + 12;

  if (emblem) {
    try {
      doc.addImage(emblem.dataUrl, 'JPEG', textCenterX - 96, 7.5, 21, 20);
    } catch {
      // Abaikan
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

  let y = 43;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 41, 74);
  doc.text(meta.title.toUpperCase(), 148.5, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Periode: ${meta.periodLabel}  |  Tahun Pelajaran: ${meta.academicYearName}  |  Kehadiran Mengajar: ${formatAttendancePercentage(data.overallAttendancePercent)}`,
    148.5,
    y,
    { align: 'center' }
  );
  y += 5;

  autoTable(doc, {
    startY: y,
    head: [['No', 'Nama Guru', 'Hadir', 'Terlambat', 'Tdk Hadir', 'Digantikan', 'Kosong', 'Dibatalkan', 'Menggantikan', 'Total JP', '% Hadir']],
    body: data.perTeacher.map((t, i) => [
      i + 1,
      t.teacherName,
      t.counts.hadir,
      t.counts.terlambat,
      t.counts.tidak_hadir,
      t.counts.digantikan,
      t.counts.kosong,
      t.counts.dibatalkan,
      t.substitutedOthersCount,
      t.totalChecked,
      formatAttendancePercentage(t.attendancePercent),
    ]),
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 41, 74], textColor: [255, 255, 255], halign: 'center' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center', cellWidth: 14 },
      3: { halign: 'center', cellWidth: 18 },
      4: { halign: 'center', cellWidth: 18 },
      5: { halign: 'center', cellWidth: 19 },
      6: { halign: 'center', cellWidth: 15 },
      7: { halign: 'center', cellWidth: 18 },
      8: { halign: 'center', cellWidth: 22 },
      9: { halign: 'center', cellWidth: 16 },
      10: { halign: 'center', cellWidth: 18 },
    },
    margin: { left: 14, right: 14 },
  });

  const afterY = (doc.lastAutoTable?.finalY ?? y + 30) + 8;
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Dicetak pada ${meta.printedAtLabel} oleh ${meta.printedByName}`, 14, Math.min(afterY, 198));

  doc.save(`Rekap_Kehadiran_Guru_${meta.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatAttendancePercentage,
  type StatusCounts,
  type StudentRecapRow,
} from '@/lib/reports/attendance-aggregation';
import { KOP_SURAT_DATA, loadKopEmblem } from '@/lib/reports/kop-surat';
import type { DailySessionSummaryRow } from '@/lib/reports/report-queries';

export interface ReportExportMeta {
  title: string;
  periodLabel: string;
  academicYearName: string;
  classLabel: string;
  homeroomTeacherName: string;
  printedAtLabel: string;
  printedByName: string;
  overallCounts: StatusCounts;
  totalRecorded: number;
  overallPercent: number | null;
  totalSessionCount?: number;
  dailySessions?: DailySessionSummaryRow[];
}

export interface StudentDailyDetailExportRow {
  attendanceDate: string;
  className: string;
  status: string;
  notes: string;
  sessionStatus: string;
  takenByName: string;
}

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY?: number };
};

interface StatBoxDef {
  label: string;
  value: string;
  fill: [number, number, number];
  border: [number, number, number];
  labelColor: [number, number, number];
  valueColor: [number, number, number];
}

function getStatusTextColor(statusText: string): [number, number, number] {
  if (statusText.includes('(H)') || statusText === 'H') return [4, 120, 87];
  if (statusText.includes('(T)') || statusText === 'T') return [194, 65, 12];
  if (statusText.includes('(S)') || statusText === 'S') return [180, 83, 9];
  if (statusText.includes('(I)') || statusText === 'I') return [3, 105, 161];
  if (statusText.includes('(A)') || statusText === 'A') return [190, 18, 60];
  return [15, 23, 42];
}

function getStatusFillColor(statusText: string): [number, number, number] {
  if (statusText.includes('(H)') || statusText === 'H') return [236, 253, 245];
  if (statusText.includes('(T)') || statusText === 'T') return [255, 247, 237];
  if (statusText.includes('(S)') || statusText === 'S') return [255, 251, 235];
  if (statusText.includes('(I)') || statusText === 'I') return [240, 249, 255];
  if (statusText.includes('(A)') || statusText === 'A') return [255, 241, 242];
  return [255, 255, 255];
}

/**
 * Menggambar Kop Surat resmi MTs Muhammadiyah Tarogong sesuai template dokumen
 * pada posisi tengah atas halaman (logo Muhammadiyah + 6 baris teks + garis ganda).
 */
async function drawOfficialKopSurat(doc: jsPDF): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const emblem = await loadKopEmblem();

  // Posisi unit kop [logo + 6 baris teks] di tengah atas A4 Landscape (lebar 297 mm)
  const textCenterX = pageWidth / 2 + 12;
  const emblemX = textCenterX - 96;
  const emblemY = 7.5;
  const emblemW = 21;
  const emblemH = 20;

  if (emblem) {
    try {
      doc.addImage(emblem.dataUrl, 'JPEG', emblemX, emblemY, emblemW, emblemH);
    } catch {
      // Lanjutkan dengan teks kop bila dekode gambar gagal
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);
  doc.text(KOP_SURAT_DATA.organizationLine1, textCenterX, 11.2, {
    align: 'center',
  });
  doc.text(KOP_SURAT_DATA.organizationLine2, textCenterX, 15.5, {
    align: 'center',
  });

  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.text(KOP_SURAT_DATA.schoolName, textCenterX, 21.2, {
    align: 'center',
  });

  doc.setFontSize(11.5);
  doc.text(KOP_SURAT_DATA.accreditationStatus, textCenterX, 25.8, {
    align: 'center',
  });

  doc.setFont('times', 'normal');
  doc.setFontSize(8.5);
  doc.text(KOP_SURAT_DATA.accreditationDecree, textCenterX, 29.5, {
    align: 'center',
  });

  doc.setFontSize(9.5);
  doc.text(KOP_SURAT_DATA.address, textCenterX, 33.2, {
    align: 'center',
  });

  // Garis ganda penutup kop surat (thinThick)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.85);
  doc.line(marginX, 35.6, pageWidth - marginX, 35.6);
  doc.setLineWidth(0.25);
  doc.line(marginX, 36.8, pageWidth - marginX, 36.8);

  return 43;
}

function drawStatBoxesRow(
  doc: jsPDF,
  startY: number,
  boxes: StatBoxDef[]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 3;
  const usableWidth = pageWidth - marginX * 2;
  const boxWidth = (usableWidth - gap * (boxes.length - 1)) / boxes.length;
  const boxHeight = 13.5;

  boxes.forEach((box, idx) => {
    const x = marginX + idx * (boxWidth + gap);
    doc.setFillColor(...box.fill);
    doc.setDrawColor(...box.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, startY, boxWidth, boxHeight, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...box.labelColor);
    doc.text(box.label, x + 2.5, startY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...box.valueColor);
    doc.text(box.value, x + 2.5, startY + 10.8);
  });

  doc.setTextColor(15, 23, 42);
  return startY + boxHeight;
}

function buildRecapStatBoxes(
  counts: StatusCounts,
  totalRecorded: number,
  sessionCount?: number
): StatBoxDef[] {
  return [
    {
      label: 'Sesi Tercatat',
      value: String(sessionCount ?? 0),
      fill: [248, 250, 252],
      border: [203, 213, 225],
      labelColor: [100, 116, 139],
      valueColor: [15, 23, 42],
    },
    {
      label: 'Hadir (H)',
      value: String(counts.H),
      fill: [236, 253, 245],
      border: [167, 243, 208],
      labelColor: [4, 120, 87],
      valueColor: [6, 78, 59],
    },
    {
      label: 'Terlambat (T)',
      value: String(counts.T),
      fill: [255, 247, 237],
      border: [254, 215, 170],
      labelColor: [194, 65, 12],
      valueColor: [124, 45, 18],
    },
    {
      label: 'Sakit (S)',
      value: String(counts.S),
      fill: [255, 251, 235],
      border: [253, 230, 138],
      labelColor: [180, 83, 9],
      valueColor: [120, 53, 15],
    },
    {
      label: 'Izin (I)',
      value: String(counts.I),
      fill: [240, 249, 255],
      border: [186, 230, 253],
      labelColor: [3, 105, 161],
      valueColor: [12, 74, 110],
    },
    {
      label: 'Alpa (A)',
      value: String(counts.A),
      fill: [255, 241, 242],
      border: [254, 205, 211],
      labelColor: [190, 18, 60],
      valueColor: [136, 19, 55],
    },
    {
      label: 'Total Catatan',
      value: String(totalRecorded),
      fill: [255, 255, 255],
      border: [203, 213, 225],
      labelColor: [100, 116, 139],
      valueColor: [15, 23, 42],
    },
  ];
}

export async function exportRecapToPdf(
  meta: ReportExportMeta,
  rows: StudentRecapRow[],
  filename: string
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let cursorY = await drawOfficialKopSurat(doc);

  // Judul Laporan
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 41, 74);
  doc.text(meta.title.toUpperCase(), pageWidth / 2, cursorY, {
    align: 'center',
  });
  cursorY += 4.5;

  // Kartu Identitas Laporan (disesuaikan dengan tampilan UI sistem)
  const metaBoxY = cursorY;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, metaBoxY, pageWidth - 28, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Tahun Pelajaran : ${meta.academicYearName}`, 18, metaBoxY + 5.8);
  doc.text(`Periode         : ${meta.periodLabel}`, 18, metaBoxY + 11.4);
  doc.text(`Kelas           : ${meta.classLabel}`, 128, metaBoxY + 5.8);
  doc.text(`Wali Kelas      : ${meta.homeroomTeacherName}`, 128, metaBoxY + 11.4);

  // Kotak highlight Persentase Kehadiran di kanan (sesuai card biru langit UI)
  const kpiX = pageWidth - 58;
  doc.setFillColor(224, 242, 254);
  doc.setDrawColor(125, 211, 252);
  doc.roundedRect(kpiX, metaBoxY + 1.8, 41, 12.4, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(7, 89, 133);
  doc.text('PERSENTASE KEHADIRAN', kpiX + 20.5, metaBoxY + 5.6, {
    align: 'center',
  });
  doc.setFontSize(11);
  doc.setTextColor(12, 74, 110);
  doc.text(
    formatAttendancePercentage(meta.overallPercent),
    kpiX + 20.5,
    metaBoxY + 11.6,
    { align: 'center' }
  );

  cursorY = drawStatBoxesRow(
    doc,
    metaBoxY + 18.5,
    buildRecapStatBoxes(
      meta.overallCounts,
      meta.totalRecorded,
      meta.totalSessionCount
    )
  );

  // Tabel Rekap Siswa
  autoTable(doc, {
    startY: cursorY + 4,
    head: [
      [
        'No',
        'NIS',
        'Nama Siswa',
        'Kelas',
        'H',
        'T',
        'S',
        'I',
        'A',
        'Total Sesi Tercatat',
        'Kehadiran (%)',
      ],
    ],
    body: rows.map((r, idx) => [
      String(idx + 1),
      r.nis,
      r.fullName,
      r.className,
      String(r.counts.H),
      String(r.counts.T),
      String(r.counts.S),
      String(r.counts.I),
      String(r.counts.A),
      String(r.totalRecorded),
      formatAttendancePercentage(r.attendancePercent),
    ]),
    foot: [
      [
        '',
        '',
        'TOTAL KESELURUHAN',
        meta.classLabel,
        String(meta.overallCounts.H),
        String(meta.overallCounts.T),
        String(meta.overallCounts.S),
        String(meta.overallCounts.I),
        String(meta.overallCounts.A),
        String(meta.totalRecorded),
        formatAttendancePercentage(meta.overallPercent),
      ],
    ],
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.3,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [224, 242, 254],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 11 },
      1: { cellWidth: 26, font: 'courier', fontStyle: 'bold' },
      2: { cellWidth: 68 },
      3: { halign: 'center', cellWidth: 16, fontStyle: 'bold', textColor: [7, 89, 133] },
      4: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [4, 120, 87] },
      5: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [194, 65, 12] },
      6: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [180, 83, 9] },
      7: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [3, 105, 161] },
      8: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [190, 18, 60] },
      9: { halign: 'center', cellWidth: 32, fontStyle: 'bold' },
      10: { halign: 'right', cellWidth: 26, font: 'courier', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  cursorY = (doc.lastAutoTable?.finalY ?? 60) + 6;

  // Rincian Sesi Presensi Harian pada Periode Ini (jika tersedia)
  if (meta.dailySessions && meta.dailySessions.length > 0) {
    if (cursorY + 26 > pageHeight - 14) {
      doc.addPage();
      cursorY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Rincian Sesi Presensi Harian pada Periode Ini', 14, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Hanya tanggal yang memiliki sesi presensi yang tercatat. Hari libur dan tanggal tanpa sesi tidak dihitung sebagai Alpa.',
      14,
      cursorY + 4
    );

    autoTable(doc, {
      startY: cursorY + 6.5,
      head: [
        [
          'Tanggal',
          'Kelas',
          'Petugas',
          'Status Sesi',
          'H',
          'T',
          'S',
          'I',
          'A',
          '% Hadir',
        ],
      ],
      body: meta.dailySessions.map((ses) => [
        ses.attendanceDate,
        ses.className,
        ses.isSubstitute ? `${ses.takenByName} (Pengganti)` : ses.takenByName,
        ses.sessionStatus === 'finalized' ? 'Final' : 'Draft',
        String(ses.counts.H),
        String(ses.counts.T),
        String(ses.counts.S),
        String(ses.counts.I),
        String(ses.counts.A),
        formatAttendancePercentage(ses.attendancePercent),
      ]),
      theme: 'grid',
      styles: {
        fontSize: 8,
        cellPadding: 2,
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
        textColor: [15, 23, 42],
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [51, 65, 85],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 26, font: 'courier', fontStyle: 'bold' },
        1: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
        2: { cellWidth: 85 },
        3: { halign: 'center', cellWidth: 24 },
        4: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [4, 120, 87] },
        5: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [194, 65, 12] },
        6: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [180, 83, 9] },
        7: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [3, 105, 161] },
        8: { halign: 'center', cellWidth: 14, fontStyle: 'bold', textColor: [190, 18, 60] },
        9: { halign: 'right', cellWidth: 24, font: 'courier', fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });

    cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 7;
  }

  if (cursorY + 38 > pageHeight - 10) {
    doc.addPage();
    cursorY = 20;
  }

  doc.setFontSize(8);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Rumus Persentase Kehadiran = (Hadir + Terlambat) / Total Sesi Presensi Tercatat × 100%. Tanggal tanpa sesi presensi tidak dihitung sebagai Alpa.',
    14,
    cursorY
  );
  doc.text(
    `Dicetak pada ${meta.printedAtLabel} oleh ${meta.printedByName}`,
    14,
    cursorY + 4.5
  );

  // Ruang Tanda Tangan
  const signY = cursorY + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);

  doc.text('Mengetahui,', 26, signY);
  doc.text('Kepala Madrasah', 26, signY + 5);
  doc.text('___________________________', 26, signY + 23);

  doc.text(`Tarogong, ${meta.printedAtLabel.split(',')[0] ?? ''}`, 205, signY);
  doc.text('Wali Kelas,', 205, signY + 5);
  doc.text(
    meta.homeroomTeacherName !== '—'
      ? meta.homeroomTeacherName
      : '___________________________',
    205,
    signY + 23
  );

  doc.save(filename);
}

export async function exportStudentDetailToPdf(
  params: {
    studentName: string;
    nis: string;
    className: string;
    periodLabel: string;
    printedAtLabel: string;
    printedByName: string;
    counts: StatusCounts;
    totalRecorded: number;
    percent: number | null;
  },
  dailyRows: StudentDailyDetailExportRow[],
  filename: string
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let cursorY = await drawOfficialKopSurat(doc);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 41, 74);
  doc.text('LAPORAN DETAIL PRESENSI SISWA', pageWidth / 2, cursorY, {
    align: 'center',
  });
  cursorY += 4.5;

  // Kartu Identitas Siswa
  const metaBoxY = cursorY;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, metaBoxY, pageWidth - 28, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Nama Siswa : ${params.studentName}`, 18, metaBoxY + 5.8);
  doc.text(`NIS        : ${params.nis}`, 18, metaBoxY + 11.4);
  doc.text(`Kelas      : ${params.className}`, 132, metaBoxY + 5.8);
  doc.text(`Periode    : ${params.periodLabel}`, 132, metaBoxY + 11.4);

  const kpiX = pageWidth - 58;
  doc.setFillColor(224, 242, 254);
  doc.setDrawColor(125, 211, 252);
  doc.roundedRect(kpiX, metaBoxY + 1.8, 41, 12.4, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(7, 89, 133);
  doc.text('KEHADIRAN', kpiX + 20.5, metaBoxY + 5.6, { align: 'center' });
  doc.setFontSize(11);
  doc.setTextColor(12, 74, 110);
  doc.text(
    formatAttendancePercentage(params.percent),
    kpiX + 20.5,
    metaBoxY + 11.6,
    { align: 'center' }
  );

  // 6 Kartu Ringkasan Status (H, T, S, I, A, Total Sesi) sesuai UI Detail Presensi Siswa
  cursorY = drawStatBoxesRow(doc, metaBoxY + 18.5, [
    {
      label: 'Hadir (H)',
      value: String(params.counts.H),
      fill: [236, 253, 245],
      border: [167, 243, 208],
      labelColor: [4, 120, 87],
      valueColor: [6, 78, 59],
    },
    {
      label: 'Terlambat (T)',
      value: String(params.counts.T),
      fill: [255, 247, 237],
      border: [254, 215, 170],
      labelColor: [194, 65, 12],
      valueColor: [124, 45, 18],
    },
    {
      label: 'Sakit (S)',
      value: String(params.counts.S),
      fill: [255, 251, 235],
      border: [253, 230, 138],
      labelColor: [180, 83, 9],
      valueColor: [120, 53, 15],
    },
    {
      label: 'Izin (I)',
      value: String(params.counts.I),
      fill: [240, 249, 255],
      border: [186, 230, 253],
      labelColor: [3, 105, 161],
      valueColor: [12, 74, 110],
    },
    {
      label: 'Alpa (A)',
      value: String(params.counts.A),
      fill: [255, 241, 242],
      border: [254, 205, 211],
      labelColor: [190, 18, 60],
      valueColor: [136, 19, 55],
    },
    {
      label: 'Total Sesi',
      value: String(params.totalRecorded),
      fill: [248, 250, 252],
      border: [203, 213, 225],
      labelColor: [71, 85, 105],
      valueColor: [15, 23, 42],
    },
  ]);

  autoTable(doc, {
    startY: cursorY + 4,
    head: [
      ['No', 'Tanggal', 'Kelas', 'Status', 'Catatan', 'Status Sesi', 'Petugas'],
    ],
    body: dailyRows.map((r, idx) => [
      String(idx + 1),
      r.attendanceDate,
      r.className,
      r.status,
      r.notes || '—',
      r.sessionStatus,
      r.takenByName,
    ]),
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.3,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { cellWidth: 28, font: 'courier', fontStyle: 'bold' },
      2: { halign: 'center', cellWidth: 18, fontStyle: 'bold', textColor: [7, 89, 133] },
      3: { halign: 'center', cellWidth: 34, fontStyle: 'bold' },
      4: { cellWidth: 74 },
      5: { halign: 'center', cellWidth: 26 },
      6: { cellWidth: 77 },
    },
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 3) {
        const text = String(hookData.cell.raw ?? '');
        hookData.cell.styles.fillColor = getStatusFillColor(text);
        hookData.cell.styles.textColor = getStatusTextColor(text);
      }
    },
    margin: { left: 14, right: 14 },
  });

  let footerY = (doc.lastAutoTable?.finalY ?? cursorY + 20) + 7;
  if (footerY + 14 > pageHeight - 10) {
    doc.addPage();
    footerY = 18;
  }

  doc.setFontSize(8);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Rumus Persentase Kehadiran = (Hadir + Terlambat) / Total Sesi Presensi Tercatat × 100%.',
    14,
    footerY
  );
  doc.text(
    `Dicetak pada ${params.printedAtLabel} oleh ${params.printedByName}`,
    14,
    footerY + 4.5
  );

  doc.save(filename);
}

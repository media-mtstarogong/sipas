import JSZip from 'jszip';
import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { decryptQrToken } from '@/lib/auth/qr-crypto';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validations/master';

function sanitizeFileSegment(text: string): string {
  return text
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

interface QrDownloadRow {
  student_id: string;
  token_encrypted: string;
  students:
    | {
        nis: string;
        full_name: string;
        is_active: boolean;
        class_id: string;
        classes: { class_name: string } | { class_name: string }[] | null;
      }
    | {
        nis: string;
        full_name: string;
        is_active: boolean;
        class_id: string;
        classes: { class_name: string } | { class_name: string }[] | null;
      }[]
    | null;
}

export async function GET(request: Request) {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get('scope') ?? 'all';
  const studentId = searchParams.get('studentId');
  const classId = searchParams.get('classId');

  const supabase = await createClient();

  let query = supabase
    .from('student_qr_tokens')
    .select(
      'student_id, token_encrypted, students!inner(nis, full_name, is_active, class_id, classes(class_name))'
    )
    .eq('is_active', true);

  if (scope === 'student') {
    if (!isValidUuid(studentId)) {
      return NextResponse.json({ error: 'studentId tidak valid.' }, { status: 400 });
    }
    query = query.eq('student_id', studentId);
  } else if (scope === 'class') {
    if (!isValidUuid(classId)) {
      return NextResponse.json({ error: 'classId tidak valid.' }, { status: 400 });
    }
    query = query.eq('students.class_id', classId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: `Gagal memuat data QR: ${error.message}` },
      { status: 500 }
    );
  }

  const rows = ((data ?? []) as QrDownloadRow[]).filter((row) => {
    const st = Array.isArray(row.students) ? row.students[0] : row.students;
    return Boolean(st && st.is_active);
  });

  if (rows.length === 0) {
    return NextResponse.json(
      { error: 'Belum ada QR Code aktif pada cakupan yang dipilih.' },
      { status: 404 }
    );
  }

  if (scope === 'student') {
    const row = rows[0];
    const st = Array.isArray(row.students) ? row.students[0] : row.students;
    if (!st) {
      return NextResponse.json({ error: 'Siswa tidak ditemukan.' }, { status: 404 });
    }

    const rawToken = decryptQrToken(row.token_encrypted);
    const pngBuffer = await QRCode.toBuffer(rawToken, {
      type: 'png',
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
    });

    const filename = `QR_${sanitizeFileSegment(st.nis)}_${sanitizeFileSegment(st.full_name)}.png`;
    return new NextResponse(new Uint8Array(pngBuffer), {
      headers: {
        'Content-Type': 'image/png',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  const zip = new JSZip();
  let singleClassName = '';

  for (const row of rows) {
    const st = Array.isArray(row.students) ? row.students[0] : row.students;
    if (!st) continue;
    const cls = Array.isArray(st.classes) ? st.classes[0] : st.classes;
    const className = cls?.class_name ?? 'Tanpa_Kelas';
    singleClassName = className;

    const rawToken = decryptQrToken(row.token_encrypted);
    const pngBuffer = await QRCode.toBuffer(rawToken, {
      type: 'png',
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
    });

    const fileName = `${sanitizeFileSegment(st.nis)}_${sanitizeFileSegment(st.full_name)}.png`;
    if (scope === 'class') {
      zip.file(fileName, pngBuffer);
    } else {
      zip.file(`${sanitizeFileSegment(className)}/${fileName}`, pngBuffer);
    }
  }

  const zipBuffer = await zip.generateAsync({ type: 'uint8array' });
  const zipFilename =
    scope === 'class'
      ? `QR_Kelas_${sanitizeFileSegment(singleClassName || 'SIPAS')}.zip`
      : 'QR_Semua_Siswa_SIPAS.zip';

  return new NextResponse(Buffer.from(zipBuffer), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zipFilename}"`,
    },
  });
}

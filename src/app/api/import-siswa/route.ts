import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import {
  MAX_IMPORT_FILE_BYTES,
  parseExcelBuffer,
  validateImportRows,
  type ClassLookupItem,
  type ExistingStudentLookup,
  type ImportColumnMapping,
  type ImportDuplicateMode,
} from '@/lib/validations/student-import';

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls'];

export async function POST(request: Request) {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    revalidatePath('/siswa');
  revalidatePath('/kelas');
  revalidatePath('/dashboard');

  return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Permintaan impor harus menggunakan format FormData.' },
      { status: 400 }
    );
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'File Excel wajib diunggah.' },
      { status: 400 }
    );
  }

  const lowerName = file.name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return NextResponse.json(
      { error: 'Format file tidak didukung. Gunakan file Excel (.xlsx atau .xls).' },
      { status: 400 }
    );
  }

  if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
    return NextResponse.json(
      { error: 'Ukuran file harus lebih dari 0 byte dan maksimal 5 MB.' },
      { status: 400 }
    );
  }

  const sheetName = String(formData.get('sheetName') ?? '').trim();
  const duplicateModeRaw = String(formData.get('duplicateMode') ?? 'update');
  const duplicateMode: ImportDuplicateMode =
    duplicateModeRaw === 'skip' ? 'skip' : 'update';

  let mapping: ImportColumnMapping;
  try {
    const rawMapping = String(formData.get('mapping') ?? '{}');
    const parsed = JSON.parse(rawMapping) as Partial<ImportColumnMapping>;
    mapping = {
      nis: String(parsed.nis ?? ''),
      nisn: String(parsed.nisn ?? ''),
      full_name: String(parsed.full_name ?? ''),
      gender: String(parsed.gender ?? ''),
      class_name: String(parsed.class_name ?? ''),
    };
  } catch {
    return NextResponse.json(
      { error: 'Pemetaan kolom tidak valid.' },
      { status: 400 }
    );
  }

  if (!mapping.nis || !mapping.full_name || !mapping.class_name) {
    return NextResponse.json(
      { error: 'Pemetaan kolom NIS, Nama Siswa, dan Kelas wajib dipilih.' },
      { status: 400 }
    );
  }

  let parsedSheet;
  try {
    const buffer = await file.arrayBuffer();
    parsedSheet = parseExcelBuffer(buffer, sheetName || undefined);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Gagal membaca file Excel di server.',
      },
      { status: 400 }
    );
  }

  if (parsedSheet.rows.length === 0) {
    return NextResponse.json(
      { error: 'Worksheet Excel kosong dan tidak memiliki baris data.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  const [{ data: classes, error: classErr }, { data: existingStudents, error: stErr }] =
    await Promise.all([
      supabase.from('classes').select('id, class_name'),
      supabase.from('students').select('id, nis, nisn'),
    ]);

  if (classErr || stErr) {
    return NextResponse.json(
      { error: 'Gagal memuat data referensi kelas dan siswa dari database.' },
      { status: 500 }
    );
  }

  const validation = validateImportRows({
    rows: parsedSheet.rows,
    mapping,
    classes: (classes ?? []) as ClassLookupItem[],
    existingStudents: (existingStudents ?? []) as ExistingStudentLookup[],
    duplicateMode,
  });

  const rowsToInsert = validation.rows.filter(
    (r) => r.status === 'insert' && r.class_id
  );
  const rowsToUpdate = validation.rows.filter(
    (r) => r.status === 'update' && r.class_id && r.existing_student_id
  );

  if (rowsToInsert.length === 0 && rowsToUpdate.length === 0) {
    return NextResponse.json(
      {
        error:
          'Tidak ada baris valid untuk disimpan. Periksa kembali hasil validasi.',
        validation,
      },
      { status: 400 }
    );
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let failedCount = validation.counts.error;
  const runtimeErrors: Array<{ rowNumber: number; nis: string; message: string }> =
    [];

  // Batch insert siswa baru (chunk 100 baris)
  const BATCH_SIZE = 100;
  for (let i = 0; i < rowsToInsert.length; i += BATCH_SIZE) {
    const batch = rowsToInsert.slice(i, i + BATCH_SIZE);
    const payload = batch.map((row) => ({
      nis: row.nis,
      nisn: row.nisn,
      full_name: row.full_name,
      gender: row.gender,
      class_id: row.class_id!,
      is_active: true,
    }));

    const { error: insertErr } = await supabase.from('students').insert(payload);
    if (!insertErr) {
      insertedCount += batch.length;
    } else {
      // Fallback per baris agar baris valid lain tidak ikut gagal
      for (const row of batch) {
        const { error: singleErr } = await supabase.from('students').insert({
          nis: row.nis,
          nisn: row.nisn,
          full_name: row.full_name,
          gender: row.gender,
          class_id: row.class_id!,
          is_active: true,
        });
        if (singleErr) {
          failedCount += 1;
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            nis: row.nis,
            message: singleErr.message,
          });
        } else {
          insertedCount += 1;
        }
      }
    }
  }

  // Pembaruan siswa yang sudah ada berdasarkan NIS (tidak menghapus data lama / histori)
  for (const row of rowsToUpdate) {
    const { error: updateErr } = await supabase
      .from('students')
      .update({
        nisn: row.nisn,
        full_name: row.full_name,
        gender: row.gender,
        class_id: row.class_id!,
      })
      .eq('id', row.existing_student_id!);

    if (updateErr) {
      failedCount += 1;
      runtimeErrors.push({
        rowNumber: row.rowNumber,
        nis: row.nis,
        message: updateErr.message,
      });
    } else {
      updatedCount += 1;
    }
  }

  revalidatePath('/siswa');
  revalidatePath('/kelas');
  revalidatePath('/dashboard');

  return NextResponse.json({
    summary: {
      totalRows: validation.counts.total,
      insertedCount,
      updatedCount,
      skippedCount: validation.counts.skip,
      failedCount,
    },
    runtimeErrors,
    rows: validation.rows,
  });
}

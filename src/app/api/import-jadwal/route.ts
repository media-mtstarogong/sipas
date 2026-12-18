import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { verifyServerAdmin } from '@/lib/auth/session';
import { normalizeScheduleSettings } from '@/lib/schedules/time-calculator';
import { createClient } from '@/lib/supabase/server';
import {
  validateScheduleImportRows,
  type ExistingScheduleLookup,
  type ScheduleImportColumnMapping,
  type ScheduleImportDuplicateMode,
  type ScheduleLookupAcademicYear,
  type ScheduleLookupClass,
  type ScheduleLookupSubject,
  type ScheduleLookupTeacher,
} from '@/lib/validations/schedule-import';
import {
  MAX_IMPORT_FILE_BYTES,
  parseExcelBuffer,
} from '@/lib/validations/student-import';

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls'];

export async function POST(request: Request) {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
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
      { error: 'Format file harus .xlsx atau .xls.' },
      { status: 400 }
    );
  }

  if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
    return NextResponse.json(
      { error: 'Ukuran file harus > 0 byte dan maksimal 5 MB.' },
      { status: 400 }
    );
  }

  const sheetName = String(formData.get('sheetName') ?? '').trim();
  const duplicateMode: ScheduleImportDuplicateMode =
    String(formData.get('duplicateMode') ?? 'update') === 'skip'
      ? 'skip'
      : 'update';
  const autoCreateSubjects =
    String(formData.get('autoCreateSubjects') ?? 'true') !== 'false';

  let mapping: ScheduleImportColumnMapping;
  try {
    const raw = JSON.parse(
      String(formData.get('mapping') ?? '{}')
    ) as Partial<ScheduleImportColumnMapping>;
    mapping = {
      academic_year_name: String(raw.academic_year_name ?? ''),
      day_name: String(raw.day_name ?? ''),
      jp_count: String(raw.jp_count ?? ''),
      period_number: String(raw.period_number ?? ''),
      start_time: String(raw.start_time ?? ''),
      end_time: String(raw.end_time ?? ''),
      class_name: String(raw.class_name ?? ''),
      subject_code: String(raw.subject_code ?? ''),
      subject_name: String(raw.subject_name ?? ''),
      teacher_name: String(raw.teacher_name ?? ''),
      is_active: String(raw.is_active ?? ''),
    };
  } catch {
    return NextResponse.json(
      { error: 'Pemetaan kolom tidak valid.' },
      { status: 400 }
    );
  }

  if (
    !mapping.day_name ||
    !mapping.start_time ||
    (!mapping.jp_count && !mapping.end_time) ||
    !mapping.class_name ||
    !mapping.teacher_name ||
    (!mapping.subject_name && !mapping.subject_code)
  ) {
    return NextResponse.json(
      {
        error:
          'Kolom Hari, Jam Mulai, Jumlah JP (atau Jam Selesai), Kelas, Mata Pelajaran, dan Nama Guru wajib dipetakan.',
      },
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
            : 'Gagal membaca file Excel jadwal.',
      },
      { status: 400 }
    );
  }

  if (parsedSheet.rows.length === 0) {
    return NextResponse.json(
      { error: 'Worksheet Excel kosong.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  const [
    { data: academicYears },
    { data: classes },
    { data: subjects },
    { data: staffRows },
    { data: existingSchedules },
    { data: settingsRow },
  ] = await Promise.all([
    supabase
      .from('academic_years')
      .select('id, year_name, is_active')
      .order('start_date', { ascending: false }),
    supabase.from('classes').select('id, class_name'),
    supabase.from('subjects').select('id, subject_code, subject_name'),
    supabase.rpc('list_active_staff_names'),
    supabase
      .from('lesson_schedules')
      .select(
        'id, academic_year_id, class_id, teacher_id, day_of_week, period_number, jp_count, start_time, end_time, is_active'
      ),
    supabase
      .from('schedule_settings')
      .select('id, jp_duration_minutes, school_start_time, breaks')
      .maybeSingle(),
  ]);

  const scheduleSettings = normalizeScheduleSettings(
    (settingsRow as {
      id?: string;
      jp_duration_minutes?: number;
      school_start_time?: string;
      breaks?: unknown;
    } | null) ?? null
  );

  const subjectList = (subjects ?? []) as ScheduleLookupSubject[];
  const validation = validateScheduleImportRows({
    rows: parsedSheet.rows,
    mapping,
    academicYears: (academicYears ?? []) as ScheduleLookupAcademicYear[],
    classes: (classes ?? []) as ScheduleLookupClass[],
    subjects: subjectList,
    teachers: ((staffRows ?? []) as Array<{ id: string; full_name: string }>).map(
      (t): ScheduleLookupTeacher => ({ id: t.id, full_name: t.full_name })
    ),
    existingSchedules: (existingSchedules ?? []) as ExistingScheduleLookup[],
    duplicateMode,
    autoCreateSubjects,
    scheduleSettings,
  });

  // Buat mata pelajaran baru jika autoCreateSubjects = true
  const createdSubjectIdByKey = new Map<string, string>();
  const usedCodes = new Set(
    subjectList.map((s) => s.subject_code.trim().toUpperCase())
  );

  if (autoCreateSubjects) {
    const toCreate = new Map<string, { code: string; name: string }>();
    for (const r of validation.rows) {
      if (
        (r.status === 'insert' || r.status === 'update') &&
        !r.subject_id &&
        r.will_create_subject &&
        r.subject_name
      ) {
        const nameKey = r.subject_name.trim().toLowerCase();
        if (!toCreate.has(nameKey)) {
          let candidateCode = (r.subject_code || 'MP')
            .trim()
            .toUpperCase()
            .slice(0, 20);
          let suffix = 1;
          while (usedCodes.has(candidateCode)) {
            candidateCode = `${candidateCode.slice(0, 16)}${suffix}`;
            suffix += 1;
          }
          usedCodes.add(candidateCode);
          toCreate.set(nameKey, {
            code: candidateCode,
            name: r.subject_name.trim(),
          });
        }
      }
    }

    if (toCreate.size > 0) {
      const { data: insertedSubjects, error: subInsErr } = await supabase
        .from('subjects')
        .insert(
          Array.from(toCreate.values()).map((s) => ({
            subject_code: s.code,
            subject_name: s.name,
            is_active: true,
          }))
        )
        .select('id, subject_name');

      if (subInsErr) {
        return NextResponse.json(
          { error: `Gagal membuat mata pelajaran baru: ${subInsErr.message}` },
          { status: 500 }
        );
      }

      for (const s of insertedSubjects ?? []) {
        createdSubjectIdByKey.set(s.subject_name.trim().toLowerCase(), s.id);
      }
    }
  }

  let insertedCount = 0;
  let updatedCount = 0;

  const insertPayloads: Array<Record<string, unknown>> = [];
  for (const r of validation.rows) {
    if (r.status !== 'insert' && r.status !== 'update') continue;
    const resolvedSubjectId =
      r.subject_id ??
      createdSubjectIdByKey.get(r.subject_name.trim().toLowerCase()) ??
      null;

    if (
      !resolvedSubjectId ||
      !r.academic_year_id ||
      !r.class_id ||
      !r.teacher_id ||
      !r.day_of_week ||
      !r.period_number ||
      !r.start_time ||
      !r.end_time
    ) {
      continue;
    }

    if (r.status === 'insert') {
      insertPayloads.push({
        academic_year_id: r.academic_year_id,
        class_id: r.class_id,
        subject_id: resolvedSubjectId,
        teacher_id: r.teacher_id,
        day_of_week: r.day_of_week,
        period_number: r.period_number,
        jp_count: r.jp_count ?? 1,
        start_time: r.start_time,
        end_time: r.end_time,
        is_active: r.is_active,
      });
    } else if (r.status === 'update' && r.existing_schedule_id) {
      const { error: upErr } = await supabase
        .from('lesson_schedules')
        .update({
          subject_id: resolvedSubjectId,
          teacher_id: r.teacher_id,
          period_number: r.period_number ?? 1,
          jp_count: r.jp_count ?? 1,
          start_time: r.start_time,
          end_time: r.end_time,
          is_active: r.is_active,
        })
        .eq('id', r.existing_schedule_id);
      if (upErr) {
        return NextResponse.json(
          { error: `Gagal memperbarui jadwal baris ${r.rowNumber}: ${upErr.message}` },
          { status: 500 }
        );
      }
      updatedCount += 1;
    }
  }

  if (insertPayloads.length > 0) {
    const { error: insErr } = await supabase
      .from('lesson_schedules')
      .insert(insertPayloads);
    if (insErr) {
      return NextResponse.json(
        { error: `Gagal menyimpan jadwal baru: ${insErr.message}` },
        { status: 500 }
      );
    }
    insertedCount = insertPayloads.length;
  }

  revalidatePath('/jadwal');
  revalidatePath('/absensi');
  revalidatePath('/monitoring-guru');
  revalidatePath('/dashboard');

  return NextResponse.json({
    ok: true,
    inserted: insertedCount,
    updated: updatedCount,
    skipped: validation.counts.skip,
    errors: validation.counts.error,
    createdSubjects: createdSubjectIdByKey.size,
  });
}

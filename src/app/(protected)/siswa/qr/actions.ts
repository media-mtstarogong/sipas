'use server';

import { revalidatePath } from 'next/cache';
import { generateQrTokenMaterial } from '@/lib/auth/qr-crypto';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validations/master';

export interface QrActionResult {
  ok: boolean;
  message: string;
}

export async function generateMissingQrTokensAction(
  classId?: string
): Promise<QrActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (classId && !isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.' };
  }

  const supabase = await createClient();

  let studentsQuery = supabase
    .from('students')
    .select('id')
    .eq('is_active', true);

  if (classId) {
    studentsQuery = studentsQuery.eq('class_id', classId);
  }

  const [{ data: students, error: stErr }, { data: activeTokens, error: tokErr }] =
    await Promise.all([
      studentsQuery,
      supabase
        .from('student_qr_tokens')
        .select('student_id')
        .eq('is_active', true),
    ]);

  if (stErr || tokErr) {
    return {
      ok: false,
      message: 'Gagal memeriksa daftar siswa dan token QR.',
    };
  }

  const activeSet = new Set((activeTokens ?? []).map((t) => t.student_id));
  const missingStudentIds = (students ?? [])
    .map((s) => s.id)
    .filter((id) => !activeSet.has(id));

  if (missingStudentIds.length === 0) {
    return {
      ok: true,
      message: 'Semua siswa aktif pada cakupan ini sudah memiliki QR Code aktif.',
    };
  }

  const rowsToInsert = missingStudentIds.map((studentId) => {
    const material = generateQrTokenMaterial();
    return {
      student_id: studentId,
      token_hash: material.tokenHash,
      token_encrypted: material.tokenEncrypted,
      is_active: true,
      created_by: auth.user.id,
    };
  });

  const BATCH_SIZE = 100;
  for (let i = 0; i < rowsToInsert.length; i += BATCH_SIZE) {
    const batch = rowsToInsert.slice(i, i + BATCH_SIZE);
    const { error: insertErr } = await supabase
      .from('student_qr_tokens')
      .insert(batch);
    if (insertErr) {
      return {
        ok: false,
        message: `Gagal membuat sebagian QR Code: ${insertErr.message}`,
      };
    }
  }

  revalidatePath('/siswa/qr');
  revalidatePath('/siswa');

  return {
    ok: true,
    message: `Berhasil membuat ${rowsToInsert.length} QR Code unik baru untuk siswa.`,
  };
}

export async function regenerateStudentQrTokenAction(
  studentId: string
): Promise<QrActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const supabase = await createClient();

  const { error: revokeErr } = await supabase
    .from('student_qr_tokens')
    .update({
      is_active: false,
      revoked_at: new Date().toISOString(),
      revoked_by: auth.user.id,
    })
    .eq('student_id', studentId)
    .eq('is_active', true);

  if (revokeErr) {
    return {
      ok: false,
      message: `Gagal mencabut QR Code lama: ${revokeErr.message}`,
    };
  }

  const material = generateQrTokenMaterial();
  const { error: insertErr } = await supabase
    .from('student_qr_tokens')
    .insert({
      student_id: studentId,
      token_hash: material.tokenHash,
      token_encrypted: material.tokenEncrypted,
      is_active: true,
      created_by: auth.user.id,
    });

  if (insertErr) {
    return {
      ok: false,
      message: `Gagal membuat QR Code baru: ${insertErr.message}`,
    };
  }

  revalidatePath('/siswa/qr');
  return {
    ok: true,
    message: 'QR Code siswa berhasil dibuat ulang (QR lama otomatis dicabut).',
  };
}

export async function revokeStudentQrTokenAction(
  studentId: string
): Promise<QrActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('student_qr_tokens')
    .update({
      is_active: false,
      revoked_at: new Date().toISOString(),
      revoked_by: auth.user.id,
    })
    .eq('student_id', studentId)
    .eq('is_active', true);

  if (error) {
    return {
      ok: false,
      message: `Gagal mencabut QR Code: ${error.message}`,
    };
  }

  revalidatePath('/siswa/qr');
  return {
    ok: true,
    message: 'QR Code siswa berhasil dicabut dan tidak lagi berlaku saat dipindai.',
  };
}

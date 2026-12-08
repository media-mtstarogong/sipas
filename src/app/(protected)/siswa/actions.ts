'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import {
  isValidUuid,
  validateStudentInput,
  type StudentPayloadInput,
} from '@/lib/validations/master';

export interface ActionResult {
  ok: boolean;
  message: string;
}

function mapStudentDbError(error: { code?: string; message: string }): string {
  if (error.code === '23505') {
    if (error.message.includes('nisn')) {
      return 'NISN tersebut sudah digunakan oleh siswa lain.';
    }
    return 'NIS tersebut sudah terdaftar pada siswa lain.';
  }
  if (error.code === '23503') {
    return 'Kelas yang dipilih tidak ditemukan.';
  }
  return `Gagal menyimpan data siswa: ${error.message}`;
}

export async function createStudentAction(
  input: StudentPayloadInput
): Promise<ActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  const validated = validateStudentInput(input);
  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from('students').insert(validated.data);

  if (error) {
    return { ok: false, message: mapStudentDbError(error) };
  }

  revalidatePath('/siswa');
  revalidatePath('/kelas');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Siswa "${validated.data.full_name}" berhasil ditambahkan.`,
  };
}

export async function updateStudentAction(
  studentId: string,
  input: StudentPayloadInput
): Promise<ActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  if (!isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const validated = validateStudentInput(input);
  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('students')
    .update(validated.data)
    .eq('id', studentId);

  if (error) {
    return { ok: false, message: mapStudentDbError(error) };
  }

  revalidatePath('/siswa');
  revalidatePath('/kelas');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Data siswa "${validated.data.full_name}" berhasil diperbarui.`,
  };
}

export async function setStudentActiveStatusAction(
  studentId: string,
  isActive: boolean
): Promise<ActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  if (!isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('students')
    .update({ is_active: isActive })
    .eq('id', studentId);

  if (error) {
    return {
      ok: false,
      message: `Gagal memperbarui status siswa: ${error.message}`,
    };
  }

  revalidatePath('/siswa');
  revalidatePath('/kelas');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: isActive
      ? 'Siswa berhasil diaktifkan kembali.'
      : 'Siswa berhasil dinonaktifkan.',
  };
}

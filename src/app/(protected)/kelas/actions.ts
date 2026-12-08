'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import {
  isValidUuid,
  validateClassInput,
  type ClassPayloadInput,
} from '@/lib/validations/master';

export interface ClassActionResult {
  ok: boolean;
  message: string;
}

export async function createClassAction(
  input: ClassPayloadInput
): Promise<ClassActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  const validated = validateClassInput(input);
  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from('classes').insert(validated.data);

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        message: `Kelas "${validated.data.class_name}" sudah terdaftar.`,
      };
    }
    return { ok: false, message: `Gagal menambah kelas: ${error.message}` };
  }

  revalidatePath('/kelas');
  revalidatePath('/siswa');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Kelas "${validated.data.class_name}" berhasil ditambahkan.`,
  };
}

export async function updateClassAction(
  classId: string,
  input: ClassPayloadInput
): Promise<ClassActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  if (!isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.' };
  }

  const validated = validateClassInput(input);
  if (!validated.ok) {
    return { ok: false, message: validated.message };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('classes')
    .update(validated.data)
    .eq('id', classId);

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        message: `Nama kelas "${validated.data.class_name}" sudah digunakan kelas lain.`,
      };
    }
    return { ok: false, message: `Gagal memperbarui kelas: ${error.message}` };
  }

  revalidatePath('/kelas');
  revalidatePath('/siswa');
  revalidatePath('/pengguna');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Data kelas "${validated.data.class_name}" berhasil diperbarui.`,
  };
}

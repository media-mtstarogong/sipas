'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import {
  isValidUuid,
  validateAcademicYearInput,
  type AcademicYearPayloadInput,
} from '@/lib/validations/master';

export interface AcademicYearActionResult {
  ok: boolean;
  message: string;
}

export async function createAcademicYearAction(
  input: AcademicYearPayloadInput
): Promise<AcademicYearActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const validated = validateAcademicYearInput(input);
  if (!validated.ok) return { ok: false, message: validated.message };

  const supabase = await createClient();

  if (validated.data.is_active) {
    await supabase
      .from('academic_years')
      .update({ is_active: false })
      .eq('is_active', true);
  }

  const { error } = await supabase
    .from('academic_years')
    .insert(validated.data);

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        message: `Tahun pelajaran "${validated.data.year_name}" sudah ada.`,
      };
    }
    return {
      ok: false,
      message: `Gagal menambah tahun pelajaran: ${error.message}`,
    };
  }

  revalidatePath('/tahun-pelajaran');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Tahun pelajaran "${validated.data.year_name}" berhasil ditambahkan.`,
  };
}

export async function updateAcademicYearAction(
  id: string,
  input: AcademicYearPayloadInput
): Promise<AcademicYearActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(id)) {
    return { ok: false, message: 'ID tahun pelajaran tidak valid.' };
  }

  const validated = validateAcademicYearInput(input);
  if (!validated.ok) return { ok: false, message: validated.message };

  const supabase = await createClient();

  if (validated.data.is_active) {
    await supabase
      .from('academic_years')
      .update({ is_active: false })
      .eq('is_active', true)
      .neq('id', id);
  }

  const { error } = await supabase
    .from('academic_years')
    .update(validated.data)
    .eq('id', id);

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        message: `Nama tahun pelajaran "${validated.data.year_name}" sudah digunakan.`,
      };
    }
    return {
      ok: false,
      message: `Gagal memperbarui tahun pelajaran: ${error.message}`,
    };
  }

  revalidatePath('/tahun-pelajaran');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Tahun pelajaran "${validated.data.year_name}" berhasil diperbarui.`,
  };
}

export async function setActiveAcademicYearAction(
  id: string
): Promise<AcademicYearActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(id)) {
    return { ok: false, message: 'ID tahun pelajaran tidak valid.' };
  }

  const supabase = await createClient();
  const { error: resetErr } = await supabase
    .from('academic_years')
    .update({ is_active: false })
    .eq('is_active', true);

  if (resetErr) {
    return {
      ok: false,
      message: `Gagal menonaktifkan tahun pelajaran sebelumnya: ${resetErr.message}`,
    };
  }

  const { error } = await supabase
    .from('academic_years')
    .update({ is_active: true })
    .eq('id', id);

  if (error) {
    return {
      ok: false,
      message: `Gagal mengaktifkan tahun pelajaran: ${error.message}`,
    };
  }

  revalidatePath('/tahun-pelajaran');
  revalidatePath('/dashboard');

  return { ok: true, message: 'Tahun pelajaran aktif berhasil diperbarui.' };
}

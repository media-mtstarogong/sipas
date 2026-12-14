'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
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

function revalidateAllAcademicPaths() {
  revalidatePath('/kelas');
  revalidatePath('/kelas/kenaikan');
  revalidatePath('/siswa');
  revalidatePath('/siswa/qr');
  revalidatePath('/pengguna');
  revalidatePath('/absensi');
  revalidatePath('/dashboard');
  revalidatePath('/laporan');
  revalidatePath('/laporan/bulanan');
  revalidatePath('/laporan/semester');
  revalidatePath('/laporan/detail-siswa');
}

async function deleteOrphanStudentAuthAccounts(
  orphanIds: unknown
): Promise<number> {
  if (!Array.isArray(orphanIds) || orphanIds.length === 0) return 0;
  const cleanIds = orphanIds
    .map((id) => String(id ?? '').trim())
    .filter((id) => isValidUuid(id));
  if (cleanIds.length === 0) return 0;

  const adminSdk = createAdminClient();
  let deleted = 0;
  for (const uid of cleanIds) {
    const { error } = await adminSdk.auth.admin.deleteUser(uid);
    if (!error) deleted += 1;
  }
  return deleted;
}

export async function promoteStudentsAction(params: {
  studentIds: string[];
  targetClassId: string;
}): Promise<ClassActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  if (!isValidUuid(params.targetClassId)) {
    return { ok: false, message: 'Kelas tujuan tidak valid.' };
  }

  const cleanIds = Array.from(
    new Set(
      (params.studentIds ?? [])
        .map((id) => id.trim())
        .filter((id) => isValidUuid(id))
    )
  );
  if (cleanIds.length === 0) {
    return {
      ok: false,
      message: 'Pilih minimal satu siswa yang akan dinaikkan kelas.',
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_promote_students', {
    p_student_ids: cleanIds,
    p_target_class_id: params.targetClassId,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal memproses kenaikan kelas: ${error.message}`,
    };
  }

  const result = (data ?? {}) as {
    moved_count?: number;
    target_class_name?: string;
  };

  revalidateAllAcademicPaths();

  return {
    ok: true,
    message: `${result.moved_count ?? cleanIds.length} siswa berhasil dinaikkan / dipindahkan ke Kelas ${result.target_class_name ?? ''}.`,
  };
}

export async function purgeGraduatedStudentsAction(params: {
  studentIds: string[];
}): Promise<ClassActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  const cleanIds = Array.from(
    new Set(
      (params.studentIds ?? [])
        .map((id) => id.trim())
        .filter((id) => isValidUuid(id))
    )
  );
  if (cleanIds.length === 0) {
    return {
      ok: false,
      message: 'Pilih minimal satu siswa lulus yang akan dihapus.',
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_purge_graduated_students', {
    p_student_ids: cleanIds,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menghapus siswa lulus: ${error.message}`,
    };
  }

  const result = (data ?? {}) as {
    deleted_students?: number;
    deleted_records?: number;
    orphan_account_ids?: unknown;
  };

  const deletedAccounts = await deleteOrphanStudentAuthAccounts(
    result.orphan_account_ids
  );

  revalidateAllAcademicPaths();

  return {
    ok: true,
    message: `${result.deleted_students ?? 0} siswa lulus, ${result.deleted_records ?? 0} catatan presensi, dan ${deletedAccounts} akun login siswa berhasil dihapus permanen.`,
  };
}

export async function deleteClassWithDataAction(params: {
  classId: string;
}): Promise<ClassActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  if (!isValidUuid(params.classId)) {
    return { ok: false, message: 'ID kelas tidak valid.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_purge_graduated_class', {
    p_class_id: params.classId,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menghapus kelas: ${error.message}`,
    };
  }

  const result = (data ?? {}) as {
    class_name?: string;
    deleted_students?: number;
    deleted_sessions?: number;
    deleted_records?: number;
    orphan_account_ids?: unknown;
  };

  const deletedAccounts = await deleteOrphanStudentAuthAccounts(
    result.orphan_account_ids
  );

  revalidateAllAcademicPaths();

  return {
    ok: true,
    message: `Kelas "${result.class_name ?? ''}" berhasil dihapus beserta ${result.deleted_students ?? 0} siswa, ${result.deleted_sessions ?? 0} sesi presensi, dan ${deletedAccounts} akun login siswa.`,
  };
}

'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { isValidUserRole, isValidUuid } from '@/lib/validations/master';
import type { UserRole } from '@/types/database';

export interface UserActionResult {
  ok: boolean;
  message: string;
}

export interface CreateUserInput {
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
  is_active: boolean;
  teachingClassIds: string[];
  homeroomClassIds: string[];
  piketDays?: number[];
}

export interface UpdateUserInput {
  full_name: string;
  role: UserRole;
  is_active: boolean;
  new_password?: string;
  teachingClassIds: string[];
  homeroomClassIds: string[];
  piketDays?: number[];
}

function sanitizeUuidList(ids: string[]): string[] {
  return Array.from(
    new Set(ids.map((id) => id.trim()).filter((id) => isValidUuid(id)))
  );
}

async function syncTeacherAndHomeroomAssignments(params: {
  userId: string;
  adminId: string;
  role: UserRole;
  teachingClassIds: string[];
  homeroomClassIds: string[];
  piketDays: number[];
}) {
  const supabase = await createClient();
  const { userId, adminId, role } = params;
  const canHoldStaffDuties = role === 'guru' || role === 'wali' || role === 'piket';
  const cleanTeaching = canHoldStaffDuties
    ? sanitizeUuidList(params.teachingClassIds)
    : [];
  const cleanHomeroom = canHoldStaffDuties
    ? sanitizeUuidList(params.homeroomClassIds)
    : [];
  const cleanPiketDays = canHoldStaffDuties
    ? Array.from(
        new Set(
          params.piketDays
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 1 && d <= 5)
        )
      ).sort((a, b) => a - b)
    : [];

  // 1. Sinkronisasi class_teachers
  await supabase.from('class_teachers').delete().eq('teacher_id', userId);
  if (cleanTeaching.length > 0) {
    await supabase.from('class_teachers').insert(
      cleanTeaching.map((classId) => ({
        teacher_id: userId,
        class_id: classId,
      }))
    );
  }

  // 2. Sinkronisasi wali kelas (classes.homeroom_teacher_id)
  await supabase
    .from('classes')
    .update({ homeroom_teacher_id: null })
    .eq('homeroom_teacher_id', userId);

  if (cleanHomeroom.length > 0) {
    await supabase
      .from('classes')
      .update({ homeroom_teacher_id: userId })
      .in('id', cleanHomeroom);
  }

  // 3. Sinkronisasi piket_assignments (Senin-Jumat)
  await supabase.from('piket_assignments').delete().eq('teacher_id', userId);
  if (cleanPiketDays.length > 0) {
    await supabase.from('piket_assignments').insert(
      cleanPiketDays.map((day) => ({
        teacher_id: userId,
        day_of_week: day,
        is_active: true,
        created_by: adminId,
      }))
    );
  }
}

export async function createUserAction(
  input: CreateUserInput
): Promise<UserActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const email = String(input.email ?? '').trim().toLowerCase();
  const fullName = String(input.full_name ?? '').trim();
  const password = String(input.password ?? '');

  if (!email || !email.includes('@')) {
    return { ok: false, message: 'Format email pengguna tidak valid.' };
  }
  if (!fullName) {
    return { ok: false, message: 'Nama lengkap wajib diisi.' };
  }
  if (password.length < 8) {
    return {
      ok: false,
      message: 'Kata sandi awal wajib minimal 8 karakter.',
    };
  }
  if (!isValidUserRole(input.role)) {
    return { ok: false, message: 'Role pengguna tidak valid.' };
  }

  const adminSdk = createAdminClient();
  const { data: created, error: createErr } =
    await adminSdk.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

  if (createErr || !created.user) {
    const msg = createErr?.message ?? 'Gagal membuat akun.';
    if (msg.toLowerCase().includes('already')) {
      return {
        ok: false,
        message: `Email "${email}" sudah terdaftar pada sistem.`,
      };
    }
    return { ok: false, message: `Gagal membuat akun: ${msg}` };
  }

  const userId = created.user.id;
  const { error: profileErr } = await adminSdk.from('profiles').upsert(
    {
      id: userId,
      full_name: fullName,
      role: input.role,
      is_active: input.is_active,
    },
    { onConflict: 'id' }
  );

  if (profileErr) {
    await adminSdk.auth.admin.deleteUser(userId);
    return {
      ok: false,
      message: `Gagal menyimpan profil pengguna: ${profileErr.message}`,
    };
  }

  await syncTeacherAndHomeroomAssignments({
    userId,
    adminId: auth.user.id,
    role: input.role,
    teachingClassIds: input.teachingClassIds,
    homeroomClassIds: input.homeroomClassIds,
    piketDays: input.piketDays ?? [],
  });

  revalidatePath('/pengguna');
  revalidatePath('/kelas');
  revalidatePath('/jadwal');
  revalidatePath('/monitoring-guru');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Akun "${fullName}" (${email}) berhasil dibuat.`,
  };
}

export async function updateUserAction(
  targetUserId: string,
  input: UpdateUserInput
): Promise<UserActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(targetUserId)) {
    return { ok: false, message: 'ID pengguna tidak valid.' };
  }

  const fullName = String(input.full_name ?? '').trim();
  if (!fullName) {
    return { ok: false, message: 'Nama lengkap wajib diisi.' };
  }
  if (!isValidUserRole(input.role)) {
    return { ok: false, message: 'Role pengguna tidak valid.' };
  }

  if (
    targetUserId === auth.user.id &&
    (!input.is_active || input.role !== 'admin')
  ) {
    return {
      ok: false,
      message:
        'Anda tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.',
    };
  }

  const newPassword = input.new_password?.trim() ?? '';
  if (newPassword && newPassword.length < 8) {
    return {
      ok: false,
      message: 'Kata sandi baru minimal 8 karakter jika ingin diubah.',
    };
  }

  const supabase = await createClient();
  const { error: profileErr } = await supabase
    .from('profiles')
    .update({
      full_name: fullName,
      role: input.role,
      is_active: input.is_active,
    })
    .eq('id', targetUserId);

  if (profileErr) {
    return {
      ok: false,
      message: `Gagal memperbarui profil pengguna: ${profileErr.message}`,
    };
  }

  if (newPassword) {
    const adminSdk = createAdminClient();
    const { error: pwErr } = await adminSdk.auth.admin.updateUserById(
      targetUserId,
      { password: newPassword }
    );
    if (pwErr) {
      return {
        ok: false,
        message: `Profil tersimpan, tetapi gagal memperbarui kata sandi: ${pwErr.message}`,
      };
    }
  }

  await syncTeacherAndHomeroomAssignments({
    userId: targetUserId,
    adminId: auth.user.id,
    role: input.role,
    teachingClassIds: input.teachingClassIds,
    homeroomClassIds: input.homeroomClassIds,
    piketDays: input.piketDays ?? [],
  });

  revalidatePath('/pengguna');
  revalidatePath('/kelas');
  revalidatePath('/jadwal');
  revalidatePath('/monitoring-guru');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: `Data pengguna "${fullName}" berhasil diperbarui.`,
  };
}

export async function toggleUserActiveAction(
  targetUserId: string,
  isActive: boolean
): Promise<UserActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(targetUserId)) {
    return { ok: false, message: 'ID pengguna tidak valid.' };
  }

  if (targetUserId === auth.user.id && !isActive) {
    return {
      ok: false,
      message: 'Anda tidak dapat menonaktifkan akun Anda sendiri.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({ is_active: isActive })
    .eq('id', targetUserId);

  if (error) {
    return {
      ok: false,
      message: `Gagal mengubah status pengguna: ${error.message}`,
    };
  }

  revalidatePath('/pengguna');

  return {
    ok: true,
    message: isActive
      ? 'Akun pengguna berhasil diaktifkan.'
      : 'Akun pengguna berhasil dinonaktifkan.',
  };
}

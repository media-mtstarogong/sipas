import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import {
  validateStudentAccountImportRows,
  type AccountColumnMapping,
  type ExistingAuthEmailLookup,
  type StudentAccountTargetLookup,
} from '@/lib/validations/student-account-import';
import {
  MAX_IMPORT_FILE_BYTES,
  parseExcelBuffer,
  type ImportDuplicateMode,
} from '@/lib/validations/student-import';
import type { UserRole } from '@/types/database';

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls'];

async function listAllUsersMap(
  adminSdk: ReturnType<typeof createAdminClient>,
  roleMap: Map<string, UserRole>
): Promise<Map<string, ExistingAuthEmailLookup>> {
  const byEmail = new Map<string, ExistingAuthEmailLookup>();
  let page = 1;
  const perPage = 1000;

  while (true) {
    const { data, error } = await adminSdk.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error || !data?.users || data.users.length === 0) break;

    for (const u of data.users) {
      if (!u.email) continue;
      const lower = u.email.toLowerCase();
      byEmail.set(lower, {
        userId: u.id,
        email: lower,
        role: roleMap.get(u.id) ?? null,
      });
    }

    if (data.users.length < perPage) break;
    page += 1;
  }

  return byEmail;
}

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
  const duplicateModeRaw = String(formData.get('duplicateMode') ?? 'skip');
  const duplicateMode: ImportDuplicateMode =
    duplicateModeRaw === 'update' ? 'update' : 'skip';

  let mapping: AccountColumnMapping;
  try {
    const rawMapping = String(formData.get('mapping') ?? '{}');
    const parsed = JSON.parse(rawMapping) as Partial<AccountColumnMapping>;
    mapping = {
      nis: String(parsed.nis ?? ''),
      full_name: String(parsed.full_name ?? ''),
      email: String(parsed.email ?? ''),
      password: String(parsed.password ?? ''),
    };
  } catch {
    return NextResponse.json(
      { error: 'Pemetaan kolom tidak valid.' },
      { status: 400 }
    );
  }

  if (!mapping.nis || !mapping.password) {
    return NextResponse.json(
      { error: 'Pemetaan kolom NIS dan Password Awal wajib dipilih.' },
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

  const supabase = await createClient();
  const adminSdk = createAdminClient();

  const [{ data: studentRows }, { data: profileRows }] = await Promise.all([
    supabase
      .from('students')
      .select('id, nis, full_name, is_active, account_user_id, classes(class_name)'),
    supabase.from('profiles').select('id, role'),
  ]);

  const roleMap = new Map<string, UserRole>(
    (profileRows ?? []).map((p) => [p.id, p.role as UserRole])
  );
  const existingUsersByEmail = await listAllUsersMap(adminSdk, roleMap);

  const students: StudentAccountTargetLookup[] = (studentRows ?? []).map((s) => {
    const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    return {
      id: s.id,
      nis: s.nis,
      full_name: s.full_name,
      class_name: cls?.class_name ?? '—',
      is_active: s.is_active,
      account_user_id: s.account_user_id ?? null,
    };
  });

  const validation = validateStudentAccountImportRows({
    rawRows: parsedSheet.rows,
    mapping,
    students,
    existingUsersByEmail,
    duplicateMode,
  });

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const rowErrors: Array<{ rowNumber: number; nis: string; reason: string }> = [];
  const summaryRows: Array<{
    nis: string;
    studentName: string;
    className: string;
    loginIdentifier: string;
    statusLabel: string;
    note: string;
  }> = [];

  for (const row of validation.rows) {
    if (row.status === 'error' || !row.studentId) {
      rowErrors.push({
        rowNumber: row.rowNumber,
        nis: row.nis,
        reason: row.errors.join(' '),
      });
      summaryRows.push({
        nis: row.nis,
        studentName: row.studentName,
        className: row.className,
        loginIdentifier: row.loginLabel,
        statusLabel: 'Gagal',
        note: row.errors.join(' '),
      });
      continue;
    }

    if (row.status === 'skip') {
      skippedCount += 1;
      summaryRows.push({
        nis: row.nis,
        studentName: row.studentName,
        className: row.className,
        loginIdentifier: row.loginLabel,
        statusLabel: 'Dilewati',
        note: 'Siswa sudah memiliki akun login.',
      });
      continue;
    }

    if (row.status === 'create') {
      const existingOwner = existingUsersByEmail.get(row.authEmail);
      let targetUserId = existingOwner?.userId ?? null;

      if (!targetUserId) {
        const { data: createdAuth, error: createErr } =
          await adminSdk.auth.admin.createUser({
            email: row.authEmail,
            password: row.password,
            email_confirm: true,
            user_metadata: { full_name: row.accountName },
          });

        if (createErr || !createdAuth.user) {
          const msg = createErr?.message ?? 'Gagal membuat akun Auth.';
          rowErrors.push({ rowNumber: row.rowNumber, nis: row.nis, reason: msg });
          summaryRows.push({
            nis: row.nis,
            studentName: row.studentName,
            className: row.className,
            loginIdentifier: row.loginLabel,
            statusLabel: 'Gagal',
            note: msg,
          });
          continue;
        }

        targetUserId = createdAuth.user.id;
        existingUsersByEmail.set(row.authEmail, {
          userId: targetUserId,
          email: row.authEmail,
          role: 'siswa',
        });
      }

      const { error: profErr } = await adminSdk.from('profiles').upsert({
        id: targetUserId,
        full_name: row.accountName,
        role: 'siswa',
        is_active: true,
      });

      if (profErr) {
        rowErrors.push({
          rowNumber: row.rowNumber,
          nis: row.nis,
          reason: `Gagal menyimpan profil: ${profErr.message}`,
        });
        continue;
      }

      const { error: linkErr } = await adminSdk
        .from('students')
        .update({ account_user_id: targetUserId })
        .eq('id', row.studentId);

      if (linkErr) {
        rowErrors.push({
          rowNumber: row.rowNumber,
          nis: row.nis,
          reason: `Gagal menautkan akun ke siswa: ${linkErr.message}`,
        });
        continue;
      }

      createdCount += 1;
      summaryRows.push({
        nis: row.nis,
        studentName: row.studentName,
        className: row.className,
        loginIdentifier: row.loginLabel,
        statusLabel: 'Akun Dibuat',
        note: 'Siap dipakai orang tua / siswa untuk login.',
      });
      continue;
    }

    if (row.status === 'update' && row.existingAccountUserId) {
      const updatePayload: {
        password?: string;
        email?: string;
        email_confirm?: boolean;
        user_metadata: { full_name: string };
      } = {
        user_metadata: { full_name: row.accountName },
      };

      if (row.password) {
        updatePayload.password = row.password;
      }
      if (row.rawEmailInput) {
        updatePayload.email = row.authEmail;
        updatePayload.email_confirm = true;
      }

      const { error: authUpdErr } = await adminSdk.auth.admin.updateUserById(
        row.existingAccountUserId,
        updatePayload
      );

      if (authUpdErr) {
        rowErrors.push({
          rowNumber: row.rowNumber,
          nis: row.nis,
          reason: `Gagal memperbarui akun: ${authUpdErr.message}`,
        });
        summaryRows.push({
          nis: row.nis,
          studentName: row.studentName,
          className: row.className,
          loginIdentifier: row.loginLabel,
          statusLabel: 'Gagal',
          note: authUpdErr.message,
        });
        continue;
      }

      await adminSdk
        .from('profiles')
        .update({ full_name: row.accountName, is_active: true })
        .eq('id', row.existingAccountUserId);

      updatedCount += 1;
      summaryRows.push({
        nis: row.nis,
        studentName: row.studentName,
        className: row.className,
        loginIdentifier: row.loginLabel,
        statusLabel: 'Diperbarui',
        note: row.password
          ? 'Nama/email & password baru diperbarui.'
          : 'Data profil akun diperbarui.',
      });
    }
  }

  revalidatePath('/pengguna');
  revalidatePath('/siswa');
  revalidatePath('/dashboard');

  return NextResponse.json({
    ok: true,
    summary: {
      total: validation.counts.total,
      created: createdCount,
      updated: updatedCount,
      skipped: skippedCount,
      failed: rowErrors.length,
    },
    rowErrors,
    summaryRows,
  });
}

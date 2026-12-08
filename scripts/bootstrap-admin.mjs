#!/usr/bin/env node
/**
 * Script Bootstrap Akun Administrator Awal SIPAS
 *
 * Penggunaan:
 *   node scripts/bootstrap-admin.mjs --email admin@mts.sch.id --name "Nama Admin"
 * atau menggunakan environment variables:
 *   SIPAS_ADMIN_EMAIL=... SIPAS_ADMIN_NAME=... SIPAS_ADMIN_PASSWORD=... npm run bootstrap:admin
 *
 * Tidak menyimpan atau mengarang kredensial secara hardcoded.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return '';
}

async function promptHidden(question) {
  const rl = readline.createInterface({ input, output });
  try {
    // Catatan: pada terminal non-TTY atau PowerShell standar, tampilkan peringatan singkat.
    const answer = await rl.question(question);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'ERROR: NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib tersedia di .env.local atau environment.'
    );
    process.exit(1);
  }

  let email = getArg('--email') || process.env.SIPAS_ADMIN_EMAIL?.trim() || '';
  let fullName = getArg('--name') || process.env.SIPAS_ADMIN_NAME?.trim() || '';
  let password = process.env.SIPAS_ADMIN_PASSWORD?.trim() || '';

  const rl = readline.createInterface({ input, output });
  try {
    if (!email) {
      email = (await rl.question('Email Administrator awal: ')).trim();
    }
    if (!fullName) {
      fullName = (await rl.question('Nama lengkap Administrator: ')).trim();
    }
  } finally {
    rl.close();
  }

  if (!password) {
    password = await promptHidden(
      'Kata sandi Administrator (minimal 10 karakter): '
    );
  }

  if (!email || !email.includes('@')) {
    console.error('ERROR: Format email tidak valid.');
    process.exit(1);
  }
  if (!fullName) {
    console.error('ERROR: Nama lengkap wajib diisi.');
    process.exit(1);
  }
  if (password.length < 10) {
    console.error('ERROR: Kata sandi wajib minimal 10 karakter.');
    process.exit(1);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Cek apakah user auth dengan email ini sudah ada
  const { data: userList, error: listError } =
    await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) {
    console.error('ERROR saat memeriksa daftar user Auth:', listError.message);
    process.exit(1);
  }

  const existingUser = userList.users.find(
    (u) => u.email?.toLowerCase() === email.toLowerCase()
  );

  let userId;
  if (existingUser) {
    userId = existingUser.id;
    console.log(`User Auth sudah ada (${userId}), memperbarui profil admin...`);
  } else {
    const { data: created, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });

    if (createError || !created.user) {
      console.error(
        'ERROR gagal membuat user Auth:',
        createError?.message ?? 'Unknown error'
      );
      process.exit(1);
    }
    userId = created.user.id;
  }

  const { error: profileError } = await adminClient.from('profiles').upsert(
    {
      id: userId,
      full_name: fullName,
      role: 'admin',
      is_active: true,
    },
    { onConflict: 'id' }
  );

  if (profileError) {
    console.error('ERROR gagal menyimpan profil admin:', profileError.message);
    process.exit(1);
  }

  console.log('BERHASIL: Akun Administrator awal siap digunakan.');
  console.log(`- User ID : ${userId}`);
  console.log(`- Email   : ${email}`);
  console.log(`- Nama    : ${fullName}`);
  console.log('- Role    : admin (aktif)');
}

main().catch((err) => {
  console.error('ERROR tidak terduga:', err);
  process.exit(1);
});

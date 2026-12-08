import crypto from 'node:crypto';

const QR_TOKEN_PREFIX = 'sipasqr_';

function assertServerOnly() {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Pelanggaran keamanan: qr-crypto hanya boleh dijalankan di sisi server.'
    );
  }
}

function getEncryptionKey(): Buffer {
  assertServerOnly();
  const baseSecret =
    process.env.SIPAS_QR_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!baseSecret) {
    throw new Error(
      'Secret server (SIPAS_QR_SECRET atau SUPABASE_SERVICE_ROLE_KEY) belum dikonfigurasi.'
    );
  }

  return crypto
    .createHash('sha256')
    .update(`sipas-qr-v1:${baseSecret}`, 'utf8')
    .digest();
}

export function hashQrToken(rawToken: string): string {
  assertServerOnly();
  return crypto
    .createHash('sha256')
    .update(rawToken.trim(), 'utf8')
    .digest('hex');
}

export function generateQrTokenMaterial(): {
  rawToken: string;
  tokenHash: string;
  tokenEncrypted: string;
} {
  assertServerOnly();
  const rawToken = `${QR_TOKEN_PREFIX}${crypto.randomBytes(16).toString('hex')}`;
  const tokenHash = hashQrToken(rawToken);

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(rawToken, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const tokenEncrypted = [
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');

  return { rawToken, tokenHash, tokenEncrypted };
}

export function decryptQrToken(tokenEncrypted: string): string {
  assertServerOnly();
  const parts = tokenEncrypted.split('.');
  if (parts.length !== 3) {
    throw new Error('Format token QR terenkripsi tidak valid.');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(dataB64, 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

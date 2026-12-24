import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PBKDF2_ITERATIONS = 200000;
export const KEY_LENGTH_BYTES = 32;
export const SALT_LENGTH_BYTES = 16;
export const IV_LENGTH_BYTES = 12;

export function loadPasscode(rootDir) {
  if (process.env.ARCHIVE_PASSCODE && process.env.ARCHIVE_PASSCODE.trim()) {
    return process.env.ARCHIVE_PASSCODE.trim();
  }

  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error(
      `Missing passcode: set ARCHIVE_PASSCODE env var or create ${envPath} with ARCHIVE_PASSCODE=<passcode>.`
    );
  }

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (key !== 'ARCHIVE_PASSCODE') continue;
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (val) return val;
  }

  throw new Error(`ARCHIVE_PASSCODE is missing or empty in ${envPath}.`);
}

export function encryptJson(obj, passcode, iterations = PBKDF2_ITERATIONS) {
  const salt = crypto.randomBytes(SALT_LENGTH_BYTES);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const key = crypto.pbkdf2Sync(passcode, salt, iterations, KEY_LENGTH_BYTES, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([ciphertext, authTag]);

  return {
    v: 1,
    iter: iterations,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ct: combined.toString('base64'),
  };
}

function base64ToBytes(b64) {
  const buf = Buffer.from(b64, 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

export async function decryptJsonWebCrypto(envelope, passcode) {
  if (!envelope || envelope.v !== 1 || !envelope.salt || !envelope.iv || !envelope.ct) {
    throw new Error('Invalid encrypted envelope format.');
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.');
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: base64ToBytes(envelope.salt),
      iterations: envelope.iter || PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const plaintextBuf = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(envelope.iv),
    },
    key,
    base64ToBytes(envelope.ct)
  );

  return JSON.parse(dec.decode(plaintextBuf));
}

import { decryptSecret, encryptSecret, sha256Hex, timingSafeEqual } from './crypto';
import type { Env } from '../types';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Uint8Array {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Generate a 160-bit (20-byte) random Base32 TOTP secret (32 Base32 chars) */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}

/** Generate RFC 6238 / RFC 4226 TOTP code for a given Base32 secret and time step */
export async function generateTotpAtStep(secretBase32: string, step: number): Promise<string> {
  const keyBytes = base32Decode(secretBase32);
  const counterBytes = new Uint8Array(8);
  let counter = BigInt(step);
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = Number(counter & 0xffn);
    counter >>= 8n;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBytes));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

/**
 * Verify a 6-digit TOTP code with ±1 time-step (30s) clock-skew tolerance,
 * rejecting any step <= lastUsedStep to prevent replay attacks.
 */
export async function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  lastUsedStep = 0,
  nowMs = Date.now()
): Promise<{ valid: boolean; matchedStep: number }> {
  if (!secretBase32 || base32Decode(secretBase32).length === 0) {
    return { valid: false, matchedStep: 0 };
  }
  const cleaned = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return { valid: false, matchedStep: 0 };
  }

  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  for (const offset of [-1, 0, 1]) {
    const step = currentStep + offset;
    if (step <= lastUsedStep) continue;
    const expected = await generateTotpAtStep(secretBase32, step);
    if (timingSafeEqual(cleaned, expected)) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false, matchedStep: 0 };
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountId: string;
  secretBase32: string;
}): string {
  const issuer = params.issuer.trim() || 'NoteSaw';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountId)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;
}

export function formatSecretForDisplay(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, '$1 ').trim();
}

function getMfaEncryptionKey(env: Env): string {
  return env.SESSION_SECRET || env.ADMIN_INIT_PASSWORD || 'notesaw-local-encryption-key';
}

export async function encryptTotpSecret(env: Env, secretBase32: string): Promise<string> {
  return encryptSecret(secretBase32, getMfaEncryptionKey(env));
}

export async function decryptTotpSecret(env: Env, encrypted: string): Promise<string> {
  return decryptSecret(encrypted, getMfaEncryptionKey(env));
}

/** Generate 8 single-use backup recovery codes like "A7K9-M2P4" (avoids ambiguous chars 0/O/1/I) */
const RECOVERY_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateBackupCodes(
  count = 8
): Promise<{ plainCodes: string[]; hashedCodes: string[] }> {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];

  for (let i = 0; i < count; i++) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_CHARS[bytes[j] % RECOVERY_CHARS.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plainCodes.push(formatted);
    hashedCodes.push(await sha256Hex(`backup:${raw}`));
  }

  return { plainCodes, hashedCodes };
}

export async function consumeBackupCode(
  storedJson: string,
  submittedCode: string
): Promise<{ valid: boolean; remainingJson: string; remainingCount: number }> {
  let hashes: string[] = [];
  try {
    const parsed = JSON.parse(storedJson || '[]');
    if (Array.isArray(parsed)) {
      hashes = parsed.filter((x): x is string => typeof x === 'string');
    }
  } catch {
    hashes = [];
  }

  const normalized = submittedCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== 8) {
    return { valid: false, remainingJson: JSON.stringify(hashes), remainingCount: hashes.length };
  }

  const targetHash = await sha256Hex(`backup:${normalized}`);
  let matchIdx = -1;
  for (let i = 0; i < hashes.length; i++) {
    if (timingSafeEqual(hashes[i], targetHash)) {
      matchIdx = i;
      break;
    }
  }

  if (matchIdx === -1) {
    return { valid: false, remainingJson: JSON.stringify(hashes), remainingCount: hashes.length };
  }

  const next = hashes.filter((_, idx) => idx !== matchIdx);
  return { valid: true, remainingJson: JSON.stringify(next), remainingCount: next.length };
}

export function countBackupCodes(storedJson: string): number {
  try {
    const parsed = JSON.parse(storedJson || '[]');
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

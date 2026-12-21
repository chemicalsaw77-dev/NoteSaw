import { decryptSecret, encryptSecret } from './crypto';
import { nowIso } from './dates';
import type { Env } from '../types';

export interface EffectiveEmailSettings {
  provider: 'gmail' | 'console' | 'resend' | 'brevo';
  displayName: string;
  gmailUser: string;
  gmailAppPassword: string;
  hasGmailAppPassword: boolean;
  emailApiKey: string;
  hasEmailApiKey: boolean;
  emailFrom: string;
  appUrl: string;
  usingDbSettings: boolean;
  isUsingWeakEncryptionKey: boolean;
}

export interface SaveEmailSettingsInput {
  provider: string;
  displayName: string;
  gmailUser: string;
  gmailAppPassword?: string;
  clearGmailAppPassword?: boolean;
  emailFrom: string;
  emailApiKey?: string;
  clearEmailApiKey?: boolean;
  appUrl: string;
}

const PLACEHOLDER_SECRETS = new Set([
  '',
  'change-this-to-a-long-random-secret-key-in-production',
  'notesaw-local-encryption-key',
]);

function getEncryptionSecret(env: Env): string {
  return env.SESSION_SECRET || env.ADMIN_INIT_PASSWORD || 'notesaw-local-encryption-key';
}

function isWeakEncryptionKey(env: Env): boolean {
  const s = (env.SESSION_SECRET || '').trim();
  return PLACEHOLDER_SECRETS.has(s) || s.length < 24;
}

function normalizeProvider(val: string | undefined): EffectiveEmailSettings['provider'] {
  const v = (val || '').trim().toLowerCase();
  if (v === 'gmail' || v === 'smtp') return 'gmail';
  if (v === 'resend') return 'resend';
  if (v === 'brevo') return 'brevo';
  return 'console';
}

export async function getEffectiveEmailSettings(env: Env): Promise<EffectiveEmailSettings> {
  const map: Record<string, string> = {};
  let hasDbRows = false;

  try {
    const rows = await env.DB.prepare('SELECT key, value FROM system_settings').all<{
      key: string;
      value: string;
    }>();
    for (const r of rows.results) {
      map[r.key] = r.value;
      hasDbRows = true;
    }
  } catch {
    // Table may not exist before migration 0003 runs; fall back to env cleanly
  }

  const secret = getEncryptionSecret(env);

  const dbGmailPwd = map['gmail_app_password_enc']
    ? await decryptSecret(map['gmail_app_password_enc'], secret)
    : '';
  const dbApiKey = map['email_api_key_enc']
    ? await decryptSecret(map['email_api_key_enc'], secret)
    : '';

  const provider = normalizeProvider(map['email_provider'] || env.EMAIL_PROVIDER);
  const displayName = (map['email_display_name'] || env.APP_NAME || 'NoteSaw').trim();
  const gmailUser = (map['gmail_user'] ?? env.GMAIL_USER ?? '').trim();
  const gmailAppPassword = (dbGmailPwd || env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const emailApiKey = (dbApiKey || env.EMAIL_API_KEY || '').trim();
  const emailFrom = (map['email_from'] || env.EMAIL_FROM || 'NoteSaw <noreply@yourdomain.com>').trim();
  const appUrl = (map['app_url'] || env.APP_URL || 'http://localhost:8787').trim();

  return {
    provider,
    displayName,
    gmailUser,
    gmailAppPassword,
    hasGmailAppPassword: gmailAppPassword.length > 0,
    emailApiKey,
    hasEmailApiKey: emailApiKey.length > 0,
    emailFrom,
    appUrl,
    usingDbSettings: hasDbRows,
    isUsingWeakEncryptionKey: isWeakEncryptionKey(env),
  };
}

async function upsertSetting(env: Env, key: string, value: string, now: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind(key, value, now)
    .run();
}

export async function saveEmailSettings(env: Env, input: SaveEmailSettingsInput): Promise<void> {
  const now = nowIso();
  const secret = getEncryptionSecret(env);
  const provider = normalizeProvider(input.provider);

  await upsertSetting(env, 'email_provider', provider, now);
  await upsertSetting(env, 'email_display_name', input.displayName.trim() || env.APP_NAME || 'NoteSaw', now);
  await upsertSetting(env, 'gmail_user', input.gmailUser.trim(), now);
  await upsertSetting(env, 'email_from', input.emailFrom.trim(), now);
  await upsertSetting(env, 'app_url', input.appUrl.trim() || env.APP_URL || 'http://localhost:8787', now);

  if (input.clearGmailAppPassword) {
    await upsertSetting(env, 'gmail_app_password_enc', '', now);
  } else if (input.gmailAppPassword && input.gmailAppPassword.replace(/\s+/g, '').length > 0) {
    const cleaned = input.gmailAppPassword.replace(/\s+/g, '');
    const encrypted = await encryptSecret(cleaned, secret);
    await upsertSetting(env, 'gmail_app_password_enc', encrypted, now);
  }

  if (input.clearEmailApiKey) {
    await upsertSetting(env, 'email_api_key_enc', '', now);
  } else if (input.emailApiKey && input.emailApiKey.trim().length > 0) {
    const encrypted = await encryptSecret(input.emailApiKey.trim(), secret);
    await upsertSetting(env, 'email_api_key_enc', encrypted, now);
  }
}

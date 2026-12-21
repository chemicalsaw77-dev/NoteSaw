import type { Context } from 'hono';
import { getClientIp } from './auth';
import { nowIso } from './dates';
import type { AppEnv, AuditCategory, AuditSeverity, Env } from '../types';

export interface AuditEventInput {
  category: AuditCategory;
  action: string;
  severity?: AuditSeverity;
  actorUserId?: string | null;
  actorAccountId?: string;
  targetAccountId?: string;
  detail?: string;
  ipAddress?: string;
  userAgent?: string;
}

export async function logAuditEvent(env: Env, input: AuditEventInput): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_events
        (id, category, action, severity, actor_user_id, actor_account_id, target_account_id, detail, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        input.category,
        input.action.slice(0, 80),
        input.severity || 'info',
        input.actorUserId ?? null,
        (input.actorAccountId || '').slice(0, 64),
        (input.targetAccountId || '').slice(0, 64),
        (input.detail || '').slice(0, 400),
        (input.ipAddress || '').slice(0, 64),
        (input.userAgent || '').slice(0, 220),
        nowIso()
      )
      .run();
  } catch (err) {
    // Never break user flow if audit_events table isn't migrated yet
    console.error('[AuditEvent] failed to write:', err);
  }
}

export async function logAuditFromContext(
  c: Context<AppEnv>,
  input: Omit<AuditEventInput, 'ipAddress' | 'userAgent'>
): Promise<void> {
  await logAuditEvent(c.env, {
    ...input,
    ipAddress: getClientIp(c),
    userAgent: c.req.header('User-Agent') || '',
  });
}

export function auditCategoryLabelThai(category: AuditCategory): string {
  switch (category) {
    case 'auth':
      return 'เข้าสู่ระบบ';
    case 'mfa':
      return 'MFA';
    case 'admin':
      return 'ผู้ดูแลระบบ';
    case 'storage':
      return 'พื้นที่/ไฟล์';
    case 'system':
      return 'ระบบ/Cron';
  }
}

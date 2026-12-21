export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_NAME: string;
  APP_TIMEZONE: string;
  APP_URL: string;
  EMAIL_PROVIDER: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM: string;
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SESSION_SECRET?: string;
  ADMIN_INIT_ACCOUNT_ID?: string;
  ADMIN_INIT_PASSWORD?: string;
  ADMIN_INIT_NAME?: string;
  ADMIN_INIT_EMAIL?: string;
}

export interface UserRow {
  id: string;
  account_id: string;
  account_id_lower: string;
  full_name: string;
  email: string;
  password_hash: string;
  is_admin: number;
  is_active: number;
  must_change_password: number;
  timezone: string;
  totp_enabled: number;
  totp_secret_enc: string;
  totp_backup_codes_json: string;
  totp_last_used_step: number;
  avatar_r2_key: string;
  avatar_content_type: string;
  avatar_size: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface MfaChallengeRow {
  id: string;
  user_id: string;
  scope: 'user' | 'admin';
  csrf_token: string;
  attempts: number;
  expires_at: string;
  created_at: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  csrf_token: string;
  scope: 'user' | 'admin';
  expires_at: string;
  created_at: string;
  user_agent: string;
  ip_address: string;
}

export interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  color: string;
  created_at: string;
  note_count?: number;
}

export type ReminderRepeat = 'none' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface NoteRow {
  id: string;
  user_id: string;
  category_id: string | null;
  title: string;
  content: string;
  color_tag: string;
  is_pinned: number;
  is_archived: number;
  reminder_at: string | null;
  reminder_advance_hours: number;
  reminder_repeat: ReminderRepeat;
  reminder_enabled: number;
  reminder_completed: number;
  last_advance_notified_for: string | null;
  last_due_notified_for: string | null;
  created_at: string;
  updated_at: string;
}

export interface NoteWithDetails extends NoteRow {
  category_name: string | null;
  category_color: string | null;
  attachment_count: number;
}

export interface AttachmentRow {
  id: string;
  note_id: string;
  user_id: string;
  file_name: string;
  content_type: string;
  file_size: number;
  r2_key: string;
  created_at: string;
}

export interface NotificationLogRow {
  id: string;
  note_id: string | null;
  user_id: string;
  account_id?: string;
  full_name?: string;
  note_title?: string | null;
  recipient_email: string;
  reminder_type: 'advance' | 'due' | 'test';
  scheduled_for: string;
  subject: string;
  status: 'sent' | 'failed' | 'skipped';
  provider: string;
  error_message: string;
  sent_at: string;
}

export type AuditCategory = 'auth' | 'mfa' | 'admin' | 'storage' | 'system';
export type AuditSeverity = 'info' | 'warning' | 'danger';

export interface AuditEventRow {
  id: string;
  category: AuditCategory;
  action: string;
  severity: AuditSeverity;
  actor_user_id: string | null;
  actor_account_id: string;
  target_account_id: string;
  detail: string;
  ip_address: string;
  user_agent: string;
  created_at: string;
}

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  device_label: string;
  created_at: string;
  updated_at: string;
}

export interface FlashMessage {
  type: 'success' | 'danger' | 'warning' | 'info';
  message: string;
}

export interface AppEnv {
  Bindings: Env;
  Variables: {
    user: UserRow | null;
    session: SessionRow | null;
    adminUser: UserRow | null;
    adminSession: SessionRow | null;
    flash: FlashMessage | null;
  };
}

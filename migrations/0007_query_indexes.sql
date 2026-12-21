-- Covering & range indexes to minimize Cloudflare D1 Rows Read

CREATE INDEX IF NOT EXISTS idx_notes_user_cat ON notes(user_id, is_archived, category_id);
CREATE INDEX IF NOT EXISTS idx_login_attempts_updated ON login_attempts(updated_at);
CREATE INDEX IF NOT EXISTS idx_notification_logs_status ON notification_logs(status, sent_at DESC);

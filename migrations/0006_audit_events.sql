-- System Audit Logs & Security Events table

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('auth', 'mfa', 'admin', 'storage', 'system')),
  action TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'danger')),
  actor_user_id TEXT,
  actor_account_id TEXT DEFAULT '',
  target_account_id TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  ip_address TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_category ON audit_events(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_severity ON audit_events(severity, created_at DESC);

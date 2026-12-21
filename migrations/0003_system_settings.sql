-- System settings key-value table for Admin-configurable settings (e.g., Gmail SMTP & Display Name)

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Migrate reminder_advance_days -> reminder_advance_hours and allow 'hourly' repeat
-- SQLite table rebuild pattern (D1-compatible, no explicit BEGIN/COMMIT needed)

PRAGMA foreign_keys = OFF;

CREATE TABLE notes_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category_id TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  color_tag TEXT NOT NULL DEFAULT '',
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  reminder_at TEXT,
  reminder_advance_hours INTEGER NOT NULL DEFAULT 0,
  reminder_repeat TEXT NOT NULL DEFAULT 'none' CHECK (reminder_repeat IN ('none', 'hourly', 'daily', 'weekly', 'monthly', 'yearly')),
  reminder_enabled INTEGER NOT NULL DEFAULT 0 CHECK (reminder_enabled IN (0, 1)),
  reminder_completed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_completed IN (0, 1)),
  last_advance_notified_for TEXT,
  last_due_notified_for TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

INSERT INTO notes_new (
  id, user_id, category_id, title, content, color_tag, is_pinned, is_archived,
  reminder_at, reminder_advance_hours, reminder_repeat, reminder_enabled, reminder_completed,
  last_advance_notified_for, last_due_notified_for, created_at, updated_at
)
SELECT
  id, user_id, category_id, title, content, color_tag, is_pinned, is_archived,
  reminder_at, reminder_advance_days * 24, reminder_repeat, reminder_enabled, reminder_completed,
  last_advance_notified_for, last_due_notified_for, created_at, updated_at
FROM notes;

DROP TABLE notes;
ALTER TABLE notes_new RENAME TO notes;

CREATE INDEX IF NOT EXISTS idx_notes_user_main ON notes(user_id, is_archived, is_pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_reminder ON notes(reminder_enabled, reminder_completed, is_archived, reminder_at);

PRAGMA foreign_keys = ON;

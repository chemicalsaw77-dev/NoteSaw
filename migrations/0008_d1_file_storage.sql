-- Store compressed avatars and small note attachments directly in Cloudflare D1 (100% Free Tier, no R2 required)
-- Kept in a separate table so listing notes/users never reads binary BLOB data.

CREATE TABLE IF NOT EXISTS file_blobs (
  storage_key TEXT PRIMARY KEY,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);

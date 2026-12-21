-- Add user profile avatar metadata (stored compressed in Cloudflare R2)

ALTER TABLE users ADD COLUMN avatar_r2_key TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_content_type TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_size INTEGER NOT NULL DEFAULT 0;

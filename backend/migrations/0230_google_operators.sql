-- Operators sign in with their company Google account. The username of a Google operator is
-- their lowercase email address, so it is also the actor recorded on every revision.
ALTER TABLE admin_users DROP CONSTRAINT admin_users_username_check;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_username_check
  CHECK (username ~ '^[a-z0-9._-]{3,32}$' OR username ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$');
ALTER TABLE admin_users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE admin_users
  ADD COLUMN email           text UNIQUE,
  ADD COLUMN google_sub      text UNIQUE,
  ADD COLUMN display_name    text NOT NULL DEFAULT '',
  ADD COLUMN picture_url     text NOT NULL DEFAULT '',
  ADD COLUMN sign_ins        integer NOT NULL DEFAULT 0,
  ADD COLUMN last_sign_in_at timestamptz,
  ADD COLUMN last_seen_at    timestamptz,
  ADD COLUMN disabled_by     text,
  ADD COLUMN disabled_at     timestamptz;

-- Password sign-in is retired. Password operators keep their revision history and leave the dashboard.
DELETE FROM admin_sessions s USING admin_users u WHERE s.username = u.username AND u.email IS NULL;
UPDATE admin_users SET disabled = true, disabled_at = now(), disabled_by = 'Google sign-in migration'
  WHERE email IS NULL AND NOT disabled;

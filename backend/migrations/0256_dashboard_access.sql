CREATE TYPE admin_role AS ENUM ('viewer', 'editor', 'admin');

-- Existing operators and new company sign-ins start as Editors. Leave disabled
-- accounts, retired password users, Google identities and sessions untouched.
ALTER TABLE admin_users ADD COLUMN role admin_role NOT NULL DEFAULT 'editor';

-- A pending invitation is not a dashboard account. Keep its original grant
-- after acceptance for attribution. Only admin_users.role governs active users.
CREATE TABLE admin_invitations (
  email text PRIMARY KEY CHECK (email = lower(email) AND email ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+$'),
  role admin_role NOT NULL DEFAULT 'viewer',
  invited_by text NOT NULL REFERENCES admin_users(username),
  invited_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  CHECK (accepted_at IS NULL OR revoked_at IS NULL),

  -- Retries replace the attempt ID so a late response cannot overwrite a newer send.
  send_attempt_id uuid,
  send_status text NOT NULL DEFAULT 'pending'
    CHECK (send_status IN ('pending', 'sending', 'accepted', 'delivered', 'failed')),
  provider_message_id text UNIQUE,
  send_error_code text,
  CHECK (send_status NOT IN ('accepted', 'delivered') OR provider_message_id IS NOT NULL)
);

-- Targets can be pending addresses with no operator record. Keep history
-- independent of subsequent changes to the account or invitation.
CREATE TABLE admin_access_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  target text NOT NULL,
  action text NOT NULL CHECK (action IN (
    'bootstrap', 'invite', 'resend', 'revoke', 'accept', 'change_role', 'remove', 'restore', 'signout'
  )),
  previous_role admin_role,
  new_role admin_role
);

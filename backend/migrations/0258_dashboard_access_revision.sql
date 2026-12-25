-- Sign-ins and last-seen updates do not invalidate access management forms.
ALTER TABLE admin_users ADD COLUMN access_revision integer NOT NULL DEFAULT 1;

-- A retry may be delivered before Resend replies. Keep its proof separate
-- from the last accepted send until the outcome is known.
ALTER TABLE admin_invitations ADD COLUMN sending_proof_hash bytea
  CHECK (sending_proof_hash IS NULL OR
    (octet_length(sending_proof_hash) = 32 AND accepted_at IS NULL AND revoked_at IS NULL));

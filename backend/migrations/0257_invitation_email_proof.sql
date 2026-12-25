-- First sign-in for a Google account whose mailbox Google does not host.
-- Only the hash is stored. Acceptance clears it in the same transaction.
ALTER TABLE admin_invitations ADD COLUMN email_proof_hash bytea
  CHECK (email_proof_hash IS NULL OR (octet_length(email_proof_hash) = 32 AND accepted_at IS NULL));

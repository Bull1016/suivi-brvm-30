-- Keeps a banned member out after the deletion of the account.
BEGIN;

-- Keyed hash (HMAC) of the e-mail of a banned member, written only when that member deletes the account.
-- Cleared when an operator lifts the ban.
ALTER TABLE profiles ADD COLUMN banned_email_hash text;
ALTER TABLE profiles ADD CONSTRAINT profiles_banned_email_hash_check CHECK (banned_email_hash IS NULL OR banned_at IS NOT NULL);
CREATE INDEX profiles_banned_email_hash_idx ON profiles (banned_email_hash) WHERE banned_email_hash IS NOT NULL;

COMMIT;

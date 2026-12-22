SET search_path = pendar, public;
ALTER TABLE users ADD COLUMN credential_version uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE otp_challenges DROP COLUMN credential;
ALTER TABLE otp_challenges ADD COLUMN credential_version uuid;

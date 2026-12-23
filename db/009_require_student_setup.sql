-- Restore password setup for accounts created or reset while it was optional.
WITH last_credential_change AS (
  SELECT subject_id, operation,
    row_number() OVER (PARTITION BY subject_id ORDER BY id DESC) AS position
  FROM pendar.audit_logs
  WHERE operation IN ('account_created', 'account-reset', 'password_changed')
)
UPDATE pendar.users AS u
SET force_password = true
WHERE u.role = 'student' AND NOT EXISTS (
  SELECT 1 FROM last_credential_change AS a
  WHERE a.subject_id = u.id AND a.position = 1 AND a.operation = 'password_changed'
);

-- Require existing students to sign in again under the new verification policy.
DELETE FROM pendar.sessions AS s
USING pendar.users AS u
WHERE s.user_id = u.id AND u.role = 'student';

DELETE FROM pendar.otp_challenges AS c
USING pendar.users AS u
WHERE c.user_id = u.id AND u.role = 'student';

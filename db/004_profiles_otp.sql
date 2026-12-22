SET search_path = pendar, public;
ALTER TABLE otp_challenges ADD COLUMN credential text;
CREATE OR REPLACE FUNCTION file_visible(s uuid, owner uuid, k text, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN k='message' THEN EXISTS (SELECT 1 FROM pendar.messages m WHERE m.id=target AND m.sender_id=owner)
    WHEN k='report' THEN EXISTS (SELECT 1 FROM pendar.daily_reports r WHERE r.id=target AND r.student_id=s)
    WHEN k IN ('exam','answer') THEN EXISTS (SELECT 1 FROM pendar.exams e WHERE e.id=target AND e.student_id=s)
    ELSE pendar.has_student(s) END
$$;

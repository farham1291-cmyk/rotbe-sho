SET search_path = pendar, public;
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CHECK (kind IN ('resource','exam','answer','message','report','avatar','consultant-avatar'));
ALTER TABLE files ALTER COLUMN student_id DROP NOT NULL;
ALTER TABLE files ADD CHECK (
  (kind='consultant-avatar' AND student_id IS NULL AND target_id=owner_id AND target_id IS NOT NULL)
  OR (kind<>'consultant-avatar' AND student_id IS NOT NULL)
);
CREATE OR REPLACE FUNCTION file_visible(s uuid, owner uuid, k text, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN k='consultant-avatar' THEN pendar.actor()=owner OR (
      pendar.is_role('student') AND EXISTS (
        SELECT 1 FROM pendar.consultant_students c WHERE c.student_id=pendar.actor() AND c.consultant_id=owner AND c.ended_at IS NULL
      )
    )
    WHEN k='message' THEN EXISTS (SELECT 1 FROM pendar.messages m WHERE m.id=target AND m.sender_id=owner)
    WHEN k='report' THEN EXISTS (SELECT 1 FROM pendar.daily_reports r WHERE r.id=target AND r.student_id=s)
    WHEN k IN ('exam','answer') THEN EXISTS (SELECT 1 FROM pendar.exams e WHERE e.id=target AND e.student_id=s)
    ELSE pendar.has_student(s) END
$$;
ALTER POLICY file_add ON files WITH CHECK (
  actor()=owner_id AND (
    (kind='consultant-avatar' AND is_role('consultant') AND target_id=actor()) OR has_student(student_id)
  )
);

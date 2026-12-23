SET search_path = pendar, public;

ALTER TABLE access_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_grants ON access_grants FOR SELECT USING (is_role('admin') AND admin_id=actor());
CREATE POLICY add_grant ON access_grants FOR INSERT WITH CHECK (is_role('admin') AND admin_id=actor());
CREATE POLICY revoke_grant ON access_grants FOR UPDATE
  USING (is_role('admin') AND admin_id=actor())
  WITH CHECK (is_role('admin') AND admin_id=actor());

ALTER POLICY grant_read ON files USING (
  student_id IS NOT NULL AND kind<>'avatar'
  AND granted(student_id,CASE WHEN kind='message' THEN 'messages' ELSE 'record' END)
  AND (kind<>'report' OR EXISTS (
    SELECT 1 FROM daily_reports r WHERE r.id=target_id AND r.student_id=files.student_id AND r.status<>'draft'
  ))
);
ALTER POLICY grant_read ON report_versions USING (
  granted(student_id) AND EXISTS (
    SELECT 1 FROM daily_reports r WHERE r.id=report_id AND r.student_id=report_versions.student_id AND r.status<>'draft'
  )
);

ALTER TABLE sms_outbox DROP CONSTRAINT sms_outbox_status_check;
ALTER TABLE sms_outbox ADD CONSTRAINT sms_outbox_status_check
  CHECK (status IN ('pending','sending','sent','failed','skipped'));
ALTER TABLE sms_outbox ADD COLUMN claimed_at timestamptz;

CREATE POLICY session_note_delete ON private_notes FOR DELETE USING (
  appointment_id IS NOT NULL AND author_id=actor() AND coaches(student_id)
);

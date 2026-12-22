SET search_path = pendar, public;
CREATE POLICY sent_reminder_read ON notifications FOR SELECT USING (sender_id=actor() AND visible_at>now() AND dedupe IS NOT NULL);
CREATE POLICY sent_reminder_delete ON notifications FOR DELETE USING (sender_id=actor() AND visible_at>now() AND dedupe IS NOT NULL);

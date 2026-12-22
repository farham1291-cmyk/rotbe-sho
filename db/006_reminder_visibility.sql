SET search_path = pendar, public;
ALTER POLICY sent_reminder_read ON notifications USING (sender_id=actor() AND dedupe IS NOT NULL);

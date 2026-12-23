SET search_path = pendar, public;

-- Password recovery uses the same expiring, hashed SMS challenge as login.
ALTER TABLE otp_challenges DROP CONSTRAINT otp_challenges_purpose_check;
ALTER TABLE otp_challenges ADD CONSTRAINT otp_challenges_purpose_check CHECK (purpose IN ('login','change','reset'));

-- Session management: list devices and revoke one session at a time.
ALTER TABLE sessions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE sessions ADD CONSTRAINT sessions_id_key UNIQUE (id);
ALTER TABLE sessions ADD COLUMN user_agent text NOT NULL DEFAULT '' CHECK (length(user_agent) <= 300);
ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();

-- Error reports keep only technical labels, never request bodies or personal data.
CREATE TABLE error_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('server','browser')),
  route text NOT NULL DEFAULT '' CHECK (length(route) <= 200),
  code text NOT NULL DEFAULT '' CHECK (length(code) <= 100),
  kind text NOT NULL DEFAULT '' CHECK (length(kind) <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX error_logs_recent ON error_logs(created_at DESC);

-- Student grouping and guardian consent for minors.
ALTER TABLE students ADD COLUMN category text NOT NULL DEFAULT '' CHECK (length(category) <= 100);
ALTER TABLE students ADD COLUMN minor boolean NOT NULL DEFAULT true;
ALTER TABLE students ADD COLUMN guardian_name text NOT NULL DEFAULT '' CHECK (length(guardian_name) <= 150);
ALTER TABLE students ADD COLUMN guardian_phone text NOT NULL DEFAULT '' CHECK (length(guardian_phone) <= 20);
ALTER TABLE students ADD COLUMN guardian_consent_at timestamptz;

-- Public consultant details, notification preferences and Pomodoro cycle.
ALTER TABLE profiles ADD COLUMN session_hours text NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN availability text NOT NULL DEFAULT 'available' CHECK (availability IN ('available','busy','away'));
ALTER TABLE profiles ADD COLUMN notify_sms boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN pomodoro_study smallint NOT NULL DEFAULT 25 CHECK (pomodoro_study BETWEEN 5 AND 180);
ALTER TABLE profiles ADD COLUMN pomodoro_short smallint NOT NULL DEFAULT 5 CHECK (pomodoro_short BETWEEN 1 AND 60);
ALTER TABLE profiles ADD COLUMN pomodoro_long smallint NOT NULL DEFAULT 15 CHECK (pomodoro_long BETWEEN 1 AND 90);
ALTER TABLE profiles ADD COLUMN pomodoro_cycles smallint NOT NULL DEFAULT 4 CHECK (pomodoro_cycles BETWEEN 1 AND 12);

-- System settings managed by the administrator. API keys stay in server environment variables.
ALTER TABLE settings ADD COLUMN support_phone text NOT NULL DEFAULT '' CHECK (length(support_phone) <= 30);
ALTER TABLE settings ADD COLUMN storage_quota_mb integer CHECK (storage_quota_mb > 0);
ALTER TABLE settings ADD COLUMN user_quota_mb integer CHECK (user_quota_mb > 0);
ALTER TABLE settings ADD COLUMN sms_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN sms_kinds text[] NOT NULL DEFAULT ARRAY['plan','appointments','exams']::text[];
ALTER TABLE settings ADD COLUMN require_guardian_consent boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN retention_run_at timestamptz;

-- Library metadata and scheduled publishing for resources.
ALTER TABLE files ADD COLUMN subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 150);
ALTER TABLE files ADD COLUMN topic text NOT NULL DEFAULT '' CHECK (length(topic) <= 150);
ALTER TABLE files ADD COLUMN description text NOT NULL DEFAULT '' CHECK (length(description) <= 2500);
ALTER TABLE files ADD COLUMN published_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE files ADD COLUMN due_at timestamptz;
UPDATE files SET published_at = created_at;
ALTER TABLE files ADD CHECK (due_at IS NULL OR due_at >= published_at);
ALTER POLICY file_read ON files USING (
  file_visible(student_id,owner_id,kind,target_id) AND (kind<>'resource' OR published_at<=now() OR NOT is_role('student'))
);
CREATE POLICY file_delete ON files FOR DELETE USING (
  actor()=owner_id AND (
    (kind='consultant-avatar' AND target_id=actor()) OR
    (kind IN ('resource','exam') AND coaches(student_id)) OR
    (kind='avatar' AND has_student(student_id)) OR
    (kind='report' AND EXISTS (
      SELECT 1 FROM daily_reports r WHERE r.id=target_id AND r.student_id=actor() AND r.status IN ('draft','returned')
    ))
  )
);

-- Private consultant notes can be attached to a counselling session.
ALTER TABLE appointments ADD CONSTRAINT appointments_id_student_key UNIQUE (id,student_id);
ALTER TABLE private_notes ADD COLUMN appointment_id uuid;
ALTER TABLE private_notes ADD FOREIGN KEY (appointment_id,student_id) REFERENCES appointments(id,student_id) ON DELETE CASCADE;

-- Temporary, logged administrator access to one student's private records.
CREATE TABLE access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('record','messages')),
  reason text NOT NULL CHECK (length(reason) BETWEEN 5 AND 500),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days')
);
CREATE INDEX active_grants ON access_grants(admin_id,student_id,scope) WHERE revoked_at IS NULL;
CREATE FUNCTION granted(s uuid, area text DEFAULT 'record') RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT pendar.is_role('admin') AND EXISTS (
    SELECT 1 FROM pendar.access_grants g
    WHERE g.student_id=s AND g.admin_id=pendar.actor() AND g.scope=area AND g.revoked_at IS NULL AND g.expires_at>now()
  )
$$;
CREATE POLICY grant_read ON study_plans FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON plan_versions FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON daily_reports FOR SELECT USING (granted(student_id) AND status<>'draft');
CREATE POLICY grant_read ON report_versions FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON pomodoro_sessions FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON calendar_events FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON appointments FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON exams FOR SELECT USING (granted(student_id));
CREATE POLICY grant_read ON conversations FOR SELECT USING (granted(student_id,'messages'));
CREATE POLICY grant_read ON files FOR SELECT USING (
  student_id IS NOT NULL AND kind<>'avatar' AND granted(student_id,CASE WHEN kind='message' THEN 'messages' ELSE 'record' END)
);
-- Only the two participants may mark messages as read; a granted administrator stays read-only.
ALTER POLICY message_edit ON messages
  USING (sender_id<>actor() AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id AND actor() IN (c.student_id,c.consultant_id)))
  WITH CHECK (sender_id<>actor() AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id AND actor() IN (c.student_id,c.consultant_id)));
CREATE POLICY admin_notify ON notifications FOR INSERT WITH CHECK (is_role('admin') AND actor()=sender_id);

-- Storage capacity: totals are readable only through narrow functions.
CREATE FUNCTION storage_room(extra bigint) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pendar,pg_temp AS $$
  SELECT (s.storage_quota_mb IS NULL OR (SELECT coalesce(sum(f.bytes),0) FROM files f)+extra <= s.storage_quota_mb::bigint*1048576)
     AND (s.user_quota_mb IS NULL OR (SELECT coalesce(sum(f.bytes),0) FROM files f WHERE f.owner_id=actor())+extra <= s.user_quota_mb::bigint*1048576)
  FROM settings s WHERE s.id AND actor() IS NOT NULL
$$;
CREATE FUNCTION storage_owners() RETURNS TABLE(owner_id uuid,name text,role text,count bigint,bytes bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pendar,pg_temp AS $$
  SELECT f.owner_id,p.name,u.role,count(*),sum(f.bytes)::bigint FROM files f
  JOIN profiles p ON p.id=f.owner_id JOIN users u ON u.id=f.owner_id
  WHERE is_role('admin') GROUP BY f.owner_id,p.name,u.role ORDER BY sum(f.bytes) DESC LIMIT 50
$$;
CREATE FUNCTION storage_kinds() RETURNS TABLE(kind text,count bigint,bytes bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pendar,pg_temp AS $$
  SELECT f.kind,count(*),sum(f.bytes)::bigint FROM files f WHERE is_role('admin') GROUP BY f.kind ORDER BY 3 DESC
$$;
REVOKE ALL ON FUNCTION storage_room(bigint), storage_owners(), storage_kinds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION storage_room(bigint), storage_owners(), storage_kinds() TO pendar_app;

-- SMS notifications are queued in the database and sent by the scheduled dispatcher.
CREATE TABLE sms_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid UNIQUE REFERENCES notifications ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL,
  send_after timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  attempts smallint NOT NULL DEFAULT 0,
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX sms_due ON sms_outbox(send_after) WHERE status='pending';
CREATE FUNCTION queue_sms() RETURNS trigger LANGUAGE plpgsql SET search_path=pendar,pg_temp AS $$
BEGIN
  INSERT INTO sms_outbox(notification_id,user_id,kind,send_after)
  SELECT NEW.id,u.id,NEW.kind,NEW.visible_at
  FROM users u JOIN profiles p ON p.id=u.id CROSS JOIN settings s
  WHERE u.id=NEW.recipient_id AND u.role='student' AND u.active AND u.phone IS NOT NULL
    AND u.phone_verified_at IS NOT NULL AND p.notify_sms AND s.id AND s.sms_enabled AND NEW.kind=ANY(s.sms_kinds);
  RETURN NEW;
END
$$;
CREATE TRIGGER notification_sms AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION queue_sms();

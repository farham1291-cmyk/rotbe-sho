CREATE SCHEMA pendar;
SET search_path = pendar, public;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('admin','consultant','student')),
  login text NOT NULL UNIQUE,
  phone text UNIQUE,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  force_password boolean NOT NULL DEFAULT true,
  phone_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE TABLE profiles (
  id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  name text NOT NULL,
  title text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  experience text NOT NULL DEFAULT '',
  contact text NOT NULL DEFAULT '',
  hours text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'Asia/Tehran'
);
CREATE TABLE consultants (id uuid PRIMARY KEY REFERENCES profiles ON DELETE CASCADE);
CREATE TABLE students (
  id uuid PRIMARY KEY REFERENCES profiles ON DELETE CASCADE,
  grade text NOT NULL DEFAULT '',
  school text NOT NULL DEFAULT '',
  track text NOT NULL DEFAULT '',
  biography text NOT NULL DEFAULT '',
  goals text NOT NULL DEFAULT '',
  strengths text NOT NULL DEFAULT '',
  weaknesses text NOT NULL DEFAULT '',
  subjects text NOT NULL DEFAULT '',
  resources text NOT NULL DEFAULT '',
  follow_up boolean NOT NULL DEFAULT false
);
CREATE TABLE consultant_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  consultant_id uuid NOT NULL REFERENCES consultants,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX one_consultant ON consultant_students(student_id) WHERE ended_at IS NULL;
CREATE INDEX current_students ON consultant_students(consultant_id, student_id) WHERE ended_at IS NULL;

CREATE TABLE sessions (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_by_user ON sessions(user_id);
CREATE TABLE otp_challenges (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  phone text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('login','change')),
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0
);
CREATE TABLE rate_limits (
  key text PRIMARY KEY,
  valid_until timestamptz NOT NULL,
  attempts integer NOT NULL
);
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES users ON DELETE SET NULL,
  subject_id uuid REFERENCES users ON DELETE SET NULL,
  operation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE study_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users,
  title text NOT NULL,
  start_day date NOT NULL,
  end_day date NOT NULL CHECK (end_day >= start_day),
  published boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,student_id)
);
CREATE TABLE study_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  subject text NOT NULL,
  topic text NOT NULL DEFAULT '',
  mode text NOT NULL DEFAULT '',
  resource text NOT NULL DEFAULT '',
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  goal text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','progress','partial','done','missed')),
  reason text NOT NULL DEFAULT '',
  FOREIGN KEY(plan_id,student_id) REFERENCES study_plans(id,student_id) ON DELETE CASCADE
);
CREATE INDEX blocks_by_student ON study_blocks(student_id,starts_at);
CREATE TABLE plan_versions (
  plan_id uuid NOT NULL REFERENCES study_plans ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  revision integer NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(plan_id,revision)
);
CREATE TABLE daily_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  day date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','returned')),
  notes text NOT NULL DEFAULT '',
  feedback text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id,day),
  UNIQUE (id,student_id)
);
CREATE TABLE report_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  report_id uuid NOT NULL,
  subject text NOT NULL,
  topic text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  correct integer NOT NULL DEFAULT 0 CHECK (correct >= 0),
  incorrect integer NOT NULL DEFAULT 0 CHECK (incorrect >= 0),
  skipped integer NOT NULL DEFAULT 0 CHECK (skipped >= 0),
  pages integer NOT NULL DEFAULT 0 CHECK (pages >= 0),
  focus integer NOT NULL DEFAULT 3 CHECK (focus BETWEEN 1 AND 5),
  status text NOT NULL CHECK (status IN ('progress','partial','done','missed')),
  reason text NOT NULL DEFAULT '',
  FOREIGN KEY(report_id,student_id) REFERENCES daily_reports(id,student_id) ON DELETE CASCADE
);
CREATE INDEX report_items_by_student ON report_items(student_id,starts_at);
CREATE TABLE report_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES daily_reports ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pomodoro_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  subject text NOT NULL,
  topic text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('study','short','long')),
  duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 60 AND 10800),
  elapsed_seconds integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  running_since timestamptz DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX one_timer ON pomodoro_sessions(student_id) WHERE ended_at IS NULL;
CREATE INDEX timers_by_student ON pomodoro_sessions(student_id,started_at);

CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('class','deadline','reminder','personal')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at >= starts_at),
  description text NOT NULL DEFAULT '',
  repeats smallint NOT NULL DEFAULT 0 CHECK (repeats BETWEEN 0 AND 24),
  timezone text NOT NULL,
  created_by uuid NOT NULL REFERENCES users
);
CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at >= starts_at),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled'))
);
CREATE TABLE private_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  consultant_id uuid NOT NULL REFERENCES consultants,
  UNIQUE (student_id,consultant_id)
);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users,
  text text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversation_messages ON messages(conversation_id,created_at);

CREATE TABLE exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  title text NOT NULL,
  subject text NOT NULL,
  topic text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  published_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL CHECK (due_at >= published_at),
  accepts_answer boolean NOT NULL DEFAULT false,
  UNIQUE (id,student_id)
);
CREATE TABLE exam_results (
  exam_id uuid PRIMARY KEY,
  student_id uuid NOT NULL,
  score numeric(6,2) CHECK (score BETWEEN 0 AND 100),
  feedback text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  FOREIGN KEY(exam_id,student_id) REFERENCES exams(id,student_id) ON DELETE CASCADE
);
CREATE TABLE files (
  id uuid PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users,
  kind text NOT NULL CHECK (kind IN ('resource','exam','answer','message','report','avatar')),
  target_id uuid,
  name text NOT NULL,
  title text NOT NULL,
  mime text NOT NULL,
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 8388608),
  body bytea,
  object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((body IS NULL) <> (object_key IS NULL))
);
CREATE INDEX student_files ON files(student_id,kind,target_id);
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  sender_id uuid REFERENCES users ON DELETE SET NULL,
  kind text NOT NULL,
  title text NOT NULL,
  visible_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  dedupe text,
  UNIQUE(recipient_id,dedupe)
);
CREATE INDEX recipient_notifications ON notifications(recipient_id,visible_at DESC);
CREATE TABLE privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('export','correction','deletion')),
  detail text NOT NULL DEFAULT '',
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  support_email text NOT NULL DEFAULT '',
  retention_days integer CHECK (retention_days > 0),
  backup_at timestamptz,
  backup_status text
);
INSERT INTO settings DEFAULT VALUES;

CREATE FUNCTION actor() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('pendar.uid',true),'')::uuid
$$;
CREATE FUNCTION is_role(expected text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('pendar.role',true) = expected,false)
$$;
CREATE FUNCTION coaches(s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT pendar.is_role('consultant') AND EXISTS (
    SELECT 1 FROM pendar.consultant_students WHERE student_id=s AND consultant_id=pendar.actor() AND ended_at IS NULL
  )
$$;
CREATE FUNCTION has_student(s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (pendar.is_role('student') AND pendar.actor()=s) OR pendar.coaches(s)
$$;

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
CREATE POLICY students_read ON students FOR SELECT USING (has_student(id) OR is_role('admin'));
CREATE POLICY students_add ON students FOR INSERT WITH CHECK (is_role('admin') OR is_role('consultant'));
CREATE POLICY students_edit ON students FOR UPDATE USING (coaches(id) OR is_role('admin')) WITH CHECK (coaches(id) OR is_role('admin'));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['study_plans','study_blocks','plan_versions','daily_reports','report_items','report_versions','pomodoro_sessions','calendar_events','appointments','private_notes','conversations','messages','exams','exam_results','files','notifications','privacy_requests']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['study_plans','study_blocks','plan_versions','appointments','exams']
  LOOP
    EXECUTE format('CREATE POLICY coach_add ON %I FOR INSERT WITH CHECK (pendar.coaches(student_id))',t);
    IF t <> 'plan_versions' THEN
      EXECUTE format('CREATE POLICY coach_edit ON %I FOR UPDATE USING (pendar.coaches(student_id)) WITH CHECK (pendar.coaches(student_id))',t);
      EXECUTE format('CREATE POLICY coach_delete ON %I FOR DELETE USING (pendar.coaches(student_id))',t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['daily_reports','report_items','report_versions','pomodoro_sessions','calendar_events','exam_results']
  LOOP
    EXECUTE format('CREATE POLICY scoped_add ON %I FOR INSERT WITH CHECK (pendar.has_student(student_id))',t);
    IF t <> 'report_versions' THEN
      EXECUTE format('CREATE POLICY scoped_edit ON %I FOR UPDATE USING (pendar.has_student(student_id)) WITH CHECK (pendar.has_student(student_id))',t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['pomodoro_sessions','calendar_events','appointments','report_versions']
  LOOP
    EXECUTE format('CREATE POLICY scoped_read ON %I FOR SELECT USING (pendar.has_student(student_id))',t);
  END LOOP;
END $$;
CREATE POLICY plan_read ON study_plans FOR SELECT USING (coaches(student_id) OR (actor()=student_id AND published));
CREATE POLICY block_read ON study_blocks FOR SELECT USING (EXISTS (SELECT 1 FROM study_plans p WHERE p.id=plan_id));
CREATE POLICY block_student_edit ON study_blocks FOR UPDATE USING
 (actor()=student_id AND EXISTS (SELECT 1 FROM study_plans p WHERE p.id=plan_id AND p.published))
 WITH CHECK (actor()=student_id AND EXISTS (SELECT 1 FROM study_plans p WHERE p.id=plan_id AND p.published));
CREATE POLICY version_read ON plan_versions FOR SELECT USING (coaches(student_id));
CREATE POLICY report_read ON daily_reports FOR SELECT USING (actor()=student_id OR (coaches(student_id) AND status<>'draft'));
CREATE POLICY report_item_read ON report_items FOR SELECT USING (EXISTS (SELECT 1 FROM daily_reports r WHERE r.id=report_id));
CREATE POLICY report_item_delete ON report_items FOR DELETE USING (actor()=student_id);
CREATE POLICY event_delete ON calendar_events FOR DELETE USING (has_student(student_id) AND actor()=created_by);
CREATE POLICY note_read ON private_notes FOR SELECT USING (coaches(student_id) AND actor()=author_id);
CREATE POLICY note_add ON private_notes FOR INSERT WITH CHECK (coaches(student_id) AND actor()=author_id);
CREATE POLICY conversation_read ON conversations FOR SELECT USING (actor()=student_id OR (actor()=consultant_id AND coaches(student_id)));
CREATE POLICY conversation_add ON conversations FOR INSERT WITH CHECK (has_student(student_id) AND EXISTS (
  SELECT 1 FROM consultant_students c WHERE c.student_id=conversations.student_id AND c.consultant_id=conversations.consultant_id AND c.ended_at IS NULL
));
CREATE FUNCTION conversation_open(cid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM pendar.conversations c JOIN pendar.consultant_students a
    ON a.student_id=c.student_id AND a.consultant_id=c.consultant_id AND a.ended_at IS NULL WHERE c.id=cid)
$$;
CREATE POLICY message_read ON messages FOR SELECT USING (EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id));
CREATE POLICY message_add ON messages FOR INSERT WITH CHECK (sender_id=actor() AND conversation_open(conversation_id));
CREATE POLICY message_edit ON messages FOR UPDATE USING (sender_id<>actor() AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id))
 WITH CHECK (sender_id<>actor() AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id));
CREATE POLICY exam_read ON exams FOR SELECT USING (coaches(student_id) OR (actor()=student_id AND published_at<=now()));
CREATE POLICY result_read ON exam_results FOR SELECT USING (EXISTS (SELECT 1 FROM exams e WHERE e.id=exam_id));
CREATE FUNCTION file_visible(s uuid, owner uuid, k text, target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN k='message' THEN EXISTS (SELECT 1 FROM pendar.messages m WHERE m.id=target AND m.sender_id=owner)
    WHEN k='report' THEN EXISTS (SELECT 1 FROM pendar.daily_reports r WHERE r.id=target AND r.student_id=s)
    WHEN k IN ('exam','answer') THEN EXISTS (SELECT 1 FROM pendar.exams e WHERE e.id=target AND e.student_id=s)
    WHEN k='avatar' AND s=owner AND target=owner THEN pendar.has_student(s)
    ELSE pendar.has_student(s) END
$$;
CREATE POLICY file_read ON files FOR SELECT USING (file_visible(student_id,owner_id,kind,target_id));
CREATE POLICY file_add ON files FOR INSERT WITH CHECK (actor()=owner_id AND has_student(student_id));
CREATE POLICY notification_read ON notifications FOR SELECT USING (actor()=recipient_id);
CREATE POLICY notification_edit ON notifications FOR UPDATE USING (actor()=recipient_id) WITH CHECK (actor()=recipient_id);
CREATE POLICY notification_add ON notifications FOR INSERT WITH CHECK (
  actor()=sender_id AND (
    actor()=recipient_id OR coaches(recipient_id) OR EXISTS (
      SELECT 1 FROM consultant_students c WHERE c.student_id=actor() AND c.consultant_id=recipient_id AND c.ended_at IS NULL
    )
  )
);
CREATE POLICY privacy_read ON privacy_requests FOR SELECT USING (actor()=user_id OR is_role('admin'));
CREATE POLICY privacy_add ON privacy_requests FOR INSERT WITH CHECK (actor()=user_id);
CREATE POLICY privacy_edit ON privacy_requests FOR UPDATE USING (is_role('admin')) WITH CHECK (is_role('admin'));

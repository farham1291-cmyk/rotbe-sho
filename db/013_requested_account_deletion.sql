SET search_path = pendar, public;

CREATE TABLE file_deletions (
  object_key text PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION delete_requested_student(request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pendar,pg_temp AS $$
DECLARE student_id_to_delete uuid;
BEGIN
  IF NOT is_role('admin') OR NOT EXISTS (
    SELECT 1 FROM users WHERE id=actor() AND role='admin' AND active
  ) THEN
    RETURN false;
  END IF;

  SELECT r.user_id INTO student_id_to_delete
    FROM privacy_requests r JOIN users u ON u.id=r.user_id
    WHERE r.id=request AND r.kind='deletion' AND NOT r.done AND u.role='student'
    FOR UPDATE OF r,u;
  IF student_id_to_delete IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO file_deletions(object_key)
    SELECT object_key FROM files WHERE student_id=student_id_to_delete AND object_key IS NOT NULL
    ON CONFLICT DO NOTHING;
  DELETE FROM students WHERE id=student_id_to_delete;
  DELETE FROM users WHERE id=student_id_to_delete;
  INSERT INTO audit_logs(actor_id,operation) VALUES(actor(),'student_account_deleted');
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION delete_requested_student(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION delete_requested_student(uuid) TO pendar_app;

CREATE OR REPLACE FUNCTION pendar.conversation_open(cid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
    FROM pendar.conversations AS c
    JOIN pendar.consultant_students AS a
      ON a.student_id = c.student_id AND a.consultant_id = c.consultant_id AND a.ended_at IS NULL
    JOIN pendar.users AS student ON student.id = c.student_id AND student.active
    JOIN pendar.users AS consultant ON consultant.id = c.consultant_id AND consultant.active
    WHERE c.id = cid
  )
$$;

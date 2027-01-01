CREATE TABLE IF NOT EXISTS provisional_promotions (
  student_id uuid PRIMARY KEY REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  from_semester smallint NOT NULL CHECK (from_semester BETWEEN 1 AND 11),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE promotions DROP CONSTRAINT IF EXISTS promotions_action_check;
ALTER TABLE promotions ADD CONSTRAINT promotions_action_check
  CHECK (action IN ('promoted','graduated','detained','demoted','provisional','confirmed'));

CREATE OR REPLACE VIEW result_class_roster AS
SELECT sp.user_id, sp.dept_id, sp.semester, sp.division_id
FROM student_profiles sp
UNION ALL
SELECT sp.user_id, sp.dept_id, h.semester, dv.id
FROM student_semester_history h
JOIN student_profiles sp ON sp.user_id=h.student_id AND h.semester<sp.semester
LEFT JOIN divisions dv ON dv.dept_id=sp.dept_id AND dv.semester=h.semester AND dv.name=h.division_name;


BEGIN;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_lecture_hours_check;
ALTER TABLE subjects ADD CONSTRAINT subjects_lecture_hours_check CHECK (lecture_hours >= 0);
COMMIT;

CREATE OR REPLACE VIEW subject_roster AS
  SELECT s.id AS subject_id, sp.user_id AS student_id
    FROM subjects s JOIN student_profiles sp ON sp.dept_id=s.dept_id AND sp.semester=s.semester
    JOIN users u ON u.id=sp.user_id AND u.status='active' WHERE s.kind='core' AND s.archived_at IS NULL
  UNION ALL
  SELECT r.subject_id,r.student_id FROM registrations r JOIN users u ON u.id=r.student_id AND u.status='active'
    JOIN subjects s ON s.id=r.subject_id WHERE r.status='registered' AND s.archived_at IS NULL;
CREATE OR REPLACE VIEW subject_teachers AS
  SELECT s.id AS subject_id,dv.id AS division_id,COALESCE(a.professor_id,s.professor_id) AS professor_id
    FROM subjects s JOIN divisions dv ON dv.dept_id=s.dept_id AND dv.semester=s.semester
    LEFT JOIN subject_division_professors a ON a.subject_id=s.id AND a.division_id=dv.id
    WHERE s.archived_at IS NULL AND COALESCE(a.professor_id,s.professor_id) IS NOT NULL;

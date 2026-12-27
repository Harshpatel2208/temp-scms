BEGIN;
SELECT pg_advisory_xact_lock(hashtext('timetable'));
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS timetable_exempt boolean NOT NULL DEFAULT false;
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_lecture_hours_check;
ALTER TABLE subjects ADD CONSTRAINT subjects_lecture_hours_check CHECK (lecture_hours >= 0);

-- Match standalone project/library titles, preserving subjects and academic records.
UPDATE subjects SET timetable_exempt=true, weekly_periods=0, lecture_hours=0, lab_hours=0,
  lab_type=NULL, professor_id=NULL
WHERE archived_at IS NULL AND lower(btrim(name)) ~ '^(project( [0-9]+)?|(major|minor|final year) project|library( [0-9]+)?)$';
DELETE FROM timetable_slots WHERE subject_id IN (SELECT id FROM subjects WHERE timetable_exempt);
DELETE FROM subject_division_professors WHERE subject_id IN (SELECT id FROM subjects WHERE timetable_exempt);
DELETE FROM subject_theory_allocations WHERE subject_id IN (SELECT id FROM subjects WHERE timetable_exempt);
DELETE FROM professor_subject_expertise WHERE subject_id IN (SELECT id FROM subjects WHERE timetable_exempt);
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_timetable_exempt_shape;
ALTER TABLE subjects ADD CONSTRAINT subjects_timetable_exempt_shape CHECK (
  NOT timetable_exempt OR (weekly_periods=0 AND lecture_hours=0 AND lab_hours=0 AND professor_id IS NULL)
);

CREATE OR REPLACE FUNCTION mark_project_library_exempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF lower(btrim(NEW.name)) ~ '^(project( [0-9]+)?|(major|minor|final year) project|library( [0-9]+)?)$' THEN
    NEW.timetable_exempt := true;
    NEW.weekly_periods := 0; NEW.lecture_hours := 0; NEW.lab_hours := 0;
    NEW.lab_type := NULL; NEW.professor_id := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mark_project_library_on_insert ON subjects;
CREATE TRIGGER mark_project_library_on_insert BEFORE INSERT ON subjects
 FOR EACH ROW EXECUTE FUNCTION mark_project_library_exempt();

CREATE OR REPLACE FUNCTION reject_exempt_subject_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM subjects WHERE id=NEW.subject_id AND timetable_exempt) THEN
    RAISE EXCEPTION 'This subject is excluded from timetable and faculty assignments'
      USING ERRCODE='23514', CONSTRAINT='subject_timetable_exempt';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS no_exempt_timetable_slots ON timetable_slots;
CREATE TRIGGER no_exempt_timetable_slots BEFORE INSERT OR UPDATE OF subject_id ON timetable_slots
 FOR EACH ROW EXECUTE FUNCTION reject_exempt_subject_assignment();
DROP TRIGGER IF EXISTS no_exempt_division_teachers ON subject_division_professors;
CREATE TRIGGER no_exempt_division_teachers BEFORE INSERT OR UPDATE OF subject_id ON subject_division_professors
 FOR EACH ROW EXECUTE FUNCTION reject_exempt_subject_assignment();
DROP TRIGGER IF EXISTS no_exempt_theory_allocations ON subject_theory_allocations;
CREATE TRIGGER no_exempt_theory_allocations BEFORE INSERT OR UPDATE OF subject_id ON subject_theory_allocations
 FOR EACH ROW EXECUTE FUNCTION reject_exempt_subject_assignment();
DROP TRIGGER IF EXISTS no_exempt_expertise ON professor_subject_expertise;
CREATE TRIGGER no_exempt_expertise BEFORE INSERT OR UPDATE OF subject_id ON professor_subject_expertise
 FOR EACH ROW EXECUTE FUNCTION reject_exempt_subject_assignment();
COMMIT;

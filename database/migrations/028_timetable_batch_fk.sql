-- Give practical timetable rows a real FK to their configured student batch.
-- Keep batch_key for API/backward compatibility and safely backfill existing rows.
BEGIN;
ALTER TABLE timetable_slots ADD COLUMN IF NOT EXISTS batch_id integer;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='slots_batch_id_fk' AND conrelid='timetable_slots'::regclass) THEN
    ALTER TABLE timetable_slots ADD CONSTRAINT slots_batch_id_fk
      FOREIGN KEY (batch_id) REFERENCES practical_batches(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='slots_batch_id_shape' AND conrelid='timetable_slots'::regclass) THEN
    ALTER TABLE timetable_slots ADD CONSTRAINT slots_batch_id_shape CHECK (
      (session_type='theory' AND batch_id IS NULL) OR (session_type='lab' AND batch_id IS NOT NULL)
    ) NOT VALID;
  END IF;
END $$;
UPDATE timetable_slots t SET batch_id=b.id
  FROM divisions d, practical_batches b
 WHERE t.session_type='lab' AND t.division_id=d.id AND b.division_id=t.division_id
   AND b.subject_id IS NULL AND t.batch_key=d.semester::text||d.name||b.batch_number::text
   AND t.batch_id IS NULL;
UPDATE timetable_slots t SET batch_id=b.id
  FROM practical_batches b
 WHERE t.session_type='lab' AND b.division_id IS NULL AND b.subject_id=t.subject_id
   AND t.batch_key='E'||t.subject_id::text||'-'||b.batch_number::text AND t.batch_id IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM timetable_slots WHERE session_type='lab' AND batch_id IS NULL) THEN
    ALTER TABLE timetable_slots VALIDATE CONSTRAINT slots_batch_id_shape;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS slots_batch_id_time_uq
  ON timetable_slots(batch_id,weekday,period) WHERE session_type='lab' AND batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS practical_batch_students_student_idx ON practical_batch_students(student_id,batch_id);
CREATE OR REPLACE FUNCTION check_timetable_batch_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.session_type='theory' THEN
    IF NEW.batch_id IS NOT NULL THEN
      RAISE EXCEPTION 'Theory sessions cannot reference a practical batch' USING ERRCODE='23514', CONSTRAINT='slots_batch_id_shape';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM practical_batches b JOIN divisions d ON d.id=NEW.division_id
    WHERE b.id=NEW.batch_id AND (
      (b.division_id=NEW.division_id AND b.subject_id IS NULL AND NEW.batch_key=d.semester::text||d.name||b.batch_number::text)
      OR (b.division_id IS NULL AND b.subject_id=NEW.subject_id AND NEW.batch_key='E'||NEW.subject_id::text||'-'||b.batch_number::text)
    )
  ) THEN
    RAISE EXCEPTION 'Practical batch does not match the slot division, subject, and batch key' USING ERRCODE='23514', CONSTRAINT='slots_batch_identity';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS timetable_batch_identity ON timetable_slots;
CREATE TRIGGER timetable_batch_identity BEFORE INSERT OR UPDATE OF division_id,subject_id,session_type,batch_key,batch_id
  ON timetable_slots FOR EACH ROW EXECUTE FUNCTION check_timetable_batch_identity();
COMMIT;

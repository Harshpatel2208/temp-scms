-- Practical sessions occupy two period rows, with one shared session identifier.
BEGIN;
ALTER TABLE timetable_slots ADD COLUMN IF NOT EXISTS session_type text NOT NULL DEFAULT 'theory' CHECK (session_type IN ('theory','lab'));
ALTER TABLE timetable_slots ADD COLUMN IF NOT EXISTS batch_key text;
ALTER TABLE timetable_slots ADD COLUMN IF NOT EXISTS session_id uuid;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS practical_batch_count integer NOT NULL DEFAULT 3 CHECK (practical_batch_count BETWEEN 1 AND 3);
ALTER TABLE timetable_slots DROP CONSTRAINT IF EXISTS slots_division_uq;
CREATE UNIQUE INDEX IF NOT EXISTS slots_theory_division_uq ON timetable_slots(division_id,weekday,period) WHERE session_type='theory';
CREATE UNIQUE INDEX IF NOT EXISTS slots_batch_uq ON timetable_slots(division_id,batch_key,weekday,period) WHERE session_type='lab';
CREATE INDEX IF NOT EXISTS slots_session_idx ON timetable_slots(session_id) WHERE session_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS lab_subjects (
  room_id integer NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY(room_id,subject_id)
);
CREATE TABLE IF NOT EXISTS practical_batches (
  id serial PRIMARY KEY,
  division_id integer NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  subject_id integer REFERENCES subjects(id) ON DELETE CASCADE,
  batch_number integer NOT NULL CHECK (batch_number BETWEEN 1 AND 3)
);
CREATE UNIQUE INDEX IF NOT EXISTS practical_batch_uq ON practical_batches(division_id,COALESCE(subject_id,0),batch_number);
CREATE TABLE IF NOT EXISTS practical_batch_students (
  batch_id integer NOT NULL REFERENCES practical_batches(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(batch_id,student_id)
);
COMMIT;

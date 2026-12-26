-- Timetable metadata. Preserve existing schedules and subject records.
BEGIN;
ALTER TABLE professor_profiles ADD COLUMN IF NOT EXISTS weekly_workload_hours integer NOT NULL DEFAULT 18 CHECK (weekly_workload_hours >= 0);
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS lecture_hours integer CHECK (lecture_hours >= 1);
UPDATE subjects SET lecture_hours = GREATEST(1, weekly_periods) WHERE lecture_hours IS NULL;
ALTER TABLE subjects ALTER COLUMN lecture_hours SET DEFAULT 3;
ALTER TABLE subjects ALTER COLUMN lecture_hours SET NOT NULL;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS lab_hours integer NOT NULL DEFAULT 0 CHECK (lab_hours >= 0 AND lab_hours % 2 = 0);
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS lab_type text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS room_type text NOT NULL DEFAULT 'CLASSROOM' CHECK (room_type IN ('CLASSROOM','COMPUTER_LAB','PRACTICAL_LAB','OTHER_LAB'));
ALTER TABLE rooms ALTER COLUMN capacity SET DEFAULT 35;
ALTER TABLE divisions ADD COLUMN IF NOT EXISTS fixed_classroom_id integer REFERENCES rooms(id) ON DELETE SET NULL;
COMMIT;

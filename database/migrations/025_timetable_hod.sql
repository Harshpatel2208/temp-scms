-- HODs are existing professor accounts with department-scoped timetable authority.
ALTER TABLE professor_profiles
  ADD COLUMN IF NOT EXISTS is_hod boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS professor_profiles_hod_dept_idx
  ON professor_profiles (dept_id) WHERE is_hod;

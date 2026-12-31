CREATE TABLE IF NOT EXISTS timetable_drafts (
  dept_id integer NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  semester integer NOT NULL CHECK (semester BETWEEN 1 AND 12),
  payload jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dept_id, semester)
);

CREATE TABLE IF NOT EXISTS subject_theory_allocations (
  subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  division_id integer NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
  professor_id uuid NOT NULL REFERENCES professor_profiles(user_id) ON DELETE CASCADE,
  periods integer NOT NULL CHECK (periods > 0),
  PRIMARY KEY (subject_id, division_id, professor_id)
);

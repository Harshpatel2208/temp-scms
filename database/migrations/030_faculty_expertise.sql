CREATE TABLE IF NOT EXISTS professor_subject_expertise (
  professor_id uuid NOT NULL REFERENCES professor_profiles(user_id) ON DELETE CASCADE,
  subject_id integer NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (professor_id, subject_id)
);

-- A division can run different practical subjects for its batches in parallel,
-- but the same subject cannot occupy two of those batch rows simultaneously.
BEGIN;
CREATE OR REPLACE FUNCTION check_timetable_division_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('timetable'));
  IF EXISTS (
    SELECT 1 FROM timetable_slots t
    WHERE t.id<>NEW.id AND t.division_id=NEW.division_id AND t.weekday=NEW.weekday AND t.period=NEW.period
      AND (t.session_type='theory' OR NEW.session_type='theory' OR t.batch_key=NEW.batch_key OR t.subject_id=NEW.subject_id)
  ) THEN
    RAISE EXCEPTION 'Division, batch, or practical subject already scheduled in this period' USING ERRCODE='23505', CONSTRAINT='slots_batch_overlap';
  END IF;
  RETURN NEW;
END $$;
COMMIT;

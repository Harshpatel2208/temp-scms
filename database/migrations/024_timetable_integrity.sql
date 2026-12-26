BEGIN;
ALTER TABLE timetable_slots DROP CONSTRAINT IF EXISTS slots_session_shape;
ALTER TABLE timetable_slots ADD CONSTRAINT slots_session_shape CHECK (
  (session_type='theory' AND batch_key IS NULL AND session_id IS NULL)
  OR (session_type='lab' AND batch_key IS NOT NULL AND session_id IS NOT NULL)
);
CREATE OR REPLACE FUNCTION check_timetable_division_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('timetable'));
  IF EXISTS (
    SELECT 1 FROM timetable_slots t
    WHERE t.id<>NEW.id AND t.division_id=NEW.division_id AND t.weekday=NEW.weekday AND t.period=NEW.period
      AND (t.session_type='theory' OR NEW.session_type='theory' OR t.batch_key=NEW.batch_key)
  ) THEN
    RAISE EXCEPTION 'Division or batch already scheduled in this period' USING ERRCODE='23505', CONSTRAINT='slots_batch_overlap';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS timetable_division_overlap ON timetable_slots;
CREATE TRIGGER timetable_division_overlap BEFORE INSERT OR UPDATE OF division_id,weekday,period,session_type,batch_key
  ON timetable_slots FOR EACH ROW EXECUTE FUNCTION check_timetable_division_overlap();
CREATE INDEX IF NOT EXISTS timetable_day_period_idx ON timetable_slots(weekday,period);
COMMIT;

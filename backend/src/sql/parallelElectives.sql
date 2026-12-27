BEGIN;
SELECT pg_advisory_xact_lock(hashtext('timetable'));
DROP INDEX IF EXISTS slots_theory_division_uq;
CREATE UNIQUE INDEX IF NOT EXISTS slots_theory_subject_uq
  ON timetable_slots(division_id,subject_id,weekday,period) WHERE session_type='theory';
CREATE OR REPLACE FUNCTION check_timetable_division_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('timetable'));
  IF EXISTS (
    SELECT 1 FROM timetable_slots t
    JOIN subjects a ON a.id=t.subject_id JOIN subjects b ON b.id=NEW.subject_id
    LEFT JOIN elective_groups g ON g.id=a.group_id
    WHERE t.id<>NEW.id AND t.division_id=NEW.division_id
      AND t.weekday=NEW.weekday AND t.period=NEW.period
      AND NOT COALESCE((a.id<>b.id AND a.kind='elective' AND b.kind='elective'
        AND a.group_id IS NOT NULL AND a.group_id=b.group_id AND COALESCE(g.pick_count,0)=1),false)
      AND (t.session_type='theory' OR NEW.session_type='theory' OR t.batch_key=NEW.batch_key
        OR (a.id<>b.id AND (a.group_id IS NOT NULL OR b.group_id IS NOT NULL)))
  ) THEN
    RAISE EXCEPTION 'Division or practical batch already scheduled in this period'
      USING ERRCODE='23505', CONSTRAINT='slots_batch_overlap';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS timetable_division_overlap ON timetable_slots;
CREATE TRIGGER timetable_division_overlap BEFORE INSERT OR UPDATE OF division_id,subject_id,weekday,period,session_type,batch_key
  ON timetable_slots FOR EACH ROW EXECUTE FUNCTION check_timetable_division_overlap();
COMMIT;

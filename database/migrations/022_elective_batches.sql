BEGIN;
ALTER TABLE practical_batches ALTER COLUMN division_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS elective_practical_batch_uq
  ON practical_batches(subject_id,batch_number) WHERE division_id IS NULL AND subject_id IS NOT NULL;
CREATE OR REPLACE FUNCTION refresh_elective_practical_batches(sid integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  SELECT practical_batch_count INTO n FROM subjects WHERE id=sid AND kind='elective' AND lab_hours>0;
  IF n IS NULL THEN
    DELETE FROM practical_batches WHERE subject_id=sid AND division_id IS NULL;
    RETURN;
  END IF;
  INSERT INTO practical_batches(division_id,subject_id,batch_number)
    SELECT NULL,sid,g FROM generate_series(1,n) g ON CONFLICT DO NOTHING;
  DELETE FROM practical_batches WHERE subject_id=sid AND division_id IS NULL AND batch_number>n;
  DELETE FROM practical_batch_students m USING practical_batches b
    WHERE m.batch_id=b.id AND b.subject_id=sid AND b.division_id IS NULL;
  INSERT INTO practical_batch_students(batch_id,student_id)
    SELECT b.id,x.student_id FROM (
      SELECT student_id,ntile(n) OVER (ORDER BY student_id) AS batch_number
      FROM registrations WHERE subject_id=sid AND status='registered'
    ) x JOIN practical_batches b ON b.subject_id=sid AND b.division_id IS NULL AND b.batch_number=x.batch_number;
END $$;
CREATE OR REPLACE FUNCTION refresh_elective_batches_registration() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid integer;
BEGIN
  IF TG_OP='INSERT' THEN
    FOR sid IN SELECT DISTINCT subject_id FROM new_rows LOOP PERFORM refresh_elective_practical_batches(sid); END LOOP;
  ELSIF TG_OP='DELETE' THEN
    FOR sid IN SELECT DISTINCT subject_id FROM old_rows LOOP PERFORM refresh_elective_practical_batches(sid); END LOOP;
  ELSE
    FOR sid IN SELECT subject_id FROM old_rows UNION SELECT subject_id FROM new_rows LOOP
      PERFORM refresh_elective_practical_batches(sid);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS elective_batches_insert ON registrations;
DROP TRIGGER IF EXISTS elective_batches_update ON registrations;
DROP TRIGGER IF EXISTS elective_batches_delete ON registrations;
CREATE TRIGGER elective_batches_insert AFTER INSERT ON registrations REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_elective_batches_registration();
CREATE TRIGGER elective_batches_update AFTER UPDATE ON registrations REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_elective_batches_registration();
CREATE TRIGGER elective_batches_delete AFTER DELETE ON registrations REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_elective_batches_registration();
CREATE OR REPLACE FUNCTION refresh_elective_batches_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refresh_elective_practical_batches(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS elective_batches_subject ON subjects;
CREATE TRIGGER elective_batches_subject AFTER UPDATE OF practical_batch_count,lab_hours,kind ON subjects
  FOR EACH ROW EXECUTE FUNCTION refresh_elective_batches_subject();
SELECT refresh_elective_practical_batches(id) FROM subjects WHERE kind='elective' AND lab_hours>0;
COMMIT;

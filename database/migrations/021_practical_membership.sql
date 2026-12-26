BEGIN;
-- Rebuild only regular memberships; student division assignments remain unchanged.
CREATE OR REPLACE FUNCTION refresh_regular_practical_batches(did integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF did IS NULL OR NOT EXISTS (SELECT 1 FROM divisions WHERE id=did) THEN RETURN; END IF;
  INSERT INTO practical_batches(division_id,subject_id,batch_number)
    SELECT did,NULL,n FROM generate_series(1,3) n
    ON CONFLICT DO NOTHING;
  DELETE FROM practical_batch_students m USING practical_batches b
    WHERE m.batch_id=b.id AND b.division_id=did AND b.subject_id IS NULL;
  INSERT INTO practical_batch_students(batch_id,student_id)
    SELECT b.id,x.user_id FROM (
      SELECT user_id,ntile(3) OVER (ORDER BY enrollment_no,user_id) AS n
      FROM student_profiles WHERE division_id=did
    ) x JOIN practical_batches b ON b.division_id=did AND b.subject_id IS NULL AND b.batch_number=x.n;
END $$;
CREATE OR REPLACE FUNCTION refresh_practical_batches_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE did integer;
BEGIN
  IF TG_OP='INSERT' THEN
    FOR did IN SELECT DISTINCT division_id FROM new_rows WHERE division_id IS NOT NULL LOOP
      PERFORM refresh_regular_practical_batches(did);
    END LOOP;
  ELSIF TG_OP='DELETE' THEN
    FOR did IN SELECT DISTINCT division_id FROM old_rows WHERE division_id IS NOT NULL LOOP
      PERFORM refresh_regular_practical_batches(did);
    END LOOP;
  ELSE
    FOR did IN
      SELECT division_id FROM (
        SELECT o.division_id FROM old_rows o JOIN new_rows n USING(user_id) WHERE o.division_id IS DISTINCT FROM n.division_id
        UNION SELECT n.division_id FROM old_rows o JOIN new_rows n USING(user_id) WHERE o.division_id IS DISTINCT FROM n.division_id
      ) d WHERE division_id IS NOT NULL
    LOOP PERFORM refresh_regular_practical_batches(did); END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS practical_batches_insert ON student_profiles;
DROP TRIGGER IF EXISTS practical_batches_update ON student_profiles;
DROP TRIGGER IF EXISTS practical_batches_delete ON student_profiles;
CREATE TRIGGER practical_batches_insert AFTER INSERT ON student_profiles REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_practical_batches_trigger();
CREATE TRIGGER practical_batches_update AFTER UPDATE ON student_profiles REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_practical_batches_trigger();
CREATE TRIGGER practical_batches_delete AFTER DELETE ON student_profiles REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION refresh_practical_batches_trigger();
SELECT refresh_regular_practical_batches(id) FROM divisions;
COMMIT;

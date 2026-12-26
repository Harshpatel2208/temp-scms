BEGIN;
ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS batch_key text;
DROP INDEX IF EXISTS attendance_sessions_uq;
CREATE UNIQUE INDEX IF NOT EXISTS attendance_sessions_batch_uq
  ON attendance_sessions(subject_id,COALESCE(division_id,0),session_date,slot,COALESCE(batch_key,''));
COMMIT;

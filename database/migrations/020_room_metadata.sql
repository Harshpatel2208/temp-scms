BEGIN;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS room_code text;
UPDATE rooms SET room_code=name WHERE room_code IS NULL;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_available boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS rooms_code_uq ON rooms(room_code) WHERE room_code IS NOT NULL;
COMMIT;

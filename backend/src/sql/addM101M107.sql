-- Apply once so rooms removed later by an administrator stay removed.
WITH migration AS (
  INSERT INTO site_settings (key, value)
  VALUES ('migration_add_m101_m107', 'true'::jsonb)
  ON CONFLICT (key) DO NOTHING
  RETURNING key
)
INSERT INTO rooms (name, room_code, capacity, room_type, is_available)
SELECT 'M ' || n, 'M ' || n, 80, 'CLASSROOM', true
FROM generate_series(101,107) AS n
WHERE EXISTS (SELECT 1 FROM migration)
  AND NOT EXISTS (
    SELECT 1 FROM rooms r
    WHERE regexp_replace(upper(r.name), '[^A-Z0-9]', '', 'g')='M' || n::text
       OR regexp_replace(upper(COALESCE(r.room_code,'')), '[^A-Z0-9]', '', 'g')='M' || n::text
  )
ON CONFLICT DO NOTHING;

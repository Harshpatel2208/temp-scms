-- Keep the professor's academic rank while HOD is enabled, so disabling HOD
-- restores the previous designation instead of leaving a stale title.
ALTER TABLE professor_profiles
  ADD COLUMN IF NOT EXISTS designation_before_hod varchar(60);

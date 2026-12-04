-- Preserve the content of existing export subscriptions until staff changes their mode.
DO $$ BEGIN
  CREATE TYPE ical_export_mode AS ENUM ('all_busy', 'booked_only');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
ALTER TABLE ical_feeds ADD COLUMN IF NOT EXISTS export_mode ical_export_mode NOT NULL DEFAULT 'all_busy';

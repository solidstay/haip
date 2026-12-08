ALTER TABLE rate_plans
  ADD COLUMN import_source varchar(160),
  ADD COLUMN import_revision timestamptz;
ALTER TABLE rate_restrictions ADD COLUMN import_source varchar(160);
CREATE UNIQUE INDEX rate_restrictions_import_day
  ON rate_restrictions(property_id, rate_plan_id, import_source, start_date)
  WHERE import_source IS NOT NULL;

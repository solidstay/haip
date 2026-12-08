ALTER TABLE housekeeping_tasks
  ADD COLUMN auto_inspected boolean NOT NULL DEFAULT false;

CREATE INDEX housekeeping_awaiting_inspection
  ON housekeeping_tasks (property_id, room_id, completed_at DESC)
  WHERE status = 'completed' AND type IN ('checkout', 'inspection');

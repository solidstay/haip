ALTER TABLE housekeeping_tasks
  ADD COLUMN reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  ADD COLUMN turnover_source varchar(60),
  ADD COLUMN ready_by varchar(5),
  ADD COLUMN vacant_at timestamptz,
  ADD COLUMN vacant_by uuid;

CREATE UNIQUE INDEX housekeeping_turnover_reservation
  ON housekeeping_tasks (property_id, reservation_id)
  WHERE reservation_id IS NOT NULL AND status <> 'skipped';

CREATE UNIQUE INDEX housekeeping_turnover_unit_date
  ON housekeeping_tasks (property_id, room_id, service_date)
  WHERE turnover_source IS NOT NULL AND status <> 'skipped';

CREATE INDEX housekeeping_assignee_date ON housekeeping_tasks (assigned_to, property_id, service_date);
ALTER TABLE lost_and_found_items ADD COLUMN reported_by uuid;
CREATE INDEX lost_and_found_reporter ON lost_and_found_items (reported_by, property_id);

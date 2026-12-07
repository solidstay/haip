-- Preserve all existing listings; hiding does not retire inventory or alter reservations.
ALTER TABLE room_types ADD COLUMN IF NOT EXISTS show_on_website boolean NOT NULL DEFAULT true;

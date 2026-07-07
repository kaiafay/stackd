-- Adds opt-in cached preview metadata for links.
-- Intended to be run after 0001_initial.sql.

ALTER TABLE links
  ADD COLUMN preview_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN preview_title TEXT,
  ADD COLUMN preview_description TEXT,
  ADD COLUMN preview_image_url TEXT,
  ADD COLUMN preview_status TEXT,
  ADD COLUMN preview_fetched_at TIMESTAMPTZ,
  ADD CONSTRAINT links_preview_status_check CHECK (
    preview_status IS NULL
    OR preview_status IN ('pending', 'success', 'failed', 'no_data')
  );

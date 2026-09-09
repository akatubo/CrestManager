-- Migration: 0004_property_photos
-- Idempotent — safe to run more than once (uses IF NOT EXISTS).
-- Do NOT execute at startup. Apply manually or via the publish flow.
--
-- Changes:
--   - properties.photo_urls JSONB column (array of uploaded photo paths)

BEGIN;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS photo_urls JSONB;

COMMIT;

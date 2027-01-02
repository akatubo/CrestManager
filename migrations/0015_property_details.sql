-- Fuller property details. Every new column can be empty, so existing properties stay as they are.
-- `region` is now the area or estate. Safe to run more than once.
BEGIN;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS landmark TEXT,
  ADD COLUMN IF NOT EXISTS building_type TEXT,
  ADD COLUMN IF NOT EXISTS floors INTEGER,
  ADD COLUMN IF NOT EXISTS year_built INTEGER,
  ADD COLUMN IF NOT EXISTS facilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS caretaker_name TEXT,
  ADD COLUMN IF NOT EXISTS caretaker_phone TEXT;

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_building_check;
ALTER TABLE properties ADD CONSTRAINT properties_building_check CHECK (
  (building_type IS NULL OR building_type IN ('flats', 'duplex', 'bungalow', 'terrace', 'mixed_use'))
  AND (floors IS NULL OR floors BETWEEN 1 AND 100)
  AND (year_built IS NULL OR year_built BETWEEN 1850 AND 2200)
  AND jsonb_typeof(facilities) = 'array'
);

COMMIT;

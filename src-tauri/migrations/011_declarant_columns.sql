-- Migration 011: Add registration_no, remarks on declarants, and date_sworn_to_court on declarations
ALTER TABLE declarants ADD COLUMN registration_no TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_declarants_registration_no
  ON declarants(registration_no)
  WHERE registration_no IS NOT NULL AND registration_no != '';

ALTER TABLE declarants ADD COLUMN remarks TEXT;

ALTER TABLE declarations ADD COLUMN date_sworn_to_court TEXT;
CREATE INDEX IF NOT EXISTS idx_declarations_sworn_date ON declarations(date_sworn_to_court);

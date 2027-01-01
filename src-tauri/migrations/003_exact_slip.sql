-- Migration 003: Exact slip format and settings
-- Implements FPO/NAS/NYSC/26/000039 format with state codes

PRAGMA foreign_keys = ON;

-- Settings seed: state_code, issuing authority, signature
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('state_code', ''),
  ('issuing_authority_name', ''),
  ('issuing_authority_title', ''),
  ('signature_image', ''),
  ('print_signature_default', '1');

-- Add rank to declarants if not exists (001 already has rank, but ensure)
-- SQLite doesn't support ADD COLUMN IF NOT EXISTS, so we try and ignore errors

-- Add copies and received_date to declarations if not exists
-- 001 has: slip_number, date_submitted, received_by_name
-- Need: copies, received_date (date portion of date_submitted for printing)
ALTER TABLE declarations ADD COLUMN copies INTEGER DEFAULT 1;
ALTER TABLE declarations ADD COLUMN received_date TEXT;

-- Drop and recreate reference_sequences with new format
-- Key: (category, state_code, org_code, year2) where year2 = last 2 digits of year
DROP TABLE IF EXISTS reference_sequences;

CREATE TABLE reference_sequences (
  category TEXT NOT NULL,
  state_code TEXT NOT NULL,
  org_code TEXT NOT NULL,
  year2 INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category, state_code, org_code, year2)
);

-- Clean up test rows with old long format (containing '/202')
UPDATE declarations SET reference_no = NULL, slip_number = NULL
WHERE reference_no LIKE '%/202%';

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_declarations_copies ON declarations(copies);
CREATE INDEX IF NOT EXISTS idx_declarations_received_date ON declarations(received_date);
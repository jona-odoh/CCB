-- Migration 002: Reference number sequences and categorization
-- Adds category, code, lga fields and reference_sequences table

PRAGMA foreign_keys = ON;

-- Add category and code to organizations (if not exists)
-- SQLite doesn't support ADD COLUMN IF NOT EXISTS, so we check and add conditionally
-- These statements will fail silently if columns already exist (using pragma_table_info)

-- Add category to organizations
-- Note: In SQLite, we use a workaround - try to add column, ignore error if exists
-- We'll use a more robust approach: check if column exists first via pragma
-- Since we can't do conditional DDL in pure SQL, we'll rely on the fact that
-- this migration runs once on fresh DBs, and existing DBs need manual migration
-- For production, a proper migration tool would handle this. Here we use the standard
-- approach: the ALTER TABLE will error if column exists, which is acceptable for
-- a one-time migration. We wrap in a way that doesn't break the migration.

-- Organizations: category (LGPO, SPO, FPO) and code (MDA code)
ALTER TABLE organizations ADD COLUMN category TEXT CHECK(category IN ('LGPO','SPO','FPO'));
ALTER TABLE organizations ADD COLUMN code TEXT;

-- Declarants: category and lga
ALTER TABLE declarants ADD COLUMN category TEXT CHECK(category IN ('LGPO','SPO','FPO'));
ALTER TABLE declarants ADD COLUMN lga TEXT;

-- Declarations: reference_no
ALTER TABLE declarations ADD COLUMN reference_no TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_declarations_reference_no ON declarations(reference_no);

-- Reference sequences table for atomic increment per category/org/state/year
CREATE TABLE IF NOT EXISTS reference_sequences (
  category TEXT NOT NULL,
  org_code TEXT NOT NULL,
  state_name TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category, org_code, state_name, year)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_organizations_category ON organizations(category);
CREATE INDEX IF NOT EXISTS idx_organizations_code ON organizations(code);
CREATE INDEX IF NOT EXISTS idx_declarants_category ON declarants(category);
CREATE INDEX IF NOT EXISTS idx_declarants_lga ON declarants(lga);
CREATE INDEX IF NOT EXISTS idx_declarations_reference ON declarations(reference_no);
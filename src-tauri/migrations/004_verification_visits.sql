-- Migration 004: Four-Year Verification and Visits
-- Adds verifications and visits tables for 4-year cycle compliance

PRAGMA foreign_keys = ON;

-- Verifications table: tracks 4-year verification for each declarant
-- A declarant is verified every 4 years (entry, periodic, exit)
CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  declarant_id TEXT NOT NULL REFERENCES declarants(id),
  verified_date TEXT NOT NULL,
  verified_by_user_id TEXT REFERENCES users(id),
  verified_by_name TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT 'verified' CHECK(result IN ('verified','queried','cleared')),
  notes TEXT,
  next_due_date TEXT, -- Date when next 4-year verification is due
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verifications_declarant ON verifications(declarant_id);
CREATE INDEX IF NOT EXISTS idx_verifications_next_due ON verifications(next_due_date);
CREATE INDEX IF NOT EXISTS idx_verifications_date ON verifications(verified_date);

-- Visits table: tracks CCB compliance visits to organizations
CREATE TABLE IF NOT EXISTS visits (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  visit_date TEXT NOT NULL,
  team_members TEXT, -- JSON array of user names/IDs
  purpose TEXT NOT NULL CHECK(purpose IN ('verification','sensitization','investigation','follow_up')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed','cancelled')),
  outcome TEXT,
  findings TEXT,
  verified_count INTEGER DEFAULT 0,
  defaulted_count INTEGER DEFAULT 0,
  follow_up_date TEXT,
  notes TEXT,
  created_by_user_id TEXT REFERENCES users(id),
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_visits_organization ON visits(organization_id);
CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visit_date);
CREATE INDEX IF NOT EXISTS idx_visits_status ON visits(status);
CREATE INDEX IF NOT EXISTS idx_visits_purpose ON visits(purpose);

-- Add verification-related columns to declarants if not exist
-- 001 already has: date_due_for_declaration, declaration_cycle_year, status
-- Need: last_verification_date, next_verification_due, verification_count
ALTER TABLE declarants ADD COLUMN last_verification_date TEXT;
ALTER TABLE declarants ADD COLUMN next_verification_due TEXT;
ALTER TABLE declarants ADD COLUMN verification_count INTEGER DEFAULT 0;
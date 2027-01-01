-- Migration 007: License/Activation System
-- Adds license table and settings keys for activation state

PRAGMA foreign_keys = ON;

-- License table stores the signed license payload + signature
CREATE TABLE IF NOT EXISTS license (
  id TEXT PRIMARY KEY DEFAULT 'single',
  payload TEXT NOT NULL,           -- JSON: {state, office, issued, expiry, machine_id, plan}
  signature TEXT NOT NULL,         -- base64 Ed25519 signature of payload
  public_key TEXT NOT NULL,        -- base64 Ed25519 public key (embedded in app)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Settings keys for activation state (already have some from 003)
-- state_code, issuing_authority_name, issuing_authority_title, signature_image, print_signature_default
-- Adding:
-- machine_id: stable fingerprint (generated once)
-- license_status: 'trial' | 'licensed' | 'expired' | 'grace'
-- trial_started_at: ISO date when trial began
-- last_backup_at: timestamp of last backup
-- last_backup_reminder_dismissed_at: for 7-day reminder

-- Seed defaults
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('machine_id', ''),
  ('license_status', 'trial'),
  ('trial_started_at', ''),
  ('last_backup_at', ''),
  ('last_backup_reminder_dismissed_at', '');

-- Index for license lookup
CREATE INDEX IF NOT EXISTS idx_license_id ON license(id);

-- CCB State Office Management System - Database Schema
-- Migration 001: Initial schema

PRAGMA foreign_keys = ON;

-- Settings table
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Seed settings
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('state_name', 'Kogi State'),
  ('office_name', 'Code of Conduct Bureau, Kogi State Office'),
  ('slip_prefix', 'CCB/KOG'),
  ('next_slip_number', '1'),
  ('must_change_password', '1');

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('director','admin','verification','registry','viewer')),
  phone TEXT,
  is_active INTEGER DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Organizations table
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT,
  type TEXT NOT NULL CHECK(type IN ('Ministry','Agency','Parastatal','LGA','School','Judiciary','Legislature','Other')),
  level TEXT NOT NULL CHECK(level IN ('Federal','State','LGA')),
  lga TEXT,
  address TEXT,
  head_name TEXT,
  head_phone TEXT,
  desk_officer_name TEXT,
  desk_officer_phone TEXT,
  desk_officer_email TEXT,
  staff_strength INTEGER DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- Declarants table
CREATE TABLE IF NOT EXISTS declarants (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  full_name TEXT NOT NULL,
  staff_id TEXT,
  rank TEXT,
  grade_level TEXT,
  department TEXT,
  phone TEXT,
  email TEXT,
  date_of_assumption TEXT,
  date_due_for_declaration TEXT,
  declaration_cycle_year INTEGER,
  status TEXT NOT NULL DEFAULT 'not_submitted' CHECK(status IN ('not_submitted','submitted','verified','queried','cleared')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE(organization_id, staff_id)
);

CREATE INDEX IF NOT EXISTS idx_declarants_org ON declarants(organization_id);
CREATE INDEX IF NOT EXISTS idx_declarants_status ON declarants(status);
CREATE INDEX IF NOT EXISTS idx_declarants_name ON declarants(full_name);
CREATE INDEX IF NOT EXISTS idx_declarants_cycle ON declarants(declaration_cycle_year);

-- Declarations table
CREATE TABLE IF NOT EXISTS declarations (
  id TEXT PRIMARY KEY,
  declarant_id TEXT NOT NULL REFERENCES declarants(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  declaration_type TEXT NOT NULL CHECK(declaration_type IN ('entry','periodic','exit')),
  form_serial_number TEXT,
  slip_number TEXT UNIQUE NOT NULL,
  date_issued TEXT,
  date_submitted TEXT NOT NULL,
  received_by_user_id TEXT REFERENCES users(id),
  received_by_name TEXT NOT NULL,
  verification_status TEXT DEFAULT 'pending' CHECK(verification_status IN ('pending','verified','queried')),
  next_due_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_declarations_slip ON declarations(slip_number);
CREATE INDEX IF NOT EXISTS idx_declarations_declarant ON declarations(declarant_id);
CREATE INDEX IF NOT EXISTS idx_declarations_date ON declarations(date_submitted);
CREATE INDEX IF NOT EXISTS idx_declarations_type ON declarations(declaration_type);

-- Audit logs table
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);

-- Seed admin user (password: admin123, SHA-256 hash)
INSERT OR IGNORE INTO users (id, full_name, username, password_hash, role, phone, is_active, created_at, updated_at)
VALUES (
  'admin-uuid-001',
  'System Administrator',
  'admin',
  '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9',
  'director',
  '',
  1,
  datetime('now'),
  datetime('now')
);
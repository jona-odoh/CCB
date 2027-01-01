-- Migration 005: Activities
-- Adds activities table for CCB events, trainings, meetings, etc.

PRAGMA foreign_keys = ON;

-- Activities table: tracks CCB activities, events, trainings, meetings
CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('training','meeting','sensitization','inspection','workshop','conference','other')),
  date TEXT NOT NULL,
  location TEXT,
  organization_id TEXT REFERENCES organizations(id),
  description TEXT,
  attendees_count INTEGER DEFAULT 0,
  outcome TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed','cancelled')),
  created_by_user_id TEXT REFERENCES users(id),
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(date);
CREATE INDEX IF NOT EXISTS idx_activities_type ON activities(type);
CREATE INDEX IF NOT EXISTS idx_activities_status ON activities(status);
CREATE INDEX IF NOT EXISTS idx_activities_organization ON activities(organization_id);
CREATE INDEX IF NOT EXISTS idx_activities_created_by ON activities(created_by_user_id);
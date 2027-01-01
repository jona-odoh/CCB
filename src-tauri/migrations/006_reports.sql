-- Migration 006: Reports (no new tables needed, uses existing data)
-- This migration adds any report-specific indexes or settings if needed

PRAGMA foreign_keys = ON;

-- Reports are generated from existing tables, no new tables needed
-- We'll add indexes to improve report query performance if needed

-- Index for declaration date range queries in reports
CREATE INDEX IF NOT EXISTS idx_declarations_date_submitted ON declarations(date_submitted);

-- Index for organization compliance reports
CREATE INDEX IF NOT EXISTS idx_declarants_status_org ON declarants(status, organization_id);

-- Index for visit reports by date
CREATE INDEX IF NOT EXISTS idx_visits_date_org ON visits(visit_date, organization_id);

-- Index for activity reports by date
CREATE INDEX IF NOT EXISTS idx_activities_date_type ON activities(date, type);
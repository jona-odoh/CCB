-- Migration 010: Add is_dummy tracking flag for safe test data seeding & cleanup

ALTER TABLE organizations ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE declarants ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE declarations ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE visits ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE activities ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE verifications ADD COLUMN is_dummy INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN is_dummy INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_organizations_is_dummy ON organizations(is_dummy);
CREATE INDEX IF NOT EXISTS idx_declarants_is_dummy ON declarants(is_dummy);
CREATE INDEX IF NOT EXISTS idx_declarations_is_dummy ON declarations(is_dummy);
CREATE INDEX IF NOT EXISTS idx_visits_is_dummy ON visits(is_dummy);
CREATE INDEX IF NOT EXISTS idx_activities_is_dummy ON activities(is_dummy);
CREATE INDEX IF NOT EXISTS idx_verifications_is_dummy ON verifications(is_dummy);
CREATE INDEX IF NOT EXISTS idx_users_is_dummy ON users(is_dummy);

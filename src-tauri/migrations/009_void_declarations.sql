-- Migration 009: Void declaration support
-- Marks duplicate/erroneous declarations void while keeping reference_no permanently burned.

ALTER TABLE declarations ADD COLUMN is_void INTEGER DEFAULT 0;
ALTER TABLE declarations ADD COLUMN void_reason TEXT;
ALTER TABLE declarations ADD COLUMN voided_at TEXT;
ALTER TABLE declarations ADD COLUMN voided_by_user_id TEXT;
ALTER TABLE declarations ADD COLUMN voided_by_name TEXT;

CREATE INDEX IF NOT EXISTS idx_declarations_is_void ON declarations(is_void);

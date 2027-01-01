-- Migration 008: Add must_change_password column to users table
-- Uses DEFAULT 0 so existing non-admin users are not locked out, then flags default admin account.

ALTER TABLE users ADD COLUMN must_change_password INTEGER DEFAULT 0;

UPDATE users SET must_change_password = 1 WHERE username = 'admin';

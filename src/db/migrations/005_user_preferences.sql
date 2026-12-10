-- Idempotent migration: add user accessibility & timezone preferences (M2 Feature 14/15)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS keyboard_shortcuts_mode TEXT NOT NULL DEFAULT 'single_key'
    CHECK (keyboard_shortcuts_mode IN ('single_key', 'modifier_only', 'disabled')),
  ADD COLUMN IF NOT EXISTS time_zone TEXT NOT NULL DEFAULT 'UTC';

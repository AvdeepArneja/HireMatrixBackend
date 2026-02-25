-- Run this if you already have tests table without status column (e.g. from an earlier schema)
ALTER TABLE tests ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'draft';

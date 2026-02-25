-- Passing marks: percentage of total score required to pass (0-100). Default 75%.
ALTER TABLE tests ADD COLUMN IF NOT EXISTS passing_percentage INT NOT NULL DEFAULT 75;
UPDATE tests SET passing_percentage = 75 WHERE passing_percentage IS NULL;
COMMENT ON COLUMN tests.passing_percentage IS 'Candidate passes if (total_score / max_score * 100) >= this value.';

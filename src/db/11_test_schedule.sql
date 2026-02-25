-- Optional time window when the test link is accessible.
-- NULL = no schedule (link valid until invite expires).
ALTER TABLE tests ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMPTZ;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS scheduled_end_at TIMESTAMPTZ;
COMMENT ON COLUMN tests.scheduled_start_at IS 'If set, invite link is not accessible before this time (candidate sees countdown).';
COMMENT ON COLUMN tests.scheduled_end_at IS 'If set, invite link is not accessible after this time.';

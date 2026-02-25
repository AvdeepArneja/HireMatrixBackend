-- Option: timer for every question (test-level toggle + default time).
-- When enabled, candidate sees a per-question countdown and cannot switch until time is up.

ALTER TABLE tests
  ADD COLUMN IF NOT EXISTS per_question_timer_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS per_question_time_seconds INT;

COMMENT ON COLUMN tests.per_question_timer_enabled IS 'When true, each question has a time limit and candidate cannot switch until time is up.';
COMMENT ON COLUMN tests.per_question_time_seconds IS 'Default time per question in seconds when per_question_timer_enabled is true.';

-- Optional per-question override (if not set, use test default when timer enabled)
ALTER TABLE test_questions
  ADD COLUMN IF NOT EXISTS time_limit_seconds INT;

COMMENT ON COLUMN test_questions.time_limit_seconds IS 'Time limit in seconds for this question. Overrides test default when per_question_timer_enabled.';

-- Question types (CODING | MCQ) and MCQ options; test sections with per-section settings.

-- Questions: type and MCQ data
ALTER TABLE questions ADD COLUMN IF NOT EXISTS question_type VARCHAR(20) NOT NULL DEFAULT 'CODING';
ALTER TABLE questions ADD COLUMN IF NOT EXISTS mcq_options JSONB;
-- mcq_options format: { "choices": ["Option A", "Option B", ...], "correct_indices": [0] } for single/multiple correct

-- Test sections: each section can have its own duration and allow_return
CREATE TABLE IF NOT EXISTS test_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL DEFAULT 'Section',
  sort_order INT NOT NULL DEFAULT 0,
  duration_minutes INT,
  allow_return BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_test_sections_test_id ON test_sections(test_id);

-- Link test_questions to a section (nullable for backward compat)
ALTER TABLE test_questions ADD COLUMN IF NOT EXISTS section_id UUID REFERENCES test_sections(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_test_questions_section_id ON test_questions(section_id);

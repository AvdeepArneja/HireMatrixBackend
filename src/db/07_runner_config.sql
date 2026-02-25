-- LeetCode-style runner: method name, arg types, return type (for code injection driver)
ALTER TABLE questions ADD COLUMN IF NOT EXISTS runner_config JSONB;

COMMENT ON COLUMN questions.runner_config IS 'Optional: { "method": "solution", "argTypes": ["int[]", "int"], "returnType": "int[]" } for Java driver';

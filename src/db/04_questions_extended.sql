-- Optional fields for question creation flow: topic, est_time_mins, tags
ALTER TABLE questions ADD COLUMN IF NOT EXISTS topic VARCHAR(100);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS est_time_mins INT DEFAULT 30;
ALTER TABLE questions ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '[]';

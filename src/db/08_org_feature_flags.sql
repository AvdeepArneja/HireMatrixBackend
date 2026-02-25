-- Tenant feature flags (Super Admin controlled)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_fullscreen BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_tab_switch BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_webcam BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_disable_copy_paste BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_disable_extensions BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS feature_global_question_bank BOOLEAN NOT NULL DEFAULT true;

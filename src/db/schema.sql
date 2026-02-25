-- HireMatrix Database Schema
-- Multi-tenant: all tenant tables use org_id (except super_admins and global questions)

-- =============================================================================
-- MODULE 1: Identity & Multi-Tenancy
-- =============================================================================

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(100) UNIQUE NOT NULL,
  subscription_tier VARCHAR(50) NOT NULL DEFAULT 'standard',
  candidate_invite_limit INT NOT NULL DEFAULT 100,
  proctoring_enabled BOOLEAN NOT NULL DEFAULT true,
  branding_logo_url TEXT,
  branding_primary_color VARCHAR(7),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255),
  full_name VARCHAR(255),
  role VARCHAR(50) NOT NULL, -- 'org_admin' | 'recruiter' | 'interviewer'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(org_id, email)
);

CREATE INDEX idx_users_org_id ON users(org_id);
CREATE INDEX idx_users_email ON users(email);

CREATE TABLE super_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================================================
-- MODULE 2: Assessment & Question Bank
-- =============================================================================

CREATE TYPE question_owner_type AS ENUM ('SYSTEM', 'ORG');

CREATE TABLE questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES organizations(id) ON DELETE CASCADE, -- NULL for SYSTEM (global bank)
  owner_type question_owner_type NOT NULL,
  title VARCHAR(500) NOT NULL,
  description TEXT NOT NULL,
  difficulty VARCHAR(20) NOT NULL, -- 'easy' | 'medium' | 'hard'
  boilerplate_code JSONB, -- { "javascript": "...", "python": "..." }
  runner_config JSONB, -- LeetCode-style: { "method": "solution", "argTypes": ["int[]","int"], "returnType": "int[]" }
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT questions_org_check CHECK (
    (owner_type = 'SYSTEM' AND org_id IS NULL) OR
    (owner_type = 'ORG' AND org_id IS NOT NULL)
  )
);

CREATE INDEX idx_questions_org_id ON questions(org_id);
CREATE INDEX idx_questions_owner_type ON questions(owner_type);

CREATE TABLE test_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  input_text TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  is_hidden BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_test_cases_question_id ON test_cases(question_id);

CREATE TABLE tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  duration_minutes INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  allow_copy_paste BOOLEAN NOT NULL DEFAULT false,
  proctoring_tab_switch BOOLEAN NOT NULL DEFAULT true,
  proctoring_webcam BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tests_org_id ON tests(org_id);

CREATE TABLE test_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  sort_order INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(test_id, question_id)
);

CREATE INDEX idx_test_questions_test_id ON test_questions(test_id);

-- =============================================================================
-- MODULE 3: Candidate & Invitation Flow
-- =============================================================================

CREATE TYPE invite_status AS ENUM ('pending', 'started', 'submitted', 'expired');

CREATE TABLE test_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  candidate_email VARCHAR(255) NOT NULL,
  candidate_name VARCHAR(255),
  token_hash VARCHAR(64) NOT NULL UNIQUE, -- HMAC-signed token stored hashed
  status invite_status NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_test_invites_org_id ON test_invites(org_id);
CREATE INDEX idx_test_invites_token_hash ON test_invites(token_hash);
CREATE INDEX idx_test_invites_status ON test_invites(status);

CREATE TABLE submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id UUID NOT NULL REFERENCES test_invites(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  final_code TEXT,
  language VARCHAR(50) NOT NULL,
  total_score INT NOT NULL DEFAULT 0,
  max_score INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(invite_id, question_id)
);

CREATE INDEX idx_submissions_invite_id ON submissions(invite_id);

CREATE TABLE draft_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id UUID NOT NULL REFERENCES test_invites(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  language VARCHAR(50) NOT NULL DEFAULT 'javascript',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(invite_id, question_id)
);

CREATE INDEX idx_draft_answers_invite_id ON draft_answers(invite_id);

-- =============================================================================
-- MODULE 4: Performance & Integrity
-- =============================================================================

CREATE TABLE execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id UUID REFERENCES test_invites(id) ON DELETE SET NULL,
  question_id UUID REFERENCES questions(id) ON DELETE SET NULL,
  language VARCHAR(50) NOT NULL,
  runtime_ms INT,
  memory_mb NUMERIC(10, 2),
  sandbox_output TEXT,
  status VARCHAR(50) NOT NULL, -- 'success' | 'timeout' | 'memory' | 'error'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_execution_logs_invite_id ON execution_logs(invite_id);
CREATE INDEX idx_execution_logs_created_at ON execution_logs(created_at);

CREATE TABLE proctor_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id UUID NOT NULL REFERENCES test_invites(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL, -- 'tab_switch' | 'copy_paste' | 'webcam_snapshot'
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_proctor_logs_invite_id ON proctor_logs(invite_id);

-- =============================================================================
-- Audit (Super Admin)
-- =============================================================================

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type VARCHAR(20) NOT NULL, -- 'super_admin' | 'user'
  actor_id UUID,
  org_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(50),
  resource_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_org_id ON audit_logs(org_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at);

-- Seed default org for development (optional)
INSERT INTO organizations (id, name, slug) VALUES ('00000000-0000-0000-0000-000000000001', 'MountBlue', 'mountblue') ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug;

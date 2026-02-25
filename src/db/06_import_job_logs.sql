-- Failed jobs / import log for recruiter visibility (CSV import).

CREATE TABLE IF NOT EXISTS import_job_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  bullmq_job_id VARCHAR(255),
  file_name VARCHAR(255),
  status VARCHAR(20) NOT NULL DEFAULT 'processing',
  processed_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  failed_rows JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_job_logs_org_test ON import_job_logs(org_id, test_id);
CREATE INDEX IF NOT EXISTS idx_import_job_logs_bullmq ON import_job_logs(bullmq_job_id);

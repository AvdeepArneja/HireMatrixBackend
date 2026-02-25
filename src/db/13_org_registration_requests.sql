-- Organization registration requests (public submit, super admin approve/reject)
CREATE TABLE IF NOT EXISTS org_registration_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_name VARCHAR(255) NOT NULL,
  contact_name VARCHAR(255) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  contact_phone VARCHAR(255),
  message TEXT,
  plan_id VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES super_admins(id),
  created_org_id UUID REFERENCES organizations(id)
);

CREATE INDEX IF NOT EXISTS idx_org_reg_requests_status ON org_registration_requests(status);
CREATE INDEX IF NOT EXISTS idx_org_reg_requests_created ON org_registration_requests(created_at DESC);

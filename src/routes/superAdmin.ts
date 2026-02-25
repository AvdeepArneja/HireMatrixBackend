import { Router, type Request } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { requireAuth } from '../middleware/auth.js';
import { requireSuperAdmin } from '../middleware/tenant.js';
import pool from '../db/client.js';

function generateTemporaryPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  const bytes = crypto.randomBytes(10);
  for (let i = 0; i < 10; i++) s += chars[bytes[i]! % chars.length];
  return s;
}

const router = Router();

router.use(requireAuth, requireSuperAdmin);

type OrgRow = {
  id: string;
  name: string;
  slug: string;
  subscription_tier: string;
  candidate_invite_limit: number;
  proctoring_enabled: boolean;
  created_at: string;
  updated_at: string;
  feature_fullscreen?: boolean;
  feature_tab_switch?: boolean;
  feature_webcam?: boolean;
  feature_disable_copy_paste?: boolean;
  feature_disable_extensions?: boolean;
  feature_global_question_bank?: boolean;
};

// Tenant management: list all organizations (with feature flags)
// Run `npm run db:migrate:flags` in backend to add feature flag columns.
router.get('/organizations', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, slug, subscription_tier, candidate_invite_limit, proctoring_enabled, created_at, updated_at,
              COALESCE(feature_fullscreen, true) AS feature_fullscreen,
              COALESCE(feature_tab_switch, true) AS feature_tab_switch,
              COALESCE(feature_webcam, false) AS feature_webcam,
              COALESCE(feature_disable_copy_paste, true) AS feature_disable_copy_paste,
              COALESCE(feature_disable_extensions, false) AS feature_disable_extensions,
              COALESCE(feature_global_question_bank, true) AS feature_global_question_bank
       FROM organizations ORDER BY created_at DESC`
    );
    res.json((rows as OrgRow[]).map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      subscriptionTier: r.subscription_tier,
      candidateInviteLimit: r.candidate_invite_limit,
      proctoringEnabled: r.proctoring_enabled,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      features: {
        fullscreen: r.feature_fullscreen !== false,
        tabSwitch: r.feature_tab_switch !== false,
        webcam: r.feature_webcam === true,
        disableCopyPaste: r.feature_disable_copy_paste !== false,
        disableExtensions: r.feature_disable_extensions === true,
        globalQuestionBank: r.feature_global_question_bank !== false,
      },
    })));
  } catch (e) {
    res.status(500).json({ error: 'Failed to list organizations' });
  }
});

/** Update tenant feature flags (Super Admin only) */
router.patch('/organizations/:id/features', async (req, res) => {
  const { id } = req.params;
  const body = req.body ?? {};
  const updates: string[] = [];
  const values: unknown[] = [];
  let idx = 1;
  const flags = [
    'fullscreen',
    'tabSwitch',
    'webcam',
    'disableCopyPaste',
    'disableExtensions',
    'globalQuestionBank',
  ] as const;
  const colMap: Record<(typeof flags)[number], string> = {
    fullscreen: 'feature_fullscreen',
    tabSwitch: 'feature_tab_switch',
    webcam: 'feature_webcam',
    disableCopyPaste: 'feature_disable_copy_paste',
    disableExtensions: 'feature_disable_extensions',
    globalQuestionBank: 'feature_global_question_bank',
  };
  for (const key of flags) {
    if (typeof body[key] === 'boolean') {
      updates.push(`${colMap[key]} = $${idx}`);
      values.push(body[key]);
      idx += 1;
    }
  }
  if (updates.length === 0) {
    res.status(400).json({ error: 'At least one feature flag required (fullscreen, tabSwitch, webcam, disableCopyPaste, disableExtensions, globalQuestionBank)' });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      `UPDATE organizations SET ${updates.join(', ')}, updated_at = now() WHERE id = $${idx}`,
      [...values, id]
    );
    if (rowCount === 0) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to update features' });
  }
});

router.post('/organizations', (_req, res) => {
  res.json({ message: 'Create organization' });
});
router.patch('/organizations/:id/suspend', (_req, res) => {
  res.json({ message: 'Suspend organization' });
});
router.delete('/organizations/:id', (_req, res) => {
  res.json({ message: 'Delete organization' });
});

// Subscription control
router.patch('/organizations/:id/subscription', (_req, res) => {
  res.json({ message: 'Set candidate invite limits & feature flags' });
});

// Global question bank
router.get('/questions/global', (_req, res) => {
  res.json({ message: 'List master questions' });
});
router.post('/questions/global', (_req, res) => {
  res.json({ message: 'Create master question' });
});

// System health (Docker execution workers)
router.get('/health/execution', (_req, res) => {
  res.json({ message: 'CPU/RAM load of execution workers' });
});

// Audit logs
router.get('/audit-logs', (_req, res) => {
  res.json({ message: 'Platform-wide audit logs' });
});

// ---------------------------------------------------------------------------
// Organization registration requests (submit from public form, approve here)
// ---------------------------------------------------------------------------

type RegRequestRow = {
  id: string;
  organization_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  message: string | null;
  plan_id: string;
  status: string;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  approved_by: string | null;
  created_org_id: string | null;
};

router.get('/registration-requests', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, organization_name, contact_name, contact_email, contact_phone, message, plan_id, status,
              created_at, updated_at, approved_at, approved_by, created_org_id
       FROM org_registration_requests
       ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC`
    );
    res.json((rows as RegRequestRow[]).map((r) => ({
      id: r.id,
      organizationName: r.organization_name,
      contactName: r.contact_name,
      contactEmail: r.contact_email,
      contactPhone: r.contact_phone,
      message: r.message,
      planId: r.plan_id,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      approvedAt: r.approved_at,
      createdOrgId: r.created_org_id,
    })));
  } catch (e: unknown) {
    const err = e as { code?: string };
    if (err.code === '42P01') {
      console.warn('Table org_registration_requests missing. Run from backend: npm run db:migrate:reg-requests');
      return res.json([]);
    }
    res.status(500).json({ error: 'Failed to list registration requests' });
  }
});

function slugFromName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'org';
}

/** Plan defaults: invite limit + feature flags for new org */
function planDefaults(planId: string): {
  candidateInviteLimit: number;
  subscriptionTier: string;
  featureFullscreen: boolean;
  featureTabSwitch: boolean;
  featureWebcam: boolean;
  featureDisableCopyPaste: boolean;
  featureDisableExtensions: boolean;
  featureGlobalQuestionBank: boolean;
} {
  switch (planId) {
    case 'free':
      return {
        candidateInviteLimit: 20,
        subscriptionTier: 'free',
        featureFullscreen: true,
        featureTabSwitch: true,
        featureWebcam: false,
        featureDisableCopyPaste: true,
        featureDisableExtensions: false,
        featureGlobalQuestionBank: false,
      };
    case 'next':
      return {
        candidateInviteLimit: 20,
        subscriptionTier: 'next',
        featureFullscreen: true,
        featureTabSwitch: true,
        featureWebcam: false,
        featureDisableCopyPaste: true,
        featureDisableExtensions: false,
        featureGlobalQuestionBank: true,
      };
    case 'pro':
      return {
        candidateInviteLimit: 100,
        subscriptionTier: 'pro',
        featureFullscreen: true,
        featureTabSwitch: true,
        featureWebcam: false,
        featureDisableCopyPaste: true,
        featureDisableExtensions: false,
        featureGlobalQuestionBank: true,
      };
    case 'pro_max':
      return {
        candidateInviteLimit: 100,
        subscriptionTier: 'pro_max',
        featureFullscreen: true,
        featureTabSwitch: true,
        featureWebcam: true,
        featureDisableCopyPaste: true,
        featureDisableExtensions: true,
        featureGlobalQuestionBank: true,
      };
    default:
      return planDefaults('free');
  }
}

router.post('/registration-requests/:id/approve', async (req, res) => {
  const requestId = req.params.id;
  const userId = (req as Request).user?.id;
  if (!requestId) {
    res.status(400).json({ error: 'Request ID required' });
    return;
  }
  try {
    const { rows: reqRows } = await pool.query(
      `SELECT id, organization_name, contact_name, contact_email, plan_id, status
       FROM org_registration_requests WHERE id = $1`,
      [requestId]
    );
    if (reqRows.length === 0) {
      res.status(404).json({ error: 'Registration request not found' });
      return;
    }
    const reqRow = reqRows[0] as { id: string; organization_name: string; contact_name: string; contact_email: string; plan_id: string; status: string };
    if (reqRow.status !== 'pending') {
      res.status(400).json({ error: 'Request already processed' });
      return;
    }
    const baseSlug = slugFromName(reqRow.organization_name);
    let slug = baseSlug;
    let attempt = 0;
    for (;;) {
      const { rows: existing } = await pool.query(
        'SELECT id FROM organizations WHERE slug = $1',
        [slug]
      );
      if (existing.length === 0) break;
      attempt += 1;
      slug = `${baseSlug}-${attempt}`;
    }
    const def = planDefaults(reqRow.plan_id);
    const { rows: orgRows } = await pool.query(
      `INSERT INTO organizations (
        name, slug, subscription_tier, candidate_invite_limit,
        feature_fullscreen, feature_tab_switch, feature_webcam,
        feature_disable_copy_paste, feature_disable_extensions, feature_global_question_bank
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING id`,
      [
        reqRow.organization_name,
        slug,
        def.subscriptionTier,
        def.candidateInviteLimit,
        def.featureFullscreen,
        def.featureTabSwitch,
        def.featureWebcam,
        def.featureDisableCopyPaste,
        def.featureDisableExtensions,
        def.featureGlobalQuestionBank,
      ]
    );
    const orgId = (orgRows[0] as { id: string }).id;
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    const contactEmail = reqRow.contact_email.trim().toLowerCase();
    const contactName = reqRow.contact_name.trim() || null;
    await pool.query(
      `INSERT INTO users (org_id, email, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, 'org_admin')
       ON CONFLICT (org_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, full_name = EXCLUDED.full_name, updated_at = now()`,
      [orgId, contactEmail, passwordHash, contactName]
    );
    await pool.query(
      `UPDATE org_registration_requests
       SET status = 'approved', updated_at = now(), approved_at = now(), approved_by = $1, created_org_id = $2
       WHERE id = $3`,
      [userId || null, orgId, requestId]
    );
    res.json({
      ok: true,
      orgId,
      slug,
      credentials: {
        email: reqRow.contact_email.trim(),
        temporaryPassword,
      },
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to approve request' });
  }
});

router.post('/registration-requests/:id/reject', async (req, res) => {
  const requestId = req.params.id;
  if (!requestId) {
    res.status(400).json({ error: 'Request ID required' });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      `UPDATE org_registration_requests SET status = 'rejected', updated_at = now() WHERE id = $1 AND status = 'pending'`,
      [requestId]
    );
    if (rowCount === 0) {
      res.status(404).json({ error: 'Request not found or already processed' });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to reject request' });
  }
});

export default router;

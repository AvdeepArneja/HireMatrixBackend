import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireSuperAdmin } from '../middleware/tenant.js';
import pool from '../db/client.js';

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

export default router;

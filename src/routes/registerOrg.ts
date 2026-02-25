/**
 * Public API: submit organization registration request (no auth).
 */
import { Router } from 'express';
import pool from '../db/client.js';

const router = Router();

const VALID_PLANS = ['free', 'next', 'pro', 'pro_max'];

router.post('/', async (req, res) => {
  const body = req.body ?? {};
  const organizationName = typeof body.organizationName === 'string' ? body.organizationName.trim() : '';
  const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
  const contactEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim() : '';
  const contactPhone = typeof body.contactPhone === 'string' ? body.contactPhone.trim() : null;
  const message = typeof body.message === 'string' ? body.message.trim() || null : null;
  const planId = typeof body.planId === 'string' ? body.planId.toLowerCase() : '';

  if (!organizationName || !contactName || !contactEmail) {
    res.status(400).json({ error: 'organizationName, contactName, and contactEmail are required' });
    return;
  }
  if (!VALID_PLANS.includes(planId)) {
    res.status(400).json({ error: 'planId must be one of: free, next, pro, pro_max' });
    return;
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO org_registration_requests
       (organization_name, contact_name, contact_email, contact_phone, message, plan_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING id, organization_name, contact_email, plan_id, status, created_at`,
      [organizationName, contactName, contactEmail, contactPhone || null, message, planId]
    );
    const r = rows[0];
    res.status(201).json({
      id: r.id,
      organizationName: r.organization_name,
      contactEmail: r.contact_email,
      planId: r.plan_id,
      status: r.status,
      createdAt: r.created_at,
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to submit registration request' });
  }
});

export default router;

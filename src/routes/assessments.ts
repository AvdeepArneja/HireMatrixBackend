import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireOrgTenant } from '../middleware/tenant.js';

const router = Router();

// Org-scoped: list/create questions and tests
router.get('/questions', requireAuth, requireOrgTenant, (_req, res) => {
  res.json({ message: 'List questions (global + org private)' });
});
router.post('/questions', requireAuth, requireOrgTenant, (_req, res) => {
  res.json({ message: 'Create private question' });
});
router.get('/questions/:id', requireAuth, requireOrgTenant, (_req, res) => {
  res.json({ message: 'Get question with test cases (hidden only for grading)' });
});

export default router;

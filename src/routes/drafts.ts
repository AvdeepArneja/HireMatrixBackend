import { Router } from 'express';
import { z } from 'zod';
import { saveDraftToRedis, persistDraftToPostgres } from '../services/draftSave.js';

const router = Router();

const patchDraftSchema = z.object({
  questionId: z.string().uuid(),
  code: z.string(),
  language: z.string().max(50).default('javascript'),
});

/**
 * Level 2 (Sync): Candidate PATCH after debounce. Saves to Redis.
 * Level 3 runs in background worker (persist Redis → PostgreSQL every 1–2 min or on question switch).
 */
router.patch('/:inviteId/draft', async (req, res) => {
  const { inviteId } = req.params;
  const parsed = patchDraftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid body', details: parsed.error.flatten() });
    return;
  }
  try {
    await saveDraftToRedis(inviteId, parsed.data.questionId, parsed.data.code, parsed.data.language);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to save draft' });
  }
});

/**
 * Optional: trigger Level 3 persist for one invite (e.g. on question switch).
 */
router.post('/:inviteId/draft/persist', async (req, res) => {
  const { inviteId } = req.params;
  try {
    await persistDraftToPostgres(inviteId);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to persist draft' });
  }
});

export default router;

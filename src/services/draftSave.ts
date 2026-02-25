import { getRedis, draftKey, draftKeysForInvite } from './redis.js';
import pool from '../db/client.js';

const DRAFT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Level 2: Save draft to Redis (debounced from frontend).
 */
export async function saveDraftToRedis(
  inviteId: string,
  questionId: string,
  code: string,
  language: string
): Promise<void> {
  const redis = getRedis();
  const key = draftKey(inviteId, questionId);
  const value = JSON.stringify({
    code,
    language,
    updatedAt: new Date().toISOString(),
  });
  await redis.setex(key, DRAFT_TTL_SECONDS, value);
}

/**
 * Level 3: Move drafts from Redis into draft_answers (PostgreSQL).
 * Call every 1–2 min via BullMQ or on question switch.
 */
export async function persistDraftToPostgres(inviteId: string): Promise<void> {
  const redis = getRedis();
  const keys = await redis.keys(draftKeysForInvite(inviteId));
  const client = await pool.connect();
  try {
    for (const key of keys) {
      const raw = await redis.get(key);
      if (!raw) continue;
      const match = key.match(/^draft:([^:]+):([^:]+)$/);
      if (!match) continue;
      const [, invId, questionId] = match;
      const { code, language } = JSON.parse(raw) as { code: string; language: string };
      await client.query(
        `INSERT INTO draft_answers (invite_id, question_id, code, language, updated_at)
         VALUES ($1::uuid, $2::uuid, $3, $4, now())
         ON CONFLICT (invite_id, question_id)
         DO UPDATE SET code = $3, language = $4, updated_at = now()`,
        [invId, questionId, code, language]
      );
    }
  } finally {
    client.release();
  }
}

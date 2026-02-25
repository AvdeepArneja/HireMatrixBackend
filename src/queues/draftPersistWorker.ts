import { Worker } from 'bullmq';
import { config } from '../config.js';
import { persistDraftToPostgres } from '../services/draftSave.js';

const connection = {
  host: new URL(config.redis.url).hostname,
  port: Number(new URL(config.redis.url).port) || 6379,
};

/**
 * Level 3 background worker: persist Redis drafts to PostgreSQL every 1–2 min.
 */
export function startDraftPersistWorker(): Worker {
  const worker = new Worker(
    'draft-persist',
    async (job) => {
      const { inviteId } = job.data as { inviteId: string };
      await persistDraftToPostgres(inviteId);
    },
    {
      connection,
      concurrency: 5,
    }
  );
  worker.on('failed', (job, err) => {
    console.error('Draft persist job failed', job?.id, err);
  });
  return worker;
}

import { Queue } from 'bullmq';
import { config } from '../config.js';

const connection = {
  host: new URL(config.redis.url).hostname,
  port: Number(new URL(config.redis.url).port) || 6379,
};

export const emailQueue = new Queue('email', {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 1000 },
  },
});

/** Add job to send magic link email (Resend/Brevo). */
export async function enqueueMagicLink(to: string, inviteToken: string, testName: string): Promise<void> {
  await emailQueue.add(
    'magic-link',
    { to, inviteToken, testName },
    { jobId: `magic-${to}-${Date.now()}` }
  );
}

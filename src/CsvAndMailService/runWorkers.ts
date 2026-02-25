/**
 * Start the candidate-import and mail-delivery workers.
 * Run: npm run worker:csv (from backend/)
 * Requires: Redis running (docker compose up -d or brew services start redis)
 */
import 'dotenv/config';
import { connection } from './queues/connection.js';

async function main() {
  const timeout = (ms: number) =>
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Connection timeout')), ms));
  try {
    await Promise.race([connection.ping(), timeout(4000)]);
  } catch {
    console.error('Redis is not running. Start it first:');
    console.error('  docker compose up -d   # from project root');
    console.error('  or: brew services start redis');
    process.exit(1);
  }

  await import('./workers/invitationWorker.js');
  await import('./queues/mailQueue.js');

  console.log('Workers started. candidate-import-queue and mail-delivery-queue are listening.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

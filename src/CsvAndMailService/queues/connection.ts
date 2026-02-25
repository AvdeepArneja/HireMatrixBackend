import { Redis } from 'ioredis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  retryStrategy(times) {
    if (times === 1) {
      console.error(
        '[Redis] Cannot connect to Redis at ' + redisUrl + '. Start Redis first:\n' +
        '  • Docker: docker compose up -d (from project root)\n' +
        '  • macOS: brew services start redis\n' +
        '  • Or: redis-server'
      );
    }
    return Math.min(times * 500, 5000);
  },
});

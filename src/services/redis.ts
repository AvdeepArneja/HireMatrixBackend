import { Redis } from 'ioredis';
import { config } from '../config.js';

let client: Redis | null = null;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(config.redis.url, { maxRetriesPerRequest: null });
  }
  return client;
}

/** Key for draft: draft:{inviteId}:{questionId} → JSON { code, language, updatedAt } */
export function draftKey(inviteId: string, questionId: string): string {
  return `draft:${inviteId}:${questionId}`;
}

/** Get all draft keys for an invite (for Level 3 persist). */
export function draftKeysForInvite(inviteId: string): string {
  return `draft:${inviteId}:*`;
}

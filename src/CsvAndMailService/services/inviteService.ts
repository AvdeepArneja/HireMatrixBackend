import crypto from 'crypto';
import pool from '../../db/client.js';
import { connection as redis } from '../queues/connection.js';

const OTP_TTL_SECONDS = 600; // 10 minutes
const OTP_PREFIX = 'invite_otp:';

export interface CreateInviteResult {
  token: string;
  attemptUrl: string;
  otp: string;
}

/**
 * Create a test_invite row and return the attempt URL + OTP.
 * Stores OTP in Redis for verification on the test page.
 */
export async function createInviteAndGetLink(params: {
  testId: string;
  orgId: string;
  email: string;
  name: string | null;
  expiresAt: Date;
  baseUrl: string;
}): Promise<CreateInviteResult> {
  const { testId, orgId, email, name, expiresAt, baseUrl } = params;
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const otp = String(Math.floor(100000 + Math.random() * 900000)); // 6-digit

  await pool.query(
    `INSERT INTO test_invites (org_id, test_id, candidate_email, candidate_name, token_hash, status, expires_at)
     VALUES ($1, $2, $3, $4, $5, 'pending', $6)`,
    [orgId, testId, email.toLowerCase(), name || null, tokenHash, expiresAt]
  );

  await redis.setex(`${OTP_PREFIX}${token}`, OTP_TTL_SECONDS, otp);

  const attemptUrl = `${baseUrl.replace(/\/$/, '')}/attempt/${token}`;
  return { token, attemptUrl, otp };
}

/** Verify OTP for an invite token (for use on test page). */
export async function verifyOtp(token: string, otp: string): Promise<boolean> {
  const key = `${OTP_PREFIX}${token}`;
  const stored = await redis.get(key);
  if (!stored) return false;
  const ok = stored === otp;
  if (ok) await redis.del(key);
  return ok;
}

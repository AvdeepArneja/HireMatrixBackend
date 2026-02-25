import crypto from 'crypto';

const TOKEN_PREFIX = 'sa_';
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Buffer {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64');
}

export function createSuperAdminToken(payload: { id: string; email: string }, secret: string): string {
  const exp = Date.now() + TTL_MS;
  const payloadStr = JSON.stringify({ ...payload, type: 'super_admin', exp });
  const payloadB64 = base64UrlEncode(Buffer.from(payloadStr, 'utf8'));
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  return TOKEN_PREFIX + payloadB64 + '.' + sig;
}

export function verifySuperAdminToken(token: string, secret: string): { id: string; email: string } | null {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const rest = token.slice(TOKEN_PREFIX.length);
  const dot = rest.indexOf('.');
  if (dot === -1) return null;
  const payloadB64 = rest.slice(0, dot);
  const sig = rest.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
  if (sig !== expectedSig) return null;
  try {
    const payloadStr = base64UrlDecode(payloadB64).toString('utf8');
    const payload = JSON.parse(payloadStr) as { id: string; email: string; type: string; exp: number };
    if (payload.type !== 'super_admin' || payload.exp < Date.now()) return null;
    return { id: payload.id, email: payload.email };
  } catch {
    return null;
  }
}

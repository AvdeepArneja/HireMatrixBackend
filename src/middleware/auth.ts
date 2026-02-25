import type { Request, Response, NextFunction } from 'express';
import { config } from '../config.js';
import { verifySuperAdminToken } from '../auth/superAdminToken.js';

export interface AuthUser {
  id: string;
  email: string;
  orgId?: string;
  role?: string;
  isSuperAdmin?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Validate token and set req.user.
 * Super-admin token (prefix sa_) is verified and sets isSuperAdmin: true.
 * Other tokens use placeholder org user for dev.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? req.cookies?.session;
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const superAdmin = verifySuperAdminToken(token, config.authSecret);
  if (superAdmin) {
    (req as Request).user = {
      id: superAdmin.id,
      email: superAdmin.email,
      isSuperAdmin: true,
    };
    return next();
  }
  // Dev placeholder for org routes
  (req as Request).user = {
    id: 'placeholder-user-id',
    email: 'admin@example.com',
    orgId: '00000000-0000-0000-0000-000000000001',
    role: 'org_admin',
    isSuperAdmin: false,
  };
  next();
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? req.cookies?.session;
  if (token) {
    const superAdmin = verifySuperAdminToken(token, config.authSecret);
    if (superAdmin) {
      (req as Request).user = { id: superAdmin.id, email: superAdmin.email, isSuperAdmin: true };
    } else {
      (req as Request).user = {
        id: 'placeholder-user-id',
        email: 'admin@example.com',
        orgId: '00000000-0000-0000-0000-000000000001',
        role: 'org_admin',
        isSuperAdmin: false,
      };
    }
  }
  next();
}

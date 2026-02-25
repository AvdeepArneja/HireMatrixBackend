import type { Request, Response, NextFunction } from 'express';

/**
 * "God's Eye" multi-tenancy: attach org_id to request and enforce isolation.
 * All tenant-scoped queries must use res.locals.orgId.
 */
export interface TenantContext {
  orgId: string;
  userId?: string;
  role?: string;
}

export function requireOrgTenant(req: Request, res: Response, next: NextFunction): void {
  const orgId = req.user?.orgId ?? req.headers['x-org-id'];
  if (!orgId || typeof orgId !== 'string') {
    res.status(403).json({ error: 'Organization context required' });
    return;
  }
  res.locals.orgId = orgId;
  res.locals.tenant = { orgId, userId: req.user?.id, role: req.user?.role } as TenantContext;
  next();
}

/**
 * Super Admin only: no org_id restriction.
 */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.isSuperAdmin !== true) {
    res.status(403).json({ error: 'Super Admin access required' });
    return;
  }
  next();
}

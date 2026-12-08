import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../../../shared/src/index.js';
import type { AuthService, AuthenticatedUser } from '../services/auth/authService.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function createRequireAuth(authService: AuthService) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }

    try {
      req.user = await authService.verifySessionToken(token);
      next();
    } catch {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session' },
      });
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions for this resource' },
      });
      return;
    }

    next();
  };
}

export function requireOfficerDashboardAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (req.user?.role === 'officer') {
    next();
    return;
  }
  const demoReadOnlyRequest =
    req.user?.demo === true &&
    ((req.method === 'GET' && req.path === '/demo-cohort') ||
      (req.method === 'POST' && req.path === '/analyze-csv'));
  if (demoReadOnlyRequest) {
    next();
    return;
  }
  res.status(403).json({
    error: { code: 'FORBIDDEN', message: 'Insufficient permissions for this resource' },
  });
}

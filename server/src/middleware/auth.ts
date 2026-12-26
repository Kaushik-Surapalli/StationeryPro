import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/prisma';

export const ALL_PERMISSIONS = [
  'dashboard',
  'pos',
  'products',
  'categories',
  'inventory',
  'transactions',
  'payments',
  'customers',
  'credit',
  'suppliers',
  'purchases',
  'expenses',
  'reports',
  'notifications',
  'settings',
  'users',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'CASHIER';
  permissions: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      rawBody?: Buffer;
    }
  }
}

export function signToken(user: { id: string; role: string; email: string }): string {
  return jwt.sign({ sub: user.id, role: user.role, email: user.email }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please log in.' });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    const payload = jwt.verify(token, env.jwtSecret) as { sub: string };
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, name: true, email: true, role: true, permissions: true, isActive: true },
    });

    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Account is inactive or no longer exists.' });
      return;
    }

    let perms: string[] = [];
    try {
      perms = user.role === 'OWNER' ? [...ALL_PERMISSIONS] : JSON.parse(user.permissions || '[]');
    } catch {
      perms = [];
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as 'OWNER' | 'CASHIER',
      permissions: perms,
    };

    next();
  } catch (err: any) {
    if (err?.name === 'TokenExpiredError') {
      res.status(401).json({ error: 'Session expired. Please log in again.' });
      return;
    }
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'OWNER') {
    res.status(403).json({ error: 'Owner permission required for this action.' });
    return;
  }
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'OWNER' || req.user.permissions.includes(permission)) {
      next();
      return;
    }
    res.status(403).json({ error: `Access denied. Missing '${permission}' permission.` });
  };
}

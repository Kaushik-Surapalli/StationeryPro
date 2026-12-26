import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { ALL_PERMISSIONS, authenticate, requireOwner } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { logAudit } from '../utils/audit';

const router = Router();

const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  phone: z.string().max(25).optional().nullable(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['OWNER', 'CASHIER']).default('CASHIER'),
  permissions: z.array(z.string()).default(['dashboard', 'pos', 'transactions', 'payments', 'customers', 'notifications']),
});

const updateUserSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  phone: z.string().max(25).optional().nullable(),
  role: z.enum(['OWNER', 'CASHIER']).optional(),
  permissions: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

router.get('/', authenticate, requireOwner, async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        permissions: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    res.json({
      allPermissions: ALL_PERMISSIONS,
      users: users.map((u) => ({
        ...u,
        permissions: u.role === 'OWNER' ? [...ALL_PERMISSIONS] : JSON.parse(u.permissions || '[]'),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', authenticate, requireOwner, async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requireOwner, validateBody(createUserSchema), async (req, res, next) => {
  try {
    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const filteredPerms = req.body.permissions.filter((p: string) =>
      (ALL_PERMISSIONS as readonly string[]).includes(p)
    );

    const user = await prisma.user.create({
      data: {
        name: req.body.name.trim(),
        email: req.body.email.toLowerCase().trim(),
        phone: req.body.phone || null,
        passwordHash,
        role: req.body.role,
        permissions: JSON.stringify(req.body.role === 'OWNER' ? ALL_PERMISSIONS : filteredPerms),
      },
      select: { id: true, name: true, email: true, phone: true, role: true, permissions: true, isActive: true },
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'USER_CREATED',
      entityType: 'USER',
      entityId: user.id,
      details: { email: user.email, role: user.role },
    });

    res.status(201).json({
      user: { ...user, permissions: JSON.parse(user.permissions || '[]') },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', authenticate, requireOwner, validateBody(updateUserSchema), async (req, res, next) => {
  try {
    if (req.params.id === req.user!.id && req.body.isActive === false) {
      throw new AppError(400, 'You cannot deactivate your own account.');
    }

    const data: any = {};
    if (req.body.name !== undefined) data.name = req.body.name.trim();
    if (req.body.phone !== undefined) data.phone = req.body.phone || null;
    if (req.body.role !== undefined) data.role = req.body.role;
    if (req.body.isActive !== undefined) data.isActive = req.body.isActive;
    if (req.body.permissions !== undefined) {
      const filteredPerms = req.body.permissions.filter((p: string) =>
        (ALL_PERMISSIONS as readonly string[]).includes(p)
      );
      data.permissions = JSON.stringify(filteredPerms);
    }
    if (req.body.password) {
      data.passwordHash = await bcrypt.hash(req.body.password, 10);
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data,
      select: { id: true, name: true, email: true, phone: true, role: true, permissions: true, isActive: true },
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'USER_UPDATED',
      entityType: 'USER',
      entityId: user.id,
      details: { fields: Object.keys(req.body).filter((k) => k !== 'password') },
    });

    res.json({
      user: {
        ...user,
        permissions: user.role === 'OWNER' ? [...ALL_PERMISSIONS] : JSON.parse(user.permissions || '[]'),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;

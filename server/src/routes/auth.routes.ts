import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { ALL_PERMISSIONS, authenticate, signToken } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { logAudit } from '../utils/audit';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !user.isActive) {
      throw new AppError(401, 'Invalid email or password.');
    }

    const match = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!match) {
      throw new AppError(401, 'Invalid email or password.');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    let perms: string[] = [];
    try {
      perms = user.role === 'OWNER' ? [...ALL_PERMISSIONS] : JSON.parse(user.permissions || '[]');
    } catch {
      perms = [];
    }

    const token = signToken({ id: user.id, role: user.role, email: user.email });

    await logAudit({
      userId: user.id,
      userName: user.name,
      action: 'USER_LOGIN',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        permissions: perms,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, phone: true, role: true, permissions: true, lastLoginAt: true },
    });
    if (!user) throw new AppError(404, 'User not found');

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

router.post('/logout', authenticate, async (req, res) => {
  await logAudit({
    userId: req.user!.id,
    userName: req.user!.name,
    action: 'USER_LOGOUT',
    entityType: 'USER',
    entityId: req.user!.id,
    ipAddress: req.ip,
  });
  res.json({ message: 'Logged out successfully.' });
});

router.post('/change-password', authenticate, validateBody(changePasswordSchema), async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new AppError(404, 'User not found');

    const match = await bcrypt.compare(req.body.currentPassword, user.passwordHash);
    if (!match) throw new AppError(400, 'Current password is incorrect.');

    const passwordHash = await bcrypt.hash(req.body.newPassword, 10);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

    await logAudit({
      userId: user.id,
      userName: user.name,
      action: 'PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

// Password reset request (creates hashed token; in dev/sandbox returns preview token)
router.post('/forgot-password', validateBody(forgotSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !user.isActive) {
      // Do not reveal account existence
      res.json({ message: 'If an active account matches that email, a reset token has been generated.' });
      return;
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    await logAudit({
      userId: user.id,
      userName: user.name,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      message: 'Password reset token generated (valid for 30 minutes). Configure SMTP in production to email this link.',
      ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', validateBody(resetSchema), async (req, res, next) => {
  try {
    const tokenHash = crypto.createHash('sha256').update(req.body.token).digest('hex');
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError(400, 'Invalid or expired password reset token.');
    }

    const passwordHash = await bcrypt.hash(req.body.newPassword, 10);

    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    ]);

    await logAudit({
      userId: record.userId,
      userName: record.user.name,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'USER',
      entityId: record.userId,
      ipAddress: req.ip,
    });

    res.json({ message: 'Password has been reset. You can now log in.' });
  } catch (err) {
    next(err);
  }
});

export default router;

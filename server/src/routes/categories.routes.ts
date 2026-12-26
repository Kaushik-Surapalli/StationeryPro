import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { logAudit } from '../utils/audit';

const router = Router();

const categorySchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(250).optional().nullable(),
  color: z.string().max(20).optional(),
  isActive: z.boolean().optional(),
});

router.get('/', authenticate, async (_req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { products: { where: { isArchived: false } } } },
      },
    });
    res.json({
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        color: c.color,
        isActive: c.isActive,
        productCount: c._count.products,
        createdAt: c.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('categories'), validateBody(categorySchema), async (req, res, next) => {
  try {
    const cat = await prisma.category.create({
      data: {
        name: req.body.name.trim(),
        description: req.body.description || null,
        color: req.body.color || '#4f46e5',
        isActive: req.body.isActive ?? true,
      },
    });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CATEGORY_CREATED',
      entityType: 'CATEGORY',
      entityId: cat.id,
      details: { name: cat.name },
    });
    res.status(201).json({ category: cat });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', authenticate, requirePermission('categories'), validateBody(categorySchema.partial()), async (req, res, next) => {
  try {
    const cat = await prisma.category.update({
      where: { id: req.params.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name.trim() } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
        ...(req.body.color !== undefined ? { color: req.body.color } : {}),
        ...(req.body.isActive !== undefined ? { isActive: req.body.isActive } : {}),
      },
    });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CATEGORY_UPDATED',
      entityType: 'CATEGORY',
      entityId: cat.id,
      details: req.body,
    });
    res.json({ category: cat });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, requirePermission('categories'), async (req, res, next) => {
  try {
    const count = await prisma.product.count({ where: { categoryId: req.params.id } });
    if (count > 0) {
      throw new AppError(400, `Cannot delete category with ${count} linked product(s). Reassign or archive them first.`);
    }
    await prisma.category.delete({ where: { id: req.params.id } });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CATEGORY_DELETED',
      entityType: 'CATEGORY',
      entityId: req.params.id,
    });
    res.json({ message: 'Category deleted.' });
  } catch (err) {
    next(err);
  }
});

export default router;

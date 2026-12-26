import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { fromPaise, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';

const router = Router();

const expenseSchema = z.object({
  category: z.enum(['RENT', 'ELECTRICITY', 'SALARIES', 'TRANSPORTATION', 'PACKAGING', 'MAINTENANCE', 'OTHER']),
  amount: z.number().positive('Expense amount must be positive'),
  date: z.string().min(4),
  description: z.string().min(2).max(250),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']).default('CASH'),
  receiptUrl: z.string().max(400).optional().nullable(),
});

router.get('/', authenticate, requirePermission('expenses'), async (req, res, next) => {
  try {
    const category = String(req.query.category || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();

    const where: any = {};
    if (category) where.category = category;
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        where.date.lte = end;
      }
    }

    const expenses = await prisma.expense.findMany({
      where,
      orderBy: { date: 'desc' },
      include: { createdBy: { select: { name: true } } },
    });

    const totalPaise = expenses.reduce((sum, e) => sum + e.amountPaise, 0);
    const byCategory: Record<string, number> = {};
    for (const e of expenses) {
      byCategory[e.category] = (byCategory[e.category] || 0) + fromPaise(e.amountPaise);
    }

    res.json({
      total: fromPaise(totalPaise),
      byCategory,
      expenses: expenses.map((e) => ({
        id: e.id,
        category: e.category,
        amount: fromPaise(e.amountPaise),
        date: e.date,
        description: e.description,
        paymentMethod: e.paymentMethod,
        receiptUrl: e.receiptUrl,
        createdByName: e.createdBy.name,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('expenses'), validateBody(expenseSchema), async (req, res, next) => {
  try {
    const expense = await prisma.expense.create({
      data: {
        category: req.body.category,
        amountPaise: toPaise(req.body.amount),
        date: new Date(req.body.date),
        description: req.body.description.trim(),
        paymentMethod: req.body.paymentMethod,
        receiptUrl: req.body.receiptUrl || null,
        createdById: req.user!.id,
      },
    });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'EXPENSE_CREATED',
      entityType: 'EXPENSE',
      entityId: expense.id,
      details: { category: expense.category, amount: req.body.amount },
    });
    res.status(201).json({ expense: { ...expense, amount: fromPaise(expense.amountPaise) } });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, requirePermission('expenses'), async (req, res, next) => {
  try {
    await prisma.expense.delete({ where: { id: req.params.id } });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'EXPENSE_DELETED',
      entityType: 'EXPENSE',
      entityId: req.params.id,
    });
    res.json({ message: 'Expense deleted.' });
  } catch (err) {
    next(err);
  }
});

export default router;

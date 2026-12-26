import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requireOwner, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { fromPaise, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';

const router = Router();

const customerSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(8).max(20),
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: z.string().max(300).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  creditAuthorized: z.boolean().optional(),
  creditLimit: z.number().min(0).optional(),
  notes: z.string().max(300).optional().nullable(),
});

const repaymentSchema = z.object({
  amount: z.number().positive('Repayment amount must be greater than ₹0'),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});

router.get('/', authenticate, requirePermission('customers'), async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const creditOnly = req.query.creditOnly === 'true';

    const where: any = { isActive: true };
    if (creditOnly) where.creditBalancePaise = { gt: 0 };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const customers = await prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        sales: {
          where: { status: { not: 'CANCELLED' } },
          select: { totalPaise: true },
        },
        creditTransactions: {
          where: { type: 'CREDIT_SALE' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { dueDate: true },
        },
      },
    });

    res.json({
      customers: customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        gstin: c.gstin,
        creditAuthorized: c.creditAuthorized,
        creditLimit: fromPaise(c.creditLimitPaise),
        creditBalance: fromPaise(c.creditBalancePaise),
        totalPurchases: fromPaise(c.sales.reduce((s, sale) => s + sale.totalPaise, 0)),
        invoiceCount: c.sales.length,
        latestDueDate: c.creditTransactions[0]?.dueDate || null,
        notes: c.notes,
        createdAt: c.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, requirePermission('customers'), async (req, res, next) => {
  try {
    const c = await prisma.customer.findUnique({
      where: { id: req.params.id },
      include: {
        sales: {
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        },
        creditTransactions: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { name: true } }, sale: { select: { invoiceNumber: true } } },
        },
      },
    });
    if (!c) throw new AppError(404, 'Customer not found.');

    res.json({
      customer: {
        id: c.id,
        name: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        gstin: c.gstin,
        creditAuthorized: c.creditAuthorized,
        creditLimit: fromPaise(c.creditLimitPaise),
        creditBalance: fromPaise(c.creditBalancePaise),
        notes: c.notes,
        totalPurchases: fromPaise(
          c.sales.filter((s) => s.status !== 'CANCELLED').reduce((sum, s) => sum + s.totalPaise, 0)
        ),
        sales: c.sales.map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          total: fromPaise(s.totalPaise),
          paid: fromPaise(s.paidPaise),
          credit: fromPaise(s.creditPaise),
          paymentMethod: s.paymentMethod,
          paymentStatus: s.paymentStatus,
          status: s.status,
          createdAt: s.createdAt,
        })),
        creditTransactions: c.creditTransactions.map((t) => ({
          id: t.id,
          type: t.type,
          amount: fromPaise(t.amountPaise),
          balanceAfter: fromPaise(t.balanceAfterPaise),
          paymentMethod: t.paymentMethod,
          dueDate: t.dueDate,
          reference: t.reference,
          notes: t.notes,
          invoiceNumber: t.sale?.invoiceNumber || null,
          userName: t.user.name,
          createdAt: t.createdAt,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('customers'), validateBody(customerSchema), async (req, res, next) => {
  try {
    // Only OWNER can authorize credit or set credit limits
    const isOwner = req.user!.role === 'OWNER';
    const customer = await prisma.customer.create({
      data: {
        name: req.body.name.trim(),
        phone: req.body.phone.trim(),
        email: req.body.email || null,
        address: req.body.address || null,
        gstin: req.body.gstin?.trim().toUpperCase() || null,
        creditAuthorized: isOwner ? Boolean(req.body.creditAuthorized) : false,
        creditLimitPaise: isOwner ? toPaise(req.body.creditLimit || 0) : 0,
        notes: req.body.notes || null,
      },
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CUSTOMER_CREATED',
      entityType: 'CUSTOMER',
      entityId: customer.id,
      details: { name: customer.name, creditAuthorized: customer.creditAuthorized },
    });

    res.status(201).json({
      customer: {
        ...customer,
        creditLimit: fromPaise(customer.creditLimitPaise),
        creditBalance: fromPaise(customer.creditBalancePaise),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', authenticate, requirePermission('customers'), validateBody(customerSchema.partial()), async (req, res, next) => {
  try {
    const isOwner = req.user!.role === 'OWNER';
    const data: any = {};
    if (req.body.name !== undefined) data.name = req.body.name.trim();
    if (req.body.phone !== undefined) data.phone = req.body.phone.trim();
    if (req.body.email !== undefined) data.email = req.body.email || null;
    if (req.body.address !== undefined) data.address = req.body.address || null;
    if (req.body.gstin !== undefined) data.gstin = req.body.gstin?.trim().toUpperCase() || null;
    if (req.body.notes !== undefined) data.notes = req.body.notes || null;

    if (isOwner) {
      if (req.body.creditAuthorized !== undefined) data.creditAuthorized = req.body.creditAuthorized;
      if (req.body.creditLimit !== undefined) data.creditLimitPaise = toPaise(req.body.creditLimit);
    }

    const customer = await prisma.customer.update({ where: { id: req.params.id }, data });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CUSTOMER_UPDATED',
      entityType: 'CUSTOMER',
      entityId: customer.id,
      details: data,
    });

    res.json({
      customer: {
        ...customer,
        creditLimit: fromPaise(customer.creditLimitPaise),
        creditBalance: fromPaise(customer.creditBalancePaise),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Record credit repayment (partial or full)
router.post('/:id/repay', authenticate, requirePermission('credit'), validateBody(repaymentSchema), async (req, res, next) => {
  try {
    const amountPaise = toPaise(req.body.amount);

    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: req.params.id } });
      if (!customer) throw new AppError(404, 'Customer not found.');
      if (customer.creditBalancePaise <= 0) {
        throw new AppError(400, 'This customer has no outstanding credit balance.');
      }
      if (amountPaise > customer.creditBalancePaise) {
        throw new AppError(
          400,
          `Repayment exceeds outstanding balance of ₹${fromPaise(customer.creditBalancePaise).toFixed(2)}.`
        );
      }

      const newBalance = customer.creditBalancePaise - amountPaise;
      const updated = await tx.customer.update({
        where: { id: customer.id },
        data: { creditBalancePaise: newBalance },
      });

      const txRecord = await tx.creditTransaction.create({
        data: {
          customerId: customer.id,
          type: 'REPAYMENT',
          amountPaise: -amountPaise,
          balanceAfterPaise: newBalance,
          paymentMethod: req.body.paymentMethod,
          reference: req.body.reference || null,
          notes: req.body.notes || 'Credit repayment received',
          userId: req.user!.id,
        },
      });

      return { customer: updated, txRecord };
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'CREDIT_REPAYMENT_RECORDED',
      entityType: 'CUSTOMER',
      entityId: req.params.id,
      details: { amount: req.body.amount, method: req.body.paymentMethod, newBalance: fromPaise(result.customer.creditBalancePaise) },
    });

    res.status(201).json({
      message: 'Repayment recorded successfully.',
      newBalance: fromPaise(result.customer.creditBalancePaise),
    });
  } catch (err) {
    next(err);
  }
});

// Delete/archive customer (Owner only)
router.delete('/:id', authenticate, requireOwner, async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!customer) throw new AppError(404, 'Customer not found.');
    if (customer.creditBalancePaise > 0) {
      throw new AppError(400, 'Cannot archive customer with outstanding credit balance.');
    }
    await prisma.customer.update({ where: { id: req.params.id }, data: { isActive: false } });
    res.json({ message: 'Customer archived.' });
  } catch (err) {
    next(err);
  }
});

export default router;

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { fromPaise, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const supplierSchema = z.object({
  name: z.string().min(2).max(140),
  contactPerson: z.string().max(100).optional().nullable(),
  phone: z.string().min(8).max(20),
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: z.string().max(300).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});

const paySupplierSchema = z.object({
  amount: z.number().positive(),
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']),
  purchaseId: z.string().optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});

router.get('/', authenticate, requirePermission('suppliers'), async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const suppliers = await prisma.supplier.findMany({
      where: {
        isActive: true,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } },
                { contactPerson: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { products: true, purchases: true } },
      },
    });

    res.json({
      suppliers: suppliers.map((s) => ({
        id: s.id,
        name: s.name,
        contactPerson: s.contactPerson,
        phone: s.phone,
        email: s.email,
        address: s.address,
        gstin: s.gstin,
        notes: s.notes,
        balance: fromPaise(s.balancePaise),
        productCount: s._count.products,
        purchaseCount: s._count.purchases,
        createdAt: s.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, requirePermission('suppliers'), async (req, res, next) => {
  try {
    const supplier = await prisma.supplier.findUnique({
      where: { id: req.params.id },
      include: {
        products: { where: { isArchived: false }, select: { id: true, name: true, sku: true, quantity: true, purchasePricePaise: true } },
        purchases: { orderBy: { createdAt: 'desc' }, take: 20 },
        payments: { orderBy: { paidAt: 'desc' }, take: 20 },
      },
    });
    if (!supplier) throw new AppError(404, 'Supplier not found.');

    res.json({
      supplier: {
        ...supplier,
        balance: fromPaise(supplier.balancePaise),
        products: supplier.products.map((p) => ({ ...p, purchasePrice: fromPaise(p.purchasePricePaise) })),
        purchases: supplier.purchases.map((p) => ({
          ...p,
          total: fromPaise(p.totalPaise),
          paid: fromPaise(p.paidPaise),
          due: fromPaise(p.duePaise),
        })),
        payments: supplier.payments.map((p) => ({ ...p, amount: fromPaise(p.amountPaise) })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('suppliers'), validateBody(supplierSchema), async (req, res, next) => {
  try {
    const supplier = await prisma.supplier.create({
      data: {
        name: req.body.name.trim(),
        contactPerson: req.body.contactPerson || null,
        phone: req.body.phone.trim(),
        email: req.body.email || null,
        address: req.body.address || null,
        gstin: req.body.gstin?.trim().toUpperCase() || null,
        notes: req.body.notes || null,
      },
    });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'SUPPLIER_CREATED',
      entityType: 'SUPPLIER',
      entityId: supplier.id,
      details: { name: supplier.name },
    });
    res.status(201).json({ supplier: { ...supplier, balance: fromPaise(supplier.balancePaise) } });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', authenticate, requirePermission('suppliers'), validateBody(supplierSchema.partial()), async (req, res, next) => {
  try {
    const supplier = await prisma.supplier.update({
      where: { id: req.params.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name.trim() } : {}),
        ...(req.body.contactPerson !== undefined ? { contactPerson: req.body.contactPerson || null } : {}),
        ...(req.body.phone !== undefined ? { phone: req.body.phone.trim() } : {}),
        ...(req.body.email !== undefined ? { email: req.body.email || null } : {}),
        ...(req.body.address !== undefined ? { address: req.body.address || null } : {}),
        ...(req.body.gstin !== undefined ? { gstin: req.body.gstin?.trim().toUpperCase() || null } : {}),
        ...(req.body.notes !== undefined ? { notes: req.body.notes || null } : {}),
      },
    });
    res.json({ supplier: { ...supplier, balance: fromPaise(supplier.balancePaise) } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/pay', authenticate, requirePermission('suppliers'), validateBody(paySupplierSchema), async (req, res, next) => {
  try {
    const amountPaise = toPaise(req.body.amount);
    const result = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: req.params.id } });
      if (!supplier) throw new AppError(404, 'Supplier not found.');

      const payment = await tx.supplierPayment.create({
        data: {
          supplierId: supplier.id,
          purchaseId: req.body.purchaseId || null,
          amountPaise,
          method: req.body.method,
          reference: req.body.reference || null,
          notes: req.body.notes || null,
          userId: req.user!.id,
        },
      });

      const newBalance = Math.max(0, supplier.balancePaise - amountPaise);
      await tx.supplier.update({
        where: { id: supplier.id },
        data: { balancePaise: newBalance },
      });

      if (req.body.purchaseId) {
        const purchase = await tx.purchase.findUnique({ where: { id: req.body.purchaseId } });
        if (purchase) {
          const newPaid = purchase.paidPaise + amountPaise;
          await tx.purchase.update({
            where: { id: purchase.id },
            data: { paidPaise: newPaid, duePaise: Math.max(0, purchase.totalPaise - newPaid) },
          });
        }
      }

      return { payment, newBalance };
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'SUPPLIER_PAYMENT_RECORDED',
      entityType: 'SUPPLIER',
      entityId: req.params.id,
      details: { amount: req.body.amount, method: req.body.method },
    });

    res.status(201).json({
      message: 'Supplier payment recorded.',
      newBalance: fromPaise(result.newBalance),
    });
  } catch (err) {
    next(err);
  }
});

export default router;

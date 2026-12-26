import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { fromPaise, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';

const router = Router();

const purchaseSchema = z.object({
  supplierId: z.string().min(1),
  invoiceRef: z.string().max(80).optional().nullable(),
  paidAmount: z.number().min(0).default(0),
  paymentMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']).default('BANK_TRANSFER'),
  receiveImmediately: z.boolean().default(true),
  notes: z.string().max(300).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
        unitCost: z.number().min(0),
        gstRate: z.number().min(0).max(28).default(12),
      })
    )
    .min(1, 'At least one purchase item is required'),
});

router.get('/', authenticate, requirePermission('purchases'), async (_req, res, next) => {
  try {
    const purchases = await prisma.purchase.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        createdBy: { select: { name: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
    });

    res.json({
      purchases: purchases.map((p) => ({
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        supplierId: p.supplierId,
        supplierName: p.supplier.name,
        invoiceRef: p.invoiceRef,
        status: p.status,
        subtotal: fromPaise(p.subtotalPaise),
        tax: fromPaise(p.taxPaise),
        total: fromPaise(p.totalPaise),
        paid: fromPaise(p.paidPaise),
        due: fromPaise(p.duePaise),
        notes: p.notes,
        orderedAt: p.orderedAt,
        receivedAt: p.receivedAt,
        createdByName: p.createdBy.name,
        items: p.items.map((it) => ({
          id: it.id,
          productId: it.productId,
          productName: it.product.name,
          sku: it.product.sku,
          quantity: it.quantity,
          unitCost: fromPaise(it.unitCostPaise),
          gstRate: it.gstRate,
          tax: fromPaise(it.taxPaise),
          total: fromPaise(it.totalPaise),
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('purchases'), validateBody(purchaseSchema), async (req, res, next) => {
  try {
    const body = req.body;

    const purchase = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: body.supplierId } });
      if (!supplier) throw new AppError(404, 'Supplier not found.');

      let subtotalPaise = 0;
      let taxPaise = 0;

      const itemsData = body.items.map((it: any) => {
        const unitCostPaise = toPaise(it.unitCost);
        const lineSub = unitCostPaise * it.quantity;
        const lineTax = Math.round((lineSub * it.gstRate) / 100);
        subtotalPaise += lineSub;
        taxPaise += lineTax;
        return {
          productId: it.productId,
          quantity: it.quantity,
          unitCostPaise,
          gstRate: it.gstRate,
          taxPaise: lineTax,
          totalPaise: lineSub + lineTax,
        };
      });

      const totalPaise = subtotalPaise + taxPaise;
      const paidPaise = Math.min(totalPaise, toPaise(body.paidAmount || 0));
      const duePaise = totalPaise - paidPaise;
      const count = await tx.purchase.count();
      const purchaseNumber = `PO/${new Date().getFullYear()}/${String(count + 1).padStart(4, '0')}`;

      const created = await tx.purchase.create({
        data: {
          purchaseNumber,
          supplierId: supplier.id,
          invoiceRef: body.invoiceRef || null,
          status: body.receiveImmediately ? 'RECEIVED' : 'ORDERED',
          subtotalPaise,
          taxPaise,
          totalPaise,
          paidPaise,
          duePaise,
          notes: body.notes || null,
          receivedAt: body.receiveImmediately ? new Date() : null,
          createdById: req.user!.id,
          items: { create: itemsData },
        },
        include: { items: true },
      });

      // Update supplier balance for due amount
      if (duePaise > 0) {
        await tx.supplier.update({
          where: { id: supplier.id },
          data: { balancePaise: { increment: duePaise } },
        });
      }

      if (paidPaise > 0) {
        await tx.supplierPayment.create({
          data: {
            supplierId: supplier.id,
            purchaseId: created.id,
            amountPaise: paidPaise,
            method: body.paymentMethod,
            reference: body.invoiceRef || purchaseNumber,
            notes: `Initial payment for ${purchaseNumber}`,
            userId: req.user!.id,
          },
        });
      }

      // Immediately receive stock & update purchase price if requested
      if (body.receiveImmediately) {
        for (const item of created.items) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod) continue;
          const newQty = prod.quantity + item.quantity;
          await tx.product.update({
            where: { id: prod.id },
            data: {
              quantity: newQty,
              purchasePricePaise: item.unitCostPaise > 0 ? item.unitCostPaise : prod.purchasePricePaise,
            },
          });
          await tx.stockMovement.create({
            data: {
              productId: prod.id,
              type: 'PURCHASE',
              quantityChange: item.quantity,
              previousQty: prod.quantity,
              newQty,
              referenceType: 'PURCHASE',
              referenceId: created.id,
              reason: `Stock received via ${purchaseNumber}`,
              userId: req.user!.id,
            },
          });
        }
      }

      return created;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'PURCHASE_CREATED',
      entityType: 'PURCHASE',
      entityId: purchase.id,
      details: {
        purchaseNumber: purchase.purchaseNumber,
        total: fromPaise(purchase.totalPaise),
        status: purchase.status,
      },
    });

    res.status(201).json({
      purchase: {
        ...purchase,
        subtotal: fromPaise(purchase.subtotalPaise),
        tax: fromPaise(purchase.taxPaise),
        total: fromPaise(purchase.totalPaise),
        paid: fromPaise(purchase.paidPaise),
        due: fromPaise(purchase.duePaise),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Mark pending PO as received & update inventory
router.post('/:id/receive', authenticate, requirePermission('purchases'), async (req, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUnique({
        where: { id: req.params.id },
        include: { items: true },
      });
      if (!purchase) throw new AppError(404, 'Purchase order not found.');
      if (purchase.status === 'RECEIVED') throw new AppError(400, 'Purchase order already received.');
      if (purchase.status === 'CANCELLED') throw new AppError(400, 'Cannot receive a cancelled purchase order.');

      for (const item of purchase.items) {
        const prod = await tx.product.findUnique({ where: { id: item.productId } });
        if (!prod) continue;
        const newQty = prod.quantity + item.quantity;
        await tx.product.update({
          where: { id: prod.id },
          data: {
            quantity: newQty,
            purchasePricePaise: item.unitCostPaise > 0 ? item.unitCostPaise : prod.purchasePricePaise,
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: prod.id,
            type: 'PURCHASE',
            quantityChange: item.quantity,
            previousQty: prod.quantity,
            newQty,
            referenceType: 'PURCHASE',
            referenceId: purchase.id,
            reason: `Stock received via ${purchase.purchaseNumber}`,
            userId: req.user!.id,
          },
        });
      }

      await tx.purchase.update({
        where: { id: purchase.id },
        data: { status: 'RECEIVED', receivedAt: new Date() },
      });
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'PURCHASE_RECEIVED',
      entityType: 'PURCHASE',
      entityId: req.params.id,
    });

    res.json({ message: 'Stock received and inventory updated.' });
  } catch (err) {
    next(err);
  }
});

export default router;

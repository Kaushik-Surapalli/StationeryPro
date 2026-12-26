import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { fromPaise } from '../utils/money';
import { logAudit } from '../utils/audit';
import { checkLowStockNotification, createNotification } from '../utils/notify';

const router = Router();

const adjustSchema = z.object({
  productId: z.string().min(1),
  type: z.enum(['ADJUSTMENT_IN', 'ADJUSTMENT_OUT']),
  quantity: z.number().int().positive('Quantity must be a positive integer'),
  reason: z.string().min(3, 'Please provide a reason for stock adjustment').max(250),
});

router.get('/', authenticate, requirePermission('inventory'), async (req, res, next) => {
  try {
    const lowStockOnly = req.query.lowStockOnly === 'true';
    let products = await prisma.product.findMany({
      where: { isArchived: false },
      include: { category: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });

    const totalCostValuePaise = products.reduce((s, p) => s + p.purchasePricePaise * Math.max(0, p.quantity), 0);
    const totalRetailValuePaise = products.reduce((s, p) => s + p.sellingPricePaise * Math.max(0, p.quantity), 0);
    const totalUnits = products.reduce((s, p) => s + Math.max(0, p.quantity), 0);
    const lowStockCount = products.filter((p) => p.quantity <= p.minStockLevel).length;
    const outOfStockCount = products.filter((p) => p.quantity <= 0).length;

    if (lowStockOnly) {
      products = products.filter((p) => p.quantity <= p.minStockLevel);
    }

    res.json({
      summary: {
        totalSkus: products.length,
        totalUnits,
        lowStockCount,
        outOfStockCount,
        totalCostValue: fromPaise(totalCostValuePaise),
        totalRetailValue: fromPaise(totalRetailValuePaise),
        potentialGrossProfit: fromPaise(totalRetailValuePaise - totalCostValuePaise),
      },
      items: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        categoryName: p.category.name,
        unit: p.unit,
        quantity: p.quantity,
        minStockLevel: p.minStockLevel,
        purchasePrice: fromPaise(p.purchasePricePaise),
        sellingPrice: fromPaise(p.sellingPricePaise),
        stockValue: fromPaise(p.purchasePricePaise * Math.max(0, p.quantity)),
        isLowStock: p.quantity <= p.minStockLevel,
        isOutOfStock: p.quantity <= 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/movements', authenticate, requirePermission('inventory'), async (req, res, next) => {
  try {
    const productId = String(req.query.productId || '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 80)));

    const movements = await prisma.stockMovement.findMany({
      where: productId ? { productId } : {},
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        product: { select: { name: true, sku: true, unit: true } },
        user: { select: { name: true } },
      },
    });

    res.json({ movements });
  } catch (err) {
    next(err);
  }
});

router.post('/adjust', authenticate, requirePermission('inventory'), validateBody(adjustSchema), async (req, res, next) => {
  try {
    const { productId, type, quantity, reason } = req.body;
    const settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product) throw new AppError(404, 'Product not found');

      const delta = type === 'ADJUSTMENT_IN' ? quantity : -quantity;
      const newQty = product.quantity + delta;

      if (newQty < 0 && !(settings?.allowNegativeStock && req.user!.role === 'OWNER')) {
        throw new AppError(
          400,
          `Insufficient stock for ${product.name}. Available: ${product.quantity}, attempted reduction: ${quantity}.`
        );
      }

      const updated = await tx.product.update({
        where: { id: productId },
        data: { quantity: newQty },
      });

      const movement = await tx.stockMovement.create({
        data: {
          productId,
          type,
          quantityChange: delta,
          previousQty: product.quantity,
          newQty,
          referenceType: 'MANUAL',
          reason,
          userId: req.user!.id,
        },
      });

      await checkLowStockNotification(updated, tx);
      await createNotification(
        {
          type: 'STOCK_ADJUST',
          severity: 'INFO',
          title: `Stock adjusted: ${product.name}`,
          message: `${req.user!.name} adjusted ${product.sku} by ${delta > 0 ? '+' : ''}${delta} (${product.quantity} → ${newQty}). Reason: ${reason}`,
          entityType: 'PRODUCT',
          entityId: product.id,
        },
        tx
      );

      return { product: updated, movement };
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'STOCK_ADJUSTED',
      entityType: 'PRODUCT',
      entityId: productId,
      details: { type, quantity, reason, newQty: result.product.quantity },
    });

    res.json({
      message: 'Stock adjusted successfully.',
      newQuantity: result.product.quantity,
      movement: result.movement,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

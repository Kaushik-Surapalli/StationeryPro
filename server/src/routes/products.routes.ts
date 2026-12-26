import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { fromPaise, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';
import { checkLowStockNotification } from '../utils/notify';
import { parseCsv, toCsv } from '../utils/csv';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const productSchema = z.object({
  name: z.string().min(2).max(160),
  sku: z.string().min(2).max(60),
  barcode: z.string().max(60).optional().nullable(),
  hsnCode: z.string().max(20).optional().nullable(),
  brand: z.string().max(80).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  unit: z.string().max(20).default('pcs'),
  purchasePrice: z.number().min(0),
  sellingPrice: z.number().min(0),
  gstRate: z.number().min(0).max(28).default(12),
  quantity: z.number().int().min(0).optional(),
  minStockLevel: z.number().int().min(0).default(10),
  imageUrl: z.string().max(500).optional().nullable(),
  categoryId: z.string().min(1),
  supplierId: z.string().optional().nullable(),
});

function serializeProduct(p: any) {
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode,
    hsnCode: p.hsnCode,
    brand: p.brand,
    description: p.description,
    unit: p.unit,
    purchasePrice: fromPaise(p.purchasePricePaise),
    sellingPrice: fromPaise(p.sellingPricePaise),
    purchasePricePaise: p.purchasePricePaise,
    sellingPricePaise: p.sellingPricePaise,
    gstRate: p.gstRate,
    quantity: p.quantity,
    minStockLevel: p.minStockLevel,
    isLowStock: p.quantity <= p.minStockLevel,
    imageUrl: p.imageUrl,
    isArchived: p.isArchived,
    categoryId: p.categoryId,
    categoryName: p.category?.name || '',
    supplierId: p.supplierId,
    supplierName: p.supplier?.name || null,
    stockValue: fromPaise(p.purchasePricePaise * p.quantity),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

router.get('/', authenticate, async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const categoryId = String(req.query.categoryId || '').trim();
    const includeArchived = req.query.includeArchived === 'true';
    const lowStockOnly = req.query.lowStockOnly === 'true';

    const where: any = {};
    if (!includeArchived) where.isArchived = false;
    if (categoryId) where.categoryId = categoryId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
        { barcode: { contains: search, mode: 'insensitive' } },
        { brand: { contains: search, mode: 'insensitive' } },
      ];
    }

    let products = await prisma.product.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        category: { select: { name: true } },
        supplier: { select: { name: true } },
      },
    });

    if (lowStockOnly) {
      products = products.filter((p) => p.quantity <= p.minStockLevel);
    }

    res.json({ products: products.map(serializeProduct) });
  } catch (err) {
    next(err);
  }
});

router.get('/export/csv', authenticate, requirePermission('products'), async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      where: { isArchived: false },
      include: { category: true, supplier: true },
      orderBy: { name: 'asc' },
    });

    const csv = toCsv(
      ['name', 'sku', 'barcode', 'hsnCode', 'brand', 'category', 'unit', 'purchasePrice', 'sellingPrice', 'gstRate', 'quantity', 'minStockLevel', 'supplier'],
      products.map((p) => [
        p.name,
        p.sku,
        p.barcode || '',
        p.hsnCode || '',
        p.brand || '',
        p.category.name,
        p.unit,
        fromPaise(p.purchasePricePaise).toFixed(2),
        fromPaise(p.sellingPricePaise).toFixed(2),
        p.gstRate,
        p.quantity,
        p.minStockLevel,
        p.supplier?.name || '',
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="stationerypro-products.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/import/csv',
  authenticate,
  requirePermission('products'),
  validateBody(z.object({ csv: z.string().min(5) })),
  async (req, res, next) => {
    try {
      const rows = parseCsv(req.body.csv);
      if (rows.length === 0) throw new AppError(400, 'No valid data rows found in CSV.');

      const categories = await prisma.category.findMany();
      const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
      const fallbackCategoryId = categories[0]?.id;
      if (!fallbackCategoryId) throw new AppError(400, 'Create at least one category before importing.');

      let created = 0;
      let skipped = 0;
      const errors: string[] = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = (r.name || r.Name || '').trim();
        const sku = (r.sku || r.SKU || '').trim();
        if (!name || !sku) {
          skipped++;
          errors.push(`Row ${i + 2}: missing name or sku`);
          continue;
        }
        const exists = await prisma.product.findUnique({ where: { sku } });
        if (exists) {
          skipped++;
          errors.push(`Row ${i + 2}: SKU '${sku}' already exists`);
          continue;
        }
        const catName = (r.category || r.Category || '').toLowerCase();
        const categoryId = catByName.get(catName) || fallbackCategoryId;
        const purchasePricePaise = toPaise(Number(r.purchasePrice || r['Purchase Price'] || 0));
        const sellingPricePaise = toPaise(Number(r.sellingPrice || r['Selling Price'] || 0));
        const qty = Math.max(0, Math.floor(Number(r.quantity || r.Quantity || 0)));

        const prod = await prisma.product.create({
          data: {
            name,
            sku,
            barcode: (r.barcode || '').trim() || null,
            hsnCode: (r.hsnCode || '').trim() || null,
            brand: (r.brand || '').trim() || null,
            unit: (r.unit || 'pcs').trim(),
            purchasePricePaise,
            sellingPricePaise,
            gstRate: Math.min(28, Math.max(0, Number(r.gstRate || 12))),
            quantity: qty,
            minStockLevel: Math.max(0, Math.floor(Number(r.minStockLevel || 10))),
            categoryId,
          },
        });
        if (qty > 0) {
          await prisma.stockMovement.create({
            data: {
              productId: prod.id,
              type: 'INITIAL',
              quantityChange: qty,
              previousQty: 0,
              newQty: qty,
              reason: 'CSV bulk import',
              userId: req.user!.id,
            },
          });
        }
        created++;
      }

      await logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        action: 'PRODUCTS_CSV_IMPORT',
        entityType: 'PRODUCT',
        details: { created, skipped },
      });

      res.json({ created, skipped, errors: errors.slice(0, 20) });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { category: true, supplier: true },
    });
    if (!product) throw new AppError(404, 'Product not found');
    res.json({ product: serializeProduct(product) });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('products'), validateBody(productSchema), async (req, res, next) => {
  try {
    const data = req.body;
    const qty = data.quantity ?? 0;

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          name: data.name.trim(),
          sku: data.sku.trim().toUpperCase(),
          barcode: data.barcode?.trim() || null,
          hsnCode: data.hsnCode?.trim() || null,
          brand: data.brand?.trim() || null,
          description: data.description?.trim() || null,
          unit: data.unit || 'pcs',
          purchasePricePaise: toPaise(data.purchasePrice),
          sellingPricePaise: toPaise(data.sellingPrice),
          gstRate: data.gstRate,
          quantity: qty,
          minStockLevel: data.minStockLevel,
          imageUrl: data.imageUrl?.trim() || null,
          categoryId: data.categoryId,
          supplierId: data.supplierId || null,
        },
        include: { category: true, supplier: true },
      });

      if (qty > 0) {
        await tx.stockMovement.create({
          data: {
            productId: created.id,
            type: 'INITIAL',
            quantityChange: qty,
            previousQty: 0,
            newQty: qty,
            reason: 'Initial opening stock',
            userId: req.user!.id,
          },
        });
      }

      await checkLowStockNotification(created, tx);
      return created;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'PRODUCT_CREATED',
      entityType: 'PRODUCT',
      entityId: product.id,
      details: { sku: product.sku, name: product.name, quantity: qty },
    });

    res.status(201).json({ product: serializeProduct(product) });
  } catch (err) {
    next(err);
  }
});

// Note: quantity cannot be silently overwritten via PUT /products/:id — use /api/inventory/adjust!
router.put('/:id', authenticate, requirePermission('products'), validateBody(productSchema.omit({ quantity: true }).partial()), async (req, res, next) => {
  try {
    const data = req.body;
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.sku !== undefined ? { sku: data.sku.trim().toUpperCase() } : {}),
        ...(data.barcode !== undefined ? { barcode: data.barcode?.trim() || null } : {}),
        ...(data.hsnCode !== undefined ? { hsnCode: data.hsnCode?.trim() || null } : {}),
        ...(data.brand !== undefined ? { brand: data.brand?.trim() || null } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.unit !== undefined ? { unit: data.unit } : {}),
        ...(data.purchasePrice !== undefined ? { purchasePricePaise: toPaise(data.purchasePrice) } : {}),
        ...(data.sellingPrice !== undefined ? { sellingPricePaise: toPaise(data.sellingPrice) } : {}),
        ...(data.gstRate !== undefined ? { gstRate: data.gstRate } : {}),
        ...(data.minStockLevel !== undefined ? { minStockLevel: data.minStockLevel } : {}),
        ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl?.trim() || null } : {}),
        ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
        ...(data.supplierId !== undefined ? { supplierId: data.supplierId || null } : {}),
      },
      include: { category: true, supplier: true },
    });

    await checkLowStockNotification(product);

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'PRODUCT_UPDATED',
      entityType: 'PRODUCT',
      entityId: product.id,
      details: { sku: product.sku, fields: Object.keys(data) },
    });

    res.json({ product: serializeProduct(product) });
  } catch (err) {
    next(err);
  }
});

// Safe archive instead of hard delete to preserve historical invoice integrity
router.delete('/:id', authenticate, requirePermission('products'), async (req, res, next) => {
  try {
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: { isArchived: true },
    });
    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'PRODUCT_ARCHIVED',
      entityType: 'PRODUCT',
      entityId: product.id,
      details: { sku: product.sku },
    });
    res.json({ message: 'Product archived safely.' });
  } catch (err) {
    next(err);
  }
});

export default router;

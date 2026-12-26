import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requireOwner } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { logAudit } from '../utils/audit';
import { getPaymentProviderInfo } from '../services/paymentProvider';

const router = Router();

const settingsSchema = z.object({
  shopName: z.string().min(2).max(140).optional(),
  tagline: z.string().max(200).optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  stateCode: z.string().max(4).optional(),
  pincode: z.string().max(10).optional(),
  phone: z.string().max(25).optional(),
  email: z.string().email().optional().or(z.literal('')),
  gstin: z.string().max(20).optional(),
  invoicePrefix: z.string().min(1).max(20).optional(),
  invoiceTerms: z.string().max(500).optional(),
  defaultInterState: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  upiVpa: z.string().max(100).optional(),
  upiMerchantName: z.string().max(120).optional(),
  lowStockAlertEnabled: z.boolean().optional(),
  paymentAlertEnabled: z.boolean().optional(),
  creditAlertEnabled: z.boolean().optional(),
});

router.get('/', authenticate, async (_req, res, next) => {
  try {
    let settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });
    if (!settings) {
      settings = await prisma.shopSettings.create({ data: { id: 1 } });
    }
    res.json({
      settings,
      providerInfo: getPaymentProviderInfo(),
    });
  } catch (err) {
    next(err);
  }
});

router.put('/', authenticate, requireOwner, validateBody(settingsSchema), async (req, res, next) => {
  try {
    const settings = await prisma.shopSettings.upsert({
      where: { id: 1 },
      update: req.body,
      create: { id: 1, ...req.body },
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'SETTINGS_UPDATED',
      entityType: 'SETTINGS',
      entityId: '1',
      details: { fields: Object.keys(req.body) },
    });

    res.json({ settings, providerInfo: getPaymentProviderInfo() });
  } catch (err) {
    next(err);
  }
});

// Safe JSON database backup export (Owner only, never exports passwordHashes or secrets)
router.get('/backup', authenticate, requireOwner, async (_req, res, next) => {
  try {
    const [categories, products, customers, suppliers, sales, expenses, settings] = await Promise.all([
      prisma.category.findMany(),
      prisma.product.findMany(),
      prisma.customer.findMany(),
      prisma.supplier.findMany(),
      prisma.sale.findMany({ include: { items: true, payments: true } }),
      prisma.expense.findMany(),
      prisma.shopSettings.findUnique({ where: { id: 1 } }),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      application: 'StationeryPro',
      version: '1.0.0',
      data: { settings, categories, products, customers, suppliers, sales, expenses },
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="stationerypro-backup.json"');
    res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    next(err);
  }
});

export default router;

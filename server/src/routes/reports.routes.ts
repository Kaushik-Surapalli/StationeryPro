import { Router } from 'express';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { fromPaise } from '../utils/money';
import { toCsv } from '../utils/csv';

const router = Router();

router.get('/summary', authenticate, requirePermission('reports'), async (req, res, next) => {
  try {
    const now = new Date();
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1);
    const from = req.query.from ? new Date(String(req.query.from)) : defaultFrom;
    const to = req.query.to ? new Date(String(req.query.to)) : now;
    to.setHours(23, 59, 59, 999);

    const [sales, payments, expenses, purchases, products, customers] = await Promise.all([
      prisma.sale.findMany({
        where: { createdAt: { gte: from, lte: to }, status: { not: 'CANCELLED' } },
        include: { items: { include: { product: { include: { category: true } } } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.payment.findMany({
        where: { createdAt: { gte: from, lte: to } },
      }),
      prisma.expense.findMany({
        where: { date: { gte: from, lte: to } },
      }),
      prisma.purchase.findMany({
        where: { orderedAt: { gte: from, lte: to }, status: { not: 'CANCELLED' } },
      }),
      prisma.product.findMany({
        where: { isArchived: false },
        include: { category: true },
      }),
      prisma.customer.findMany({
        where: { creditBalancePaise: { gt: 0 } },
        orderBy: { creditBalancePaise: 'desc' },
      }),
    ]);

    // Financial breakdown (Revenue != Profit!)
    const grossRevenuePaise = sales.reduce((s, x) => s + x.totalPaise, 0);
    const taxableRevenuePaise = sales.reduce((s, x) => s + x.taxablePaise, 0);
    const totalTaxPaise = sales.reduce((s, x) => s + x.taxPaise, 0);
    const totalDiscountPaise = sales.reduce((s, x) => s + x.discountPaise, 0);
    let cogsPaise = 0;

    // Product-wise & Category-wise aggregation
    const productStats = new Map<string, { sku: string; name: string; qty: number; revenuePaise: number; cogsPaise: number }>();
    const categoryStats = new Map<string, { name: string; qty: number; revenuePaise: number; cogsPaise: number }>();
    const dailyStats = new Map<string, { date: string; sales: number; orders: number; tax: number }>();

    for (const s of sales) {
      const dateKey = s.createdAt.toISOString().slice(0, 10);
      const day = dailyStats.get(dateKey) || { date: dateKey, sales: 0, orders: 0, tax: 0 };
      day.sales += fromPaise(s.totalPaise);
      day.orders += 1;
      day.tax += fromPaise(s.taxPaise);
      dailyStats.set(dateKey, day);

      for (const it of s.items) {
        const itemCost = it.purchasePricePaise * it.quantity;
        cogsPaise += itemCost;

        const pStat = productStats.get(it.productId) || {
          sku: it.sku,
          name: it.productName,
          qty: 0,
          revenuePaise: 0,
          cogsPaise: 0,
        };
        pStat.qty += it.quantity;
        pStat.revenuePaise += it.taxablePaise;
        pStat.cogsPaise += itemCost;
        productStats.set(it.productId, pStat);

        const catName = it.product?.category?.name || 'Other';
        const cStat = categoryStats.get(catName) || { name: catName, qty: 0, revenuePaise: 0, cogsPaise: 0 };
        cStat.qty += it.quantity;
        cStat.revenuePaise += it.taxablePaise;
        cStat.cogsPaise += itemCost;
        categoryStats.set(catName, cStat);
      }
    }

    const totalExpensesPaise = expenses.reduce((s, e) => s + e.amountPaise, 0);
    const totalPurchasesPaise = purchases.reduce((s, p) => s + p.totalPaise, 0);
    const estimatedGrossProfitPaise = taxableRevenuePaise - cogsPaise;
    const estimatedNetProfitPaise = estimatedGrossProfitPaise - totalExpensesPaise;

    // Payment method & status breakdowns
    const cashPaise = payments
      .filter((p) => p.method === 'CASH' && p.status === 'SUCCESSFUL')
      .reduce((s, p) => s + p.receivedAmountPaise, 0);
    const digitalPaise = payments
      .filter((p) => p.method !== 'CASH' && p.method !== 'CREDIT' && p.status === 'SUCCESSFUL')
      .reduce((s, p) => s + p.receivedAmountPaise, 0);

    const paymentStatusCounts: Record<string, number> = {};
    for (const p of payments) {
      paymentStatusCounts[p.status] = (paymentStatusCounts[p.status] || 0) + 1;
    }

    // Inventory valuation
    const inventoryCostPaise = products.reduce((s, p) => s + p.purchasePricePaise * Math.max(0, p.quantity), 0);
    const inventoryRetailPaise = products.reduce((s, p) => s + p.sellingPricePaise * Math.max(0, p.quantity), 0);

    res.json({
      range: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
      profitability: {
        grossRevenue: fromPaise(grossRevenuePaise),
        taxableSales: fromPaise(taxableRevenuePaise),
        totalGstCollected: fromPaise(totalTaxPaise),
        totalDiscounts: fromPaise(totalDiscountPaise),
        costOfGoodsSold: fromPaise(cogsPaise),
        estimatedGrossProfit: fromPaise(estimatedGrossProfitPaise),
        grossMarginPct: taxableRevenuePaise > 0 ? Number(((estimatedGrossProfitPaise / taxableRevenuePaise) * 100).toFixed(1)) : 0,
        operatingExpenses: fromPaise(totalExpensesPaise),
        estimatedNetProfit: fromPaise(estimatedNetProfitPaise),
        netMarginPct: taxableRevenuePaise > 0 ? Number(((estimatedNetProfitPaise / taxableRevenuePaise) * 100).toFixed(1)) : 0,
        totalPurchases: fromPaise(totalPurchasesPaise),
        invoiceCount: sales.length,
      },
      paymentsBreakdown: {
        cashVerified: fromPaise(cashPaise),
        digitalVerified: fromPaise(digitalPaise),
        statusCounts: paymentStatusCounts,
      },
      inventory: {
        costValue: fromPaise(inventoryCostPaise),
        retailValue: fromPaise(inventoryRetailPaise),
        lowStockItems: products
          .filter((p) => p.quantity <= p.minStockLevel)
          .map((p) => ({
            sku: p.sku,
            name: p.name,
            category: p.category.name,
            quantity: p.quantity,
            minStockLevel: p.minStockLevel,
          })),
      },
      dailySales: Array.from(dailyStats.values()),
      productWise: Array.from(productStats.values())
        .sort((a, b) => b.revenuePaise - a.revenuePaise)
        .map((p) => ({
          sku: p.sku,
          name: p.name,
          qty: p.qty,
          revenue: fromPaise(p.revenuePaise),
          cogs: fromPaise(p.cogsPaise),
          grossProfit: fromPaise(p.revenuePaise - p.cogsPaise),
        })),
      categoryWise: Array.from(categoryStats.values())
        .sort((a, b) => b.revenuePaise - a.revenuePaise)
        .map((c) => ({
          name: c.name,
          qty: c.qty,
          revenue: fromPaise(c.revenuePaise),
          grossProfit: fromPaise(c.revenuePaise - c.cogsPaise),
        })),
      outstandingCredit: customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        balance: fromPaise(c.creditBalancePaise),
        limit: fromPaise(c.creditLimitPaise),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/export/sales', authenticate, requirePermission('reports'), async (req, res, next) => {
  try {
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 30 * 86400000);
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    to.setHours(23, 59, 59, 999);

    const sales = await prisma.sale.findMany({
      where: { createdAt: { gte: from, lte: to } },
      include: { customer: true, cashier: true },
      orderBy: { createdAt: 'desc' },
    });

    const csv = toCsv(
      ['Invoice Number', 'Date', 'Customer', 'Cashier', 'Status', 'Payment Method', 'Payment Status', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total (INR)', 'Paid (INR)', 'Credit (INR)'],
      sales.map((s) => [
        s.invoiceNumber,
        s.createdAt.toISOString(),
        s.customer?.name || 'Walk-in',
        s.cashier.name,
        s.status,
        s.paymentMethod,
        s.paymentStatus,
        fromPaise(s.taxablePaise).toFixed(2),
        fromPaise(s.cgstPaise).toFixed(2),
        fromPaise(s.sgstPaise).toFixed(2),
        fromPaise(s.igstPaise).toFixed(2),
        fromPaise(s.totalPaise).toFixed(2),
        fromPaise(s.paidPaise).toFixed(2),
        fromPaise(s.creditPaise).toFixed(2),
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="stationerypro-sales-report.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;

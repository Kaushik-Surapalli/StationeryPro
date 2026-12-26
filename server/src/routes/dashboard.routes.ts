import { Router } from 'express';
import { prisma } from '../config/prisma';
import { authenticate, requirePermission } from '../middleware/auth';
import { fromPaise } from '../utils/money';

const router = Router();

router.get('/', authenticate, requirePermission('dashboard'), async (_req, res, next) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 86400000);
    const thirtyDaysAgo = new Date(startOfToday.getTime() - 29 * 86400000);

    const [
      todaySales,
      recentSales,
      allPayments,
      monthExpenses,
      customersWithCredit,
      products,
      last30DaysSales,
      topSaleItems,
    ] = await Promise.all([
      prisma.sale.findMany({
        where: { createdAt: { gte: startOfToday }, status: { not: 'CANCELLED' } },
      }),
      prisma.sale.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { name: true, phone: true } },
          cashier: { select: { name: true } },
        },
      }),
      prisma.payment.findMany({
        where: { createdAt: { gte: startOfMonth } },
      }),
      prisma.expense.findMany({
        where: { date: { gte: startOfMonth } },
      }),
      prisma.customer.findMany({
        where: { creditBalancePaise: { gt: 0 } },
        select: { creditBalancePaise: true },
      }),
      prisma.product.findMany({
        where: { isArchived: false },
        include: { category: { select: { name: true } } },
      }),
      prisma.sale.findMany({
        where: { createdAt: { gte: thirtyDaysAgo }, status: { not: 'CANCELLED' } },
        select: { createdAt: true, totalPaise: true, paidPaise: true, paymentMethod: true },
      }),
      prisma.saleItem.findMany({
        where: { sale: { status: { not: 'CANCELLED' }, createdAt: { gte: thirtyDaysAgo } } },
        select: { productId: true, productName: true, sku: true, quantity: true, totalPaise: true },
      }),
    ]);

    const todaySalesTotalPaise = todaySales.reduce((acc, s) => acc + s.totalPaise, 0);
    const cashPaymentsPaise = allPayments
      .filter((p) => p.method === 'CASH' && p.status === 'SUCCESSFUL')
      .reduce((acc, p) => acc + p.receivedAmountPaise, 0);
    const upiPaymentsPaise = allPayments
      .filter((p) => p.method !== 'CASH' && p.method !== 'CREDIT' && p.status === 'SUCCESSFUL')
      .reduce((acc, p) => acc + p.receivedAmountPaise, 0);
    const pendingPaymentsCount = allPayments.filter(
      (p) => p.status === 'PENDING' || p.status === 'INITIATED' || p.status === 'MANUAL_REVIEW'
    ).length;
    const pendingPaymentsPaise = allPayments
      .filter((p) => p.status === 'PENDING' || p.status === 'INITIATED' || p.status === 'MANUAL_REVIEW')
      .reduce((acc, p) => acc + p.expectedAmountPaise, 0);
    const failedPaymentsCount = allPayments.filter((p) => p.status === 'FAILED').length;
    const totalExpensesPaise = monthExpenses.reduce((acc, e) => acc + e.amountPaise, 0);
    const outstandingCreditPaise = customersWithCredit.reduce((acc, c) => acc + c.creditBalancePaise, 0);
    const inventoryValuePaise = products.reduce((acc, p) => acc + p.purchasePricePaise * p.quantity, 0);
    const inventoryRetailValuePaise = products.reduce((acc, p) => acc + p.sellingPricePaise * p.quantity, 0);
    const lowStockProducts = products
      .filter((p) => p.quantity <= p.minStockLevel)
      .sort((a, b) => a.quantity - b.quantity)
      .slice(0, 8)
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category.name,
        quantity: p.quantity,
        minStockLevel: p.minStockLevel,
        sellingPrice: fromPaise(p.sellingPricePaise),
      }));

    // Weekly sales chart (last 7 days)
    const weeklyMap = new Map<string, { label: string; sales: number; cash: number; digital: number }>();
    for (let i = 0; i < 7; i++) {
      const d = new Date(sevenDaysAgo.getTime() + i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
      weeklyMap.set(key, { label, sales: 0, cash: 0, digital: 0 });
    }
    for (const s of last30DaysSales) {
      const key = s.createdAt.toISOString().slice(0, 10);
      const bucket = weeklyMap.get(key);
      if (bucket) {
        bucket.sales += fromPaise(s.totalPaise);
        if (s.paymentMethod === 'CASH') bucket.cash += fromPaise(s.totalPaise);
        else if (s.paymentMethod !== 'CREDIT') bucket.digital += fromPaise(s.totalPaise);
      }
    }

    // Monthly trend (4 weeks)
    const monthlyTrend: Array<{ label: string; sales: number }> = [];
    for (let w = 3; w >= 0; w--) {
      const end = new Date(startOfToday.getTime() - w * 7 * 86400000 + 86400000);
      const start = new Date(end.getTime() - 7 * 86400000);
      const total = last30DaysSales
        .filter((s) => s.createdAt >= start && s.createdAt < end)
        .reduce((acc, s) => acc + s.totalPaise, 0);
      monthlyTrend.push({
        label: `${start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
        sales: fromPaise(total),
      });
    }

    // Best-selling products
    const bestMap = new Map<string, { productId: string; name: string; sku: string; qty: number; revenuePaise: number }>();
    for (const item of topSaleItems) {
      const existing = bestMap.get(item.productId) || {
        productId: item.productId,
        name: item.productName,
        sku: item.sku,
        qty: 0,
        revenuePaise: 0,
      };
      existing.qty += item.quantity;
      existing.revenuePaise += item.totalPaise;
      bestMap.set(item.productId, existing);
    }
    const bestSellingProducts = Array.from(bestMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6)
      .map((b) => ({
        ...b,
        revenue: fromPaise(b.revenuePaise),
      }));

    res.json({
      kpis: {
        todaySales: fromPaise(todaySalesTotalPaise),
        todayTransactions: todaySales.length,
        cashPayments: fromPaise(cashPaymentsPaise),
        upiPayments: fromPaise(upiPaymentsPaise),
        pendingPaymentsCount,
        pendingPaymentsAmount: fromPaise(pendingPaymentsPaise),
        failedPaymentsCount,
        totalExpenses: fromPaise(totalExpensesPaise),
        outstandingCredit: fromPaise(outstandingCreditPaise),
        inventoryValue: fromPaise(inventoryValuePaise),
        inventoryRetailValue: fromPaise(inventoryRetailValuePaise),
        lowStockCount: products.filter((p) => p.quantity <= p.minStockLevel).length,
      },
      weeklySales: Array.from(weeklyMap.values()),
      monthlySales: monthlyTrend,
      lowStockProducts,
      bestSellingProducts,
      recentTransactions: recentSales.map((s) => ({
        id: s.id,
        invoiceNumber: s.invoiceNumber,
        customerName: s.customer?.name || 'Walk-in Customer',
        cashierName: s.cashier.name,
        paymentMethod: s.paymentMethod,
        paymentStatus: s.paymentStatus,
        status: s.status,
        total: fromPaise(s.totalPaise),
        createdAt: s.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;

import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requireOwner, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { computeLineTax, formatInvoiceNumber, fromPaise, roundToRupee, toPaise } from '../utils/money';
import { logAudit } from '../utils/audit';
import { checkLowStockNotification, createNotification } from '../utils/notify';
import { createProviderPaymentOrder } from '../services/paymentProvider';

const router = Router();

const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive('Quantity must be at least 1'),
  discount: z.number().min(0).default(0), // rupees discount for the line
});

const createSaleSchema = z.object({
  idempotencyKey: z.string().min(8).max(128).optional(),
  customerId: z.string().optional().nullable(),
  items: z.array(saleItemSchema).min(1, 'Cart cannot be empty'),
  billDiscount: z.number().min(0).default(0), // rupees bill-level discount
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'SPLIT', 'CREDIT']),
  cashAmount: z.number().min(0).optional(), // for SPLIT payments
  isInterState: z.boolean().optional(),
  placeOfSupply: z.string().max(100).optional(),
  dueDate: z.string().optional().nullable(),
  notes: z.string().max(400).optional().nullable(),
});

const refundSchema = z.object({
  amount: z.number().positive(),
  method: z.enum(['CASH', 'UPI', 'ORIGINAL']).default('CASH'),
  reason: z.string().min(3).max(250),
  restockItems: z.boolean().default(false),
});

function serializeSale(s: any) {
  return {
    id: s.id,
    invoiceNumber: s.invoiceNumber,
    idempotencyKey: s.idempotencyKey,
    customerId: s.customerId,
    customer: s.customer || null,
    cashierId: s.cashierId,
    cashierName: s.cashier?.name || '',
    status: s.status,
    paymentStatus: s.paymentStatus,
    paymentMethod: s.paymentMethod,
    subtotal: fromPaise(s.subtotalPaise),
    discount: fromPaise(s.discountPaise),
    taxable: fromPaise(s.taxablePaise),
    cgst: fromPaise(s.cgstPaise),
    sgst: fromPaise(s.sgstPaise),
    igst: fromPaise(s.igstPaise),
    tax: fromPaise(s.taxPaise),
    roundOff: fromPaise(s.roundOffPaise),
    total: fromPaise(s.totalPaise),
    totalPaise: s.totalPaise,
    paid: fromPaise(s.paidPaise),
    credit: fromPaise(s.creditPaise),
    isInterState: s.isInterState,
    placeOfSupply: s.placeOfSupply,
    notes: s.notes,
    cancelledAt: s.cancelledAt,
    cancelReason: s.cancelReason,
    createdAt: s.createdAt,
    items: (s.items || []).map((it: any) => ({
      id: it.id,
      productId: it.productId,
      productName: it.productName,
      sku: it.sku,
      hsnCode: it.hsnCode,
      quantity: it.quantity,
      unitPrice: fromPaise(it.unitPricePaise),
      discount: fromPaise(it.discountPaise),
      taxable: fromPaise(it.taxablePaise),
      gstRate: it.gstRate,
      cgst: fromPaise(it.cgstPaise),
      sgst: fromPaise(it.sgstPaise),
      igst: fromPaise(it.igstPaise),
      tax: fromPaise(it.taxPaise),
      total: fromPaise(it.totalPaise),
    })),
    payments: (s.payments || []).map((p: any) => ({
      id: p.id,
      method: p.method,
      provider: p.provider,
      mode: p.mode,
      status: p.status,
      expectedAmount: fromPaise(p.expectedAmountPaise),
      expectedAmountPaise: p.expectedAmountPaise,
      receivedAmount: fromPaise(p.receivedAmountPaise),
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      providerQrId: p.providerQrId,
      qrPayload: p.qrPayload,
      verifiedAt: p.verifiedAt,
      verifiedBy: p.verifiedBy,
      failureReason: p.failureReason,
      createdAt: p.createdAt,
    })),
    refunds: (s.refunds || []).map((r: any) => ({
      id: r.id,
      amount: fromPaise(r.amountPaise),
      method: r.method,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
    })),
  };
}

router.get('/', authenticate, requirePermission('transactions'), async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const paymentStatus = String(req.query.paymentStatus || '').trim();
    const method = String(req.query.method || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();

    const where: any = {};
    if (status) where.status = status;
    if (paymentStatus) where.paymentStatus = paymentStatus;
    if (method) where.paymentMethod = method;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    if (search) {
      where.OR = [
        { invoiceNumber: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
        { customer: { phone: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const sales = await prisma.sale.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        customer: { select: { id: true, name: true, phone: true, gstin: true, address: true } },
        cashier: { select: { name: true } },
        items: true,
        payments: true,
        refunds: true,
      },
    });

    res.json({ sales: sales.map(serializeSale) });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, requirePermission('transactions'), async (req, res, next) => {
  try {
    const sale = await prisma.sale.findUnique({
      where: { id: req.params.id },
      include: {
        customer: true,
        cashier: { select: { name: true } },
        items: true,
        payments: { include: { events: { orderBy: { processedAt: 'desc' } } } },
        refunds: true,
      },
    });
    if (!sale) throw new AppError(404, 'Invoice not found.');
    res.json({ sale: serializeSale(sale) });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, requirePermission('pos'), validateBody(createSaleSchema), async (req, res, next) => {
  try {
    const body = req.body;
    const idempotencyKey =
      body.idempotencyKey || req.header('Idempotency-Key') || crypto.randomUUID();

    // Idempotency guard: prevent duplicate billing / double stock deduction on retry or refresh
    const existingSale = await prisma.sale.findUnique({
      where: { idempotencyKey },
      include: {
        customer: true,
        cashier: { select: { name: true } },
        items: true,
        payments: true,
        refunds: true,
      },
    });
    if (existingSale) {
      res.status(200).json({ sale: serializeSale(existingSale), idempotentReplay: true });
      return;
    }

    const settings = await prisma.shopSettings.findUnique({ where: { id: 1 } });
    const isInterState = body.isInterState ?? settings?.defaultInterState ?? false;
    const placeOfSupply =
      body.placeOfSupply || `${settings?.state || 'Maharashtra'} (${settings?.stateCode || '27'})`;

    const createdResult = await prisma.$transaction(async (tx) => {
      // Aggregate duplicate productId lines to safely check stock
      const productIds = Array.from(new Set(body.items.map((i: any) => i.productId))) as string[];
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const qtyRequested = new Map<string, number>();
      for (const item of body.items) {
        qtyRequested.set(item.productId, (qtyRequested.get(item.productId) || 0) + item.quantity);
      }

      // Stock validation
      for (const [productId, reqQty] of qtyRequested.entries()) {
        const product = productMap.get(productId);
        if (!product || product.isArchived) {
          throw new AppError(400, `One of the selected products is unavailable or archived.`);
        }
        if (product.quantity < reqQty && !(settings?.allowNegativeStock && req.user!.role === 'OWNER')) {
          throw new AppError(
            400,
            `Insufficient stock for "${product.name}". Available: ${product.quantity}, requested: ${reqQty}.`
          );
        }
      }

      // Compute line items with paise-exact GST
      let subtotalPaise = 0;
      let lineDiscountsPaise = 0;
      let taxablePaise = 0;
      let cgstPaise = 0;
      let sgstPaise = 0;
      let igstPaise = 0;
      let taxPaise = 0;

      const saleItemsData = body.items.map((item: any) => {
        const product = productMap.get(item.productId)!;
        const lineDiscPaise = toPaise(item.discount || 0);
        const calc = computeLineTax(
          product.sellingPricePaise,
          item.quantity,
          product.gstRate,
          lineDiscPaise,
          isInterState
        );

        subtotalPaise += calc.grossPaise;
        lineDiscountsPaise += calc.discountPaise;
        taxablePaise += calc.taxablePaise;
        cgstPaise += calc.cgstPaise;
        sgstPaise += calc.sgstPaise;
        igstPaise += calc.igstPaise;
        taxPaise += calc.taxPaise;

        return {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          hsnCode: product.hsnCode,
          quantity: item.quantity,
          unitPricePaise: product.sellingPricePaise,
          purchasePricePaise: product.purchasePricePaise,
          discountPaise: calc.discountPaise,
          taxablePaise: calc.taxablePaise,
          gstRate: product.gstRate,
          cgstPaise: calc.cgstPaise,
          sgstPaise: calc.sgstPaise,
          igstPaise: calc.igstPaise,
          taxPaise: calc.taxPaise,
          totalPaise: calc.totalPaise,
        };
      });

      const billDiscountPaise = Math.max(0, Math.min(toPaise(body.billDiscount || 0), taxablePaise + taxPaise));
      const exactTotalPaise = taxablePaise + taxPaise - billDiscountPaise;
      const { roundedPaise: totalPaise, roundOffPaise } = roundToRupee(exactTotalPaise);

      // Customer validation for CREDIT sales
      let customer: any = null;
      if (body.customerId) {
        customer = await tx.customer.findUnique({ where: { id: body.customerId } });
        if (!customer) throw new AppError(404, 'Selected customer not found.');
      }

      if (body.paymentMethod === 'CREDIT') {
        if (!customer) {
          throw new AppError(400, 'Please select a registered customer for credit sales.');
        }
        if (!customer.creditAuthorized) {
          throw new AppError(403, `Customer "${customer.name}" is not authorized for credit sales.`);
        }
        if (customer.creditLimitPaise > 0 && customer.creditBalancePaise + totalPaise > customer.creditLimitPaise) {
          throw new AppError(
            400,
            `Credit limit exceeded. Available credit: ₹${fromPaise(
              Math.max(0, customer.creditLimitPaise - customer.creditBalancePaise)
            ).toFixed(2)}.`
          );
        }
      }

      // Split payment validation
      let cashPartPaise = 0;
      let digitalPartPaise = 0;
      if (body.paymentMethod === 'SPLIT') {
        cashPartPaise = toPaise(body.cashAmount || 0);
        if (cashPartPaise <= 0 || cashPartPaise >= totalPaise) {
          throw new AppError(400, 'For split payment, cash amount must be greater than ₹0 and less than the bill total.');
        }
        digitalPartPaise = totalPaise - cashPartPaise;
      }

      // Generate consecutive unique invoice number safely inside transaction
      const updatedSettings = await tx.shopSettings.update({
        where: { id: 1 },
        data: { nextInvoiceSeq: { increment: 1 } },
      });
      const seq = updatedSettings.nextInvoiceSeq - 1;
      const invoiceNumber = formatInvoiceNumber(updatedSettings.invoicePrefix, seq);

      // Determine initial sale & payment states
      // CRITICAL SECURITY RULE: Digital payments (UPI / CARD) NEVER start as SUCCESSFUL!
      let saleStatus = 'COMPLETED';
      let paymentStatus = 'PENDING';
      let paidPaise = 0;
      let creditPaise = 0;

      if (body.paymentMethod === 'CASH') {
        saleStatus = 'COMPLETED';
        paymentStatus = 'SUCCESSFUL';
        paidPaise = totalPaise;
      } else if (body.paymentMethod === 'CREDIT') {
        saleStatus = 'COMPLETED';
        paymentStatus = 'PENDING';
        creditPaise = totalPaise;
      } else if (body.paymentMethod === 'SPLIT') {
        saleStatus = 'PENDING_PAYMENT';
        paymentStatus = 'PARTIAL';
        paidPaise = cashPartPaise;
      } else {
        // UPI or CARD — awaits verified server webhook
        saleStatus = 'PENDING_PAYMENT';
        paymentStatus = 'PENDING';
      }

      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          idempotencyKey,
          customerId: customer?.id || null,
          cashierId: req.user!.id,
          status: saleStatus,
          paymentStatus,
          paymentMethod: body.paymentMethod,
          subtotalPaise,
          discountPaise: lineDiscountsPaise + billDiscountPaise,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          taxPaise,
          roundOffPaise,
          totalPaise,
          paidPaise,
          creditPaise,
          isInterState,
          placeOfSupply,
          notes: body.notes || null,
          items: { create: saleItemsData },
        },
      });

      // Deduct inventory atomically & log stock movements
      for (const [productId, reqQty] of qtyRequested.entries()) {
        const product = productMap.get(productId)!;
        const newQty = product.quantity - reqQty;
        const updatedProduct = await tx.product.update({
          where: { id: productId },
          data: { quantity: newQty },
        });
        await tx.stockMovement.create({
          data: {
            productId,
            type: 'SALE',
            quantityChange: -reqQty,
            previousQty: product.quantity,
            newQty,
            referenceType: 'SALE',
            referenceId: sale.id,
            reason: `Invoice ${invoiceNumber}`,
            userId: req.user!.id,
          },
        });
        await checkLowStockNotification(updatedProduct, tx);
      }

      // Create payment records
      let digitalPaymentId: string | null = null;

      if (body.paymentMethod === 'CASH') {
        await tx.payment.create({
          data: {
            saleId: sale.id,
            customerId: customer?.id || null,
            method: 'CASH',
            provider: 'MANUAL_CASH',
            mode: 'LIVE',
            status: 'SUCCESSFUL',
            expectedAmountPaise: totalPaise,
            receivedAmountPaise: totalPaise,
            currency: 'INR',
            idempotencyKey: `pay-${idempotencyKey}-cash`,
            verifiedAt: new Date(),
            verifiedBy: 'CASHIER_CONFIRM',
          },
        });
      } else if (body.paymentMethod === 'CREDIT') {
        const newBalance = customer.creditBalancePaise + totalPaise;
        await tx.customer.update({
          where: { id: customer.id },
          data: { creditBalancePaise: newBalance },
        });
        await tx.creditTransaction.create({
          data: {
            customerId: customer.id,
            saleId: sale.id,
            type: 'CREDIT_SALE',
            amountPaise: totalPaise,
            balanceAfterPaise: newBalance,
            dueDate: body.dueDate ? new Date(body.dueDate) : new Date(Date.now() + 15 * 86400000),
            notes: `Credit sale ${invoiceNumber}`,
            userId: req.user!.id,
          },
        });
        await tx.payment.create({
          data: {
            saleId: sale.id,
            customerId: customer.id,
            method: 'CREDIT',
            provider: 'MANUAL_CASH',
            mode: 'LIVE',
            status: 'PENDING',
            expectedAmountPaise: totalPaise,
            receivedAmountPaise: 0,
            currency: 'INR',
            idempotencyKey: `pay-${idempotencyKey}-credit`,
          },
        });
        await createNotification(
          {
            type: 'CREDIT_DUE',
            severity: 'INFO',
            title: `Credit sale recorded: ${invoiceNumber}`,
            message: `₹${fromPaise(totalPaise).toFixed(2)} billed on credit to ${customer.name}.`,
            entityType: 'CUSTOMER',
            entityId: customer.id,
          },
          tx
        );
      } else if (body.paymentMethod === 'SPLIT') {
        await tx.payment.create({
          data: {
            saleId: sale.id,
            customerId: customer?.id || null,
            method: 'CASH',
            provider: 'MANUAL_CASH',
            mode: 'LIVE',
            status: 'SUCCESSFUL',
            expectedAmountPaise: cashPartPaise,
            receivedAmountPaise: cashPartPaise,
            currency: 'INR',
            idempotencyKey: `pay-${idempotencyKey}-split-cash`,
            verifiedAt: new Date(),
            verifiedBy: 'CASHIER_CONFIRM',
          },
        });
        const digitalPay = await tx.payment.create({
          data: {
            saleId: sale.id,
            customerId: customer?.id || null,
            method: 'UPI',
            provider: 'SANDBOX',
            mode: 'SANDBOX',
            status: 'PENDING',
            expectedAmountPaise: digitalPartPaise,
            receivedAmountPaise: 0,
            currency: 'INR',
            idempotencyKey: `pay-${idempotencyKey}-split-upi`,
          },
        });
        digitalPaymentId = digitalPay.id;
      } else {
        const digitalPay = await tx.payment.create({
          data: {
            saleId: sale.id,
            customerId: customer?.id || null,
            method: body.paymentMethod,
            provider: 'SANDBOX',
            mode: 'SANDBOX',
            status: 'PENDING',
            expectedAmountPaise: totalPaise,
            receivedAmountPaise: 0,
            currency: 'INR',
            idempotencyKey: `pay-${idempotencyKey}-digital`,
          },
        });
        digitalPaymentId = digitalPay.id;
      }

      return { saleId: sale.id, invoiceNumber, digitalPaymentId, totalPaise };
    });

    // Outside DB transaction: create payment provider order for UPI/CARD/SPLIT digital leg
    if (createdResult.digitalPaymentId) {
      const payment = await prisma.payment.findUnique({ where: { id: createdResult.digitalPaymentId } });
      if (payment) {
        try {
          const order = await createProviderPaymentOrder({
            paymentId: payment.id,
            saleId: createdResult.saleId,
            invoiceNumber: createdResult.invoiceNumber,
            amountPaise: payment.expectedAmountPaise,
            currency: payment.currency,
            upiVpa: settings?.upiVpa || 'stationerypro@upi',
            merchantName: settings?.upiMerchantName || settings?.shopName || 'StationeryPro',
          });
          await prisma.payment.update({
            where: { id: payment.id },
            data: {
              provider: order.provider,
              mode: order.mode,
              providerOrderId: order.providerOrderId,
              providerQrId: order.providerQrId,
              qrPayload: order.qrPayload,
              status: 'PENDING',
            },
          });
          await createNotification({
            type: 'PAYMENT_PENDING',
            severity: 'INFO',
            title: `Awaiting payment verification: ${createdResult.invoiceNumber}`,
            message: `Payment of ₹${fromPaise(payment.expectedAmountPaise).toFixed(2)} is PENDING provider webhook confirmation.`,
            entityType: 'PAYMENT',
            entityId: payment.id,
            dedupKey: `PAY_PEND_${payment.id}`,
          });
        } catch (err) {
          console.error('Failed to create provider order:', err);
          await prisma.payment.update({
            where: { id: payment.id },
            data: { status: 'INITIATED', failureReason: 'Gateway temporarily unreachable. Retry verification.' },
          });
        }
      }
    }

    const fullSale = await prisma.sale.findUnique({
      where: { id: createdResult.saleId },
      include: {
        customer: true,
        cashier: { select: { name: true } },
        items: true,
        payments: true,
        refunds: true,
      },
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'SALE_CREATED',
      entityType: 'SALE',
      entityId: createdResult.saleId,
      details: {
        invoiceNumber: createdResult.invoiceNumber,
        total: fromPaise(createdResult.totalPaise),
        method: body.paymentMethod,
      },
    });

    res.status(201).json({ sale: serializeSale(fullSale) });
  } catch (err) {
    next(err);
  }
});

// Controlled, audited invoice cancellation (Owner only)
router.post(
  '/:id/cancel',
  authenticate,
  requireOwner,
  validateBody(z.object({ reason: z.string().min(3).max(250) })),
  async (req, res, next) => {
    try {
      const { reason } = req.body;

      await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.findUnique({
          where: { id: req.params.id },
          include: { items: true, payments: true },
        });
        if (!sale) throw new AppError(404, 'Invoice not found.');
        if (sale.status === 'CANCELLED') throw new AppError(400, 'Invoice is already cancelled.');

        // Restore inventory
        for (const item of sale.items) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (prod) {
            const newQty = prod.quantity + item.quantity;
            await tx.product.update({ where: { id: prod.id }, data: { quantity: newQty } });
            await tx.stockMovement.create({
              data: {
                productId: prod.id,
                type: 'CANCEL_RESTORE',
                quantityChange: item.quantity,
                previousQty: prod.quantity,
                newQty,
                referenceType: 'SALE',
                referenceId: sale.id,
                reason: `Cancelled invoice ${sale.invoiceNumber}: ${reason}`,
                userId: req.user!.id,
              },
            });
          }
        }

        // Reverse credit balance if credit sale
        if (sale.creditPaise > 0 && sale.customerId) {
          const customer = await tx.customer.findUnique({ where: { id: sale.customerId } });
          if (customer) {
            const newBal = Math.max(0, customer.creditBalancePaise - sale.creditPaise);
            await tx.customer.update({
              where: { id: customer.id },
              data: { creditBalancePaise: newBal },
            });
            await tx.creditTransaction.create({
              data: {
                customerId: customer.id,
                saleId: sale.id,
                type: 'CANCEL_REVERSAL',
                amountPaise: -sale.creditPaise,
                balanceAfterPaise: newBal,
                notes: `Reversal for cancelled invoice ${sale.invoiceNumber}`,
                userId: req.user!.id,
              },
            });
          }
        }

        await tx.sale.update({
          where: { id: sale.id },
          data: {
            status: 'CANCELLED',
            paymentStatus: sale.paidPaise > 0 ? 'REFUNDED' : 'CANCELLED',
            cancelledAt: new Date(),
            cancelledById: req.user!.id,
            cancelReason: reason,
          },
        });

        await tx.payment.updateMany({
          where: { saleId: sale.id, status: { in: ['INITIATED', 'PENDING'] } },
          data: { status: 'CANCELLED', failureReason: reason },
        });
      });

      await logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        action: 'SALE_CANCELLED',
        entityType: 'SALE',
        entityId: req.params.id,
        details: { reason },
      });

      res.json({ message: 'Invoice cancelled and stock restored.' });
    } catch (err) {
      next(err);
    }
  }
);

// Audited refund workflow (Owner only)
router.post('/:id/refund', authenticate, requireOwner, validateBody(refundSchema), async (req, res, next) => {
  try {
    const amountPaise = toPaise(req.body.amount);
    const { method, reason, restockItems } = req.body;

    const refund = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({
        where: { id: req.params.id },
        include: { items: true, refunds: true, payments: true },
      });
      if (!sale) throw new AppError(404, 'Invoice not found.');
      if (sale.status === 'CANCELLED') throw new AppError(400, 'Cannot refund a cancelled invoice.');

      const alreadyRefunded = sale.refunds.reduce((s, r) => s + r.amountPaise, 0);
      if (alreadyRefunded + amountPaise > sale.totalPaise) {
        throw new AppError(
          400,
          `Refund exceeds remaining invoice amount (max ₹${fromPaise(sale.totalPaise - alreadyRefunded).toFixed(2)}).`
        );
      }

      const createdRefund = await tx.refund.create({
        data: {
          saleId: sale.id,
          paymentId: sale.payments[0]?.id || null,
          amountPaise,
          method,
          reason,
          status: 'COMPLETED',
          processedById: req.user!.id,
        },
      });

      if (restockItems) {
        for (const item of sale.items) {
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (prod) {
            const newQty = prod.quantity + item.quantity;
            await tx.product.update({ where: { id: prod.id }, data: { quantity: newQty } });
            await tx.stockMovement.create({
              data: {
                productId: prod.id,
                type: 'REFUND_RESTORE',
                quantityChange: item.quantity,
                previousQty: prod.quantity,
                newQty,
                referenceType: 'REFUND',
                referenceId: createdRefund.id,
                reason: `Refund for ${sale.invoiceNumber}: ${reason}`,
                userId: req.user!.id,
              },
            });
          }
        }
      }

      const isFullRefund = alreadyRefunded + amountPaise >= sale.totalPaise;
      if (isFullRefund) {
        await tx.sale.update({
          where: { id: sale.id },
          data: { status: 'REFUNDED', paymentStatus: 'REFUNDED' },
        });
        await tx.payment.updateMany({
          where: { saleId: sale.id, status: 'SUCCESSFUL' },
          data: { status: 'REFUNDED' },
        });
      }

      return createdRefund;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: 'SALE_REFUNDED',
      entityType: 'SALE',
      entityId: req.params.id,
      details: { amount: req.body.amount, method, reason, restockItems },
    });

    res.status(201).json({ refund: { ...refund, amount: fromPaise(refund.amountPaise) } });
  } catch (err) {
    next(err);
  }
});

export default router;

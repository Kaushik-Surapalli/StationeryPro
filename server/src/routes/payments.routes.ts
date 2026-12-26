import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { authenticate, requireOwner, requirePermission } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { fromPaise } from '../utils/money';
import { logAudit } from '../utils/audit';
import { createNotification } from '../utils/notify';
import {
  computeHmacSha256,
  fetchRazorpayPaymentStatus,
  getActiveWebhookSecret,
  getPaymentProviderInfo,
  parseWebhookEvent,
  verifyHmacSignature,
} from '../services/paymentProvider';
import { env } from '../config/env';

const router = Router();

/**
 * Shared verified event processor.
 * Used by BOTH the real HMAC-authenticated webhook endpoint and active provider API polling.
 * Enforces:
 * 1. Event-level deduplication (eventId unique constraint)
 * 2. Exact expected amount & currency validation (mismatch -> MANUAL_REVIEW)
 * 3. Atomic update of Payment + Sale status + Notification + Audit Log
 */
async function applyVerifiedPaymentEvent(params: {
  paymentId?: string;
  providerOrderId?: string;
  providerQrId?: string;
  providerPaymentId?: string;
  eventId: string;
  eventType: string;
  provider: string;
  source: 'WEBHOOK' | 'API_VERIFY';
  signature: string | null;
  signatureValid: boolean;
  amountPaise: number;
  currency: string;
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  failureReason?: string;
  rawPayload: string;
}) {
  // Check event idempotency first
  const duplicate = await prisma.paymentEvent.findUnique({ where: { eventId: params.eventId } });
  if (duplicate) {
    return { duplicate: true, event: duplicate, payment: null, outcome: 'DUPLICATE_IGNORED' };
  }

  // Locate payment record
  let payment = params.paymentId
    ? await prisma.payment.findUnique({ where: { id: params.paymentId }, include: { sale: true } })
    : null;
  if (!payment && params.providerOrderId) {
    payment = await prisma.payment.findFirst({
      where: { providerOrderId: params.providerOrderId },
      include: { sale: true },
    });
  }
  if (!payment && params.providerQrId) {
    payment = await prisma.payment.findFirst({
      where: { providerQrId: params.providerQrId },
      include: { sale: true },
    });
  }

  if (!payment) {
    throw new AppError(404, 'No matching payment record found for this webhook event.');
  }

  // SECURITY: Verify amount & currency against the original bill!
  const currencyMismatch = params.currency.toUpperCase() !== payment.currency.toUpperCase();
  const amountMismatch = params.amountPaise !== payment.expectedAmountPaise;
  const requiresManualReview =
    params.status === 'SUCCESSFUL' && (amountMismatch || currencyMismatch);

  const finalStatus = requiresManualReview ? 'MANUAL_REVIEW' : params.status;

  const updatedPayment = await prisma.$transaction(async (tx) => {
    await tx.paymentEvent.create({
      data: {
        paymentId: payment!.id,
        eventId: params.eventId,
        provider: params.provider,
        eventType: params.eventType,
        source: params.source,
        signature: params.signature,
        signatureValid: params.signatureValid,
        amountPaise: params.amountPaise,
        currency: params.currency,
        statusResult: finalStatus,
        rawPayload: params.rawPayload,
      },
    });

    const isAlreadyFinalSuccess = payment!.status === 'SUCCESSFUL' && finalStatus !== 'REFUNDED';
    if (isAlreadyFinalSuccess) {
      return tx.payment.findUnique({ where: { id: payment!.id }, include: { sale: true } });
    }

    const updated = await tx.payment.update({
      where: { id: payment!.id },
      data: {
        status: finalStatus,
        receivedAmountPaise:
          finalStatus === 'SUCCESSFUL' || finalStatus === 'MANUAL_REVIEW' ? params.amountPaise : payment!.receivedAmountPaise,
        providerPaymentId: params.providerPaymentId || payment!.providerPaymentId,
        verifiedAt: finalStatus === 'SUCCESSFUL' ? new Date() : payment!.verifiedAt,
        verifiedBy: params.source,
        failureReason: requiresManualReview
          ? `SECURITY ALERT: Expected ₹${fromPaise(payment!.expectedAmountPaise).toFixed(2)} ${payment!.currency}, received ₹${fromPaise(params.amountPaise).toFixed(2)} ${params.currency}. Flagged for owner review.`
          : params.failureReason || payment!.failureReason,
      },
      include: { sale: true },
    });

    // Update parent Sale status from aggregate verified payments
    if (payment!.saleId) {
      const siblingPayments = await tx.payment.findMany({ where: { saleId: payment!.saleId } });
      const totalVerifiedPaid = siblingPayments
        .filter((p) => p.status === 'SUCCESSFUL')
        .reduce((sum, p) => sum + p.receivedAmountPaise, 0);
      const sale = await tx.sale.findUnique({ where: { id: payment!.saleId } });

      if (sale) {
        let newSalePayStatus = sale.paymentStatus;
        let newSaleStatus = sale.status;

        if (finalStatus === 'MANUAL_REVIEW') {
          newSalePayStatus = 'MANUAL_REVIEW';
          newSaleStatus = 'PENDING_PAYMENT';
        } else if (finalStatus === 'FAILED') {
          newSalePayStatus = totalVerifiedPaid > 0 ? 'PARTIAL' : 'FAILED';
        } else if (finalStatus === 'REFUNDED') {
          newSalePayStatus = 'REFUNDED';
          newSaleStatus = 'REFUNDED';
        } else if (totalVerifiedPaid >= sale.totalPaise) {
          newSalePayStatus = 'SUCCESSFUL';
          newSaleStatus = 'COMPLETED';
        } else if (totalVerifiedPaid > 0) {
          newSalePayStatus = 'PARTIAL';
          newSaleStatus = 'PENDING_PAYMENT';
        }

        await tx.sale.update({
          where: { id: sale.id },
          data: {
            paidPaise: totalVerifiedPaid,
            paymentStatus: newSalePayStatus,
            status: newSaleStatus,
          },
        });
      }
    }

    // Emit notification
    const invoiceLabel = payment!.sale?.invoiceNumber || payment!.id.slice(-8);
    if (finalStatus === 'SUCCESSFUL') {
      await createNotification(
        {
          type: 'PAYMENT_SUCCESS',
          severity: 'SUCCESS',
          title: `Payment verified: ${invoiceLabel}`,
          message: `₹${fromPaise(params.amountPaise).toFixed(2)} confirmed via signed ${params.provider} ${params.source.toLowerCase()}. Ref: ${params.providerPaymentId || params.eventId}`,
          entityType: 'PAYMENT',
          entityId: payment!.id,
          dedupKey: `PAY_OK_${payment!.id}_${params.eventId}`,
        },
        tx
      );
    } else if (finalStatus === 'MANUAL_REVIEW') {
      await createNotification(
        {
          type: 'PAYMENT_REVIEW',
          severity: 'WARNING',
          title: `Amount mismatch detected: ${invoiceLabel}`,
          message: `Expected ₹${fromPaise(payment!.expectedAmountPaise).toFixed(2)}, webhook reported ₹${fromPaise(params.amountPaise).toFixed(2)}. Manual review required.`,
          entityType: 'PAYMENT',
          entityId: payment!.id,
          dedupKey: `PAY_REV_${params.eventId}`,
        },
        tx
      );
    } else if (finalStatus === 'FAILED') {
      await createNotification(
        {
          type: 'PAYMENT_FAILED',
          severity: 'ERROR',
          title: `Payment failed: ${invoiceLabel}`,
          message: params.failureReason || 'Payment declined or expired. Do NOT hand over goods.',
          entityType: 'PAYMENT',
          entityId: payment!.id,
          dedupKey: `PAY_FAIL_${params.eventId}`,
        },
        tx
      );
    }

    return updated;
  });

  await logAudit({
    userName: `${params.provider} ${params.source}`,
    action: `PAYMENT_${finalStatus}`,
    entityType: 'PAYMENT',
    entityId: payment.id,
    details: {
      eventId: params.eventId,
      expectedPaise: payment.expectedAmountPaise,
      receivedPaise: params.amountPaise,
      signatureValid: params.signatureValid,
      outcome: requiresManualReview ? 'AMOUNT_OR_CURRENCY_MISMATCH' : finalStatus,
    },
  });

  return {
    duplicate: false,
    outcome: finalStatus,
    amountMismatch: requiresManualReview,
    payment: updatedPayment,
  };
}

// Public webhook endpoint (authenticated via HMAC-SHA256 signature on RAW body bytes)
router.post('/webhook', async (req, res, next) => {
  try {
    const rawBody = req.rawBody;
    if (!rawBody || rawBody.length === 0) {
      res.status(400).json({ error: 'Empty webhook body.' });
      return;
    }

    const rzpSig = req.header('X-Razorpay-Signature');
    const sbxSig = req.header('X-StationeryPro-Signature');
    const receivedSig = rzpSig || sbxSig;
    const providerHint = rzpSig ? 'RAZORPAY' : 'SANDBOX';
    const secret = getActiveWebhookSecret(providerHint);

    const isValid = verifyHmacSignature(rawBody, receivedSig, secret);
    if (!isValid) {
      await logAudit({
        userName: 'UNVERIFIED_WEBHOOK',
        action: 'WEBHOOK_SIGNATURE_REJECTED',
        entityType: 'PAYMENT',
        details: { providerHint, hasSignature: Boolean(receivedSig), ip: req.ip },
      });
      res.status(401).json({ error: 'Invalid webhook HMAC-SHA256 signature.' });
      return;
    }

    let parsedBody: any;
    try {
      parsedBody = JSON.parse(rawBody.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Malformed JSON webhook payload.' });
      return;
    }

    const event = parseWebhookEvent(parsedBody);
    if (!event) {
      res.status(400).json({ error: 'Unsupported webhook event payload schema.' });
      return;
    }

    const result = await applyVerifiedPaymentEvent({
      providerOrderId: event.providerOrderId,
      providerQrId: event.providerQrId,
      providerPaymentId: event.providerPaymentId,
      eventId: event.eventId,
      eventType: event.eventType,
      provider: providerHint,
      source: 'WEBHOOK',
      signature: receivedSig || null,
      signatureValid: true,
      amountPaise: event.amountPaise,
      currency: event.currency,
      status: event.status,
      failureReason: event.failureReason,
      rawPayload: rawBody.toString('utf8'),
    });

    res.status(200).json({
      received: true,
      duplicate: result.duplicate,
      outcome: result.outcome,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/provider-info', authenticate, (_req, res) => {
  res.json(getPaymentProviderInfo());
});

router.get('/', authenticate, requirePermission('payments'), async (req, res, next) => {
  try {
    const status = String(req.query.status || '').trim();
    const method = String(req.query.method || '').trim();
    const search = String(req.query.search || '').trim();

    const where: any = {};
    if (status) where.status = status;
    if (method) where.method = method;
    if (search) {
      where.OR = [
        { providerOrderId: { contains: search, mode: 'insensitive' } },
        { providerPaymentId: { contains: search, mode: 'insensitive' } },
        { sale: { invoiceNumber: { contains: search, mode: 'insensitive' } } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const payments = await prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        sale: { select: { id: true, invoiceNumber: true, totalPaise: true, status: true } },
        customer: { select: { id: true, name: true, phone: true } },
        events: { orderBy: { processedAt: 'desc' } },
        reconciledBy: { select: { name: true } },
      },
    });

    const summary = {
      total: payments.length,
      successful: payments.filter((p) => p.status === 'SUCCESSFUL').length,
      pending: payments.filter((p) => p.status === 'PENDING' || p.status === 'INITIATED').length,
      failed: payments.filter((p) => p.status === 'FAILED').length,
      manualReview: payments.filter((p) => p.status === 'MANUAL_REVIEW').length,
      verifiedVolume: fromPaise(
        payments.filter((p) => p.status === 'SUCCESSFUL').reduce((s, p) => s + p.receivedAmountPaise, 0)
      ),
    };

    res.json({
      providerInfo: getPaymentProviderInfo(),
      summary,
      payments: payments.map((p) => ({
        id: p.id,
        saleId: p.saleId,
        invoiceNumber: p.sale?.invoiceNumber || null,
        customerName: p.customer?.name || 'Walk-in Customer',
        method: p.method,
        provider: p.provider,
        mode: p.mode,
        status: p.status,
        expectedAmount: fromPaise(p.expectedAmountPaise),
        expectedAmountPaise: p.expectedAmountPaise,
        receivedAmount: fromPaise(p.receivedAmountPaise),
        currency: p.currency,
        providerOrderId: p.providerOrderId,
        providerPaymentId: p.providerPaymentId,
        providerQrId: p.providerQrId,
        qrPayload: p.qrPayload,
        verifiedAt: p.verifiedAt,
        verifiedBy: p.verifiedBy,
        failureReason: p.failureReason,
        reconciledAt: p.reconciledAt,
        reconciledByName: p.reconciledBy?.name || null,
        notes: p.notes,
        createdAt: p.createdAt,
        events: p.events.map((ev) => ({
          id: ev.id,
          eventId: ev.eventId,
          provider: ev.provider,
          eventType: ev.eventType,
          source: ev.source,
          signatureValid: ev.signatureValid,
          amount: ev.amountPaise !== null ? fromPaise(ev.amountPaise) : null,
          statusResult: ev.statusResult,
          processedAt: ev.processedAt,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, requirePermission('payments'), async (req, res, next) => {
  try {
    const p = await prisma.payment.findUnique({
      where: { id: req.params.id },
      include: {
        sale: { select: { id: true, invoiceNumber: true, totalPaise: true, paymentStatus: true, status: true } },
        customer: { select: { id: true, name: true, phone: true } },
        events: { orderBy: { processedAt: 'desc' } },
      },
    });
    if (!p) throw new AppError(404, 'Payment record not found.');
    res.json({
      payment: {
        ...p,
        expectedAmount: fromPaise(p.expectedAmountPaise),
        receivedAmount: fromPaise(p.receivedAmountPaise),
        invoiceNumber: p.sale?.invoiceNumber || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Active server-side status check against gateway (never trusts frontend status!)
router.post('/:id/verify', authenticate, requirePermission('payments'), async (req, res, next) => {
  try {
    const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
    if (!payment) throw new AppError(404, 'Payment not found.');

    if (payment.status === 'SUCCESSFUL') {
      res.json({ message: 'Payment is already verified as SUCCESSFUL.', status: payment.status, payment });
      return;
    }

    if (payment.provider === 'RAZORPAY' && payment.providerPaymentId) {
      const live = await fetchRazorpayPaymentStatus(payment.providerPaymentId);
      if (!live) {
        throw new AppError(502, 'Could not reach Razorpay verification API. Try again shortly.');
      }
      const result = await applyVerifiedPaymentEvent({
        paymentId: payment.id,
        providerPaymentId: payment.providerPaymentId,
        eventId: `api_verify_${payment.providerPaymentId}_${Date.now()}`,
        eventType: `api.verify.${live.status.toLowerCase()}`,
        provider: 'RAZORPAY',
        source: 'API_VERIFY',
        signature: null,
        signatureValid: true,
        amountPaise: live.amountPaise,
        currency: live.currency,
        status: live.status,
        rawPayload: JSON.stringify(live),
      });
      res.json({ message: `Verified via Razorpay API: ${result.outcome}`, status: result.outcome });
      return;
    }

    res.json({
      message:
        payment.mode === 'SANDBOX'
          ? 'SANDBOX payment is still awaiting a signed webhook event. Use the Sandbox Webhook Simulator to test confirmation.'
          : 'No confirmed payment event received from provider yet. Do NOT trust screenshots.',
      status: payment.status,
      verified: false,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * SANDBOX-ONLY Webhook Simulator
 * Sends a REAL HMAC-SHA256 signed payload through the exact same verification pipeline
 * used in production! Blocked if payment.mode === 'LIVE'.
 */
const simulateSchema = z.object({
  outcome: z.enum(['SUCCESSFUL', 'FAILED', 'AMOUNT_MISMATCH', 'DUPLICATE_WEBHOOK']),
  overrideAmountPaise: z.number().int().positive().optional(),
});

router.post(
  '/:id/sandbox-simulate',
  authenticate,
  requirePermission('payments'),
  validateBody(simulateSchema),
  async (req, res, next) => {
    try {
      const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
      if (!payment) throw new AppError(404, 'Payment not found.');
      if (payment.mode !== 'SANDBOX') {
        throw new AppError(403, 'Sandbox simulation is disabled for LIVE payments.');
      }

      const { outcome, overrideAmountPaise } = req.body;
      let eventId = `evt_sbx_${crypto.randomBytes(6).toString('hex')}`;
      let amountPaise = payment.expectedAmountPaise;
      let status: 'SUCCESSFUL' | 'FAILED' = 'SUCCESSFUL';
      let eventType = 'payment.captured';
      let failureReason: string | undefined;

      if (outcome === 'FAILED') {
        status = 'FAILED';
        eventType = 'payment.failed';
        failureReason = 'Simulated UPI failure: Insufficient funds or customer declined.';
      } else if (outcome === 'AMOUNT_MISMATCH') {
        status = 'SUCCESSFUL';
        eventType = 'payment.captured';
        amountPaise = overrideAmountPaise || Math.max(100, payment.expectedAmountPaise - 5000);
      } else if (outcome === 'DUPLICATE_WEBHOOK') {
        const lastEvent = await prisma.paymentEvent.findFirst({
          where: { paymentId: payment.id },
          orderBy: { processedAt: 'desc' },
        });
        eventId = lastEvent ? lastEvent.eventId : eventId;
      }

      const payloadObj = {
        eventId,
        eventType,
        providerOrderId: payment.providerOrderId,
        providerPaymentId: payment.providerPaymentId || `pay_sbx_${crypto.randomBytes(6).toString('hex')}`,
        amountPaise,
        currency: payment.currency,
        status,
        failureReason,
        simulated: true,
      };
      const rawBody = JSON.stringify(payloadObj);
      const signature = computeHmacSha256(rawBody, env.sandboxWebhookSecret);
      const signatureValid = verifyHmacSignature(rawBody, signature, env.sandboxWebhookSecret);

      const result = await applyVerifiedPaymentEvent({
        paymentId: payment.id,
        providerOrderId: payment.providerOrderId || undefined,
        providerPaymentId: payloadObj.providerPaymentId,
        eventId,
        eventType,
        provider: 'SANDBOX',
        source: 'WEBHOOK',
        signature,
        signatureValid,
        amountPaise,
        currency: payment.currency,
        status,
        failureReason,
        rawPayload: rawBody,
      });

      res.json({
        simulated: true,
        mode: 'SANDBOX',
        hmacVerified: signatureValid,
        duplicate: result.duplicate,
        outcome: result.outcome,
        message: result.duplicate
          ? 'Duplicate webhook safely ignored (idempotency verified).'
          : result.outcome === 'MANUAL_REVIEW'
            ? 'Amount mismatch caught! Payment flagged for MANUAL_REVIEW.'
            : `SANDBOX signed webhook processed: ${result.outcome}.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Owner-only manual reconciliation for MANUAL_REVIEW / bank-statement-verified payments
router.post(
  '/:id/reconcile',
  authenticate,
  requireOwner,
  validateBody(
    z.object({
      action: z.enum(['MARK_SUCCESSFUL', 'MARK_FAILED', 'CANCEL']),
      bankReference: z.string().min(3).max(120),
      notes: z.string().min(3).max(300),
    })
  ),
  async (req, res, next) => {
    try {
      const { action, bankReference, notes } = req.body;
      const newStatus =
        action === 'MARK_SUCCESSFUL' ? 'SUCCESSFUL' : action === 'MARK_FAILED' ? 'FAILED' : 'CANCELLED';

      const payment = await prisma.payment.findUnique({ where: { id: req.params.id }, include: { sale: true } });
      if (!payment) throw new AppError(404, 'Payment not found.');

      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: newStatus,
            receivedAmountPaise: newStatus === 'SUCCESSFUL' ? payment.expectedAmountPaise : payment.receivedAmountPaise,
            providerPaymentId: bankReference,
            reconciledAt: new Date(),
            reconciledById: req.user!.id,
            verifiedAt: newStatus === 'SUCCESSFUL' ? new Date() : payment.verifiedAt,
            verifiedBy: 'MANUAL_RECONCILE',
            notes,
          },
        });

        await tx.paymentEvent.create({
          data: {
            paymentId: payment.id,
            eventId: `recon_${payment.id}_${Date.now()}`,
            provider: payment.provider,
            eventType: `manual.reconcile.${newStatus.toLowerCase()}`,
            source: 'MANUAL_RECONCILE',
            signatureValid: true,
            amountPaise: payment.expectedAmountPaise,
            currency: payment.currency,
            statusResult: newStatus,
            rawPayload: JSON.stringify({ by: req.user!.name, bankReference, notes, action }),
          },
        });

        if (payment.saleId) {
          const siblings = await tx.payment.findMany({ where: { saleId: payment.saleId } });
          const paidTotal = siblings
            .filter((s) => s.status === 'SUCCESSFUL')
            .reduce((sum, s) => sum + s.receivedAmountPaise, 0);
          const sale = await tx.sale.findUnique({ where: { id: payment.saleId } });
          if (sale) {
            await tx.sale.update({
              where: { id: sale.id },
              data: {
                paidPaise: paidTotal,
                paymentStatus: paidTotal >= sale.totalPaise ? 'SUCCESSFUL' : newStatus,
                status: paidTotal >= sale.totalPaise ? 'COMPLETED' : sale.status,
              },
            });
          }
        }
      });

      await logAudit({
        userId: req.user!.id,
        userName: req.user!.name,
        action: 'PAYMENT_MANUALLY_RECONCILED',
        entityType: 'PAYMENT',
        entityId: payment.id,
        details: { action, bankReference, notes },
      });

      res.json({ message: `Payment reconciled as ${newStatus}.` });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

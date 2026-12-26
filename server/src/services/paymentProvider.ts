import crypto from 'crypto';
import { env, isRazorpayConfigured } from '../config/env';

export interface CreatePaymentOrderInput {
  paymentId: string;
  saleId?: string | null;
  invoiceNumber?: string;
  amountPaise: number;
  currency: string;
  upiVpa: string;
  merchantName: string;
}

export interface CreatePaymentOrderResult {
  provider: 'SANDBOX' | 'RAZORPAY';
  mode: 'SANDBOX' | 'LIVE';
  providerOrderId: string;
  providerQrId: string;
  qrPayload: string; // UPI deep-link URI string
  note: string;
}

export interface VerifiedWebhookPayload {
  eventId: string;
  eventType: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  providerQrId?: string;
  amountPaise: number;
  currency: string;
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'CANCELLED' | 'REFUNDED';
  failureReason?: string;
}

/**
 * Generates an HMAC-SHA256 hex digest over the raw request body bytes.
 */
export function computeHmacSha256(rawBody: Buffer | string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Constant-time HMAC-SHA256 signature verification to prevent timing attacks.
 */
export function verifyHmacSignature(
  rawBody: Buffer | string,
  signature: string | undefined,
  secret: string
): boolean {
  if (!signature || !secret) return false;
  const expected = computeHmacSha256(rawBody, secret);
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function getActiveWebhookSecret(provider: string): string {
  if (provider === 'RAZORPAY' && isRazorpayConfigured()) {
    return env.razorpayWebhookSecret;
  }
  return env.sandboxWebhookSecret;
}

/**
 * Creates a UPI / payment gateway order request.
 * Uses Razorpay API if credentials are configured and PAYMENT_PROVIDER=RAZORPAY;
 * otherwise falls back transparently to clearly-labelled SANDBOX mode.
 */
export async function createProviderPaymentOrder(
  input: CreatePaymentOrderInput
): Promise<CreatePaymentOrderResult> {
  const amountRupees = (input.amountPaise / 100).toFixed(2);
  const useRazorpay = env.paymentProvider === 'RAZORPAY' && isRazorpayConfigured();

  if (useRazorpay) {
    // Razorpay Dynamic UPI Order creation (official Orders API)
    const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.invoiceNumber || input.paymentId,
        notes: {
          paymentId: input.paymentId,
          saleId: input.saleId || '',
        },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Razorpay order creation failed: ${resp.status} ${errText}`);
    }

    const data = (await resp.json()) as { id: string };
    const qrPayload = `upi://pay?pa=${encodeURIComponent(input.upiVpa)}&pn=${encodeURIComponent(
      input.merchantName
    )}&am=${amountRupees}&cu=${input.currency}&tr=${encodeURIComponent(data.id)}&tn=${encodeURIComponent(
      input.invoiceNumber || 'StationeryPro Bill'
    )}`;

    return {
      provider: 'RAZORPAY',
      mode: env.razorpayKeyId.startsWith('rzp_live_') ? 'LIVE' : 'SANDBOX',
      providerOrderId: data.id,
      providerQrId: `qr_${data.id}`,
      qrPayload,
      note: 'Order created via Razorpay API. Awaiting signed webhook confirmation.',
    };
  }

  // SANDBOX mode (clearly labeled — never represents real bank confirmation)
  const suffix = crypto.randomBytes(6).toString('hex');
  const orderId = `order_sbx_${suffix}`;
  const qrId = `qr_sbx_${suffix}`;
  const qrPayload = `upi://pay?pa=${encodeURIComponent(input.upiVpa)}&pn=${encodeURIComponent(
    input.merchantName
  )}&am=${amountRupees}&cu=${input.currency}&tr=${encodeURIComponent(orderId)}&tn=${encodeURIComponent(
    `SANDBOX ${input.invoiceNumber || 'Bill'}`
  )}`;

  return {
    provider: 'SANDBOX',
    mode: 'SANDBOX',
    providerOrderId: orderId,
    providerQrId: qrId,
    qrPayload,
    note: 'SANDBOX MODE: Simulated payment request. Real bank verification requires configured Razorpay API keys.',
  };
}

/**
 * Fetches live payment status directly from Razorpay when configured.
 */
export async function fetchRazorpayPaymentStatus(providerPaymentId: string): Promise<{
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'REFUNDED';
  amountPaise: number;
  currency: string;
} | null> {
  if (!isRazorpayConfigured()) return null;
  const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
  const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(providerPaymentId)}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { status: string; amount: number; currency: string };
  let status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'REFUNDED' = 'PENDING';
  if (data.status === 'captured') status = 'SUCCESSFUL';
  else if (data.status === 'failed') status = 'FAILED';
  else if (data.status === 'refunded') status = 'REFUNDED';
  return { status, amountPaise: data.amount, currency: data.currency };
}

/**
 * Parses both Razorpay-style webhooks (payload.payment.entity) and StationeryPro Sandbox webhooks.
 */
export function parseWebhookEvent(body: any): VerifiedWebhookPayload | null {
  if (!body || typeof body !== 'object') return null;

  // Razorpay official webhook payload format
  if (body.event && body.payload?.payment?.entity) {
    const entity = body.payload.payment.entity;
    const eventType = String(body.event);
    let status: VerifiedWebhookPayload['status'] = 'PENDING';
    if (eventType === 'payment.captured' || eventType === 'qr_code.credited') status = 'SUCCESSFUL';
    else if (eventType === 'payment.failed') status = 'FAILED';
    else if (eventType === 'refund.processed') status = 'REFUNDED';

    return {
      eventId: String(body.event_id || `rzp_${entity.id}_${eventType}`),
      eventType,
      providerOrderId: entity.order_id ? String(entity.order_id) : undefined,
      providerPaymentId: entity.id ? String(entity.id) : undefined,
      providerQrId: entity.qr_code_id ? String(entity.qr_code_id) : undefined,
      amountPaise: Number(entity.amount),
      currency: String(entity.currency || 'INR'),
      status,
      failureReason: entity.error_description ? String(entity.error_description) : undefined,
    };
  }

  // Normalized sandbox / generic provider payload
  if (body.eventId && body.eventType && Number.isFinite(Number(body.amountPaise))) {
    const allowed = ['SUCCESSFUL', 'FAILED', 'PENDING', 'CANCELLED', 'REFUNDED'];
    const rawStatus = String(body.status || 'PENDING').toUpperCase();
    return {
      eventId: String(body.eventId),
      eventType: String(body.eventType),
      providerOrderId: body.providerOrderId ? String(body.providerOrderId) : undefined,
      providerPaymentId: body.providerPaymentId ? String(body.providerPaymentId) : undefined,
      providerQrId: body.providerQrId ? String(body.providerQrId) : undefined,
      amountPaise: Math.round(Number(body.amountPaise)),
      currency: String(body.currency || 'INR'),
      status: (allowed.includes(rawStatus) ? rawStatus : 'PENDING') as VerifiedWebhookPayload['status'],
      failureReason: body.failureReason ? String(body.failureReason) : undefined,
    };
  }

  return null;
}

export function getPaymentProviderInfo() {
  const razorpayReady = isRazorpayConfigured();
  return {
    configuredProvider: env.paymentProvider,
    activeProvider: env.paymentProvider === 'RAZORPAY' && razorpayReady ? 'RAZORPAY' : 'SANDBOX',
    mode: env.paymentProvider === 'RAZORPAY' && razorpayReady && env.razorpayKeyId.startsWith('rzp_live_')
      ? 'LIVE'
      : 'SANDBOX',
    razorpayConfigured: razorpayReady,
    webhookEndpoint: '/api/payments/webhook',
  };
}

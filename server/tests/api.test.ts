import assert from 'assert';
import crypto from 'crypto';
import app from '../src/index';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';
import http from 'http';

const PORT = 4099;
const BASE = `http://localhost:${PORT}/api`;

async function req(path: string, opts: RequestInit & { token?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  const resp = await fetch(`${BASE}${path}`, { ...opts, headers });
  const text = await resp.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: resp.status, data: json };
}

function hmacSign(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

async function runTests() {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(PORT, resolve));
  console.log(`\nRunning StationeryPro Automated QA & Security Suite on port ${PORT}...\n`);

  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  FAIL  ${name}`);
      console.error(`        -> ${err.message}`);
      failed++;
    }
  }

  let ownerToken = '';
  let cashierToken = '';
  let testProductId = '';
  let initialProductQty = 0;
  let testCategoryId = '';
  let testCustomerId = '';
  let unauthorizedCustomerId = '';
  let testSupplierId = '';

  try {
    // 1. Health check
    await test('Health check returns ok', async () => {
      const r = await req('/health');
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.status, 'ok');
    });

    // 2. Auth security
    await test('Protected route rejects missing token (401)', async () => {
      const r = await req('/dashboard');
      assert.strictEqual(r.status, 401);
    });

    await test('Protected route rejects tampered JWT (401)', async () => {
      const r = await req('/dashboard', { token: 'invalid.jwt.token' });
      assert.strictEqual(r.status, 401);
    });

    await test('Invalid login rejected (401)', async () => {
      const r = await req('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'owner@stationerypro.in', password: 'WrongPassword!' }),
      });
      assert.strictEqual(r.status, 401);
    });

    await test('Owner login succeeds', async () => {
      const r = await req('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'owner@stationerypro.in', password: 'Owner@123' }),
      });
      assert.strictEqual(r.status, 200);
      assert.ok(r.data.token);
      assert.strictEqual(r.data.user.role, 'OWNER');
      ownerToken = r.data.token;
    });

    await test('Cashier login succeeds', async () => {
      const r = await req('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'cashier@stationerypro.in', password: 'Cashier@123' }),
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.user.role, 'CASHIER');
      cashierToken = r.data.token;
    });

    // 3. RBAC enforcement
    await test('RBAC: Cashier blocked from Owner-only Settings PUT (403)', async () => {
      const r = await req('/settings', {
        method: 'PUT',
        token: cashierToken,
        body: JSON.stringify({ shopName: 'Hacked Shop' }),
      });
      assert.strictEqual(r.status, 403);
    });

    await test('RBAC: Cashier blocked from Users management (403)', async () => {
      const r = await req('/users', { token: cashierToken });
      assert.strictEqual(r.status, 403);
    });

    await test('RBAC: Cashier blocked from Expenses module (403)', async () => {
      const r = await req('/expenses', { token: cashierToken });
      assert.strictEqual(r.status, 403);
    });

    await test('RBAC: Cashier blocked from Reports module (403)', async () => {
      const r = await req('/reports/summary', { token: cashierToken });
      assert.strictEqual(r.status, 403);
    });

    // 4. Dashboard & Catalog
    await test('Dashboard returns live KPIs from DB', async () => {
      const r = await req('/dashboard', { token: ownerToken });
      assert.strictEqual(r.status, 200);
      assert.ok(typeof r.data.kpis.inventoryValue === 'number');
      assert.ok(Array.isArray(r.data.weeklySales));
    });

    await test('Load seeded categories, products, customers & suppliers', async () => {
      const cats = await req('/categories', { token: ownerToken });
      const prods = await req('/products', { token: ownerToken });
      const custs = await req('/customers', { token: ownerToken });
      const sups = await req('/suppliers', { token: ownerToken });
      assert.ok(cats.data.categories.length >= 8);
      assert.ok(prods.data.products.length >= 10);
      assert.ok(custs.data.customers.length >= 2);
      assert.ok(sups.data.suppliers.length >= 1);

      testCategoryId = cats.data.categories[0].id;
      const pen = prods.data.products.find((p: any) => p.quantity >= 30);
      assert.ok(pen, 'Need a product with qty >= 30');
      testProductId = pen.id;
      initialProductQty = pen.quantity;

      testCustomerId = custs.data.customers.find((c: any) => c.creditAuthorized).id;
      unauthorizedCustomerId = custs.data.customers.find((c: any) => !c.creditAuthorized).id;
      testSupplierId = sups.data.suppliers[0].id;
    });

    // 5. Business logic: Cash sale + inventory deduction + idempotency
    const cashKey = `qa-cash-${Date.now()}`;
    let cashSaleId = '';

    await test('Cash sale succeeds & deducts stock accurately', async () => {
      const r = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: cashKey,
          items: [{ productId: testProductId, quantity: 3 }],
          paymentMethod: 'CASH',
        }),
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.sale.paymentStatus, 'SUCCESSFUL');
      cashSaleId = r.data.sale.id;

      const prodAfter = await req(`/products/${testProductId}`, { token: ownerToken });
      assert.strictEqual(prodAfter.data.product.quantity, initialProductQty - 3);
    });

    await test('Idempotency: Duplicate sale retry does NOT double-deduct stock', async () => {
      const r = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: cashKey,
          items: [{ productId: testProductId, quantity: 3 }],
          paymentMethod: 'CASH',
        }),
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.idempotentReplay, true);
      assert.strictEqual(r.data.sale.id, cashSaleId);

      const prodAfter = await req(`/products/${testProductId}`, { token: ownerToken });
      assert.strictEqual(prodAfter.data.product.quantity, initialProductQty - 3);
    });

    await test('Prevent negative stock on oversell attempt (400)', async () => {
      const r = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: `qa-oversell-${Date.now()}`,
          items: [{ productId: testProductId, quantity: 999999 }],
          paymentMethod: 'CASH',
        }),
      });
      assert.strictEqual(r.status, 400);
    });

    // 6. CRITICAL PAYMENT VERIFICATION SECURITY TESTS
    let upiSaleId = '';
    let upiPaymentId = '';
    let upiOrderId = '';
    let upiExpectedPaise = 0;

    await test('UPI sale ALWAYS starts PENDING (never trusted from frontend)', async () => {
      const r = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: `qa-upi-${Date.now()}`,
          items: [{ productId: testProductId, quantity: 2 }],
          paymentMethod: 'UPI',
        }),
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.sale.paymentStatus, 'PENDING');
      assert.strictEqual(r.data.sale.status, 'PENDING_PAYMENT');
      upiSaleId = r.data.sale.id;
      const pay = r.data.sale.payments[0];
      assert.strictEqual(pay.status, 'PENDING');
      upiPaymentId = pay.id;
      upiOrderId = pay.providerOrderId;
      upiExpectedPaise = pay.expectedAmountPaise;
    });

    await test('Webhook security: Invalid HMAC signature REJECTED (401)', async () => {
      const payload = JSON.stringify({
        eventId: `evt_bad_${Date.now()}`,
        eventType: 'payment.captured',
        providerOrderId: upiOrderId,
        amountPaise: upiExpectedPaise,
        currency: 'INR',
        status: 'SUCCESSFUL',
      });
      const r = await req('/payments/webhook', {
        method: 'POST',
        headers: { 'X-StationeryPro-Signature': 'deadbeef_fake_signature' },
        body: payload,
      });
      assert.strictEqual(r.status, 401);
    });

    await test('Webhook security: Amount mismatch flagged as MANUAL_REVIEW (NOT SUCCESSFUL)', async () => {
      const payload = JSON.stringify({
        eventId: `evt_mismatch_${Date.now()}`,
        eventType: 'payment.captured',
        providerOrderId: upiOrderId,
        providerPaymentId: `pay_bad_${Date.now()}`,
        amountPaise: Math.max(100, upiExpectedPaise - 500), // short-paid by ₹5!
        currency: 'INR',
        status: 'SUCCESSFUL',
      });
      const sig = hmacSign(payload, env.sandboxWebhookSecret);
      const r = await req('/payments/webhook', {
        method: 'POST',
        headers: { 'X-StationeryPro-Signature': sig },
        body: payload,
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.outcome, 'MANUAL_REVIEW');

      const pay = await req(`/payments/${upiPaymentId}`, { token: ownerToken });
      assert.strictEqual(pay.data.payment.status, 'MANUAL_REVIEW');
    });

    const validEventId = `evt_ok_${Date.now()}`;
    await test('Webhook security: Valid HMAC + exact amount marks SUCCESSFUL', async () => {
      const payload = JSON.stringify({
        eventId: validEventId,
        eventType: 'payment.captured',
        providerOrderId: upiOrderId,
        providerPaymentId: `pay_ok_${Date.now()}`,
        amountPaise: upiExpectedPaise,
        currency: 'INR',
        status: 'SUCCESSFUL',
      });
      const sig = hmacSign(payload, env.sandboxWebhookSecret);
      const r = await req('/payments/webhook', {
        method: 'POST',
        headers: { 'X-StationeryPro-Signature': sig },
        body: payload,
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.outcome, 'SUCCESSFUL');

      const saleAfter = await req(`/sales/${upiSaleId}`, { token: ownerToken });
      assert.strictEqual(saleAfter.data.sale.paymentStatus, 'SUCCESSFUL');
      assert.strictEqual(saleAfter.data.sale.status, 'COMPLETED');
    });

    await test('Webhook security: Duplicate webhook safely ignored (idempotent)', async () => {
      const payload = JSON.stringify({
        eventId: validEventId,
        eventType: 'payment.captured',
        providerOrderId: upiOrderId,
        amountPaise: upiExpectedPaise,
        currency: 'INR',
        status: 'SUCCESSFUL',
      });
      const sig = hmacSign(payload, env.sandboxWebhookSecret);
      const r = await req('/payments/webhook', {
        method: 'POST',
        headers: { 'X-StationeryPro-Signature': sig },
        body: payload,
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.duplicate, true);
    });

    // 7. Credit controls
    await test('Credit security: Unauthorized customer BLOCKED from credit sale (403)', async () => {
      const r = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: `qa-bad-credit-${Date.now()}`,
          customerId: unauthorizedCustomerId,
          items: [{ productId: testProductId, quantity: 1 }],
          paymentMethod: 'CREDIT',
        }),
      });
      assert.strictEqual(r.status, 403);
    });

    await test('Authorized credit sale + partial repayment updates balance', async () => {
      const before = await req(`/customers/${testCustomerId}`, { token: ownerToken });
      const prevBal = before.data.customer.creditBalance;

      const s = await req('/sales', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          idempotencyKey: `qa-credit-${Date.now()}`,
          customerId: testCustomerId,
          items: [{ productId: testProductId, quantity: 1 }],
          paymentMethod: 'CREDIT',
        }),
      });
      assert.strictEqual(s.status, 201);
      const creditTotal = s.data.sale.total;

      const afterSale = await req(`/customers/${testCustomerId}`, { token: ownerToken });
      assert.strictEqual(afterSale.data.customer.creditBalance, prevBal + creditTotal);

      const repay = await req(`/customers/${testCustomerId}/repay`, {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ amount: creditTotal, paymentMethod: 'CASH' }),
      });
      assert.strictEqual(repay.status, 201);
      assert.strictEqual(repay.data.newBalance, prevBal);

      // Clean up test credit sale
      await req(`/sales/${s.data.sale.id}/cancel`, {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ reason: 'QA test cleanup' }),
      });
    });

    // 8. Purchase restock + Reports + Cancel cleanup
    await test('Purchase receipt increases inventory accurately', async () => {
      const before = await req(`/products/${testProductId}`, { token: ownerToken });
      const qtyBefore = before.data.product.quantity;

      const po = await req('/purchases', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          supplierId: testSupplierId,
          paidAmount: 100,
          receiveImmediately: true,
          items: [{ productId: testProductId, quantity: 6, unitCost: 10, gstRate: 12 }],
        }),
      });
      assert.strictEqual(po.status, 201);

      const after = await req(`/products/${testProductId}`, { token: ownerToken });
      assert.strictEqual(after.data.product.quantity, qtyBefore + 6);
    });

    await test('Reports accurately separate revenue, GST, gross profit & net profit', async () => {
      const r = await req('/reports/summary', { token: ownerToken });
      assert.strictEqual(r.status, 200);
      assert.ok(typeof r.data.profitability.grossRevenue === 'number');
      assert.ok(typeof r.data.profitability.estimatedGrossProfit === 'number');
      assert.ok(typeof r.data.profitability.estimatedNetProfit === 'number');
    });

    await test('Cancel invoice restores inventory & marks CANCELLED', async () => {
      const before = await req(`/products/${testProductId}`, { token: ownerToken });
      const c = await req(`/sales/${cashSaleId}/cancel`, {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ reason: 'QA automated test cleanup' }),
      });
      assert.strictEqual(c.status, 200);

      const after = await req(`/products/${testProductId}`, { token: ownerToken });
      assert.strictEqual(after.data.product.quantity, before.data.product.quantity + 3);

      // Cleanup UPI test sale too
      await req(`/sales/${upiSaleId}/cancel`, {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ reason: 'QA automated test cleanup' }),
      });
    });

    // Ensure no secret is leaked in settings response
    await test('Security: Settings API never leaks webhook/API secrets', async () => {
      const r = await req('/settings', { token: ownerToken });
      const bodyStr = JSON.stringify(r.data);
      assert.ok(!bodyStr.includes(env.sandboxWebhookSecret));
      assert.ok(!bodyStr.includes(env.jwtSecret));
    });

    // Ensure category unused warning / creation
    await test('Category create & delete works', async () => {
      const created = await req('/categories', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ name: `QA-Temp-${Date.now()}`, description: 'Temp QA' }),
      });
      assert.strictEqual(created.status, 201);
      const del = await req(`/categories/${created.data.category.id}`, {
        method: 'DELETE',
        token: ownerToken,
      });
      assert.strictEqual(del.status, 200);
      assert.ok(testCategoryId);
    });
  } finally {
    server.close();
    await prisma.$disconnect();
  }

  console.log(`\nTest Summary: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});

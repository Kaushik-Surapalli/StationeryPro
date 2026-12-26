import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Printer,
  UserCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatINR, generateIdempotencyKey, getStatusVariant, humanize } from '../lib/format';
import { Badge, Button, Card, Input, Modal, Select, useToast } from '../components/ui';
import { InvoiceModal } from '../components/InvoiceModal';

interface CartItem {
  productId: string;
  name: string;
  sku: string;
  unitPrice: number;
  gstRate: number;
  quantity: number;
  maxStock: number;
  discount: number;
}

export function POSPage() {
  const toast = useToast();
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'SPLIT' | 'CREDIT'>('CASH');
  const [cashAmount, setCashAmount] = useState('');
  const [billDiscount, setBillDiscount] = useState('0');
  const [isInterState, setIsInterState] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey('sale'));

  // Active post-sale verification modal
  const [activeSale, setActiveSale] = useState<any | null>(null);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const loadData = async () => {
    try {
      const [pRes, cRes, custRes] = await Promise.all([
        api('/products'),
        api('/categories'),
        api('/customers'),
      ]);
      setProducts(pRes.products || []);
      setCategories(cRes.categories || []);
      setCustomers(custRes.customers || []);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    return products.filter((p) => {
      if (selectedCat && p.categoryId !== selectedCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, selectedCat]);

  const addToCart = (p: any) => {
    if (p.quantity <= 0) {
      toast(`"${p.name}" is out of stock.`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === p.id);
      if (existing) {
        if (existing.quantity >= p.quantity) {
          toast(`Only ${p.quantity} unit(s) available for ${p.name}.`, 'warning');
          return prev;
        }
        return prev.map((i) => (i.productId === p.id ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          sku: p.sku,
          unitPrice: p.sellingPrice,
          gstRate: p.gstRate,
          quantity: 1,
          maxStock: p.quantity,
          discount: 0,
        },
      ];
    });
  };

  // Barcode Enter quick-add
  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && search.trim()) {
      const exact = products.find(
        (p) => p.barcode === search.trim() || p.sku.toLowerCase() === search.trim().toLowerCase()
      );
      if (exact) {
        addToCart(exact);
        setSearch('');
      }
    }
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.productId !== productId) return i;
          const next = i.quantity + delta;
          if (next > i.maxStock) {
            toast(`Max available stock is ${i.maxStock}.`, 'warning');
            return i;
          }
          return { ...i, quantity: next };
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    for (const item of cart) {
      const gross = item.unitPrice * item.quantity;
      const net = Math.max(0, gross - item.discount);
      taxable += net;
      tax += (net * item.gstRate) / 100;
    }
    const disc = Math.max(0, Number(billDiscount) || 0);
    const exact = Math.max(0, taxable + tax - disc);
    const total = Math.round(exact);
    return { taxable, tax, disc, total, roundOff: total - exact };
  }, [cart, billDiscount]);

  const selectedCustomer = customers.find((c) => c.id === customerId);

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast('Add at least one product to the bill.', 'warning');
      return;
    }
    if (paymentMethod === 'CREDIT') {
      if (!selectedCustomer) {
        toast('Select an authorized customer for credit sales.', 'warning');
        return;
      }
      if (!selectedCustomer.creditAuthorized) {
        toast(`${selectedCustomer.name} is not authorized for credit.`, 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await api<{ sale: any; idempotentReplay?: boolean }>('/sales', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({
          idempotencyKey,
          customerId: customerId || null,
          items: cart.map((i) => ({ productId: i.productId, quantity: i.quantity, discount: i.discount })),
          billDiscount: Number(billDiscount) || 0,
          paymentMethod,
          cashAmount: paymentMethod === 'SPLIT' ? Number(cashAmount) || 0 : undefined,
          isInterState,
        }),
      });

      setActiveSale(res.sale);
      setCart([]);
      setBillDiscount('0');
      setCashAmount('');
      setIdempotencyKey(generateIdempotencyKey('sale'));
      loadData();

      if (paymentMethod === 'UPI' || paymentMethod === 'CARD' || paymentMethod === 'SPLIT') {
        setVerifyModalOpen(true);
        toast('Bill created! Awaiting verified server payment confirmation.', 'info');
      } else {
        setInvoiceModalOpen(true);
        toast(
          paymentMethod === 'CASH'
            ? `Cash bill ${res.sale.invoiceNumber} completed!`
            : `Credit bill ${res.sale.invoiceNumber} recorded!`
        );
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const refreshActiveSale = async () => {
    if (!activeSale) return;
    try {
      const res = await api<{ sale: any }>(`/sales/${activeSale.id}`);
      setActiveSale(res.sale);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const digitalPayment = activeSale?.payments?.find((p: any) => p.method === 'UPI' || p.method === 'CARD');

  const triggerSandboxWebhook = async (outcome: 'SUCCESSFUL' | 'FAILED' | 'AMOUNT_MISMATCH' | 'DUPLICATE_WEBHOOK') => {
    if (!digitalPayment) return;
    setSimulating(true);
    try {
      const res = await api<{ message: string }>(`/payments/${digitalPayment.id}/sandbox-simulate`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      toast(res.message, outcome === 'SUCCESSFUL' ? 'success' : outcome === 'FAILED' ? 'error' : 'warning');
      await refreshActiveSale();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Product Catalog */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search name, SKU, or scan barcode (Enter to add)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
          <select
            value={selectedCat}
            onChange={(e) => setSelectedCat(e.target.value)}
            className="sm:w-52 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[calc(100vh-190px)] overflow-y-auto pr-1">
          {filteredProducts.map((p) => (
            <button
              key={p.id}
              onClick={() => addToCart(p)}
              disabled={p.quantity <= 0}
              className="text-left p-3.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-400 hover:shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {p.sku}
                  </span>
                  <Badge variant={p.quantity <= 0 ? 'danger' : p.isLowStock ? 'warning' : 'neutral'}>
                    {p.quantity} left
                  </Badge>
                </div>
                <div className="font-semibold text-sm text-slate-900 mt-1 line-clamp-2">{p.name}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{p.categoryName}</div>
              </div>
              <div className="flex items-end justify-between mt-3 pt-2 border-t border-slate-100">
                <div>
                  <div className="text-base font-extrabold text-indigo-700">{formatINR(p.sellingPrice)}</div>
                  <div className="text-[10px] text-slate-400">+{p.gstRate}% GST</div>
                </div>
                <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Plus className="w-4 h-4" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Cart & Checkout Panel */}
      <Card className="lg:col-span-5 xl:col-span-4 p-4 sticky top-20 flex flex-col max-h-[calc(100vh-110px)]">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-indigo-600" />
            <h2 className="font-bold text-slate-900">Current Bill ({cart.reduce((s, i) => s + i.quantity, 0)})</h2>
          </div>
          {cart.length > 0 && (
            <button
              onClick={() => setCart([])}
              className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Cart items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 my-2 min-h-[140px]">
          {cart.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Click any product or scan a barcode to add items.
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.productId} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 truncate">{item.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatINR(item.unitPrice)} × {item.quantity} (+{item.gstRate}% GST)
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => updateQty(item.productId, -1)}
                    className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="w-6 text-center text-xs font-bold">{item.quantity}</span>
                  <button
                    onClick={() => updateQty(item.productId, 1)}
                    className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => setCart((prev) => prev.filter((x) => x.productId !== item.productId))}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Customer, Discount, Payment Method */}
        <div className="space-y-3 pt-3 border-t border-slate-200">
          <Select
            label="Customer (Optional for walk-in)"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">Walk-in Customer</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.phone}){c.creditAuthorized ? ' • Credit OK' : ''}
              </option>
            ))}
          </Select>

          {selectedCustomer?.creditAuthorized && (
            <div className="text-[11px] bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5" />
              Credit limit: {formatINR(selectedCustomer.creditLimit)} • Used: {formatINR(selectedCustomer.creditBalance)}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Input
              label="Bill Discount (₹)"
              type="number"
              min="0"
              value={billDiscount}
              onChange={(e) => setBillDiscount(e.target.value)}
            />
            <Select
              label="Tax Route"
              value={isInterState ? 'INTER' : 'INTRA'}
              onChange={(e) => setIsInterState(e.target.value === 'INTER')}
            >
              <option value="INTRA">CGST + SGST</option>
              <option value="INTER">IGST (Inter-state)</option>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Method</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['CASH', 'UPI', 'CARD', 'SPLIT', 'CREDIT'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`py-2 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    paymentMethod === m
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'SPLIT' && (
            <Input
              label="Cash Portion (₹) — Remainder via Verified UPI"
              type="number"
              min="1"
              value={cashAmount}
              onChange={(e) => setCashAmount(e.target.value)}
              placeholder="e.g. 200"
            />
          )}

          {/* Totals */}
          <div className="bg-slate-50 rounded-xl p-3 space-y-1 text-xs border border-slate-200">
            <div className="flex justify-between text-slate-600">
              <span>Taxable Subtotal</span>
              <span>{formatINR(totals.taxable)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>GST ({isInterState ? 'IGST' : 'CGST+SGST'})</span>
              <span>{formatINR(totals.tax)}</span>
            </div>
            {totals.disc > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>-{formatINR(totals.disc)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-slate-900 border-t border-slate-200 pt-1.5 mt-1">
              <span>Total Payable</span>
              <span>{formatINR(totals.total)}</span>
            </div>
          </div>

          <Button
            onClick={handleCheckout}
            loading={submitting}
            disabled={cart.length === 0}
            className="w-full"
            size="lg"
          >
            {paymentMethod === 'UPI' || paymentMethod === 'CARD' || paymentMethod === 'SPLIT'
              ? 'Generate Verified Payment Request'
              : 'Complete Bill & Generate Invoice'}
          </Button>
        </div>
      </Card>

      {/* Post-Sale Payment Verification Modal */}
      <Modal
        open={verifyModalOpen}
        onClose={() => setVerifyModalOpen(false)}
        title={`Payment Verification — ${activeSale?.invoiceNumber || ''}`}
        subtitle="Anti-screenshot protection: ONLY signed server webhooks confirm payment."
        size="md"
      >
        {activeSale && (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <div className="text-xs text-slate-500">Expected Amount</div>
                <div className="text-2xl font-extrabold text-slate-900">
                  {formatINR(digitalPayment?.expectedAmount ?? activeSale.total)}
                </div>
              </div>
              <Badge variant={getStatusVariant(digitalPayment?.status || activeSale.paymentStatus)} className="text-sm px-3 py-1">
                {humanize(digitalPayment?.status || activeSale.paymentStatus)}
              </Badge>
            </div>

            {(digitalPayment?.status === 'PENDING' || digitalPayment?.status === 'INITIATED') && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <strong>WAIT! DO NOT HAND OVER GOODS YET.</strong>
                  <p className="mt-0.5">
                    Never accept a screenshot shown on the customer's phone. Wait until this status turns{' '}
                    <strong>SUCCESSFUL</strong> via authenticated provider webhook.
                  </p>
                </div>
              </div>
            )}

            {digitalPayment?.status === 'SUCCESSFUL' && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
                <div>
                  <strong>PAYMENT VERIFIED!</strong>
                  <p className="mt-0.5">
                    Verified via signed {digitalPayment.provider} {digitalPayment.verifiedBy}. Ref:{' '}
                    <code>{digitalPayment.providerPaymentId}</code>
                  </p>
                </div>
              </div>
            )}

            {digitalPayment?.status === 'FAILED' && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-2.5">
                <XCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                <div>
                  <strong>PAYMENT FAILED!</strong>
                  <p className="mt-0.5">{digitalPayment.failureReason}</p>
                </div>
              </div>
            )}

            {digitalPayment?.status === 'MANUAL_REVIEW' && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-rose-300 text-rose-900 text-xs">
                <strong>SECURITY ALERT — MANUAL REVIEW REQUIRED:</strong> {digitalPayment.failureReason}
              </div>
            )}

            {/* UPI Deep Link Reference */}
            {digitalPayment?.qrPayload && (
              <div className="p-3 rounded-xl border border-dashed border-slate-300 bg-white text-center space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-indigo-700">
                  {digitalPayment.mode} UPI Request • Order: {digitalPayment.providerOrderId}
                </div>
                <div className="text-[10px] font-mono text-slate-500 break-all bg-slate-50 p-2 rounded">
                  {digitalPayment.qrPayload}
                </div>
              </div>
            )}

            {/* Clearly-labelled SANDBOX Webhook Simulator */}
            {digitalPayment?.mode === 'SANDBOX' && (
              <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                  <ShieldCheck className="w-4 h-4" />
                  SANDBOX Signed Webhook Simulator (Real HMAC-SHA256)
                </div>
                <p className="text-[11px] text-indigo-700">
                  No real money moves. These buttons send a real HMAC-signed webhook through the backend verification pipeline:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="success"
                    loading={simulating}
                    onClick={() => triggerSandboxWebhook('SUCCESSFUL')}
                  >
                    Simulate Paid
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    loading={simulating}
                    onClick={() => triggerSandboxWebhook('FAILED')}
                  >
                    Simulate Failed
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={simulating}
                    onClick={() => triggerSandboxWebhook('AMOUNT_MISMATCH')}
                  >
                    Test Wrong Amount
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={simulating}
                    onClick={() => triggerSandboxWebhook('DUPLICATE_WEBHOOK')}
                  >
                    Test Duplicate Hook
                  </Button>
                </div>
              </div>
            )}

            <div className="flex justify-between gap-2 pt-2 border-t border-slate-100">
              <Button variant="secondary" size="sm" onClick={refreshActiveSale}>
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setVerifyModalOpen(false);
                  setInvoiceModalOpen(true);
                }}
              >
                <Printer className="w-3.5 h-3.5" /> Open Invoice
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <InvoiceModal sale={activeSale} open={invoiceModalOpen} onClose={() => setInvoiceModalOpen(false)} />
    </div>
  );
}

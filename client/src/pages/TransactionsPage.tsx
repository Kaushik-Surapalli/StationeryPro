import { useEffect, useState } from 'react';
import { ReceiptText, Search, Printer, Ban, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, formatINR, getStatusVariant, humanize } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '../components/ui';
import { InvoiceModal } from '../components/InvoiceModal';

export function TransactionsPage() {
  const { isOwner } = useAuth();
  const toast = useToast();
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [invoiceSale, setInvoiceSale] = useState<any | null>(null);

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [restockItems, setRestockItems] = useState(true);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (paymentStatus) params.set('paymentStatus', paymentStatus);
      const res = await api<{ sales: any[] }>(`/sales?${params.toString()}`);
      setSales(res.sales || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [paymentStatus]);

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await api(`/sales/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      toast(`Invoice ${cancelTarget.invoiceNumber} cancelled and stock restored.`);
      setCancelTarget(null);
      setCancelReason('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setBusy(true);
    try {
      await api(`/sales/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(refundAmount),
          method: 'CASH',
          reason: refundReason,
          restockItems,
        }),
      });
      toast('Refund processed successfully.');
      setRefundTarget(null);
      setRefundAmount('');
      setRefundReason('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions & Invoices"
        subtitle="View, print, cancel, or refund GST tax invoices"
      />

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search invoice number, customer name, phone..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={paymentStatus}
          onChange={(e) => setPaymentStatus(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Payment Statuses</option>
          <option value="SUCCESSFUL">Successful</option>
          <option value="PENDING">Pending</option>
          <option value="PARTIAL">Partial</option>
          <option value="FAILED">Failed</option>
          <option value="MANUAL_REVIEW">Manual Review</option>
          <option value="REFUNDED">Refunded</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <Button variant="secondary" onClick={load}>Search</Button>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : sales.length === 0 ? (
        <Card>
          <EmptyState icon={ReceiptText} title="No invoices found" description="Bills created in the POS will appear here." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Invoice #</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Method</th>
                  <th className="py-3 px-4 font-semibold">Payment</th>
                  <th className="py-3 px-4 font-semibold text-right">Total</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-indigo-700">{s.invoiceNumber}</td>
                    <td className="py-3 px-4 text-slate-500">{formatDateTime(s.createdAt)}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{s.customer?.name || 'Walk-in Customer'}</div>
                      <div className="text-[10px] text-slate-500">By {s.cashierName}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-700">{s.paymentMethod}</td>
                    <td className="py-3 px-4">
                      <Badge variant={getStatusVariant(s.paymentStatus)}>{humanize(s.paymentStatus)}</Badge>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-slate-900">{formatINR(s.total)}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => setInvoiceSale(s)}>
                          <Printer className="w-3.5 h-3.5" /> Invoice
                        </Button>
                        {isOwner && s.status !== 'CANCELLED' && s.status !== 'REFUNDED' && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Process Refund"
                              onClick={() => {
                                setRefundTarget(s);
                                setRefundAmount(String(s.total));
                              }}
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Cancel Invoice"
                              onClick={() => setCancelTarget(s)}
                            >
                              <Ban className="w-3.5 h-3.5 text-rose-600" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <InvoiceModal sale={invoiceSale} open={Boolean(invoiceSale)} onClose={() => setInvoiceSale(null)} />

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Cancel Invoice ${cancelTarget?.invoiceNumber || ''}`}
        subtitle="Inventory quantities and customer credit balances will be automatically restored."
        size="sm"
      >
        <form onSubmit={handleCancel} className="space-y-4">
          <Input
            label="Cancellation Reason"
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="e.g. Customer returned items before dispatch"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelTarget(null)}>Close</Button>
            <Button type="submit" variant="danger" loading={busy}>Cancel Invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Refund Invoice ${refundTarget?.invoiceNumber || ''}`}
        subtitle={`Invoice Total: ${formatINR(refundTarget?.total)}`}
        size="sm"
      >
        <form onSubmit={handleRefund} className="space-y-4">
          <Input
            label="Refund Amount (₹)"
            type="number"
            step="0.01"
            min="1"
            required
            value={refundAmount}
            onChange={(e) => setRefundAmount(e.target.value)}
          />
          <Input
            label="Reason"
            required
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            placeholder="e.g. Damaged notebook returned"
          />
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={restockItems} onChange={(e) => setRestockItems(e.target.checked)} />
            Restock returned items back into inventory
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRefundTarget(null)}>Close</Button>
            <Button type="submit" variant="danger" loading={busy}>Process Refund</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { ClipboardList, Plus, PackageCheck, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatINR, getStatusVariant, humanize } from '../lib/format';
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

export function PurchasesPage() {
  const toast = useToast();
  const [purchases, setPurchases] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [receiveImmediately, setReceiveImmediately] = useState(true);
  const [items, setItems] = useState<Array<{ productId: string; quantity: string; unitCost: string; gstRate: string }>>([]);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [poRes, sRes, pRes] = await Promise.all([api('/purchases'), api('/suppliers'), api('/products')]);
      setPurchases(poRes.purchases || []);
      setSuppliers(sRes.suppliers || []);
      setProducts(pRes.products || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setSupplierId(suppliers[0]?.id || '');
    setInvoiceRef('');
    setPaidAmount('0');
    setReceiveImmediately(true);
    const first = products[0];
    setItems(
      first
        ? [{ productId: first.id, quantity: '10', unitCost: String(first.purchasePrice), gstRate: String(first.gstRate) }]
        : []
    );
    setModalOpen(true);
  };

  const addLine = () => {
    const first = products[0];
    if (!first) return;
    setItems([...items, { productId: first.id, quantity: '10', unitCost: String(first.purchasePrice), gstRate: String(first.gstRate) }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId,
          invoiceRef: invoiceRef || null,
          paidAmount: Number(paidAmount) || 0,
          receiveImmediately,
          items: items.map((it) => ({
            productId: it.productId,
            quantity: Number(it.quantity),
            unitCost: Number(it.unitCost),
            gstRate: Number(it.gstRate),
          })),
        }),
      });
      toast(receiveImmediately ? 'Purchase recorded & inventory updated!' : 'Purchase order created.');
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReceive = async (id: string) => {
    try {
      await api(`/purchases/${id}/receive`, { method: 'POST' });
      toast('Stock received and added to inventory.');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchases & Stock Receipt"
        subtitle="Record supplier bills and automatically restock inventory"
        actions={
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" /> New Purchase
          </Button>
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : purchases.length === 0 ? (
        <Card><EmptyState icon={ClipboardList} title="No purchases recorded" description="Create a purchase order to restock inventory from suppliers." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">PO #</th>
                  <th className="py-3 px-4 font-semibold">Supplier</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Total</th>
                  <th className="py-3 px-4 font-semibold text-right">Paid</th>
                  <th className="py-3 px-4 font-semibold text-right">Due</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-indigo-700">{p.purchaseNumber}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{p.supplierName}</div>
                      {p.invoiceRef && <div className="text-[10px] text-slate-500">Ref: {p.invoiceRef}</div>}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{formatDate(p.orderedAt)}</td>
                    <td className="py-3 px-4"><Badge variant={getStatusVariant(p.status)}>{humanize(p.status)}</Badge></td>
                    <td className="py-3 px-4 text-right font-bold">{formatINR(p.total)}</td>
                    <td className="py-3 px-4 text-right text-emerald-700 font-semibold">{formatINR(p.paid)}</td>
                    <td className="py-3 px-4 text-right text-rose-700 font-semibold">{formatINR(p.due)}</td>
                    <td className="py-3 px-4 text-right">
                      {p.status === 'ORDERED' && (
                        <Button size="sm" variant="success" onClick={() => handleReceive(p.id)}>
                          <PackageCheck className="w-3.5 h-3.5" /> Receive Stock
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Purchase Record" size="lg">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label="Supplier" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
            <Input label="Supplier Invoice #" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="INV-2026-88" />
            <Input label="Amount Paid Now (₹)" type="number" step="0.01" min="0" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Purchased Products</span>
              <Button type="button" size="sm" variant="secondary" onClick={addLine}><Plus className="w-3.5 h-3.5" /> Add Row</Button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                <div className="col-span-5">
                  <Select
                    label="Product"
                    value={it.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => p.id === e.target.value);
                      const next = [...items];
                      next[idx] = {
                        ...next[idx],
                        productId: e.target.value,
                        unitCost: prod ? String(prod.purchasePrice) : next[idx].unitCost,
                        gstRate: prod ? String(prod.gstRate) : next[idx].gstRate,
                      };
                      setItems(next);
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input label="Qty" type="number" min="1" required value={it.quantity} onChange={(e) => {
                    const next = [...items]; next[idx].quantity = e.target.value; setItems(next);
                  }} />
                </div>
                <div className="col-span-2">
                  <Input label="Cost ₹" type="number" step="0.01" min="0" required value={it.unitCost} onChange={(e) => {
                    const next = [...items]; next[idx].unitCost = e.target.value; setItems(next);
                  }} />
                </div>
                <div className="col-span-2">
                  <Input label="GST%" type="number" min="0" max="28" value={it.gstRate} onChange={(e) => {
                    const next = [...items]; next[idx].gstRate = e.target.value; setItems(next);
                  }} />
                </div>
                <div className="col-span-1 flex justify-center pb-2">
                  <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input type="checkbox" checked={receiveImmediately} onChange={(e) => setReceiveImmediately(e.target.checked)} />
            Receive stock immediately & update inventory quantities
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Purchase</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

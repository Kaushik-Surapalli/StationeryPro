import { useEffect, useState } from 'react';
import { ArrowDownUp, History, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatINR, humanize } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '../components/ui';

export function InventoryPage() {
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'STOCK' | 'MOVEMENTS'>('STOCK');
  const [lowOnly, setLowOnly] = useState(false);

  const [adjustItem, setAdjustItem] = useState<any | null>(null);
  const [adjType, setAdjType] = useState<'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT'>('ADJUSTMENT_IN');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [invRes, movRes] = await Promise.all([
        api(`/inventory?lowStockOnly=${lowOnly}`),
        api('/inventory/movements'),
      ]);
      setData(invRes);
      setMovements(movRes.movements || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [lowOnly]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    setSaving(true);
    try {
      await api('/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          productId: adjustItem.id,
          type: adjType,
          quantity: Number(adjQty),
          reason: adjReason,
        }),
      });
      toast(`Stock updated for ${adjustItem.name}.`);
      setAdjustItem(null);
      setAdjReason('');
      setAdjQty('1');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory Management"
        subtitle="Real-time stock valuation, low-stock alerts & audited stock movements"
        actions={
          <div className="flex items-center gap-2">
            <Button variant={tab === 'STOCK' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('STOCK')}>
              Stock Levels
            </Button>
            <Button variant={tab === 'MOVEMENTS' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('MOVEMENTS')}>
              <History className="w-4 h-4" /> Movement History
            </Button>
          </div>
        }
      />

      {data?.summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Card className="p-4">
            <div className="text-[11px] text-slate-500 font-medium">Total Units</div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">{data.summary.totalUnits}</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] text-slate-500 font-medium">Low-Stock Alerts</div>
            <div className="text-xl font-extrabold text-amber-600 mt-1">{data.summary.lowStockCount}</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] text-slate-500 font-medium">Out of Stock</div>
            <div className="text-xl font-extrabold text-rose-600 mt-1">{data.summary.outOfStockCount}</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] text-slate-500 font-medium">Cost Valuation</div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">{formatINR(data.summary.totalCostValue)}</div>
          </Card>
          <Card className="p-4">
            <div className="text-[11px] text-slate-500 font-medium">Retail Valuation</div>
            <div className="text-xl font-extrabold text-emerald-700 mt-1">{formatINR(data.summary.totalRetailValue)}</div>
          </Card>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : tab === 'STOCK' ? (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Show low-stock items only
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold text-right">Stock</th>
                  <th className="py-3 px-4 font-semibold text-right">Min Level</th>
                  <th className="py-3 px-4 font-semibold text-right">Value (Cost)</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.items || []).map((it: any) => (
                  <tr key={it.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{it.name}</div>
                      <div className="text-[10px] text-slate-500">{it.sku}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{it.categoryName}</td>
                    <td className="py-3 px-4 text-right">
                      <Badge variant={it.isOutOfStock ? 'danger' : it.isLowStock ? 'warning' : 'success'}>
                        {it.quantity} {it.unit}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500">{it.minStockLevel}</td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-800">{formatINR(it.stockValue)}</td>
                    <td className="py-3 px-4 text-right">
                      <Button size="sm" variant="secondary" onClick={() => setAdjustItem(it)}>
                        <ArrowDownUp className="w-3.5 h-3.5" /> Adjust
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Time</th>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold text-right">Change</th>
                  <th className="py-3 px-4 font-semibold text-right">Balance</th>
                  <th className="py-3 px-4 font-semibold">Reason / User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-500">{formatDateTime(m.createdAt)}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{m.product?.name}</div>
                      <div className="text-[10px] text-slate-400">{m.product?.sku}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge variant={m.quantityChange >= 0 ? 'success' : 'warning'}>{humanize(m.type)}</Badge>
                    </td>
                    <td className={`py-2.5 px-4 text-right font-bold ${m.quantityChange >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {m.quantityChange > 0 ? '+' : ''}{m.quantityChange}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-600">{m.previousQty} → {m.newQty}</td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-700">{m.reason || '—'}</div>
                      <div className="text-[10px] text-slate-400">By {m.user?.name}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title={`Adjust Stock — ${adjustItem?.name || ''}`}
        subtitle={`Current quantity: ${adjustItem?.quantity} ${adjustItem?.unit || ''}`}
        size="sm"
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <Select label="Adjustment Type" value={adjType} onChange={(e) => setAdjType(e.target.value as any)}>
            <option value="ADJUSTMENT_IN">Stock In (+ Add units)</option>
            <option value="ADJUSTMENT_OUT">Stock Out (- Remove damaged/lost units)</option>
          </Select>
          <Input label="Quantity" type="number" min="1" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} />
          <Input label="Reason (mandatory for audit)" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. Physical count correction / damaged item" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdjustItem(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Update Stock</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

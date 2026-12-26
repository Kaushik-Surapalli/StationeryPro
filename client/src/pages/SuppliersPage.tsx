import { useEffect, useState } from 'react';
import { Truck, Plus, IndianRupee, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import {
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

export function SuppliersPage() {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({ name: '', contactPerson: '', phone: '', email: '', address: '', gstin: '' });
  const [saving, setSaving] = useState(false);

  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ suppliers: any[] }>('/suppliers');
      setSuppliers(res.suppliers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openModal = (s?: any) => {
    setEditing(s || null);
    setForm({
      name: s?.name || '',
      contactPerson: s?.contactPerson || '',
      phone: s?.phone || '',
      email: s?.email || '',
      address: s?.address || '',
      gstin: s?.gstin || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api(`/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
        toast('Supplier updated.');
      } else {
        await api('/suppliers', { method: 'POST', body: JSON.stringify(form) });
        toast('Supplier added.');
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setSaving(true);
    try {
      await api(`/suppliers/${payTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(payAmount), method: payMethod, reference: payRef || null }),
      });
      toast('Supplier payment recorded.');
      setPayTarget(null);
      setPayAmount('');
      setPayRef('');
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
        title="Suppliers"
        subtitle="Manage stationery distributors, contacts & outstanding payables"
        actions={
          <Button onClick={() => openModal()}>
            <Plus className="w-4 h-4" /> Add Supplier
          </Button>
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : suppliers.length === 0 ? (
        <Card><EmptyState icon={Truck} title="No suppliers yet" description="Add distributors to track purchases and stock restocking." /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {suppliers.map((s) => (
            <Card key={s.id} className="p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-slate-900">{s.name}</h3>
                  <Button size="sm" variant="ghost" onClick={() => openModal(s)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                </div>
                <p className="text-xs text-slate-500 mt-1">{s.contactPerson || '—'} • {s.phone}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">{s.address || '—'}</p>
                {s.gstin && <p className="text-[10px] font-mono text-slate-500 mt-1">GSTIN: {s.gstin}</p>}
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">Payable Due</div>
                  <div className={`text-base font-extrabold ${s.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {formatINR(s.balance)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={s.balance <= 0}
                  onClick={() => {
                    setPayTarget(s);
                    setPayAmount(String(s.balance));
                  }}
                >
                  <IndianRupee className="w-3.5 h-3.5" /> Pay
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Supplier' : 'Add Supplier'} size="md">
        <form onSubmit={handleSave} className="space-y-3">
          <Input label="Supplier / Distributor Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            <Input label="Phone" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label="GSTIN" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Pay ${payTarget?.name || ''}`} size="sm">
        <form onSubmit={handlePay} className="space-y-4">
          <Input label="Amount (₹)" type="number" step="0.01" min="1" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          <Select label="Method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
            <option value="CHEQUE">Cheque</option>
          </Select>
          <Input label="Reference / UTR" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

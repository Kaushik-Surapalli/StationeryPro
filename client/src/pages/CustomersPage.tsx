import { useEffect, useState } from 'react';
import { Users, Plus, Search, Pencil, FileText } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, formatINR, humanize } from '../lib/format';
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
  useToast,
} from '../components/ui';

export function CustomersPage() {
  const { isOwner } = useAuth();
  const toast = useToast();
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    gstin: '',
    creditAuthorized: false,
    creditLimit: '0',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [statement, setStatement] = useState<any | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ customers: any[] }>(`/customers?search=${encodeURIComponent(search)}`);
      setCustomers(res.customers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openModal = (c?: any) => {
    setEditing(c || null);
    setForm({
      name: c?.name || '',
      phone: c?.phone || '',
      email: c?.email || '',
      address: c?.address || '',
      gstin: c?.gstin || '',
      creditAuthorized: Boolean(c?.creditAuthorized),
      creditLimit: String(c?.creditLimit || 0),
      notes: c?.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, creditLimit: Number(form.creditLimit) || 0 };
      if (editing) {
        await api(`/customers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Customer updated.');
      } else {
        await api('/customers', { method: 'POST', body: JSON.stringify(payload) });
        toast('Customer registered.');
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openStatement = async (c: any) => {
    try {
      const res = await api<{ customer: any }>(`/customers/${c.id}`);
      setStatement(res.customer);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        subtitle="Manage customer profiles, purchase history & credit authorization"
        actions={
          <Button onClick={() => openModal()}>
            <Plus className="w-4 h-4" /> Add Customer
          </Button>
        }
      />

      <Card className="p-4 flex gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search customer name, phone, email..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <Button variant="secondary" onClick={load}>Search</Button>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : customers.length === 0 ? (
        <Card>
          <EmptyState icon={Users} title="No customers found" description="Register regular buyers, schools, or offices here." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Phone / Email</th>
                  <th className="py-3 px-4 font-semibold">Credit Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Total Purchases</th>
                  <th className="py-3 px-4 font-semibold text-right">Credit Due</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      {c.gstin && <div className="text-[10px] font-mono text-slate-500">GSTIN: {c.gstin}</div>}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-700">{c.phone}</div>
                      <div className="text-[10px] text-slate-400">{c.email || '—'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={c.creditAuthorized ? 'success' : 'neutral'}>
                        {c.creditAuthorized ? `Authorized (Limit ${formatINR(c.creditLimit)})` : 'No Credit'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-800">{formatINR(c.totalPurchases)}</td>
                    <td className={`py-3 px-4 text-right font-bold ${c.creditBalance > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                      {formatINR(c.creditBalance)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => openStatement(c)}>
                          <FileText className="w-3.5 h-3.5" /> Statement
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openModal(c)}>
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Customer' : 'Register Customer'} size="md">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Full Name / Organization" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="Phone Number" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Input label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label="GSTIN (for B2B)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          {isOwner && (
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-3">
              <label className="flex items-center gap-2 text-xs font-bold text-indigo-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.creditAuthorized}
                  onChange={(e) => setForm({ ...form, creditAuthorized: e.target.checked })}
                />
                Authorize Credit Sales for this customer (Owner only)
              </label>
              {form.creditAuthorized && (
                <Input
                  label="Credit Limit (₹)"
                  type="number"
                  min="0"
                  value={form.creditLimit}
                  onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                />
              )}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Customer</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(statement)}
        onClose={() => setStatement(null)}
        title={`Account Statement — ${statement?.name || ''}`}
        subtitle={`Outstanding Credit: ${formatINR(statement?.creditBalance)} | Total Purchases: ${formatINR(statement?.totalPurchases)}`}
        size="lg"
      >
        {statement && (
          <div className="space-y-5">
            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Credit Ledger</h4>
              {!statement.creditTransactions?.length ? (
                <p className="text-xs text-slate-400">No credit transactions recorded.</p>
              ) : (
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                        <th className="py-2 px-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {statement.creditTransactions.map((t: any) => (
                        <tr key={t.id}>
                          <td className="py-2 px-3 text-slate-500">{formatDate(t.createdAt)}</td>
                          <td className="py-2 px-3">{humanize(t.type)} {t.invoiceNumber ? `(${t.invoiceNumber})` : ''}</td>
                          <td className={`py-2 px-3 text-right font-bold ${t.amount < 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {formatINR(t.amount)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold">{formatINR(t.balanceAfter)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Purchase History</h4>
              {!statement.sales?.length ? (
                <p className="text-xs text-slate-400">No invoices yet.</p>
              ) : (
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Invoice</th>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Method</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {statement.sales.map((s: any) => (
                        <tr key={s.id}>
                          <td className="py-2 px-3 font-bold text-indigo-700">{s.invoiceNumber}</td>
                          <td className="py-2 px-3 text-slate-500">{formatDate(s.createdAt)}</td>
                          <td className="py-2 px-3">{s.paymentMethod}</td>
                          <td className="py-2 px-3 text-right font-bold">{formatINR(s.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

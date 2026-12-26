import { useEffect, useState } from 'react';
import { WalletCards, IndianRupee } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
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

export function CreditPage() {
  const toast = useToast();
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [repayTarget, setRepayTarget] = useState<any | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ customers: any[] }>('/customers?creditOnly=true');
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

  const totalDue = customers.reduce((s, c) => s + c.creditBalance, 0);

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    setSaving(true);
    try {
      const res = await api<{ message: string; newBalance: number }>(`/customers/${repayTarget.id}/repay`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(amount),
          paymentMethod: method,
          reference: reference || null,
        }),
      });
      toast(`Repayment recorded! Remaining balance: ${formatINR(res.newBalance)}`);
      setRepayTarget(null);
      setAmount('');
      setReference('');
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
        title="Credit Management"
        subtitle="Track authorized customer dues, due dates & record partial/full repayments"
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Outstanding Receivable</div>
          <div className="text-3xl font-extrabold text-amber-700 mt-1">{formatINR(totalDue)}</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Accounts with Active Balance</div>
          <div className="text-3xl font-extrabold text-slate-900 mt-1">{customers.length}</div>
        </Card>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : customers.length === 0 ? (
        <Card>
          <EmptyState icon={WalletCards} title="No outstanding credit" description="All customer credit accounts are settled." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Due Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Credit Limit</th>
                  <th className="py-3 px-4 font-semibold text-right">Outstanding Balance</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => {
                  const overdue = c.latestDueDate && new Date(c.latestDueDate) < new Date();
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{c.name}</div>
                        <div className="text-[11px] text-slate-500">{c.phone}</div>
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={overdue ? 'danger' : 'warning'}>
                          {c.latestDueDate ? formatDate(c.latestDueDate) : 'Pending'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">{formatINR(c.creditLimit)}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-amber-700">{formatINR(c.creditBalance)}</td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => {
                            setRepayTarget(c);
                            setAmount(String(c.creditBalance));
                          }}
                        >
                          <IndianRupee className="w-3.5 h-3.5" /> Record Repayment
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(repayTarget)}
        onClose={() => setRepayTarget(null)}
        title={`Record Repayment — ${repayTarget?.name || ''}`}
        subtitle={`Current outstanding balance: ${formatINR(repayTarget?.creditBalance)}`}
        size="sm"
      >
        <form onSubmit={handleRepay} className="space-y-4">
          <Input
            label="Repayment Amount (₹)"
            type="number"
            step="0.01"
            min="1"
            max={repayTarget?.creditBalance}
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Select label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value as any)}>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CARD">Card</option>
          </Select>
          <Input label="Reference / UTR (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRepayTarget(null)}>Cancel</Button>
            <Button type="submit" variant="success" loading={saving}>Save Repayment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

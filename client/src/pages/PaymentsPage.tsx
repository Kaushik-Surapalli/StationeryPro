import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  Eye,
} from 'lucide-react';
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

export function PaymentsPage() {
  const { isOwner } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [busyId, setBusyId] = useState('');

  // Reconcile modal
  const [reconModal, setReconModal] = useState<any | null>(null);
  const [reconAction, setReconAction] = useState<'MARK_SUCCESSFUL' | 'MARK_FAILED' | 'CANCEL'>('MARK_SUCCESSFUL');
  const [bankRef, setBankRef] = useState('');
  const [reconNotes, setReconNotes] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (search) params.set('search', search);
      const res = await api(`/payments?${params.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  const handleSimulate = async (paymentId: string, outcome: 'SUCCESSFUL' | 'FAILED' | 'AMOUNT_MISMATCH' | 'DUPLICATE_WEBHOOK') => {
    setBusyId(paymentId);
    try {
      const res = await api<{ message: string }>(`/payments/${paymentId}/sandbox-simulate`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      toast(res.message, outcome === 'SUCCESSFUL' ? 'success' : 'warning');
      await load();
      if (selected?.id === paymentId) {
        const fresh = await api(`/payments/${paymentId}`);
        setSelected(fresh.payment);
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleVerify = async (paymentId: string) => {
    setBusyId(paymentId);
    try {
      const res = await api<{ message: string }>(`/payments/${paymentId}/verify`, { method: 'POST' });
      toast(res.message, 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconModal) return;
    setBusyId(reconModal.id);
    try {
      const res = await api<{ message: string }>(`/payments/${reconModal.id}/reconcile`, {
        method: 'POST',
        body: JSON.stringify({ action: reconAction, bankReference: bankRef, notes: reconNotes }),
      });
      toast(res.message);
      setReconModal(null);
      setBankRef('');
      setReconNotes('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payment Verification Center"
        subtitle="Prevent screenshot fraud with HMAC-SHA256 webhook verification & audit logs"
        actions={
          <Button variant="secondary" onClick={load}>
            <RefreshCw className="w-4 h-4" /> Refresh
          </Button>
        }
      />

      {/* Anti-fraud banner */}
      <div className="rounded-xl bg-slate-900 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold">
              Active Mode:{' '}
              {data?.providerInfo?.activeProvider === data?.providerInfo?.mode
                ? data?.providerInfo?.mode || 'SANDBOX'
                : `${data?.providerInfo?.activeProvider || 'SANDBOX'} (${data?.providerInfo?.mode || 'SANDBOX'})`}
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              QR generation never marks a bill paid. Only authenticated webhooks verified with HMAC-SHA256 and exact
              paise-level amount matching confirm payments.
            </p>
          </div>
        </div>
        <code className="text-[11px] bg-white/10 px-3 py-1.5 rounded-lg text-indigo-200 shrink-0">
          POST /api/payments/webhook
        </code>
      </div>

      {/* KPIs */}
      {data?.summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'Verified Volume', value: formatINR(data.summary.verifiedVolume), cls: 'text-emerald-700' },
            { label: 'Successful', value: data.summary.successful, cls: 'text-emerald-700' },
            { label: 'Pending', value: data.summary.pending, cls: 'text-amber-700' },
            { label: 'Failed', value: data.summary.failed, cls: 'text-rose-700' },
            { label: 'Manual Review', value: data.summary.manualReview, cls: 'text-rose-700' },
          ].map((k) => (
            <Card key={k.label} className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500">{k.label}</div>
              <div className={`text-xl font-extrabold mt-1 ${k.cls}`}>{k.value}</div>
            </Card>
          ))}
        </div>
      )}

      {/* Filters */}
      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search invoice, order ID, payment ref..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="SUCCESSFUL">Successful</option>
          <option value="FAILED">Failed</option>
          <option value="MANUAL_REVIEW">Manual Review</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="REFUNDED">Refunded</option>
        </select>
        <Button variant="secondary" onClick={load}>Filter</Button>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : !data?.payments?.length ? (
        <Card>
          <EmptyState icon={ShieldAlert} title="No payment records found" description="Create a bill in POS to track verified payments." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Invoice / Customer</th>
                  <th className="py-3 px-4 font-semibold">Method / Mode</th>
                  <th className="py-3 px-4 font-semibold text-right">Expected</th>
                  <th className="py-3 px-4 font-semibold text-right">Verified</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Reference</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.payments.map((p: any) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{p.invoiceNumber || 'Standalone'}</div>
                      <div className="text-[11px] text-slate-500">{p.customerName}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{p.method}</div>
                      <div className="text-[10px] text-slate-500">{p.provider} • {p.mode}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold">{formatINR(p.expectedAmount)}</td>
                    <td className="py-3 px-4 text-right font-bold text-emerald-700">{formatINR(p.receivedAmount)}</td>
                    <td className="py-3 px-4">
                      <Badge variant={getStatusVariant(p.status)}>{humanize(p.status)}</Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[10px] text-slate-500 max-w-[140px] truncate">
                      {p.providerPaymentId || p.providerOrderId || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setSelected(p)} title="Inspect Events">
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                        {p.status === 'PENDING' && p.method !== 'CREDIT' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busyId === p.id}
                            onClick={() => handleVerify(p.id)}
                          >
                            Verify
                          </Button>
                        )}
                        {p.mode === 'SANDBOX' && (p.status === 'PENDING' || p.status === 'INITIATED') && (
                          <>
                            <Button
                              size="sm"
                              variant="success"
                              loading={busyId === p.id}
                              onClick={() => handleSimulate(p.id, 'SUCCESSFUL')}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              loading={busyId === p.id}
                              onClick={() => handleSimulate(p.id, 'FAILED')}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                        {isOwner && (p.status === 'MANUAL_REVIEW' || p.status === 'PENDING') && p.method !== 'CREDIT' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReconModal(p);
                              setBankRef(p.providerPaymentId || '');
                            }}
                          >
                            Reconcile
                          </Button>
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

      {/* Event Inspector Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Payment Audit Trail — ${selected?.invoiceNumber || ''}`}
        subtitle={`Order: ${selected?.providerOrderId || 'N/A'} | Mode: ${selected?.mode || ''}`}
        size="lg"
      >
        {selected && (
          <div className="space-y-4">
            {selected.failureReason && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{selected.failureReason}</span>
              </div>
            )}

            {selected.mode === 'SANDBOX' && (
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap gap-2 items-center justify-between">
                <span className="text-xs font-bold text-indigo-900">SANDBOX Webhook Tests:</span>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="success" loading={busyId === selected.id} onClick={() => handleSimulate(selected.id, 'SUCCESSFUL')}>
                    Paid
                  </Button>
                  <Button size="sm" variant="danger" loading={busyId === selected.id} onClick={() => handleSimulate(selected.id, 'FAILED')}>
                    Failed
                  </Button>
                  <Button size="sm" variant="secondary" loading={busyId === selected.id} onClick={() => handleSimulate(selected.id, 'AMOUNT_MISMATCH')}>
                    Wrong Amount
                  </Button>
                  <Button size="sm" variant="secondary" loading={busyId === selected.id} onClick={() => handleSimulate(selected.id, 'DUPLICATE_WEBHOOK')}>
                    Duplicate
                  </Button>
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                Webhook & Verification Events ({selected.events?.length || 0})
              </h4>
              {!selected.events?.length ? (
                <div className="text-xs text-slate-400 py-6 text-center border border-dashed rounded-xl">
                  No verified webhook events received yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {selected.events.map((ev: any) => (
                    <div key={ev.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{ev.eventType}</div>
                        <div className="text-[10px] font-mono text-slate-500">Event: {ev.eventId}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={ev.signatureValid ? 'success' : 'danger'}>
                          {ev.signatureValid ? 'HMAC Valid' : 'Invalid Sig'}
                        </Badge>
                        <Badge variant={getStatusVariant(ev.statusResult)}>{humanize(ev.statusResult)}</Badge>
                        <span className="text-[10px] text-slate-500">{formatDateTime(ev.processedAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Owner Reconciliation Modal */}
      <Modal
        open={Boolean(reconModal)}
        onClose={() => setReconModal(null)}
        title="Manual Bank Reconciliation (Owner)"
        subtitle="Only reconcile after directly confirming credit in your official bank/UPI app statement."
        size="sm"
      >
        <form onSubmit={handleReconcile} className="space-y-4">
          <Select label="Resolution" value={reconAction} onChange={(e) => setReconAction(e.target.value as any)}>
            <option value="MARK_SUCCESSFUL">Confirm Received in Bank (SUCCESSFUL)</option>
            <option value="MARK_FAILED">Mark Failed / Not Received</option>
            <option value="CANCEL">Cancel Payment</option>
          </Select>
          <Input
            label="Bank / UTR Reference Number"
            required
            value={bankRef}
            onChange={(e) => setBankRef(e.target.value)}
            placeholder="e.g. UTR412345678901"
          />
          <Input
            label="Audit Note"
            required
            value={reconNotes}
            onChange={(e) => setReconNotes(e.target.value)}
            placeholder="Verified in HDFC bank statement"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReconModal(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={busyId === reconModal?.id}>
              Save Reconciliation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  IndianRupee,
  ShoppingBag,
  Banknote,
  Smartphone,
  Clock,
  AlertOctagon,
  TrendingDown,
  Wallet,
  Boxes,
  AlertTriangle,
  ArrowRight,
  ShoppingCart,
  ShieldCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
} from 'recharts';
import { api } from '../lib/api';
import { formatDateTime, formatINR, getStatusVariant, humanize } from '../lib/format';
import { Badge, Button, Card, EmptyState, ErrorBanner, LoadingState, PageHeader } from '../components/ui';

export function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api('/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <LoadingState message="Loading live shop dashboard..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return null;

  const { kpis, weeklySales, monthlySales, lowStockProducts, bestSellingProducts, recentTransactions } = data;

  const statCards = [
    { label: "Today's Sales", value: formatINR(kpis.todaySales), sub: `${kpis.todayTransactions} bill(s) today`, icon: IndianRupee, color: 'text-indigo-600 bg-indigo-50' },
    { label: 'Cash Payments (Month)', value: formatINR(kpis.cashPayments), sub: 'Confirmed cash', icon: Banknote, color: 'text-emerald-600 bg-emerald-50' },
    { label: 'UPI / Digital (Month)', value: formatINR(kpis.upiPayments), sub: 'Verified by server', icon: Smartphone, color: 'text-blue-600 bg-blue-50' },
    { label: 'Pending Payments', value: String(kpis.pendingPaymentsCount), sub: formatINR(kpis.pendingPaymentsAmount), icon: Clock, color: 'text-amber-600 bg-amber-50' },
    { label: 'Failed Payments', value: String(kpis.failedPaymentsCount), sub: 'Check before dispatch', icon: AlertOctagon, color: 'text-rose-600 bg-rose-50' },
    { label: 'Total Expenses (Month)', value: formatINR(kpis.totalExpenses), sub: 'Operating costs', icon: TrendingDown, color: 'text-slate-700 bg-slate-100' },
    { label: 'Outstanding Credit', value: formatINR(kpis.outstandingCredit), sub: 'Receivable from customers', icon: Wallet, color: 'text-purple-600 bg-purple-50' },
    { label: 'Inventory Value (Cost)', value: formatINR(kpis.inventoryValue), sub: `Retail: ${formatINR(kpis.inventoryRetailValue)}`, icon: Boxes, color: 'text-teal-600 bg-teal-50' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop Dashboard"
        subtitle="Live sales, verified payments, inventory health & credit summary"
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/payments')}>
              <ShieldCheck className="w-4 h-4" /> Verify Payments
            </Button>
            <Button onClick={() => navigate('/pos')}>
              <ShoppingCart className="w-4 h-4" /> Open POS Billing
            </Button>
          </>
        }
      />

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((c) => {
          const Icon = c.icon;
          return (
            <Card key={c.label} className="p-4 flex items-start justify-between gap-3 hover:shadow-md transition-shadow">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">{c.label}</p>
                <p className="text-xl font-extrabold text-slate-900 mt-1 truncate">{c.value}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{c.sub}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${c.color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </Card>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Weekly Sales Breakdown</h2>
              <p className="text-xs text-slate-500">Cash vs Digital revenue (last 7 days)</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklySales}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val: any) => formatINR(val)} />
                <Bar dataKey="cash" name="Cash" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="digital" name="UPI / Digital" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-slate-900">Monthly Trend</h2>
            <p className="text-xs text-slate-500">Weekly totals (last 30 days)</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlySales}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val: any) => formatINR(val)} />
                <Area type="monotone" dataKey="sales" name="Sales" stroke="#4f46e5" fill="#e0e7ff" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Low Stock */}
        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-bold text-slate-900">Low-Stock Alerts ({kpis.lowStockCount})</h2>
            </div>
            <button
              onClick={() => navigate('/inventory')}
              className="text-xs font-semibold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Manage <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {lowStockProducts.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="All stock levels healthy"
              description="No products are currently below their minimum stock level."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Product</th>
                    <th className="py-2.5 px-4 font-semibold">Category</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Stock</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Min</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockProducts.map((p: any) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-[10px] text-slate-500">{p.sku}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{p.category}</td>
                      <td className="py-2.5 px-4 text-right">
                        <Badge variant={p.quantity === 0 ? 'danger' : 'warning'}>{p.quantity}</Badge>
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-500">{p.minStockLevel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Best Selling */}
        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Best-Selling Products (30 Days)</h2>
            <button
              onClick={() => navigate('/reports')}
              className="text-xs font-semibold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
            >
              Reports <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {bestSellingProducts.length === 0 ? (
            <EmptyState icon={ShoppingBag} title="No sales recorded yet" description="Create your first bill in POS to see top sellers." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Product</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Units Sold</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bestSellingProducts.map((b: any) => (
                    <tr key={b.productId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{b.name}</div>
                        <div className="text-[10px] text-slate-500">{b.sku}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-800">{b.qty}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-emerald-700">{formatINR(b.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Recent Transactions */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Recent Transactions</h2>
          <button
            onClick={() => navigate('/transactions')}
            className="text-xs font-semibold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
          >
            View all <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {recentTransactions.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No transactions yet" description="Bills generated from the POS will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-100">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Invoice</th>
                  <th className="py-2.5 px-4 font-semibold">Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Method</th>
                  <th className="py-2.5 px-4 font-semibold">Payment Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentTransactions.map((t: any) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-indigo-700">{t.invoiceNumber}</td>
                    <td className="py-2.5 px-4 text-slate-700">{t.customerName}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-600">{t.paymentMethod}</td>
                    <td className="py-2.5 px-4">
                      <Badge variant={getStatusVariant(t.paymentStatus)}>{humanize(t.paymentStatus)}</Badge>
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">{formatINR(t.total)}</td>
                    <td className="py-2.5 px-4 text-right text-slate-500">{formatDateTime(t.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

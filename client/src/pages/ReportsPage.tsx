import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { api, downloadFile } from '../lib/api';
import { formatINR } from '../lib/format';
import { Button, Card, ErrorBanner, Input, LoadingState, PageHeader } from '../components/ui';

const COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#7c3aed', '#db2777'];

export function ReportsPage() {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/reports/summary?from=${from}&to=${to}`);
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

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Revenue vs Gross Profit vs Net Profit — calculated strictly from database cost & sales records"
        actions={
          <>
            <Button variant="secondary" onClick={() => downloadFile(`/reports/export/sales?from=${from}&to=${to}`, 'stationerypro-sales-report.csv')}>
              <Download className="w-4 h-4" /> Export CSV (Excel)
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" /> Print Report
            </Button>
          </>
        }
      />

      <Card className="p-4 flex flex-wrap items-end gap-3 no-print">
        <div className="w-44">
          <Input label="From Date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="w-44">
          <Input label="To Date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Button onClick={load}>Generate Report</Button>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : data ? (
        <div className="print-area space-y-5">
          {/* Profitability KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Gross Revenue (incl. GST)</div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{formatINR(data.profitability.grossRevenue)}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{data.profitability.invoiceCount} bill(s)</div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Taxable Sales (ex-GST)</div>
              <div className="text-xl font-extrabold text-indigo-700 mt-1">{formatINR(data.profitability.taxableSales)}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">GST: {formatINR(data.profitability.totalGstCollected)}</div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Est. Gross Profit ({data.profitability.grossMarginPct}%)</div>
              <div className="text-xl font-extrabold text-emerald-700 mt-1">{formatINR(data.profitability.estimatedGrossProfit)}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">COGS: {formatINR(data.profitability.costOfGoodsSold)}</div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] font-medium text-slate-500">Est. Net Profit ({data.profitability.netMarginPct}%)</div>
              <div className={`text-xl font-extrabold mt-1 ${data.profitability.estimatedNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatINR(data.profitability.estimatedNetProfit)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Expenses: {formatINR(data.profitability.operatingExpenses)}</div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Daily Sales Trend</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.dailySales}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(val: any) => formatINR(val)} />
                    <Bar dataKey="sales" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Category Revenue Share</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.categoryWise} dataKey="revenue" nameKey="name" cx="50%" cy="50%" outerRadius={90} label={(e: any) => e.name}>
                      {(data.categoryWise || []).map((_: any, i: number) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: any) => formatINR(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Product-wise table */}
          <Card className="overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">
              Product-wise Sales & Gross Profit Estimate
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Product</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Qty</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Taxable Sales</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Cost (COGS)</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Est. Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.productWise || []).map((p: any) => (
                    <tr key={p.sku}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{p.name} <span className="text-[10px] text-slate-400">({p.sku})</span></td>
                      <td className="py-2.5 px-4 text-right">{p.qty}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{formatINR(p.revenue)}</td>
                      <td className="py-2.5 px-4 text-right text-slate-500">{formatINR(p.cogs)}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-emerald-700">{formatINR(p.grossProfit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

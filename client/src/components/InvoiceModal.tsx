import { useEffect, useState } from 'react';
import { Printer, ShieldCheck, AlertTriangle } from 'lucide-react';
import { Modal, Button, Badge } from './ui';
import { api } from '../lib/api';
import { formatDateTime, formatINR, getStatusVariant, humanize } from '../lib/format';

interface InvoiceModalProps {
  sale: any | null;
  open: boolean;
  onClose: () => void;
}

export function InvoiceModal({ sale, open, onClose }: InvoiceModalProps) {
  const [settings, setSettings] = useState<any>(null);
  const [format, setFormat] = useState<'A4' | 'THERMAL'>('A4');

  useEffect(() => {
    if (open) {
      api<{ settings: any }>('/settings')
        .then((d) => setSettings(d.settings))
        .catch(() => {});
    }
  }, [open]);

  if (!sale) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Tax Invoice — ${sale.invoiceNumber}`}
      subtitle="GST-compliant invoice preview"
      size="xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 no-print">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={format === 'A4' ? 'primary' : 'secondary'}
            onClick={() => setFormat('A4')}
          >
            A4 Tax Invoice
          </Button>
          <Button
            size="sm"
            variant={format === 'THERMAL' ? 'primary' : 'secondary'}
            onClick={() => setFormat('THERMAL')}
          >
            80mm Thermal Receipt
          </Button>
        </div>
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="w-4 h-4" />
          Print / Save PDF
        </Button>
      </div>

      <div
        className={`print-area mx-auto bg-white border border-slate-200 rounded-xl ${
          format === 'THERMAL' ? 'max-w-[340px] p-4 text-xs' : 'p-6 text-sm'
        }`}
      >
        {/* Shop Header */}
        <div className={`border-b border-slate-300 pb-4 mb-4 ${format === 'THERMAL' ? 'text-center' : 'flex justify-between'}`}>
          <div>
            <h2 className="font-extrabold text-slate-900 text-lg">
              {settings?.shopName || 'StationeryPro Retail'}
            </h2>
            <p className="text-slate-600 text-xs">{settings?.tagline}</p>
            <p className="text-slate-600 text-xs mt-1">
              {settings?.address}, {settings?.city}, {settings?.state} - {settings?.pincode}
            </p>
            <p className="text-slate-600 text-xs">
              Phone: {settings?.phone} | Email: {settings?.email}
            </p>
            {settings?.gstin && (
              <p className="font-semibold text-slate-800 text-xs mt-0.5">
                GSTIN: {settings.gstin}
              </p>
            )}
          </div>
          <div className={format === 'THERMAL' ? 'mt-3 pt-2 border-t border-dashed border-slate-300' : 'text-right'}>
            <div className="text-xs font-bold uppercase tracking-wider text-indigo-700">Tax Invoice</div>
            <div className="font-bold text-slate-900 text-base mt-0.5">{sale.invoiceNumber}</div>
            <div className="text-xs text-slate-500 mt-0.5">{formatDateTime(sale.createdAt)}</div>
            <div className="mt-1.5 flex items-center justify-end gap-1.5 flex-wrap">
              <Badge variant={getStatusVariant(sale.paymentStatus)}>
                {humanize(sale.paymentStatus)}
              </Badge>
            </div>
          </div>
        </div>

        {/* Customer & Supply Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-xs bg-slate-50 rounded-lg p-3 border border-slate-200">
          <div>
            <div className="text-slate-500 font-semibold uppercase text-[10px]">Bill To</div>
            <div className="font-bold text-slate-900">{sale.customer?.name || 'Walk-in Customer'}</div>
            {sale.customer?.phone && <div className="text-slate-600">Ph: {sale.customer.phone}</div>}
            {sale.customer?.address && <div className="text-slate-600">{sale.customer.address}</div>}
            {sale.customer?.gstin && <div className="font-semibold text-slate-700">GSTIN: {sale.customer.gstin}</div>}
          </div>
          <div className={format === 'THERMAL' ? '' : 'sm:text-right'}>
            <div className="text-slate-500 font-semibold uppercase text-[10px]">Supply Details</div>
            <div className="text-slate-700">Place of Supply: {sale.placeOfSupply}</div>
            <div className="text-slate-700">Payment Mode: {sale.paymentMethod}</div>
            <div className="text-slate-700">Cashier: {sale.cashierName}</div>
            <div className="text-slate-700">Reverse Charge: No</div>
          </div>
        </div>

        {/* Payment Verification Notice */}
        {sale.paymentStatus !== 'SUCCESSFUL' && sale.paymentMethod !== 'CREDIT' && (
          <div className="mb-4 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>PAYMENT NOT YET VERIFIED ({sale.paymentStatus}):</strong> Do not rely on customer screenshots.
              Confirm server webhook status before handing over goods.
            </span>
          </div>
        )}

        {sale.paymentStatus === 'SUCCESSFUL' && (
          <div className="mb-4 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Payment confirmed & verified by StationeryPro backend ledger.</span>
          </div>
        )}

        {/* Line items table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
                <th className="py-2 px-1.5 font-semibold">Item</th>
                {format === 'A4' && <th className="py-2 px-1.5 font-semibold">HSN</th>}
                <th className="py-2 px-1.5 font-semibold text-right">Qty</th>
                <th className="py-2 px-1.5 font-semibold text-right">Rate</th>
                {format === 'A4' && <th className="py-2 px-1.5 font-semibold text-right">Taxable</th>}
                <th className="py-2 px-1.5 font-semibold text-right">GST%</th>
                <th className="py-2 px-1.5 font-semibold text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(sale.items || []).map((it: any) => (
                <tr key={it.id} className="border-b border-slate-200">
                  <td className="py-2 px-1.5">
                    <div className="font-medium text-slate-900">{it.productName}</div>
                    <div className="text-[10px] text-slate-500">{it.sku}</div>
                  </td>
                  {format === 'A4' && <td className="py-2 px-1.5 text-slate-600">{it.hsnCode || '—'}</td>}
                  <td className="py-2 px-1.5 text-right">{it.quantity}</td>
                  <td className="py-2 px-1.5 text-right">{formatINR(it.unitPrice)}</td>
                  {format === 'A4' && <td className="py-2 px-1.5 text-right">{formatINR(it.taxable)}</td>}
                  <td className="py-2 px-1.5 text-right">{it.gstRate}%</td>
                  <td className="py-2 px-1.5 text-right font-semibold">{formatINR(it.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="mt-4 flex justify-end">
          <div className="w-full sm:w-72 space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Taxable Value</span>
              <span>{formatINR(sale.taxable)}</span>
            </div>
            {sale.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>-{formatINR(sale.discount)}</span>
              </div>
            )}
            {sale.isInterState ? (
              <div className="flex justify-between text-slate-600">
                <span>IGST</span>
                <span>{formatINR(sale.igst)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-slate-600">
                  <span>CGST</span>
                  <span>{formatINR(sale.cgst)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>SGST</span>
                  <span>{formatINR(sale.sgst)}</span>
                </div>
              </>
            )}
            {sale.roundOff !== 0 && (
              <div className="flex justify-between text-slate-500">
                <span>Round Off</span>
                <span>{formatINR(sale.roundOff)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-slate-900 border-t border-slate-300 pt-2 mt-1">
              <span>Grand Total</span>
              <span>{formatINR(sale.total)}</span>
            </div>
            <div className="flex justify-between text-slate-600 pt-1">
              <span>Paid (Verified)</span>
              <span className="font-semibold text-emerald-700">{formatINR(sale.paid)}</span>
            </div>
            {sale.credit > 0 && (
              <div className="flex justify-between text-amber-700 font-semibold">
                <span>Credit Due</span>
                <span>{formatINR(sale.credit)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-6 pt-3 border-t border-slate-200 flex flex-col sm:flex-row justify-between gap-2 text-[11px] text-slate-500">
          <div className="max-w-md">{settings?.invoiceTerms}</div>
          <div className="sm:text-right font-semibold text-slate-700">
            For {settings?.shopName || 'StationeryPro Retail'}
            <div className="mt-6 text-[10px] font-normal text-slate-400">Authorized Signatory</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

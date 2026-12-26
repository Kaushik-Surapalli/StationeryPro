import { useEffect, useState } from 'react';
import { Save, Download, ShieldCheck } from 'lucide-react';
import { api, downloadFile } from '../lib/api';
import { Button, Card, Input, LoadingState, PageHeader, useToast } from '../components/ui';

export function SettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState<any>(null);
  const [providerInfo, setProviderInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api('/settings')
      .then((res) => {
        setSettings(res.settings);
        setProviderInfo(res.providerInfo);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api('/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      toast('Shop settings saved successfully.');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) return <LoadingState />;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Shop Settings"
        subtitle="Configure shop profile, GSTIN, invoice numbering & payment verification"
        actions={
          <Button variant="secondary" onClick={() => downloadFile('/settings/backup', 'stationerypro-backup.json')}>
            <Download className="w-4 h-4" /> Export JSON Backup
          </Button>
        }
      />

      <form onSubmit={handleSave} className="space-y-5">
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Business & GST Details</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Shop Name" required value={settings.shopName} onChange={(e) => setSettings({ ...settings, shopName: e.target.value })} />
            <Input label="Tagline" value={settings.tagline || ''} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} />
            <Input label="GSTIN" value={settings.gstin || ''} onChange={(e) => setSettings({ ...settings, gstin: e.target.value })} />
            <Input label="Invoice Prefix" required value={settings.invoicePrefix} onChange={(e) => setSettings({ ...settings, invoicePrefix: e.target.value })} />
            <Input label="Phone" value={settings.phone || ''} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} />
            <Input label="Email" type="email" value={settings.email || ''} onChange={(e) => setSettings({ ...settings, email: e.target.value })} />
            <Input label="Address" value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <Input label="City" value={settings.city || ''} onChange={(e) => setSettings({ ...settings, city: e.target.value })} />
              <Input label="Pincode" value={settings.pincode || ''} onChange={(e) => setSettings({ ...settings, pincode: e.target.value })} />
            </div>
            <Input label="State" value={settings.state || ''} onChange={(e) => setSettings({ ...settings, state: e.target.value })} />
            <Input label="State Code" value={settings.stateCode || ''} onChange={(e) => setSettings({ ...settings, stateCode: e.target.value })} />
          </div>
          <Input label="Invoice Terms & Footer" value={settings.invoiceTerms || ''} onChange={(e) => setSettings({ ...settings, invoiceTerms: e.target.value })} />
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">UPI & Payment Provider Configuration</h3>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Active Backend Provider: <strong>{providerInfo?.activeProvider}</strong> ({providerInfo?.mode}) •
            Webhook endpoint: <code>{providerInfo?.webhookEndpoint}</code>.
            API secrets (<code>RAZORPAY_KEY_SECRET</code>, <code>RAZORPAY_WEBHOOK_SECRET</code>) are stored exclusively in server environment variables and never exposed here.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Shop UPI ID (VPA)" value={settings.upiVpa || ''} onChange={(e) => setSettings({ ...settings, upiVpa: e.target.value })} />
            <Input label="UPI Merchant Display Name" value={settings.upiMerchantName || ''} onChange={(e) => setSettings({ ...settings, upiMerchantName: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.allowNegativeStock)}
              onChange={(e) => setSettings({ ...settings, allowNegativeStock: e.target.checked })}
            />
            Allow Owner to override negative stock restrictions (not recommended)
          </label>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" loading={saving} size="lg">
            <Save className="w-4 h-4" /> Save Settings
          </Button>
        </div>
      </form>
    </div>
  );
}

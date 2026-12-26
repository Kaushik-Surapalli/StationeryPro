import { useEffect, useState } from 'react';
import { Package, Plus, Search, Pencil, Archive, Download, Upload } from 'lucide-react';
import { api, downloadFile } from '../lib/api';
import { formatINR } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '../components/ui';

const emptyForm = {
  name: '',
  sku: '',
  barcode: '',
  hsnCode: '4820',
  brand: '',
  unit: 'pcs',
  purchasePrice: '',
  sellingPrice: '',
  gstRate: '12',
  quantity: '0',
  minStockLevel: '10',
  categoryId: '',
  supplierId: '',
  description: '',
};

export function ProductsPage() {
  const toast = useToast();
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<any | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (catFilter) params.set('categoryId', catFilter);
      const [pRes, cRes, sRes] = await Promise.all([
        api(`/products?${params.toString()}`),
        api('/categories'),
        api('/suppliers').catch(() => ({ suppliers: [] })),
      ]);
      setProducts(pRes.products || []);
      setCategories(cRes.categories || []);
      setSuppliers(sRes.suppliers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [catFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, categoryId: categories[0]?.id || '' });
    setModalOpen(true);
  };

  const openEdit = (p: any) => {
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      hsnCode: p.hsnCode || '',
      brand: p.brand || '',
      unit: p.unit || 'pcs',
      purchasePrice: String(p.purchasePrice),
      sellingPrice: String(p.sellingPrice),
      gstRate: String(p.gstRate),
      quantity: String(p.quantity),
      minStockLevel: String(p.minStockLevel),
      categoryId: p.categoryId,
      supplierId: p.supplierId || '',
      description: p.description || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: any = {
        name: form.name,
        sku: form.sku,
        barcode: form.barcode || null,
        hsnCode: form.hsnCode || null,
        brand: form.brand || null,
        unit: form.unit,
        purchasePrice: Number(form.purchasePrice),
        sellingPrice: Number(form.sellingPrice),
        gstRate: Number(form.gstRate),
        minStockLevel: Number(form.minStockLevel),
        categoryId: form.categoryId,
        supplierId: form.supplierId || null,
        description: form.description || null,
      };
      if (editing) {
        await api(`/products/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Product updated! (Use Inventory page to adjust stock quantities.)');
      } else {
        payload.quantity = Number(form.quantity) || 0;
        await api('/products', { method: 'POST', body: JSON.stringify(payload) });
        toast('Product added successfully.');
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    try {
      await api(`/products/${archiveTarget.id}`, { method: 'DELETE' });
      toast('Product archived safely.');
      setArchiveTarget(null);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    try {
      const res = await api<{ created: number; skipped: number }>('/products/import/csv', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      });
      toast(`Imported ${res.created} product(s), skipped ${res.skipped}.`);
      setImportOpen(false);
      setCsvText('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Products Catalog"
        subtitle="Manage stationery SKUs, GST rates, HSN codes & pricing"
        actions={
          <>
            <Button variant="secondary" onClick={() => downloadFile('/products/export/csv', 'stationerypro-products.csv')}>
              <Download className="w-4 h-4" /> Export CSV
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-4 h-4" /> Import CSV
            </Button>
            <Button onClick={openCreate}>
              <Plus className="w-4 h-4" /> Add Product
            </Button>
          </>
        }
      />

      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search by name, SKU, barcode, brand..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <Button variant="secondary" onClick={load}>Search</Button>
      </Card>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : products.length === 0 ? (
        <Card>
          <EmptyState
            icon={Package}
            title="No products found"
            description="Add your first stationery product or adjust your filters."
            action={<Button onClick={openCreate}><Plus className="w-4 h-4" /> Add Product</Button>}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">SKU / HSN</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold text-right">Purchase</th>
                  <th className="py-3 px-4 font-semibold text-right">Selling</th>
                  <th className="py-3 px-4 font-semibold text-right">GST</th>
                  <th className="py-3 px-4 font-semibold text-right">Stock</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="text-[10px] text-slate-500">{p.brand || '—'} • {p.unit}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-[11px] font-semibold text-slate-700">{p.sku}</div>
                      <div className="text-[10px] text-slate-400">HSN: {p.hsnCode || '—'}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{p.categoryName}</td>
                    <td className="py-3 px-4 text-right text-slate-600">{formatINR(p.purchasePrice)}</td>
                    <td className="py-3 px-4 text-right font-bold text-slate-900">{formatINR(p.sellingPrice)}</td>
                    <td className="py-3 px-4 text-right text-slate-600">{p.gstRate}%</td>
                    <td className="py-3 px-4 text-right">
                      <Badge variant={p.quantity <= 0 ? 'danger' : p.isLowStock ? 'warning' : 'success'}>
                        {p.quantity} {p.unit}
                      </Badge>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setArchiveTarget(p)}>
                          <Archive className="w-3.5 h-3.5 text-rose-600" />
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

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add New Product'}
        subtitle={editing ? 'Stock quantities are protected — adjust stock in the Inventory module.' : undefined}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Product Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="SKU Code" required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            <Input label="Barcode (optional)" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
            <Input label="HSN Code" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} />
            <Input label="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
            <Input label="Unit (pcs, box, ream)" required value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            <Select label="Category" required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Select label="Supplier (optional)" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">None</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
            <Input label="Purchase Price (₹)" type="number" step="0.01" min="0" required value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} />
            <Input label="Selling Price (₹, ex-GST)" type="number" step="0.01" min="0" required value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} />
            <Select label="GST Rate (%)" value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })}>
              <option value="0">0% (Exempt)</option>
              <option value="5">5%</option>
              <option value="12">12%</option>
              <option value="18">18%</option>
              <option value="28">28%</option>
            </Select>
            <Input label="Minimum Stock Alert" type="number" min="0" required value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} />
            {!editing && (
              <Input label="Opening Stock Quantity" type="number" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create Product'}</Button>
          </div>
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Import Products (CSV)"
        subtitle="Columns: name,sku,barcode,hsnCode,brand,category,unit,purchasePrice,sellingPrice,gstRate,quantity,minStockLevel"
        size="lg"
      >
        <form onSubmit={handleCsvImport} className="space-y-4">
          <textarea
            rows={8}
            required
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={`name,sku,category,unit,purchasePrice,sellingPrice,gstRate,quantity,minStockLevel\nDom's Eraser Pack,ERS-DOM-20,School accessories,pack,20,30,12,50,10`}
            className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button type="submit" loading={importing}>Import CSV</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleArchive}
        title="Archive Product?"
        message={`"${archiveTarget?.name}" will be hidden from POS and catalog. Historical invoices remain intact.`}
        confirmLabel="Archive"
      />
    </div>
  );
}

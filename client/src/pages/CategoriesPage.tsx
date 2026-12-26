import { useEffect, useState } from 'react';
import { Tags, Plus, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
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
  useToast,
} from '../components/ui';

export function CategoriesPage() {
  const toast = useToast();
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#4f46e5');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ categories: any[] }>('/categories');
      setCategories(res.categories || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openModal = (cat?: any) => {
    setEditing(cat || null);
    setName(cat?.name || '');
    setDescription(cat?.description || '');
    setColor(cat?.color || '#4f46e5');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api(`/categories/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description, color }),
        });
        toast('Category updated.');
      } else {
        await api('/categories', {
          method: 'POST',
          body: JSON.stringify({ name, description, color }),
        });
        toast('Category created.');
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api(`/categories/${deleteTarget.id}`, { method: 'DELETE' });
      toast('Category deleted.');
      setDeleteTarget(null);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Categories"
        subtitle="Organize your stationery inventory into clear product groups"
        actions={
          <Button onClick={() => openModal()}>
            <Plus className="w-4 h-4" /> Add Category
          </Button>
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : categories.length === 0 ? (
        <Card>
          <EmptyState icon={Tags} title="No categories yet" description="Create your first category to start organizing products." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {categories.map((c) => (
            <Card key={c.id} className="p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="w-3 h-3 rounded-full mt-1 shrink-0"
                    style={{ backgroundColor: c.color || '#4f46e5' }}
                  />
                  <Badge variant="info">{c.productCount} SKUs</Badge>
                </div>
                <h3 className="font-bold text-slate-900 mt-3">{c.name}</h3>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">{c.description || 'No description'}</p>
              </div>
              <div className="flex items-center justify-end gap-1 mt-4 pt-3 border-t border-slate-100">
                <Button size="sm" variant="ghost" onClick={() => openModal(c)}>
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}>
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Category' : 'Add Category'} size="sm">
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Category Name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Badge Color</label>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-20 rounded border border-slate-300 cursor-pointer" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Category?"
        message={`Delete "${deleteTarget?.name}"? Categories with linked products cannot be deleted.`}
        confirmLabel="Delete"
      />
    </div>
  );
}

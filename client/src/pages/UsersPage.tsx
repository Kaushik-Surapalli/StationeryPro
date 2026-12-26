import { useEffect, useState } from 'react';
import { Plus, Shield, History } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  useToast,
} from '../components/ui';

export function UsersPage() {
  const toast = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [allPerms, setAllPerms] = useState<string[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [tab, setTab] = useState<'USERS' | 'AUDIT'>('USERS');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'CASHIER',
    permissions: ['dashboard', 'pos', 'transactions', 'payments', 'customers', 'notifications'],
  });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [uRes, lRes] = await Promise.all([api('/users'), api('/users/audit-logs')]);
      setUsers(uRes.users || []);
      setAllPerms(uRes.allPermissions || []);
      setLogs(lRes.logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const togglePerm = (perm: string) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/users', { method: 'POST', body: JSON.stringify(form) });
      toast('User account created.');
      setModalOpen(false);
      setForm({ ...form, name: '', email: '', phone: '', password: '' });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (u: any) => {
    try {
      await api(`/users/${u.id}`, { method: 'PUT', body: JSON.stringify({ isActive: !u.isActive }) });
      toast(`Account ${u.isActive ? 'deactivated' : 'reactivated'}.`);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="User Management & Audit Logs"
        subtitle="Control staff accounts, module permissions & review security activity"
        actions={
          <div className="flex items-center gap-2">
            <Button variant={tab === 'USERS' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('USERS')}>
              <Shield className="w-4 h-4" /> Staff Accounts
            </Button>
            <Button variant={tab === 'AUDIT' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('AUDIT')}>
              <History className="w-4 h-4" /> Audit Logs
            </Button>
            <Button size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="w-4 h-4" /> Add Staff
            </Button>
          </div>
        }
      />

      {loading ? (
        <LoadingState />
      ) : tab === 'USERS' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Role</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Permissions</th>
                  <th className="py-3 px-4 font-semibold">Last Login</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{u.name}</div>
                      <div className="text-[11px] text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4"><Badge variant={u.role === 'OWNER' ? 'info' : 'neutral'}>{u.role}</Badge></td>
                    <td className="py-3 px-4"><Badge variant={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Disabled'}</Badge></td>
                    <td className="py-3 px-4">
                      {u.role === 'OWNER' ? (
                        <Badge variant="success">Full Access</Badge>
                      ) : (
                        <span
                          title={(u.permissions || []).join(', ')}
                          className="text-xs font-medium text-slate-600 cursor-help"
                        >
                          {(u.permissions || []).length} modules
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatDateTime(u.lastLoginAt)}</td>
                    <td className="py-3 px-4 text-right">
                      {u.role !== 'OWNER' && (
                        <Button size="sm" variant="secondary" onClick={() => toggleActive(u)}>
                          {u.isActive ? 'Disable' : 'Enable'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                  <th className="py-2.5 px-4 font-semibold">Actor</th>
                  <th className="py-2.5 px-4 font-semibold">Action</th>
                  <th className="py-2.5 px-4 font-semibold">Entity</th>
                  <th className="py-2.5 px-4 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatDateTime(l.createdAt)}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{l.userName}</td>
                    <td className="py-2.5 px-4"><Badge variant="info">{l.action}</Badge></td>
                    <td className="py-2.5 px-4 text-slate-600">{l.entityType}</td>
                    <td className="py-2.5 px-4 font-mono text-[10px] text-slate-500 max-w-xs truncate">{l.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Staff Account" size="md">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Full Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Input label="Password (min 8 chars)" type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="CASHIER">Cashier / Employee</option>
            <option value="OWNER">Owner / Admin</option>
          </Select>
          {form.role === 'CASHIER' && (
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Allowed Modules</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {allPerms.filter((p) => p !== 'settings' && p !== 'users').map((perm) => (
                  <label key={perm} className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.permissions.includes(perm)}
                      onChange={() => togglePerm(perm)}
                    />
                    {perm}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

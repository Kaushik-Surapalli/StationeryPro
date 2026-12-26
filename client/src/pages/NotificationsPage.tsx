import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, getStatusVariant, humanize } from '../lib/format';
import { Badge, Button, Card, EmptyState, LoadingState, PageHeader, useToast } from '../components/ui';

export function NotificationsPage() {
  const toast = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api<{ notifications: any[]; unreadCount: number }>('/notifications');
      setItems(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markRead = async (id: string) => {
    await api(`/notifications/${id}/read`, { method: 'POST' });
    load();
  };

  const markAllRead = async () => {
    await api('/notifications/read-all', { method: 'POST' });
    toast('All notifications marked as read.');
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        subtitle={`${unreadCount} unread alert(s) for low stock, payments & credit`}
        actions={
          unreadCount > 0 ? (
            <Button variant="secondary" onClick={markAllRead}>
              <CheckCheck className="w-4 h-4" /> Mark All Read
            </Button>
          ) : null
        }
      />

      {loading ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <Card><EmptyState icon={Bell} title="All caught up!" description="No notifications yet." /></Card>
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <Card
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-70' : 'border-l-4 border-l-indigo-600'}`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={getStatusVariant(n.severity)}>{humanize(n.type)}</Badge>
                  <span className="text-sm font-bold text-slate-900">{n.title}</span>
                </div>
                <p className="text-xs text-slate-600">{n.message}</p>
                <p className="text-[10px] text-slate-400">{formatDateTime(n.createdAt)}</p>
              </div>
              {!n.isRead && (
                <Button size="sm" variant="secondary" onClick={() => markRead(n.id)}>
                  Mark Read
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

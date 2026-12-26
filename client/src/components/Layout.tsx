import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Tags,
  Boxes,
  ReceiptText,
  ShieldCheck,
  Users,
  WalletCards,
  Truck,
  ClipboardList,
  Banknote,
  BarChart3,
  Bell,
  Settings,
  UserCog,
  LogOut,
  Menu,
  X,
  Store,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';

const NAV_GROUPS = [
  {
    label: 'Core Operations',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard' },
      { to: '/pos', label: 'POS & Billing', icon: ShoppingCart, perm: 'pos' },
      { to: '/payments', label: 'Payment Verification', icon: ShieldCheck, perm: 'payments' },
      { to: '/transactions', label: 'Transactions', icon: ReceiptText, perm: 'transactions' },
    ],
  },
  {
    label: 'Catalog & Stock',
    items: [
      { to: '/products', label: 'Products', icon: Package, perm: 'products' },
      { to: '/categories', label: 'Categories', icon: Tags, perm: 'categories' },
      { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory' },
    ],
  },
  {
    label: 'Accounts & Supply',
    items: [
      { to: '/customers', label: 'Customers', icon: Users, perm: 'customers' },
      { to: '/credit', label: 'Credit Management', icon: WalletCards, perm: 'credit' },
      { to: '/suppliers', label: 'Suppliers', icon: Truck, perm: 'suppliers' },
      { to: '/purchases', label: 'Purchases', icon: ClipboardList, perm: 'purchases' },
      { to: '/expenses', label: 'Expenses', icon: Banknote, perm: 'expenses' },
    ],
  },
  {
    label: 'Insights & Admin',
    items: [
      { to: '/reports', label: 'Reports & Analytics', icon: BarChart3, perm: 'reports' },
      { to: '/notifications', label: 'Notifications', icon: Bell, perm: 'notifications' },
      { to: '/settings', label: 'Settings', icon: Settings, perm: 'settings', ownerOnly: true },
      { to: '/users', label: 'User Management', icon: UserCog, perm: 'users', ownerOnly: true },
    ],
  },
];

export function Layout() {
  const { user, logout, hasPermission, isOwner } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [paymentMode, setPaymentMode] = useState<string>('SANDBOX');

  useEffect(() => {
    const loadMeta = async () => {
      try {
        const [notif, prov] = await Promise.all([
          api<{ unreadCount: number }>('/notifications?unreadOnly=true'),
          api<{ mode: string }>('/payments/provider-info'),
        ]);
        setUnreadCount(notif.unreadCount || 0);
        setPaymentMode(prov.mode || 'SANDBOX');
      } catch {
        // ignore meta fetch errors
      }
    };
    loadMeta();
    const timer = setInterval(loadMeta, 30000);
    return () => clearInterval(timer);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-slate-900 text-slate-300">
      {/* Brand */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-900/40">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">StationeryPro</div>
            <div className="text-[10px] font-medium text-indigo-300 tracking-wide uppercase">
              Smart Retail POS
            </div>
          </div>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (item.ownerOnly && !isOwner) return false;
            return hasPermission(item.perm);
          });
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={() => setSidebarOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.to === '/notifications' && unreadCount > 0 && (
                        <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-rose-500 text-white rounded-full">
                          {unreadCount > 99 ? '99+' : unreadCount}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* User footer */}
      <div className="p-3 border-t border-slate-800">
        <div className="flex items-center justify-between gap-2 px-2 py-2 rounded-lg bg-slate-800/70">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{user?.name}</div>
            <div className="text-[11px] text-indigo-300 font-medium">{user?.role}</div>
          </div>
          <button
            onClick={handleLogout}
            title="Logout"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30 no-print">
        <SidebarContent />
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/60" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-64 max-w-[82vw] h-full z-50">
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                paymentMode === 'LIVE'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {paymentMode === 'LIVE' ? 'Live Gateway Verified' : 'SANDBOX Payment Mode'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/pos')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              New Bill
            </button>
            <button
              onClick={() => navigate('/notifications')}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

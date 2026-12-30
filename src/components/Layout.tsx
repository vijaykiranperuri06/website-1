import React, { useEffect, useState } from 'react';
import {
  Bell,
  ChefHat,
  LogOut,
  Menu,
  QrCode,
  Radio,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { NotificationItem, UserProfile } from '../lib/types';
import { api } from '../lib/api';
import { formatTimeAgo, getRoleLabel } from '../lib/format';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function Layout({
  user,
  navItems,
  activeTab,
  onSelectTab,
  onLogout,
  title,
  subtitle,
  children,
  refreshSignal,
}: {
  user: UserProfile;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onLogout: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  refreshSignal?: number;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const loadNotifications = async () => {
    try {
      const data = await api<{ notifications: NotificationItem[]; unread_count: number }>(
        '/api/auth/notifications'
      );
      setNotifications(data.notifications);
      setUnread(data.unread_count);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [refreshSignal]);

  const markAllRead = async () => {
    try {
      await api('/api/auth/notifications/read-all', { method: 'POST' });
      setUnread(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#111827] text-slate-200">
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-slate-950 shadow-lg">
            <UtensilsCrossed className="h-5 w-5" />
          </div>
          <div>
            <p className="font-serif text-lg font-bold leading-none text-white">Saffron &amp; Slate</p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-400">
              Restaurant OS
            </p>
          </div>
        </div>
        <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Role Context Badge */}
      <div className="mx-4 mt-4 rounded-xl bg-slate-800/70 p-3 ring-1 ring-slate-700/60">
        <p className="text-xs font-bold text-white truncate">{user.full_name}</p>
        <p className="text-[11px] font-medium text-amber-400">{getRoleLabel(user.role)}</p>
        {user.department_name && (
          <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-300">
            <ChefHat className="h-3 w-3 text-amber-300" />
            {user.department_name} Kitchen
          </p>
        )}
        {user.sections.length > 0 && (
          <p className="mt-1 text-[11px] text-slate-300 truncate">
            Section: {user.sections.map((s) => s.name).join(', ')}
          </p>
        )}
      </div>

      <nav className="mt-5 flex-1 space-y-1 overflow-y-auto px-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectTab(item.id);
                setSidebarOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                active
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-slate-950 text-amber-400' : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800/80 p-3 space-y-1.5">
        <a
          href="/menu/browse"
          target="_blank"
          rel="noreferrer"
          className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <QrCode className="h-4 w-4 text-amber-400" />
          Open Guest QR Menu
        </a>
        <button
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#F6F5F2]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print">{sidebarContent}</aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="w-64 h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <header className="no-print flex items-center justify-between gap-4 border-b border-slate-200/80 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg sm:text-xl font-bold text-slate-900">{title}</h1>
              {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              Live Sync
            </span>

            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4.5 w-4.5" />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <h4 className="text-sm font-bold text-slate-900">Notifications</h4>
                      {unread > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-xs font-semibold text-amber-700 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-8 text-center text-xs text-slate-400">No notifications yet</p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 text-xs ${n.is_read ? 'bg-white' : 'bg-amber-50/50'}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">{n.title}</span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {formatTimeAgo(n.created_at)}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-600 leading-relaxed">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

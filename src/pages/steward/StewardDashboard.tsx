import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, ConciergeBell, History, UtensilsCrossed } from 'lucide-react';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { DataTable } from '../../components/DataTable';
import { useToast } from '../../components/Toast';
import { api, useLiveUpdates } from '../../lib/api';
import { OrderItemRecord, RestaurantTable, UserProfile } from '../../lib/types';
import { formatDateTime, formatDuration, formatTimeAgo } from '../../lib/format';

export function StewardDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('serve');
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [queue, setQueue] = useState<OrderItemRecord[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadData = useCallback(async () => {
    try {
      const [tRes, qRes, hRes] = await Promise.all([
        api<{ tables: RestaurantTable[] }>('/api/steward/tables'),
        api<{ items: OrderItemRecord[] }>('/api/steward/queue'),
        api<{ served: any[] }>('/api/steward/history'),
      ]);
      setTables(tRes.tables);
      setQueue(qRes.items);
      setHistory(hRes.served);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, []);

  useLiveUpdates(() => {
    setRefreshTick((t) => t + 1);
    loadData();
  });

  const confirmServe = async (itemId: number) => {
    try {
      await api(`/api/steward/items/${itemId}/serve`, { method: 'POST' });
      notify('Serving confirmed! Captain and live dashboards updated.');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const navItems: NavItem[] = [
    { id: 'serve', label: 'Ready to Serve', icon: BellRing, badge: queue.length },
    { id: 'tables', label: 'My Section Tables', icon: UtensilsCrossed },
    { id: 'history', label: 'Served History', icon: History },
  ];

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title="Steward Serving Desk"
      subtitle={
        user.sections.length > 0
          ? `Assigned Section(s): ${user.sections.map((s) => s.name).join(', ')}`
          : 'All Restaurant Sections'
      }
    >
      {tab === 'serve' && (
        <div className="space-y-5">
          {queue.length === 0 ? (
            <div className="rounded-2xl bg-white p-14 text-center ring-1 ring-slate-200">
              <ConciergeBell className="mx-auto h-12 w-12 text-slate-300" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">No Dishes Awaiting Service</h3>
              <p className="mt-1 text-sm text-slate-500">Ready and delivered items for your assigned section appear here instantly.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-col justify-between rounded-2xl bg-white p-5 shadow-sm ring-2 ${
                    item.status === 'Delivered' ? 'ring-teal-400' : 'ring-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {item.section_name} · {item.kot_number}
                        </p>
                        <h3 className="mt-1 text-2xl font-extrabold text-slate-900">
                          Table {item.table_number}
                        </h3>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>
                    <div className="mt-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                      <p className="text-base font-bold text-slate-900">
                        <span className="text-amber-600">{item.quantity}×</span> {item.item_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.department_name} · {item.pickup_boy_name ? `Brought by ${item.pickup_boy_name}` : 'At kitchen pass'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Ready {formatTimeAgo(item.ready_at || item.created_at)}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => confirmServe(item.id)}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-emerald-600 transition-colors"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm Served at Table
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'tables' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {tables.map((t) => (
            <div key={t.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">{t.section_name}</p>
                  <h3 className="text-xl font-extrabold text-slate-900">{t.table_number}</h3>
                </div>
                <StatusBadge status={t.status} />
              </div>
              <div className="mt-3 flex justify-between text-xs text-slate-600">
                <span>Awaiting Serve: <strong>{t.awaiting_serve_count || 0}</strong></span>
                <span>Served: <strong>{t.served_count || 0}</strong></span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          rows={history}
          searchPlaceholder="Search served dishes..."
          columns={[
            { key: 'table_number', label: 'Table' },
            { key: 'section_name', label: 'Section' },
            { key: 'kot_number', label: 'KOT #' },
            { key: 'item_name', label: 'Dish', render: (r) => `${r.quantity}× ${r.item_name}` },
            { key: 'department_name', label: 'Department' },
            { key: 'steward_name', label: 'Steward' },
            { key: 'serve_seconds', label: 'Total Time', render: (r) => formatDuration(r.serve_seconds) },
            { key: 'served_at', label: 'Served At', render: (r) => formatDateTime(r.served_at) },
          ]}
        />
      )}
    </Layout>
  );
}

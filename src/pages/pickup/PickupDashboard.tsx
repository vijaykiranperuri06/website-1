import React, { useCallback, useEffect, useState } from 'react';
import { Bike, CheckCircle2, History, PackageCheck } from 'lucide-react';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { DataTable } from '../../components/DataTable';
import { useToast } from '../../components/Toast';
import { api, useLiveUpdates } from '../../lib/api';
import { OrderItemRecord, UserProfile } from '../../lib/types';
import { formatDateTime, formatDuration, formatTimeAgo } from '../../lib/format';

export function PickupDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('queue');
  const [items, setItems] = useState<OrderItemRecord[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadData = useCallback(async () => {
    try {
      const [qRes, hRes] = await Promise.all([
        api<{ items: OrderItemRecord[] }>('/api/pickup/queue'),
        api<{ deliveries: any[] }>('/api/pickup/history'),
      ]);
      setItems(qRes.items);
      setHistory(hRes.deliveries);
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

  const collect = async (id: number) => {
    try {
      await api(`/api/pickup/items/${id}/collect`, { method: 'POST' });
      notify('Item collected from kitchen pass!');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const deliver = async (id: number) => {
    try {
      await api(`/api/pickup/items/${id}/deliver`, { method: 'POST' });
      notify('Delivered to table! Steward notified to confirm serving.');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const navItems: NavItem[] = [
    { id: 'queue', label: 'Ready for Pickup', icon: PackageCheck, badge: items.length },
    { id: 'history', label: 'Delivery Records', icon: History },
  ];

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title="Pickup & Delivery Station"
      subtitle="Collect ready dishes from kitchen departments and deliver accurately to each table"
    >
      {tab === 'queue' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Ready at Pass</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">
                {items.filter((i) => i.status === 'Ready').length}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">In Transit</p>
              <p className="mt-1 text-2xl font-extrabold text-cyan-700">
                {items.filter((i) => i.status === 'PickedUp').length}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
              <p className="text-xs font-semibold text-slate-500">Completed Deliveries</p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900">{history.length}</p>
            </div>
          </div>

          {items.length === 0 ? (
            <div className="rounded-2xl bg-white p-14 text-center ring-1 ring-slate-200">
              <Bike className="mx-auto h-12 w-12 text-slate-300" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">No Ready Dishes Waiting</h3>
              <p className="mt-1 text-sm text-slate-500">You will be alerted live as soon as a kitchen marks an item Ready.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl bg-white p-5 ring-1 ring-slate-200 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className="inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase text-white"
                          style={{ backgroundColor: item.department_color || '#d97706' }}
                        >
                          {item.department_name}
                        </span>
                        <h3 className="mt-2 text-2xl font-extrabold text-slate-900">
                          Table {item.table_number}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {item.section_name} · {item.kot_number}
                        </p>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>

                    <div className="mt-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                      <p className="text-base font-bold text-slate-900">
                        <span className="text-amber-600">{item.quantity}×</span> {item.item_name}
                      </p>
                      {item.special_instructions && (
                        <p className="mt-1 text-xs font-medium text-rose-600">
                          Note: {item.special_instructions}
                        </p>
                      )}
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Ready {formatTimeAgo(item.ready_at || item.created_at)} · Captain: {item.captain_name}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex gap-2">
                    {item.status === 'Ready' ? (
                      <button
                        onClick={() => collect(item.id)}
                        className="flex-1 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                      >
                        Collect Food
                      </button>
                    ) : null}
                    <button
                      onClick={() => deliver(item.id)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Delivered to Table
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          rows={history}
          searchPlaceholder="Search deliveries..."
          columns={[
            { key: 'kot_number', label: 'KOT #' },
            { key: 'table_number', label: 'Table' },
            { key: 'section_name', label: 'Section' },
            { key: 'department_name', label: 'Department' },
            { key: 'item_name', label: 'Dish', render: (r) => `${r.quantity}× ${r.item_name}` },
            { key: 'pickup_boy_name', label: 'Pickup Boy' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'delivery_seconds', label: 'Transit Time', render: (r) => formatDuration(r.delivery_seconds) },
            { key: 'collected_at', label: 'Collected', render: (r) => formatDateTime(r.collected_at) },
          ]}
        />
      )}
    </Layout>
  );
}
